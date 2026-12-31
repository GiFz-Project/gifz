import fs from "fs";
import mysql from "mysql2/promise";
import {createPasswordReset} from "./modules/functions/passwordReset.mjs";

async function main(){
    let name = process.argv[2]?.trim();
    if(!name || name === "--help" || process.argv.length !== 3){
        console.log("Usage: bun reset-password.mjs <username>");
        if(name !== "--help") process.exitCode = 1;
        return;
    }

    // dont import index.mjs here or it'll start a second server
    let config = JSON.parse(fs.readFileSync(new URL("./configs/config.json", import.meta.url), "utf8"));
    let origin = process.env.GIFZ_URL || config.instance?.url;
    if(!origin || !URL.canParse(origin) || new URL(origin).protocol !== "https:"){
        console.error("Set instance.url in configs/config.json to the public HTTPS address of GiFz.");
        process.exitCode = 1;
        return;
    }

    let db = await mysql.createConnection({
        host: config.sql.host,
        port: config.sql.port,
        user: config.sql.user,
        password: config.sql.pass,
        database: config.sql.db
    });

    try {
        let token = await createPasswordReset(db, name);
        if(!token){
            console.error("No active account found for this username.");
            process.exitCode = 1;
            return;
        }

        let url = new URL("/reset-password.html", new URL(origin).origin);
        url.hash = token;
        console.log("This link works once and expires in 15 minutes. Keep it private.");
        console.log(url.href);
    } finally {
        await db.end();
    }
}

main().catch(err => {
    console.error("Couldnt create reset link:", err.code || "Check the GiFz configuration.");
    process.exitCode = 1;
});
