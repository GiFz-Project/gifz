import {getTags} from "../../functions/uploads.mjs";
import {db, starter} from "../../../index.mjs";
import {deleteResource, dynamicFilterResources, getResources, searchResource} from "../../functions/resources.mjs";
import {getRequestAccount, isAdmin} from "../../functions/accounts.mjs";
import {config} from "../../functions/configHelper.mjs";
import DateTools from "@hackthedev/datetools";
import {getGifByHash, getSafeResource, updateResource} from "../../functions/gifHelper.mjs";
import dSyncRateLimit from "@hackthedev/dsync-ratelimit";

const rateLimiter = new dSyncRateLimit({
    windowMs: (60_000 * 10),
    getBlockUntil: async (req) => {
        if(await isAdmin(req)) return null;
        return DateTools.getDateFromOffset("10 minutes");
    },
    getTotalLimit: async (req) => {
        if(await isAdmin(req)) return Infinity;
        return 2;
    }
});

starter.app.get("/account/uploads", async (req, res) => {
    let account = await getRequestAccount(req);
    if(!account) return res.status(401).json({error: "Login required"});

    let before = Number(req.query.before ?? Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)) return res.status(400).json({error: "Invalid cursor"});

    let resources = await db.queryDatabase(
        `SELECT rowId, fileHash, tags, status, isBlocked, views, created, type
         FROM resources WHERE accountId = ? AND rowId < ?
         ORDER BY rowId DESC LIMIT 25`,
        [account.id, before]
    );
    return res.json({resources});
});

