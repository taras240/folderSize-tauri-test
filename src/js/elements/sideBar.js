import { fromHtml } from "../functions/html.js";
import { applyTranslations, t } from "../i18n.js";
export function SidebarElement({ sidebarItems = {}, onClick, onRemove, onRename, activeView = "folders", nowPlayingCount = 0 }) {
    const sidebar = fromHtml(`
            <aside#app-sidebar.sidebar>
                <div class="sidebar-header">
                    <button type="button" class="sidebar-tab ${activeView === "folders" ? "is-active" : ""}" data-sidebar-tab="folders" data-i18n="sidebar.folders" data-i18n-title="sidebar.folders">${t("sidebar.folders")}</button>
                    <button type="button" class="sidebar-tab ${activeView === "playlists" ? "is-active" : ""}" data-sidebar-tab="playlists" data-i18n="sidebar.playlists" data-i18n-title="sidebar.playlists">${t("sidebar.playlists")}</button>
                </div>
                <.sidebar-container/>
            </aside>
        `)
    updateSidebar({ sidebar, sidebarItems, activeView, onClick, nowPlayingCount });
    return sidebar;
}
export function updateSidebar({ sidebar, sidebarItems = {}, activeView = "folders", nowPlayingCount = 0 }) {
    const sidebarPathList = sidebar.querySelector(`.sidebar-container`);
    const sidebarTabs = sidebar.querySelectorAll(`.sidebar-tab`);
    const activeItems = (activeView === "playlists" ? sidebarItems.playlists : sidebarItems.folders) ?? [];

    sidebarTabs.forEach(tab => {
        tab.classList.toggle("is-active", tab.dataset.sidebarTab === activeView);
    });

    sidebar.dataset.view = activeView;

    const orderedItems = activeView === "playlists"
        ? [...activeItems]
        : [...activeItems].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    const pathElements = orderedItems.map(pathItem => {
            if (activeView === "playlists") {
                const playlistElement = document.createElement("button");
                playlistElement.type = "button";
                playlistElement.className = "sidebar-element sidebar-playlist";
                playlistElement.dataset.playlistName = pathItem.name;
                playlistElement.dataset.i18nTitle = "playlist.dragHint";
                playlistElement.textContent = `${pathItem.name} (${pathItem.trackCount})`;
                return playlistElement;
            }

            const label = pathItem.label ?? pathItem.path ?? t("sidebar.untitled");
            const pathElement = fromHtml(`
            <.sidebar-element.sidebar-path data-path="${pathItem.path ?? ""}">${label}</>
            `);
            pathElement.dataset.i18nTitle = "sidebar.folderDragHint";
            return pathElement;
        });

    if (activeView === "playlists") {
        const nowPlayingElement = document.createElement("button");
        nowPlayingElement.type = "button";
        nowPlayingElement.className = "sidebar-element sidebar-now-playing";
        nowPlayingElement.dataset.nowPlayingPlaylist = "";
        nowPlayingElement.dataset.i18nTitle = "playlist.nowPlayingHint";
        nowPlayingElement.textContent = `${t("playlist.nowPlaying")} (${nowPlayingCount})`;

        const createPlaylistButton = document.createElement("button");
        createPlaylistButton.type = "button";
        createPlaylistButton.className = "sidebar-element sidebar-create-playlist";
        createPlaylistButton.dataset.createPlaylist = "";
        createPlaylistButton.textContent = t("sidebar.createPlaylist");
        createPlaylistButton.dataset.i18n = "sidebar.createPlaylist";
        createPlaylistButton.dataset.i18nTitle = "sidebar.createPlaylist";
        pathElements.unshift(createPlaylistButton, nowPlayingElement);
    }

    sidebarPathList?.replaceChildren(...pathElements);
    if (sidebar.isConnected) applyTranslations(sidebar);
}