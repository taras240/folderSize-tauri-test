import { AudioPlayerElement } from "./js/elements/audioElements/AudioPlayer.js";
import { statusLine } from "./js/elements/controls.js";
import { GO_TO_DIRECTIONS } from "./js/enums/gotoDirections.js";
import { isAudio, isVideo } from "./js/functions/fileFormats.js";
import { fromHtml } from "./js/functions/html.js";
import { deletePath, doSizeCache, getDrives, getFolderItems, isSamePath } from "./js/functions/listFuncs.js";
import { getMetaData } from "./js/functions/metaData/metaData.js";
import { headerElement } from "./js/elements/header.js";
import { mainList } from "./js/elements/list.js";
import { itemBadge, listElement } from "./js/elements/listItems.js"
import { SidebarElement, updateSidebar } from "./js/elements/sideBar.js";
import { appWindow } from "./main.js";

import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { shuffle, sortBy } from "./js/functions/filesSort.js";
import { Player } from "./js/audioPlayer.js";
import { mainContentElement } from "./js/elements/content.js";
import { STATUS_STATES } from "./js/enums/statusLineStates.js";
import { LIST_VIEW_TYPES } from "./js/enums/listViews.js";
import { formatSongDuration } from "./js/functions/timeFormat.js";
import { ContextMenu, removeContextMenus, setPosition } from "./js/elements/contextMenu/contextMenu.js";
import { getConfig, saveSettingProperty } from "./js/config.js";
import { SORT_NAMES } from "./js/functions/filesSort.js";
import { VideoElement } from "./js/elements/listItems/VideoItem.js";
import { LIST_ITEM_TYPES } from "./js/enums/listItems.js";
import { event } from "@tauri-apps/api";
import { TagEditorElement } from "./js/elements/audioElements/tagsModalWindow.js";
import { SearchWindowElement } from "./js/elements/windows/searchWindow.js";
import { openWidget } from "./js/functions/ui/openWidget.js";
import { raBadgeHtml } from "./js/elements/listItems/components/badges.js";
import { CONTEXT_ITEM_TYPES } from "./js/enums/contextMenuItemTypes.js";
import { ModalWindowElement } from "./js/elements/windows/modalWindow.js";
import { goto, openFolder, openWeb, showSize, updateSizeCache } from "./js/ui/navigation.js";
import { showItems, showFiles, showVideos, showAudio, updateWithMeta, sortItems } from "./js/ui/renderers.js";
import { registerMediaSessionHandlers, toggleSortContextMenu, toggleSwitchViewContextMenu } from "./js/ui/events.js";
import { applyTranslations, getSystemLanguage, setLanguage, t } from "./js/i18n.js";

