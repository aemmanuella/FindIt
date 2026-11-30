
// =====================================
// FINDIT - AUTHENTICATION UI
// =====================================

const authLink = document.getElementById("auth-link");

async function updateAuthNavigation() {
    if (!authLink) return;

    const { data, error } =
        await window.findItSupabase.auth.getSession();

    if (error) {
        console.error("Could not check login status:", error.message);
        return;
    }

    if (data.session) {
        authLink.textContent = "Log Out";
        authLink.href = "#";

        authLink.onclick = async function(event) {
            event.preventDefault();

            const { error } =
                await window.findItSupabase.auth.signOut();

            if (error) {
                alert("Could not log out: " + error.message);
                return;
            }

            window.location.href = "index.html";
        };

    } else {
        authLink.textContent = "Sign In";
        authLink.href = "auth.html";
        authLink.onclick = null;
    }
}

// Check login status when the page loads
updateAuthNavigation();

// Update navigation when authentication changes
window.findItSupabase.auth.onAuthStateChange(function() {
    updateAuthNavigation();
});
