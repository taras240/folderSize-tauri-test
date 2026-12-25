import { fromHtml } from "../functions/html.js";
import { getMetaData } from "../functions/metaData/metaData.js";
import { isAudio, isVideo } from "../functions/fileFormats.js";
import { formatSongDuration } from "../functions/timeFormat.js";
import { itemBadge, listElement } from "../elements/listItems.js";
import { VideoElement } from "../elements/listItems/VideoItem.js";
import { LIST_ITEM_TYPES } from "../enums/listItems.js";
import { LIST_VIEW_TYPES } from "../enums/listViews.js";
import { shuffle, sortBy, SORT_NAMES } from "../functions/filesSort.js";
import { applyTranslations } from "../i18n.js";
import { AudioElement } from "../elements/listItems/AudioItem.js";
import { isSamePath } from "../functions/listFuncs.js";

const METADATA_BATCH_SIZE = 10;

export function showItems(ui, items) {
    ui.clearSelection();
    ui.list.innerHTML = "";

    switch (ui.listViewType) {
        case LIST_VIEW_TYPES.files:
            showFiles(ui, items);
            break;
        case LIST_VIEW_TYPES.video:
            showVideos(ui, items);
            break;
        case LIST_VIEW_TYPES.audio:
            showAudio(ui, items);
            break;
    }
}

export function showFiles(ui, items) {
    const fragment = document.createDocumentFragment();
    const activePath = ui.activeFile?.path;

    for (const item of items) {
        const itemElement = listElement(item, LIST_VIEW_TYPES.files);
        if (!itemElement) continue;

        itemElement.classList.toggle("played", isSamePath(item.path, activePath));
        if (item.is_dir || item.is_drive) {
            itemElement.addEventListener("click", () => ui.goto(item.path));
        }
        fragment.append(itemElement);
    }

    ui.list.append(fragment);
    applyTranslations(ui.list);
}

export function showVideos(ui, items) {
    const videoListContainer = fromHtml(`<div class="video-view"></div>`);
    ui.list.append(videoListContainer);
    items = items.filter(item => isVideo(item) || item.is_dir || item.is_drive);
    ui.items = items;

    let currentIndex = 0;
    let sentinel = null;
    const itemsPerLoad = 20;

    const videoObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            const video = entry.target;
            if (entry.isIntersecting) video.play().catch(() => { });
            else video.pause();
        });
    }, { threshold: 0.6 });

    const lazyLoadObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const video = entry.target;
            if (!video.dataset.src) return;

            video.addEventListener("loadeddata", () => {
                video.classList.add("loaded");
            }, { once: true });
            video.src = video.dataset.src;
            video.load();
            delete video.dataset.src;
        });
    }, { rootMargin: "200px" });

    const loadMoreItems = async () => {
        if (currentIndex >= items.length) return;

        const endIndex = Math.min(currentIndex + itemsPerLoad, items.length);
        if (sentinel) {
            scrollObserver.unobserve(sentinel);
            sentinel.remove();
        }

        for (let index = currentIndex; index < endIndex; index++) {
            const item = items[index];
            const itemElement = item.type === LIST_ITEM_TYPES.FILE
                ? VideoElement(item)
                : listElement(item);
            if (!itemElement) continue;

            videoListContainer.append(itemElement);
            if (item.type !== LIST_ITEM_TYPES.FILE) {
                itemElement.addEventListener("click", () => ui.goto(item.path));
                continue;
            }

            const video = itemElement.querySelector("video");
            if (video) {
                videoObserver.observe(video);
                lazyLoadObserver.observe(video);
            }
        }

        applyTranslations(videoListContainer);
        currentIndex = endIndex;
        if (currentIndex < items.length) {
            sentinel = fromHtml(`<div class="scroll-sentinel" style="height: 1px;"></div>`);
            videoListContainer.append(sentinel);
            scrollObserver.observe(sentinel);
        }
    };

    const scrollObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (entry.isIntersecting) loadMoreItems();
        });
    }, { rootMargin: "100px", threshold: 0 });

    loadMoreItems();
}

export async function showAudio(ui, items) {
    const fragment = document.createDocumentFragment();
    const metadataItems = [];
    const activePath = ui.activeFile?.path;

    for (const item of items) {
        if (!isAudio(item) && !item.is_dir && !item.is_drive && !item.url) continue;

        const itemElement = listElement(item, ui.listViewType);
        if (!itemElement) continue;

        itemElement.classList.toggle("played", isSamePath(item.path, activePath));
        fragment.append(itemElement);

        if (isAudio(item)) metadataItems.push({ item, itemElement });
        if (item.is_dir || item.is_drive) {
            itemElement.addEventListener("click", () => ui.goto(item.path));
        }
    }

    ui.list.append(fragment);
    applyTranslations(ui.list);

    const metadataRunId = (ui._audioMetadataRunId ?? 0) + 1;
    ui._audioMetadataRunId = metadataRunId;
    for (let index = 0; index < metadataItems.length; index += METADATA_BATCH_SIZE) {
        if (ui._audioMetadataRunId !== metadataRunId) return;

        const batch = metadataItems.slice(index, index + METADATA_BATCH_SIZE);
        await Promise.all(batch.map(metadata => updateWithMeta(ui, metadata)));
    }
}

export async function updateWithMeta(ui, { item, itemElement, forceRefresh = false }) {
    if (!item || item.type === LIST_ITEM_TYPES.URL) return;
    itemElement ??= [...ui.app.querySelectorAll("li[data-path]")]
        .find(li => isSamePath(li.dataset.path, item.path));
    if (!itemElement) return;

    const meta = await getMetaData(item, { isAudio: true, forceRefresh });
    if (!itemElement.isConnected) return;
    item.meta = meta;
    const listItem = ui.items?.find(entry => isSamePath(entry?.path, item.path));
    if (listItem) listItem.meta = meta;
    const nowPlayingItem = ui.nowPlayingTracks?.find(entry => isSamePath(entry?.path, item.path));
    if (nowPlayingItem) nowPlayingItem.meta = meta;
    const wasSelected = itemElement.classList.contains("selected");
    const replacement = AudioElement({ ...item, ...meta });
    if (!replacement) return;
    replacement.classList.toggle("played", isSamePath(item.path, ui.activeFile?.path));
    if (wasSelected) {
        replacement.classList.add("selected");
        const selectedIndex = ui.selectedFilesList.indexOf(itemElement);
        if (selectedIndex !== -1) ui.selectedFilesList[selectedIndex] = replacement;
    }
    itemElement.replaceWith(replacement);
    applyTranslations(replacement);
}

export function sortItems(ui, items) {
    if (ui.sortName === SORT_NAMES.shuffle) return shuffle([...items]);
    return [...items]
        .sort(sortBy[ui.sortName || SORT_NAMES.size])
        .sort(sortBy.isDir);
}
