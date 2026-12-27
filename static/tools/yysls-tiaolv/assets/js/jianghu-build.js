// 配装页由原有搜索模块反复生成。只重排已绑定的节点，不复制控件或计算数据。
(() => {
    const tab = document.querySelector(".jianghu #graduation-modal #tab-best-build");
    if (!tab) return;

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function inventory(summary) {
        // 使用现成的摘要，避免再次遍历整个装备库。格式变化时保留原文。
        const line = summary.firstChild;
        if (!line || line.nodeType !== Node.TEXT_NODE) return;
        const parts = line.data.split("·").map(part => part.trim().match(/^(.+?)\s+(\d+)\s+(.+)$/));
        if (parts.length !== 3 || parts.some(part => !part)) return;
        const totals = element("dl", "build-inventory");
        for (const [, label, value, unit] of parts) {
            const metric = document.createElement("div");
            const amount = element("dd", "", value);
            if (label.endsWith("约")) amount.prepend(element("small", "", "约"));
            amount.append(element("small", "", unit));
            metric.append(element("dt", "", label.replace(/约$/, "")), amount);
            totals.append(metric);
        }
        if (line.nextSibling?.nodeName === "BR") line.nextSibling.remove();
        line.replaceWith(totals);
    }

    function layout() {
        const container = tab.querySelector(".best-build-container");
        if (!container || container.querySelector(".build-config")) return;
        const fields = container.querySelector("#bestbuild-bow-types-row");
        const mode = container.querySelector("#best-build-transmutation-mode")?.closest("label")?.parentElement;
        const actions = container.querySelector(".best-build-actions");
        const intro = container.querySelector(".best-build-intro");
        const results = container.querySelector("#best-build-results-area");
        if (!fields || !mode || !actions || !intro || !results) return;

        const config = element("div", "build-config");
        const criteria = element("section", "build-criteria");
        const heading = element("div", "build-heading");
        heading.append(element("h3", "", "搜索条件"));
        const advanced = actions.querySelector("button:not(.best-build-start-btn)");
        if (advanced) {
            advanced.classList.replace("primary-btn", "secondary-btn");
            heading.append(advanced);
        }
        const limits = fields.nextElementSibling;
        const bowLabel = fields.querySelector("#bestbuild-bow-types-checks > span");
        if (bowLabel) bowLabel.textContent = "弓箭套装（可多选）";
        const ignore = fields.querySelector("#ignore-available-classes-checkbox")?.closest("label");
        if (ignore) fields.querySelector("#max-need-chengyin-select")?.closest("label")?.after(ignore);
        criteria.append(heading, fields);
        if (limits && limits !== mode && limits !== results) {
            limits.classList.add("build-limits");
            criteria.append(limits);
        }

        mode.classList.add("build-mode");
        const summary = mode.querySelector(":scope > div");
        if (summary) inventory(summary);
        const planning = element("section", "build-planning");
        planning.append(element("h3", "", "转律规划"), mode, actions);
        intro.replaceChildren(element("p", "", "需承音装备按传律培养至上限模拟，已承音装备沿用录入值。定音按满值模拟。等效装备优先选高等级，同级优先免转律。最多保留 20 套，同分时优先少承音、少转律。"));
        actions.prepend(intro);
        config.append(criteria, planning);
        results.before(config);
        function labelNavigation() {
            results.querySelector("#prev-build-btn")?.setAttribute("aria-label", "上一套方案");
            results.querySelector("#next-build-btn")?.setAttribute("aria-label", "下一套方案");
        }
        labelNavigation();
        // 搜索过程中保持进度条和取消入口可见。切换同组方案时保留当前滚动位置。
        new MutationObserver(changes => {
            if (!tab.classList.contains("active") || !results.firstElementChild) return;
            if (!changes.some(change => change.target === results)) {
                if (changes.some(change => change.target.classList?.contains("best-build-summary"))) labelNavigation();
                return;
            }
            labelNavigation();
            const hasBuild = results.querySelector(".best-build-equips");
            results.scrollIntoView({ block: hasBuild ? "start" : "nearest" });
        }).observe(results, { childList: true, subtree: true });
    }

    new MutationObserver(layout).observe(tab, { childList: true });
    layout();
})();
