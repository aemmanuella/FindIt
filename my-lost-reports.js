const findItClient = window.findItSupabase;
const reportsList = document.getElementById("lost-reports-list");
const pageMessage = document.getElementById("lost-reports-message");

function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function scoreMatch(lost, found) {
    let score = 0;
    const lostName = (lost.name || "").toLowerCase();
    const foundName = (found.name || "").toLowerCase();
    const lostCategory = (lost.category || "").toLowerCase();
    const foundCategory = (found.category || "").toLowerCase();

    if (lostName && foundName && (lostName === foundName || lostName.includes(foundName) || foundName.includes(lostName))) score += 4;
    if (lostCategory && foundCategory && lostCategory === foundCategory) score += 3;

    const lostWords = new Set(((lost.description || "") + " " + lostName).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
    const foundWords = new Set(((found.description || "") + " " + foundName).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
    let overlap = 0;
    lostWords.forEach(word => { if (foundWords.has(word)) overlap += 1; });
    if (overlap >= 3) score += 3;
    else if (overlap === 2) score += 2;
    else if (overlap === 1) score += 1;

    const lostLocation = (lost.location || "").toLowerCase();
    const foundLocation = (found.location || "").toLowerCase();
    if (lostLocation && foundLocation && (lostLocation.includes(foundLocation) || foundLocation.includes(lostLocation))) score += 2;

    return score;
}

function openFoundItem(item) {
    sessionStorage.setItem("selectedItem", JSON.stringify(item));
    window.location.href = "item-details.html";
}

function renderMatches(report, foundItems, container) {
    const matches = foundItems
        .map(item => ({ item, score: scoreMatch(report, item) }))
        .filter(match => match.score >= 3)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

    const section = makeElement("section", "suggested-matches");
    section.appendChild(makeElement("h3", "", "Possible matches"));

    if (!matches.length) {
        section.appendChild(makeElement("p", "muted-copy", "No possible matches yet. FindIt will check again when you revisit this page."));
    } else {
        matches.forEach(match => {
            const row = makeElement("div", "suggested-match");
            const info = makeElement("div");
            info.appendChild(makeElement("strong", "", match.item.name));
            info.appendChild(makeElement("p", "muted-copy", "Found at: " + (match.item.location || "Location not provided")));
            const view = makeElement("button", "small-action", "View item");
            view.type = "button";
            view.addEventListener("click", () => openFoundItem(match.item));
            row.append(info, view);
            section.appendChild(row);
        });
    }

    container.appendChild(section);
}

async function loadLostReports() {
    const { data: userData, error: userError } = await findItClient.auth.getUser();
    if (userError) throw userError;
    if (!userData.user) {
        document.getElementById("account-danger-zone").hidden = true;
        pageMessage.textContent = "Please sign in to view your lost reports.";
        const link = makeElement("a", "nav-button", "Sign in");
        link.href = "auth.html";
        pageMessage.appendChild(link);
        return;
    }

    document.getElementById("account-danger-zone").hidden = false;

    const { data: reports, error } = await findItClient
        .from("items")
        .select("id, name, description, category, location, date_lost, photo_url, status, created_at")
        .eq("report_type", "lost")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false });

    if (error) throw error;

    if (!reports.length) {
        pageMessage.textContent = "You haven't submitted any lost-item reports yet.";
        return;
    }

    const foundItems = await window.getFindItFoundItems();
    pageMessage.textContent = reports.length + " private report(s).";
    if (!window.findItMatchRefreshTimer) {
        window.findItMatchRefreshTimer = setInterval(loadPageAgain, 60000);
    }
    reports.forEach(report => {
        const card = makeElement("article", "feature-card");
        const heading = makeElement("div", "feature-card-heading");
        const details = makeElement("div");
        details.appendChild(makeElement("span", "eyebrow", report.category || "LOST ITEM"));
        details.appendChild(makeElement("h2", "", report.name));
        details.appendChild(makeElement("span", "report-status", "Active report"));
        details.appendChild(makeElement("p", "muted-copy", report.description || "No description provided."));
        details.appendChild(makeElement("p", "muted-copy", "Last seen: " + report.location + (report.date_lost ? " · " + new Date(report.date_lost + "T00:00:00").toLocaleDateString("en-GB") : "")));
        heading.appendChild(details);

        const actions = makeElement("div", "feature-actions");
        const edit = makeElement("button", "small-action", "Edit report");
        edit.type = "button";
        const remove = makeElement("button", "small-action danger-action", "Delete report");
        remove.type = "button";
        actions.append(edit, remove);
        heading.appendChild(actions);
        card.appendChild(heading);

        const editForm = document.createElement("form");
        editForm.className = "inline-edit-form";
        editForm.hidden = true;
        const fields = [
            ["Item name", "name", report.name],
            ["Description", "description", report.description || ""],
            ["Category", "category", report.category || ""],
            ["Last-seen location", "location", report.location]
        ];
        const inputs = {};
        fields.forEach(([labelText, name, value]) => {
            const label = makeElement("label", "", labelText);
            const input = name === "description" ? document.createElement("textarea") : document.createElement("input");
            input.name = name;
            input.value = value;
            if (name === "description") input.rows = 3;
            if (name === "name" || name === "location") input.required = true;
            label.appendChild(input);
            editForm.appendChild(label);
            inputs[name] = input;
        });
        const dateLabel = makeElement("label", "", "Date lost");
        const dateInput = document.createElement("input");
        dateInput.type = "date";
        dateInput.value = report.date_lost || "";
        dateLabel.appendChild(dateInput);
        editForm.appendChild(dateLabel);
        const save = makeElement("button", "small-action", "Save changes");
        save.type = "submit";
        const cancel = makeElement("button", "small-action secondary-action", "Cancel");
        cancel.type = "button";
        cancel.addEventListener("click", () => editForm.hidden = true);
        editForm.append(save, cancel);

        edit.addEventListener("click", () => editForm.hidden = !editForm.hidden);
        editForm.addEventListener("submit", async event => {
            event.preventDefault();
            save.disabled = true;
            save.textContent = "Saving...";
            const { error: updateError } = await findItClient.rpc("update_own_lost_report", {
                p_item_id: report.id,
                p_name: inputs.name.value.trim(),
                p_description: inputs.description.value.trim(),
                p_category: inputs.category.value.trim(),
                p_location: inputs.location.value.trim(),
                p_date_lost: dateInput.value || null,
                p_photo_url: report.photo_url || null
            });
            if (updateError) {
                alert("Could not update report: " + updateError.message);
                save.disabled = false;
                save.textContent = "Save changes";
                return;
            }
            await loadPageAgain();
        });

        remove.addEventListener("click", async () => {
            if (!confirm("Delete this lost-item report? This cannot be undone.")) return;
            remove.disabled = true;
            const { error: deleteError } = await findItClient
                .from("items").delete().eq("id", report.id).eq("report_type", "lost");
            if (deleteError) {
                alert("Could not delete report: " + deleteError.message);
                remove.disabled = false;
                return;
            }
            if (report.photo_url) {
                const { error: photoError } = await findItClient.storage
                    .from("item-photos")
                    .remove([report.photo_url]);
                if (photoError) console.warn("The report was deleted, but its private photo could not be removed:", photoError.message);
            }
            await loadPageAgain();
        });

        card.appendChild(editForm);
        renderMatches(report, foundItems, card);
        reportsList.appendChild(card);
    });
}

