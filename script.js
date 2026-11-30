
// =====================================
// FINDIT - REPORT FORM
// =====================================

// Keep track of the type of report being submitted
let currentReportType = "";

// Get the buttons
const lostButton = document.getElementById("report-lost-button");
const foundButton = document.getElementById("report-found-button");

// Get the popup elements
const reportForm = document.getElementById("report-form");
const formTitle = document.getElementById("form-title");
const formDescription = document.getElementById("form-description");
const closeButton = document.getElementById("close-report-form");

// Get the form fields
const locationLabel = document.getElementById("location-label");
const locationInput = document.getElementById("item-location");
const dateLabel = document.getElementById("date-label");
const dateInput = document.getElementById("item-date");
const recoveryMethodGroup = document.getElementById("recovery-method-group");


// Open the popup
function openForm(type) {

    currentReportType = type;

    reportForm.hidden = false;
    document.body.classList.add("modal-open");

    if (type === "lost") {

        recoveryMethodGroup.hidden = true;
        formTitle.textContent = "Report a lost item";
        formDescription.textContent =
            "Tell us about the item you've misplaced.";

        locationLabel.textContent = "Where did you last see it?";
        locationInput.placeholder = "Where was the item last seen?";

        dateLabel.textContent = "Date lost";

    } else {

        recoveryMethodGroup.hidden = false;
        formTitle.textContent = "Report a found item";
        formDescription.textContent =
            "Help someone get their belongings back.";

        locationLabel.textContent = "Where did you find it?";
        locationInput.placeholder = "Where was the item found?";

        dateLabel.textContent = "Date found";
    }

    // Put the cursor in the first field
    document.getElementById("item-name").focus();
}


// Close the popup
function closeForm() {

    reportForm.hidden = true;
    document.body.classList.remove("modal-open");

}


// Button events
lostButton.addEventListener("click", function() {
    openForm("lost");
});

foundButton.addEventListener("click", function() {
    openForm("found");
});


// Close button
closeButton.addEventListener("click", closeForm);


// Close when clicking outside the popup
reportForm.addEventListener("click", function(event) {

    if (event.target === reportForm) {
        closeForm();
    }

});


// Close when pressing Escape
document.addEventListener("keydown", function(event) {

    if (event.key === "Escape" && !reportForm.hidden) {
        closeForm();
    }

});



// Handle form submission
document.getElementById("item-form").addEventListener("submit", async function(event) {

    event.preventDefault();

    const itemForm = document.getElementById("item-form");
    const submitButton = itemForm.querySelector('button[type="submit"]');

    // Collect the information entered by the user
    const itemName = document.getElementById("item-name").value.trim();
    const itemDescription = document.getElementById("item-description").value.trim();
    const itemLocation = document.getElementById("item-location").value.trim();
    const itemDate = document.getElementById("item-date").value;
    const itemPhoto = document.getElementById("item-photo").files[0];
    const recoveryMethod = document.getElementById("recovery-method").value;

    if (!currentReportType) {
        alert("Please choose whether you are reporting a lost or found item.");
        return;
    }

    // Check whether the user is signed in
    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";

    let uploadedPhotoPath = null;

    try {

        const { data: userData, error: userError } =
            await window.findItSupabase.auth.getUser();

        if (userError) throw userError;

        const user = userData.user;

        if (!user) {
            alert("Please sign in before submitting a report.");
            window.location.href = "auth.html";
            return;
        }

        // Check the selected photo
        if (itemPhoto) {

            const allowedTypes = [
                "image/jpeg",
                "image/png",
                "image/webp"
            ];

            if (!allowedTypes.includes(itemPhoto.type)) {
                throw new Error("Please upload a JPG, PNG or WebP image.");
            }

            if (itemPhoto.size > 5 * 1024 * 1024) {
                throw new Error("Your photo must be smaller than 5 MB.");
            }

            // Create a unique file path inside the user's folder
            const fileExtension = itemPhoto.type === "image/jpeg"
                ? "jpg"
                : itemPhoto.type.split("/")[1];

            uploadedPhotoPath =
                user.id + "/" +
                currentReportType + "/" +
                Date.now() + "-" +
                Math.random().toString(36).slice(2, 8) +
                "." + fileExtension;

            // Upload the photo to Supabase Storage
            const { error: uploadError } =
                await window.findItSupabase.storage
                    .from("item-photos")
                    .upload(uploadedPhotoPath, itemPhoto, {
                        cacheControl: "3600",
                        upsert: false
                    });

            if (uploadError) throw uploadError;
        }

        // Prepare the report for the database
        const newReport = {
            user_id: user.id,
            report_type: currentReportType,
            name: itemName,
            description: itemDescription,
            location: itemLocation,
            date_found: currentReportType === "found" ? itemDate : null,
            date_lost: currentReportType === "lost" ? itemDate : null,
            recovery_method: currentReportType === "found"
                ? recoveryMethod
                : null,
            photo_url: uploadedPhotoPath
        };

        // Save the report in the Supabase items table
        const { error: insertError } =
            await window.findItSupabase
                .from("items")
                .insert([newReport]);

        if (insertError) throw insertError;

        await displayFoundItems();

        alert("Your report has been submitted successfully!");

        // Close and reset the form
        closeForm();
        itemForm.reset();
        currentReportType = "";

    } catch (error) {

        console.error("Report submission error:", error);

        // Remove the uploaded photo if saving the report failed
        if (uploadedPhotoPath) {
            const { error: deleteError } =
                await window.findItSupabase.storage
                    .from("item-photos")
                    .remove([uploadedPhotoPath]);

            if (deleteError) {
                console.error("Photo cleanup error:", deleteError);
            }
        }

        alert("Your report could not be submitted: " + error.message);

    } finally {

        submitButton.disabled = false;
        submitButton.textContent = "Submit report";

    }

});

// Display submitted found items on the homepage
// Display the three most recently found items on the homepage
async function displayFoundItems() {

    const itemsContainer = document.getElementById("items-container");

    try {

        // Wait for the items to arrive from Supabase
        const allItems = await window.getFindItFoundItems();

        const recentItems = allItems.slice(0, 3);

        itemsContainer.innerHTML = "";

        recentItems.forEach(function(item) {
            itemsContainer.appendChild(window.createFindItCard(item));
        });

    } catch (error) {

        console.error("Could not load homepage items:", error);
        itemsContainer.textContent = "Could not load items. Please refresh the page.";

    }

}


// Display saved reports when the page loads
displayFoundItems();

// =====================================
// SEARCH FOR ITEMS
// =====================================

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");

searchForm.addEventListener("submit", function(event) {

    event.preventDefault();

    const searchTerm = searchInput.value.trim();

    // Open the search results page
    window.location.href =
        "search-results.html?query=" + encodeURIComponent(searchTerm);

});
