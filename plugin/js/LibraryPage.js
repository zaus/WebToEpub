"use strict";

class LibraryPage {
    constructor() {
        this.shelf = document.getElementById("libraryShelf");
        this.status = document.getElementById("libraryStatus");
        this.sort = document.getElementById("librarySort");
        this.dialog = document.getElementById("libraryMetadataDialog");
        this.form = document.getElementById("libraryMetadataForm");
        this.selectAllInput = document.getElementById("librarySelectAll");
        this.draggedId = null;
        this.activeBook = null;
        this.selected = new Set();
        this.readingList = new ReadingList();
        this.readingList.readFromLocalStorage();
        this.externalStorage = null;
        this.storageReady = this.initializeExternalStorage();
        let downloadAfterUpdate = this.downloadAfterUpdateElement();
        downloadAfterUpdate.checked = window.localStorage.getItem("LibDownloadEpubAfterUpdate") === "true";
        Library.userPreferences = {
            readingList: this.readingList,
            LibDownloadEpubAfterUpdate: {value: downloadAfterUpdate.checked},
            loadReadingListFromJson: json => {
                let value = json.ReadingList ?? json;
                this.readingList.epubs = ReadingList.fromJson(JSON.stringify(value)).epubs;
                this.readingList.writeToLocalStorage();
            }
        };
        this.applyTheme();
        window.addEventListener("wepub-library-changed", event => {
            if (event.detail?.state === "busy") {
                this.status.textContent = "Working...";
            } else {
                this.load().catch(error => this.showError(error));
            }
        });
        window.addEventListener("wepub-library-error", event => this.showError(event.detail.error));
        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName === "local" && Object.keys(changes).some(key =>
                key === "LibArray" || key.startsWith("LibEpub") || key.startsWith("LibNewChapterCount") ||
                key.startsWith("LibPendingChapterCount") || key.startsWith("LibUpdatedAt") ||
                key.startsWith("LibFilename") || key.startsWith("LibLocked")            )) {
                this.load().catch(error => this.showError(error));
            }
        });
    }

    downloadAfterUpdateElement() {
        return document.getElementById("libraryDownloadAfterUpdate");
    }

    applyTheme() {
        this.read("themeColor").then(items => {
            let theme = items.themeColor || window.localStorage.getItem("themeColor") || "";
            document.documentElement.dataset.libraryTheme = theme === "LightMode"
                ? "light"
                : theme === "DarkMode" ? "dark" : "";
            let autoDark = document.getElementById("autoDark");
            let alwaysDark = document.getElementById("alwaysDark");
            if (autoDark) {
                autoDark.disabled = theme !== "";
            }
            if (alwaysDark) {
                alwaysDark.disabled = theme !== "DarkMode";
            }
        }).catch(() => {});
    }

    async initializeExternalStorage() {
        let items = await this.read("ExternalEpubStorage");
        if (items.ExternalEpubStorage?.enabled) {
            this.externalStorage = new ExternalEpubStorage();
            Library.epubStorage = this.externalStorage;
        }
    }

    read(keys) {
        return new Promise((resolve, reject) => {
            chrome.storage.local.get(keys, items => chrome.runtime.lastError
                ? reject(new Error(chrome.runtime.lastError.message))
                : resolve(items));
        });
    }

    write(items) {
        return new Promise((resolve, reject) => {
            chrome.storage.local.set(items, () => chrome.runtime.lastError
                ? reject(new Error(chrome.runtime.lastError.message))
                : resolve());
        });
    }

    remove(keys) {
        return new Promise((resolve, reject) => {
            chrome.storage.local.remove(keys, () => chrome.runtime.lastError
                ? reject(new Error(chrome.runtime.lastError.message))
                : resolve());
        });
    }

    async load() {
        await this.storageReady;
        let items = await this.read(null);
        let ids = Array.isArray(items.LibArray)
            ? items.LibArray.map(String)
            : Object.keys(items).filter(key => key.startsWith("LibEpub")).map(key => key.slice("LibEpub".length));
        let books = await Promise.all(ids.map(async id => {
            let metadata = [];
            try {
                metadata = await Library.LibGetMetadata(id);
            } catch {
                // Keep browser metadata usable when an EPUB is temporarily unavailable.
            }
            return {
                id,
                title: metadata[0] || items["LibFilename" + id] || "Book " + id,
                filename: items["LibFilename" + id] || "Book " + id,
                url: items["LibStoryURL" + id] || "",
                cover: items["LibCover" + id] || "",
                count: parseInt(items["LibNewChapterCount" + id] || "0", 10),
                pendingCount: parseInt(items["LibPendingChapterCount" + id] || "0", 10),
                addedAt: Date.parse(items["LibAddedAt" + id]) || 0,
                updatedAt: Date.parse(items["LibUpdatedAt" + id]) || 0,
                locked: items["LibLocked" + id] === true
            };
        }));
        if (this.sort.value === "title") {
            books.sort((a, b) => a.title.localeCompare(b.title));
        } else if (this.sort.value === "new") {
            books.sort((a, b) => b.count - a.count);
        } else if (this.sort.value === "recentAdded") {
            books.sort((a, b) => b.addedAt - a.addedAt);
        } else if (this.sort.value === "recentUpdated") {
            books.sort((a, b) => b.updatedAt - a.updatedAt);
        }
        this.status.textContent = books.length === 1 ? "1 book" : books.length + " books";
        this.updateSelectionSummary();
        this.render(books);
    }

    render(books) {
        this.shelf.replaceChildren();
        for (let book of books) {
            let card = document.createElement("article");
            card.className = "libraryCard";
            if (book.locked) {
                card.classList.add("locked");
            }
            card.dataset.bookId = book.id;
            card.draggable = this.sort.value === "manual";

            let checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.className = "librarySelection";
            checkbox.checked = this.selected.has(book.id);
            checkbox.setAttribute("aria-label", "Select " + book.title);
            checkbox.addEventListener("change", () => {
                checkbox.checked ? this.selected.add(book.id) : this.selected.delete(book.id);
                card.classList.toggle("selected", checkbox.checked);
                this.updateSelectionSummary();
            });

            let coverButton = document.createElement("button");
            coverButton.type = "button";
            coverButton.className = "libraryCoverButton";
            coverButton.setAttribute("aria-label", "Edit " + book.title);
            let cover = document.createElement("img");
            cover.alt = book.title + " cover";
            cover.src = book.cover;
            coverButton.appendChild(cover);
            coverButton.addEventListener("click", () => this.showMetadata(book));

            let body = document.createElement("div");
            body.className = "libraryCardBody";
            let titleRow = document.createElement("label");
            titleRow.className = "libraryTitleRow";
            let title = document.createElement("h2");
            title.className = "libraryTitle";
            title.title = book.title;
            title.textContent = book.title;
            titleRow.append(checkbox, title);
            let count = document.createElement("p");
            count.className = "libraryCount";
            count.textContent = book.pendingCount > 0
                ? book.pendingCount + " new chapters available"
                : book.count > 0 ? book.count + " chapters added; download available" : "";
            let actions = document.createElement("div");
            actions.className = "libraryActions";
            let mergeInput = document.createElement("input");
            mergeInput.type = "file";
            mergeInput.accept = ".epub,application/epub+zip";
            mergeInput.hidden = true;
            mergeInput.addEventListener("change", async () => {
                if (!mergeInput.files[0]) {
                    return;
                }
                try {
                    await Library.LibMergeUpload({dataset: {libepubid: book.id}, files: mergeInput.files});
                    await this.load();
                } catch (error) {
                    this.showError(error);
                } finally {
                    mergeInput.value = "";
                }
            });
            actions.appendChild(this.splitButton(
                "Update",
                () => this.queueAcquisition([{id: book.id, url: book.url, action: "update"}]),
                [
                    ["Metadata", () => this.showMetadata(book), "Edit the book's metadata"],
                    [book.locked ? "Unlock" : "Lock", async () => {
                        await Library.LibToggleLock(null, book.id);
                        // await this.load();
                        this.shelf.querySelector(`[data-id="${book.id}"]`)?.classList.toggle("locked", !book.locked);
                    }, `${(book.locked ? "Unl" : "L")}ock the book, ${(book.locked ? "allowing" : "preventing")} further updates`],
                    ["Merge EPUB", () => mergeInput.click(), "Merge an EPUB file into this book"],
                    ["Delete", async () => {
                        if (window.confirm("Delete \"" + book.title + "\" from the library?")) {
                            await this.deleteBook(book);
                        }
                    }, "Delete the book from the library"]
                ]
            ));
            actions.appendChild(this.splitButton(
                "Check",
                () => this.queueAcquisition([{id: book.id, url: book.url, action: "preview"}]),
                [
                    ["Go to Source", () => chrome.tabs.create({url: book.url}), "Open the book's source in a new tab"],
                    ["Download", () => this.download(book), "Download the book as an EPUB"]
                ]
            ));
            actions.appendChild(mergeInput);

            body.append(titleRow, count, actions);
            card.classList.toggle("selected", this.selected.has(book.id));
            card.append(coverButton, body);
            this.bindDrag(card, book.id);
            this.shelf.appendChild(card);
        }
    }

    actionButton(label, handler, pressed = false, description = "") {
        let button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (description) {
            button.title = description;
        }
        if (pressed) {
            button.setAttribute("aria-pressed", "true");
        }
        button.addEventListener("click", () => Promise.resolve(handler(button)).catch(error => this.showError(error)));
        return button;
    }

    splitButton(primaryLabel, primaryHandler, secondaryActions) {
        let group = document.createElement("span");
        group.className = "librarySplitAction";
        let primary = this.actionButton(primaryLabel, primaryHandler);
        let menu = document.createElement("details");
        menu.className = "libraryActionMenu";
        let toggle = document.createElement("summary");
        toggle.setAttribute("aria-label", primaryLabel + " more actions");
        toggle.textContent = "▾";
        let list = document.createElement("div");
        list.className = "libraryActionMenuItems";
        for (let [label, handler, description] of secondaryActions) {
            list.appendChild(this.actionButton(label, async () => {
                menu.open = false;
                await handler();
            }, false, description));
        }
        menu.append(toggle, list);
        group.append(primary, menu);
        return group;
    }

    bindDrag(card, id) {
        card.addEventListener("dragstart", event => {
            this.draggedId = id;
            card.classList.add("dragging");
            event.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragend", () => card.classList.remove("dragging"));
        card.addEventListener("dragover", event => {
            if (this.sort.value === "manual") {
                event.preventDefault();
            }
        });
        card.addEventListener("drop", event => {
            event.preventDefault();
            if (this.sort.value === "manual" && this.draggedId) {
                this.move(this.draggedId, id).catch(error => this.showError(error));
            }
        });
    }

    async showMetadata(book) {
        this.activeBook = book;
        let metadata = await Library.LibGetMetadata(book.id);
        let values = [
            metadata[0] || book.title,
            metadata[1] || "",
            metadata[2] || "",
            metadata[3] || "",
            metadata[4] || "",
            metadata[5] || "",
            "",
            book.url,
            book.filename || book.title
        ];
        let ids = [
            "libraryMetadataBookTitle", "libraryMetadataAuthor", "libraryMetadataLanguage",
            "libraryMetadataSubject", "libraryMetadataDescription", "libraryMetadataPublisher",
            "libraryMetadataCoverUrl", "libraryMetadataStoryUrl", "libraryMetadataFilename"
        ];
        ids.forEach((id, index) => { document.getElementById(id).value = values[index]; });
        this.dialog.showModal();
    }

    async saveMetadata() {
        if (!this.activeBook) {
            return;
        }
        let id = this.activeBook.id;
        let fields = {
            LibTitleInput: document.getElementById("libraryMetadataBookTitle").value,
            LibAuthorInput: document.getElementById("libraryMetadataAuthor").value,
            LibLanguageInput: document.getElementById("libraryMetadataLanguage").value,
            LibSubjectInput: document.getElementById("libraryMetadataSubject").value,
            LibDescriptionInput: document.getElementById("libraryMetadataDescription").value,
            LibPublisherInput: document.getElementById("libraryMetadataPublisher").value,
            LibCoverImageUrlInput: document.getElementById("libraryMetadataCoverUrl").value
        };
        await Library.LibSaveMetadataChangeQueued(id, fields);
        await this.write({
            ["LibStoryURL" + id]: document.getElementById("libraryMetadataStoryUrl").value,
            ["LibFilename" + id]: document.getElementById("libraryMetadataFilename").value
        });
        this.dialog.close();
        this.activeBook = null;
        await this.load();
    }

    async move(fromId, toId) {
        if (fromId === toId) {
            return;
        }
        let items = await this.read("LibArray");
        let ids = Array.isArray(items.LibArray) ? items.LibArray.map(String) : [];
        let from = ids.indexOf(String(fromId));
        let to = ids.indexOf(String(toId));
        if (from < 0 || to < 0) {
            return;
        }
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        await this.write({LibArray: ids});
        await this.load();
    }

    async deleteBook(book) {
        await Library.LibDeleteEpub({dataset: {libepubid: book.id}});
        this.selected.delete(book.id);
        await this.load();
    }

    async download(book) {
        let epub = await Library.epubStorage.get(book.id);
        if (epub == null) {
            throw new Error("EPUB not found in library storage.");
        }
        let blob = await Library.LibConvertDataUrlToBlob(epub);
        this.downloadBlob(blob, (book.filename || book.title || "Book") + ".epub");
        await Library.LibRemoveFromStorage(["LibNewChapterCount" + book.id]);
        await this.load();
    }

    selectedBooks() {
        return [...this.selected];
    }

    updateSelectionSummary() {
        let cardIds = [...document.querySelectorAll(".libraryCard")].map(card => card.dataset.bookId);
        this.selectAllInput.checked = cardIds.length > 0 && cardIds.every(id => this.selected.has(id));
    }

    async selectAll(checked) {
        this.selected.clear();
        if (checked) {
            for (let input of await this.read("LibArray").then(items => items.LibArray ?? [])) {
                this.selected.add(String(input));
            }
        }
        await this.load();
    }

    async selectedBookData() {
        let items = await this.read(null);
        return this.selectedBooks().map(id => ({
            id,
            url: items["LibStoryURL" + id] || "",
            title: items["LibFilename" + id] || "Book " + id,
            filename: items["LibFilename" + id] || "Book " + id,
            locked: items["LibLocked" + id] === true
        }));
    }

    async updateSelected(includeLocked) {
        let books = await this.selectedBookData();
        if (!includeLocked) {
            books = books.filter(book => !book.locked);
        }
        if (books.length === 0) {
            throw new Error("Select one or more library entries first.");
        }
        await this.queueAcquisition(books.map(book => ({id: book.id, url: book.url, action: "update"})));
    }

    async updateAllUnlocked() {
        let items = await this.read(null);
        let ids = (items.LibArray ?? []).map(String).filter(id => items["LibLocked" + id] !== true);
        await this.queueAcquisition(ids.map(id => ({id, url: items["LibStoryURL" + id] || "", action: "update"})));
    }

    async queueAcquisition(tasks) {
        tasks = tasks.filter(task => /^https?:\/\//.test(task.url));
        if (tasks.length === 0) {
            throw new Error("No valid source URL is available.");
        }
        await this.write({WepubAcquisitionTasks: tasks});
        await chrome.tabs.create({url: chrome.runtime.getURL("popup.html") + "?task=1"});
    }

    async downloadSelected() {
        let books = await this.selectedBookData();
        if (books.length === 0) {
            throw new Error("Select one or more library entries first.");
        }
        for (let book of books) {
            await this.download(book);
        }
    }

    async deleteSelected() {
        let books = await this.selectedBookData();
        if (books.length === 0) {
            throw new Error("Select one or more library entries first.");
        }
        if (!window.confirm("Delete " + books.length + " selected entries?")) {
            return;
        }
        for (let book of books) {
            await this.deleteBook(book);
        }
    }

    async clearLibrary() {
        let items = await this.read(null);
        let ids = (items.LibArray ?? []).map(String);
        if (!window.confirm("Delete all " + ids.length + " library entries?")) {
            return;
        }
        for (let id of ids) {
            await Library.LibDeleteEpub({dataset: {libepubid: id}});
        }
        await this.load();
    }

    async exportLibrary() {
        let blob = await Library.LibCreateArchive();
        let date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
        this.downloadBlob(blob, `Libraryexport-${date}.zip`);
    }

    async importLibrary(file) {
        if (!file) {
            return;
        }
        if (/\.zip$/i.test(file.name)) {
            await Library.LibFileReaderloadImport(file);
        } else {
            let text = await file.text();
            await Library.LibFileReaderloadImportLegacy(text);
        }
        await this.load();
    }

    async uploadEpub(file) {
        if (!file) {
            return;
        }
        await Library.LibHandleUpdate(-1, file, "", file.name.replace(/\.epub$/i, ""), -1);
        await this.load();
    }

    async acquireUrls() {
        let urls = document.getElementById("librarySourceUrls").value
            .split(/\r?\n/).map(value => value.trim()).filter(value => URL.canParse(value));
        await this.queueAcquisition(urls.map(url => ({url, action: "acquire"})));
    }

    downloadBlob(blob, filename) {
        let url = URL.createObjectURL(blob);
        let link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
    }

    async closeAfterDownload(blob, filename) {
        this.downloadBlob(blob, filename);
    }

    showError(error) {
        this.status.textContent = "Library action failed: " + error.message;
    }
}

let libraryPage = new LibraryPage();
let byId = id => document.getElementById(id);
byId("libraryMetadataClose").addEventListener("click", () => libraryPage.dialog.close());
byId("libraryMetadataCancel").addEventListener("click", () => libraryPage.dialog.close());
byId("libraryMetadataForm").addEventListener("submit", event => {
    event.preventDefault();
    libraryPage.saveMetadata().catch(error => libraryPage.showError(error));
});
byId("librarySort").addEventListener("change", () => libraryPage.load().catch(error => libraryPage.showError(error)));
byId("librarySelectAll").addEventListener("change", event => libraryPage.selectAll(event.target.checked).catch(error => libraryPage.showError(error)));
byId("libraryUpdateSelected").addEventListener("click", () => libraryPage.updateSelected(true).catch(error => libraryPage.showError(error)));
byId("libraryUpdateAll").addEventListener("click", () => libraryPage.updateAllUnlocked().catch(error => libraryPage.showError(error)));
byId("libraryDownloadSelected").addEventListener("click", () => libraryPage.downloadSelected().catch(error => libraryPage.showError(error)));
byId("libraryDeleteSelected").addEventListener("click", () => libraryPage.deleteSelected().catch(error => libraryPage.showError(error)));
byId("libraryExport").addEventListener("click", () => libraryPage.exportLibrary().catch(error => libraryPage.showError(error)));
byId("libraryClear").addEventListener("click", () => libraryPage.clearLibrary().catch(error => libraryPage.showError(error)));
byId("libraryImport").addEventListener("change", event => libraryPage.importLibrary(event.target.files[0]).catch(error => libraryPage.showError(error)).finally(() => { event.target.value = ""; }));
byId("libraryUpload").addEventListener("change", event => libraryPage.uploadEpub(event.target.files[0]).catch(error => libraryPage.showError(error)).finally(() => { event.target.value = ""; }));
byId("libraryAddSources").addEventListener("click", () => libraryPage.acquireUrls().catch(error => libraryPage.showError(error)));

let downloadAfterUpdate = byId("libraryDownloadAfterUpdate");
downloadAfterUpdate.addEventListener("change", () => {
    let enabled = downloadAfterUpdate.checked;
    window.localStorage.setItem("LibDownloadEpubAfterUpdate", String(enabled));
    Library.userPreferences.LibDownloadEpubAfterUpdate.value = enabled;
});

let sourceTabId = new URLSearchParams(window.location.search).get("id");
let acquireButton = byId("libraryAcquire");
if (/^\d+$/.test(sourceTabId ?? "")) {
    acquireButton.addEventListener("click", () => chrome.tabs.create({url: chrome.runtime.getURL("popup.html") + "?id=" + sourceTabId}));
} else {
    acquireButton.disabled = true;
    acquireButton.title = "Open the extension from the page you want to acquire.";
}

libraryPage.load().catch(error => libraryPage.showError(error));
