import {createHash, randomBytes} from "crypto";

function getResetHash(token){
    return createHash("sha256").update(token).digest("hex");
}

export async function createPasswordReset(db, name){
    let token = randomBytes(32).toString("hex");

    // only keep the last link for each account
    let [result] = await db.execute(
        `INSERT INTO password_resets (accountRowId, tokenHash, expires)
         SELECT rowId, ?, UNIX_TIMESTAMP() + 900 FROM accounts
         WHERE name = ? AND isTerminated = 0
         ON DUPLICATE KEY UPDATE tokenHash = VALUES(tokenHash), expires = VALUES(expires)`,
        [getResetHash(token), name]
    );

    if(!result.affectedRows) return null;
    return token;
}

export async function resetPassword(db, token, password, hashPassword){
    if(typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return false;

    let hash = getResetHash(token);
    let [reset] = await db.queryDatabase(
        "SELECT accountRowId FROM password_resets WHERE tokenHash = ? AND expires > UNIX_TIMESTAMP()",
        [hash]
    );
    if(!reset) return false;

    // check the link again after hashing in case it got used or replaced in the meantime
    let passwordHash = await hashPassword(password);
    let result = await db.queryDatabase(
        `UPDATE accounts a JOIN password_resets r ON a.rowId = r.accountRowId
         SET a.password = ?, a.token = ?, r.tokenHash = NULL, r.expires = 0
         WHERE r.accountRowId = ? AND r.tokenHash = ? AND r.expires > UNIX_TIMESTAMP()
         AND a.isTerminated = 0`,
        [passwordHash, randomBytes(32).toString("hex"), reset.accountRowId, hash]
    );

    return result.affectedRows > 0;
}
