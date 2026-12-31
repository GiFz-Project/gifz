import {db, storagePath} from "../../index.mjs";
import fs from "fs";
import path from "path";

export function dynamicFilterResources(resource) {
    const tags = resource?.tags?.split(",") ?? [];
    if(!tags) return resource;

    // so the idea is that if something is not marked as nsfw explicitly but the tag has it then it will be nsfw or sensitive based on tags
    if(!resource?.isNSFW) resource.isNSFW = tags.includes("nsfw");
    if(!resource?.isSensitive) resource.isSensitive = tags.includes("sensitive");

    return resource;
}

export async function getResources(timestamp = null, limit = 100, filters = {}) {
    const where = [];
    const params = [];

    if (timestamp) {
        where.push("created >= ?");
        params.push(timestamp);
    }

    // filter before we limit the results or older pending uploads wont show up
    if(filters.status === "blocked"){
        where.push("isBlocked = 1");
    } else if(["approved", "pending"].includes(filters.status)){
        where.push("isBlocked = 0 AND status = ?");
        params.push(filters.status);
    }

    if(["gif", "image"].includes(filters.type)){
        where.push("type = ?");
        params.push(filters.type);
    }

    if(typeof filters.search === "string" && filters.search.trim()){
        where.push("(INSTR(fileHash, ?) OR INSTR(tags, ?))");
        let search = filters.search.trim();
        params.push(search, search);
    }

    let resources = await db.queryDatabase(
        `
        SELECT *
        FROM resources
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY created DESC, rowId DESC
        LIMIT ${limit}
        `,
        params
    );

    return await Promise.all(
        resources.map(async (resource) => await dynamicFilterResources(resource))
    );
}

export async function deleteResource(hash, rowId) {
    if(!hash) throw new Error(`${hash} not found`);

    let result = await db.queryDatabase(
        `
        DELETE FROM resources WHERE fileHash = ? AND rowId = ?
        `,
        [hash, rowId]
    );

    if(result.affectedRows) deleteAllVariants(hash)
}

export function deleteAllVariants(hash) {
    const files = fs.readdirSync(storagePath);

    const original = files.find(f => f === hash || f.startsWith(hash + "."));
    if (!original) return;

    const ext = original.includes(".") ? original.split(".").pop() : null;

    const variants = [
        ext ? `${hash}.${ext}` : hash,
        ext ? `${hash}_medium.${ext}` : `${hash}_medium`,
        ext ? `${hash}_preview.${ext}` : `${hash}_preview`,
    ];

    for (const name of variants) {
        const p = path.join(storagePath, name);
        if (fs.existsSync(p)) fs.unlinkSync(p);
    }
}


export async function searchResource(hash) {
    if(!hash) throw new Error("No hash in search")

    let resources = await db.queryDatabase(
        `
        SELECT *
        FROM resources
        WHERE fileHash LIKE ?
        `,
        [`%${hash}%`]
    );

    return await Promise.all(
        resources.map(async (resource) => await dynamicFilterResources(resource))
    );
}
