import en from "../locales/en.json";
import uk from "../locales/uk.json";

const translations = { en, uk };
const supportedLanguages = Object.keys(translations);
let currentLanguage = "uk";
const tooltipElements = new WeakMap();
const activeTooltips = new Set();

function createTooltip(element, root) {
    const tooltipElement = document.createElement("span");
    tooltipElement.classList.add("ui-tooltip");
    tooltipElement.setAttribute("aria-hidden", "true");

    const tooltipRoot = root.nodeType === 9
        ? root.querySelector(".app") ?? root.body
        : root.closest?.(".app") ?? root;
    tooltipRoot.append(tooltipElement);

    const updatePosition = () => {
        const targetRect = element.getBoundingClientRect();
        const tooltipWidth = tooltipElement.offsetWidth;
        const tooltipHeight = tooltipElement.offsetHeight;
        const padding = 8;
        const gap = 8;
        const minLeft = padding + tooltipWidth / 2;
        const maxLeft = window.innerWidth - padding - tooltipWidth / 2;
        const preferredLeft = targetRect.left + targetRect.width / 2;
        const left = minLeft > maxLeft
            ? window.innerWidth / 2
            : Math.min(maxLeft, Math.max(minLeft, preferredLeft));
        const showAbove = element.dataset.tooltipPosition === "top"
            ? targetRect.top >= tooltipHeight + gap + padding
            : targetRect.bottom + gap + tooltipHeight > window.innerHeight - padding;
        let top = showAbove
            ? targetRect.top - tooltipHeight - gap
            : targetRect.bottom + gap;

        top = Math.min(window.innerHeight - tooltipHeight - padding, Math.max(padding, top));
        tooltipElement.style.left = `${left}px`;
        tooltipElement.style.top = `${top}px`;
    };

    let showTimeout;
    let dismissed = false;
    const show = () => {
        if (dismissed) return;
        clearTimeout(showTimeout);
        updatePosition();
        showTimeout = setTimeout(() => {
            updatePosition();
            tooltipElement.classList.add("is-visible");
        }, 500);
    };
    const hide = () => {
        clearTimeout(showTimeout);
        tooltipElement.classList.remove("is-visible");
    };
    const dismiss = () => {
        dismissed = true;
        hide();
    };
    const hideIfInactive = () => {
        if (element.matches(":hover") || element.contains(document.activeElement)) return;
        dismissed = false;
        hide();
    };
    const pointerLeave = () => {
        dismissed = false;
        hide();
    };
    const focusOut = event => {
        if (event.relatedTarget && element.contains(event.relatedTarget)) return;
        hideIfInactive();
    };

    element.addEventListener("pointerenter", show);
    element.addEventListener("pointerleave", pointerLeave);
    element.addEventListener("focusin", show);
    element.addEventListener("pointerdown", dismiss, true);
    element.addEventListener("click", dismiss);
    element.addEventListener("focusout", focusOut);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    const tooltip = {
        element,
        tooltipElement,
        dispose() {
            element.removeEventListener("pointerenter", show);
            element.removeEventListener("pointerleave", pointerLeave);
            element.removeEventListener("focusin", show);
            element.removeEventListener("pointerdown", dismiss, true);
            element.removeEventListener("click", dismiss);
            element.removeEventListener("focusout", focusOut);
            window.removeEventListener("resize", updatePosition);
            window.removeEventListener("scroll", updatePosition, true);
            tooltipElement.remove();
            tooltipElements.delete(element);
            activeTooltips.delete(tooltip);
        }
    };
    tooltipElements.set(element, tooltip);
    activeTooltips.add(tooltip);
    return tooltip;
}

export function setLanguage(language) {
    currentLanguage = supportedLanguages.includes(language) ? language : "uk";
    document.documentElement.lang = currentLanguage;
    return currentLanguage;
}

export function getSystemLanguage() {
    return navigator.language?.toLowerCase().startsWith("uk") ? "uk" : "en";
}

export function t(key, params = {}) {
    const message = translations[currentLanguage][key] ?? translations.uk[key] ?? key;
    return message.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`));
}

export function applyTranslations(root = document) {
    activeTooltips.forEach(tooltip => {
        if (!tooltip.element.isConnected) tooltip.dispose();
    });

    root.querySelectorAll("[data-i18n]").forEach(element => {
        element.textContent = t(element.dataset.i18n);
    });
    root.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
        element.placeholder = t(element.dataset.i18nPlaceholder);
    });
    root.querySelectorAll("[data-i18n-title]").forEach(element => {
        element.title = t(element.dataset.i18nTitle);
    });
    root.querySelectorAll("[data-i18n-tooltip], [data-tooltip-text]").forEach(element => {
        const tooltip = tooltipElements.get(element) ?? createTooltip(element, root);
        tooltip.tooltipElement.textContent = element.dataset.i18nTooltip
            ? t(element.dataset.i18nTooltip)
            : element.dataset.tooltipText;
    });
    root.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
        element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
    });
}
