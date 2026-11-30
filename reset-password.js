// =====================================
// FINDIT - PASSWORD RESET
// =====================================

const resetForm = document.getElementById("reset-password-form");
const resetMessage = document.getElementById("reset-message");
const resetSubmit = document.getElementById("reset-submit");

resetForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const password = document.getElementById("new-password").value;
    const confirmPassword = document.getElementById("confirm-password").value;

    if (password !== confirmPassword) {
        resetMessage.textContent = "Your passwords do not match.";
        return;
    }

    resetSubmit.disabled = true;
    resetMessage.textContent = "Updating your password...";

    const { data, error } =
        await window.findItSupabase.auth.updateUser({
            password: password
        });

    if (error) {
        resetMessage.textContent = error.message;
        resetSubmit.disabled = false;
        return;
    }

    resetMessage.textContent =
        "Your password has been updated. You can now log in.";

    resetSubmit.disabled = false;

    setTimeout(function() {
        window.location.href = "auth.html";
    }, 2000);
});