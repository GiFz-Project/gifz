import {
    createAccount, hashPassword,
    getAccountFromDbByIdOrName, getAccountRateLimit, getRequestAccount, isAdmin,
    isTerminated,
    sanitizeUsername, validateAccount
} from "../../functions/accounts.mjs";
import {resetPassword} from "../../functions/passwordReset.mjs";
import bcrypt from "bcrypt";
import {randomBytes} from "crypto";
import {db, ipsec, starter} from "../../../index.mjs";
import dSyncRateLimit from "@hackthedev/dsync-ratelimit";

const accountLimits = new dSyncRateLimit({windowMs: 60_000});

function accountLimit(action, limit){
    return (req, res, next) => {
        // registering an account shouldnt use up your login attempts
        let ip = ipsec.getClientIp(req);
        let result = accountLimits.check(action + "/ip/" + ip, limit);
        if(result.ok) result = accountLimits.check(action + "/total", 50);
        if(result.ok) return next();

        let retryAfter = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
        res.set("Retry-After", String(retryAfter));
        return res.status(429).json({error: "Too many attempts", retryAfter});
    };
}

starter.app.get("/permission/check/:perm", starter.express.json(), async (req, res) => {
    try {
        const { perm } = req.params;

        if (!perm)
            return res.status(400).json({ error: "Missing perm parameter", check: false })

        // admins have all perms, always
        if(await isAdmin(req)) return res.status(200).json({ error: null, check: true})


        // todo: actual perm check eventually


        return res.status(200).json({
            error: null,
            check: false
        });

    } catch (err) {
        console.error("register error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

starter.app.post("/account/", starter.express.json(), async (req, res) => {
    try {
        let account = await getRequestAccount(req);
        if(!account) return res.status(403).json({error: "Auth failed"});

        let [stats] = await db.queryDatabase(
            "SELECT COUNT(*) AS uploads, COALESCE(SUM(views), 0) AS views FROM resources WHERE accountId = ?",
            [account.id]
        );

        return res.json({
            error: null,
            account: {
                id: account.id,
                name: account.name,
                ...stats,
                ...await getAccountRateLimit(req)
            }
        });

    } catch (err) {
        console.error("register error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});


starter.app.post("/logout", async (req, res) => {
    let account = await getRequestAccount(req);
    if(!account) return res.status(401).json({error: "Auth failed"});

    // theres only one token per account so this logs you out everywhere
    await db.queryDatabase("UPDATE accounts SET token = ? WHERE rowId = ? AND token = ?", [
        randomBytes(32).toString("hex"), account.rowId, account.token
    ]);
    return res.json({error: null});
});

starter.app.post("/account/reset-password", accountLimit("reset", 8), starter.express.json({limit: "4kb"}), async (req, res) => {
    res.set("Cache-Control", "no-store");
    let {token, password} = req.body ?? {};

    if(typeof password !== "string" || password.length < 8 || Buffer.byteLength(password) > 72)
        return res.status(400).json({error: "Use at least 8 characters and at most 72 bytes for your password."});

    try {
        if(!await resetPassword(db, token, password, hashPassword))
            return res.status(400).json({error: "This link is invalid or expired. Request a new link."});

        return res.json({error: null});
    } catch(err){
        console.error("password reset error:", err.code);
        return res.status(500).json({error: "Couldnt reset your password. Please try again."});
    }
});

starter.app.post("/register", starter.express.json(), accountLimit("register", 3), async (req, res) => {
    try {
        const { name, password } = req.body;

        if (typeof name !== "string" || typeof password !== "string" || !name.trim() || !password)
            return res.status(400).json({ error: "Missing name or password" });

        if(name.length > 64 || sanitizeUsername(name) !== name || /^\d+$/.test(name))
            return res.status(400).json({error: "Use up to 64 letters, numbers, dots, underscores or dashes. Include a non-digit."});

        if(password.length < 8 || Buffer.byteLength(password) > 72)
            return res.status(400).json({error: "Use at least 8 characters and at most 72 bytes for your password"});

        const result = await createAccount(name, password);

        if (result?.error)
            return res.status(400).json({ error: result.error });

        return res.status(200).json({
            error: null,
            id: result.id,
            token: result.token,
            name: result.clearedName
        });

    } catch (err) {
        console.error("register error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

starter.app.post("/login/verify", starter.express.json(), async (req, res) => {
    try {
        const { name, token } = req.body;

        if (typeof name !== "string" || !name || !token)
            return res.status(400).json({ error: "Missing name or password" });

        let result = await validateAccount(name, token)

        return res.status(200).json({
            error: null,
            result
        });

    } catch (err) {
        console.error("login error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

starter.app.post("/login", starter.express.json(), accountLimit("login", 8), async (req, res) => {
    try {
        const { name, password } = req.body;

        if (typeof name !== "string" || typeof password !== "string" || !name.trim() || !password)
            return res.status(400).json({ error: "Missing name or password" });

        const account = await getAccountFromDbByIdOrName(name);
        if (!account)
            return res.status(401).json({ error: "Invalid credentials" });

        if (isTerminated(account.isTerminated))
            return res.status(403).json({ error: "Account terminated" });

        const valid = await bcrypt.compare(password, account.password);
        if (!valid)
            return res.status(401).json({ error: "Invalid credentials" });

        return res.status(200).json({
            error: null,
            id: account.id,
            token: account.token,
            name: account.name
        });

    } catch (err) {
        console.error("login error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});



export default (io) => (socket) => {}