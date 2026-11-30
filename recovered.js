
// =====================================
// FINDIT - RECOVERED ITEMS
// =====================================

const itemsContainer = document.getElementById("recovered-items-container");
const emptyState = document.getElementById("recovered-empty-state");

async function displayRecoveredItems() {

    itemsContainer.innerHTML = "<p>Loading recovered items...</p>";
    itemsContainer.hidden = false;
    emptyState.hidden = true;

    // Get recovered found items from Supabase
    const { data: records, error } = await window.findItSupabase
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
            created_at,
            recovered_at
        `)
        .eq("report_type", "found")
        .eq("status", "recovered")
        .order("recovered_at", { ascending: false });

    // Handle errors
    if (error) {
        console.error("Error loading recovered items:", error);

        itemsContainer.innerHTML =
            "<p>Unable to load recovered items. Please refresh the page.</p>";

        return;
    }

    // Show empty state if there are no recovered items
    if (!records || records.length === 0) {

        itemsContainer.hidden = true;
        emptyState.hidden = false;

        return;
    }

    itemsContainer.innerHTML = "";

    // Prepare and display each recovered item
    for (const record of records) {

        let photoURL = "";

        // Get a temporary URL for the private photo
        if (record.photo_url) {

            const { data: photoData, error: photoError } =
                await window.findItSupabase.storage
                    .from("item-photos")
                    .createSignedUrl(record.photo_url, 3600);

            if (photoError) {
                console.error("Error loading item photo:", photoError);
            } else {
                photoURL = photoData.signedUrl;
            }
        }

        // Format the date
        const formattedDate = record.date_found
            ? new Date(record.date_found + "T00:00:00").toLocaleDateString(
                "en-GB",
                {
                    day: "numeric",
                    month: "short",
                    year: "numeric"
                }
            )
            : "";

        // Convert Supabase record into FindIt card format
        const item = {
            id: record.id,
            type: record.report_type,
            name: record.name,
            description: record.description || "",
            category: record.category || "FOUND ITEM",
            location: record.location,
            date: formattedDate,
            recoveryMethod: record.recovery_method,
            photo: photoURL,
            photoPath: record.photo_url,
            status: record.status,
            createdAt: new Date(record.created_at).getTime(),
            recoveredAt: record.recovered_at
                ? new Date(record.recovered_at).getTime()
                : 0
        };

        // Create and display the item card
        const card = window.createFindItCard(item);

        itemsContainer.appendChild(card);
    }

}

// Run when the page loads
displayRecoveredItems();
