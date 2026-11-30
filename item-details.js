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

function formatMessageTime(date) {
    return new Date(date).toLocaleString("en-NG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit"
    });
}

function showMessage(message) {
    itemDetailsContainer.innerHTML = `<p>${escapeHTML(message)}</p>`;
}

function showConfirmation(title, message, confirmLabel) {
    return new Promise(resolve => {
        const dialog = document.createElement("dialog");
        dialog.className = "findit-confirm-dialog";

        const heading = document.createElement("h2");
        heading.textContent = title;
        const copy = document.createElement("p");
        copy.textContent = message;

        const form = document.createElement("form");
        form.method = "dialog";
        const cancel = document.createElement("button");
        cancel.value = "cancel";
        cancel.className = "secondary-action";
        cancel.textContent = "Cancel";
        const confirmButton = document.createElement("button");
        confirmButton.value = "confirm";
        confirmButton.className = "confirm-action";
        confirmButton.textContent = confirmLabel || "Confirm";
        form.append(cancel, confirmButton);
        dialog.append(heading, copy, form);

        dialog.addEventListener("close", () => {
            const accepted = dialog.returnValue === "confirm";
            dialog.remove();
            resolve(accepted);
        }, { once: true });

        document.body.appendChild(dialog);
        dialog.showModal();
    });
}

async function loadClaimMessages(supabase, claim, user) {
    const messageList = document.getElementById("claim-message-list");
    if (!messageList) return;

    messageList.innerHTML = "<p>Loading messages...</p>";

    const { data: messages, error } = await supabase
        .from("claim_messages")
        .select("id, sender_id, message, created_at")
        .eq("claim_id", claim.id)
        .order("created_at", { ascending: true });

    if (error) {
        messageList.textContent = "Messages could not be loaded. Please try again.";
        console.error("Could not load claim messages:", error);
        return;
    }

    if (!messages || messages.length === 0) {
        messageList.innerHTML = "<p>No messages yet. Send a message to start the conversation.</p>";
        return;
    }

    messageList.innerHTML = messages.map(function (message) {
        const isMine = message.sender_id === user.id;

        return `
            <article class="claim-message ${isMine ? "mine" : ""}">
                <div class="claim-message-heading">
                    <strong>${isMine ? "You" : "Other participant"}</strong>
                    <span>${escapeHTML(formatMessageTime(message.created_at))}</span>
                </div>
                <p>${escapeHTML(message.message)}</p>
            </article>
        `;
    }).join("");

    messageList.scrollTop = messageList.scrollHeight;
}

