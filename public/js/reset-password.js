function initPasswordReset(){
    let token = location.hash.slice(1);
    history.replaceState(null, "", location.pathname);
    if(!/^[a-f0-9]{64}$/.test(token)) return;

    let form = document.querySelector(".login-container");
    let submit = form.querySelector("button");
    let error = form.querySelector(".login-error");
    let status = document.querySelector("[role=status]");
    status.hidden = true;
    form.hidden = false;
    form.elements.password.focus();

    form.onsubmit = async e => {
        e.preventDefault();
        if(submit.disabled) return;
        submit.disabled = true;
        error.hidden = true;

        try {
            let password = form.elements.password.value;
            if(password !== form.elements.repeat.value) throw new Error("Passwords dont match.");

            let response = await fetch("/account/reset-password", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({token, password})
            });

            let data = await response.json().catch(() => null);
            if(response.status === 429 && data?.retryAfter)
                throw new Error("Too many attempts. Try again in " + data.retryAfter + "s.");
            if(!response.ok || !data || data.error)
                throw new Error(data?.error || "Couldnt reset your password. Please try again.");

            token = null;
            form.reset();
            form.hidden = true;
            document.querySelector("h1").innerText = "Password changed";
            status.innerText = "You can now log in with your new password.";
            status.hidden = false;
        } catch(err){
            error.innerText = err.message;
            error.hidden = false;
            submit.disabled = false;
        }
    };
}

initPasswordReset();
