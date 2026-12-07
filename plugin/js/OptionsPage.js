"use strict";

let userPreferences = UserPreferences.readFromLocalStorage();

function localizeOptionsPage() {
	for (let selector of ["button, option", "td, th", ".i18n"]) {
		for (let element of [...document.querySelectorAll(selector)]) {
			if (element.textContent.startsWith("__MSG_")) {
				UIText.localizeElement(element);
			}
		}
	}
}

function validateWholeNumber(event) {
	if (event.data && !/^[0-9]+$/.test(event.data)) {
		event.preventDefault();
	}
}

function openExtensionPage(path) {
	chrome.tabs.create({url: chrome.runtime.getURL(path)});
}

function resetPreferences() {
	userPreferences = new UserPreferences();
	userPreferences.writeToUi();
	userPreferences.hookupUi();
}

localizeOptionsPage();
userPreferences.writeToUi();
userPreferences.hookupUi();
document.getElementById("stylesheetToDefaultButton").addEventListener("click", () => {
	document.getElementById("stylesheetInput").value = EpubMetaInfo.getDefaultStyleSheet();
	userPreferences.readFromUi();
});
document.getElementById("resetButton").addEventListener("click", resetPreferences);
document.getElementById("manualDelayPerChapterTag").addEventListener("beforeinput", validateWholeNumber);
document.getElementById("writeOptionsButton").addEventListener("click", () => userPreferences.writeToFile());
document.getElementById("readOptionsInput").addEventListener("change", event => {
	userPreferences.readFromFile(event, () => window.location.reload());
});
document.getElementById("openCompanionButton").addEventListener("click", () =>
	chrome.tabs.create({url: "http://127.0.0.1:8765/"}));
document.getElementById("openCompanionDiagnosticButton").addEventListener("click", () =>
	openExtensionPage("companion-staging.html"));
