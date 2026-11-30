const supabase = window.findItSupabase;
const claimsList = document.getElementById("claims-list");
const pageMessage = document.getElementById("claims-page-message");

function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

async function renderClaimThread(claim, item, currentUser) {
    const card = node("article", "feature-card claim-thread-card");
    const heading = node("div", "feature-card-heading");
    const info = node("div");
    info.appendChild(node("span", "eyebrow", claim.status === "completed" ? "RECOVERED" : "PENDING CLAIM"));
    info.appendChild(node("h2", "", item?.name || "Found item"));
    info.appendChild(node("p", "muted-copy", (item?.recovery_method === "security" ? "Handled by Security Post" : "Handled by finder") + " · " + (claim.status === "completed" ? "Handover completed" : "Handover pending")));
    heading.appendChild(info);
    const view = node("a", "small-action", "View item");
    view.href = "browse.html";
    view.addEventListener("click", () => {
        sessionStorage.setItem("selectedItem", JSON.stringify(item));
        view.href = "item-details.html";
    });
    heading.appendChild(view);
    card.appendChild(heading);

    const thread = node("section", "claim-thread");
    const messagesBox = node("div", "claim-message-list");
    messagesBox.appendChild(node("p", "muted-copy", "Loading messages..."));
    thread.appendChild(messagesBox);

    const form = document.createElement("form");
    form.className = "claim-message-form";
    const label = node("label", "", "Message");
    const input = document.createElement("textarea");
    input.className = "claim-message-input";
    input.maxLength = 2000;
    input.required = true;
    input.placeholder = "Write a message...";
    label.appendChild(input);
    const send = node("button", "claim-button", claim.status === "completed" ? "Conversation closed" : "Send message");
    send.type = "submit";
    send.disabled = claim.status !== "pending";
    form.append(label, send);
    thread.appendChild(form);
    card.appendChild(thread);

    async function refreshMessages() {
        const { data, error } = await supabase.from("claim_messages")
            .select("id, sender_id, message, created_at")
            .eq("claim_id", claim.id)
            .order("created_at", { ascending: true });
        if (error) {
            messagesBox.textContent = "Messages could not be loaded.";
            console.error(error);
            return;
        }
        messagesBox.innerHTML = "";
        if (!data.length) {
            messagesBox.appendChild(node("p", "muted-copy", "No messages yet. Start the conversation to coordinate the handover."));
            return;
        }
        data.forEach(message => {
            const bubble = node("article", "claim-message" + (message.sender_id === currentUser.id ? " mine" : ""));
            const meta = node("div", "claim-message-heading");
            meta.appendChild(node("strong", "", message.sender_id === currentUser.id ? "You" : "Other participant"));
            meta.appendChild(node("span", "", new Date(message.created_at).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })));
            bubble.append(meta, node("p", "", message.message));
            messagesBox.appendChild(bubble);
        });
        messagesBox.scrollTop = messagesBox.scrollHeight;
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();
        const message = input.value.trim();
        if (!message || claim.status !== "pending") return;
        send.disabled = true;
        send.textContent = "Sending...";
        const { error } = await supabase.from("claim_messages").insert({
            claim_id: claim.id,
            sender_id: currentUser.id,
            message
        });
        if (error) {
            alert("Message could not be sent: " + error.message);
        } else {
            input.value = "";
            await refreshMessages();
        }
        send.disabled = false;
        send.textContent = "Send message";
    });

    const refresh = node("button", "message-refresh-button", "Refresh messages");
    refresh.type = "button";
    refresh.addEventListener("click", refreshMessages);
    thread.insertBefore(refresh, messagesBox);
    await refreshMessages();
    claimsList.appendChild(card);
}

async function loadClaims() {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    const user = userData.user;
    if (!user) {
        pageMessage.textContent = "Sign in to view your claims and messages.";
        const link = node("a", "nav-button", "Sign in");
        link.href = "auth.html";
        pageMessage.appendChild(link);
        return;
    }

    const { data: role } = await supabase.from("user_roles")
        .select("role").eq("user_id", user.id).maybeSingle();
    const isSecurityUser = role?.role === "security" || role?.role === "admin";

    const { data: claims, error } = await supabase.from("claims")
        .select("id, item_id, claimant_id, status, created_at")
        .order("created_at", { ascending: false });
    if (error) throw error;

    if (!claims.length) {
        pageMessage.textContent = "You don't have any claim conversations yet.";
        return;
    }

    let displayedClaims = 0;
    for (const claim of claims) {
        const { data: item, error: itemError } = await supabase.from("items")
            .select("id, name, recovery_method, location, status, report_type, user_id")
            .eq("id", claim.item_id)
            .maybeSingle();
        if (itemError) {
            console.warn("Could not load item for claim", itemError);
            continue;
        }
        if (!item) continue;

        const isListingOwner = item.user_id === user.id;
        const isClaimant = claim.claimant_id === user.id;
        if (item.recovery_method === "security" && isListingOwner && !isClaimant && !isSecurityUser) {
            continue;
        }

        await renderClaimThread(claim, item, user);
        displayedClaims += 1;
    }

    pageMessage.textContent = displayedClaims
        ? displayedClaims + " claim conversation(s)."
        : "There are no claim conversations available to this account.";
}

loadClaims().catch(error => {
    console.error(error);
    pageMessage.textContent = "Could not load claims. Check your connection and try again.";
});