async function loadPageAgain() {
    reportsList.innerHTML = "";
    pageMessage.textContent = "Refreshing your reports...";
    await loadLostReports();
}

const deleteAccountButton = document.getElementById("delete-account-button");
deleteAccountButton.addEventListener("click", async function () {
    const firstCheck = confirm("Permanently delete your FindIt account? This action cannot be undone.");
    if (!firstCheck) return;

    const secondCheck = confirm("Your private lost reports, claims you made and related messages will be deleted. Your found listings will remain public without your identity. Continue?");
    if (!secondCheck) return;

    deleteAccountButton.disabled = true;
    deleteAccountButton.textContent = "Deleting account...";

    try {
        const { data: sessionData, error: sessionError } = await findItClient.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) throw new Error("Your session has expired. Please sign in again.");

        const response = await fetch(SUPABASE_URL + "/functions/v1/delete-account", {
            method: "POST",
            headers: {
                "Authorization": "Bearer " + sessionData.session.access_token,
                "apikey": SUPABASE_PUBLISHABLE_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({})
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Account deletion failed.");

        await findItClient.auth.signOut({ scope: "local" });
        alert("Your FindIt account has been permanently deleted.");
        window.location.href = "index.html";
    } catch (error) {
        console.error(error);
        alert(error.message || "Account deletion failed. Please try again.");
        deleteAccountButton.disabled = false;
        deleteAccountButton.textContent = "Permanently delete my account";
    }
});

loadLostReports().catch(error => {
    console.error(error);
    pageMessage.textContent = "Could not load your reports. Please refresh the page.";
});