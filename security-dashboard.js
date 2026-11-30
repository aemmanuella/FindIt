const findItClient = window.findItSupabase;
const list = document.getElementById("security-items-list");
const pageMessage = document.getElementById("security-page-message");
const searchInput = document.getElementById("security-search");
const intakeSection = document.getElementById("security-intake-section");
const intakeForm = document.getElementById("security-intake-form");
const intakeMessage = document.getElementById("security-intake-message");
const intakeDate = document.getElementById("security-item-date");

if (intakeDate) {
    const today = new Date();
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
    intakeDate.value = today.toISOString().slice(0, 10);
}

intakeForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const submitButton = intakeForm.querySelector('button[type="submit"]');
    const photo = document.getElementById("security-item-photo").files[0];
    let uploadedPhotoPath = null;

    submitButton.disabled = true;
    submitButton.textContent = "Adding item...";
    intakeMessage.textContent = "";

    try {
        const { data: userData, error: userError } = await findItClient.auth.getUser();
        if (userError) throw userError;
        if (!userData.user) throw new Error("Please sign in with the Security Post account.");

        if (photo) {
            const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
            if (!allowedTypes.includes(photo.type)) {
                throw new Error("Please upload a JPG, PNG or WebP image.");
            }
            if (photo.size > 5 * 1024 * 1024) {
                throw new Error("The photo must be smaller than 5 MB.");
            }

            const extension = photo.type === "image/jpeg" ? "jpg" : photo.type.split("/")[1];
            uploadedPhotoPath = userData.user.id + "/found/" + Date.now() + "-" +
                Math.random().toString(36).slice(2, 8) + "." + extension;

            const { error: uploadError } = await findItClient.storage
                .from("item-photos")
                .upload(uploadedPhotoPath, photo, { cacheControl: "3600", upsert: false });
            if (uploadError) throw uploadError;
        }

        const { error: addError } = await findItClient.rpc("security_add_found_item", {
            p_name: document.getElementById("security-item-name").value.trim(),
            p_description: document.getElementById("security-item-description").value.trim(),
            p_category: document.getElementById("security-item-category").value,
            p_location: document.getElementById("security-item-location").value.trim(),
            p_date_found: intakeDate.value,
            p_photo_url: uploadedPhotoPath
        });
        if (addError) throw addError;

        uploadedPhotoPath = null;
        intakeForm.reset();
        const today = new Date();
        today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
        intakeDate.value = today.toISOString().slice(0, 10);
        intakeMessage.textContent = "Item added and recorded as received at Security Post.";
        await refreshDashboard();
    } catch (error) {
        console.error("Security intake error:", error);
        if (uploadedPhotoPath) {
            const { error: cleanupError } = await findItClient.storage
                .from("item-photos")
                .remove([uploadedPhotoPath]);
            if (cleanupError) console.warn("Could not remove the unused item photo:", cleanupError.message);
        }
        intakeMessage.textContent = "Could not add item: " + error.message;
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Add item to Security Post";
    }
});

searchInput.addEventListener("input", function () {
    const term = searchInput.value.trim().toLowerCase();
    list.querySelectorAll(".feature-card").forEach(card => {
        card.hidden = !card.textContent.toLowerCase().includes(term);
    });
});

