document.addEventListener("DOMContentLoaded", function(e) {
    let searchTimeout = null;
    getSearchInput().addEventListener('input', function(){
        clearTimeout(searchTimeout);

        searchTimeout = setTimeout(async () => {
            let search = getSearchInput()?.value?.trim();
            let tags = search?.length === 0 ? null : search.split(',');

            if(tags) searchByTag(tags)
            if(!tags) displayTrendingGIFs();
        }, 500)
    })
})

function registerGifContext(){
    ContextMenu.registerClickEvent(
        "gif-viewer",
        [
            ".layout .content .gif-entry-wrapper",
        ],
        async (data) => {
            let hash = findAttributeUp(data.element, "data-hash", 3);

            if (!hash) return console.error("Couldnt show gif because hash wasnt found")
            viewGIF(hash);
        }
    )
}

async function searchByTag(tag){
    if(!tag) return console.warn("No tags supplied in search")
    getSearchInput().value = tag;
    await displayTrendingGIFs("search", "Search results", tag.join(","));
}

function uploadGIF(){
    let {name, token} = User.Auth.get();
    let max = Number("{{max_tags}}") || 20;
    let file = null;
    let url = null;

    customPrompt.showPrompt(
        "Upload GIF",
        `
            <form id="gif-upload">
                <input id="gif-input" type="file" accept="image/gif,.gif" hidden>
                <button id="gif-drop" type="button" aria-label="Choose a GIF">
                    <svg width="62" height="46" viewBox="0 0 62 46" fill="none" aria-hidden="true">
                        <g stroke="currentColor" stroke-width="2" stroke-linejoin="round">
                            <path d="M7 25V5h34" opacity=".35"/>
                            <path d="M12 30V10h34" opacity=".65"/>
                            <rect x="17" y="15" width="38" height="26" rx="3"/>
                            <path d="M31 25v-2h-7v10h7v-5h-3 M34 23h6m-3 0v10m-3 0h6 M44 34V23h6m-6 5h5"/>
                        </g>
                    </svg>
                    <span>Drop a GIF here or <strong>choose a file</strong></span>
                    <img id="gif-preview" alt="Selected GIF">
                </button>
                <div class="file-info" hidden>
                    <span></span>
                    <small></small>
                    <button type="button">Change</button>
                </div>

                <div class="upload-tags">
                    <label for="upload-tag">Tags <small>Optional</small></label>
                    <small id="tag-count">0 / ${max}</small>
                </div>
                <div class="tag-editor">
                    <input id="upload-tag" placeholder="Separate with commas or Enter" autocomplete="off">
                </div>

                <div id="upload-error" role="alert" hidden></div>
                <progress max="100" value="0" aria-label="Upload progress" hidden></progress>
                <div class="upload-actions">
                    ${name && token ? `
                        <label>Post as
                            <select id="upload-as">
                                <option value="account">${ChatTools.Sanitize.encodePlainText(name)}</option>
                                <option value="guest">Guest</option>
                            </select>
                        </label>
                    ` : "<span>Posting as <b>Guest</b></span>"}
                    <button type="submit" disabled>Upload</button>
                </div>
            </form>
        `,
        null, null, false, null, null, () => {
            if(url) URL.revokeObjectURL(url);
        }, true
    );

    let form = document.getElementById("gif-upload");
    let drop = form.querySelector("#gif-drop");
    let input = form.querySelector("#gif-input");
    let preview = form.querySelector("#gif-preview");
    let info = form.querySelector(".file-info");
    let tagInput = form.querySelector("#upload-tag");
    let count = form.querySelector("#tag-count");
    let error = form.querySelector("#upload-error");
    let submit = form.querySelector("button[type=submit]");
    let progress = form.querySelector("progress");
    let {tags, addTags} = setupTagEditor(tagInput, count, max, showError);

    function showError(text){
        error.innerText = text;
        error.hidden = !text;
    }

    function selectFile(selected){
        if(!selected || !progress.hidden) return;
        submit.disabled = true;
        file = null;
        if(url) URL.revokeObjectURL(url);
        preview.removeAttribute("src");
        info.hidden = true;

        if(!selected.size || (selected.type !== "image/gif" && !selected.name.toLowerCase().endsWith(".gif")))
            return showError("Choose a GIF file.");

        showError("");
        submit.innerText = "Upload";
        url = URL.createObjectURL(selected);
        preview.onload = () => {
            file = selected;
            info.querySelector("span").innerText = file.name;
            info.querySelector("small").innerText = file.size < 1024 * 1024
                ? Math.ceil(file.size / 1024) + " KB"
                : (file.size / 1024 / 1024).toFixed(1) + " MB";
            info.hidden = false;
            submit.disabled = false;
        };
        preview.onerror = () => {
            preview.removeAttribute("src");
            info.hidden = true;
            showError("Couldnt open this GIF. Choose another file.");
        };
        preview.src = url;
    }

    drop.onclick = info.querySelector("button").onclick = () => input.click();
    input.onchange = () => {
        selectFile(input.files[0]);
        input.value = "";
    };

    drop.ondragover = e => {
        e.preventDefault();
        drop.classList.add("dragging");
    };
    drop.ondragleave = () => drop.classList.remove("dragging");
    drop.ondrop = e => {
        e.preventDefault();
        drop.classList.remove("dragging");
        selectFile(e.dataTransfer.files[0]);
    };

    form.onsubmit = async e => {
        e.preventDefault();
        if(!file || submit.disabled || !addTags()) return;

        let anonymous = form.querySelector("#upload-as")?.value !== "account";
        progress.hidden = false;
        progress.value = 0;
        submit.innerText = "Uploading...";
        for(let element of form.elements) element.disabled = true;

        try {
            let response = await API.GIFS.upload(file, [...tags], anonymous, percent => {
                progress.value = percent;
                submit.innerText = percent === 100 ? "Saving..." : percent + "%";
            });

            if(form.isConnected && customPrompt.modal.style.display !== "none") customPrompt.closePrompt();
            let title = response.exists ? "Already uploaded" : "GIF uploaded";
            let text = response.status === "pending" ? "Waiting for approval" : ChatTools.Sanitize.encodePlainText(response.status);
            showSystemMessage({title, text, type: "success"});
            if(response.status === "approved") displayNewGIFs();
            if(document.querySelector("#my-uploads")) populateAccountPanels();
        } catch(err){
            for(let element of form.elements) element.disabled = false;
            progress.hidden = true;
            submit.innerText = "Try again";
            showError(err.message);
        }
    };
}

