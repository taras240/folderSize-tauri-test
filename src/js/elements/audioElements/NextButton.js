import { iconsHtml } from "../icons.js";
import { AudioControlButton } from "./ControlButton.js";

export function NextButtonElement() {
    return AudioControlButton({
        id: "audio__next-button",
        tooltipKey: "tooltip.audioNext",
        icon: iconsHtml.next_audio
    });
}