// The new entry points share the original dialogs and calculation state.
(() => {
    const panel = document.getElementById("simulator-panel");
    const toggle = document.getElementById("toggle-panel");
    const library = document.getElementById("equipment-grid");
    const menus = () => document.querySelectorAll(".account-actions[open], .calc-settings[open], .equipment-menu[open]");

    function expandPanel(expanded) {
        panel.classList.toggle("show-details", expanded);
        toggle.setAttribute("aria-expanded", String(expanded));
    }

    toggle.addEventListener("click", () => expandPanel(!panel.classList.contains("show-details")));
    document.getElementById("library-nav").addEventListener("click", () => {
        expandPanel(false);
        library.scrollTop = 0;
    });

    const filters = document.getElementById("filter-bar");
    filters.addEventListener("click", event => {
        if (event.target.closest("button")) library.scrollTop = 0;
    });
    filters.addEventListener("change", () => { library.scrollTop = 0; });

    for (const button of document.querySelectorAll("[data-analysis]")) {
        button.addEventListener("click", async () => {
            await GradModal.open();
            if (document.getElementById("graduation-modal").classList.contains("hidden")) return;
            const tab = document.querySelector(`.grad-tab[data-tab="${button.dataset.analysis}"]`);
            if (!tab.classList.contains("active")) tab.click();
            tab.scrollIntoView({block: "nearest", inline: "nearest"});
        });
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
