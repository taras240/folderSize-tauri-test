import { fromHtml } from "../functions/html.js";
export function SidebarElement({ sidebarItems = {}, onClick, onRemove, onRename, activeView = "folders" }) {
    const sidebar = fromHtml(`
            <aside#app-sidebar.sidebar>
                <div class="sidebar-header">
                    <button type="button" class="sidebar-tab ${activeView === "folders" ? "is-active" : ""}" data-sidebar-tab="folders">Folders</button>
                    <button type="button" class="sidebar-tab ${activeView === "playlists" ? "is-active" : ""}" data-sidebar-tab="playlists">Playlists</button>
                </div>
                <.sidebar-container/>
            </aside>
        `)
    updateSidebar({ sidebar, sidebarItems, activeView, onClick });
    return sidebar;
}
export function updateSidebar({ sidebar, sidebarItems = {}, activeView = "folders" }) {
    const sidebarPathList = sidebar.querySelector(`.sidebar-container`);
    const sidebarTabs = sidebar.querySelectorAll(`.sidebar-tab`);
    const activeItems = (activeView === "playlists" ? sidebarItems.playlists : sidebarItems.folders) ?? [];

    sidebarTabs.forEach(tab => {
        tab.classList.toggle("is-active", tab.dataset.sidebarTab === activeView);
    });

    sidebar.dataset.view = activeView;

    const pathElements = [...activeItems]
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
        .map(pathItem => {
            const label = pathItem.label ?? pathItem.path ?? "Untitled";
            const pathElement = fromHtml(`
            <.sidebar-element.sidebar-path data-path="${pathItem.path ?? ""}">${label}</>
            `);
            return pathElement;
        });

    sidebarPathList?.replaceChildren(...pathElements);
}