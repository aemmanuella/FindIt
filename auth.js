
// =====================================
// FINDIT - USER AUTHENTICATION
// =====================================

const authForm = document.getElementById("auth-form");
const authTitle = document.getElementById("auth-title");
const authDescription = document.getElementById("auth-description");
const authSubmit = document.getElementById("auth-submit");
const authMessage = document.getElementById("auth-message");
const authSwitchText = document.getElementById("auth-switch-text");
const authSwitchButton = document.getElementById("auth-switch-button");
const forgotPasswordLink = document.getElementById("forgot-password-link");
const loginOptions = document.getElementById("auth-login-options");
const loginOptionButtons = document.querySelectorAll("[data-auth-mode]");

let isLogin = true;
let loginMode = "student";

function updateLoginMode(mode) {
    loginMode = mode;

    loginOptionButtons.forEach(button => {
        const isActive = button.dataset.authMode === mode;
        button.classList.toggle("active", isActive);
        button.setAttribute("aria-pressed", String(isActive));
    });

    authMessage.textContent = "";
    authTitle.textContent = mode === "security"
        ? "Security Post sign in"
        : "Welcome back";
    authDescription.textContent = mode === "security"
        ? "Sign in with the authorised Security Post account."
        : "Log in to your FindIt account.";
    authSubmit.textContent = mode === "security"
        ? "Access Security Dashboard"
        : "Log In";
}

loginOptionButtons.forEach(button => {
    button.addEventListener("click", function() {
        if (isLogin) {
            updateLoginMode(button.dataset.authMode);
        }
    });
});

// Switch between login and student registration
authSwitchButton.addEventListener("click", function() {
    isLogin = !isLogin;
    authMessage.textContent = "";

    if (isLogin) {
        loginOptions.hidden = false;
        updateLoginMode("student");
        authSwitchText.textContent = "Don't have an account?";
        authSwitchButton.textContent = "Create account";
    } else {
        loginOptions.hidden = true;
        authTitle.textContent = "Create an account";
        authDescription.textContent = "Join your campus community on FindIt.";
        authSubmit.textContent = "Create Account";
        authSwitchText.textContent = "Already have an account?";
        authSwitchButton.textContent = "Log in";
    }
});

// Submit login or registration form
authForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;

    authSubmit.disabled = true;
    authMessage.textContent = "Please wait...";

    try {
        if (isLogin) {
            const { error } = await window.findItSupabase.auth.signInWithPassword({
                email: email,
                password: password
            });

            if (error) {
                throw error;
            }

            if (loginMode === "security") {
                const { data: userData, error: userError } =
                    await window.findItSupabase.auth.getUser();

                if (userError) {
                    throw userError;
                }

                const { data: role, error: roleError } = await window.findItSupabase
                    .from("user_roles")
                    .select("role")
                    .eq("user_id", userData.user.id)
                    .maybeSingle();

                if (roleError) {
                    throw roleError;
                }

                if (!role || !["security", "admin"].includes(role.role)) {
                    await window.findItSupabase.auth.signOut();
                    authMessage.textContent =
                        "This account is not authorised for Security Post access. Please use Student Login.";
                    return;
                }

                authMessage.textContent = "Access granted. Opening Security Dashboard...";
                window.location.href = "security-dashboard.html";
            } else {
                authMessage.textContent = "Login successful! Redirecting...";
                window.location.href = "index.html";
            }

        } else {
            const { data, error } = await window.findItSupabase.auth.signUp({
                email: email,
                password: password,
                options: {
                    emailRedirectTo: window.location.origin + "/index.html"
                }
            });

            if (error) {
                throw error;
            }

            if (data.session) {
                authMessage.textContent =
                    "Account created successfully! Redirecting...";
                window.location.href = "index.html";
            } else {
                authMessage.textContent =
                    "Account created! Please check your email to confirm your account before logging in.";
            }
        }

    } catch (error) {
        authMessage.textContent = error.message;
    } finally {
        authSubmit.disabled = false;
    }
});

// Send a password reset email
if (forgotPasswordLink) {
    forgotPasswordLink.addEventListener("click", async function(event) {
        event.preventDefault();

        const email = document.getElementById("auth-email").value.trim();

        if (!email) {
            authMessage.textContent =
                "Please enter your email address first.";
            return;
        }

        authMessage.textContent = "Sending password reset email...";

        const { error } =
            await window.findItSupabase.auth.resetPasswordForEmail(email, {
                redirectTo: window.location.origin + "/reset-password.html"
            });

        if (error) {
            authMessage.textContent = error.message;
        } else {
            authMessage.textContent =
                "If an account exists for this email, a password reset link will be sent. Please check your inbox.";
        }
    });
}
