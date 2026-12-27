// Run with playwright-core on NODE_PATH and a local Chrome. All account data stays in a fresh context.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {prepare} from '../dae/fixture.mjs';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const site = fileURLToPath(new URL('../../static/tools/yysls-tiaolv/', import.meta.url));
globalThis.window = globalThis;
await import('../../static/tools/yysls-tiaolv/assets/engines/dae/tables.js');
await import('../../static/tools/yysls-tiaolv/assets/engines/dae/model.js');
const items = Object.entries(prepare(0,'鸣金霆').equippedItems)
    .map(([slot, item], i) => [slot, {...item, id:i + 1, name:'面板测试' + i}]);
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
try {
    const page = await browser.newPage({viewport:{width:1366, height:768}, serviceWorkers:'block'});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('dialog', dialog => { errors.push(dialog.message()); return dialog.dismiss(); });
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        const file = path.resolve(site, '.' + decodeURIComponent(url.pathname));
        if (url.origin !== 'http://localhost' || !file.startsWith(site) ||
            !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.abort();
        return route.fulfill({path:file});
    });
    await page.addInitScript(items => {
        if (localStorage.last_selected_account) return;
        localStorage.game_account_list = '["面板"]';
        localStorage.last_selected_account = '面板';
        localStorage.game_equip_data_面板 = JSON.stringify(items.map(([, item]) => item));
        const scheme = Object.fromEntries(items.map(([slot, item]) => [slot, item.id]));
        localStorage.game_sim_data_面板 = JSON.stringify({currentClass:'鸣金霆', loadouts:{
            鸣金霆:{currentSchemeId:'默认', schemes:{默认:{name:'默认方案', ...scheme}}}
        }});
    }, items);
    const view = page.locator('#view-attributes');
    const sheet = page.locator('#attribute-sheet');
    const dock = sheet.locator('#dock-attributes');
    const panel = page.locator('#character-panel');
    const resize = (width,height) => page.setViewportSize({width,height});
    const closed = () => page.locator('#character-panel #download-filled-excel-btn').waitFor({state:'attached'});
    const values = scope => scope.locator('.stat-row-display').allTextContents();
    const inventory = () => page.evaluate(() => localStorage.game_equip_data_面板);
    const example = () => page.evaluate(() => UIManager.renderStats(Object.freeze({
        最小外功攻击:2720.4, 最大外功攻击:6030.2, 最小鸣金攻击:87.7, 最大鸣金攻击:0,
        最小裂石攻击:613, 最大裂石攻击:1227, 最小无相攻击:92.4, 最大无相攻击:118.8,
        实际精准率:100, 精准率溢出:6.1, 实际会心率:51.29, 实际会意率:25.11,
        直接会心率:9.2, 会心伤害加成:54, 会意伤害加成:35, 外功穿透:66.5,
        劲:456.34999999999997, 势:468.95, 最终生效擦伤率:0, 最终生效普伤率:23.605
    }), '飞隼'));
    await page.goto('http://localhost/index.html');
    await panel.locator('.role-primary').waitFor();
    const original = await inventory();
    assert.equal(await panel.locator('.role-rates .rate-white').count(), 3);
    const comparison = await page.evaluate(() => {
        const options = {className:'鸣金霆', equippedItems:AppState.equippedItems};
        const {panel, raw} = DaePanel.calculate(options, DaeConfig.context(options));
        const before = JSON.stringify(panel);
        Object.freeze(panel);
        UIManager.renderStats(panel, '飞隼');
        const analysis = document.createElement('div');
        analysis.innerHTML = GradModal.renderPanelStats(panel, '飞隼', '鸣金霆');
        const manual = document.createElement('div');
        manual.innerHTML = GradModal.renderPanelStats({...panel, 实际精准率:panel.实际精准率 - 1}, '飞隼', '鸣金霆', panel);
        return {
            before, after: JSON.stringify(panel), copied:DaePanel.whiteRates({...panel}) ?? null,
            expected:['精准率','会心率','会意率'].map(key => '(' + (Math.round(raw[key]*100*100)/100).toFixed(2) + '%)'),
            analysis: Array.from(analysis.querySelectorAll('.rate-white'), node => node.textContent),
            manual: Array.from(manual.querySelectorAll('.rate-white'), node => node.textContent)
        };
    });
    assert.equal(comparison.before, comparison.after);
    assert.equal(comparison.copied, null);
    assert.deepEqual(comparison.analysis, comparison.expected);
    assert.deepEqual(comparison.manual, comparison.expected.slice(1));
    assert.deepEqual(await panel.locator('.role-rates .rate-white').allTextContents(), comparison.expected);
    await example();
    assert.deepEqual(await panel.locator('.role-rates .stat-val').allTextContents(), ['100.00%','51.29%','25.11%']);
    assert.equal(await panel.locator('.rate-white').count(), 0);
    assert.match(await panel.innerText(), /溢出6.1%白值/);
    await view.click();
    assert.match(await sheet.innerText(), /2720\.4~6030\.2/);
    assert.match(await sheet.innerText(), /87\.7~0/);
    const rows = await values(sheet);
    for (const expected of ['劲456.4','势469','外功穿透66.5','裂石攻击613~1227','直接会心率9.2%',
        '直接会意率0.0%','会心伤害加成54.0%','最终生效擦伤率0.00%','最终生效普伤率23.61%']) {
        assert.ok(rows.includes(expected), expected);
    }
    await sheet.locator('.role-empty summary').click();
    assert.match(await sheet.locator('.role-empty').innerText(), /最小破竹攻击\s*0/);
    assert.equal(await sheet.locator('.role-sections').evaluate(el => getComputedStyle(el).columnCount), '2');
    assert.deepEqual(await values(sheet), await values(panel));
    await page.evaluate(() => updateStats());
    await page.waitForFunction(() => !document.querySelector('#attribute-sheet .role-outer').textContent.includes('2720.4'));
    assert.deepEqual(await values(sheet), await values(panel));
    await page.keyboard.press('Escape');
    await closed();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'view-attributes');

    await resize(1920,1080);
    await page.waitForSelector('.attributes-docked #character-panel .role-effects');
    await resize(1280,720);
    await page.waitForSelector('.attributes-docked', {state:'detached'});
    await view.click();
    await dock.click();
    await closed();
    await page.reload();
    await page.waitForSelector('.attributes-docked #character-panel .role-effects');
    const right = await panel.boundingBox();
    const grid = await page.locator('#main-content').boundingBox();
    assert.ok(grid.x + grid.width <= right.x + 1 && right.height > 600 && right.x + right.width <= 1280);
    await resize(1366,768);
    const labels = page.locator('#equipment-grid .equip-card .worn-label');
    await labels.first().waitFor();
    assert.ok(await labels.evaluateAll(nodes => nodes.every(label =>
        label.getBoundingClientRect().bottom <= label.closest('.equip-card').getBoundingClientRect().bottom
    )));

    for (const [width,height] of [[390,844],[320,640]]) {
        await resize(width,height);
        await page.waitForSelector('.attributes-docked', {state:'detached'});
        await example();
        await view.click();
        assert.equal(await dock.isVisible(), false);
        assert.equal(await sheet.locator('.role-sections').evaluate(el => getComputedStyle(el).columnCount), '1');
        assert.ok(await sheet.locator('.sheet-body').evaluate(el => el.scrollWidth <= el.clientWidth));
        assert.match(await sheet.innerText(), /溢出6.1%白值/);
        if (width === 390) {
            await page.evaluate(() => updateStats());
            const [file] = await Promise.all([page.waitForEvent('download'), sheet.locator('#download-filled-excel-btn').click()]);
            assert.match(file.suggestedFilename(), /\.xlsx$/i);
            assert.equal(await file.failure(), null);
        }
        await sheet.locator('.close-attributes').click();
        await closed();
    }
    await resize(1366,768);
    await page.waitForSelector('.attributes-docked');
    await view.click();
    await dock.click();
    await closed();
    assert.equal(await page.locator('.attributes-docked').count(), 0);
    assert.equal(await page.locator('#download-filled-excel-btn').count(), 1);
    assert.equal(await inventory(), original);
    assert.deepEqual(errors, []);
    console.log('PASS character panel: values, refresh, docking, mobile, export and inventory');
} finally {
    await browser.close();
}
