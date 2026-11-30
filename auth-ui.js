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
        if (run !== authNavigationRun) return;
        accountNav.innerHTML = '<a class="sign-in" href="auth.html">Sign In</a>';
        if (reportButton) reportButton.hidden = false;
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
    if (!isStaff) {
        links.push(["My Lost Reports", "my-lost-reports.html"]);
        links.push(["Delete Account", "my-lost-reports.html#account-danger-zone"]);
    }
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

function setupMobileNavigation() {
    const toggle = document.querySelector(".mobile-nav-toggle");
    const container = document.querySelector(".nav-container");
    const navigation = document.getElementById("main-navigation");

    if (!toggle || !container || !navigation) return;

    toggle.addEventListener("click", function() {
        const isOpen = container.classList.toggle("nav-open");
        toggle.setAttribute("aria-expanded", String(isOpen));
        const label = toggle.querySelector(".menu-label");
        const icon = toggle.querySelector(".menu-icon");
        if (label) label.textContent = isOpen ? "Close" : "Menu";
        if (icon) icon.textContent = isOpen ? "×" : "☰";
    });

    navigation.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", function() {
            container.classList.remove("nav-open");
            toggle.setAttribute("aria-expanded", "false");
            const label = toggle.querySelector(".menu-label");
            const icon = toggle.querySelector(".menu-icon");
            if (label) label.textContent = "Menu";
            if (icon) icon.textContent = "☰";
        });
    });
}

setupMobileNavigation();
updateAuthNavigation();

if (window.findItSupabase && window.findItSupabase.auth) {
    window.findItSupabase.auth.onAuthStateChange(function() {
        setTimeout(updateAuthNavigation, 0);
    });
}
