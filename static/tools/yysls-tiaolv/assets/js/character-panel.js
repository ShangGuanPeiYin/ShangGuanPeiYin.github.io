// 只编排主页已有的属性行，渲染和导出沿用同一套角色数据。
(() => {
    const display = document.getElementById("stats-display");
    const counts = document.getElementById("home-stat-count-summary");
    const dialog = document.getElementById("attribute-sheet");
    const open = document.getElementById("view-attributes");
    const close = dialog.querySelector(".close-attributes");
    const download = document.getElementById("download-filled-excel-btn");
    const layout = display.closest(".app-layout");
    const dock = document.getElementById("dock-attributes");
    const desktop = matchMedia("(min-width: 1280px)");
    const wide = matchMedia("(min-width: 1640px)");
    const preference = "tiaolv_character_panel";
    let mode = localStorage.getItem(preference);

    // 小屏暂时收起右栏，回到桌面后恢复用户选择。
    function arrange() {
        const pinned = desktop.matches && (mode ? mode === "right" : wide.matches);
        layout.classList.toggle("attributes-docked", pinned);
        dock.hidden = !desktop.matches;
        dock.textContent = pinned ? "收回左栏" : "固定在右侧";
    }
    desktop.addEventListener("change", arrange);
    wide.addEventListener("change", arrange);
    dock.addEventListener("click", () => {
        mode = layout.classList.contains("attributes-docked") ? "left" : "right";
        arrange();
        dialog.close();
        localStorage.setItem(preference, mode);
    });
    arrange();

    const rates = ["精准率", "会心率", "会意率"];
    const groups = {
        attacks: "属性攻击",
        effects: "伤害与增益",
        penetration: "穿透",
        basics: "基础属性",
        outcomes: "最终生效率"
    };
    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    // 保持数值和溢出限定词的原始精度。刻度仅表示当前百分数，不推断流派上限。
    function formatRate(row, name, notes) {
        const value = row.querySelector(".stat-val");
        if (row.dataset.overflow) notes.append(element("div", "rate-overflow", name + " · " + row.dataset.overflow));
        const percent = Number.parseFloat(value.textContent);
        if (Number.isFinite(percent)) {
            row.style.setProperty("--rate", Math.max(0, Math.min(100, percent)) + "%");
        }
    }

    function render() {
        const rows = display.querySelectorAll(":scope > .stat-row-display");
        if (!rows.length) return;
        const primary = element("div", "role-primary");
        const trio = element("div", "role-rates");
        const notes = element("div", "role-overflow");
        const sections = element("div", "role-sections");
        const empty = element("details", "role-group role-empty");
        empty.open = !!display.querySelector(".role-empty[open]");
        const buckets = new Map();
        for (const [key, title] of Object.entries(groups)) {
            const section = element("section", "role-group role-" + key);
            section.append(element("h4", "", title));
            buckets.set(key, section);
        }
        for (const row of rows) {
            const label = row.querySelector(".stat-label");
            const name = label.textContent.trim();
            if (row.hasAttribute("data-zero")) {
                empty.append(row);
            } else if (name === "外功攻击") {
                row.classList.add("role-outer");
                primary.append(row);
            } else if (rates.includes(name)) {
                formatRate(row, name, notes);
                trio.append(row);
            } else {
                let key = "effects";
                if (name.endsWith("攻击")) key = "attacks";
                else if (name.includes("穿透")) key = "penetration";
                else if (["劲", "敏", "势", "体", "御"].includes(name)) key = "basics";
                else if (name.startsWith("最终生效")) key = "outcomes";
                buckets.get(key).append(row);
            }
        }
        if (trio.childElementCount) primary.append(trio);
        if (notes.childElementCount) primary.append(notes);
        for (const section of buckets.values()) {
            if (section.childElementCount > 1) sections.append(section);
        }
        display.replaceChildren(primary, sections);
        if (empty.childElementCount) {
            empty.prepend(element("summary", "", "零值属性（" + empty.childElementCount + "）"));
            display.append(empty);
        }
    }

    // renderStats 每次整体替换直接子节点，保留原行元素和流派专属名称。
    render();

    function fillSheet() {
        const select = id => document.getElementById(id).selectedOptions[0]?.textContent;
        dialog.querySelector(".attribute-owner").textContent = [
            document.getElementById("character-name").textContent,
            select("class-select"), select("scheme-select")
        ].filter(Boolean).join(" · ");
        // 展开时复制只读内容，不复制 ID、表单或计算状态。
        dialog.querySelector(".role-values").replaceChildren(...Array.from(display.children, n => n.cloneNode(true)));
        dialog.querySelector(".sheet-counts").replaceChildren(...Array.from(counts.children, n => n.cloneNode(true)));
    }

    open.addEventListener("click", () => {
        render();
        fillSheet();
        close.before(download);
        dialog.showModal();
        dialog.querySelector(".sheet-body").scrollTop = 0;
    });
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener("close", () => {
        if (dialog.open) return;
        open.before(download);
        open.focus({preventScroll: true});
    });
    const refresh = new MutationObserver(() => {
        render();
        if (dialog.open) fillSheet();
    });
    refresh.observe(display, {childList: true});
    refresh.observe(counts, {childList: true});
})();
