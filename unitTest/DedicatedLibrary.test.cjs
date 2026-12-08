"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const pluginFile = (...parts) => fs.readFileSync(path.join(__dirname, "..", "plugin", ...parts), "utf8");

test("library is a separate full page with its own stylesheet and script", () => {
    let manifest = JSON.parse(pluginFile("manifest.json"));
    let library = pluginFile("library.html");
    let css = pluginFile("css", "library.css");
    let script = pluginFile("js", "LibraryPage.js");
    assert.equal(manifest.version, "1.0.14.91");
    assert.match(library, /id="libraryShelf"/);
    assert.match(library, /js\/LibraryPage\.js/);
    let utilIndex = library.indexOf("js/Util.js");
    let packerIndex = library.indexOf("js/EpubPacker.js");
    assert.ok(utilIndex >= 0 && utilIndex < packerIndex, "Util.js must load before EpubPacker.js");
    assert.match(css, /grid-template-columns/);
    assert.match(css, /data-library-theme="light"/);
    assert.match(css, /data-library-theme="dark"/);
    assert.match(script, /themeColor/);
    assert.match(script, /draggedId/);
    assert.match(library, /Autodownload New Chaps/);
    assert.match(library, /<fieldset title="Actions apply only to checked books">/);
    assert.match(library, /<fieldset title="Actions apply to the library collection">/);
    assert.match(library, /<fieldset title="Add books to the library">/);
    assert.match(script, /updateSelected/);
    assert.match(script, /exportLibrary/);
    assert.match(script, /importLibrary/);
    assert.match(script, /saveMetadata/);
    assert.match(script, /queueAcquisition/);
    assert.match(script, /splitButton/);
    assert.match(script, /Library\.LibCreateArchive/);
    assert.match(script, /selectAllInput/);
    assert.doesNotMatch(script, /this\.selectAll =/);
    assert.match(script, /Library\.LibGetMetadata/);
    assert.match(script, /window\.confirm/);
    assert.doesNotMatch(pluginFile("js", "Library.js"), /LibRenderSavedEpubs|AppendHtmlInDiv|LibOpenShelfMetadata|static async LibEditMetadata\(/);
});

test("acquisition page has no library UI beyond the add-to-library action", () => {
    let popup = pluginFile("popup.html");
    assert.doesNotMatch(popup, /hiddenBibButton|hiddenBibSection|LibraryTemplate|LibRenderResult|LibMetadataDialog/);
    assert.doesNotMatch(popup, /id="LibShow|id="LibShelf|id="LibDownloadEpubAfterUpdate/);
    assert.match(popup, /id="LibAddToLibrary"/);
    assert.doesNotMatch(popup, /id="advancedOptionsButton"|id="advancedOptionsSection"/);
    assert.match(popup, /id="translatorInput"/);
    assert.match(popup, /id="fileAuthorAsInput"/);
    assert.doesNotMatch(options, /id="translatorInput"|id="fileAuthorAsInput"/);
    assert.match(popup, /href="options.html"/);
});

test("options, navigation, recent sorts and help popovers are available on full pages", () => {
    let popup = pluginFile("popup.html");
    let library = pluginFile("library.html");
    let options = pluginFile("options.html");
    let optionsScript = pluginFile("js", "OptionsPage.js");
    assert.match(popup, /class="pageNavigation"/);
    assert.match(library, /popup\.html\?mode=acquire/);
    assert.match(options, /popup\.html\?mode=acquire/);
    assert.match(library, /recentAdded/);
    assert.match(library, /recentUpdated/);
    assert.match(options, /id="advancedOptionsTable"/);
    assert.match(options, /openCompanionButton/);
    assert.match(options, /Current provider activation is blocked/);
    assert.match(optionsScript, /companion-staging\.html/);
    assert.match(optionsScript, /manualDelayPerChapterTag/);
    assert.doesNotMatch(pluginFile("js", "main.js"), /getElementById\("manualDelayPerChapterTag"\)/);
    assert.doesNotMatch(pluginFile("js", "main.js"), /getElementById\("highestResolutionImagesRow"\)/);
    assert.doesNotMatch(pluginFile("js", "main.js"), /getElementById\("unSuperScriptAlternateTranslations"\)/);
    assert.doesNotMatch(pluginFile("js", "main.js"), /getElementById\("chaptersPageInChapterListCheckbox"\)/);
    assert.doesNotMatch(pluginFile("js", "Download.js"), /getElementById\("CustomFilenameInput"\)/);
    assert.match(popup, /popovertarget="defaultParserHelp"/);
    assert.match(options, /popovertarget="customFilenameHelp"/);
    assert.match(options, /popovertarget="seriesPageHelp"/);
    assert.match(options, /Learn more/);
    assert.match(pluginFile("js", "LibraryPage.js"), /recentAdded[\s\S]*b\.addedAt - a\.addedAt/);
    assert.match(pluginFile("js", "LibraryPage.js"), /recentUpdated[\s\S]*b\.updatedAt - a\.updatedAt/);
    assert.match(pluginFile("js", "Library.js"), /LibAddedAt/);
    assert.match(pluginFile("js", "Library.js"), /LibUpdatedAt/);
});

test("download-after-update is edited on the library page and read from preferences", () => {
    let library = pluginFile("library.html");
    let script = pluginFile("js", "LibraryPage.js");
    let libraryJs = pluginFile("js", "Library.js");
    let main = pluginFile("js", "main.js");
    assert.match(library, /id="libraryDownloadAfterUpdate"/);
    assert.match(script, /LibDownloadEpubAfterUpdate/);
    assert.match(script, /localStorage\.getItem\("LibDownloadEpubAfterUpdate"\).*checked/s);
    assert.match(script, /chrome\.storage\.onChanged\.addListener/);
    assert.match(script, /LibNewChapterCount/);
    assert.match(script, /LibPendingChapterCount/);
    assert.match(script, /new chapters available/);
    assert.match(script, /chapters added; download available/);
    assert.match(script, /"Check"/);
    assert.match(library, /after you run an Update action/);
    assert.match(libraryJs, /LibShouldDownloadAfterUpdate/);
    assert.match(libraryJs, /LibRecordAvailableChapters/);
    assert.match(libraryJs, /LibPendingChapterCount/);
    assert.match(main, /task\.action === "preview"/);
});

test("opening the extension picks acquisition for acquirable pages and the library otherwise", () => {
    let main = pluginFile("js", "main.js");
    assert.match(main, /parserFactory\.fetchByUrl\(tab\.url\)/);
    assert.match(main, /acquirable \? "popup\.html" : "library\.html"/);
    assert.doesNotMatch(main, /onLibraryClick|getLibrarySection|hiddenBib/);
});

test("automated library tasks suppress download prompts and do not wait for local saves", () => {
    let main = pluginFile("js", "main.js");
    assert.match(main, /libbackgroundupdate: "yes"/);
    assert.match(main, /noDownloadPopup\.value \|\| automatedLibraryTask/);
    assert.match(main, /overwriteExisting, backgroundDownload, !automatedLibraryTask/);
});

test("library page can reach acquisition for the page it was opened from", () => {
    let library = pluginFile("library.html");
    let script = pluginFile("js", "LibraryPage.js");
    assert.match(library, /id="libraryAcquire"/);
    assert.match(script, /popup\.html"\) \+ "\?id=" \+ sourceTabId/);
});
