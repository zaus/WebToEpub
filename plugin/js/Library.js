/*
  Library class to save Epubs from stories which are ongoing
*/
"use strict";

class Library { // eslint-disable-line no-unused-vars
    constructor() {
    }

    onUserPreferencesUpdate(userPreferences) {
        Library.userPreferences = userPreferences;
    }

    async LibAddToLibrary(AddEpub, fileName, startingUrlInput, overwriteExisting, backgroundDownload, waitForDownload = true) {
        return Library.LibQueueAcquisition(startingUrlInput, () =>
            this.LibAddToLibraryQueued(AddEpub, fileName, startingUrlInput, overwriteExisting, backgroundDownload, waitForDownload));
    }

    static async LibQueueAcquisition(url, operation) {
        return Library.LibQueueByKey(Library.acquisitionQueues, url, operation);
    }

    static async LibQueueByKey(queues, key, operation) {
        let previous = queues.get(key) || Promise.resolve();
        let pending = previous.then(operation, operation);
        queues.set(key, pending);
        try {
            return await pending;
        } finally {
            if (queues.get(key) === pending) {
                queues.delete(key);
            }
        }
    }

    async LibAddToLibraryQueued(AddEpub, fileName, startingUrlInput, overwriteExisting, backgroundDownload, waitForDownload) {
        Library.LibNotifyLibraryBusy();
        let CurrentLibStoryIds = await Library.LibGetStorageIDsForWrite();
        let CurrentLibStoryURLKeys = CurrentLibStoryIds.map(a => "LibStoryURL" + a);
        let CurrentLibStoryURLs = await Library.LibReadStorageForWrite(CurrentLibStoryURLKeys);
        let LibidURL = -1;
        for (let i = 0; i < CurrentLibStoryURLKeys.length; i++) {
            if (CurrentLibStoryURLs[CurrentLibStoryURLKeys[i]] == startingUrlInput) {
                LibidURL = CurrentLibStoryURLKeys[i].replace("LibStoryURL","");
                continue;
            }
        }
        if (LibidURL == -1) {
            await Library.LibHandleUpdate(-1, AddEpub, startingUrlInput, fileName.replace(".epub", ""), LibidURL);
            Library.userPreferences.readingList.addEpub(startingUrlInput);
            if (Library.LibShouldDownloadAfterUpdate()) {
                return Download.save(AddEpub, fileName.trim(), overwriteExisting, backgroundDownload);
            } else {
                return new Promise((resolve) => {resolve();});
            }
        }

        return Library.LibQueueByKey(Library.bookQueues, String(LibidURL), async () => {
            let PreviousEpubBase64 = await Library.LibRequireEpub(LibidURL);
            let MergedEpub = await Library.LibMergeEpub(PreviousEpubBase64, AddEpub, LibidURL);
            Library.userPreferences.readingList.addEpub(startingUrlInput);
            if (Library.LibShouldDownloadAfterUpdate()) {
                fileName = EpubPacker.addExtensionIfMissing(await Library.LibGetFromStorage("LibFilename" + LibidURL));
                if (Download.isFileNameIllegalOnWindows(fileName)) {
                    ErrorLog.showErrorMessage(UIText.Error.errorIllegalFileName(fileName, Download.illegalWindowsFileNameChars));
                    return;
                }
                let download = () => Download.save(MergedEpub, fileName.trim(), overwriteExisting, backgroundDownload)
                    .then(async result => {
                        try {
                            await Library.LibSetInStorage({["LibNewChapterCount" + LibidURL]: "-1"});
                        } catch (error) {
                            throw new Error("The download request returned, but the chapter marker could not be saved: " + error.message);
                        }
                        return result;
                    });
                if (waitForDownload) {
                    return download();
                }
                Promise.resolve().then(download).catch(error => Library.LibReportError(error));
                return MergedEpub;
            } else {
                return new Promise((resolve) => {resolve();});
            }
        });
    }

    static LibShouldDownloadAfterUpdate() {
        let preference = Library.userPreferences?.LibDownloadEpubAfterUpdate?.value;
        if (preference != null) {
            return preference === true;
        }
        let checkbox = typeof document !== "undefined"
            ? document.getElementById("LibDownloadEpubAfterUpdateCheckbox")
            : null;
        return checkbox?.checked === true;
    }

    static LibHighestFileNumber(Content, Regex, String) {
        let array = Content.map(a => a = a.filename).filter(a => a.match(Regex)).map(a => a = parseInt(a.substring(String.length, String.length + 4)));
        return Math.max(...array);
    }