async function loadItemDetails() {
    try {
        const supabase = window.findItSupabase;

        if (!supabase) {
            showMessage("Could not connect to FindIt. Please refresh the page.");
            return;
        }

        const selectedItem = JSON.parse(
            sessionStorage.getItem("selectedItem") || "null"
        );

        if (!selectedItem || !selectedItem.id) {
            showMessage("No item was selected. Please return to Browse Items.");
            return;
        }

        const { data: item, error: itemError } = await supabase
            .from("items")
            .select("id, report_type, name, description, category, location, date_found, recovery_method, photo_url, status, created_at, security_received_at, recovered_at, owner_deleted_at")
            .eq("id", selectedItem.id)
            .single();

        if (itemError) throw itemError;

        // A missing session is normal for public visitors.
        // getSession() returns null when signed out, allowing guests to view item details.
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;

        const user = sessionData.session?.user ?? null;
        let isSecurity = false;
        let isAdmin = false;
        let itemOwnerId = null;

        if (user) {
            const { data: ownerData, error: ownerError } = await supabase
                .from("items")
                .select("user_id")
                .eq("id", item.id)
                .single();

            if (ownerError) throw ownerError;
            itemOwnerId = ownerData.user_id;
        }

        if (user) {
            const { data: role } = await supabase
                .from("user_roles")
                .select("role")
                .eq("user_id", user.id)
                .maybeSingle();

            isSecurity = role?.role === "security" || role?.role === "admin";
            isAdmin = role?.role === "admin";
        }

        let photoURL = "";

        if (item.photo_url) {
            const { data: photoData, error: photoError } = await supabase.storage
                .from("item-photos")
                .createSignedUrl(item.photo_url, 3600);

            if (photoError) {
                console.error("Could not load item photo:", photoError.message);
            } else {
                photoURL = photoData.signedUrl;
            }
        }

        const isOwner = Boolean(user && itemOwnerId === user.id);
        let pendingClaim = null;

        if (user && item.status === "claim-requested") {
            const { data: claim, error: claimError } = await supabase
                .from("claims")
                .select("id, claimant_id, status")
                .eq("item_id", item.id)
                .eq("status", "pending")
                .maybeSingle();

            if (claimError) throw claimError;
            pendingClaim = claim;
        }

        const isClaimant = Boolean(
            user && pendingClaim && pendingClaim.claimant_id === user.id
        );

        const isSecurityConversation = Boolean(
            user &&
            isSecurity &&
            item.recovery_method === "security" &&
            item.security_received_at &&
            pendingClaim
        );

        const canViewConversation = Boolean(
            pendingClaim && (
                isClaimant ||
                isSecurityConversation ||
                (isOwner && item.recovery_method !== "security")
            )
        );

        let actionButton = "";

        if (item.status === "recovered") {
            actionButton = isOwner || isAdmin
                ? '<p>If this item was marked recovered by mistake, you can restore its listing.</p><button id="reverse-recovery-button" class="claim-button">Reverse recovery</button>'
                : '<button class="claim-button" disabled>Item recovered</button>';
        } else if (isSecurity && item.report_type === "found" && !item.security_received_at) {
            actionButton = `
                <p>Use this only after the item has physically been handed to Security Post.</p>
                <button id="security-receive-button" class="claim-button">Record receipt at Security</button>
            `;
        } else if (item.owner_deleted_at && !item.security_received_at) {
            actionButton = '<button class="claim-button" disabled>Awaiting transfer to Security</button>';
        } else if (item.recovery_method === "security" && !item.security_received_at) {
            actionButton = '<button class="claim-button" disabled>Awaiting Security Post receipt</button>';
        } else if (!user) {
            actionButton = '<a class="claim-button" href="auth.html">Sign in to claim this item</a>';
        } else if (isSecurity && item.recovery_method === "security" && pendingClaim) {
            actionButton = `
                <p>Confirm collection only after checking the claimant's identity and handing over the item in person.</p>
                <button id="security-collection-button" class="claim-button">Mark as collected</button>
            `;
        } else if (isOwner && pendingClaim && item.recovery_method === "finder") {
            actionButton = `
                <p>A user has requested to claim this item. Use the message thread below to arrange the handover.</p>
                <button id="confirm-handover-button" class="claim-button">Confirm handover</button>
            `;
        } else if (isOwner) {
            actionButton = '<button class="claim-button" disabled>Your listing</button>';
        } else if (isClaimant) {
            actionButton = `
                <button class="claim-button" disabled>Claim requested</button>
                <p>Use the message thread below to arrange collection. The item is not marked recovered until handover is confirmed.</p>
            `;
        } else if (isSecurity) {
            actionButton = '<button class="claim-button" disabled>Security Post account</button>';
        } else if (item.status !== "available") {
            actionButton = '<button class="claim-button" disabled>Currently unavailable</button>';
        } else {
            actionButton = `
                <label class="claim-initial-label" for="claim-initial-message">Message to the person holding this item (optional)</label>
                <textarea id="claim-initial-message" class="claim-message-input" maxlength="2000" placeholder="Briefly explain why you believe this item is yours or ask a question."></textarea>
                <button id="claim-item-button" class="claim-button">Claim this item</button>
            `;
        }

        const recoveryLocation = item.recovery_method === "security"
            ? (item.security_received_at ? "At security" : "Awaiting Security Post receipt")
            : item.recovery_method === "finder"
                ? "With finder"
                : "Not applicable";

        const itemDate = item.report_type === "found" ? item.date_found : item.date_lost;

        itemDetailsContainer.innerHTML = `
            <div class="item-details-card">
                <div class="item-details-image">
                    ${photoURL
                        ? `<img src="${photoURL}" alt="${escapeHTML(item.name)}">`
                        : '<div class="no-image">No photo available</div>'}
                </div>

                <div class="item-details-info">
                    <p class="item-category">${escapeHTML(item.category || "FOUND ITEM")}</p>
                    <h1>${escapeHTML(item.name)}</h1>
                    <p class="item-description">${escapeHTML(item.description || "No description provided.")}</p>

                    <div class="item-details-meta">
                        <p><strong>Location:</strong> ${escapeHTML(item.location)}</p>
                        <p><strong>Date:</strong> ${escapeHTML(formatItemDate(itemDate))}</p>
                        <p><strong>Recovery location:</strong> ${escapeHTML(recoveryLocation)}</p>
                    </div>

                    <div class="item-details-actions">${actionButton}</div>
                </div>
            </div>

            ${canViewConversation ? `
                <section class="claim-conversation" aria-labelledby="claim-conversation-title">
                    <div class="claim-conversation-heading">
                        <div>
                            <h2 id="claim-conversation-title">Claim conversation</h2>
                            <p>Use this private thread to arrange the handover or collection.</p>
                        </div>
                        <button type="button" id="refresh-claim-messages" class="message-refresh-button">Refresh</button>
                    </div>
                    <div id="claim-message-list" class="claim-message-list" aria-live="polite"></div>
                    <form id="claim-message-form" class="claim-message-form">
                        <label for="claim-message-input">Your message</label>
                        <textarea id="claim-message-input" class="claim-message-input" maxlength="2000" required placeholder="Write a message..."></textarea>
                        <button type="submit" class="claim-button">Send message</button>
                    </form>
                </section>
            ` : ""}
        `;

        if (canViewConversation) {
            await loadClaimMessages(supabase, pendingClaim, user);

            document.getElementById("refresh-claim-messages").addEventListener("click", function () {
                loadClaimMessages(supabase, pendingClaim, user);
            });

            document.getElementById("claim-message-form").addEventListener("submit", async function (event) {
                event.preventDefault();

                const form = event.currentTarget;
                const input = document.getElementById("claim-message-input");
                const sendButton = form.querySelector("button[type='submit']");
                const message = input.value.trim();

                if (!message) return;

                sendButton.disabled = true;
                sendButton.textContent = "Sending...";

                const { error } = await supabase
                    .from("claim_messages")
                    .insert({
                        claim_id: pendingClaim.id,
                        sender_id: user.id,
                        message: message
                    });

                if (error) {
                    alert("Your message could not be sent: " + error.message);
                    sendButton.disabled = false;
                    sendButton.textContent = "Send message";
                    return;
                }

                input.value = "";
                sendButton.disabled = false;
                sendButton.textContent = "Send message";
                await loadClaimMessages(supabase, pendingClaim, user);
            });
        }

        const reverseRecoveryButton = document.getElementById("reverse-recovery-button");

        if (reverseRecoveryButton) {
            reverseRecoveryButton.addEventListener("click", async function () {
                if (!confirm("Reverse this recovery? The item will return to active listings and its last claim will be reopened.")) return;
                reverseRecoveryButton.disabled = true;
                reverseRecoveryButton.textContent = "Reversing...";
                const { error } = await supabase.rpc("reverse_item_recovery", {
                    p_item_id: item.id
                });
                if (error) {
                    alert(error.message);
                    reverseRecoveryButton.disabled = false;
                    reverseRecoveryButton.textContent = "Reverse recovery";
                    return;
                }
                alert("Recovery reversed. The item is active again.");
                await loadItemDetails();
            });
        }

        const claimButton = document.getElementById("claim-item-button");

        if (claimButton) {
            claimButton.addEventListener("click", async function () {
                claimButton.disabled = true;
                claimButton.textContent = "Submitting...";

                const { data: claimId, error } = await supabase.rpc("submit_item_claim", {
                    p_item_id: item.id
                });

                if (error) {
                    alert(error.message);
                    await loadItemDetails();
                    return;
                }

                const initialMessage = document.getElementById("claim-initial-message")?.value.trim();

                if (initialMessage) {
                    const { error: messageError } = await supabase
                        .from("claim_messages")
                        .insert({
                            claim_id: claimId,
                            sender_id: user.id,
                            message: initialMessage
                        });

                    if (messageError) {
                        alert("Your claim was submitted, but the first message could not be sent. You can send it from the conversation thread.");
                    }
                }

                alert("Your claim request has been submitted.");
                await loadItemDetails();
            });
        }

        const handoverButton = document.getElementById("confirm-handover-button");

        if (handoverButton) {
            handoverButton.addEventListener("click", async function () {
                const confirmed = await showConfirmation(
                    "Confirm item handover",
                    "Only continue if you have physically handed the item to the person claiming it.",
                    "Confirm handover"
                );
                if (!confirmed) return;

                handoverButton.disabled = true;
                handoverButton.textContent = "Confirming...";

                const { error } = await supabase.rpc("confirm_item_handover", {
                    p_claim_id: pendingClaim.id
                });

                if (error) {
                    alert(error.message);
                    await loadItemDetails();
                    return;
                }

                alert("The item has been marked as recovered.");
                await loadItemDetails();
            });
        }

        const securityReceiveButton = document.getElementById("security-receive-button");

        if (securityReceiveButton) {
            securityReceiveButton.addEventListener("click", async function () {
                if (!confirm("Has Security Post physically received this item?")) return;

                const { error } = await supabase.rpc("security_receive_item", {
                    p_item_id: item.id
                });

                if (error) {
                    alert(error.message);
                    return;
                }

                alert("Receipt recorded.");
                await loadItemDetails();
            });
        }

        const securityCollectionButton = document.getElementById("security-collection-button");

        if (securityCollectionButton) {
            securityCollectionButton.addEventListener("click", async function () {
                if (!confirm("Has the claimant's identity been checked and the item physically handed over?")) return;

                const { error } = await supabase.rpc("confirm_security_collection", {
                    p_claim_id: pendingClaim.id
                });

                if (error) {
                    alert(error.message);
                    return;
                }

                alert("Collection recorded. The item is now recovered.");
                await loadItemDetails();
            });
        }

    } catch (error) {
        console.error("Error loading item details:", error);
        showMessage("Something went wrong while loading this item. Please refresh the page.");
    }
}

loadItemDetails();
