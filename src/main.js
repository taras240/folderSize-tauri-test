import { UI } from "./ui.js";
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow, Window } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
export const appWindow = getCurrentWindow();

await appWindow.setEffects({
    effects: ['mica'],//'acrylic','mica'
    state: 'active'
});
// await appWindow.setTheme('light');
let originalSize = null;
let isResizing = false;
// invoke("youtube_audio_url", { videoUrl: "https://www.youtube.com/watch?v=_lvcoAKcvMQ" }).then(r => console.log(r));
// invoke("youtube_search", { query: "почуття cover", limit: 10 }).then(r => console.log(r));


const hideWebviewTitle = (appWindow) => {
    // Збережіть початковий розмір
    appWindow.innerSize().then(size => {
        originalSize = size;
    });


    appWindow.onFocusChanged(async ({ payload: focused }) => {
        if (true || (focused && !isResizing)) {
            isResizing = true;

            // Використовуємо збережений розмір
            if (originalSize) {
                await appWindow.setSize({
                    type: "Physical",
                    width: originalSize.width,
                    height: originalSize.height
                });

                setTimeout(async () => {
                    await appWindow.setSize({
                        type: "Physical",
                        width: originalSize.width,
                        height: originalSize.height
                    });
                    isResizing = false;
                }, 10);
            }
        }
    });

    appWindow.listen('tauri://resize', async () => {
        if (!isResizing) {
            originalSize = await appWindow.innerSize();
        }
    });
}


export const ui = new UI();
window.ui = ui;

await appWindow.show();
await appWindow.setFocus();

const openPendingAudioFiles = async () => {
    const paths = await invoke("take_pending_audio_paths");
    for (const path of paths) {
        await ui.openAssociatedAudio(path);
    }
};

await listen("open-audio-file", openPendingAudioFiles);
await openPendingAudioFiles();
// window.addEventListener("contextmenu", (e) => {
//     e.preventDefault();
//     invoke("open_context_menu", {
//         x: e.clientX,
//         y: e.clientY
//     });
// });