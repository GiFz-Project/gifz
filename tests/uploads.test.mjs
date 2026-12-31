import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import dSyncFiles from "@hackthedev/dsync-files";
import {registerUploads} from "../modules/functions/uploads.mjs";

// red and blue, 1x1 with two frames
const gif = Buffer.from(
    "47494638396101000100800000ff00000000ff21ff0b4e45545343415045322e300301000000" +
    "21f904000a0000002c0000000001000100000202440100" +
    "21f904000a0000002c00000000010001000002024c01003b",
    "hex"
);

async function setup(t){
    const storagePath = fs.mkdtempSync(path.join(os.tmpdir(), "gifz-"));
    const app = express();
    const resources = new Map();

    registerUploads({
        starter: {app, express},
        storagePath,
        config: {
            uploads: {max_tags: 4, default_status: "pending"},
            storage: {max_size_gb: 1},
            ratelimits: {gifs: {upload: {total: 20}}, files: {access: {total: 20}}}
        },
        dFiles: new dSyncFiles(),
        ipsec: {getClientIp: () => "localhost", lookupIP: async () => null},
        getRequestAccount: async req => {
            if(req.headers.authorization === "Bearer admin") return req.account = {id: "456", isAdmin: true};
            if(req.headers.authorization === "Bearer test") return req.account = {id: "123"};
        },
        getAccountRateLimit: async () => ({upload_limit: 1, upload_rate_limit: 10, file_access_rate_limit: 20}),
        getGifByHash: async hash => resources.get(hash),
        addResourceView: async () => {},
        runTranscodingJob: async () => {},
        db: {
            queryDatabase: async (sql, [hash, type, accountId, tags, created, status]) => {
                resources.set(hash, {type, accountId, tags, status});
            }
        }
    });

    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(storagePath, {recursive: true});
    });

    let request = (url, opts) => fetch("http://127.0.0.1:" + server.address().port + url, opts);
    return {request, resources, storagePath};
}

test("anonymous upload, moderation and animated gif links", async t => {
    let {request, resources} = await setup(t);
    let response = await request("/upload", {method: "POST", body: gif});
    let result = await response.json();
    assert.equal(result.status, "pending");
    assert.equal(result.path, "/upload/" + result.hash);
    assert.equal(result.ext, "gif");
    let row = resources.get(result.hash);
    assert.equal(row.accountId, 0);
    assert.equal((await request(result.path)).status, 403);

    row.status = "approved";
    for(let suffix of ["", ".gif", "_preview", "_preview.gif", "_medium", "_medium.gif"]){
        let url = "/upload/" + result.hash + suffix;
        for(let method of ["GET", "HEAD"]){
            let res = await request(url, {method});
            assert.equal(res.status, 200);
            assert.equal(res.headers.get("content-type"), "image/gif");
            assert.equal(res.headers.get("content-disposition"), "inline");
            assert.equal(Number(res.headers.get("content-length")), gif.length);
            assert.deepEqual(Buffer.from(await res.arrayBuffer()), method === "GET" ? gif : Buffer.alloc(0));
        }
    }

    row.isBlocked = 1;
    assert.equal((await request(result.path)).status, 403);
});

test("only approved GIFs and finished previews are cached for 15 minutes", async t => {
    const {request, resources, storagePath} = await setup(t);
    const {hash, path: original} = await (await request("/upload", {method: "POST", body: gif})).json();
    const admin = {headers: {Authorization: "Bearer admin"}};
    assert.equal((await request(original, admin)).headers.get("cache-control"), "private, no-store");

    const row = resources.get(hash);
    row.status = "approved";
    const preview = "/upload/" + hash + "_preview";
    assert.match((await request(preview)).headers.get("cache-control"), /max-age=0/);
    fs.writeFileSync(path.join(storagePath, hash + "_preview.gif"), gif);
    for(const url of [original, preview, original + ".gif"]){
        assert.equal((await request(url)).headers.get("cache-control"), "private, max-age=900, must-revalidate");
    }

    row.isBlocked = 1;
    assert.equal((await request(preview)).status, 403);
    assert.equal((await request(preview, admin)).headers.get("cache-control"), "private, no-store");
});

test("chunked account upload, dedup and invalid credentials", async t => {
    let {request, resources} = await setup(t);
    let post = (body, headers) => request("/upload?tags=Test,test,Cat", {method: "POST", body, headers});
    assert.equal((await post(gif, {authorization: "Bearer invalid"})).status, 401);
    assert.equal((await post("not a gif")).status, 415);
    assert.equal((await post(Buffer.alloc(1024 * 1024 + 1))).status, 413);

    let headers = {authorization: "Bearer test", "x-file-id": "12345678", "x-total-chunks": "2"};
    let first = await post(gif.subarray(0, 40), {...headers, "x-chunk-index": "0"});
    assert.equal((await first.json()).part, true);
    let last = await post(gif.subarray(40), {...headers, "x-chunk-index": "1"});
    let {hash} = await last.json();

    let duplicate = await (await post(gif)).json();
    assert.equal(duplicate.exists, true);
    assert.equal(duplicate.path, "/upload/" + hash);
    assert.equal(duplicate.ext, "gif");
    assert.equal(resources.get(hash).accountId, "123");
    assert.equal(resources.get(hash).tags, "test,cat");
});
