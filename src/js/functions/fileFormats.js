import { invoke } from "@tauri-apps/api/core";
export const isAudio = ({ fileType, path }) => {
    fileType ??= path?.split('.').pop();
    const audioFormatsArray = ["mp3", "flac", "m4a", "wav", "ogg", "opus", "aac", "wma"];
    return audioFormatsArray.includes(fileType?.toLowerCase());
}
export const isVideo = ({ fileType }) => {
    const videoFormatsArray = ["mp4"];
    return videoFormatsArray.includes(fileType?.toLowerCase());
}