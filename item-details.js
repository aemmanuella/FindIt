const itemDetailsContainer = document.getElementById("item-details-container");

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, function (character) {
        return {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        }[character];
    });
}

function formatItemDate(date) {
    if (!date) return "Not provided";

    return new Date(date + "T00:00:00").toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

function showMessage(message) {
    itemDetailsContainer.innerHTML = `<p>${escapeHTML(message)}</p>`;
}

async function loadItemDetails() {
    try {
        const supabase = window.findItSupabase;

        if (!supabase) {
            showMessage("Could not connect to FindIt. Please refresh the page.");
            return;
        }

        // Check whether the user is signed in
        const { data: userData, error: userError } =
            await supabase.auth.getUser();

        if (userError) throw userError;

        const user = userData.user;

        if (!user) {
            showMessage("Please sign in to view item details and make a claim.");
            return;
        }

        // Get the selected item from the URL
        const selectedItem = JSON.parse(
            sessionStorage.getItem("selectedItem") || "null"
        );

        if (!selectedItem || !selectedItem.id) {
            showMessage("No item was selected. Please return to Browse Items.");
            return;
        }

        // Retrieve the latest item information from Supabase
        const { data: item, error: itemError } = await supabase
            .from("items")
            .select("*")
            .eq("id", selectedItem.id)
            .single();

        if (itemError) throw itemError;

        // Get a temporary viewing link for the item's photo
        let photoURL = "";

        if (item.photo_url) {
            const { data: photoData, error: photoError } =
                await supabase.storage
                    .from("item-photos")
                    .createSignedUrl(item.photo_url, 3600);

            if (photoError) throw photoError;

            photoURL = photoData.signedUrl;
        }

        const isOwner = item.user_id === user.id;
        let pendingClaim = null;

        // Check for a pending claim if someone has requested the item
        if (item.status === "claim-requested") {
            const { data: claim, error: claimError } = await supabase
                .from("claims")
                .select("id, claimant_id, status")
                .eq("item_id", item.id)
                .eq("status", "pending")
                .maybeSingle();

            if (claimError) throw claimError;

            pendingClaim = claim;
        }

        const isClaimant =
            pendingClaim && pendingClaim.claimant_id === user.id;

        let actionButton = "";

        if (item.status === "recovered") {
            actionButton = `
                <button class="claim-button" disabled>
                    Item recovered
                </button>
            `;
        } else if (isOwner && pendingClaim) {
            actionButton = `
                <p>A user has requested to claim this item.</p>
                <button id="confirm-handover-button" class="claim-button">
                    Confirm handover
                </button>
            `;
        } else if (isOwner) {
            actionButton = `
                <button class="claim-button" disabled>
                    Your listing
                </button>
            `;
        } else if (isClaimant) {
            actionButton = `
                <button class="claim-button" disabled>
                    Claim requested
                </button>
                <p>Wait for the person who reported the item to confirm the handover.</p>
            `;
        } else if (item.status !== "available") {
            actionButton = `
                <button class="claim-button" disabled>
                    Currently unavailable
                </button>
            `;
        } else {
            actionButton = `
                <button id="claim-item-button" class="claim-button">
                    Claim this item
                </button>
            `;
        }

        const recoveryLocation =
            item.recovery_method === "security"
                ? "At security"
                : item.recovery_method === "finder"
                    ? "With finder"
                    : "Not applicable";

        const itemDate = item.report_type === "found"
            ? item.date_found
            : item.date_lost;

        itemDetailsContainer.innerHTML = `
            <div class="item-details-card">
                <div class="item-details-image">
                    ${
                        photoURL
                            ? `<img src="${photoURL}" alt="${escapeHTML(item.name)}">`
                            : `<div class="no-image">No photo available</div>`
                    }
                </div>

                <div class="item-details-info">
                    <p class="item-category">
                        ${escapeHTML(item.category || "FOUND ITEM")}
                    </p>

                    <h1>${escapeHTML(item.name)}</h1>

                    <p class="item-description">
                        ${escapeHTML(item.description || "No description provided.")}
                    </p>

                    <div class="item-details-meta">
                        <p><strong>Location:</strong> ${escapeHTML(item.location)}</p>
                        <p><strong>Date:</strong> ${escapeHTML(formatItemDate(itemDate))}</p>
                        <p><strong>Recovery location:</strong> ${escapeHTML(recoveryLocation)}</p>
                    </div>

                    <div class="item-details-actions">
                        ${actionButton}
                    </div>
                </div>
            </div>
        `;

        // Handle a claim request
        const claimButton = document.getElementById("claim-item-button");

        if (claimButton) {
            claimButton.addEventListener("click", async function () {
                claimButton.disabled = true;
                claimButton.textContent = "Submitting...";

                const { error } = await supabase.rpc("submit_item_claim", {
                    p_item_id: item.id
                });

                if (error) {
                    alert(error.message);
                    await loadItemDetails();
                    return;
                }

                alert("Your claim request has been submitted.");
                await loadItemDetails();
            });
        }

        // Handle confirmation of the handover
        const handoverButton =
            document.getElementById("confirm-handover-button");

        if (handoverButton) {
            handoverButton.addEventListener("click", async function () {
                const confirmed = confirm(
                    "Has the item actually been handed over to its owner?"
                );

                if (!confirmed) return;

                handoverButton.disabled = true;
                handoverButton.textContent = "Confirming...";

                const { error } = await supabase.rpc(
                    "confirm_item_handover",
                    {
                        p_claim_id: pendingClaim.id
                    }
                );

                if (error) {
                    alert(error.message);
                    await loadItemDetails();
                    return;
                }

                alert("The item has been marked as recovered.");
                await loadItemDetails();
            });
        }

    } catch (error) {
        console.error("Error loading item details:", error);
        showMessage("Something went wrong while loading this item. Please refresh the page.");
    }
}

loadItemDetails();