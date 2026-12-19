import { getCurrentWebview } from "@tauri-apps/api/webview";
import { fromHtml } from "../../functions/html.js";
import { setMetaData } from "../../functions/metaData/metaData.js";
import { ModalWindowElement } from "../windows/modalWindow.js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { t } from "../../i18n.js";

export function TagEditorElement({ file, tags, element }) {
    let { title, artist, album, genre, year, track, comment } = tags;
    const [parsedArtist, parsedTitle] = file.normalizedName?.split(" - ");
    artist ??= parsedArtist;
    title ??= parsedTitle;

    const modalWindow = ModalWindowElement({
        title: t("metadata.title"),
        classList: ["metadata-modal"],
        id: "metadataModal",
        withHeader: false,
    })
    const content = fromHtml(`
        <div class="metadata-fields">
            <label>
                <span>${t("metadata.titleField")}</span>
                <input type="text" id="metaTitle" value="${title ?? ""}">
            </label>

            <label>
                <span>${t("metadata.artist")}</span>
                <input type="text" id="metaArtist" value="${artist ?? ""}">
            </label>

            <label>
                <span>${t("metadata.album")}</span>
                <input type="text" id="metaAlbum" value="${album ?? ""}">
            </label>

            <label>
                <span>${t("metadata.genre")}</span>
                <input type="text" id="metaGenre" value="${genre ?? ""}">
            </label>
            
            <label>
                <span>${t("metadata.year")}</span>
                <input type="number"
                    id="metaYear"
                    min="0"
                    max="9999"
                    value="${year ?? ""}">
            </label>
            
            <label>
                <span>${t("metadata.track")}</span>
                <input type="number"
                    id="metaTrack"
                    min="1"
                    value="${track ?? ""}">
            </label>

            <label>
                <span>${t("metadata.comment")}</span>
                <textarea id="metaComment" rows="4">${comment ?? ""}</textarea>
            </label>
        </div>
    `);
    modalWindow.querySelector(".modal-body")?.append(content);

    const cancelButton = fromHtml(`
        <button class="modal-btn" id="cancelMetadata">
            ${t("metadata.cancel")}
        </button>
    `);
    const saveButton = fromHtml(`
        <button class="modal-btn" id="saveMetadata">
            ${t("metadata.save")}
        </button>
    `);
    modalWindow.querySelector(".modal-footer")?.append(cancelButton, saveButton);
    const closeWindow = () => {

        modalWindow?.remove();
        getCurrentWindow()?.close();
        getCurrentWebview()?.close();
    }

    const saveMetadata = async () => {
        const newTags = {
            title: modalWindow.querySelector("#metaTitle")?.value ?? "",
            artist: modalWindow.querySelector("#metaArtist")?.value ?? "",
            album: modalWindow.querySelector("#metaAlbum")?.value ?? "",
            genre: modalWindow.querySelector("#metaGenre")?.value ?? "",
            year: modalWindow.querySelector("#metaYear")?.value ?? "",
            track: modalWindow.querySelector("#metaTrack")?.value ?? "",
            comment: modalWindow.querySelector("#metaComment")?.value ?? ""
        }
        const res = await setMetaData({ path: file.path, tags: newTags });

        if (!res) {
            getCurrentWebview().emit("save-tags", {
                file
            });
            closeWindow();
        }
    }
    cancelButton.addEventListener("click", () => closeWindow());

    saveButton.addEventListener("click", () => saveMetadata());
    return modalWindow;
}