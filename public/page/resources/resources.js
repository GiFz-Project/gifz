document.addEventListener("pagechange", async e => {
    if (e.detail.page !== "resources") return;

    if(await API.ACCOUNT.PERMISSION.check("admin")) initResourceList();
});

function registerResourcePageContext(){
    if(window.registeredResourcePageContext) return;

    ContextMenu.registerClickEvent(
        "view resource row in page",
        [
            "#accountPopup .content #resourcePageTable tr[data-hash]",
        ],
        async (data) => {
            let hash = findAttributeUp(data.element, "data-hash", 3);
            if (!hash) return console.error("Couldnt show gif because hash wasnt found")
            viewGIF(hash, true);
        }
    )

    window.registeredResourcePageContext = true;
}

function initResourceSearchHandler(){
    let input = getResourcePageSearchElement();
    if(!input || input.dataset.init) return;

    let searchTimeout = null;
    getResourcePageSearchElement().addEventListener('input', function(){
        clearTimeout(searchTimeout);

        searchTimeout = setTimeout(async () => {
            if(input.isConnected) await initResourceList();
        }, 500)
    })

    input.dataset.init = "true";
}

function getResourcePageSearchElement(){
    return getAccountContentElement()?.querySelector("#resource-search");
}

function getResourceStatusFilter(){
    return getAccountContentElement()?.querySelector("select#status-filter")?.value;
}

function getResourceTypeFilter(){
    return getAccountContentElement()?.querySelector("select#type-filter")?.value;
}

async function initResourceList(){
    initResourceSearchHandler();
    registerResourcePageContext();

    let input = getResourcePageSearchElement();
    if(!input) return;
    let table = getAccountContentElement().querySelector("#resourcePageTable");
    let filters = {
        status: getResourceStatusFilter(),
        type: getResourceTypeFilter(),
        search: input.value.trim()
    };

    let request = JSON.stringify(filters);
    table.dataset.request = request;
    try {
        let {resources} = await API.RESOURCES.List(filters);
        if(!table.isConnected || table.dataset.request !== request) return;
        renderResourceRow(resources);
    } catch(err){
        if(table.dataset.request === request) table.innerText = "Couldnt load uploads";
    }
}

function renderResourceRow(resources){
    let table = getAccountContentElement().querySelector("#resourcePageTable");
    if(!resources.length){
        table.innerText = "No matching resources";
        return;
    }

    let escape = ChatTools.Sanitize.encodePlainText;
    table.innerHTML = `
        <table class="sql-table">
            <thead>
                <tr>
                    <th>File</th>
                    <th>Tags</th>
                    <th>Uploaded</th>
                    <th>Status</th>
                    <th></th>
                </tr>
            </thead>
            <tbody></tbody>
        </table>
    `;

    let body = table.querySelector("tbody");
    for(let resource of resources){
        let status = resource.isBlocked ? "blocked" : resource.status;
        let hash = resource.fileHash;
        if(!/^[a-f0-9]{64}$/.test(hash)) continue;
        body.insertAdjacentHTML("beforeend", `
            <tr data-hash="${hash}">
                <td title="${hash}">${escape(resource.type)} · ${hash.slice(0, 10)}</td>
                <td>${escape(resource.tags.split(",").join(", ") || "—")}</td>
                <td>${new Date(Number(resource.created)).toLocaleDateString()}</td>
                <td data-status="${escape(status)}">${escape(status)}</td>
                <td><button type="button">Edit</button></td>
            </tr>
        `);
    }
}
