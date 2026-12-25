import { invoke } from '@tauri-apps/api/core';
import { LIST_ITEM_TYPES } from '../../enums/listItems.js';
import { getRASystemID } from './raSystem.js';
import { getFromMetaLibrary, pushToMetaLibrary } from '../../config.js';
import { isSamePath } from '../listFuncs.js';
let hashes;
let isWorking = false;
let query = [];
const metadataCache = new Map();
const metadataRequests = new Map();
export const invalidateMetaData = (path) => {
    if (!path) return;
    for (const key of metadataCache.keys()) {
        const keyPath = key.replace(/:[^:]*:[^:]*$/, "");
        if (isSamePath(keyPath, path)) {
            metadataCache.delete(key);
        }
    }
};
export const getMetaData = async (file, { isVideo, isAudio, forceRefresh = false } = {}) => {
    if (file.type === LIST_ITEM_TYPES.URL) return file;
    if (isAudio) {
        const cacheKey = `${file.path}:${file.size ?? ""}:${file.modified ?? file.modifiedDate ?? ""}`;
        if (forceRefresh) {
            metadataCache.delete(cacheKey);
        } else {
            const cachedMeta = metadataCache.get(cacheKey);
            if (cachedMeta?.duration != null) return cachedMeta;
            metadataCache.delete(cacheKey);
        }
        if (metadataRequests.has(cacheKey)) return metadataRequests.get(cacheKey);

        const request = (async () => {
            try {
                const meta = await invoke("get_metadata", { path: file.path });
                if (meta?.duration != null) metadataCache.set(cacheKey, meta);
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