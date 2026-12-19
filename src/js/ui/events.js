import { ContextMenu, setPosition } from "../elements/contextMenu/contextMenu.js";
import { CONTEXT_ITEM_TYPES } from "../enums/contextMenuItemTypes.js";
import { LIST_VIEW_TYPES } from "../enums/listViews.js";
import { SORT_NAMES } from "../functions/filesSort.js";
import { t } from "../i18n.js";

export function registerMediaSessionHandlers(ui) {
    if (!navigator.mediaSession) return;

    const handlers = {
        previoustrack: () => ui.player.playPrevious(),
        nexttrack: () => ui.player.playNext(),
        play: () => ui.player.resume(),
        stop: () => ui.player.stop(),
    };

    Object.entries(handlers).forEach(([action, handler]) => {
        try {
            navigator.mediaSession.setActionHandler(action, handler);
        } catch {
            // The browser may not support every media action.
        }
    });
}

export function toggleSortContextMenu(ui, event) {
    event.stopPropagation();
    const contextMenu = ContextMenu(Object.keys(SORT_NAMES).map(sortName => ({
        type: CONTEXT_ITEM_TYPES.radio,
        name: "sort-list",
        isChecked: ui.sortName === sortName,
        label: t(`sort.${sortName}`),
        onChange: () => ui.sortList(sortName),
    })));

    appendMenu(ui, contextMenu, event.currentTarget, event);
}

export function toggleSwitchViewContextMenu(ui, event) {
    event.stopPropagation();
    const contextMenu = ContextMenu(Object.values(LIST_VIEW_TYPES).map(type => ({
        type: CONTEXT_ITEM_TYPES.radio,
        name: "view-type",
        isChecked: ui.listViewType === type,
        label: t(`view.${type}`),
        onChange: () => ui.switchListView(type),
    })));

    appendMenu(ui, contextMenu, event.currentTarget, event);
}

function appendMenu(ui, menu, anchor, event) {
    ui.app.append(menu);
    const rect = anchor.getBoundingClientRect();
    setPosition({
        element: menu,
        position: { X: rect.left + rect.width / 2, Y: rect.top + rect.height },
        event,
    });
}
