// =====================================
// FINDIT - AUTHENTICATION UI
// =====================================

let authNavigationRun = 0;

async function updateAuthNavigation() {
    const run = ++authNavigationRun;
    const accountNav = document.getElementById("account-nav");
    const reportButton = document.querySelector(".report-nav-button");
    if (!accountNav || !window.findItSupabase) return;

    accountNav.innerHTML = "";

    const { data, error } = await window.findItSupabase.auth.getSession();
    if (error) {
        console.error("Could not check login status:", error.message);
        accountNav.innerHTML = '<a class="sign-in" href="auth.html">Sign In</a>';
        return;
    }
    if (run !== authNavigationRun) return;

    if (!data.session) {
        accountNav.innerHTML = '<a class="sign-in" href="auth.html">Sign In</a>';
        if (reportButton) reportButton.hidden = false;
        return;
    }

    const { data: roleData, error: roleError } = await window.findItSupabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.session.user.id)
        .maybeSingle();

    if (run !== authNavigationRun) return;
    if (roleError) {
        console.error("Could not check account role:", roleError.message);
    }

    const isStaff = roleData && ["security", "admin"].includes(roleData.role);
    if (reportButton) reportButton.hidden = Boolean(isStaff);

    const menu = document.createElement("details");
    menu.className = "account-menu";

    const summary = document.createElement("summary");
    summary.textContent = "Account";
    menu.appendChild(summary);

    const dropdown = document.createElement("div");
    dropdown.className = "account-dropdown";

    const links = [];
    if (!isStaff) links.push(["My Lost Reports", "my-lost-reports.html"]);
    links.push(["Claims & Messages", "claims-messages.html"]);
    if (isStaff) links.push(["Security Dashboard", "security-dashboard.html"]);

    links.forEach(([label, href]) => {
        const link = document.createElement("a");
        link.textContent = label;
        link.href = href;
        dropdown.appendChild(link);
    });

    const logout = document.createElement("a");
    logout.href = "#";
    logout.textContent = "Log Out";
    logout.className = "account-logout";
    logout.addEventListener("click", async function(event) {
        event.preventDefault();
        const { error: signOutError } = await window.findItSupabase.auth.signOut();
        if (signOutError) {
            alert("Could not log out: " + signOutError.message);
            return;
        }
        window.location.href = "index.html";
    });
    dropdown.appendChild(logout);
    menu.appendChild(dropdown);
    accountNav.appendChild(menu);
}

updateAuthNavigation();

window.findItSupabase.auth.onAuthStateChange(function() {
    setTimeout(updateAuthNavigation, 0);
});