export class UI {
    listViewType = LIST_VIEW_TYPES.audio;
    sizeCache = {};
    forwardHistory = [];
    pathHistory = [];
    activePlaylistName = null;
    isNowPlayingView = false;
    nowPlayingTracks = [];
    curPath = GO_TO_DIRECTIONS.home;
    constructor() {
        this.app = document.getElementById("app");
        this.appWindow = appWindow;
        this.navigationRequestId = 0;
        this.ready = this.startApp();
    }
    async startApp() {
        await this.initConfig();
        this.generateUI();
        this.initApp();
    }
    async initApp() {
        this.initElements();
        this.addEvents();
        this.openFolder();
        this.player = new Player();
        await this.refreshPlaylists();
    }
    async editMetaData({ file, path }) {
        if (!file) {
            file = await invoke("get_file_details", { path });
            file.normalizedName = file.name.replace(/\.([a-z0-9.]+)$/i, "")
        }
        this.app.querySelectorAll(".modal").forEach(m => m.remove());
        openWidget("tags", {
            file,
        });
    }
    async initConfig() {
        this.config = await getConfig();
        this.config.language = setLanguage(getSystemLanguage());
        this.config.playlistOrder ??= [];
        this.listViewType = this.config?.listViewType || LIST_VIEW_TYPES.files;
        this.sortName = this.config?.sortName || SORT_NAMES.fileName;
        this.sidebarView = this.config?.sidebarView || "folders";
    }
    generateUI() {
        this.app.innerHTML = "";
        const mainContent = mainContentElement();
        const sidebarItems = this.config.sidebarItems;
        const sidebar = SidebarElement({
            sidebarItems,
            activeView: this.sidebarView ?? "folders",
            nowPlayingCount: this.nowPlayingTracks.length
        })

        mainContent.append(sidebar, mainList());
        this.app.append(
            // windowHeader(),
            headerElement(),
            mainContent,
            AudioPlayerElement(),
            statusLine(),
        );
        applyTranslations(this.app);
    }
    initElements() {
        this.header = this.app.querySelector("#app-header");
        this.path = this.header.querySelector("#path");
        this.listContainer = this.app.querySelector(".app-content");
        this.list = this.app.querySelector("#app-list");
        this.listLocation = this.app.querySelector("#list-location");

        this.sidebar = this.app.querySelector("#app-sidebar");
        this.status = this.app.querySelector("#status-line");
        this.audio = this.app.querySelector("#audio-player");

    }
    renderSidebar() {
        updateSidebar({
            sidebar: this.sidebar,
            sidebarItems: this.config.sidebarItems,
            activeView: this.sidebarView,
            nowPlayingCount: this.nowPlayingTracks.length
        });
    }
    pinToSidebar({ paths = [] }) {
        const pathItems = paths.map(path => ({
            path,
            label: /[^\\\/]+$/.exec(path)?.[0],
            displayOrder: Infinity,
        }));

        const pinedFolders = [
            ...new Map(
                [...this.config.sidebarItems.folders, ...pathItems]
                    .map(item => [item.path, item])
            ).values()]
            .sort((a, b) => a.displayOrder - b.displayOrder)
            .map((item, index) => ({ ...item, displayOrder: index }));
        this.config.sidebarItems.folders = pinedFolders;
        this.renderSidebar();
        saveSettingProperty({ property: "sidebarItems", value: this.config.sidebarItems });
    }
    unpinFromSidebar({ paths = [] }) {
        const pinedFolders = [...new Set(this.config.sidebarItems.folders)]
            .filter(item => !paths.includes(item.path))
            .sort((a, b) => a.displayOrder - b.displayOrder)
            .map((item, index) => ({ ...item, displayOrder: index }));

        this.config.sidebarItems.folders = pinedFolders;

        this.renderSidebar();
        saveSettingProperty({ property: "sidebarItems", value: this.config.sidebarItems });
    }
    toggleSidebar() {
        const sidebar = this.sidebar || this.app.querySelector("#app-sidebar");
        if (!sidebar) return;

        const isCollapsed = sidebar.classList.toggle("is-collapsed");
        this.app.classList.toggle("sidebar-collapsed", isCollapsed);

        const toggleButton = this.app.querySelector("#control-toggle-sidebar");
        toggleButton?.classList.toggle("is-active", isCollapsed);
        toggleButton?.setAttribute("aria-pressed", String(isCollapsed));
    }
    addEvents() {
        const folderContextMenu = ({ item, element }) => [
            {
                label: t("context.pinToSidebar"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: () => {
                    const path = element.dataset.path;
                    if (!path) return;
                    this.pinToSidebar({ paths: [path] })
                }
            },
            {
                label: t("context.delete"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: async () => await deletePath({
                    path: element.dataset.path,
                    onDeleted: () => element?.remove()
                }),
            }
        ];
        const audioContextMenu = async ({ item, element }) => {
            const trackPath = item?.path ?? element.dataset.path;
            const playlists = this.config.sidebarItems.playlists ?? [];
            let playlistItems;
            try {
                playlistItems = await Promise.all(playlists.map(async playlist => {
                    const paths = await invoke("read_playlist", { name: playlist.name });
                    const isInPlaylist = paths.some(path =>
                        isSamePath(path, trackPath)
                    );

                    return {
                        label: playlist.name,
                        type: CONTEXT_ITEM_TYPES.checkbox,
                        isChecked: isInPlaylist,
                        onChange: async (isChecked, checkbox) => {
                            checkbox.disabled = true;
                            try {
                                await invoke("update_playlist_track", {
                                    name: playlist.name,
                                    trackPath,
                                    add: isChecked
                                });
                                await this.refreshPlaylists();
                                this.updateStatus({
                                    statusState: STATUS_STATES.ok,
                                    message: t(isChecked ? "playlist.trackAdded" : "playlist.trackRemoved", { name: playlist.name })
                                });
                            } catch (error) {
                                checkbox.checked = !isChecked;
                                this.updateStatus({
                                    statusState: STATUS_STATES.error,
                                    message: t("playlist.updateError", { error })
                                });
                            } finally {
                                checkbox.disabled = false;
                            }
                        }
                    };
                }));
            } catch (error) {
                this.updateStatus({
                    statusState: STATUS_STATES.error,
                    message: t("playlist.loadError", { error })
                });
                playlistItems = [{
                    label: t("context.playlistsLoadError"),
                    type: CONTEXT_ITEM_TYPES.button
                }];
            }

            if (!playlistItems.length) {
                playlistItems.push({
                    label: t("context.noPlaylists"),
                    type: CONTEXT_ITEM_TYPES.button
                });
            }

            return [
                {
                    label: t("context.editMetadata"),
                    type: CONTEXT_ITEM_TYPES.button,
                    onClick: () => this.editMetaData({ path: element.dataset.path }),
                },
                {
                    label: t("context.addRemovePlaylist"),
                    type: CONTEXT_ITEM_TYPES.submenu,
                    items: playlistItems
                },
                {
                    label: t("context.delete"),
                    type: CONTEXT_ITEM_TYPES.button,
                    onClick: async () => await deletePath({
                        path: element.dataset.path,
                        onDeleted: () => element?.remove()
                    }),
                }
            ];
        };
        const fileContextMenu = ({ item, element }) => [
            {
                label: t("context.delete"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: async () => await deletePath({
                    path: element.dataset.path,
                    onDeleted: () => element?.remove()
                }),
            }
        ];
        const sidebarContextMenu = ({ event }) => [
            {
                label: t("context.unpinFromSidebar"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: () => {
                    const element = event.target.closest(".sidebar-element.sidebar-path");
                    const path = element.dataset.path;
                    if (!path) return;
                    this.unpinFromSidebar({ paths: [path] })

                }
            },
            {
                label: t("context.rename"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: async () => { }
            }
        ]
        const playlistContextMenu = ({ name }) => [
            {
                label: t("context.rename"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: () => this.openRenamePlaylistDialog(name)
            },
            {
                label: t("context.delete"),
                type: CONTEXT_ITEM_TYPES.button,
                onClick: async () => {
                    if (!window.confirm(t("playlist.confirmDelete", { name }))) return;
                    try {
                        await invoke("delete_playlist", { name });
                        this.config.playlistOrder = (this.config.playlistOrder ?? []).filter(playlistName => playlistName !== name);
                        await saveSettingProperty({ property: "playlistOrder", value: this.config.playlistOrder });
                        await this.refreshPlaylists();
                        if (this.activePlaylistName === name) {
                            this.activePlaylistName = null;
                            this.updateListLocation();
                            this.items = [];
                            this.showItems([]);
                        }
                        this.updateStatus({
                            statusState: STATUS_STATES.ok,
                            message: t("playlist.deleted", { name })
                        });
                    } catch (error) {
                        this.updateStatus({
                            statusState: STATUS_STATES.error,
                            message: t("playlist.deleteError", { error })
                        });
                    }
                }
            }
        ];
        this.app.addEventListener("contextmenu", async event => {
            event.preventDefault();
            this.clearSelection();
            let menu;

            const listItem = event.target.closest(".folder__list-item");
            if (listItem) {
                if (listItem.dataset.type === "folder") {
                    menu = ContextMenu(folderContextMenu({ element: listItem }));
                }
                else if (listItem.dataset.type === "file") {
                    if (isAudio({ path: listItem.dataset.path })) {
                        menu = ContextMenu(await audioContextMenu({ element: listItem }))
                    }
                    else {
                        menu = ContextMenu(fileContextMenu({ element: listItem }));
                    }
                }
            }
            else if (event.target.closest(".sidebar")) {
                const playlistItem = event.target.closest(".sidebar-playlist");
                if (playlistItem) {
                    menu = ContextMenu(playlistContextMenu({
                        name: playlistItem.dataset.playlistName
                    }));
                } else {
                    const pathItem = event.target.closest(".sidebar-path");
                    if (pathItem) {
                    menu = ContextMenu(sidebarContextMenu({ event }))
                    }
                }
            }
            if (!menu) return;
            this.app.append(menu);
            const position = { X: event.x, Y: event.y };
            setPosition({ element: menu, position, event });

            menu.addEventListener("click", () => this.clearSelection());
        })
        document.addEventListener("pointerdown", event => {
            const clickedInsideList = event.target instanceof Node && this.list.contains(event.target);
            if (event.button === 2 || !clickedInsideList) {
                this.clearSelection();
            }
        }, true);
        document.addEventListener("keydown", event => {
            if (event.key === "Escape") {
                this.clearSelection();
                return;
            }

            if ((event.ctrlKey || event.metaKey) && event.code === "KeyA") {
                const target = event.target instanceof Element ? event.target : null;
                if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
                event.preventDefault();
                this.selectAll();
            }
        });
        this.addPlaylistDragAndDropEvents();
        this.app.addEventListener("click", async (event) => {
            removeContextMenus();
            const target = event.target instanceof Element ? event.target : null;
            const listItem = target?.closest(".folder__list-item");
            if (listItem && this.list.contains(listItem)) {
                this.addSelection({ element: listItem, shiftKey: event.shiftKey });
            }

            if (target?.closest("[data-create-playlist]")) {
                this.openCreatePlaylistDialog();
                return;
            }

            const sidebarTab = target?.closest(".sidebar-tab");
            if (sidebarTab) {
                const nextView = sidebarTab.dataset.sidebarTab;
                if (!nextView || nextView === this.sidebarView) return;
                this.sidebarView = nextView;
                this.renderSidebar();
                saveSettingProperty({ property: "sidebarView", value: nextView });
                return;
            }

            if (target?.closest(".sidebar")) {
                if (target.closest("[data-now-playing-playlist]")) {
                    this.openNowPlayingPlaylist();
                    return;
                }

                const playlistItem = target.closest(".sidebar-playlist");
                if (playlistItem) {
                    await this.playSavedPlaylist(playlistItem.dataset.playlistName);
                    return;
                }

                const targetSidebarItem = target.closest(".sidebar-path");
                if (targetSidebarItem) {
                    const path = targetSidebarItem.dataset.path;
                    const normalizedPath = await invoke("parse_env_path", { path });
                    this.goto(normalizedPath);
                }
            }
        });
        const $ = (selector) => this.app.querySelector(selector);

        $("#close-window-button")?.addEventListener("click", async () => await appWindow.close());
        $("#control-back").addEventListener("click", () => this.goto(GO_TO_DIRECTIONS.back));
        $("#control-forvard").addEventListener("click", () => this.goto(GO_TO_DIRECTIONS.forward));
        $("#control-home").addEventListener("click", () => this.goto(GO_TO_DIRECTIONS.home));
        $("#control-refresh").addEventListener("click", () => this.openFolder(this.curPath));
        $("#control-toggle-sidebar").addEventListener("click", () => this.toggleSidebar());
        $("#control-show-size").addEventListener("click", () => this.showSize());
        $("#control-show-all-files").addEventListener("click", () => this.openFolder(this.curPath, true));
        $("#control-sort-list").addEventListener("click", event => this.toggleSortContextMenu(event));
        $("#control-switch-view").addEventListener("click", event => this.toggleSwitchViewContextMenu(event));
        this.registerMediaSessionHandlers();
    }

    addPlaylistDragAndDropEvents() {
        let dragState = null;
        let clickSuppression = [];

        const clearDropTargets = () => {
            this.sidebar.querySelectorAll(".sidebar-playlist, .sidebar-path").forEach(element => {
                element.classList.remove("drop-before", "drop-after", "track-drop-target", "file-drop-target");
            });
            this.list.querySelectorAll(".draggable-track").forEach(element => {
                element.classList.remove("track-order-before", "track-order-after");
            });
        };
        const getPlaylistAt = (x, y) => {
            const element = document.elementFromPoint(x, y);
            return element instanceof Element ? element.closest(".sidebar-playlist") : null;
        };
        const getDraggedFiles = source => {
            const selectedFiles = this.selectedFilesList.filter(element =>
                element.isConnected &&
                this.list.contains(element) &&
                (element.classList.contains("draggable-file") || element.classList.contains("draggable-track"))
            );
            const elements = selectedFiles.includes(source) ? selectedFiles : [source];
            const paths = [...new Set(elements.map(element => element.dataset.path).filter(Boolean))];
            const trackPaths = [...new Set(elements
                .filter(element => element.classList.contains("draggable-track"))
                .map(element => element.dataset.path)
                .filter(path => path && !/^https?:\/\//i.test(path)))];
            return { elements, paths, trackPaths };
        };

        this.app.addEventListener("pointerdown", event => {
            if (!event.isPrimary || event.button !== 0) return;

            const target = event.target instanceof Element ? event.target : event.target.parentElement;
            const playlist = target?.closest(".sidebar-playlist");
            if (playlist) {
                dragState = {
                    kind: "playlist",
                    name: playlist.dataset.playlistName,
                    source: playlist,
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    active: false
                };
                return;
            }

            const folder = target?.closest(".sidebar-path");
            if (folder && this.sidebarView === "folders") {
                dragState = {
                    kind: "folder",
                    path: folder.dataset.path,
                    source: folder,
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    active: false
                };
                return;
            }

            const file = target?.closest(".draggable-file");
            if (file) {
                const kind = file.classList.contains("draggable-track") ? "track" : "file";
                dragState = {
                    kind,
                    ...getDraggedFiles(file),
                    path: file.dataset.path,
                    source: file,
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    active: false
                };
                return;
            }

            const track = target?.closest(".draggable-track");
            const path = track?.dataset.path;
            if (!path || /^https?:\/\//i.test(path)) return;
            dragState = {
                kind: "track",
                ...getDraggedFiles(track),
                path,
                source: track,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                active: false
            };
        });

        this.app.addEventListener("pointermove", event => {
            if (!dragState || event.pointerId !== dragState.pointerId) return;
            if (!dragState.active) {
                if (Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY) < 7) return;
                dragState.active = true;
                dragState.elements?.forEach(element => element.classList.add("is-dragging"));
                dragState.source.classList.add("is-dragging");
                window.getSelection()?.removeAllRanges();
                this.app.setPointerCapture(event.pointerId);
                dragState.ghost = document.createElement("div");
                dragState.ghost.className = "playlist-drag-ghost";
                dragState.ghost.setAttribute("aria-hidden", "true");
                const count = dragState.paths?.length ?? 1;
                const name = dragState.kind === "track" || dragState.kind === "file"
                    ? dragState.source.dataset.name ?? dragState.path.split(/[\\/]/).pop()
                    : dragState.kind === "folder"
                        ? dragState.source.textContent.trim()
                        : dragState.name;
                const ghostKey = count > 1
                    ? "common.draggingItems"
                    : dragState.kind === "track"
                        ? "playlist.draggingTrack"
                        : dragState.kind === "folder"
                            ? "sidebar.draggingFolder"
                            : dragState.kind === "file"
                                ? "sidebar.draggingFile"
                                : "playlist.draggingPlaylist";
                dragState.ghost.textContent = t(ghostKey, count > 1 ? { count } : { name });
                document.body.append(dragState.ghost);
            }

            event.preventDefault();
            dragState.ghost.style.left = `${event.clientX + 14}px`;
            dragState.ghost.style.top = `${event.clientY + 14}px`;
            clearDropTargets();
            const playlist = getPlaylistAt(event.clientX, event.clientY);
            const element = document.elementFromPoint(event.clientX, event.clientY);
            const folder = element instanceof Element ? element.closest(".sidebar-path") : null;
            const track = element instanceof Element ? element.closest(".draggable-track") : null;
            if (dragState.kind === "track" && playlist) {
                playlist.classList.add("track-drop-target");
            } else if (dragState.kind === "track" && dragState.paths.length === 1 && this.activePlaylistName && track && this.list.contains(track)) {
                const position = event.clientY < track.getBoundingClientRect().top + track.offsetHeight / 2
                    ? "track-order-before"
                    : "track-order-after";
                track.classList.add(position);
            } else if (dragState.kind === "playlist" && playlist && playlist !== dragState.source) {
                const position = event.clientY < playlist.getBoundingClientRect().top + playlist.offsetHeight / 2
                    ? "drop-before"
                    : "drop-after";
                playlist.classList.add(position);
            } else if (dragState.kind === "folder" && folder && folder !== dragState.source) {
                const position = event.clientY < folder.getBoundingClientRect().top + folder.offsetHeight / 2
                    ? "drop-before"
                    : "drop-after";
                folder.classList.add(position);
            } else if ((dragState.kind === "file" || dragState.kind === "track") && folder) {
                folder.classList.add("file-drop-target");
            }
        });

        this.app.addEventListener("pointerup", async event => {
            if (!dragState || event.pointerId !== dragState.pointerId) return;
            const state = dragState;
            dragState = null;
            if (!state.active) return;

            event.preventDefault();
            const playlist = getPlaylistAt(event.clientX, event.clientY);
            const element = document.elementFromPoint(event.clientX, event.clientY);
            const folder = element instanceof Element ? element.closest(".sidebar-path") : null;
            const track = element instanceof Element ? element.closest(".draggable-track") : null;
            const target = playlist ?? folder ?? track;
            const position = target?.classList.contains("drop-after")
                || target?.classList.contains("track-order-after")
                ? "after"
                : "before";
            clickSuppression = [...(state.elements ?? []), state.source, target].filter(Boolean);
            setTimeout(() => { clickSuppression = []; }, 0);
            clearDropTargets();
            state.elements?.forEach(element => element.classList.remove("is-dragging"));
            state.source.classList.remove("is-dragging");
            state.ghost?.remove();
            if (this.app.hasPointerCapture(event.pointerId)) {
                this.app.releasePointerCapture(event.pointerId);
            }

            if ((state.kind === "file" || state.kind === "track") && folder) {
                this.clearSelection();
                await this.moveFilesToFolder({
                    sourcePaths: state.paths,
                    targetPath: folder.dataset.path
                });
            } else if (state.kind === "track") {
                if (playlist) {
                    this.clearSelection();
                    await this.addTracksToPlaylist({
                        trackPaths: state.trackPaths,
                        playlistName: playlist.dataset.playlistName
                    });
                } else if (state.paths.length === 1 && this.activePlaylistName && track && this.list.contains(track)) {
                    this.clearSelection();
                    await this.reorderPlaylistTracks({
                        sourcePath: state.path,
                        targetPath: track.dataset.path,
                        position
                    });
                }
            } else if (state.kind === "playlist" && playlist) {
                await this.reorderPlaylists({
                    sourceName: state.name,
                    targetName: playlist.dataset.playlistName,
                    position
                });
            } else if (state.kind === "folder" && folder) {
                await this.reorderSidebarFolders({
                    sourcePath: state.path,
                    targetPath: folder.dataset.path,
                    position
                });
            }
        });

        this.app.addEventListener("pointercancel", event => {
            if (!dragState || event.pointerId !== dragState.pointerId) return;
            dragState.elements?.forEach(element => element.classList.remove("is-dragging"));
            dragState.source.classList.remove("is-dragging");
            dragState.ghost?.remove();
            dragState = null;
            clearDropTargets();
            if (this.app.hasPointerCapture(event.pointerId)) {
                this.app.releasePointerCapture(event.pointerId);
            }
        });

        this.app.addEventListener("click", event => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target || !clickSuppression.some(element => element === target || element.contains(target))) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            clickSuppression = [];
        }, true);
    }

    async moveFilesToFolder({ sourcePaths, targetPath }) {
        const paths = [...new Set(sourcePaths.filter(Boolean))];
        if (!paths.length) return;

        let movedCount = 0;
        const movedPaths = [];
        let moveError;
        for (const sourcePath of paths) {
            try {
                await invoke("move_file", { sourcePath, targetPath });
                movedCount++;
                movedPaths.push(sourcePath);
            } catch (error) {
                moveError ??= error;
            }
        }

        if (movedCount) {
            this.clearSelection();
            try {
                if (this.activePlaylistName || this.isNowPlayingView || this.curPath === GO_TO_DIRECTIONS.web_search) {
                    const movedPathSet = new Set(movedPaths);
                    this.items = (this.items ?? []).filter(item => !movedPathSet.has(item.path));
                    this.showItems(this.items);
                } else {
                    await this.openFolder(this.curPath);
                }
            } catch (error) {
                this.updateStatus({
                    statusState: STATUS_STATES.error,
                    message: t("sidebar.fileMoveError", { error })
                });
                return;
            }
        }

        if (moveError) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("sidebar.fileMoveError", { error: moveError })
            });
            return;
        }

        this.updateStatus({
            statusState: STATUS_STATES.ok,
            message: movedCount === 1
                ? t("sidebar.fileMoved")
                : t("sidebar.filesMoved", { count: movedCount })
        });
    }

    async reorderSidebarFolders({ sourcePath, targetPath, position }) {
        const folders = [...(this.config.sidebarItems.folders ?? [])];
        const sourceIndex = folders.findIndex(folder => folder.path === sourcePath);
        const targetIndex = folders.findIndex(folder => folder.path === targetPath);
        if (sourceIndex < 0 || targetIndex < 0 || sourcePath === targetPath) return;

        const [source] = folders.splice(sourceIndex, 1);
        const adjustedTargetIndex = folders.findIndex(folder => folder.path === targetPath);
        folders.splice(adjustedTargetIndex + (position === "after" ? 1 : 0), 0, source);
        if (folders.every((folder, index) => folder.path === this.config.sidebarItems.folders[index]?.path)) {
            return;
        }

        this.config.sidebarItems.folders = folders.map((folder, displayOrder) => ({
            ...folder,
            displayOrder
        }));
        this.renderSidebar();
        try {
            await saveSettingProperty({ property: "sidebarItems", value: this.config.sidebarItems });
        } catch (error) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("sidebar.folderOrderError", { error })
            });
        }
    }

    async reorderPlaylistTracks({ sourcePath, targetPath, position }) {
        const originalTracks = [...(this.items ?? [])];
        const sourceIndex = originalTracks.findIndex(track => track.path === sourcePath);
        const targetIndex = originalTracks.findIndex(track => track.path === targetPath);
        if (sourceIndex < 0 || targetIndex < 0 || sourcePath === targetPath) return;

        const reorderedTracks = [...originalTracks];
        const [source] = reorderedTracks.splice(sourceIndex, 1);
        const adjustedTargetIndex = reorderedTracks.findIndex(track => track.path === targetPath);
        reorderedTracks.splice(adjustedTargetIndex + (position === "after" ? 1 : 0), 0, source);
        if (reorderedTracks.every((track, index) => track.path === originalTracks[index].path)) return;

        this.items = reorderedTracks;
        this.showItems(reorderedTracks);
        try {
            await invoke("reorder_playlist_tracks", {
                name: this.activePlaylistName,
                paths: reorderedTracks.map(track => track.path)
            });
        } catch (error) {
            this.items = originalTracks;
            this.showItems(originalTracks);
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("playlist.trackOrderError", { error })
            });
        }
    }

    async addTracksToPlaylist({ trackPaths, playlistName }) {
        const paths = [...new Set(trackPaths.filter(Boolean))];
        if (!paths.length) return;

        let addedCount = 0;
        let addError;
        for (const trackPath of paths) {
            try {
                await invoke("update_playlist_track", {
                    name: playlistName,
                    trackPath,
                    add: true
                });
                addedCount++;
            } catch (error) {
                addError ??= error;
            }
        }

        try {
            if (addedCount) {
                await this.refreshPlaylists();
                if (this.activePlaylistName === playlistName) {
                    await this.playSavedPlaylist(playlistName);
                }
            }
        } catch (error) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("playlist.updateError", { error })
            });
            return;
        }

        if (addError) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("playlist.updateError", { error: addError })
            });
            return;
        }

        this.updateStatus({
            statusState: STATUS_STATES.ok,
            message: addedCount === 1
                ? t("playlist.trackAdded", { name: playlistName })
                : t("playlist.tracksAdded", { count: addedCount, name: playlistName })
        });
    }

    async reorderPlaylists({ sourceName, targetName, position }) {
        const playlists = [...(this.config.sidebarItems.playlists ?? [])];
        const sourceIndex = playlists.findIndex(playlist => playlist.name === sourceName);
        const targetIndex = playlists.findIndex(playlist => playlist.name === targetName);
        if (sourceIndex < 0 || targetIndex < 0 || sourceName === targetName) return;

        const [source] = playlists.splice(sourceIndex, 1);
        const adjustedTargetIndex = playlists.findIndex(playlist => playlist.name === targetName);
        playlists.splice(adjustedTargetIndex + (position === "after" ? 1 : 0), 0, source);
        if (playlists.every((playlist, index) => playlist.name === this.config.sidebarItems.playlists[index]?.name)) {
            return;
        }

        this.config.sidebarItems.playlists = playlists;
        this.config.playlistOrder = playlists.map(playlist => playlist.name);
        this.renderSidebar();
        try {
            await saveSettingProperty({ property: "playlistOrder", value: this.config.playlistOrder });
        } catch (error) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("playlist.orderError", { error })
            });
        }
    }

    async refreshPlaylists() {
        try {
            const playlists = await invoke("list_playlists");
            const existingNames = new Set(playlists.map(playlist => playlist.name));
            const order = (this.config.playlistOrder ?? []).filter(name => existingNames.has(name));
            playlists.forEach(playlist => {
                if (!order.includes(playlist.name)) order.push(playlist.name);
            });
            this.config.playlistOrder = order;
            const orderIndex = new Map(order.map((name, index) => [name, index]));
            this.config.sidebarItems.playlists = playlists.sort((left, right) =>
                orderIndex.get(left.name) - orderIndex.get(right.name)
            );
            this.renderSidebar();
        } catch (error) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("playlist.loadError", { error })
            });
        }
    }

    openCreatePlaylistDialog() {
        const modal = ModalWindowElement({ title: t("playlist.createTitle") });
        const body = modal.querySelector(".modal-body");
        const footer = modal.querySelector(".modal-footer");
        const form = document.createElement("form");
        form.className = "playlist-form";
        form.id = "create-playlist-form";

        const label = document.createElement("label");
        label.htmlFor = "playlist-name";
        label.textContent = t("playlist.name");

        const input = document.createElement("input");
        input.id = "playlist-name";
        input.name = "name";
        input.type = "text";
        input.required = true;
        input.maxLength = 100;
        input.autocomplete = "off";

        const description = document.createElement("p");
        description.textContent = t("playlist.createDescription");
        label.append(input);
        form.append(label, description);
        body.append(form);

        const cancelButton = document.createElement("button");
        cancelButton.type = "button";
        cancelButton.className = "modal-btn";
        cancelButton.textContent = t("common.cancel");
        cancelButton.addEventListener("click", () => modal.remove());

        const createButton = document.createElement("button");
        createButton.type = "submit";
        createButton.className = "modal-btn";
        createButton.textContent = t("common.create");
        createButton.setAttribute("form", form.id);
        footer.append(cancelButton, createButton);

        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (!form.reportValidity()) return;

            createButton.disabled = true;
            try {
                const playlist = await invoke("create_playlist", {
                    name: input.value.trim(),
                    paths: []
                });
                this.config.playlistOrder = (this.config.playlistOrder ?? [])
                    .filter(name => name !== playlist.name)
                    .concat(playlist.name);
                await saveSettingProperty({ property: "playlistOrder", value: this.config.playlistOrder });
                modal.remove();
                await this.refreshPlaylists();
                this.updateStatus({
                    statusState: STATUS_STATES.ok,
                    message: t("playlist.created", { name: input.value.trim() })
                });
            } catch (error) {
                this.updateStatus({
                    statusState: STATUS_STATES.error,
                    message: t("playlist.createError", { error })
                });
                createButton.disabled = false;
            }
        });

        this.app.append(modal);
        input.focus();
    }

    openRenamePlaylistDialog(name) {
        const modal = ModalWindowElement({ title: t("playlist.renameTitle") });
        const body = modal.querySelector(".modal-body");
        const footer = modal.querySelector(".modal-footer");
        const form = document.createElement("form");
        form.className = "playlist-form";
        form.id = "rename-playlist-form";

        const label = document.createElement("label");
        label.htmlFor = "rename-playlist-name";
        label.textContent = t("playlist.newName");

        const input = document.createElement("input");
        input.id = "rename-playlist-name";
        input.name = "name";
        input.type = "text";
        input.required = true;
        input.maxLength = 100;
        input.autocomplete = "off";
        input.value = name;
        label.append(input);
        form.append(label);
        body.append(form);

        const cancelButton = document.createElement("button");
        cancelButton.type = "button";
        cancelButton.className = "modal-btn";
        cancelButton.textContent = t("common.cancel");
        cancelButton.addEventListener("click", () => modal.remove());

        const renameButton = document.createElement("button");
        renameButton.type = "submit";
        renameButton.className = "modal-btn";
        renameButton.textContent = t("playlist.rename");
        renameButton.setAttribute("form", form.id);
        footer.append(cancelButton, renameButton);

        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (!form.reportValidity()) return;

            renameButton.disabled = true;
            try {
                const playlist = await invoke("rename_playlist", {
                    name,
                    newName: input.value.trim()
                });
                this.config.playlistOrder = (this.config.playlistOrder ?? []).map(playlistName =>
                    playlistName === name ? playlist.name : playlistName
                );
                if (this.activePlaylistName === name) {
                    this.activePlaylistName = playlist.name;
                    this.updateListLocation();
                }
                await saveSettingProperty({ property: "playlistOrder", value: this.config.playlistOrder });
                modal.remove();
                await this.refreshPlaylists();
                this.updateStatus({
                    statusState: STATUS_STATES.ok,
                    message: t("playlist.renamed", { name: input.value.trim() })
                });
            } catch (error) {
                this.updateStatus({
                    statusState: STATUS_STATES.error,
                    message: t("playlist.renameError", { error })
                });
                renameButton.disabled = false;
            }
        });

        this.app.append(modal);
        input.focus();
        input.select();
    }

    async playSavedPlaylist(name) {
        try {
            const paths = await invoke("read_playlist", { name });
            const tracks = await Promise.all(paths.map(async path => {
                const file = await invoke("get_file_details", { path });
                return {
                    ...file,
                    type: LIST_ITEM_TYPES.FILE,
                    fileType: file.name.split(".").pop(),
                    normalizedName: file.name.replace(/\.([a-z0-9.]+)$/i, "")
                };
            }));

            this.activePlaylistName = name;
            this.isNowPlayingView = false;
            this.updateListLocation();
            this.items = tracks;
            this.showItems(tracks);
        } catch (error) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: t("playlist.openError", { name, error })
            });
        }
    }

    setNowPlayingPlaylist(tracks = []) {
        this.nowPlayingTracks = [...tracks];
        this.renderSidebar();
        if (this.isNowPlayingView) {
            this.items = [...this.nowPlayingTracks];
            this.showItems(this.items);
        }
    }

    openNowPlayingPlaylist() {
        this.activePlaylistName = null;
        this.isNowPlayingView = true;
        this.updateListLocation();
        this.items = [...this.nowPlayingTracks];
        this.showItems(this.items);
    }

    updateListLocation(path = this.curPath) {
        if (this.isNowPlayingView) {
            this.listLocation.textContent = t("list.location.playlist", { name: t("playlist.nowPlaying") });
        } else if (this.activePlaylistName) {
            this.listLocation.textContent = t("list.location.playlist", { name: this.activePlaylistName });
        } else if (path === GO_TO_DIRECTIONS.home) {
            this.listLocation.textContent = t("list.location.home");
        } else if (path === GO_TO_DIRECTIONS.web_search) {
            this.listLocation.textContent = t("list.location.webSearch");
        } else {
            this.listLocation.textContent = t("list.location.folder", { path });
        }
    }

    registerMediaSessionHandlers() {
        return registerMediaSessionHandlers(this);
    }
    toggleSortContextMenu(event) {
        return toggleSortContextMenu(this, event);
    }
    toggleSwitchViewContextMenu(event) {
        return toggleSwitchViewContextMenu(this, event);
    }
    switchListView(view) {
        this.listViewType = view;
        this.openFolder(this.curPath);
        saveSettingProperty({ property: "listViewType", value: view })
    }
    sortList(sortName) {
        this.sortName = sortName;
        this.openFolder(this.curPath);
        saveSettingProperty({ property: "sortName", value: sortName })
    }
    async goto(path, items = []) {
        return goto(this, path, items);
    }
    async showSize(path) {
        return showSize(this, path);
    }
    toggleLoadingScreen({ show = true, message = t("loading"), cancelCallback }) {
        this.app.querySelectorAll(".loading-screen").forEach(s => s.remove());
        if (show) {
            console.log({ show })
            const loadingElement = fromHtml(`
                <div class="loading-screen">${t("loading")}</div>
            `)
            loadingElement.addEventListener("click", (event) => console.log("Cancel loading"));
            this.app.append(loadingElement);
        }
    }

    async openFolder(path, isFullFolder = false) {
        return openFolder(this, path, isFullFolder);

    }
    async openAssociatedAudio(path) {
        await this.ready;
        if (!path) return;

        try {
            await this.appWindow.show();
            await this.appWindow.setFocus();

            const normalizedPath = path
                .replace(/^\\\\\?\\UNC\\/i, "\\\\")
                .replace(/^\\\\\?\\/, "")
                .replace(/[\\\/]+$/, "");
            const separatorIndex = Math.max(
                normalizedPath.lastIndexOf("\\"),
                normalizedPath.lastIndexOf("/")
            );
            const folderPath = normalizedPath.slice(0, separatorIndex + 1);
            await this.openFolder(folderPath);

            const file = await invoke("get_file_details", { path: normalizedPath });
            file.type = LIST_ITEM_TYPES.FILE;
            file.fileType = file.name.split(".").pop();
            const folderItems = this.items ?? [];
            const fileIsListed = folderItems.some(
                item => item.path?.toLowerCase() === file.path.toLowerCase()
            );
            const playlistItems = fileIsListed ? folderItems : [...folderItems, file];
            await this.startPlayer(file, playlistItems);
        } catch (error) {
            this.updateStatus({
                statusState: STATUS_STATES.error,
                message: error?.message ?? String(error),
            });
        }
    }
    openWeb(items) {
        return openWeb(this, items);
    }
    showItems(items) {
        return showItems(this, items);
    }
    async search(query) {
        this.activePlaylistName = null;
        this.isNowPlayingView = false;

        const trimmedQuery = query.trim();
        if (!trimmedQuery) {
            this.showItems(this.items);
            return;
        }

        const terms = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
        const searchItems = this.items.filter(item => {
            const meta = item.meta ?? {};
            const searchableText = [
                item.name,
                meta.title,
                meta.artist,
                meta.album,
                meta.genre,
                meta.year,
                meta.comment
            ]
                .filter(value => value != null && value !== "")
                .join(" ")
                .toLowerCase();

            return terms.every(term => searchableText.includes(term));
        });
        this.showItems(searchItems);
        // this.toggleLoadingScreen({ show: true });
        // this.listContainer.querySelectorAll(".modal").forEach(m => m.remove());
        // this.listContainer.append(await SearchWindowElement(query));
        // this.toggleLoadingScreen({ show: false });

        // this.goto(GO_TO_DIRECTIONS.web_search, links);
        // this.showItems(links)

    }
    _showFiles(items) {
        const fragment = document.createDocumentFragment();
        const activePath = this.activeFile?.path;

        for (const item of items) {
            const itemElement = listElement(item, LIST_VIEW_TYPES.files);

            if (!itemElement) continue;

            if (item.path === activePath) {
                itemElement.classList.add("played");
            }

            if (item.is_dir || item.is_drive) {
                itemElement.addEventListener("click", () => {
                    this.goto(item.path);
                });
            }

            fragment.append(itemElement);
        }

        this.list.append(fragment);
    }

    _showVideos(items) {
        const videoListContainer = fromHtml(`<div class="video-view"></div>`);
        this.list.append(videoListContainer);
        items = items.filter(item => isVideo(item) || item.is_dir || item.is_drive);
        this.items = items;
        let currentIndex = 0;
        const itemsPerLoad = 20;
        let sentinel = null;

        const loadMoreItems = async () => {
            if (currentIndex >= items.length) return;

            const endIndex = Math.min(currentIndex + itemsPerLoad, items.length);

            if (sentinel) {
                scrollObserver.unobserve(sentinel);
                sentinel.remove();
            }

            for (let i = currentIndex; i < endIndex; i++) {
                const item = items[i];

                const itemElement = (item.type === "file") ? VideoElement(item) : listElement(item);
                if (!itemElement) continue;
                videoListContainer.append(itemElement);
                if (item.type !== "file") itemElement.addEventListener("click", () => this.goto(item.path));
                if (item.type === "file") {
                    const meta = await getMetaData(item, { isVideo: true });
                    const video = itemElement.querySelector('video');
                    if (video) {
                        videoObserver.observe(video);
                        lazyLoadObserver.observe(video);
                    }
                }
            }

            currentIndex = endIndex;

            if (currentIndex < items.length) {
                sentinel = fromHtml(`<div class="scroll-sentinel" style="height: 1px;"></div>`);
                videoListContainer.append(sentinel);
                scrollObserver.observe(sentinel);
            }
        };

        const videoObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const video = entry.target;
                if (entry.isIntersecting) {
                    video.play().catch(() => { });
                }
                else video.pause();
            });
        }, { threshold: 0.6 });

        const lazyLoadObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;

                const video = entry.target;

                if (video.dataset.src) {
                    video.addEventListener("loadeddata", () => {
                        video.classList.add("loaded");
                    }, { once: true });

                    video.src = video.dataset.src;
                    video.load();
                    delete video.dataset.src;
                }
            });
        }, { rootMargin: "200px" });

        const scrollObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => { if (entry.isIntersecting) loadMoreItems(); });
        }, { root: null, rootMargin: '100px', threshold: 0 });

        loadMoreItems();
    }

    async _showAudio(items) {
        const activePath = this.activeFile?.path;
        const toMetaUpdateArray = [];
        const fragment = document.createDocumentFragment();

        for (const item of items) {
            if (
                !isAudio(item) &&
                !item.is_dir &&
                !item.is_drive &&
                !item.url
            ) {
                continue;
            }

            const itemElement = listElement(item, this.listViewType);

            if (!itemElement) continue;

            if (item.path === activePath) {
                itemElement.classList.add("played");
            }

            if (isAudio(item)) {
                toMetaUpdateArray.push({
                    item,
                    itemElement
                });
            }

            fragment.append(itemElement);

            if (item.is_dir || item.is_drive) {
                itemElement.addEventListener("click", () => {
                    this.goto(item.path);
                });
            }
        }

        this.list.append(fragment);

        // metadata завантажуються вже після відображення списку
        for (const audioItem of toMetaUpdateArray) {
            await this.updateWithMeta(audioItem);
        }
    }

    async updateWithMeta(options) {
        return updateWithMeta(this, options);

    }
    sortItems(items) {
        return sortItems(this, items);
    }
    updateSizeCache(cache) {
        return updateSizeCache(this, cache);
    }
    updateStatus({ statusState = STATUS_STATES.ok, message }) {
        const hideWithDelay = (delay) => {
            this.clearStatusTimer = setTimeout(() => this.status.innerHTML = "", delay)
        }
        this.clearStatusTimer && clearTimeout(this.clearStatusTimer);
        switch (statusState) {
            case STATUS_STATES.error:
                this.status.dataset.status = "error";
                this.status.innerHTML = message;
                hideWithDelay(5e3)
                break;
            case STATUS_STATES.busy:
                this.status.dataset.status = "busy";
                this.status.innerHTML = message;
                break;
            case STATUS_STATES.ok:
                this.status.dataset.status = "ok";
                this.status.innerHTML = message;
                hideWithDelay(5e3);
                break;
            default:
                break;
        }
    }
    async startPlayer(item, items = this.items) {
        if (item.type === LIST_ITEM_TYPES.URL) {
            await this.player.openUrl(item, items);
        }
        else {

            await this.player.openFile(item, items);
        }

    }
    addActiveFile(file, activity) {
        this.activeFile = file;
        this.listContainer.querySelectorAll("li.played").forEach(li => li.classList.remove("played"));
        const activeElement = [...this.listContainer.querySelectorAll("li[data-path]")]
            .find(li => isSamePath(li.dataset.path, file?.path));
        activeElement?.classList.add("played");
        this.updateAudioItemPlayButtons();
    }
    removeActiveFile(file) {
        if (this.activeFile && !isSamePath(file?.path, this.activeFile?.path)) {
            delete this.activeFile;
        }
    }
    updateAudioItemPlayButtons() {
        const currentPath = this.player.audio.paused ? null : this.player.getCurrentlyPlayed()?.path;
        this.listContainer.querySelectorAll(".audio-item__play-button").forEach(button => {
            const isPlaying = isSamePath(button.closest("li")?.dataset.path, currentPath);
            const icon = button.querySelector(".svg-icon");
            icon?.classList.toggle("play_audio-icon", !isPlaying);
            icon?.classList.toggle("pause_audio-icon", isPlaying);
            button.setAttribute("aria-label", isPlaying ? "Pause track" : "Play track");
        });
    }
    selectedFilesList = [];
    lastSelectedPath = null;
    clearSelection() {
        this.selectedFilesList
            .forEach(el => el.classList.remove("selected"));
        this.list?.querySelectorAll(".selected")
            .forEach(el => el.classList.remove("selected"));
        this.selectedFilesList = [];
        this.lastSelectedPath = null;
    }
    selectAll() {
        const items = [...this.list.querySelectorAll(".folder__list-item")];
        this.clearSelection();
        items.forEach(item => item.classList.add("selected"));
        this.selectedFilesList = items;
        this.lastSelectedPath = items.at(-1)?.dataset.path ?? null;
    }
    addSelection({ element, file, shiftKey = false }) {
        element ??= this.list.querySelector(`li[data-path="${file?.path}"]`);
        this.selectedFilesList = this.selectedFilesList.filter(selected => selected.isConnected);
        if (!element) return;

        if (shiftKey) {
            const items = [...this.list.querySelectorAll(".folder__list-item")];
            const targetIndex = items.indexOf(element);
            const anchorPath = this.lastSelectedPath ?? this.selectedFilesList.at(-1)?.dataset.path;
            const anchorIndex = anchorPath
                ? items.findIndex(item => isSamePath(item.dataset.path, anchorPath))
                : -1;

            if (anchorIndex !== -1 && targetIndex !== -1) {
                const start = Math.min(anchorIndex, targetIndex);
                const end = Math.max(anchorIndex, targetIndex);
                items.slice(start, end + 1).forEach(item => {
                    item.classList.add("selected");
                    if (!this.selectedFilesList.includes(item)) {
                        this.selectedFilesList.push(item);
                    }
                });
                this.lastSelectedPath = anchorPath;
                return;
            }
        }

        const selectedIndex = this.selectedFilesList.indexOf(element);
        if (selectedIndex !== -1) {
            element.classList.remove("selected");
            this.selectedFilesList.splice(selectedIndex, 1);
            if (isSamePath(this.lastSelectedPath, element.dataset.path)) {
                this.lastSelectedPath = this.selectedFilesList.at(-1)?.dataset.path ?? null;
            }
            return;
        }

        element.classList.add("selected");
        this.selectedFilesList.push(element);
        this.lastSelectedPath = element.dataset.path ?? null;
    }
}
