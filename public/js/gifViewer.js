async function viewGIF(hash, edit = false){
    if(!/^[a-f0-9]{64}$/.test(hash)) return;

    let gif;
    try {
        gif = await API.RESOURCES.Get(hash);
    } catch(err){
        return showSystemMessage({title: "Couldnt open this upload", type: "error"});
    }

    let isGif = gif.type === "gif";
    let variant = isGif ? "original" : null;
    let request, url, copyTimeout;
    let closed = false;
    let busy = false;

    customPrompt.showPrompt(
        isGif ? "View GIF" : "View image",
        `
            <div class="gif-view-container">
                <div class="gif-media">
                    <button class="gif-view" type="button" aria-label="Enlarge preview" aria-pressed="false">
                        <span>Loading...</span>
                        <img hidden alt="Uploaded ${isGif ? "GIF" : "image"}">
                    </button>
                    <div class="media-tools">
                        <div class="media-variants" role="group" aria-label="Image size">
                            ${isGif ? `
                                <button data-size="original">Original</button>
                                <button data-size="medium">Medium</button>
                                <button data-size="preview">Preview</button>
                            ` : ""}
                        </div>
                        <a class="download" aria-label="Download" title="Download" hidden>
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
                                <path d="M8 1v9M4 6l4 4 4-4M2 10v4h12v-4"/>
                            </svg>
                            <span>Download</span>
                        </a>
                    </div>
                    <small class="media-size" aria-live="polite"></small>
                </div>
                <div class="gif-sidebar"></div>
            </div>
        `,
        null, null, false, null, null, () => {
            closed = true;
            request?.abort();
            if(url) URL.revokeObjectURL(url);
            clearTimeout(copyTimeout);
            document.removeEventListener("keydown", onKeyDown);
        }, true
    );

    customPrompt.modalContent.scrollTop = 0;
    let viewer = customPrompt.promptContent.querySelector(".gif-view-container");
    let sidebar = viewer.querySelector(".gif-sidebar");
    let stage = viewer.querySelector(".gif-view");
    let img = stage.querySelector("img");
    let hint = stage.querySelector("span");
    let download = viewer.querySelector(".download");
    let size = viewer.querySelector(".media-size");
    let variants = viewer.querySelectorAll("[data-size]");

    function onKeyDown(e){
        if(e.key !== "Escape" || busy) return;
        if(viewer.classList.contains("expanded")) return stage.click();
        if(sidebar.querySelector("#gif-edit")) return showDetails();
        customPrompt.closePrompt();
    }

    document.addEventListener("keydown", onKeyDown);
    stage.onclick = () => {
        if(img.hidden && !viewer.classList.contains("expanded")) return;
        let expanded = viewer.classList.toggle("expanded");
        stage.setAttribute("aria-pressed", expanded);
        stage.setAttribute("aria-label", expanded ? "Show details" : "Enlarge preview");
        customPrompt.modalContent.scrollTop = 0;
    };

    for(let button of variants){
        button.onclick = () => {
            if(variant === button.dataset.size && !img.hidden) return;
            variant = button.dataset.size;
            loadFile();
        };
    }

    function getLink(){
        let path = isGif ? getGifMediaVariantUrl(hash, variant) : "/upload/" + hash;
        return location.origin + path;
    }

    async function loadFile(){
        request?.abort();
        request = new AbortController();
        let {signal} = request;
        for(let button of variants) button.setAttribute("aria-pressed", button.dataset.size === variant);
        let copy = sidebar.querySelector(".copy-link");
        if(copy) copy.innerText = "Copy link";
        sidebar.querySelector(".link-fallback")?.remove();

        img.hidden = true;
        download.hidden = true;
        hint.hidden = false;
        hint.innerText = "Loading...";
        size.innerText = "";

        try {
            // pending and blocked uploads need the admin headers as well
            let file = await API.RESOURCES.GetFile(hash, variant, signal);
            if(signal.aborted) return;
            if(url) URL.revokeObjectURL(url);
            url = URL.createObjectURL(file);
            img.src = url;
            await img.decode();
            if(signal.aborted) return;

            img.hidden = false;
            hint.hidden = true;
            download.href = url;
            download.download = hash + (variant && variant !== "original" ? "_" + variant : "") + "." + file.type.split("/")[1];
            download.hidden = false;
            let fileSize = file.size < 1024 * 1024 ? Math.ceil(file.size / 1024) + " KB" : (file.size / 1024 / 1024).toFixed(1) + " MB";
            size.innerText = img.naturalWidth + " × " + img.naturalHeight + " px · " + fileSize;
        } catch(err){
            if(!signal.aborted) hint.innerText = "Couldnt load this image";
        }
    }

    function showDetails(saved = false){
        let escape = ChatTools.Sanitize.encodePlainText;
        let tags = gif.tags.split(",").filter(Boolean);
        let status = gif.isBlocked ? "Blocked" : gif.status === "approved" ? "Approved" : "Pending";
        let date = new Date(Number(gif.created)).toLocaleDateString(undefined, {day: "numeric", month: "short", year: "numeric"});
        let uploader = Number(gif.accountId) ? gif.uploader || "User" : "Guest";

        sidebar.innerHTML = `
            <div class="viewer-heading">
                <h3>Details</h3>
                ${gif.edit ? '<button class="edit-gif">Edit</button>' : ""}
            </div>
            <dl>
                <div><dt>Uploaded by</dt><dd>${escape(uploader)}</dd></div>
                <div><dt>Uploaded on</dt><dd>${date}</dd></div>
                <div><dt>Views</dt><dd>${Number(gif.views).toLocaleString()}</dd></div>
                ${gif.edit ? `<div><dt>Status</dt><dd class="${status.toLowerCase()}">${status}</dd></div>` : ""}
            </dl>
            ${gif.isNSFW || gif.isSensitive ? `<div class="warnings">${[gif.isNSFW && "NSFW", gif.isSensitive && "Sensitive"].filter(Boolean).join(" · ")}</div>` : ""}
            <div class="gif-tags">
                <h3>Tags</h3>
                <div>${tags.map(tag => `<button>${escape(tag)}</button>`).join("") || "<small>No tags yet</small>"}</div>
            </div>
            ${gif.edit ? `
                <details class="file-info">
                    <summary>File details</summary>
                    <p>${hash}</p>
                    <p>IP: ${escape(gif.ip || "Unknown")} · ${escape(gif.country_code || "Unknown")}</p>
                </details>
            ` : ""}
            ${saved ? '<small class="approved" role="status">Changes saved</small>' : ""}
            ${status === "Approved" ? '<button class="copy-link primary">Copy link</button>' : '<small>Only approved uploads have a public link.</small>'}
        `;

        sidebar.scrollTop = 0;
        if(gif.edit) sidebar.querySelector(".edit-gif").onclick = showEditor;
        for(let tag of sidebar.querySelectorAll(".gif-tags button")){
            tag.onclick = () => {
                customPrompt.closePrompt();
                if(document.querySelector("#accountPopup.open")) hideAccountPopup();
                searchByTag([tag.innerText]);
            };
        }

        let copy = sidebar.querySelector(".copy-link");
        if(copy) copy.onclick = async () => {
            let link = getLink();
            try {
                await navigator.clipboard.writeText(link);
                copy.innerText = "Link copied!";
                clearTimeout(copyTimeout);
                copyTimeout = setTimeout(() => copy.innerText = "Copy link", 1800);
            } catch(err){
                let field = sidebar.querySelector(".link-fallback") || document.createElement("input");
                field.className = "link-fallback";
                field.readOnly = true;
                field.value = link;
                copy.before(field);
                field.select();
            }
        };
    }

    function showEditor(){
        let previous = gif.edit;
        let row = document.querySelector(`#resourcePageTable tr[data-hash="${hash}"]`);
        let next = edit && row?.nextElementSibling?.dataset.hash;
        let max = Number("{{max_tags}}") || 20;
        sidebar.innerHTML = `
            <form id="gif-edit">
                <div class="viewer-heading">
                    <h3>Edit upload</h3>
                    <button class="cancel" type="button">Cancel</button>
                </div>
                <fieldset>
                    <legend>Visibility</legend>
                    <div class="visibility">
                        <label><input type="radio" name="visibility" value="pending">Pending</label>
                        <label><input type="radio" name="visibility" value="approved">Approved</label>
                        <label><input type="radio" name="visibility" value="blocked">Blocked</label>
                    </div>
                </fieldset>
                <fieldset>
                    <legend>Content warnings</legend>
                    <div class="warning-options">
                        <label><input type="checkbox" name="isNSFW"> NSFW</label>
                        <label><input type="checkbox" name="isSensitive"> Sensitive</label>
                    </div>
                    <small hidden>Remove the matching tag to turn off its warning.</small>
                </fieldset>
                <div>
                    <div class="viewer-heading">
                        <label for="edit-tag">Tags</label>
                        <small class="tag-count"></small>
                    </div>
                    <div class="tag-editor">
                        <input id="edit-tag" placeholder="Add a tag..." autocomplete="off">
                    </div>
                </div>
                <div class="edit-error" role="alert" hidden></div>
                <div class="save-actions">
                    <button class="primary" type="submit">Save changes</button>
                    ${next ? '<button class="next" type="submit">Save &amp; next</button>' : ""}
                </div>
                <details class="delete">
                    <summary>Delete upload</summary>
                    <p>This permanently deletes the original and both smaller versions.</p>
                    <button type="button">Delete permanently</button>
                </details>
            </form>
        `;

        sidebar.scrollTop = 0;
        let form = sidebar.querySelector("#gif-edit");
        let fields = form.elements;
        let error = form.querySelector(".edit-error");
        let tagInput = form.querySelector("#edit-tag");
        fields.visibility.value = previous.isBlocked ? "blocked" : previous.status;
        fields.isNSFW.checked = previous.isNSFW;
        fields.isSensitive.checked = previous.isSensitive;
        form.querySelector(".cancel").onclick = () => showDetails();

        function showError(text){
            error.innerText = text;
            error.hidden = !text;
        }

        function updateWarnings(tags){
            for(let key of ["isNSFW", "isSensitive"]){
                let field = fields[key];
                let forced = tags.has(key.slice(2).toLowerCase());
                if(forced === field.disabled) continue;
                if(forced) field.manual = field.checked;
                field.checked = forced || field.manual;
                field.disabled = forced;
            }
            form.querySelector(".warning-options + small").hidden = !fields.isNSFW.disabled && !fields.isSensitive.disabled;
        }

        let editor = setupTagEditor(tagInput, form.querySelector(".tag-count"), max, showError, updateWarnings);
        tagInput.value = previous.tags;
        editor.addTags();

        async function save(remove = false, openNext = false){
            if(busy || (!remove && !editor.addTags())) return;
            let visibility = fields.visibility.value;
            let changes = {
                status: visibility === "blocked" ? previous.status : visibility,
                isBlocked: visibility === "blocked",
                isNSFW: fields.isNSFW.disabled ? fields.isNSFW.manual : fields.isNSFW.checked,
                isSensitive: fields.isSensitive.disabled ? fields.isSensitive.manual : fields.isSensitive.checked,
                tags: [...editor.tags].join(",")
            };

            busy = true;
            form.inert = true;
            try {
                if(remove){
                    await API.RESOURCES.Delete(hash, previous.rowId);
                    if(!closed) customPrompt.closePrompt();
                    showSystemMessage({title: "Upload deleted", type: "success"});
                } else {
                    gif = await API.RESOURCES.Update(hash, previous, changes);
                    if(!closed && !openNext) showDetails(true);
                }
                updateGalleryEntry(gif, remove);
                if(document.querySelector("#resourcePageTable")) await initResourceList();
                if(openNext && !closed){
                    customPrompt.closePrompt();
                    await viewGIF(next, true);
                }
                if(document.querySelector("#my-uploads")) populateAccountPanels();
            } catch(err){
                showError(err.message);
            } finally {
                form.inert = false;
                busy = false;
            }
        }

        form.onsubmit = e => {
            e.preventDefault();
            save(false, e.submitter?.classList.contains("next"));
        };
        form.querySelector(".delete button").onclick = () => save(true);
    }

    if(edit && gif.edit) showEditor();
    else showDetails();
    loadFile();
}

function updateGalleryEntry(gif, remove){
    let entry = getContentContainer().querySelector(`.gif-entry-wrapper[data-hash="${gif.fileHash}"]`);
    if(!entry) return;
    if(remove || gif.isBlocked || gif.status !== "approved") return entry.remove();

    let img = entry.querySelector("img");
    img.classList.toggle("nsfw", !!gif.isNSFW);
    img.classList.toggle("sensitive", !!gif.isSensitive);
    entry.querySelector(".notice")?.remove();
    if(gif.isNSFW || gif.isSensitive){
        let notice = document.createElement("span");
        notice.className = "notice " + (gif.isNSFW ? "nsfw" : "sensitive");
        notice.innerText = gif.isNSFW ? "NSFW" : "Sensitive";
        entry.prepend(notice);
    }
}
