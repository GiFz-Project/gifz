document.addEventListener("pagechange", e => {
    if(e.detail.page !== "account") return;
    populateAccountPanels();
});

async function populateAccountPanels(){
    let content = getAccountContentElement();
    let container = content.querySelector("#my-uploads");
    let more = content.querySelector("#older-uploads");
    let before = null;
    container.innerText = "Loading...";

    try {
        let account = await User.Auth.getAccount();
        if(!container.isConnected) return;
        content.querySelector("h1").innerText = account.name;

        let panels = content.querySelector(".account-panels");
        panels.innerHTML = getPanelHTML("Uploads", account.uploads);
        panels.innerHTML += getPanelHTML("Views", account.views);
        panels.innerHTML += getPanelHTML("Upload limit", account.upload_limit + " MB");
        panels.innerHTML += getPanelHTML("Uploads / min", account.upload_rate_limit);
        panels.innerHTML += getPanelHTML("Searches / min", account.search_rate_limit);
        panels.innerHTML += getPanelHTML("File requests / min", account.file_access_rate_limit);

        more.onclick = loadUploads;
        await loadUploads();
    } catch(err){
        container.innerText = "Couldnt load account";
    }

    async function loadUploads(){
        more.disabled = true;
        try {
            let response = await fetch("/account/uploads" + (before ? "?before=" + before : ""), {
                headers: User.Auth.headers()
            });
            if(!response.ok) throw new Error(response.statusText);
            let {resources} = await response.json();

            if(!before) container.innerText = resources.length ? "" : "No uploads yet";
            for(let gif of resources){
                let hash = gif.fileHash;
                let visible = !gif.isBlocked && gif.status === "approved";
                let row = document.createElement("div");
                row.className = "upload-row";
                row.innerHTML = `
                    <div class="thumbnail"></div>
                    <div class="upload-info">
                        <strong>${ChatTools.Sanitize.encodePlainText(gif.tags || hash.slice(0, 12))}</strong>
                        <small>${gif.isBlocked ? "Blocked" : ChatTools.Sanitize.encodePlainText(gif.status)} · ${gif.views} views · ${new Date(Number(gif.created)).toLocaleDateString()}</small>
                    </div>
                    ${visible ? '<button class="copy">Copy link</button>' : ""}
                    ${gif.isBlocked ? "" : '<button class="delete">Delete</button>'}
                `;

                if(visible){
                    let url = "/upload/" + hash + (gif.type === "gif" ? ".gif" : "");
                    let img = document.createElement("img");
                    img.loading = "lazy";
                    img.src = gif.type === "gif" ? getGifMediaVariantUrl(hash, "preview") : url;
                    img.onclick = () => viewGIF(hash);
                    row.querySelector(".thumbnail").appendChild(img);
                    row.querySelector(".copy").onclick = async e => {
                        let button = e.currentTarget;
                        try {
                            await navigator.clipboard.writeText(location.origin + url);
                            button.innerText = "Copied!";
                        } catch(err){
                            button.innerText = "Copy failed";
                        }
                    };
                }

                if(!gif.isBlocked) row.querySelector(".delete").onclick = async () => {
                    if(!confirm("Delete this upload and all its variants?")) return;
                    try {
                        await API.RESOURCES.Delete(hash);
                        await populateAccountPanels();
                        displayTrendingGIFs();
                    } catch(err){
                        showSystemMessage({title: "Couldnt delete upload", type: "error"});
                    }
                };
                container.appendChild(row);
                before = gif.rowId;
            }
            more.hidden = resources.length < 25;
        } catch(err){
            more.hidden = false;
            if(!container.querySelector(".upload-row")) container.innerText = "Couldnt load uploads";
        } finally {
            more.disabled = false;
        }
    }

    function getPanelHTML(name, value){
        return `
            <div class="panel">
                <h2>${name}</h2>
                <p>${value}</p>
            </div>`;
    }
}