function setupTagEditor(tagInput, count, max, showError, onChange = () => {}){
    let tags = new Set();

    function addTags(){
        let values = tagInput.value.split(",").map(tag => tag.trim().toLowerCase()).filter(Boolean);
        if(new Set([...tags, ...values]).size > max){
            showError("Use up to " + max + " tags.");
            return false;
        }
        if(values.some(tag => tag.length > 64)){
            showError("Keep each tag under 65 characters.");
            return false;
        }

        for(let tag of values){
            if(tags.has(tag)) continue;
            tags.add(tag);
            let button = document.createElement("button");
            button.type = "button";
            button.innerText = tag + " ×";
            button.setAttribute("aria-label", "Remove " + tag);
            button.onclick = () => {
                tags.delete(tag);
                button.remove();
                count.innerText = tags.size + " / " + max;
                tagInput.focus();
                onChange(tags);
            };
            tagInput.before(button);
        }

        tagInput.value = "";
        count.innerText = tags.size + " / " + max;
        showError("");
        onChange(tags);
        return true;
    }

    tagInput.oninput = e => {
        if(!e.isComposing && tagInput.value.endsWith(",")) addTags();
    };

    tagInput.onkeydown = e => {
        if(e.isComposing) return;
        if(e.key === "Backspace" && !tagInput.value) tagInput.previousElementSibling?.click();
        if(e.key !== "Enter" && e.key !== ",") return;
        e.preventDefault();
        addTags();
    };

    return {tags, addTags};
}

