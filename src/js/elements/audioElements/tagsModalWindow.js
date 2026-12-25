import { getCurrentWebview } from "@tauri-apps/api/webview";
import { fromHtml } from "../../functions/html.js";
import { setMetaData } from "../../functions/metaData/metaData.js";
import { ModalWindowElement } from "../windows/modalWindow.js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { t } from "../../i18n.js";
import { invoke } from "@tauri-apps/api/core";

export function TagEditorElement({ file, tags, element }) {
    let { title, artist, album, genre, year, track, comment } = tags;
    const nameParts = file.normalizedName?.split(/\s[-–—]\s/) ?? [];
    const parsedArtist = nameParts.length >= 2 ? nameParts[0].trim() : null;
    const parsedTitle = nameParts.length >= 2
        ? nameParts.slice(1).join(" - ").trim()
        : (nameParts[0]?.trim() || null);
    artist ||= parsedArtist;
    title ||= parsedTitle;

    let modalWindow;
    const closeWindow = () => {
        modalWindow?.remove();
        getCurrentWindow()?.close();
        getCurrentWebview()?.close();
    };

    modalWindow = ModalWindowElement({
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

    const onlineSection = fromHtml(`
        <div class="metadata-online">
            <button class="modal-btn" id="searchMetadata" type="button">
                ${t("metadata.searchOnline")}
            </button>
            <div class="metadata-status" id="metadataStatus"></div>
            <div class="metadata-candidates" id="metadataCandidates"></div>
        </div>
    `);
    content.append(onlineSection);

    let selectedCoverUrl = null;
    const searchButton = onlineSection.querySelector("#searchMetadata");
    const candidatesContainer = onlineSection.querySelector("#metadataCandidates");
    const statusElement = onlineSection.querySelector("#metadataStatus");

    const setFieldValue = (id, value) => {
        const input = modalWindow.querySelector(id);
        if (input && value !== null && value !== undefined && value !== "") {
            input.value = String(value);
        }
    };

    const applyCandidate = (candidate) => {
        setFieldValue("#metaTitle", candidate.title);
        setFieldValue("#metaArtist", candidate.artist);
        setFieldValue("#metaAlbum", candidate.album);
        setFieldValue("#metaGenre", candidate.genre);
        setFieldValue("#metaYear", candidate.year);
        setFieldValue("#metaTrack", candidate.track);
        selectedCoverUrl = candidate.cover_url ?? null;

        candidatesContainer.querySelectorAll(".metadata-candidate").forEach(card => {
            card.classList.toggle("selected", card.dataset.source === candidate.source
                && card.dataset.title === (candidate.title ?? "")
                && card.dataset.artist === (candidate.artist ?? ""));
        });
    };

    searchButton.addEventListener("click", async () => {
        searchButton.disabled = true;
        statusElement.textContent = t("metadata.searching");
        candidatesContainer.replaceChildren();

        try {
            const candidates = await invoke("lookup_online_metadata", {
                path: file.path,
                artist: modalWindow.querySelector("#metaArtist")?.value?.trim() || null,
                title: modalWindow.querySelector("#metaTitle")?.value?.trim() || null,
                filename: file.normalizedName || file.name || null,
                duration: tags.duration ?? null,
            });

            if (!candidates.length) {
                statusElement.textContent = t("metadata.noMatches");
                return;
            }

            statusElement.textContent = t("metadata.matchesFound", { count: candidates.length });
            candidates.forEach(candidate => {
                const card = document.createElement("button");
                card.type = "button";
                card.className = "metadata-candidate";

                if (candidate.cover_url) {
                    const cover = document.createElement("img");
                    cover.className = "metadata-candidate-cover";
                    cover.src = candidate.cover_url;
                    cover.alt = "";
                    cover.loading = "lazy";
                    card.append(cover);
                }

                const info = document.createElement("span");
                info.className = "metadata-candidate-info";
                const title = document.createElement("strong");
                title.textContent = candidate.title ?? t("metadata.unknownTitle");
                const artist = document.createElement("span");
                artist.textContent = candidate.artist ?? t("metadata.unknownArtist");
                const details = document.createElement("small");
                const detailParts = [candidate.source];
                if (candidate.album) detailParts.push(candidate.album);
                if (candidate.year) detailParts.push(candidate.year);
                if (candidate.track) detailParts.push(`${t("metadata.track")} ${candidate.track}`);
                details.textContent = detailParts.join(" - ");
                info.append(title, artist, details);
                card.append(info);

                card.dataset.source = candidate.source;
                card.dataset.title = candidate.title ?? "";
                card.dataset.artist = candidate.artist ?? "";
                card.addEventListener("click", () => applyCandidate(candidate));
                candidatesContainer.append(card);
            });
        } catch (error) {
            statusElement.textContent = t("metadata.searchError", { error: String(error) });
        } finally {
            searchButton.disabled = false;
        }
    });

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
    const saveMetadata = async () => {
        const newTags = {
            title: modalWindow.querySelector("#metaTitle")?.value ?? "",
            artist: modalWindow.querySelector("#metaArtist")?.value ?? "",
            album: modalWindow.querySelector("#metaAlbum")?.value ?? "",
            genre: modalWindow.querySelector("#metaGenre")?.value ?? "",
            year: modalWindow.querySelector("#metaYear")?.value ?? "",
            track: modalWindow.querySelector("#metaTrack")?.value ?? "",
            comment: modalWindow.querySelector("#metaComment")?.value ?? "",
            coverUrl: selectedCoverUrl
        }
        const res = await setMetaData({ path: file.path, tags: newTags });

        if (!res) {
            await getCurrentWebview().emit("save-tags", {
                file
            });
            closeWindow();
        }
    }
    cancelButton.addEventListener("click", () => closeWindow());

    saveButton.addEventListener("click", () => saveMetadata());
    return modalWindow;
}