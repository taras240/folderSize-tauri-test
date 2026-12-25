import en from "../locales/en.json";
import uk from "../locales/uk.json";

const translations = { en, uk };
const supportedLanguages = Object.keys(translations);
let currentLanguage = "uk";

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
    root.querySelectorAll("[data-i18n]").forEach(element => {
        element.textContent = t(element.dataset.i18n);
    });
    root.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
        element.placeholder = t(element.dataset.i18nPlaceholder);
    });
    root.querySelectorAll("[data-i18n-title]").forEach(element => {
        element.title = t(element.dataset.i18nTitle);
    });
    root.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
        element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
    });
}