function displayNewGIFs(){
    return displayTrendingGIFs("new", "New GIFs");
}

let currentGallery;

async function displayTrendingGIFs(type = "trending", headline = "Popular GIFs", search = ""){
    let content = getContentContainer();
    if(!search) getSearchInput().value = "";
    currentGallery?.disconnect();
    content.innerHTML = `
        <h2>${headline}</h2>
        <div class="trending-gifs-container"></div>
        <button class="load-more">Load more</button>
    `;
    content.scrollTop = 0;

    let container = content.querySelector(".trending-gifs-container");
    let button = content.querySelector(".load-more");
    let loaded = new Set();
    let offset = 0;
    let loading = false;
    let done = false;
    let failed = false;

    // the height changes once the gif loads or the window gets resized
    currentGallery = new ResizeObserver(entries => {
        for(let entry of entries){
            let height = entry.contentRect.height;
            if(height) entry.target.parentElement.style.gridRowEnd = "span " + Math.ceil((height + 12) / 4);
        }
    });

    button.onclick = loadMore;
    content.onscroll = () => {
        if(!failed && ChatTools.Scroll.isScrolledToBottom(content, 350)) loadMore();
    };

    async function loadMore(){
        if(loading || done || !container.isConnected) return;
        loading = true;
        failed = false;
        button.innerText = "Loading...";
        try {
            let {gifs} = await API.GIFS.list(type, offset, 20, search);
            if(!container.isConnected) return;

            offset += gifs.length;
            done = gifs.length < 20;
            let batch = document.createElement("div");
            for(let gif of gifs){
                if(!gif || loaded.has(gif.fileHash)) continue;
                loaded.add(gif.fileHash);
                batch.insertAdjacentHTML("beforeend", getGifEntryHTML(gif));
                let img = batch.lastElementChild.querySelector("img");
                let observer = currentGallery;
                img.onerror = () => {
                    img.onerror = () => {
                        observer.unobserve(img);
                        img.parentElement?.remove();
                    };
                    img.src = getGifMediaVariantUrl(gif.fileHash, "original");
                };
                currentGallery.observe(img);
            }

            container.append(...batch.childNodes);
            button.innerText = loaded.size ? "Load more" : "No GIFs found";
            button.hidden = done && loaded.size > 0;
            button.disabled = done;
            await ChatTools.Dom.waitForFrame();
        } catch(err){
            failed = true;
            button.innerText = "Couldnt load GIFs. Try again";
        } finally {
            loading = false;
        }
    }

    await loadMore();

    function getGifEntryHTML(gifObj) {

        return `
            <div class="gif-entry-wrapper" data-hash="${gifObj.fileHash}">
                ${gifObj.isNSFW ? `<span class="notice ${gifObj.isNSFW ? `nsfw` : ""}">NSFW</span>` : ""}
                ${gifObj.isSensitive && !gifObj.isNSFW ? `<span class="notice ${gifObj.isSensitive ? `sensitive` : ""}">Sensitive</span>` : ""}
                
                <img data-hash="${gifObj.fileHash}" 
                    class="gif-entry ${gifObj.isNSFW ? `nsfw` : ""} ${gifObj.isSensitive ? `sensitive` : ""}" 
                    ${gifObj.width && gifObj.height ? `width="${gifObj.width}" height="${gifObj.height}"` : ""}
                    loading="lazy" decoding="async" draggable="false" src="${getGifMediaVariantUrl(gifObj.fileHash, "preview")}">
            </div>
        `
    }
}

function getGifMediaVariantUrl(hash, variant){
    if(!hash) throw new Error("hash is missing");

    if(variant === "medium") return `/upload/${hash}_medium`;
    if(variant === "preview") return `/upload/${hash}_preview`;
    if(variant === "original") return `/upload/${hash}`;
}