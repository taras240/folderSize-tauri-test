
class UI {
    async _showRetro(items) {
        this.controller?.abort(); // зупинити попередній запуск
        this.controller = new AbortController();

        const { signal } = this.controller;
        items = items.filter(item =>
            isRetro(item) || item.is_dir || item.is_drive || item.url
        );
        // this.items = items;

        for (const item of items) {
            if (signal.aborted) return;

            const itemElement = listElement(item, LIST_VIEW_TYPES.retro);
            item.itemElement = itemElement;
            this.list.append(itemElement);

            if (item.is_dir || item.is_drive) {
                itemElement?.addEventListener("click", () => this.goto(item.path));
            }
        }
        for (const item of items) {
            if (signal.aborted) return;
            if (item.type === LIST_ITEM_TYPES.FILE) {
                await this.updateWithRAData(item, item.itemElement);
                if (signal.aborted) return;
            }
        }
    }

    async updateWithRAData(file, element) {
        if (!file || file.type != LIST_ITEM_TYPES.FILE) return;
        element ??= this.app.querySelector(`li[data-path="${CSS.escape(file.path)}"]`);
        if (!element) return;
        // const element = this.app.querySelector()
        const { path, name, normalizedName, normalizedSize, modifiedDate } = file;
        const meta = await getMetaData(file, { isRetro: true });
        const titleElement = element?.querySelector(".list-item__title");
        if (!meta) {
            element.classList.add("red-bg");
            titleElement.innerText = `❓ ${titleElement.innerText}`
            return;
        };
        const { title, console, id } = meta;

        if (titleElement) {
            titleElement.innerText = `${title}`;
            element.querySelector(".list-item__file-type")?.remove();
            element.prepend(fromHtml(raBadgeHtml()));
            const classList = ["audio-badge"];
            // element.querySelectorAll(".audio-badge").forEach(b => b.remove());
            element.append(
                itemBadge({ text: console, classList }),
            )
            titleElement.title = name;
        }
    }
}