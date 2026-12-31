import {open} from "fs/promises";
import path from "path";
import {db, storagePath} from "../../index.mjs";
import {config} from "./configHelper.mjs";
import Logger from "@hackthedev/terminal-logger"
import DateTools from "@hackthedev/datetools";
import {isAdmin} from "./accounts.mjs";
import {dynamicFilterResources} from "./resources.mjs";

let startedViewJob = false;

export async function runResourceViewJob(skipInterval = false, intervalMs = 5 * 60_000, batchLimit = 1000) {
    if (startedViewJob === true) throw new Error("Job already started");

    setInterval(async () => {
        await processViews();
    }, intervalMs);

    if (skipInterval) {
        await processViews();
    }

    startedViewJob = true;

    async function processViews() {
        try {
            const rows = await db.queryDatabase(
                `
                    SELECT DISTINCT resourceId
                    FROM resource_views
                    WHERE status = 'pending' LIMIT ?
                `,
                [batchLimit]
            );

            for (const r of rows) {
                Logger.info(`Processing views of resource ${r.resourceId}`);
                await processResourceViews(r.resourceId, batchLimit);
            }
        } catch (err) {
            console.error("runResourceViewJob error:", err);
        }
    }
}

export async function getSafeResource(req, resource) {
    if(!resource) return null;
    resource = structuredClone(resource)
    if (!await isAdmin(req)) {
        if (resource.isBlocked) return null;
        if (resource.status !== "approved") return null;

        if (resource.hasOwnProperty("ip")) delete resource.ip
        if (resource.hasOwnProperty("country_code")) delete resource.country_code
    }
    return resource;
}

export async function addResourceView(rowId, country_code) {
    if (!rowId) throw new Error("Resource id not specified");
    await db.queryDatabase(
        `INSERT
        IGNORE INTO resource_views (resourceId, status, country_code) VALUES (?, 'pending', ?)`,
        [rowId, country_code || "unkown"]
    );
}

export async function processResourceViews(rowId, limit = 1000) {
    if (!rowId) throw new Error("Resource id was not specified when processing views");

    const rows = await db.queryDatabase(
        `
            SELECT rowId
            FROM resource_views
            WHERE resourceId = ?
              AND status = 'pending' LIMIT ?
        `,
        [rowId, limit]
    );

    if (!rows.length) return 0;

    const ids = rows.map(r => r.rowId);
    const count = ids.length;

    await db.queryDatabase(
        `
            UPDATE resources
            SET views = views + ?
            WHERE rowId = ?
        `,
        [count, rowId]
    );

    const placeholders = ids.map(() => "?").join(",");

    await db.queryDatabase(
        `
            UPDATE resource_views
            SET status = 'processed'
            WHERE rowId IN (${placeholders})
        `,
        ids
    );

    return count;
}

const gifSizes = new Map();

async function getGalleryResource(resource){
    // reserve the space before the browser actually loads the gif
    let hash = resource.fileHash;
    if(!gifSizes.has(hash)){
        let file;
        try {
            file = await open(path.join(storagePath, hash + ".gif"), "r");
            let header = Buffer.alloc(10);
            await file.read(header, 0, 10, 0);
            let width = header.readUInt16LE(6);
            let height = header.readUInt16LE(8);
            if(width && height){
                if(gifSizes.size >= 5000) gifSizes.delete(gifSizes.keys().next().value);
                gifSizes.set(hash, {width, height});
            }
        } catch(err){
            if(err.code !== "ENOENT") console.error(err);
        } finally {
            await file?.close();
        }
    }
    return dynamicFilterResources({...resource, ...gifSizes.get(hash)});
}

export async function getGifByHash(hash, filter = true) {
    if (!hash) throw new Error("Hash not specified");

    let gifRow = await db.queryDatabase(`SELECT resources.*, accounts.name AS uploader
                                         FROM resources LEFT JOIN accounts ON accounts.id = resources.accountId
                                         WHERE fileHash = ?`, [hash]);
    if (gifRow?.length === 0) return null;
    if(!filter) return gifRow[0];
    return dynamicFilterResources(gifRow[0]);
}