    static async LibMergeEpub(PreviousEpubBase64, AddEpubBlob, LibidURL) {
        Library.LibNotifyLibraryBusy();

        let PreviousEpubReader = await new zip.Data64URIReader(PreviousEpubBase64);
        let PreviousEpubZip = new zip.ZipReader(PreviousEpubReader, {useWebWorkers: false});
        let PreviousEpubContent = await PreviousEpubZip.getEntries();
        PreviousEpubContent = PreviousEpubContent.filter(a => a.directory == false);

        let AddEpubReader = await new zip.BlobReader(AddEpubBlob);
        let AddEpubZip = new zip.ZipReader(AddEpubReader, {useWebWorkers: false});
        let AddEpubContent = await AddEpubZip.getEntries();
        AddEpubContent = AddEpubContent.filter(a => a.directory == false);

        let MergedEpubWriter = new zip.BlobWriter("application/epub+zip");
        let MergedEpubZip = new zip.ZipWriter(MergedEpubWriter,{useWebWorkers: false,compressionMethod: 8, extendedTimestamp: false});
        //Copy PreviousEpub in MergedEpub
        for (let element of PreviousEpubContent.filter(a => a.filename != "OEBPS/content.opf" && a.filename != "OEBPS/toc.ncx" && a.filename != "OEBPS/toc.xhtml")) {
            if (element.filename == "mimetype") {
                MergedEpubZip.add(element.filename, new zip.TextReader(await element.getData(new zip.TextWriter())), {compressionMethod: 0});
                continue;
            }
            MergedEpubZip.add(element.filename, new zip.BlobReader(await element.getData(new zip.BlobWriter())));
        }

        let ImagenumberPreviousEpub = Library.LibHighestFileNumber(PreviousEpubContent, new RegExp("OEBPS/Images/[0-9]{4}"), "OEBPS/Images/") + 1;
        let TextnumberPreviousEpub = Library.LibHighestFileNumber(PreviousEpubContent, new RegExp("OEBPS/Text/[0-9]{4}"), "OEBPS/Text/") + 1;

        let AddEpubImageFolder = AddEpubContent.filter(a => a.filename.match(new RegExp("OEBPS/Images/[0-9]{4}")));
        let AddEpubImageFolderFilenames = AddEpubImageFolder.map(a => a = a.filename).sort();
        let AddEpubTextFolder = AddEpubContent.filter(a => a.filename.match(new RegExp("OEBPS/Text/[0-9]{4}")));
        let ImagenumberAddEpubIndex = 1;
        let TextnumberAddEpub = 0;
        let NewChapter = 0;
        if (AddEpubTextFolder.filter( a => a.filename == "OEBPS/Text/0000_Information.xhtml").length != 0) {
            TextnumberAddEpub++;
        }
        let AddEpubTextFile;
        let AddEpubImageFile;
        let PreviousEpubContentText = await PreviousEpubContent.filter( a => a.filename == "OEBPS/content.opf")[0].getData(new zip.TextWriter());
        let PreviousEpubTocText = await PreviousEpubContent.filter( a => a.filename == "OEBPS/toc.ncx")[0].getData(new zip.TextWriter());
        let PreviousEpubTocEpub3Text =  await (PreviousEpubContent.filter( a => a.filename == "OEBPS/toc.xhtml"))?.[0]?.getData(new zip.TextWriter());
        let AddEpubContentText = await AddEpubContent.filter( a => a.filename == "OEBPS/content.opf")[0].getData(new zip.TextWriter());
        let AddEpubTocText = await AddEpubContent.filter( a => a.filename == "OEBPS/toc.ncx")[0].getData(new zip.TextWriter());

        let regex1, regex2, regex3, regex4, string1, string2, string3, string4;
        // eslint-disable-next-line
        while ((AddEpubTextFile = AddEpubTextFolder.filter(a => a.filename.match(new RegExp("^OEBPS/Text/" + ("0000"+TextnumberAddEpub).slice(-4)+".+\.xhtml")))).length != 0) {

            AddEpubTextFile = AddEpubTextFile[0];
            let AddEpubTextFilestring = await AddEpubTextFile.getData(new zip.TextWriter());
            // eslint-disable-next-line
            while ((AddEpubImageFile = AddEpubImageFolder.filter(a => a.filename == AddEpubImageFolderFilenames[ImagenumberAddEpubIndex])).length != 0) {
                AddEpubImageFile = AddEpubImageFile[0];
                let ImagenumberAddEpub = parseInt(AddEpubImageFile.filename.substring(13, 17));
                if (AddEpubTextFilestring.search(AddEpubImageFile.filename.replace("OEBPS/", ""))==-1) {
                    break;
                }
                // eslint-disable-next-line
                MergedEpubZip.add(AddEpubImageFile.filename.replace(("0000"+ImagenumberAddEpub).slice(-4),("0000"+ImagenumberPreviousEpub).slice(-4)),  new zip.BlobReader(await AddEpubImageFile.getData(new zip.BlobWriter())));
                AddEpubTextFilestring = AddEpubTextFilestring.replace(AddEpubImageFile.filename.replace("OEBPS", ""), AddEpubImageFile.filename.replace("OEBPS", "").replace(("/Images/0000"+ImagenumberAddEpub).slice(-4), ("/Images/0000"+ImagenumberPreviousEpub).slice(-4)));
                // eslint-disable-next-line
                regex1 = new RegExp('<dc:source id="id.image'+(("0000"+ImagenumberAddEpub).slice(-4))+'">'+".+?<\/dc:source>");
                regex2 = ("0000"+ImagenumberAddEpub).slice(-4);
                string1 = "</metadata>";
                string2 = ("0000"+ImagenumberPreviousEpub).slice(-4);
                PreviousEpubContentText = Library.LibManipulateContentFromTO(AddEpubContentText, PreviousEpubContentText, regex1, string1, regex2, string2);
                // eslint-disable-next-line
                regex1 = new RegExp('<item href="Images\/'+(("0000"+ImagenumberAddEpub).slice(-4))+".+?\/>");
                // eslint-disable-next-line
                regex2 = new RegExp("Images\/"+(("0000"+ImagenumberAddEpub).slice(-4))+"");
                // eslint-disable-next-line
                regex3 = new RegExp('id="image'+(("0000"+ImagenumberAddEpub).slice(-4)));
                string1 = "</manifest>";
                string2 = "Images/"+(("0000"+ImagenumberPreviousEpub).slice(-4));
                // eslint-disable-next-line
                string3 = 'id="image'+(("0000"+ImagenumberPreviousEpub).slice(-4));
                PreviousEpubContentText = Library.LibManipulateContentFromTO(AddEpubContentText, PreviousEpubContentText, regex1, string1, regex2, string2, regex3, string3);
                ImagenumberAddEpubIndex++;
                ImagenumberPreviousEpub++;
            }
            let newChaptername = AddEpubTextFile.filename.replace(("0000"+TextnumberAddEpub).slice(-4),("0000"+TextnumberPreviousEpub).slice(-4));
            MergedEpubZip.add(newChaptername, new zip.TextReader(AddEpubTextFilestring));
            // eslint-disable-next-line
            regex1 = new RegExp('<dc:source id="id.xhtml'+(("0000"+TextnumberAddEpub).slice(-4))+'">'+".+?<\/dc:source>");
            regex2 = ("0000"+TextnumberAddEpub).slice(-4);
            string1 = "</metadata>";
            string2 = ("0000"+TextnumberPreviousEpub).slice(-4);
            PreviousEpubContentText = Library.LibManipulateContentFromTO(AddEpubContentText, PreviousEpubContentText, regex1, string1, regex2, string2);
            // eslint-disable-next-line
            regex1 = new RegExp('<item href="Text\/'+(("0000"+TextnumberAddEpub).slice(-4))+".+?\/>");
            // eslint-disable-next-line
            regex2 = new RegExp("Text\/"+(("0000"+TextnumberAddEpub).slice(-4))+"");
            // eslint-disable-next-line
            regex3 = new RegExp('id="xhtml'+(("0000"+TextnumberAddEpub).slice(-4)));
            string1 = "</manifest>";
            string2 = "Text/"+(("0000"+TextnumberPreviousEpub).slice(-4));
            // eslint-disable-next-line
            string3 = 'id="xhtml'+(("0000"+TextnumberPreviousEpub).slice(-4));
            PreviousEpubContentText = Library.LibManipulateContentFromTO(AddEpubContentText, PreviousEpubContentText, regex1, string1, regex2, string2, regex3, string3);
            // eslint-disable-next-line
            regex1 = new RegExp('<itemref idref="xhtml'+(("0000"+TextnumberAddEpub).slice(-4))+'"\/>');
            regex2 = new RegExp("xhtml"+(("0000"+TextnumberAddEpub).slice(-4))+"");
            string1 = "</spine>";
            string2 = "xhtml"+(("0000"+TextnumberPreviousEpub).slice(-4));
            PreviousEpubContentText = Library.LibManipulateContentFromTO(AddEpubContentText, PreviousEpubContentText, regex1, string1, regex2, string2);
            // eslint-disable-next-line
            regex1 = new RegExp('<navPoint id="body'+(("0000"+(TextnumberAddEpub+1)).slice(-4))+'".+?<\/navPoint>');
            regex2 = new RegExp("body"+(("0000"+(TextnumberAddEpub+1)).slice(-4))+"");
            // eslint-disable-next-line
            regex3 = new RegExp('playOrder="'+(TextnumberAddEpub+1)+'"');
            // eslint-disable-next-line
            regex4 = new RegExp('<content src="'+AddEpubTextFile.filename.slice(6)+'"\/>');
            string1 = "</navMap>";
            string2 = "body"+(("0000"+(TextnumberPreviousEpub+1)).slice(-4));
            // eslint-disable-next-line
            string3 = 'playOrder="'+(TextnumberPreviousEpub+1)+'"';
            // eslint-disable-next-line
            string4 = '<content src="' + newChaptername.slice(6) + '"/>';
            PreviousEpubTocText = Library.LibManipulateContentFromTO(AddEpubTocText, PreviousEpubTocText, regex1, string1, regex2, string2, regex3, string3, regex4, string4);
            if (PreviousEpubTocEpub3Text != null) {
                string1 = "</ol></nav>";
                regex2 = new RegExp(".+<text>");
                regex3 = new RegExp("</text>.+");
                string2 = "<li><a href=\""+ newChaptername.slice(6) + "\">"+AddEpubTocText.match(regex1)[0].replace(regex2, "").replace(regex3, "")+"</a></li>";
                PreviousEpubTocEpub3Text = PreviousEpubTocEpub3Text.replace(string1, string2+string1);
            }
            TextnumberPreviousEpub++;
            TextnumberAddEpub++;
            NewChapter++;
        }
        MergedEpubZip.add("OEBPS/content.opf", new zip.TextReader(PreviousEpubContentText));
        MergedEpubZip.add("OEBPS/toc.ncx", new zip.TextReader(PreviousEpubTocText));
        if (PreviousEpubTocEpub3Text != null) {
            MergedEpubZip.add("OEBPS/toc.xhtml", new zip.TextReader(PreviousEpubTocEpub3Text));
        }
        let content = await MergedEpubZip.close();
        let storyKey = "LibStoryURL" + LibidURL;
        let filenameKey = "LibFilename" + LibidURL;
        let metadata = await Library.LibReadStorageForWrite([storyKey, filenameKey]);
        await Library.LibHandleUpdate(-1, content, metadata[storyKey], metadata[filenameKey], LibidURL, NewChapter);
        return content;
    }

    static LibManipulateContentFromTO(ContentFrom = "", ContentTo = "", regexFrom1 = "", stringTo1 = "", regexFrom2 = "", stringTo2 = "", regexFrom3 = "", stringTo3 = "", regexFrom4 = "", stringTo4 = "") {
        return ContentTo.replace(stringTo1, ContentFrom.match(regexFrom1)[0].replace(regexFrom2, stringTo2).replace(regexFrom3, stringTo3).replace(regexFrom4, stringTo4)+stringTo1);
    }

