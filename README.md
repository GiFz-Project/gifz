# GiFz

The goal of this project is to offer an open source and decentralized GIF Service with API thats as independent as possible. A lot of the concepts are based on [SilentShare](https://github.com/hackthedev/silentshare-shipping/) and uses libraries from the [dSync family](https://www.npmjs.com/package/@hackthedev/dsync).

## Upload API

The website uses the same `POST /upload` endpoint. Send the file as the request body. Tags are optional.

```js
async function uploadGif(file, tags = [], account = null){
    let host = "https://gifs.dcts.community";
    let url = new URL("/upload", host);
    url.searchParams.set("tags", tags.join(","));

    let headers = {};
    if(account){
        headers["X-User-Name"] = account.name;
        headers.Authorization = "Bearer " + account.token;
    }

    let response = await fetch(url, {method: "POST", body: file, headers});
    let result = await response.json();
    if(!response.ok || !result.ok) throw new Error(result.error);

    return {...result, url: new URL(result.path, host).href};
}
```

Omit the account for guest uploads. For credits use the name and token from GiFz login. A username alone doesn't prove ownership. Invalid credentials return 401. Never put tokens in the URL. Guest uploads have no account attached but the server still records the IP for moderation.

The response includes `hash`, `path`, `ext`, `status` and `exists`. Duplicates keep their original uploader and status. Only share the URL when the status is `approved`. The default is `pending`.

Use `/upload/<hash>` for sharing. The smaller versions use `_preview` and `_medium` and fall back to the original until ffmpeg finishes. GET and HEAD also accept the matching extension, e.g. `/upload/<hash>.gif`.

## Gallery

Use `GET /gifs/trending`, `GET /gifs/new` or `GET /gifs/search/cat,funny`. Each returns 20 GIFs by default. Append `?offset=20&limit=20` for the next batch. Stop when fewer items than requested are returned. The maximum batch size is 150.

## Reset a password

Set `instance.url` in `configs/config.json` to the public HTTPS address of GiFz. Start the updated server once so it can create the password_resets table.

Run this in a private shell in the GiFz directory, outside the logged screen session.

```bash
bun reset-password.mjs <username>
```

Replace `<username>` with the account name and open the printed link. It works once for 15 minutes. Running the command again replaces the previous link for that user. Saving a new password signs the account out everywhere. Never paste the link in a public chat.
