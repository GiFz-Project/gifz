class User {
    static Icon = class {
        static get() {
            return localStorage.getItem("icon");
        }
        static set(value) {
            localStorage.setItem("icon", value);
        }
    };

    static generateId(length) {
        let result = '1';
        const characters = '0123456789';
        const charactersLength = characters.length;
        let counter = 0;
        while (counter < length - 1) {
            result += characters.charAt(Math.floor(Math.random() * charactersLength));
            counter += 1;
        }
        return result;
    }

    static Auth = class {
        static retryAt = {};

        static async request(path, body){
            let response = await fetch(path, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(body)
            });

            // the proxy might just send plain text
            let data = await response.json().catch(() => null);
            if(response.status === 429){
                let seconds = Number(response.headers.get("Retry-After") || data?.retryAfter);
                if(seconds > 0 && Number.isFinite(seconds)){
                    this.retryAt[path] = Date.now() + seconds * 1000;
                    throw new Error("Too many attempts. Try again in " + seconds + "s.");
                }
                throw new Error("Too many attempts. Please try again shortly.");
            }

            if(!response.ok || !data || data.error)
                throw new Error(data?.error || "Couldnt reach GiFz. Please try again.");

            return data;
        }

        static async authenticate(path, name, password){
            if(!name || !password) throw new Error("Enter your username and password.");

            let data = await this.request(path, {name, password});
            if(!data.id || !data.name || !data.token) throw new Error("Login failed");

            localStorage.setItem("id", data.id);
            this.setName(data.name);
            this.setToken(data.token);
            return data;
        }

        static async register(name, password){
            return this.authenticate("/register", name, password);
        }

        static async login(name, password){
            return this.authenticate("/login", name, password);
        }

        static clear(){
            for(let key of ["name", "token", "id"]) localStorage.removeItem(key);
            document.querySelector(".header .login").innerText = "Login";
        }

        static headers(){
            let {name, token} = this.get();
            if(!name || !token) return {};
            return {"Authorization": "Bearer " + token, "X-User-Name": name};
        }

        static async logout(){
            let res = await fetch("/logout", {method: "POST", headers: this.headers()});
            if(!res.ok && res.status !== 401) throw new Error("Logout failed");
            this.clear();
            location.reload();
        }

        static async loggedIn() {
            if(!this.get().token || !this.get().name) return {result: false};

            let data = await this.request("/login/verify", this.get());
            if(data.result === false) this.clear();
            if(data.result) document.querySelector(".header .login").innerText = this.get().name;
            return data;
        }

        static async getAccount() {
            let data = await this.request("/account/", this.get());
            return data.account;
        }

        static get() {
            return {
                name: localStorage.getItem("name"),
                token: localStorage.getItem("token")
            };
        }
        static setName(name) {
            localStorage.setItem("name", name)
        }
        static setToken(token) {
            localStorage.setItem("token", token)
        }
    };
}