starter.app.get("/resources/list{/:timestamp}", async (req, res) => {
    try {
        if(!await isAdmin(req)) return res.status(403).json({error: "Denied"});
        const timestamp = req.params.timestamp
            ? Number(req.params.timestamp)
            : null;

        if (req.params.timestamp && Number.isNaN(timestamp)) {
            return res.status(400).json({ error: "Invalid timestamp" });
        }

        res.set("Cache-Control", "private, no-store");
        const resources = await getResources(timestamp, 100, req.query);
        return res.status(200).json({ error: null, resources });

    } catch (err) {
        console.error("getResources error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});


starter.app.get("/resources/search/:hash", async (req, res) => {
    try {
        const hash = req.params?.hash;
        if(!hash) return res.status(400).json({ error: "Missing hash" });


        let resource = await searchResource(hash);
        if(resource?.length === 0) return res.status(404).json({ error: "Resource Not Found" });

        resource = await Promise.all(
            resource.map(async (gif) => await getSafeResource(req, gif))
        );

        return res.status(200).json({ error: null, resource });

    } catch (err) {
        console.error("searchResource error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});


async function getViewerResource(req, hash){
    let gif = await getGifByHash(hash, false);
    if(!gif) return null;

    // keep the actual flags separate since tags can mark a gif as sensitive etc as well
    if(await isAdmin(req)){
        gif.edit = {
            rowId: gif.rowId,
            status: gif.status,
            isBlocked: !!gif.isBlocked,
            isNSFW: !!gif.isNSFW,
            isSensitive: !!gif.isSensitive,
            tags: gif.tags
        };
    }

    return getSafeResource(req, dynamicFilterResources(gif));
}

starter.app.post("/resource/update/:hash", starter.express.json({limit: "16kb"}), async (req, res) => {
    if(!await isAdmin(req)) return res.status(403).json({error: "Denied"});

    let {hash} = req.params;
    let {previous, changes} = req.body ?? {};
    if(!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(previous?.rowId) ||
        typeof previous.tags !== "string" || typeof previous.status !== "string" ||
        !["approved", "pending"].includes(changes?.status) || typeof changes.tags !== "string")
        return res.status(400).json({error: "Invalid update"});

    for(let key of ["isNSFW", "isSensitive", "isBlocked"]){
        if(typeof changes[key] !== "boolean" || typeof previous[key] !== "boolean")
            return res.status(400).json({error: "Invalid flag"});
    }

    let tags = changes.tags.split(",").map(tag => tag.trim()).filter(Boolean);
    if(tags.length > config.uploads.max_tags || tags.some(tag => tag.length > 64))
        return res.status(400).json({error: "Too many tags or tag too long"});

    // dont overwrite changes from another admin while the viewer was open
    let result = await db.queryDatabase(
        `UPDATE resources SET status = ?, isBlocked = ?, isNSFW = ?, isSensitive = ?, tags = ?
         WHERE fileHash = ? AND rowId = ? AND status = ? AND isBlocked = ?
         AND isNSFW = ? AND isSensitive = ? AND BINARY tags = BINARY ?`,
        [
            changes.status, Number(changes.isBlocked), Number(changes.isNSFW), Number(changes.isSensitive),
            getTags(changes.tags, config.uploads.max_tags), hash, previous.rowId, previous.status,
            Number(previous.isBlocked), Number(previous.isNSFW), Number(previous.isSensitive), previous.tags
        ]
    );

    if(!result.affectedRows)
        return res.status(409).json({error: "This upload has changed. Reopen it before editing."});

    let resource = await getViewerResource(req, hash);
    if(!resource) return res.status(404).json({error: "Upload no longer available"});
    return res.json({error: null, resource});
});

starter.app.post(
    "/resource/update/:hash/:key/:value",
    rateLimiter.middleware({
        getBlockUntil: async (req) => {
            if(await isAdmin(req)) return null;
            return DateTools.getDateFromOffset("10 minutes");
        },
        getTotalLimit: async (req) => {
            if(await isAdmin(req)) return Infinity;
            return 2;
        }
    }),
    async (req, res) => {
        const {hash, key, value} = req.params;

        if(!hash) return res.status(400).json({ error: "Missing hash" });
        if(!key) return res.status(400).json({ error: "Missing key" });
        if(!value) return res.status(400).json({ error: "Missing value" });

        if(!await isAdmin(req)) return res.status(403).json({ error: "Denied" });

        const allowed = {
            status: ["pending", "approved"],
            isBlocked: ["0", "1"],
            isSensitive: ["0", "1"],
            isNSFW: ["0", "1"]
        };
        if(key !== "tags" && (!Object.hasOwn(allowed, key) || !allowed[key].includes(value)))
            return res.status(400).json({error: "Invalid update"});

        let result = await updateResource(hash, key, key === "tags" ? getTags(value, config.uploads.max_tags) : value);
        return res.status(200).json({error: null, result});
    }
);

starter.app.post(
    "/resource/delete/:hash", starter.express.json(),
    async (req, res) => {
        const {hash} = req.params;
        let account = await getRequestAccount(req);
        if(!account) return res.status(401).json({error: "Login required"});
        if(!/^[a-f0-9]{64}$/.test(hash)) return res.status(400).json({error: "Invalid hash"});

        let gif = await getGifByHash(hash);
        if(!gif) return res.status(404).json({error: "Not found"});
        if(!account.isAdmin && (gif.accountId !== account.id || gif.isBlocked))
            return res.status(403).json({error: "Denied"});

        if(req.body?.rowId != null && req.body.rowId !== gif.rowId)
            return res.status(409).json({error: "Upload has changed"});

        await deleteResource(hash, gif.rowId);
        return res.status(200).json({error: null});
    }
);

starter.app.get(
    "/resource/:hash",
    rateLimiter.middleware({
        getIpLimit: async (req) => {
            if(await isAdmin(req)) return Infinity;
            return config.ratelimits.gifs.search.ip
        },
        getTotalLimit: async (req) => {
            if(await isAdmin(req)) return Infinity;
            return config.ratelimits.gifs.search.total
        },
        getBlockUntil: async (req) => {
            if(await isAdmin(req)) return null;
            return DateTools.getDateFromOffset(config.ratelimits.gifs.search.block_duration)
        }
    }),
    async (req, res) => {
        const {hash} = req.params;
        if(!hash) return res.status(400).json({ error: "Missing hash" });

        res.set("Cache-Control", "private, no-store");
        let gif = await getViewerResource(req, hash);

        if(!gif) return res.status(404).json({error: "Not found"});
        return res.status(200).json({error: null, ...gif});
    }
);





export default (io) => (socket) => {}
