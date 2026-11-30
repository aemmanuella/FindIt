// =====================================
// FINDIT - AUTHENTICATION UI
// =====================================

let authNavigationRun = 0;

async function updateAuthNavigation() {
    const run = ++authNavigationRun;
    const nav = document.querySelector(".nav-container nav");
    if (!nav || !window.findItSupabase) return;

    let authLink = document.getElementById("auth-link");
    if (!authLink) {
        authLink = document.createElement("a");
        authLink.id = "auth-link";
        nav.appendChild(authLink);
    }

    const { data, error } = await window.findItSupabase.auth.getSession();
    if (error) {
        console.error("Could not check login status:", error.message);
        return;
    }
    if (run !== authNavigationRun) return;

    // Remove links from a previous auth state before adding the current set.
    nav.querySelectorAll("[data-account-nav]").forEach(link => link.remove());

    if (data.session) {
        authLink.textContent = "Log Out";
        authLink.href = "#";
        authLink.onclick = async function(event) {
            event.preventDefault();
            const { error: signOutError } = await window.findItSupabase.auth.signOut();
            if (signOutError) {
                alert("Could not log out: " + signOutError.message);
                return;
            }
            window.location.href = "index.html";
        };

        const links = [
            ["My Lost Reports", "my-lost-reports.html"],
            ["Claims & Messages", "claims-messages.html"]
        ];
        links.forEach(([label, href]) => {
            const link = document.createElement("a");
            link.textContent = label;
            link.href = href;
            link.dataset.accountNav = "true";
            nav.insertBefore(link, authLink);
        });

        const { data: role } = await window.findItSupabase
            .from("user_roles")
            .select("role")
            .eq("user_id", data.session.user.id)
            .maybeSingle();

        if (run !== authNavigationRun) return;
        if (role && ["security", "admin"].includes(role.role)) {
            const securityLink = document.createElement("a");
            securityLink.textContent = "Security Dashboard";
            securityLink.href = "security-dashboard.html";
            securityLink.dataset.accountNav = "true";
            nav.insertBefore(securityLink, authLink);
        }
    } else {
        authLink.textContent = "Sign In";
        authLink.href = "auth.html";
        authLink.onclick = null;
    }
}

updateAuthNavigation();

window.findItSupabase.auth.onAuthStateChange(function() {
    // Defer follow-up Supabase calls until after the auth callback finishes.
    setTimeout(updateAuthNavigation, 0);
});
