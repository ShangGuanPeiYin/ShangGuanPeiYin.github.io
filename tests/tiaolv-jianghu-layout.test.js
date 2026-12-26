const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "../static/tools/yysls-tiaolv");
const page = fs.readFileSync(path.join(root, "index.html"), "utf8")
    .replace("<head>", `<head><base href="${pathToFileURL(root)}/">`)
    .replace(/<script src="https:[^"]+"><\/script>/g, "")
    .replace("<body class=\"jianghu\">", `<body class="jianghu">
        <script>
            localStorage.setItem("game_account_list", '["测试"]');
            localStorage.setItem("last_selected_account", "测试");
            const stat = { type: "精准率", value: 10.1, isPercent: true };
            const items = Array.from({length:128}, (_, i) => ({
                id: i+1, name: "测试环"+i, slotId: "3", slotName: "环", level: i ? 115 : 96,
                ...(i ? {} : { isTransmutable: false }),
                mainStat: {type:"最大外功攻击",value:120},
                subStats: [stat,stat,stat,stat], availableClasses: [], flowType: "不限制"
            }));
            localStorage.setItem("game_equip_data_测试", JSON.stringify(items));
        </script>`)
    .replace("</body>", `<script>
        window.addEventListener("load", async () => {
            const el = s => document.querySelector(s);
            const grid = el("#equipment-grid");
            const filters = el("#filter-container");
            const slots = el(".sim-slots-grid");
            const before = slots.getBoundingClientRect().top;
            const cards = [...grid.querySelectorAll(".equip-card")];
            const result = {
                total: cards.length,
                filterWidth: Math.min(...Array.from(filters.children, button => button.offsetWidth)),
                filterHeight: filters.firstElementChild.offsetHeight,
                filterOverflow: filters.scrollWidth - filters.clientWidth,
                visible: cards.filter(c => c.getBoundingClientRect().bottom <= innerHeight).length,
                slots: [...slots.children].filter(s => s.offsetHeight > 0).length,
                stats: el(".attributes-scroll").offsetHeight,
                button: el(".optimize").getBoundingClientRect().bottom,
                overflow: document.documentElement.scrollWidth > innerWidth
            };
            grid.scrollTop = grid.scrollHeight;
            result.fixed = grid.scrollTop > 0 && slots.getBoundingClientRect().top === before;
            el("#toggle-panel").click();
            result.expanded = el(".attributes-scroll").offsetHeight > 0 && grid.offsetWidth === 0;
            el("#library-nav").click();
            result.restored = grid.offsetWidth > 0 && grid.scrollTop === 0;
            result.engine = window.YYSLSCalculation.engineId;
            result.time = el("#xinli-hint").textContent === "更新时间：" + el("#xinli-hint").dataset.siteUpdateTime;
            grid.scrollTop = 360;
            result.views = [];
            for (const id of ["best-build", "transmutation", "manual", "stat-priority", "cultivation", "compare"]) {
                const tab = el('.workspace-nav [data-analysis="' + id + '"]') || el('.grad-tab[data-tab="' + id + '"]');
                tab.click();
                await new Promise(resolve => setTimeout(resolve, 40));
                const pane = el("#tab-" + id);
                const content = el(".grad-tab-content");
                const current = el('.workspace-nav [aria-current="page"]').dataset.analysis;
                const expected = ["best-build", "transmutation"].includes(id) ? id : "manual";
                if (pane.offsetWidth && grid.offsetWidth === 0 && slots.offsetWidth > 0 &&
                        current === expected && !el(".modal:not(.hidden)") &&
                        content.scrollWidth <= content.clientWidth + 1) result.views.push(id);
            }
            el("#library-nav").click();
            result.keptScroll = grid.offsetWidth > 0 && grid.scrollTop === 360;
            el('header [aria-label="关于本工具"]').click();
            result.about = el("#author-info-modal .modal-body").innerText;
            el("#author-info-modal button").click();
            result.closed = !el("#author-info-modal");
            handleEditEquip(1);
            await new Promise(resolve => setTimeout(resolve, 40));
            const radio = el('.zhuanlv-slot-radio[data-index="0"]');
            result.allLevels = !el("#is-transmutable") && el("#level-select").value === "96"
                && !!radio?.offsetWidth && !radio.disabled;
            radio?.click();
            result.targets = !!el("#zhuanlv-target-list")?.offsetWidth;
            UIManager.closeModal();
            result.cancelled = !TiaolvLocalCustomizations.getZhuanlvForEquip(1);
            parent.document.body.dataset.layoutProbe = JSON.stringify(result);
        });
    </script></body>`);

function probe(width, height) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tiaolv-layout-"));
    try {
        const file = path.join(tmp, "index.html");
        // Chrome reserves platform-dependent window chrome. Set the actual viewport in a frame.
        const srcdoc = page.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
        fs.writeFileSync(file, `<!doctype html><body><iframe width="${width}" height="${height}" srcdoc="${srcdoc}"></iframe></body>`);
        const dom = execFileSync("google-chrome-stable", [
            "--headless=new", "--no-sandbox", "--disable-gpu", "--dump-dom",
            "--user-data-dir=" + path.join(tmp, "profile"), "--virtual-time-budget=2500",
            `--window-size=${width},${height}`, pathToFileURL(file).href
        ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000, maxBuffer: 8 * 1024 ** 2 });
        const match = dom.match(/data-layout-probe="([^"]*)"/);
        assert.ok(match, "the real tool should render the inventory");
        return JSON.parse(match[1].replace(/&quot;/g, '"'));
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

for (const [width, height, visible] of [[1536, 1024, 12], [1280, 720, 8], [390, 844, 2]]) {
    test(`keeps eight slots visible when scrolling 128 equipment cards at ${width}x${height}`, () => {
        const result = probe(width, height);
        assert.equal(result.total, 128);
        assert.equal(result.engine, "dae");
        assert.equal(result.time, true);
        assert.ok(result.filterHeight >= (width > 900 ? 48 : 44));
        assert.ok(result.filterWidth >= 44);
        if (width > 900) assert.equal(result.filterOverflow, 0);
        assert.equal(result.slots, 8);
        assert.ok(result.visible >= visible, JSON.stringify(result));
        assert.equal(result.fixed, true);
        assert.equal(result.overflow, false);
        assert.equal(result.restored, true);
        assert.deepEqual(result.views, ["best-build", "transmutation", "manual", "stat-priority", "cultivation", "compare"]);
        assert.equal(result.keptScroll, true);
        assert.match(result.about, /装备.*毕业率.*转律/);
        assert.equal(result.closed, true);
        assert.equal(result.allLevels, true);
        assert.equal(result.targets, true);
        assert.equal(result.cancelled, true);
        if (width > 900) {
            assert.ok(result.stats > 0);
            assert.ok(result.button > 0 && result.button <= height);
        } else {
            assert.equal(result.expanded, true);
        }
    });
}
