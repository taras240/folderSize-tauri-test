import { fromHtml } from "../functions/html.js";
import { iconsHtml } from "./icons.js";
import { t } from "../i18n.js";
const buttonsHtml = {
    back: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "back-button", ...classList],
        iconHtml: iconsHtml.back,
        tooltipKey: "tooltip.back"
    }),
    forward: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "forward-button", ...classList],
        iconHtml: iconsHtml.forward,
        tooltipKey: "tooltip.forward"
    }),
    home: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "home-button", ...classList],
        iconHtml: iconsHtml.home,
        tooltipKey: "tooltip.home"
    }),
    refresh: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "refresh-button", ...classList],
        iconHtml: iconsHtml.refresh,
        tooltipKey: "tooltip.refresh"
    }),
    folderSize: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "folder-size-button", ...classList],
        iconHtml: iconsHtml.folderInfo,
        // title: t("button.folderSize"),
        titleKey: "button.folderSize",
        tooltipKey: "tooltip.folderSize"
    }),
    fullFolder: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", ...classList],
        iconHtml: iconsHtml.fullFolder,
        // title: t("button.innerFiles"),
        titleKey: "button.innerFiles",
        tooltipKey: "tooltip.innerFiles"
    }),
    videoLibrary: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "folder-library-button", ...classList],
        iconHtml: iconsHtml.videoLibrary,
        // title: t("button.view"),
        titleKey: "button.view",
        tooltipKey: "tooltip.view"
    }),
    folderList: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["control-button", "folder-list-button", ...classList],
        iconHtml: iconsHtml.folderList,
        tooltipKey: "tooltip.openFolder"
    }),
    toggleSidebar: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "sidebar-toggle-button", ...classList],
        iconHtml: iconsHtml.sidebar,
        tooltipKey: "tooltip.toggleSidebar",
        // title: "Sidebar"
    }),
    sort: ({ id, classList = [] }) => iconButton({
        id,
        classList: ["header-control", "control-button", "sort-list-button", ...classList],
        iconHtml: iconsHtml.sort,
        // title: t("button.sort"),
        titleKey: "button.sort",
        tooltipKey: "tooltip.sort"
    }),
}
export const controlButtons = {
    back: ({ id, classList }) => fromHtml(buttonsHtml.back({ id, classList })),
    forward: ({ id, classList }) => fromHtml(buttonsHtml.forward({ id, classList })),
    home: ({ id, classList }) => fromHtml(buttonsHtml.home({ id, classList })),
    refresh: ({ id, classList }) => fromHtml(buttonsHtml.refresh({ id, classList })),

    folderSize: ({ id, classList }) => fromHtml(buttonsHtml.folderSize({ id, classList })),
    fullFolder: ({ id }) => fromHtml(buttonsHtml.fullFolder({ id })),

    videoLibrary: ({ id }) => fromHtml(buttonsHtml.videoLibrary({ id })),
    folderList: ({ id, classList }) => fromHtml(buttonsHtml.folderList({ id, classList })),
    toggleSidebar: ({ id, classList }) => fromHtml(buttonsHtml.toggleSidebar({ id, classList })),
    sort: ({ id, classList }) => fromHtml(buttonsHtml.sort({ id, classList })),
}
const iconButton = ({ id, classList, iconHtml, title = "", titleKey, tooltipKey }) => {
    return `
        <button id="${id}" class="${classList.join(" ")}" data-i18n-title="${tooltipKey}" data-i18n-aria-label="${tooltipKey}">
          ${iconHtml}${title ? `<p class="control-button-text"${titleKey ? ` data-i18n="${titleKey}"` : ""}>${title}</p>` : ""}
        </button>
    `
}