import { invoke } from "@tauri-apps/api/core";
import { ui } from "../../../main.js";
import { LIST_ITEM_TYPES } from "../../enums/listItems.js";
import { LIST_VIEW_TYPES } from "../../enums/listViews.js";
import { isAudio } from "../../functions/fileFormats.js";
import { deletePath, isSamePath } from "../../functions/listFuncs.js";
import { fileHtml } from "../listItems.js";
import { fileTypeHtml } from "./components/badges.js";
import { getMetaData } from "../../functions/metaData/metaData.js";
import { formatSongDuration } from "../../functions/timeFormat.js";
import { CONTEXT_ITEM_TYPES } from "../../enums/contextMenuItemTypes.js";
import { ContextMenu, setPosition } from "../contextMenu/contextMenu.js";

const audioFileHtml = (item) => {
    const { name, normalizedName, is_dir, is_file, is_symlink, size, normalizedSize, modifiedDate, readonly, hidden, type, fileType,
        artist, title, album, year, duration, bitrate, cover, normalizedType = fileType.toUpperCase()
    } = item;
    if (artist || title) {
        // [artist, title] = normalizedName.split("-").map(w => w.trim());
    }
    const normalizedDuration = duration ? formatSongDuration(duration) : null;
    const normalizedBitrate = bitrate ? `${bitrate} kbps` : null;
    const titleText = [artist, title].filter(Boolean).join(" - ") || normalizedName;
    const description = [
        // normalizedDuration,
        album,
        year,
        normalizedBitrate,
        normalizedType,
        normalizedSize,
    ].filter(Boolean);
    return `
        <div class="audio-item__icon-container">
            <img class="audio-item__icon">
            <button type="button" class="audio-item__play-button" aria-label="Play track">
                <i class="svg-icon play_audio-icon"></i>
            </button>
        </div>
        <div class="audio-item__container">
            <div class="list-item__column list-item__title">${titleText}</div>
            <div class="list-item__column list-item__description">${description.join(" · ")}</div>
        </div>
        <div class="list-item__space"></div>
        <div class="audio-item__duration">
            ${normalizedDuration}
        </div>
    `;
    // <div class="list-item__space"></div>
    // ${fileTypeHtml(fileType)}
}
export const AudioElement = (item, listViewType = LIST_VIEW_TYPES.files) => {
    if (!isAudio(item)) return;
    const { name, normalizedName, size, modified, readonly, hidden, path, fileType, cover } = item;
    const element = document.createElement("li");
    element.dataset.type = LIST_ITEM_TYPES.FILE;
    element.classList.add("folder__list-item");
    element.classList.add("draggable-file");
    element.setAttribute("title", normalizedName);
    element.dataset.name = name;
    element.dataset.path = path;
    element.dataset.size = size;
    element.classList.add("draggable-track");
    element.innerHTML = audioFileHtml(item);
    element.dataset.i18nTitle = "playlist.dragTrackHint";
    const coverElement = element.querySelector(".audio-item__icon");
    if (cover && coverElement) {
        coverElement.src = cover;
        coverElement.alt = "";
        coverElement.addEventListener("error", () => coverElement.remove());
    }
    const playButton = element.querySelector(".audio-item__play-button");
    playButton?.addEventListener("click", (event) => {
        event.stopPropagation();
        if (event.detail > 1) return;
        const currentTrack = ui.player.getCurrentlyPlayed();
        const isCurrentTrack = isSamePath(currentTrack?.path, item.path);
        if (isCurrentTrack && !ui.player.audio.paused) {
            ui.player.pause();
        }
        else {
            ui.startPlayer(item);
        }
    });
    element.addEventListener("click", async (event) => {
        if (event.target.closest(".delete-button")) {
            event.stopPropagation();
            await deletePath({ path, onDeleted: () => element.remove() });
        }
    });
    element.addEventListener("dblclick", async (event) => {
        if (!event.target.closest(".audio-item__play-button")) {
            ui.startPlayer(item);
        }
    });

    item.element = element;
    const currentTrack = ui.player.getCurrentlyPlayed();
    const isPlaying = !ui.player.audio.paused && isSamePath(currentTrack?.path, path);
    element.classList.toggle("played", isSamePath(ui.activeFile?.path, path));
    const playIcon = playButton?.querySelector(".svg-icon");
    playIcon?.classList.toggle("play_audio-icon", !isPlaying);
    playIcon?.classList.toggle("pause_audio-icon", isPlaying);
    playButton?.setAttribute("aria-label", isPlaying ? "Pause track" : "Play track");
    return element;
}

