import { event } from "@tauri-apps/api";
import { fromHtml } from "../../functions/html.js"
import { iconsHtml, InputIcons } from "../icons.js";
import { CONTEXT_ITEM_TYPES } from "../../enums/contextMenuItemTypes.js";

export const setPosition = ({ element, position, event }) => {
    if (!position) {
        position = {
            X: event.clientX,
            Y: event.clientY
        }
    }
    const width = element.offsetWidth;
    const height = element.offsetHeight;

    const isOverflowRight = position.X + width > window.innerWidth;
    element.style.left = `${isOverflowRight ? position.X - width : position.X}px`;
    element.style.top = `${position.Y}px`;
}
export const removeContextMenus = () => {
    document.querySelectorAll(".context-menu")?.forEach(menu => menu.remove())
}
export const ContextMenu = (menuItems = []) => {
    removeContextMenus();
    const menuContainer = MenuContainer();
    const menuElements = menuItems.map(item => MenuItem(item));
    menuContainer.append(...menuElements);
    menuContainer.addEventListener("click", event => event.stopPropagation())
    return menuContainer;
}
const MenuContainer = () => fromHtml(`
        <div class="context-menu context-menu__container"></div>
    `);
const MenuItem = (item) => {
    const ItemContainer = (itemElement) => {
        const container = fromHtml(`
                <div class="contextmenu__item"></div>
            `);
        container.append(itemElement);
        return container;
    }
    switch (item.type) {
        case (CONTEXT_ITEM_TYPES.checkbox):
            return ItemContainer(Checkbox(item));
        case (CONTEXT_ITEM_TYPES.submenu):
            return Submenu(item);
        case (CONTEXT_ITEM_TYPES.radio):
            return ItemContainer(RadioButton(item));
        case (CONTEXT_ITEM_TYPES.button):
            return ItemContainer(Button(item));
        default:
            break;

    }
}
const Checkbox = ({ label, isChecked, onChange }) => {
    const checkboxContainer = document.createElement("label");
    checkboxContainer.className = "checkbox-container";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = isChecked;

    const labelText = document.createElement("span");
    labelText.textContent = label;
    checkboxContainer.append(input, labelText);

    input.addEventListener("change", () => onChange?.(input.checked, input));
    return checkboxContainer;
}
const Submenu = ({ label, items = [] }) => {
    const container = fromHtml(`<div class="contextmenu__item contextmenu__submenu"></div>`);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "context-btn context-btn__submenu";
    button.textContent = label;

    const submenu = MenuContainer();
    submenu.classList.add("context-menu__submenu");
    submenu.hidden = true;
    submenu.append(...items.map(item => MenuItem(item)));
    container.append(button, submenu);

    const showSubmenu = () => {
        submenu.hidden = false;
        const containerRect = container.getBoundingClientRect();
        const submenuWidth = submenu.offsetWidth;
        submenu.style.left = containerRect.right + submenuWidth > window.innerWidth
            ? `-${submenuWidth}px`
            : "100%";
    };
    container.addEventListener("mouseenter", showSubmenu);
    container.addEventListener("mouseleave", () => {
        submenu.hidden = true;
    });
    button.addEventListener("focus", showSubmenu);
    button.addEventListener("blur", () => {
        if (!container.contains(document.activeElement)) submenu.hidden = true;
    });

    return container;
}
const RadioButton = ({ label, name, isChecked, onChange }) => {
    const radioContainer = fromHtml(`
            <label class="radio-container"></label>
        `);
    const input = fromHtml(`
            <input 
                type="radio" 
                name="${name}" 
                ${isChecked ? "checked" : ""}
            >
        `)
    const radioIcon = InputIcons.Radio();

    radioContainer.append(input, radioIcon, label);

    input.addEventListener("change", () => {
        removeContextMenus();
        onChange();
    });
    input.addEventListener("click", () => {
        setTimeout(() => removeContextMenus(), 50);
    });

    return radioContainer;
}
const Button = ({ label, onClick, }) => {
    const button = document.createElement("button");
    button.className = "context-btn";
    button.textContent = label;
    button.addEventListener("click", (event) => {
        onClick?.(event);
        event.target.closest(".context-menu")?.remove();
    });
    return button;
}