function makeNode(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

async function loadSecurityDashboard() {
    const { data: userData, error: userError } = await findItClient.auth.getUser();
    if (userError) throw userError;
    if (!userData.user) {
        pageMessage.textContent = "Sign in with an authorised Security Post account to continue.";
        return;
    }

    const { data: role, error: roleError } = await findItClient.from("user_roles")
        .select("role").eq("user_id", userData.user.id).maybeSingle();
    if (roleError) throw roleError;
    if (!role || !["security", "admin"].includes(role.role)) {
        pageMessage.textContent = "You do not have permission to access the Security Post dashboard.";
        return;
    }

    intakeSection.hidden = false;

    const { data: items, error } = await findItClient.from("items")
        .select("id, name, description, category, location, date_found, recovery_method, photo_url, status, security_received_at, owner_deleted_at, created_at")
        .eq("report_type", "found")
        .neq("status", "recovered")
        .order("created_at", { ascending: false });
    if (error) throw error;

    // Include finder-held items too: Security must be able to record receipt
    // if a student physically deposits an item that was first marked "With finder".
    const queue = items;
    pageMessage.textContent = queue.length + " active found item(s) in the Security Post view.";

    if (!queue.length) {
        pageMessage.textContent += " No items are currently waiting for Security Post.";
        return;
    }

    for (const item of queue) {
        const card = makeNode("article", "feature-card");
        const custodyLabel = item.security_received_at
            ? "RECEIVED AT SECURITY"
            : item.owner_deleted_at
                ? "AWAITING TRANSFER TO SECURITY"
                : item.recovery_method === "security"
                    ? "MARKED FOR SECURITY - AWAITING RECEIPT"
                    : "WITH FINDER - NOT RECEIVED";
        card.appendChild(makeNode("span", "eyebrow", custodyLabel));
        card.appendChild(makeNode("h2", "", item.name));
        card.appendChild(makeNode("p", "muted-copy", item.description || "No description provided."));
        card.appendChild(makeNode("p", "muted-copy", "Reported location: " + item.location));
        if (item.date_found) {
            card.appendChild(makeNode("p", "muted-copy", "Date found: " + new Date(item.date_found + "T00:00:00").toLocaleDateString("en-GB")));
        }
        if (item.security_received_at) {
            card.appendChild(makeNode("p", "muted-copy", "Received at Security: " + new Date(item.security_received_at).toLocaleString("en-NG")));
        }

        const editButton = makeNode("button", "small-action secondary-action", "Edit details");
        editButton.type = "button";
        const editForm = document.createElement("form");
        editForm.className = "inline-edit-form";
        editForm.hidden = true;

        const editFields = [
            ["Item name", "name", item.name],
            ["Description", "description", item.description || ""],
            ["Category", "category", item.category || ""],
            ["Location", "location", item.location]
        ];
        const editInputs = {};
        editFields.forEach(([labelText, fieldName, value]) => {
            const label = makeNode("label", "", labelText);
            const input = fieldName === "description" ? document.createElement("textarea") : document.createElement("input");
            input.name = fieldName;
            input.value = value;
            if (fieldName === "description") input.rows = 3;
            if (fieldName === "name" || fieldName === "location") input.required = true;
            label.appendChild(input);
            editForm.appendChild(label);
            editInputs[fieldName] = input;
        });
        const dateLabel = makeNode("label", "", "Date found");
        const dateInput = document.createElement("input");
        dateInput.type = "date";
        dateInput.value = item.date_found || "";
        dateLabel.appendChild(dateInput);
        editForm.appendChild(dateLabel);

        const saveDetails = makeNode("button", "small-action", "Save details");
        saveDetails.type = "submit";
        editForm.appendChild(saveDetails);
        editButton.addEventListener("click", () => editForm.hidden = !editForm.hidden);
        editForm.addEventListener("submit", async event => {
            event.preventDefault();
            saveDetails.disabled = true;
            saveDetails.textContent = "Saving...";
            const { error: updateError } = await findItClient.rpc("update_security_found_item", {
                p_item_id: item.id,
                p_name: editInputs.name.value.trim(),
                p_description: editInputs.description.value.trim(),
                p_category: editInputs.category.value.trim(),
                p_location: editInputs.location.value.trim(),
                p_date_found: dateInput.value || null
            });
            if (updateError) {
                alert("Could not update item details: " + updateError.message);
                saveDetails.disabled = false;
                saveDetails.textContent = "Save details";
                return;
            }
            await refreshDashboard();
        });
        if (item.security_received_at) {
            card.append(editButton, editForm);
        }

        if (item.owner_deleted_at) {
            card.appendChild(makeNode("p", "security-notice", "Original reporter account is unavailable. Handle this item through Security Post."));
        }

        if (!item.security_received_at) {
            const receive = makeNode("button", "small-action", "Record receipt");
            receive.type = "button";
            receive.addEventListener("click", async () => {
                if (!confirm("Has this item physically been handed to Security Post?")) return;
                receive.disabled = true;
                const { error: receiveError } = await findItClient.rpc("security_receive_item", { p_item_id: item.id });
                if (receiveError) {
                    alert(receiveError.message);
                    receive.disabled = false;
                    return;
                }
                await refreshDashboard();
            });
            card.appendChild(receive);
        } else if (item.status === "claim-requested") {
            const { data: claim, error: claimError } = await findItClient.from("claims")
                .select("id, claimant_id, status")
                .eq("item_id", item.id).eq("status", "pending").maybeSingle();
            if (claimError) throw claimError;

            if (claim) {
                card.appendChild(makeNode("p", "muted-copy", "A claim is waiting. Open Claims & Messages to coordinate collection."));
                const collect = makeNode("button", "small-action", "Mark as collected");
                collect.type = "button";
                collect.addEventListener("click", async () => {
                    if (!confirm("Have you verified the claimant's identity and physically handed over the item?")) return;
                    collect.disabled = true;
                    const { error: collectError } = await findItClient.rpc("confirm_security_collection", { p_claim_id: claim.id });
                    if (collectError) {
                        alert(collectError.message);
                        collect.disabled = false;
                        return;
                    }
                    await refreshDashboard();
                });
                card.appendChild(collect);
            }
        }

        list.appendChild(card);
    }

    searchInput.dispatchEvent(new Event("input"));
}

async function refreshDashboard() {
    list.innerHTML = "";
    pageMessage.textContent = "Refreshing Security Post records...";
    await loadSecurityDashboard();
}

loadSecurityDashboard().catch(error => {
    console.error(error);
    pageMessage.textContent = "Could not load Security Post records. Please refresh the page.";
});