import { GO_TO_DIRECTIONS } from "../enums/gotoDirections.js";
import { STATUS_STATES } from "../enums/statusLineStates.js";
import { doSizeCache, getDrives, getFolderItems } from "../functions/listFuncs.js";

export async function goto(ui, path, items = []) {
    path = path?.replace(/[\\\/]+[\\\/]$/, "");

    if (path === GO_TO_DIRECTIONS.web_search) {
        openWeb(ui, items);
        return;
    }

    if (path === GO_TO_DIRECTIONS.back) {
        if (ui.pathHistory.length === 0) return;
        ui.forwardHistory.push(ui.curPath);
        path = ui.pathHistory.pop();
    } else if (path === GO_TO_DIRECTIONS.forward) {
        if (ui.forwardHistory.length === 0) return;
        ui.pathHistory.push(ui.curPath);
        path = ui.forwardHistory.pop();
    } else if (path !== ui.curPath) {
        ui.pathHistory.push(ui.curPath);
        ui.forwardHistory = [];
    }

    ui.curPath = path;
    await openFolder(ui, path);
}

export async function openFolder(ui, path = GO_TO_DIRECTIONS.home, isFullFolder = false) {
    ui.activePlaylistName = null;
    ui.isNowPlayingView = false;
    ui.updateListLocation(path);
    const requestId = ++ui.navigationRequestId;
    ui.path.value = path;
    await ui.appWindow.setTitle("Folder Play");
    ui.toggleLoadingScreen({ show: isFullFolder });

    try {
        const items = path === GO_TO_DIRECTIONS.home
            ? await getDrives()
            : await getFolderItems(path, ui.sizeCache, isFullFolder);

        if (requestId !== ui.navigationRequestId) return;
        ui.items = ui.sortItems(items);
        ui.showItems(ui.items);
    } catch (error) {
        if (requestId === ui.navigationRequestId) {
            ui.updateStatus({
                statusState: STATUS_STATES.error,
                message: error.message,
            });
        }
    } finally {
        if (requestId === ui.navigationRequestId) {
            ui.toggleLoadingScreen({ show: false });
        }
    }
}

export function openWeb(ui, items = []) {
    ui.activePlaylistName = null;
    ui.isNowPlayingView = false;
    ui.curPath = GO_TO_DIRECTIONS.web_search;
    ui.updateListLocation();
    ui.path.value = "WEB SEARCH";
    ui.appWindow.setTitle("Folder Play");
    ui.showItems(items);
}

export async function showSize(ui, path = ui.curPath) {
    await doSizeCache({
        path,
        onUpdate: status => ui.updateStatus(status),
        onFinish: cache => updateSizeCache(ui, cache),
    });
}

export function updateSizeCache(ui, cache) {
    ui.sizeCache = Object.assign(ui.sizeCache, cache);
    return openFolder(ui, ui.curPath);
}

