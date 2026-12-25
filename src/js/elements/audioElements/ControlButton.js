import { fromHtml } from "../../functions/html.js";

export function AudioControlButton({ id, classList = [], icon, tooltipKey }) {
    return fromHtml(`
        <button 
            id="${id}" 
            class="audio__control-button ${classList.length ? classList.join(" ") : id}"
            data-i18n-title="${tooltipKey}"
            data-i18n-aria-label="${tooltipKey}">
                ${icon}
        </button>`);
}