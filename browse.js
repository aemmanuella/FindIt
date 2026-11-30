
// =====================================
// FINDIT - BROWSE ITEMS
// =====================================

const itemsContainer = document.getElementById("browse-items-container");
const emptyState = document.getElementById("browse-empty-state");

// Get all found items from Supabase
async function displayBrowseItems() {

    try {

        const foundItems = await window.getFindItFoundItems();

        // Check whether there are any found items
        if (foundItems.length === 0) {

            itemsContainer.hidden = true;
            emptyState.hidden = false;

        } else {

            itemsContainer.hidden = false;
            emptyState.hidden = true;
            itemsContainer.innerHTML = "";

            // Display every found item
            foundItems.forEach(function(item) {

                const card = window.createFindItCard(item);
                itemsContainer.appendChild(card);

            });

        }

    } catch (error) {

        console.error("Could not load items:", error);
        itemsContainer.hidden = true;
        emptyState.hidden = false;
        emptyState.textContent = "Could not load items. Please refresh the page.";

    }

}

displayBrowseItems();
