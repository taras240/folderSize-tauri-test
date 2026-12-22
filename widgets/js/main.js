import { getCurrentWindow } from "@tauri-apps/api/window";

import { openTagEditor } from "/src/js/widgets/tagEditor/main.js";
import { setLanguage } from "/src/js/i18n.js";

const appWindow = getCurrentWindow();

const app = document.getElementById("app");
app.innerHTML = "";

const params = new URLSearchParams(window.location.search);
const language = params.get("lang");
const fileJson = params.get("file");

if (language) setLanguage(language);

try {
    if (!fileJson) throw new Error("Не передано дані файлу");
    const file = JSON.parse(fileJson);
    await openTagEditor({ app, file });
} catch (error) {
    app.innerHTML = "";
    const message = document.createElement("div");
    message.textContent = String(error);
    message.style.padding = "1rem";
    app.append(message);
}

try {
    await appWindow.setSize({
        type: "Logical",
        width: 520,
        height: 680,
    });
    await appWindow.center();
} catch (error) {
    console.error("Не вдалося підготувати розмір і позицію вікна редактора тегів:", error);
}

await appWindow.show();
await appWindow.setFocus();