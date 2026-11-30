
// =====================================
// FINDIT - SHARED ITEM DATA
// =====================================

// Get all active found items from Supabase
window.getFindItFoundItems = async function() {

    // Fetch found items that have not been recovered
    const { data, error } = await window.findItSupabase
        .from("items")
        .select(`
            id,
            report_type,
            name,
            description,
            category,
            location,
            date_found,
            recovery_method,
            photo_url,
            status,
            security_received_at,
            owner_deleted_at,
            created_at
        `)
        .eq("report_type", "found")
        .neq("status", "recovered")
        .order("created_at", { ascending: false });

    if (error) {
        throw error;
    }

    // Convert database records into the format used by FindIt
    const items = await Promise.all(data.map(async function(record) {

        let photo = "";

        // Generate a temporary link for the private photo
        if (record.photo_url) {

            const { data: photoData, error: photoError } =
                await window.findItSupabase.storage
                    .from("item-photos")
                    .createSignedUrl(record.photo_url, 3600);

            if (photoError) {
                console.error("Could not load item photo:", photoError.message);
            } else {
                photo = photoData.signedUrl;
            }
        }

        // Format the date for display
        let formattedDate = "";

        if (record.date_found) {
            formattedDate = new Date(
                record.date_found + "T00:00:00"
            ).toLocaleDateString("en-NG", {
                day: "numeric",
                month: "short",
                year: "numeric"
            });
        }

        return {
            id: record.id,
            type: record.report_type,
            name: record.name,
            description: record.description || "",
            category: record.category || "FOUND ITEM",
            location: record.location,
            date: formattedDate,
            recoveryMethod: record.recovery_method,
            securityReceivedAt: record.security_received_at,
            ownerDeletedAt: record.owner_deleted_at,
            photo: photo,
            photoPath: record.photo_url,
            status: record.status,
            createdAt: new Date(record.created_at).getTime()
        };

    }));

    return items;
};


// Create a reusable item card
window.createFindItCard = function(item) {

    const card = document.createElement("article");
    card.className = "item-card";
    card.style.cursor = "pointer";
    card.setAttribute("role", "link");
    card.tabIndex = 0;

    // Open the details page when clicked
    function openDetails() {

        sessionStorage.setItem("selectedItem", JSON.stringify(item));
        window.location.href = "item-details.html";

    }

    card.addEventListener("click", openDetails);

    card.addEventListener("keydown", function(event) {

        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openDetails();
        }

    });

    // Image section
    const imageContainer = document.createElement("div");
    imageContainer.className = "item-image";

    if (item.photo) {
        const image = document.createElement("img");
        image.src = item.photo;
        image.alt = item.name;
        imageContainer.appendChild(image);
    }

    // Recovery status
    const status = document.createElement("span");

    if (item.status === "recovered") {
        status.className = "status security";
        status.textContent = "Recovered";
    } else if (item.ownerDeletedAt && !item.securityReceivedAt) {
        status.className = "status security";
        status.textContent = "Awaiting security transfer";
    } else if (item.recoveryMethod === "security" && item.securityReceivedAt) {
        status.className = "status security";
        status.textContent = "At security";
    } else if (item.recoveryMethod === "security") {
        status.className = "status security";
        status.textContent = "Awaiting security receipt";
    } else {
        status.className = "status finder";
        status.textContent = "With finder";
    }

    imageContainer.appendChild(status);

    // Item information
    const itemInfo = document.createElement("div");
    itemInfo.className = "item-info";

    const category = document.createElement("span");
    category.className = "item-category";
    category.textContent = item.category || "FOUND ITEM";

    const name = document.createElement("h3");
    name.textContent = item.name;

    const description = document.createElement("p");
    description.className = "item-location";
    description.textContent = item.description;

    const location = document.createElement("p");
    location.className = "item-location";
    location.textContent = "Found at: " + item.location;

    const date = document.createElement("p");
    date.className = "item-location";
    date.textContent = "Date found: " + item.date;

    itemInfo.appendChild(category);
    itemInfo.appendChild(name);
    itemInfo.appendChild(description);
    itemInfo.appendChild(location);
    itemInfo.appendChild(date);

    card.appendChild(imageContainer);
    card.appendChild(itemInfo);

    return card;

};
