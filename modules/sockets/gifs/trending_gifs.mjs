import dSyncRateLimit from "@hackthedev/dsync-ratelimit";
import {starter} from "../../../index.mjs";
import DateTools from "@hackthedev/datetools";
import {config} from "../../functions/configHelper.mjs";
import {
    getNewGIFS,
    getPopularGIFS,
    getSafeResource,
    searchPopularGifs
} from "../../functions/gifHelper.mjs";
import {getAccountRateLimit, isAdmin} from "../../functions/accounts.mjs";

const rateLimiter = new dSyncRateLimit({
    windowMs: 60_000,
    getBlockUntil: async (req) => {
        if(await isAdmin(req)) return null;
        return DateTools.getDateFromOffset("10 minutes");
    }
});

starter.app.get(
    "/gifs/search/:searchTerm{/:timestamp}{/:limit}",
    rateLimiter.middleware({
        getIpLimit: async (req) => {
            if(await isAdmin(req)) return Infinity;
            return (await getAccountRateLimit(req)).search_rate_limit || config.ratelimits.gifs.search.ip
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
        const {searchTerm, timestamp, limit} = req.params;

        if (!searchTerm)
            return res.status(400).json({error: "Missing search term"});

        const search = searchTerm
            .split(",")
            .map(t => t.trim())
            .filter(Boolean);

        const ts = timestamp ? Number(timestamp) : null;
        const lim = Number(limit ?? req.query.limit ?? 20);

        let seachGifs = await searchPopularGifs(search, ts, lim, req.query.offset);
        seachGifs = await Promise.all(
            seachGifs.map(async (gif) => await getSafeResource(req, gif))
        );

        return res.status(200).json({error: null, gifs: seachGifs});
    }
);

starter.app.get(
    "/gifs/trending{/:limit}{/:timestamp}",
    rateLimiter.middleware({
        getIpLimit: async (req) => {
            if(await isAdmin(req)) return Infinity;
            return (await getAccountRateLimit(req)).search_rate_limit || config.ratelimits.gifs.search.ip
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
        const {timestamp, limit} = req.params;

        let popularGifs = await getPopularGIFS(limit ?? req.query.limit, timestamp, req.query.offset);

        popularGifs = await Promise.all(
            popularGifs.map(async (gif) => await getSafeResource(req, gif))
        );

        return res.status(200).json({error: null, gifs: popularGifs});
    }
);

starter.app.get(
    "/gifs/new{/:limit}{/:timestamp}",
    rateLimiter.middleware({
        getIpLimit: async (req) => {
            if(await isAdmin(req)) return Infinity;
            return (await getAccountRateLimit(req)).search_rate_limit || config.ratelimits.gifs.search.ip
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
        const {timestamp, limit} = req.params;

        let newGifs = await getNewGIFS(limit ?? req.query.limit, timestamp, req.query.offset);
        newGifs = await Promise.all(
            newGifs.map(async (gif) => await getSafeResource(req, gif))
        );

        return res.status(200).json({error: null, gifs: newGifs});
    }
);

export default (io) => (socket) => {
}