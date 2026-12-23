import { fromHtml } from "../functions/html.js";

export const mainList = () => fromHtml(`
        <section class="files-list-panel">
            <h2 id="list-location" class="files-list__header"></h2>
            <ul id="app-list" class="files-list"></ul>
        </section>
    `)