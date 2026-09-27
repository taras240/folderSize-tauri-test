import { fromHtml } from "../functions/html.js";
export function SidebarElement({ sidebarItems = {}, onClick, onRemove, onRename }) {
    const sidebar = fromHtml(`
            <aside#app-sidebar.sidebar>
                <.sidebar-container/>
            </aside>
        `)
    updateSidebar({ sidebar, sidebarItems, onClick });
    return sidebar;
}
export function updateSidebar({ sidebar, sidebarItems = {} }) {
    console.log(sidebarItems)
    const sidebarPathList = sidebar.querySelector(`.sidebar-container`);
    const pathElements = sidebarItems.folders
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
        .map(pathItem => {
            const pathElement = fromHtml(`
            <.sidebar-element.sidebar-path data-path="${pathItem.path}">${pathItem.label}</>
            `);
            // pathElement.addEventListener("click", () => onClick?.(pathItem.path));
            return pathElement;
        });

    sidebarPathList?.replaceChildren(...pathElements);
}