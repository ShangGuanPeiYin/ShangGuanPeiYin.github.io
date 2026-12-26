// 头部导航、装备库和分析页共用同一套角色及配装状态。
(() => {
    const panel = document.getElementById("simulator-panel");
    const toggle = document.getElementById("toggle-panel");
    const page = document.getElementById("graduation-modal");
    const inventory = document.getElementById("library-nav");
    const yields = document.getElementById("toggle-yields");
    const library = document.getElementById("equipment-grid");
    const menus = () => document.querySelectorAll(".analysis-meta[open], .account-actions[open], .calc-settings[open], .equipment-menu[open]");

    function expandPanel(expanded) {
        panel.classList.toggle("show-details", expanded);
        toggle.setAttribute("aria-expanded", String(expanded));
    }

    toggle.addEventListener("click", () => expandPanel(!panel.classList.contains("show-details")));
    inventory.addEventListener("click", () => {
        expandPanel(false);
        if (page.classList.contains("hidden")) library.scrollTop = 0;
        GradModal.close();
    });

    document.getElementById("jump-to-panel").addEventListener("click", () => {
        const results = document.getElementById("analysis-results");
        results.focus({ preventScroll: true });
        results.scrollIntoView({ block: "start" });
    });

    page.addEventListener("analysis-view", event => {
        const view = page.dataset.view;
        const section = ["best-build", "transmutation"].includes(view) ? view : "manual";
        const active = view ? document.querySelector(`.workspace-nav [data-analysis="${section}"]`) : inventory;
        document.querySelector(".workspace-nav [aria-current]")?.removeAttribute("aria-current");
        active.setAttribute("aria-current", "page");
        document.getElementById("analysis-title").textContent = active.textContent.trim();
        for (const slot of panel.querySelectorAll(".sim-slot")) {
            const empty = !slot.querySelector("img");
            const selectable = view === "transmutation" || view === "compare";
            slot.disabled = empty && !selectable;
            slot.title = slot.title.replace(/^(卸下|分析|查看)/, view ? selectable ? "分析" : "查看" : "卸下");
            if (!selectable) slot.classList.remove("selected-slot");
        }
        if (!event.detail?.refresh) {
            expandPanel(false);
            page.classList.remove("show-yields");
            yields.setAttribute("aria-expanded", "false");
            page.querySelector(".analysis-meta").open = false;
        }
    });

    yields.addEventListener("click", () => {
        const expanded = page.classList.toggle("show-yields");
        yields.setAttribute("aria-expanded", String(expanded));
        if (expanded) page.querySelector(".grad-tab-content").scrollTop = 0;
        else GradModal.closeEquipDetailFloat();
    });

    // 在分析页点穿戴栏选择分析对象，回到装备库时仍可直接卸下。
    panel.querySelector(".sim-slots-grid").addEventListener("click", event => {
        const slot = event.target.closest("[data-slot-key]");
        if (!slot || !page.dataset.view) return;
        event.stopPropagation();
        expandPanel(false);
        if (!["compare", "transmutation"].includes(page.dataset.view) && !page.classList.contains("show-yields")) yields.click();
        page.querySelector(".grad-tab-content").scrollTop = 0;
        page.querySelector(`[data-slot="${slot.dataset.slotKey}"]`)?.click();
    }, true);

    const filters = document.getElementById("filter-bar");
    filters.addEventListener("click", event => {
        if (event.target.closest("button")) library.scrollTop = 0;
    });
    filters.addEventListener("change", () => { library.scrollTop = 0; });

    for (const button of document.querySelectorAll("[data-analysis]")) {
        button.addEventListener("click", () => GradModal.open(button.dataset.analysis));
    }

    for (const button of document.querySelectorAll("[data-trigger]")) {
        button.addEventListener("click", () => document.getElementById(button.dataset.trigger).click());
    }

    document.addEventListener("click", event => {
        for (const menu of menus()) {
            if (!menu.contains(event.target) || event.target.closest(".account-actions button")) {
                menu.open = false;
            }
        }
    });
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        for (const menu of menus()) {
            if (menu.open) {
                menu.open = false;
                menu.querySelector("summary").focus();
            }
        }
    });
})();
