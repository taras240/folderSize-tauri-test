import { fromHtml } from "../functions/html.js";

const iconTemplate = (iconName) => `<i class="svg-icon ${iconName}-icon"></i>`;

export const iconsHtml = {
    back: iconTemplate("back"),
    forward: iconTemplate("forward"),
    home: iconTemplate("home"),
    refresh: iconTemplate("refresh"),
    sidebar: iconTemplate("sidebar"),

    folderInfo: iconTemplate("folder_info"),
    videoLibrary: iconTemplate("video_library"),
    folderList: iconTemplate("folder_list"),
    fullFolder: iconTemplate("swap_folder"),
    folder: iconTemplate("folder"),
    drive: iconTemplate("drive"),

    play_audio: iconTemplate("play_audio"),
    next_audio: iconTemplate("next_audio"),
    prev_audio: iconTemplate("prev_audio"),
    sort: iconTemplate("sort"),
    mute: iconTemplate("mute"),
    shuffle: iconTemplate("shuffle"),
    volume: iconTemplate("volume"),
    delete: iconTemplate("delete"),

}
const inputIconTemplate = ({ type }) => `<span class="input-icon svg-icon ${type}-icon"></span>`
export const InputIcons = {
    Radio: () => fromHtml(inputIconTemplate({ type: "radio" }))
}