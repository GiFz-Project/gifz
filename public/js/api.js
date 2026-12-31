class API {
    static ACCOUNT = class{
        static PERMISSION = class{
            static async check(perm){
                if (!perm)
                    throw new Error("perm was not supplied ")

                let response = await fetch(`/permission/check/${perm}`,
                    {
                        headers: {
                            ...User.Auth.headers()
                        }
                    });
                if (response.status !== 200) throw new Error(response.statusText);
                let json = await response.json();
                return json?.check ?? false;
            }
        }
    }

    static RESOURCES = class {
        static async Search(hash) {
            if (!hash)
                throw new Error("hash was not supplied in search")

            let response = await fetch(`/resources/search/${encodeURIComponent(hash)}`,
                {
                    headers: {
                        ...User.Auth.headers()
                    }
                });
            if (response.status !== 200) throw new Error(response.statusText);

            return response.json();
        }

        static async Update(hash, previous, changes){
            let response = await fetch(`/resource/update/${hash}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...User.Auth.headers()
                },
                body: JSON.stringify({previous, changes})
            });

            let data = await response.json().catch(() => null);
            if(!response.ok || !data?.resource) throw new Error(data?.error || "Couldnt save changes");
            return data.resource;
        }

        static async List(filters = {}){
            let response = await fetch("/resources/list?" + new URLSearchParams(filters), {
                headers: User.Auth.headers()
            });
            if(!response.ok) throw new Error(response.statusText);
            return response.json();
        }

        static async Get(hash) {
            if (!hash)
                throw new Error("hash was not supplied in Update")

            let response = await fetch(`/resource/${hash}`,
                {
                    headers: {
                        ...User.Auth.headers()
                    }
                })
            if (response.status !== 200) throw new Error(response.statusText);

            return response.json();
        }

        static async GetFile(hash, variant, signal){
            let path = variant ? getGifMediaVariantUrl(hash, variant) : "/upload/" + hash;
            let response = await fetch(path, {headers: User.Auth.headers(), signal});
            if(!response.ok) throw new Error(response.statusText);
            return response.blob();
        }

        static async Delete(hash, rowId = null) {
            if (!hash)
                throw new Error("hash was not supplied in Update")

            let response = await fetch(`/resource/delete/${hash}`,
                {
                    method: "POST",
                    body: JSON.stringify({rowId}),
                    headers: {
                        "Content-Type": "application/json",
                        ...User.Auth.headers()
                    }
                })
            if (response.status !== 200) throw new Error(response.statusText);
            return response.json();
        }
    }

    static GIFS = class {
        static async upload(file, tags, anonymous, onProgress){
            return new Promise((resolve, reject) => {
                let xhr = new XMLHttpRequest();
                xhr.open("POST", "/upload?" + new URLSearchParams({tags: tags.join(",")}));
                xhr.responseType = "json";
                if(!anonymous){
                    let headers = User.Auth.headers();
                    if(!headers.Authorization) return reject(new Error("Please login again"));
                    for(let [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
                }
                xhr.upload.onprogress = e => {
                    if(e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100));
                };
                xhr.onerror = () => reject(new Error("Connection failed"));
                xhr.onload = () => {
                    if(!xhr.response?.ok) return reject(new Error(xhr.response?.error || "Upload failed"));
                    resolve(xhr.response);
                };
                xhr.send(file);
            });
        }

        static async list(type, offset = 0, limit = 20, search = ""){
            let url = "/gifs/" + type;
            if(type === "search") url += "/" + encodeURIComponent(search);

            let response = await fetch(url + "?" + new URLSearchParams({limit, offset}), {
                headers: User.Auth.headers()
            });
            if(!response.ok) throw new Error(response.statusText);
            return response.json();
        }
    }
}