    static async LibSaveCoverImgInStorage(idfromepub) {
        if (await Library.LibGetFromStorage("LibCover" + idfromepub) != null) {
            return;
        }
        let epub = await Library.epubStorage.get(idfromepub);
        if (epub == null) {
            throw new Error("EPUB not found in library storage.");
        }
        let saveCover = cover => new Promise((resolve, reject) => {
            chrome.storage.local.set({["LibCover" + idfromepub]: cover}, function() {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve();
                }
            });
        });
        try {
            let EpubReader = await new zip.Data64URIReader(epub);
            let EpubZip = new zip.ZipReader(EpubReader, {useWebWorkers: false});
            let EpubContent =  await EpubZip.getEntries();
            EpubContent = EpubContent.filter(a => a.directory == false);

            let Coverxml = await EpubContent.filter( a => a.filename == "OEBPS/Text/Cover.xhtml")[0].getData(new zip.TextWriter());
            let CoverimgPath = "OEBPS"+Coverxml.match(/"..\/Images\/000.+?"/)[0].replace(/"../,"").replace("\"","");
            let Coverimage = await EpubContent.filter( a => a.filename == CoverimgPath)[0].getData(new zip.Data64URIWriter());

            let CoverFiletype = CoverimgPath.split(".")[1];
            if (CoverFiletype == "svg") {
                CoverFiletype = "svg+xml";
            }
            let Cover = Coverimage.replace("data:;base64,", "data:image/"+CoverFiletype+";base64,");
            return saveCover(Cover);
        } catch {
            let no_cover_svg = "data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiPz4KPCFET0NUWVBFIHN2ZyBQVUJMSUMgIi0vL1czQy8vRFREIFNWRyAxLjEvL0VOIiAiaHR0cDovL3d3dy53My5vcmcvR3JhcGhpY3MvU1ZHLzEuMS9EVEQvc3ZnMTEuZHRkIj4KPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHhtbG5zOnhsaW5rPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5L3hsaW5rIiB2ZXJzaW9uPSIxLjEiIHdpZHRoPSIxNjFweCIgaGVpZ2h0PSIxODFweCIgdmlld0JveD0iLTAuNSAtMC41IDE2MSAxODEiIHN0eWxlPSJiYWNrZ3JvdW5kLWNvbG9yOiByZ2IoMjU1LCAyNTUsIDI1NSk7Ij48ZGVmcy8+PGc+PHJlY3QgeD0iMCIgeT0iMy4yNCIgd2lkdGg9IjE2MCIgaGVpZ2h0PSIxNzMuNTIiIGZpbGw9InJnYigyNTUsIDI1NSwgMjU1KSIgc3Ryb2tlPSJyZ2IoMCwgMCwgMCkiIHBvaW50ZXItZXZlbnRzPSJhbGwiLz48cmVjdCB4PSI0Mi4wNyIgeT0iMzMuMjkiIHdpZHRoPSI3NS44NyIgaGVpZ2h0PSI3NS4xMiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSJyZ2IoMCwgMCwgMCkiIHN0cm9rZS13aWR0aD0iNC41MSIgcG9pbnRlci1ldmVudHM9ImFsbCIvPjxlbGxpcHNlIGN4PSI2Ni4xIiBjeT0iNTEuMzEiIHJ4PSI2LjAwOTM4OTY3MTM2MTUwMiIgcnk9IjYuMDA5Mzg5NjcxMzYxNTAyIiBmaWxsPSJub25lIiBzdHJva2U9InJnYigwLCAwLCAwKSIgc3Ryb2tlLXdpZHRoPSI0LjUxIiBwb2ludGVyLWV2ZW50cz0iYWxsIi8+PHBhdGggZD0iTSA0Mi4wNyA5MC4zOCBMIDU3LjA5IDcwLjg1IEwgNzIuMTEgOTcuODkgTCA5MS42NCA1Mi44MiBMIDExNy45MyAxMDAuODkiIGZpbGw9Im5vbmUiIHN0cm9rZT0icmdiKDAsIDAsIDApIiBzdHJva2Utd2lkdGg9IjQuNTEiIHN0cm9rZS1taXRlcmxpbWl0PSIxMCIgcG9pbnRlci1ldmVudHM9ImFsbCIvPjxnIGZpbGw9IiMwMDAwMDAiIGZvbnQtZmFtaWx5PSJBcmlhbCxIZWx2ZXRpY2EiIGZvbnQtd2VpZ2h0PSJib2xkIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LXNpemU9IjIyLjUzNTIxMTI2NzYwNTYzMnB4Ij48dGV4dCB4PSI3OS41IiB5PSIxNDUuNzQiPk5vIGltYWdlPC90ZXh0PjwvZz48ZyBmaWxsPSIjMDAwMDAwIiBmb250LWZhbWlseT0iQXJpYWwsSGVsdmV0aWNhIiBmb250LXdlaWdodD0iYm9sZCIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZm9udC1zaXplPSIyMi41MzUyMTEyNjc2MDU2MzJweCI+PHRleHQgeD0iNzkuNSIgeT0iMTYzLjk5Ij5hdmFpbGFibGU8L3RleHQ+PC9nPjwvZz48L3N2Zz4=";
            return saveCover(no_cover_svg);
        }
    }

    static async Libdeleteall() {
        Library.LibNotifyLibraryBusy();
        let CurrentLibStoryIds = await Library.LibGetStorageIDs();
        let CurrentLibStoryURLKeys = CurrentLibStoryIds.map(a => "LibStoryURL" + a);
        let CurrentLibStoryURLs = await Library.LibGetFromStorageArray(CurrentLibStoryURLKeys);
        for (let i = 0; i < CurrentLibStoryURLKeys.length; i++) {
            Library.userPreferences.readingList.tryDeleteEpubAndSave(CurrentLibStoryURLs[CurrentLibStoryURLKeys[i]]);
        }
        chrome.storage.local.clear();
        Library.LibNotifyLibraryChanged();
    }

    static async LibChangeOrder(libepubid, change) {
        let LibArray = [];
        LibArray = await Library.LibGetFromStorage("LibArray");
        for (let i = 0; i < LibArray.length; i++) {
            if (LibArray[i] == libepubid) {
                if (i+change < 0 || i+change >= LibArray.length) {
                    return;
                }
                let temp1 = LibArray[i];
                LibArray[i] = LibArray[i+change];
                LibArray[i+change] = temp1;
                break;
            }
        }
        chrome.storage.local.set({
            ["LibArray"]: LibArray
        });
        Library.LibNotifyLibraryChanged();
    }

    static LibChangeOrderUp(objbtn) {
        Library.LibChangeOrder(objbtn.dataset.libepubid, -1);
    }

    static LibChangeOrderDown(objbtn) {
        Library.LibChangeOrder(objbtn.dataset.libepubid, 1);
    }

    static LibSortShelfItems(items, sort) {
        let sorted = [...items];
        if (sort === "title") {
            sorted.sort((a, b) => a.title.localeCompare(b.title));
        } else if (sort === "new") {
            sorted.sort((a, b) => b.count - a.count);
        }
        return sorted;
    }

    static async LibMoveShelfBook(fromId, toId) {
        if (fromId === toId) {
            return;
        }
        let ids = await Library.LibGetFromStorage("LibArray");
        if (!Array.isArray(ids)) {
            ids = await Library.LibGetStorageIDs();
        }
        ids = ids.map(id => String(id));
        fromId = String(fromId);
        toId = String(toId);
        let from = ids.indexOf(fromId);
        let to = ids.indexOf(toId);
        if (from < 0 || to < 0) {
            return;
        }
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        await Library.LibSetInStorage({LibArray: ids});
        await Library.LibNotifyLibraryChanged();
    }

    static async LibCreateStorageIDs(AppendID) {
        let LibArray = [];
        if (AppendID == undefined) {
            let CurrentLibKeys = await Library.LibGetAllLibStorageKeys("LibEpub");
            for (let i = 0; i < CurrentLibKeys.length; i++) {
                LibArray.push(CurrentLibKeys[i].replace("LibEpub",""));
            }
        } else {
            LibArray = await Library.LibGetFromStorage("LibArray");
            if (LibArray.filter(a => a == AppendID).length > 0) {
                return;
            }
            LibArray.push(AppendID);
        }
        await Library.LibSetInStorage({["LibArray"]: LibArray});
    }

    static async LibRemoveStorageIDs(RemoveID) {
        let LibArray = await Library.LibGetFromStorage("LibArray");
        if (LibArray == undefined) {
            await Library.LibCreateStorageIDs();
            return Library.LibGetStorageIDs();
        }
        LibArray = LibArray.filter(a => a != RemoveID);
        await Library.LibSetInStorage({["LibArray"]: LibArray});
    }

    static async LibGetStorageIDs() {
        let LibArray = await Library.LibGetFromStorage("LibArray");
        if (LibArray == undefined) {
            await Library.LibCreateStorageIDs();
            return Library.LibGetStorageIDs();
        }
        return LibArray;
    }

    static async LibBytesInUse() {
        return new Promise((resolve) => {
            chrome.storage.local.getBytesInUse(null, function(BytesInUse) {
                resolve(Library.LibCalcBytesToReadable(BytesInUse) + "Bytes");
            });
        });
    }

    static LibCalcBytesToReadable(bytes) {
        let units = ["", "K", "M", "G", "T", "P", "E", "Z", "Y"];
        let l = 0, n = parseInt(bytes, 10) || 0;
        while (n >= 1024 && ++l) {
            n = n/1024;
        }
        return (n.toFixed(n < 10 && l > 0 ? 1 : 0) + " " + units[l]);
    }

    static LibMergeUploadButton(objbtn) {
        document.getElementById("LibMergeUpload"+objbtn.dataset.libepubid).click();
    }

    static async LibMergeUpload(objbtn) {
        let AddEpubBlob = objbtn.files[0];
        let id = String(objbtn.dataset.libepubid);
        return Library.LibQueueByKey(Library.bookQueues, id, async () => {
            let PreviousEpubBase64 = await Library.LibRequireEpub(id);
            await Library.LibMergeEpub(PreviousEpubBase64, AddEpubBlob, id);
            let LibStoryURL = await Library.LibGetFromStorage("LibStoryURL" + id);
            let SourceChapterList = await Library.LibGetSourceChapterList(LibStoryURL);
            if (SourceChapterList == null) {
                return;
            }
            Library.userPreferences.readingList.setEpub(LibStoryURL, SourceChapterList[SourceChapterList.length-1]);
        });
    }

    static async LibOpenURL(objbtn) {
        let StoryURL = await Library.LibGetFromStorage("LibStoryURL"+objbtn.dataset.libepubid);
        if (StoryURL != null) {
            chrome.tabs.create({ url: StoryURL});
        }
    }

    static async LibSaveMetadataChange(obj) {
        let LibTitleInput = document.getElementById("LibTitleInput"+obj.dataset.libepubid).value;
        let LibAuthorInput = document.getElementById("LibAuthorInput"+obj.dataset.libepubid).value;
        let LibLanguageInput = document.getElementById("LibLanguageInput"+obj.dataset.libepubid).value;
        let LibSubjectInput = document.getElementById("LibSubjectInput"+obj.dataset.libepubid).value;
        let LibDescriptionInput = document.getElementById("LibDescriptionInput"+obj.dataset.libepubid).value;
        let LibPublisherInput = document.getElementById("LibPublisherInput"+obj.dataset.libepubid).value;
        let LibCoverImageUrlInput = document.getElementById("LibCoverImageUrlInput"+obj.dataset.libepubid).value;
        let fields = {LibTitleInput, LibAuthorInput, LibLanguageInput, LibSubjectInput,
            LibDescriptionInput, LibPublisherInput, LibCoverImageUrlInput};
        let id = String(obj.dataset.libepubid);
        try {
            return await Library.LibQueueByKey(Library.bookQueues, id, () =>
                Library.LibSaveMetadataChangeQueued(id, fields));
        } catch (error) {
            if (typeof ErrorLog !== "undefined") {
                Library.LibReportError(error);
                return;
            }
            throw error;
        }
    }

    static async LibSaveMetadataChangeQueued(id, fields) {
        let {LibTitleInput, LibAuthorInput, LibLanguageInput, LibSubjectInput,
            LibDescriptionInput, LibPublisherInput, LibCoverImageUrlInput} = fields;
        Library.LibNotifyLibraryBusy();

        let newCoverBlob = null;
        let newCoverMimeType = null;
        let coverDataUrl = null;

        // Update cover image in storage if a new URL was provided
        if (LibCoverImageUrlInput.trim() !== "") {
            try {
                let response = await fetch(LibCoverImageUrlInput);
                newCoverBlob = await response.blob();
                newCoverMimeType = newCoverBlob.type;
                let reader = new FileReader();
                coverDataUrl = await new Promise((resolve, reject) => {
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = reject;
                    reader.readAsDataURL(newCoverBlob);
                });
            } catch {
                // If fetching the image fails, continue with the metadata save
                newCoverBlob = null;
            }
        }

        let LibDateCreated = new EpubPacker().getDateForMetaData();
        let EpubReader = await new zip.Data64URIReader(await Library.LibGetFromStorage("LibEpub"+id));
        let EpubZipRead = new zip.ZipReader(EpubReader, {useWebWorkers: false});
        let EpubContent =  await EpubZipRead.getEntries();
        EpubContent = EpubContent.filter(a => a.directory == false);
        let opfFile = await EpubContent.filter(a => a.filename == "OEBPS/content.opf")[0].getData(new zip.TextWriter());

        // Handle new cover embedding in EPUB
        let oldCoverimgPath = null;
        let newCoverimgPath = null;
        let coverXhtmlFile = EpubContent.filter(a => a.filename == "OEBPS/Text/Cover.xhtml");

        if (newCoverBlob != null) {
            let extension = "jpg";
            if (newCoverMimeType && newCoverMimeType.includes("png")) {
                extension = "png";
            } else if (newCoverMimeType && newCoverMimeType.includes("gif")) {
                extension = "gif";
            } else if (newCoverMimeType && newCoverMimeType.includes("webp")) {
                extension = "webp";
            }

            if (coverXhtmlFile.length > 0) {
                try {
                    let Coverxml = await coverXhtmlFile[0].getData(new zip.TextWriter());
                    let match = Coverxml.match(/"..\/Images\/000.+?"/);
                    if (match) {
                        oldCoverimgPath = "OEBPS" + match[0].replace(/"../, "").replace("\"", "");
                        let baseName = oldCoverimgPath.substring(0, oldCoverimgPath.lastIndexOf("."));
                        newCoverimgPath = baseName + "." + extension;

                        let oldHref = oldCoverimgPath.replace("OEBPS/", "");
                        let newHref = newCoverimgPath.replace("OEBPS/", "");

                        // Update OPF
                        let itemRegexStr = "<item[^>]+href=\"" + oldHref.replace(/\./g, "\\.") + "\"[^>]*>";
                        let itemRegex = new RegExp(itemRegexStr, "g");
                        let itemMatch = opfFile.match(itemRegex);
                        if (itemMatch) {
                            let oldItem = itemMatch[0];
                            let newItem = oldItem.replace(oldHref, newHref);
                            if (newCoverMimeType) {
                                newItem = newItem.replace(/media-type="[^"]+"/, "media-type=\"" + newCoverMimeType + "\"");
                            }
                            opfFile = opfFile.replace(oldItem, newItem);
                        }

                        // Update Cover.xhtml
                        let oldSrc = oldHref.replace("Images/", "../Images/");
                        let newSrc = newHref.replace("Images/", "../Images/");
                        coverXhtmlFile[0].newXmlData = Coverxml.replace(oldSrc, newSrc);
                    }
                } catch (e) {
                    // Ignore if cover modification fails
                    oldCoverimgPath = null;
                    newCoverimgPath = null;
                }
            } else {
                // EPUB had no cover previously, inject one
                newCoverimgPath = "OEBPS/Images/0000_cover." + extension;

                let newManifestItems = `\n<item id="cover" href="Text/Cover.xhtml" media-type="application/xhtml+xml"/>\n<item id="cover_img" href="Images/0000_cover.${extension}" media-type="${newCoverMimeType || "image/jpeg"}"/>\n`;
                opfFile = opfFile.replace("<manifest>", "<manifest>" + newManifestItems);

                opfFile = opfFile.replace(/<spine[^>]*>/, "$&\n<itemref idref=\"cover\"/>\n");

                if (opfFile.includes("<guide>")) {
                    opfFile = opfFile.replace("<guide>", "<guide>\n<reference href=\"Text/Cover.xhtml\" title=\"Cover\" type=\"cover\"/>\n");
                } else {
                    opfFile = opfFile.replace("</package>", "<guide>\n<reference href=\"Text/Cover.xhtml\" title=\"Cover\" type=\"cover\"/>\n</guide>\n</package>");
                }

                opfFile = opfFile.replace(/<metadata[^>]*>/, "$&\n<meta name=\"cover\" content=\"cover_img\"/>\n");

                let newCoverxml = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">\n<head>\n  <title>Cover</title>\n</head>\n<body>\n  <div style="text-align: center; padding: 0pt; margin: 0pt;">\n    <img src="../Images/0000_cover.${extension}" alt="Cover" />\n  </div>\n</body>\n</html>`;

                coverXhtmlFile = [{
                    filename: "OEBPS/Text/Cover.xhtml",
                    newXmlData: newCoverxml
                }];
            }
        }

        let EpubWriter = new zip.BlobWriter("application/epub+zip");
        let EpubZipWrite = new zip.ZipWriter(EpubWriter,{useWebWorkers: false,compressionMethod: 8});
        //Copy Epub in NewEpub
        for (let element of EpubContent.filter(a => a.filename != "OEBPS/content.opf")) {
            if (oldCoverimgPath != null && element.filename === oldCoverimgPath) {
                continue; // Skip old image
            }
            if (newCoverBlob != null && element.filename === "OEBPS/Text/Cover.xhtml") {
                // Original cover existed, skip adding it here (we add the modified one below)
                continue;
            }
            EpubZipWrite.add(element.filename, new zip.BlobReader(await element.getData(new zip.BlobWriter())));
        }

        if (newCoverBlob != null && newCoverimgPath != null) {
            EpubZipWrite.add(newCoverimgPath, new zip.BlobReader(newCoverBlob));
        }
        if (newCoverBlob != null && coverXhtmlFile.length > 0 && coverXhtmlFile[0].newXmlData) {
            EpubZipWrite.add(coverXhtmlFile[0].filename, new zip.TextReader(coverXhtmlFile[0].newXmlData));
        }

        let regex1 = opfFile.match(new RegExp("<dc:title>.+?</dc:creator>", "gs"));
        if (regex1 == null) {
            throw new Error("The EPUB metadata format cannot be edited safely.");
        }
        let LibSaveMetadataString = "";
        LibSaveMetadataString += "<dc:title>"+LibTitleInput+"</dc:title>";
        LibSaveMetadataString += "<dc:language>"+LibLanguageInput+"</dc:language>";
        LibSaveMetadataString += "<dc:date>"+LibDateCreated+"</dc:date>";
        LibSaveMetadataString += "<dc:subject>"+LibSubjectInput+"</dc:subject>";
        LibSaveMetadataString += "<dc:description>"+LibDescriptionInput+"</dc:description>";
        LibSaveMetadataString += "<dc:creator opf:file-as=\""+LibAuthorInput+"\" opf:role=\"aut\">"+LibAuthorInput+"</dc:creator>";
        LibSaveMetadataString += "<dc:publisher>"+LibPublisherInput+"</dc:publisher>";

        opfFile = opfFile.replace(new RegExp("<dc:title>.+?</dc:creator>", "gs"), LibSaveMetadataString);

        EpubZipWrite.add("OEBPS/content.opf", new zip.TextReader(opfFile));
        let content = await EpubZipWrite.close();
        let storyKey = "LibStoryURL" + id;
        let filenameKey = "LibFilename" + id;
        let metadata = await Library.LibReadStorageForWrite([storyKey, filenameKey]);
        await Library.LibHandleUpdate(-1, content, metadata[storyKey], metadata[filenameKey], id);
        if (coverDataUrl != null) {
            await Library.LibSetInStorage({["LibCover" + id]: coverDataUrl});
            await Library.LibNotifyLibraryChanged();
        }
    }

    static async LibGetMetadata(libepubid) {
        let LibMetadata = [];
        let epub = await Library.epubStorage.get(libepubid);
        if (epub == null) {
            throw new Error("EPUB not found in library storage.");
        }
        try {
            let EpubReader = await new zip.Data64URIReader(epub);
            let EpubZip = new zip.ZipReader(EpubReader, {useWebWorkers: false});
            let EpubContent =  await EpubZip.getEntries();
            let opfFile = await EpubContent.filter(a => a.filename == "OEBPS/content.opf")[0].getData(new zip.TextWriter());

            let LibMetadataTags = ["dc:title", "dc:creator", "dc:language", "dc:subject", "dc:description", "dc:publisher"];
            let opfFileMatch;
            LibMetadataTags.forEach((element, index) => {
                LibMetadata[index] = "";
                if (( opfFileMatch = opfFile.match(new RegExp("<"+element+".*?>.*?</"+element+">", "gs"))) != null) {
                    LibMetadata[index] = opfFileMatch[0].replace(new RegExp("<"+element+".*?>"),"").replace(new RegExp("</"+element+">"),"");
                }
            });
            return LibMetadata;
        } catch {
            return LibMetadata;
        }
    }

    static LibReportError(error) {
        if (typeof ErrorLog !== "undefined") {
            ErrorLog.showErrorMessage(error);
            return;
        }
        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("wepub-library-error", {detail: {error}}));
        }
    }

    static async LibNotifyLibraryBusy() {
        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("wepub-library-changed", {detail: {state: "busy"}}));
        }
    }

    static async LibNotifyLibraryChanged() {
        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("wepub-library-changed", {detail: {state: "changed"}}));
        }
    }

    static async LibReadEpubAsDataURL(blob) {
        return new Promise((resolve, reject) => {
            let reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.onabort = () => reject(new Error("EPUB reading was aborted."));
            reader.readAsDataURL(blob);
        });
    }

    static async LibHandleUpdate(objbtn, Blobdata, StoryURL, Filename, Id, NewChapterCount) {
        Library.LibNotifyLibraryBusy();
        if (objbtn != -1) {
            Blobdata = objbtn.files[0];
            Filename = Blobdata.name.replace(".epub", "");
        }
        if (NewChapterCount == null) {
            NewChapterCount = 0;
        }
        let result = await Library.LibReadEpubAsDataURL(Blobdata);
        return Library.LibQueueWrite(() => Library.LibFileReaderload(result, StoryURL, Filename, Id, NewChapterCount));
    }

    static LibQueueWrite(write) {
        let pending = Library.updateQueue.then(write, write);
        Library.updateQueue = pending;
        return pending;
    }

    static async LibImportBook(book) {
        return Library.LibQueueWrite(async () => {
            let ids = await Library.LibGetStorageIDsForWrite();
            let id = ids.reduce((highest, current) => Math.max(highest, parseInt(current) + 1), 0);
            await Library.epubStorage.set(id, book.epub, {
                ["LibStoryURL" + id]: book.storyURL,
                ["LibCover" + id]: book.cover,
                ["LibFilename" + id]: book.filename,
                ...(book.newChapterCount == null ? {} : {["LibNewChapterCount" + id]: book.newChapterCount}),
                ["LibPendingChapterCount" + id]: book.pendingChapterCount ?? 0,
                ...(book.locked == null ? {} : {["LibLocked" + id]: book.locked === true}),
                ["LibAddedAt" + id]: book.addedAt || new Date().toISOString(),
                ["LibUpdatedAt" + id]: book.updatedAt || book.addedAt || new Date().toISOString(),
                ["LibArray"]: [...ids, id]
            });
        });
    }

    static async LibFileReaderload(result, StoryURL, Filename, Id, NewChapterCount) {
        let manualUpload = false;
        let CurrentLibStoryIds = await Library.LibGetStorageIDsForWrite();
        if (-1 == Id) {
            let HighestLibEpub = 0;
            CurrentLibStoryIds.forEach(element => {
                if (parseInt(element)>=HighestLibEpub) {
                    HighestLibEpub = parseInt(element)+1;
                }
            });
            Id = HighestLibEpub;
            if (StoryURL == "") {
                StoryURL = await Library.LibGetSourceURL(result);
                manualUpload = true;
            }
        }
        let countKey = "LibNewChapterCount" + Id;
        let addedKey = "LibAddedAt" + Id;
        let StorageNewChapterCount = (await Library.LibReadStorageForWrite(countKey))[countKey];
        let storedAddedAt = (await Library.LibReadStorageForWrite(addedKey))[addedKey];
        let IntStorageNewChapterCount = parseInt(StorageNewChapterCount || "0");
        let totalNewChapterCount = 0;
        if (IntStorageNewChapterCount != -1) {
            totalNewChapterCount = NewChapterCount + parseInt(StorageNewChapterCount || "0");
        }
        //Catch Firefox upload wrong Content-Type
        if (result.startsWith("data:application/octet-stream;base64,")) {
            let regex = new RegExp("^data:application/octet-stream;base64,");
            result = result.replace(regex, "data:application/epub+zip;base64,");
        }
        let isNewBook = !CurrentLibStoryIds.some(existingId => existingId == Id);
        if (isNewBook) {
            CurrentLibStoryIds.push(parseInt(Id));
        }
        let updatedAt = new Date().toISOString();
        await Library.epubStorage.set(Id, result, {
            ["LibStoryURL" + Id]: StoryURL,
            ["LibFilename" + Id]: Filename,
            ["LibNewChapterCount" + Id]: totalNewChapterCount,
            ...(NewChapterCount > 0 ? {["LibPendingChapterCount" + Id]: 0} : {}),
            [addedKey]: storedAddedAt || updatedAt,
            ["LibUpdatedAt" + Id]: updatedAt,
            ["LibArray"]: CurrentLibStoryIds
        });
        try {
            await Library.LibSaveCoverImgInStorage(Id);
        } catch (error) {
            Library.LibReportError(error);
        }
        try {
            if (manualUpload) {
                let SourceChapterList = await Library.LibGetSourceChapterList(StoryURL);
                if (SourceChapterList != null) {
                    Library.userPreferences.readingList.setEpub(StoryURL, SourceChapterList[SourceChapterList.length-1]);
                }
            }
            await Library.LibNotifyLibraryChanged();
        } catch (error) {
            throw new Error("EPUB was saved, but library refresh failed: " + error.message);
        }
    }

    static async LibGetSourceURL(EpubAsDataURL) {
        try {
            let EpubReader = await new zip.Data64URIReader(EpubAsDataURL);
            let EpubZip = new zip.ZipReader(EpubReader, {useWebWorkers: false});
            let EpubContent =  await EpubZip.getEntries();
            let opfFile = await EpubContent.filter(a => a.filename == "OEBPS/content.opf")[0].getData(new zip.TextWriter());
            return (opfFile.match(/<dc:identifier id="BookId" opf:scheme="URI">.+?<\/dc:identifier>/)[0].replace(/<dc:identifier id="BookId" opf:scheme="URI">/,"").replace(/<\/dc:identifier>/,""));
        } catch {
            return "Paste URL here!";
        }
    }

    static async LibConvertDataUrlToBlob(DataUrl) {
        let retblob;
        try {
            var dataString = DataUrl.slice(("data:application/epub+zip;base64,").length);
            var byteString = atob(dataString);
            var array = [];
            for (var i = 0; i < byteString.length; i++) {
                array.push(byteString.charCodeAt(i));
            }
            retblob = new Blob([new Uint8Array(array)], { type: "application/epub+zip" });
        } catch {
            //In case the Epub is too big atob() fails and this messy method works with bigger files.
            let Base64EpubReader = await new zip.Data64URIReader(DataUrl);
            let Base64EpubZip = new zip.ZipReader(Base64EpubReader, {useWebWorkers: false});

            let Base64EpubContent = await Base64EpubZip.getEntries();
            Base64EpubContent = Base64EpubContent.filter(a => a.directory == false);

            let BlobEpubWriter = new zip.BlobWriter("application/epub+zip");
            let BlobEpubZip = new zip.ZipWriter(BlobEpubWriter,{useWebWorkers: false,compressionMethod: 8});
            //Copy Base64Epub in BlobEpub
            for (let element of Base64EpubContent) {
                if (element.filename == "mimetype") {
                    BlobEpubZip.add(element.filename, new zip.TextReader(await element.getData(new zip.TextWriter())), {compressionMethod: 0});
                    continue;
                }
                BlobEpubZip.add(element.filename, new zip.BlobReader(await element.getData(new zip.BlobWriter())));
            }
            retblob = await BlobEpubZip.close();
        }
        return retblob;
    }

    static async LibDeleteEpub(objbtn) {
        let id = String(objbtn.dataset.libepubid);
        let storyKey = "LibStoryURL" + id;
        let story = await Library.LibReadStorageForWrite(storyKey);
        if (typeof Library.epubStorage.remove === "function") {
            await Library.epubStorage.remove(id);
        }
        await Library.LibRemoveStorageIDs(id);
        let keys = [
            "LibEpub" + id, storyKey, "LibFilename" + id, "LibCover" + id,
            "LibNewChapterCount" + id, "LibPendingChapterCount" + id, "LibLocked" + id,
            "LibAddedAt" + id, "LibUpdatedAt" + id
        ];
        if (story[storyKey] != null) {
            Library.userPreferences.readingList.tryDeleteEpubAndSave(story[storyKey]);
        }
        await Library.LibRemoveFromStorage(keys);
        await Library.LibNotifyLibraryChanged();
    }

    static async LibUpdateNewChapter(objbtn) {
        let LibGetURL = ["LibStoryURL" + objbtn.dataset.libepubid];
        Library.LibClearFields();
        let obj = {};
        obj.dataset = {};
        obj.dataset.libclick = "yes";
        document.getElementById("startingUrlInput").value = await Library.LibGetFromStorage(LibGetURL);
        await main.onLoadAndAnalyseButtonClick.call(obj);
        try {
            await main.fetchContentAndPackEpub.call(obj);
        } catch (error) {
            Library.LibReportError(error);
        }
        Library.LibClearFields();
    }

    static LibSearchNewChapter(objbtn) {
        let LibGetURL = ["LibStoryURL" + objbtn.dataset.libepubid];
        chrome.storage.local.get(LibGetURL, function(items) {
            Library.LibClearFields();
            document.getElementById("startingUrlInput").value = items[LibGetURL];
            //document.getElementById("libinvisbutton").click();
            // load page via XmlHTTPRequest
            main.onLoadAndAnalyseButtonClick().then(function() {
            },function(e) {
                ErrorLog.showErrorMessage(e);
            });
        });
    }

    static async LibDownload(objbtn) {
        let id = String(objbtn.dataset.libepubid);
        return Library.LibQueueByKey(Library.bookQueues, id, () => Library.LibDownloadQueued(id));
    }

    static async LibDownloadQueued(id) {
        let epub = await Library.epubStorage.get(id);
        if (epub == null) {
            throw new Error("EPUB not found in library storage.");
        }
        let filenameKey = "LibFilename" + id;
        let filename = (await Library.LibReadStorageForWrite(filenameKey))[filenameKey];
        let userPreferences = UserPreferences.readFromLocalStorage();
        let blobdata = await Library.LibConvertDataUrlToBlob(epub);
        let result = await Download.save(blobdata, (filename + ".epub").trim(),
            userPreferences.overwriteExistingEpub.value, userPreferences.noDownloadPopup.value);
        try {
            await Library.LibRemoveFromStorage(["LibNewChapterCount" + id]);
        } catch (error) {
            throw new Error("The download request returned, but the chapter marker could not be cleared: " + error.message);
        }
        let marker = document.getElementById("LibNewChapterCount" + id);
        if (marker != null) {
            marker.innerHTML = "";
        }
        await Library.LibNotifyLibraryChanged();
        return result;
    }

    static LibClearFields() {
        main.resetUI();
    }

    static async LibIsLocked(id) {
        let key = "LibLocked" + id;
        let items = await Library.LibReadStorageForWrite(key);
        return items[key] === true;
    }

    static async LibToggleLock(objbtn, explicitId) {
        let id = String(explicitId ?? objbtn.dataset.libepubid);
        let key = "LibLocked" + id;
        let locked = await Library.LibIsLocked(id);
        await Library.LibSetInStorage({[key]: !locked});
        if (objbtn != null) {
            objbtn.textContent = locked ? "Lock" : "Unlock";
            objbtn.setAttribute("aria-pressed", locked ? "false" : "true");
        }
        await Library.LibNotifyLibraryChanged();
    }

    static async Libupdateall() {
        document.getElementById("libupdateall").disabled = true;
        let LibArray = await Library.LibGetFromStorage("LibArray");
        let errors = [];
        ErrorLog.SuppressErrorLog =  true;
        for (let i = 0; i < LibArray.length; i++) {
            if (await Library.LibIsLocked(LibArray[i])) {
                continue;
            }
            Library.LibClearFields();
            let obj = {};
            obj.dataset = {};
            obj.dataset.libclick = "yes";
            obj.dataset.libsuppressErrorLog = true;
            document.getElementById("startingUrlInput").value = await Library.LibGetFromStorage("LibStoryURL" + LibArray[i]);
            await main.onLoadAndAnalyseButtonClick.call(obj);
            try {
                await main.getCurrentParser().rateLimitDelay();
            } catch {
                //
            }
            try {
                await main.fetchContentAndPackEpub.call(obj);
            } catch (error) {
                errors.push(error);
            }
        }
        Library.LibClearFields();
        ErrorLog.SuppressErrorLog =  false;
        document.getElementById("libupdateall").disabled = false;
        errors.forEach(error => ErrorLog.showErrorMessage(error));
    }

    static getURLsFromList() {
        let inputvalue = document.getElementById("LibAddListToLibraryInput").value;
        let lines = inputvalue.split("\n");
        lines = lines.filter(a => a.trim() != "").map(a => a.trim()).filter(a => URL.canParse(a));
        return lines;
    }

    static async LibAddListToLibrary() {
        let links = Library.getURLsFromList();
        let errors = [];
        ErrorLog.SuppressErrorLog =  true;
        for (let i = 0; i < links.length; i++) {
            Library.LibClearFields();
            let obj = {};
            obj.dataset = {};
            obj.dataset.libclick = "yes";
            obj.dataset.libsuppressErrorLog = true;
            document.getElementById("startingUrlInput").value = links[i];
            await main.onLoadAndAnalyseButtonClick.call(obj);
            try {
                await main.fetchContentAndPackEpub.call(obj);
            } catch (error) {
                errors.push(error);
            }
        }
        Library.LibClearFields();
        ErrorLog.SuppressErrorLog =  false;
        errors.forEach(error => ErrorLog.showErrorMessage(error));
    }

    static async LibAddListToLibraryPaused() {
        let links = Library.getURLsFromList();
        let errors = [];
        ErrorLog.SuppressErrorLog =  true;
        let rangeStart = ChapterUrlsUI.getRangeStartChapterSelect();
        let rangeEnd = ChapterUrlsUI.getRangeEndChapterSelect();
        for (let i = 0; i < links.length; i++) {
            Library.LibClearFields();
            let obj = {};
            obj.dataset = {};
            obj.dataset.libclick = "yes";
            obj.dataset.libsuppressErrorLog = true;
            document.getElementById("startingUrlInput").value = links[i];
            await main.onLoadAndAnalyseButtonClick.call(obj);
            try {
                rangeStart.selectedIndex = 0;
                rangeEnd.selectedIndex = 0;
                ChapterUrlsUI.onRangeChanged();
                await main.fetchContentAndPackEpub.call(obj);
            } catch (error) {
                errors.push(error);
            }
        }
        Library.LibClearFields();
        ErrorLog.SuppressErrorLog =  false;
        errors.forEach(error => ErrorLog.showErrorMessage(error));
    }

    static LibArchiveSafeName(value, fallback = "Untitled") {
        let name = String(value ?? "")
            .replace(/[<>:"/\\|?*]/g, " ")
            .split("").map(character => character.charCodeAt(0) < 32 ? " " : character).join("")
            .replace(/\s+/g, " ")
            .trim()
            .replace(/[. ]+$/, "");
        return name || fallback;
    }

    static LibArchiveImageExtension(dataUrl) {
        let match = /^data:image\/([^;,]+)(?:;|,)/i.exec(dataUrl ?? "");
        if (!match) {
            return "bin";
        }
        let type = match[1].toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg");
        return ["jpg", "png", "gif", "webp", "svg"].includes(type) ? type : "bin";
    }

    static LibMimeFromExtension(filename) {
        switch ((filename.split(".").pop() || "").toLowerCase()) {
            case "jpg": return "image/jpeg";
            case "png": return "image/png";
            case "gif": return "image/gif";
            case "webp": return "image/webp";
            case "svg": return "image/svg+xml";
            default: return "application/octet-stream";
        }
    }

    static async LibCreateArchive() {
        let currentIds = await Library.LibGetStorageIDsForWrite();
        let metadataKeys = currentIds.flatMap(id => [
            "LibStoryURL" + id, "LibCover" + id, "LibFilename" + id,
            "LibNewChapterCount" + id, "LibPendingChapterCount" + id, "LibLocked" + id, "LibAddedAt" + id, "LibUpdatedAt" + id
        ]);
        let stored = await Library.LibReadStorageForWrite(metadataKeys);
        let storyUrls = currentIds.map(id => stored["LibStoryURL" + id]);
        let readingList = new ReadingList();
        readingList.readFromLocalStorage();
        let fileReadingList = {ReadingList: JSON.parse(readingList.toJson())};
        fileReadingList.ReadingList.epubs = fileReadingList.ReadingList.epubs.filter(a => storyUrls.includes(a.toc));

        let writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"), {
            useWebWorkers: false,
            compressionMethod: 8
        });
        await writer.add("LibraryVersion.txt", new zip.TextReader("3"));
        await writer.add("LibraryCountEntries.txt", new zip.TextReader(String(currentIds.length)));
        ProgressBar.setMax(currentIds.length);
        for (let index = 0; index < currentIds.length; index++) {
            ProgressBar.setValue(index);
            let id = currentIds[index];
            let epub = await Library.epubStorage.get(id);
            if (epub == null) {
                throw new Error("EPUB not found in library storage for book " + id + ".");
            }
            let filename = Library.LibArchiveSafeName(stored["LibFilename" + id], "Book " + id);
            let epubFilename = /\.epub$/i.test(filename) ? filename : filename + ".epub";
            let folder = "Library/" + index + "_" + filename.replace(/\.epub$/i, "");
            let cover = stored["LibCover" + id] ?? "";
            let coverFilename = "cover." + Library.LibArchiveImageExtension(cover);
            let epubMetadata = await Library.LibGetMetadata(id);
            let metadata = {
                version: 3,
                id: String(id),
                title: epubMetadata[0] || filename.replace(/\.epub$/i, ""),
                author: epubMetadata[1] || "",
                language: epubMetadata[2] || "",
                subject: epubMetadata[3] || "",
                description: epubMetadata[4] || "",
                publisher: epubMetadata[5] || "",
                filename: filename.replace(/\.epub$/i, ""),
                sourceUrl: stored["LibStoryURL" + id] ?? "",
                newChapterCount: String(stored["LibNewChapterCount" + id] ?? "0"),
                pendingChapterCount: Number(stored["LibPendingChapterCount" + id] ?? 0),
                locked: stored["LibLocked" + id] === true,
                addedAt: stored["LibAddedAt" + id] || null,
                updatedAt: stored["LibUpdatedAt" + id] || null,
                epubFile: epubFilename,
                coverFile: cover ? coverFilename : null
            };
            await writer.add(folder + "/metadata.json", new zip.TextReader(JSON.stringify(metadata, null, 2)));
            await writer.add(folder + "/" + epubFilename, new zip.Data64URIReader(epub));
            if (cover) {
                await writer.add(folder + "/" + coverFilename, new zip.Data64URIReader(cover));
            }
        }
        await writer.add("ReadingList.json", new zip.TextReader(JSON.stringify(fileReadingList)));
        ProgressBar.setValue(currentIds.length);
        return writer.close();
    }

    static async Libexportall() {
        Library.LibNotifyLibraryBusy();
        await Download.save(await Library.LibCreateArchive(), "Libraryexport.zip");
        try {
            await Library.LibNotifyLibraryChanged();
        } catch (error) {
            throw new Error("The library export download request returned, but library refresh failed: " + error.message);
        }
    }

    static async LibHandelImport(objbtn) {
        Library.LibNotifyLibraryBusy();
        let Blobdata = objbtn.files[0];
        let regex = new RegExp("zip$");
        if (!regex.test(Blobdata.name)) {
            let text = await new Promise((resolve, reject) => {
                let reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.onabort = () => reject(new Error("Library import reading was aborted."));
                reader.readAsText(Blobdata);
            });
            await Library.LibFileReaderloadImportLegacy(text);
        } else {
            await Library.LibFileReaderloadImport(Blobdata);
        }
    }

    static async LibFileReaderloadImport(Blobdata) {
        let zipReader = new zip.ZipReader(new zip.BlobReader(Blobdata), {useWebWorkers: false});
        let entries = await zipReader.getEntries();
        let count;
        try {
            let versionEntry = entries.find(entry => entry.filename === "LibraryVersion.txt");
            let countEntry = entries.find(entry => entry.filename === "LibraryCountEntries.txt");
            if (!versionEntry || await versionEntry.getData(new zip.TextWriter()) !== "3") {
                throw new Error("Missing or unsupported library archive version; a version 3 archive is required.");
            }
            if (!countEntry) {
                throw new Error("Missing library archive book count.");
            }
            let countText = await countEntry.getData(new zip.TextWriter());
            count = Number(countText);
            if (!/^\d+$/.test(countText) || !Number.isSafeInteger(count)) {
                throw new Error("Invalid library archive book count.");
            }
        } catch (error) {
            throw Library.LibImportError(0, error);
        }

        let metadataEntries = entries
            .filter(entry => /^Library\/\d+_[^/]+\/metadata\.json$/.test(entry.filename))
            .sort((a, b) => Number(a.filename.split("/")[1].split("_")[0]) - Number(b.filename.split("/")[1].split("_")[0]));
        if (metadataEntries.length !== count) {
            throw Library.LibImportError(0, new Error("Library archive book folders do not match the declared count."));
        }

        ProgressBar.setMax(count);
        for (let index = 0; index < metadataEntries.length; index++) {
            ProgressBar.setValue(index);
            try {
                let metadataEntry = metadataEntries[index];
                let folder = metadataEntry.filename.slice(0, metadataEntry.filename.lastIndexOf("/") + 1);
                let metadata = JSON.parse(await metadataEntry.getData(new zip.TextWriter()));
                let epubEntry = entries.find(entry => entry.filename === folder + metadata.epubFile);
                if (!epubEntry) {
                    throw new Error("Missing EPUB for " + (metadata.filename || "book") + ".");
                }
                let cover = "";
                if (metadata.coverFile) {
                    let coverEntry = entries.find(entry => entry.filename === folder + metadata.coverFile);
                    if (coverEntry) {
                        let mime = Library.LibMimeFromExtension(metadata.coverFile);
                        cover = await coverEntry.getData(new zip.Data64URIWriter(mime));
                    }
                }
                await Library.LibImportBook({
                    cover,
                    epub: await epubEntry.getData(new zip.Data64URIWriter("application/epub+zip")),
                    filename: metadata.filename,
                    storyURL: metadata.sourceUrl,
                    newChapterCount: metadata.newChapterCount ?? "0",
                    pendingChapterCount: metadata.pendingChapterCount ?? 0,
                    locked: metadata.locked === true,
                    addedAt: metadata.addedAt,
                    updatedAt: metadata.updatedAt
                });
            } catch (error) {
                throw Library.LibImportError(index, error);
            }
        }
        ProgressBar.setValue(count);
        try {
            let readingListEntry = entries.find(entry => entry.filename === "ReadingList.json");
            if (!readingListEntry) {
                throw new Error("Missing ReadingList.json.");
            }
            Library.userPreferences.loadReadingListFromJson(JSON.parse(await readingListEntry.getData(new zip.TextWriter())));
            await Library.LibNotifyLibraryChanged();
        } catch (error) {
            throw Library.LibImportError(count, error);
        }
    }

    static async LibFileReaderloadImportLegacy(text) {
        let json = JSON.parse(text);
        for (let i = 0; i < json.Library.length; i++) {
            try {
                await Library.LibImportBook({
                    epub: json.Library[i].LibEpub,
                    storyURL: json.Library[i].LibStoryURL,
                    cover: json.Library[i].LibCover,
                    filename: json.Library[i].LibFilename
                });
            } catch (error) {
                throw Library.LibImportError(i, error);
            }
        }
        try {
            Library.userPreferences.loadReadingListFromJson(json);
            await Library.LibNotifyLibraryChanged();
        } catch (error) {
            throw Library.LibImportError(json.Library.length, error);
        }
    }

    static LibImportError(completed, error) {
        let progress = completed > 0
            ? completed + " book(s) were already imported; retrying the whole import may create duplicates. "
            : "No books were imported. ";
        return new Error("Library import failed. " + progress + error.message);
    }

    static async LibSaveTextURLChange(obj) {
        let id = String(obj.dataset.libepubid);
        let key = obj.id;
        let value = obj.value;
        return Library.LibQueueByKey(Library.bookQueues, id, () => Library.LibSetInStorage({[key]: value}));
    }

    static async LibGetAllLibStorageKeys(Substring, AllStorageKeysList) {
        return new Promise((resolve) => {
            if (AllStorageKeysList == undefined) {
                chrome.storage.local.get(null, function(items) {
                    let AllStorageKeys = Object.keys(items);
                    let AllLibStorageKeys = [];
                    for (let i = 0, end = AllStorageKeys.length; i < end; i++) {
                        if (AllStorageKeys[i].includes(Substring)) {
                            AllLibStorageKeys.push(AllStorageKeys[i]);
                        }
                    }
                    resolve(AllLibStorageKeys);
                });
            } else {
                let AllLibStorageKeys = [];
                for (let i = 0, end = AllStorageKeysList.length; i < end; i++) {
                    if (AllStorageKeysList[i].includes(Substring)) {
                        AllLibStorageKeys.push(AllStorageKeysList[i]);
                    }
                }
                resolve(AllLibStorageKeys);
            }
        });
    }

    static async LibGetFromStorageArray(Keys) {
        return new Promise((resolve) => {
            chrome.storage.local.get(Keys, function(items) {
                resolve(items);
            });
        });
    }

    static async LibReadStorageForWrite(keys) {
        return new Promise((resolve, reject) => {
            chrome.storage.local.get(keys, items => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                resolve(items);
            });
        });
    }

    static async LibGetStorageIDsForWrite() {
        let items = await Library.LibReadStorageForWrite("LibArray");
        if (items.LibArray != null) {
            return items.LibArray;
        }
        let stored = await Library.LibReadStorageForWrite(null);
        return Object.keys(stored).filter(key => key.includes("LibEpub")).map(key => key.replace("LibEpub", ""));
    }

    static async LibSetInStorage(items) {
        return new Promise((resolve, reject) => {
            chrome.storage.local.set(items, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                resolve();
            });
        });
    }

    static async LibRemoveFromStorage(keys) {
        return new Promise((resolve, reject) => {
            chrome.storage.local.remove(keys, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                resolve();
            });
        });
    }

    static async LibGetFromStorage(Key) {
        if (typeof Key === "string" && Key.startsWith("LibEpub")) {
            return Library.epubStorage.get(Key.slice("LibEpub".length));
        }
        return new Promise((resolve) => {
            chrome.storage.local.get(Key, function(item) {
                resolve(item[Key]);
            });
        });
    }

    static async LibRequireEpub(id) {
        let epub = await Library.epubStorage.get(id);
        if (epub == null) {
            throw new Error("EPUB not found in library storage for book " + id + ".");
        }
        return epub;
    }

    static async LibRecordAvailableChapters(id, sourceChapters) {
        let localChapters = await Library.LibGetSourceChapterListById(String(id));
        let delta = Library.LibPreviewChapterDelta(localChapters, sourceChapters);
        await Library.LibSetInStorage({["LibPendingChapterCount" + id]: delta.appended.length});
        await Library.LibNotifyLibraryChanged();
        return delta.appended.length;
    }

    static async LibGetSourceChapterListById(id) {
        let EpubBase64 = await Library.LibRequireEpub(id);
        let EpubReader = await new zip.Data64URIReader(EpubBase64);
        let EpubZip = new zip.ZipReader(EpubReader, {useWebWorkers: false});
        let EpubContent = (await EpubZip.getEntries()).filter(entry => entry.directory == false);
        let contentEntry = EpubContent.find(entry => entry.filename == "OEBPS/content.opf");
        if (!contentEntry) {
            throw new Error("The library EPUB does not contain OEBPS/content.opf.");
        }
        let contentopftext = await contentEntry.getData(new zip.TextWriter());
        let contentopf = new DOMParser().parseFromString(contentopftext, "text/html");
        let chapters = [...contentopf.querySelectorAll("item")].filter(item => /^xhtml[0-9]+/.test(item.id));
        return chapters.map(item => contentopf.getElementById("id." + item.id)?.textContent ?? "").filter(Boolean);
    }

    static async LibGetSourceChapterList(url) {
        let CurrentLibStoryIds = await Library.LibGetStorageIDs();
        let CurrentLibStoryURLKeys = CurrentLibStoryIds.map(a => "LibStoryURL" + a);
        let CurrentLibStoryURLs = await Library.LibGetFromStorageArray(CurrentLibStoryURLKeys);
        let LibidURL = -1;
        for (let i = 0; i < CurrentLibStoryURLKeys.length; i++) {
            if (CurrentLibStoryURLs[CurrentLibStoryURLKeys[i]] == url) {
                LibidURL = CurrentLibStoryURLKeys[i].replace("LibStoryURL","");
                continue;
            }
        }
        if (LibidURL == -1) {
            return null;
        }

        return Library.LibGetSourceChapterListById(LibidURL);
    }

    static LibPreviewChapterDelta(localChapters, sourceChapters) {
        if (!Array.isArray(localChapters) || !Array.isArray(sourceChapters) ||
            localChapters.some(chapter => typeof chapter !== "string") ||
            sourceChapters.some(chapter => typeof chapter !== "string")) {
            throw new Error("Chapter preview requires URL lists.");
        }
        let localSet = new Set(localChapters);
        let sourceSet = new Set(sourceChapters);
        let appended = sourceChapters.filter(chapter => !localSet.has(chapter));
        let removed = localChapters.filter(chapter => !sourceSet.has(chapter));
        let sharedLocal = localChapters.filter(chapter => sourceSet.has(chapter));
        let sharedSource = sourceChapters.filter(chapter => localSet.has(chapter));
        let reordered = sharedLocal.length !== sharedSource.length ||
            sharedLocal.some((chapter, index) => chapter !== sharedSource[index]);
        return {
            unchanged: appended.length === 0 && removed.length === 0 && !reordered,
            appended,
            removed,
            reordered,
            ambiguous: removed.length > 0 || reordered
        };
    }
}

Library.epubStorage = new BrowserEpubStorage();
chrome.storage.local.get("ExternalEpubStorage", items => {
    if (!chrome.runtime.lastError && items.ExternalEpubStorage?.enabled) {
        Library.epubStorage = new ExternalEpubStorage();
    }
});
Library.updateQueue = Promise.resolve();
Library.acquisitionQueues = new Map();
Library.bookQueues = new Map();
