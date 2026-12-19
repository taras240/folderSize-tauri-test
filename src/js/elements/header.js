import { curentPathPanel } from "./controls.js";
import { GO_TO_DIRECTIONS } from "../enums/gotoDirections.js";
import { fromHtml } from "../functions/html.js";
import { controlButtons } from "./buttons.js";
import { TextInputElement } from "./controls/TextInput.js";
import { t } from "../i18n.js";

export const windowHeader = () => {
    return fromHtml(
        `<header class="window-header">
            <h1 class="window-title">X@rT Explorer</h1>
            <div class="window-controls">
                <button id="close-window-button" class="window-control-button" data-i18n="header.close">${t("header.close")}</button>
            </div>
        </header>`)
}

export const headerElement = () => {
    const header = fromHtml(`
            <div id="app-header" class="app-header"></div>
        `);
    header.appendChild(headerControls());
    return header;
}
const headerControls = () => {
    const controls = document.createElement("div");
    controls.classList.add("header__controls-container");
    const backButton = controlButtons.back({ id: "control-back" });

    const searchInput = TextInputElement({
        classList: ["header-control", "search-input"],
        placeholder: t("header.search"),
        isSearch: true,
        onInput: (event) => ui.search(event.currentTarget.value)
    });
    searchInput.dataset.i18nPlaceholder = "header.search";
    searchInput.dataset.i18nAriaLabel = "tooltip.search";
    const searchInputContainer = fromHtml(`
        <div class="search-input-tooltip" data-i18n-tooltip="tooltip.search"></div>
    `);
    searchInputContainer.append(searchInput);
    const spacebar = fromHtml(`
            <div class="list-item__space"></div>
        `)
    controls.append(
        controlButtons.toggleSidebar({ id: "control-toggle-sidebar" }),
        backButton,
        controlButtons.forward({ id: "control-forvard" }),
        controlButtons.home({ id: "control-home" }),
        controlButtons.refresh({ id: "control-refresh" }),

        curentPathPanel({ id: "path" }),
        controlButtons.sort({ id: "control-sort-list" }),
        controlButtons.folderSize({ id: "control-show-size" }),
        controlButtons.fullFolder({ id: "control-show-all-files" }),
        controlButtons.videoLibrary({ id: "control-switch-view" }),
        spacebar,
        searchInputContainer,
    )
    return controls;
}