import { invoke } from '@tauri-apps/api/core';
import { LIST_ITEM_TYPES } from '../../enums/listItems.js';
import { getRASystemID } from './raSystem.js';
import { getFromMetaLibrary, pushToMetaLibrary } from '../../config.js';
let hashes;
let isWorking = false;
let query = [];
const metadataCache = new Map();
const metadataRequests = new Map();
export const getMetaData = async (file, { isVideo, isAudio } = {}) => {
    if (file.type === LIST_ITEM_TYPES.URL) return file;
    if (isAudio) {
        const cacheKey = `${file.path}:${file.size ?? ""}:${file.modified ?? file.modifiedDate ?? ""}`;
        if (metadataCache.has(cacheKey)) return metadataCache.get(cacheKey);
        if (metadataRequests.has(cacheKey)) return metadataRequests.get(cacheKey);

        const request = (async () => {
            try {
                const meta = await invoke("get_metadata", { path: file.path });
                metadataCache.set(cacheKey, meta);
                return meta;
            } catch (e) {
                console.log(e);
                return {};
            }
        })();
        metadataRequests.set(cacheKey, request);
        try {
            return await request;
        } finally {
            metadataRequests.delete(cacheKey);
        }
    }
    if (isVideo) {
        try {
            const hash = await invoke("hash_file", { path: file.path });
            // const meta = await invoke("get_metadata", file);
            console.log(await getFromMetaLibrary(hash));
            ;
            return hash;
        } catch (e) {
            console.log(e);
            return {};
        }
    }

}
export const setMetaData = async ({ path, tags }) => {
    if (!path || !tags) return;
    try {
        console.log(path, tags);
        const res = await invoke("set_metadata", { path, metadata: tags });
        return res;
    } catch (e) {
        console.log(e);
        return e;
    }
}