export async function getNewGIFS(limit = 20, timestamp = null, offset = 0) {
    const where = [
        "IsBlocked = 0",
        "status = 'approved'",
        "type = 'gif'"
    ];

    const params = [];

    if (timestamp) {
        where.push("created < ?");
        params.push(timestamp);
    }

    limit = Number(limit);
    if(!Number.isInteger(limit) || limit <= 0) limit = 20;
    limit = Math.min(limit, 150);
    offset = Number(offset);
    if(!Number.isSafeInteger(offset) || offset < 0) offset = 0;

    let resources = await db.queryDatabase(
        `
            SELECT *
            FROM resources
            WHERE ${where.join(" AND ")}
            ORDER BY created DESC, rowId DESC
                LIMIT ${limit} OFFSET ${offset}
        `,
        params
    );

    return await Promise.all(
        resources.map(getGalleryResource)
    );
}

export async function updateResource(hash, key, value) {
    if (!hash) throw new Error("Hash not specified");
    if (!key) throw new Error("Key not specified");
    if (!value) throw new Error("Value not specified");

    let result = await db.queryDatabase(
        `
            UPDATE resources
            SET ${key} = ?
            WHERE fileHash = ?
        `,
        [value, hash]
    );

    return result?.affectedRows;
}

export async function getPopularGIFS(limit = 20, timestamp = null, offset = 0) {
    const where = [
        "IsBlocked = 0",
        "status = 'approved'",
        "type = 'gif'"
    ];

    const params = [];

    // ok so if we have no custom timestamp set we're gonna fetch
    // the latest and use that for the trending duration
    if (!timestamp) {
        const latestUpload = await db.queryDatabase(
            `
                SELECT MAX(created) AS latestCreated
                FROM resources
                WHERE IsBlocked = 0
                  AND status = 'approved'
                  AND type = 'gif'
            `,
            []
        );

        const latestTimestamp = Number(latestUpload?.[0]?.latestCreated);

        if (latestTimestamp) {
            timestamp = latestTimestamp - config.uploads.trending_duration * 24 * 60 * 60 * 1000;
        }
    }

    // hard cap limit number
    limit = Number(limit);
    if(!Number.isInteger(limit) || limit <= 0) limit = 20;
    limit = Math.min(limit, 150);
    offset = Number(offset);
    if(!Number.isSafeInteger(offset) || offset < 0) offset = 0;


    if (timestamp) {
        params.push(timestamp);
    }

    let resources = await db.queryDatabase(
        `
            SELECT *
            FROM resources
            WHERE ${where.join(" AND ")}
            ORDER BY
                ${timestamp ? "CASE WHEN created >= ? THEN 0 ELSE 1 END," : ""}
                views DESC, rowId DESC
            LIMIT ${limit} OFFSET ${offset}
        `,
        params
    );

    return await Promise.all(
        resources.map(getGalleryResource)
    );
}

export async function searchPopularGifs(search, timestamp = null, limit = 20, offset = 0) {
    if (!search || !search?.length) return await getPopularGIFS(limit, timestamp);

    const tags = search
        .map(t => t.trim().toLowerCase())
        .filter(Boolean);

    if (!tags.length) return [];

    const tagClauses = tags.map(() => "FIND_IN_SET(?, tags)").join(" AND ");
    const params = [...tags];

    const where = [
        "IsBlocked = 0",
        "status = 'approved'",
        "type = 'gif'",
        `(${tagClauses})`
    ];

    if (timestamp) {
        where.push("created >= ?");
        params.push(timestamp);
    }

    // hard cap limit number
    limit = Number(limit);
    if(!Number.isInteger(limit) || limit <= 0) limit = 20;
    limit = Math.min(limit, 150);
    offset = Number(offset);
    if(!Number.isSafeInteger(offset) || offset < 0) offset = 0;

    const gifs = await db.queryDatabase(
        `
            SELECT *
            FROM resources
            WHERE ${where.join(" AND ")}
            ORDER BY views DESC, rowId DESC
                LIMIT ${limit} OFFSET ${offset}
        `,
        params
    );

    return await Promise.all(
        gifs.map(getGalleryResource)
    );
}
