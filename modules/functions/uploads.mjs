import fs from "fs";
import path from "path";
import {fileTypeFromBuffer, fileTypeFromFile} from "file-type";
import dSyncRateLimit from "@hackthedev/dsync-ratelimit";

export function getTags(tags, max){
    if(typeof tags !== "string") return "";
    let list = tags.split(",").map(tag => tag.trim().toLowerCase()).filter(Boolean);
    return [...new Set(list)].slice(0, max).map(tag => tag.slice(0, 64)).join(",");
}

export function registerUploads({
    starter, config, storagePath, db, ipsec, dFiles, getRequestAccount,
    getAccountRateLimit, getGifByHash, addResourceView, runTranscodingJob
}){
    const {app, express} = starter;
    const limits = new dSyncRateLimit({windowMs: 60_000});
    const uploads = new Map();

    function cors(req, res, next){
        res.set("Access-Control-Allow-Origin", "*");
        res.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-User-Name, X-File-Id, X-File-Name, X-Chunk-Index, X-Total-Chunks, X-Upload-Type");
        res.set("Access-Control-Allow-Methods", "POST, GET, HEAD, OPTIONS");
        if(req.method === "OPTIONS") return res.sendStatus(204);
        next();
    }

    app.options(["/upload", "/upload/:file"], cors);
    app.get("/upload/:file", cors, async (req, res) => {
        let match = req.params.file.match(/^([a-f0-9]{64})(_preview|_medium)?(\.gif|\.png|\.jpg|\.jpeg)?$/);
        if(!match) return res.sendStatus(404);

        let [, hash, variant = "", ext] = match;
        let account = await getRequestAccount(req);
        let ip = ipsec.getClientIp(req);
        if(!account?.isAdmin){
            let limit = (await getAccountRateLimit(req)).file_access_rate_limit;
            if(!limits.check("file/" + ip, limit).ok || !limits.check("file/total", config.ratelimits.files.access.total).ok)
                return res.sendStatus(429);
        }

        let gif = await getGifByHash(hash);
        if(!gif) return res.sendStatus(404);
        let isPublic = !gif.isBlocked && gif.status === "approved";
        if(!isPublic && !account?.isAdmin) return res.sendStatus(403);

        // use the original until ffmpeg is done
        let file = path.join(storagePath, hash + variant + ".gif");
        if(!fs.existsSync(file)){
            file = path.join(storagePath, hash + ".gif");
            if(!fs.existsSync(file)){
                let original = (await fs.promises.readdir(storagePath)).find(name => name.startsWith(hash + "."));
                if(!original) return res.sendStatus(404);
                file = path.join(storagePath, original);
            }
        }

        const type = await fileTypeFromFile(file);
        if(!["image/gif", "image/png", "image/jpeg"].includes(type?.mime)) return res.sendStatus(415);
        if(ext && ext.replace(".jpeg", ".jpg") !== "." + type.ext) return res.sendStatus(404);

        res.set("Content-Type", type.mime);
        res.set("Content-Disposition", `inline; filename="${hash}${variant}.${type.ext}"`);
        res.set("X-Content-Type-Options", "nosniff");
        // recheck the original if the requested preview isn't ready yet
        const ready = path.basename(file) === hash + variant + ".gif";
        let cache = "private, no-store";
        if(isPublic) cache = ready ? "private, max-age=900, must-revalidate" : "public, max-age=0, must-revalidate";
        res.set("Cache-Control", cache);
        res.sendFile(file);

        if(req.method === "GET" && !variant && isPublic){
            ipsec.lookupIP(ip).then(info => addResourceView(gif.rowId, info?.location?.country_code || "unknown")).catch(console.error);
        }
    });

    app.post("/upload", cors, async (req, res, next) => {
        let account = await getRequestAccount(req);
        if((req.headers.authorization || req.headers["x-user-name"] || req.query.token || req.query.accountId) && !account)
            return res.status(401).json({ok: false, error: "Invalid login"});

        let ip = ipsec.getClientIp(req);
        let settings = await getAccountRateLimit(req);
        let index = Number(req.headers["x-chunk-index"] ?? 0);
        let count = Number(req.headers["x-total-chunks"] ?? 1);
        let id = req.headers["x-file-id"];
        let key = JSON.stringify([ip, account?.id, id]);

        if(!Number.isInteger(index) || !Number.isInteger(count) || index < 0 || index >= count ||
            count > 4096 || (count > 1 && !/^[\w-]{8,100}$/.test(id ?? "")))
            return res.status(400).json({ok: false, error: "Invalid chunk"});

        if(!index && !account?.isAdmin){
            if(!limits.check("upload/" + ip, settings.upload_rate_limit).ok ||
                !limits.check("upload/total", config.ratelimits.gifs.upload.total).ok)
                return res.status(429).json({ok: false, error: "Upload limit reached"});
        }

        const limit = settings.upload_limit * 1024 * 1024;
        express.raw({type: () => true, limit, inflate: false})(req, res, err => {
            if(err) return res.status(err.status || 400).json({ok: false, error: err.status === 413 ? "File too large" : "Invalid upload"});
            if(!req.body?.length) return res.status(400).json({ok: false, error: "Missing file"});

            // old FileManager uploads in chunks
            if(count > 1){
                let upload = uploads.get(key);
                if(!index && !upload){
                    if(uploads.size >= 32) return res.status(503).json({ok: false, error: "Too many uploads"});
                    upload = {chunks: [], size: 0, count};
                    uploads.set(key, upload);
                    upload.timer = setTimeout(() => uploads.delete(key), 120000);
                }
                if(upload?.chunks.length !== index || upload.count !== count)
                    return res.status(409).json({ok: false, error: "Unexpected chunk"});

                upload.size += req.body.length;
                if(upload.size <= limit){
                    upload.chunks.push(req.body);
                    if(index + 1 < count) return res.json({ok: true, part: true});
                }

                clearTimeout(upload.timer);
                uploads.delete(key);
                if(upload.size > limit) return res.status(413).json({ok: false, error: "File too large"});
                req.body = Buffer.concat(upload.chunks);
            }
            next();
        });
    }, async (req, res) => {
        const type = await fileTypeFromBuffer(req.body).catch(() => null);
        if(type?.ext === "gif" && (req.body.length < 26 || !["GIF87a", "GIF89a"].includes(req.body.toString("ascii", 0, 6)) ||
            !req.body.readUInt16LE(6) || !req.body.readUInt16LE(8) || req.body.lastIndexOf(0x3b) < 25))
            return res.status(415).json({ok: false, error: "Invalid GIF"});
        if(!["image/gif", "image/png", "image/jpeg"].includes(type?.mime))
            return res.status(415).json({ok: false, error: "Unsupported file type"});

        let hash = dFiles.sha256(req.body);
        let file = path.join(storagePath, hash + "." + type.ext);
        let tags = getTags(req.query.tags, config.uploads.max_tags);
        let ip = ipsec.getClientIp(req);
        let info = await ipsec.lookupIP(ip);
        let gif = await getGifByHash(hash);
        let exists = !!gif;

        if(!exists){
            if(dFiles.getFolderSize(storagePath) + req.body.length > config.storage.max_size_gb * 1024 ** 3)
                return res.status(507).json({ok: false, error: "Storage full"});

            try {
                fs.writeFileSync(file, req.body, {flag: "wx"});
            } catch(err){
                if(err.code === "EEXIST") return res.status(409).json({ok: false, error: "File already in storage"});
                throw err;
            }

            try {
                await db.queryDatabase(
                    `INSERT INTO resources (fileHash, type, accountId, tags, created, status, ip, country_code)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                    [hash, type.ext === "gif" ? "gif" : "image", req.account?.id ?? 0, tags, Date.now(),
                        config.uploads.default_status, ip, info?.location?.country_code || "unknown"]
                );
            } catch(err){
                fs.unlinkSync(file);
                throw err;
            }
            gif = {status: config.uploads.default_status};
            if(type.ext === "gif") runTranscodingJob(false, true).catch(console.error);
        }

        return res.json({
            ok: true, exists, hash,
            status: gif.isBlocked ? "blocked" : gif.status,
            path: "/upload/" + hash + "." + type.ext
        });
    });

    app.use("/upload", (err, req, res, next) => {
        if(res.headersSent) return next(err);
        console.error("upload error:", err);
        return res.status(err.status || 500).json({ok: false, error: "Couldnt process file"});
    });
}
