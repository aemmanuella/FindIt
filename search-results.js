
// =====================================
// FINDIT - SEARCH RESULTS
// =====================================

// Get the search keyword from the page URL
const urlParameters = new URLSearchParams(window.location.search);
const searchTerm = (urlParameters.get("query") || "").toLowerCase().trim();
console.log("Search term:", searchTerm);

// Get the page elements
const resultsTitle = document.getElementById("results-title");
const resultsDescription = document.getElementById("results-description");
const resultsContainer = document.getElementById("search-results-container");
const emptyResults = document.getElementById("empty-results");

// Search the items retrieved from Supabase
async function displaySearchResults() {

    resultsTitle.textContent = searchTerm
        ? 'Results for "' + searchTerm + '"'
        : "All found items";

    try {

        const allItems = await window.getFindItFoundItems();

        console.log("Items retrieved:", allItems);
        console.log("Item names:", allItems.map(item => item.name));    

        // Find items matching the search keyword
        const matchingItems = allItems.filter(function(item) {

            const searchableInformation = (
                item.name + " " +
                item.description + " " +
                item.location
            ).toLowerCase();

            return searchableInformation.includes(searchTerm);

        });

        // Display matching items
        if (matchingItems.length === 0) {

            resultsContainer.hidden = true;
            emptyResults.hidden = false;

            resultsDescription.textContent = "No matching items were found.";

        } else {

            resultsContainer.hidden = false;
            emptyResults.hidden = true;
            resultsContainer.innerHTML = "";

            resultsDescription.textContent =
                matchingItems.length + " item(s) found matching your search.";

            matchingItems.forEach(function(item) {

                const card = window.createFindItCard(item);
                resultsContainer.appendChild(card);

            });

        }

    } catch (error) {

        console.error("Could not search items:", error);
        resultsContainer.hidden = true;
        emptyResults.hidden = false;
        resultsDescription.textContent =
            "Could not load search results. Please refresh the page.";

    }

}

displaySearchResults();
