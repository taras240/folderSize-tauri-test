import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ui } from "../../../main.js";
import { WIDGET_TYPES } from "../../enums/widgetTypes.js";
import { getSystemLanguage, t } from "../../i18n.js";
import { invalidateMetaData } from "../metaData/metaData.js";
export function openWidget(widgetName, props) {
    switch (widgetName) {
        case (WIDGET_TYPES.tags):
            openTagEditor(props);
            break;
        default:
            break;
    }
}
async function openTagEditor({ file }) {
    await (await WebviewWindow.getByLabel(WIDGET_TYPES.tags))?.close();
    const language = ui.config.language ?? getSystemLanguage();
    const filePayload = encodeURIComponent(JSON.stringify(file));
    const win = new WebviewWindow(WIDGET_TYPES.tags, {
        url: `/widgets/widget.html?lang=${encodeURIComponent(language)}&file=${filePayload}`,
        title: t("widget.tagsEditor"),
        decorations: true,
        transparent: false,
        visible: false,
        width: 520,
        height: 680,
        resizable: false,
        maximizable: false,
        minimizable: false,
    });
    win.once("tauri://error", (e) => {
        console.error(e);
    });
    win.once("save-tags", (event) => {
        const { file } = event.payload;
        invalidateMetaData(file?.path);
        ui.updateWithMeta({ item: file, forceRefresh: true });
    });
}
