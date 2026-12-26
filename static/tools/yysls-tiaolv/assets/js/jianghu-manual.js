// 复用试算器生成的表单节点，保留原来的监听器、内容和显示状态。
(() => {
    "use strict";

    const tab = document.querySelector(".jianghu #graduation-modal #tab-manual");
    if (!tab) return;

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function groupPanel(editor) {
        const fields = [...editor.querySelectorAll(".grad-manual-input")];
        if (!fields.length) return;

        const layout = element("div", "manual-layout");
        const attacks = element("table", "manual-attacks");
        const rates = element("section", "manual-rates");
        const bonuses = element("section", "manual-bonuses");
        rates.append(element("h4", "", "三率"));
        bonuses.append(element("h4", "", "武学与增伤"));
        attacks.createCaption().textContent = "攻击与穿透";
        const header = attacks.createTHead().insertRow();
        for (const title of ["属性", "最小攻击", "最大攻击", "穿透"]) {
            const heading = element("th", "", title);
            heading.scope = "col";
            header.append(heading);
        }
        const body = attacks.createTBody();
        const rows = new Map();
        fields.forEach((input, index) => {
            const field = input.parentElement;
            const label = field.querySelector("label");
            const key = input.dataset.key;
            input.id ||= "manual-panel-field-" + index;
            label.htmlFor = input.id;
            field.classList.add("manual-field");
            const match = key.match(/^(最小|最大)(.+)攻击$|^(.+)穿透$/);
            if (!match) {
                const section = /^(精准率|会心率|会意率)$/.test(key) ? rates : bonuses;
                section.append(field);
                return;
            }

            // 保留原标签供修正项列表读取。列标题和行标题共同标明输入项。
            const type = match[2] || match[3];
            if (!rows.has(type)) {
                const row = body.insertRow();
                const heading = element("th", "", type);
                heading.scope = "row";
                row.append(heading, element("td"), element("td"), element("td"));
                rows.set(type, row);
            }
            const column = match[1] === "最小" ? 1 : match[1] === "最大" ? 2 : 3;
            rows.get(type).cells[column].append(field);
        });
        layout.append(attacks, rates, bonuses);
        editor.classList.add("manual-editor");
        editor.replaceChildren(layout);
    }

    function labelRows(list) {
        list.querySelectorAll(".grad-manual-stat-count-row").forEach(row => {
            const name = row.dataset.stat;
            row.querySelector("input").setAttribute("aria-label", name + "数量");
            row.querySelector(".grad-manual-stat-minus").setAttribute("aria-label", "减少" + name);
            row.querySelector(".grad-manual-stat-plus").setAttribute("aria-label", "增加" + name);
            row.querySelector(".grad-manual-stat-remove")?.setAttribute("aria-label", "删除" + name);
        });
        list.querySelectorAll(".grad-manual-stat-correction-row-value").forEach(input => {
            input.setAttribute("aria-label", input.dataset.stat + "修正值");
        });
    }

    function organize() {
        const controls = tab.querySelector("#grad-manual-stat-count-controls");
        if (!controls || controls.querySelector(".manual-toolbar")) return;
        const editor = controls.nextElementSibling;
        const toolbar = controls.firstElementChild;
        const result = controls.querySelector("#grad-manual-result").parentElement;
        const categories = controls.querySelector("#grad-manual-stat-category-panels");
        const totals = controls.querySelector("#grad-manual-stat-count-message").parentElement;
        toolbar.classList.add("manual-toolbar");
        result.classList.add("manual-result");
        result.setAttribute("aria-live", "polite");
        toolbar.append(result);
        totals.classList.add("manual-totals");
        categories.before(totals);
        groupPanel(editor);

        const names = {
            "preset-select": "词条组合",
            "select": "其他词条",
            "add-count": "添加数量",
            "correction-select": "修正项",
            "correction-value": "修正值"
        };
        for (const [suffix, name] of Object.entries(names)) {
            controls.querySelector("#grad-manual-stat-" + suffix).setAttribute("aria-label", name);
        }
        // 每次加减词条或修改修正值，原工具都会重新生成对应列表。
        const lists = controls.querySelectorAll("#grad-manual-stat-category-panels, #grad-manual-stat-count-list, #grad-manual-stat-correction-list");
        const observer = new MutationObserver(records => records.forEach(record => labelRows(record.target)));
        lists.forEach(list => {
            labelRows(list);
            observer.observe(list, { childList: true });
        });
    }

    new MutationObserver(organize).observe(tab, { childList: true });
    organize();
})();
