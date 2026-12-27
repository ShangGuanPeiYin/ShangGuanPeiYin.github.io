// Run with playwright-core on NODE_PATH and Chrome installed. Use an isolated local inventory.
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
const {weapon1, weapon2, ring} = prepare(0, '鸣金霆').equippedItems;
const equipment = [weapon1, weapon2, weapon1].map((item, index) => ({
    ...item, id:index + 1, name:'测试枪' + (index + 1), slotId:'1', weaponTypeId:'2'
}));
equipment.push({...ring, id:4, slotId:'3', name:'测试环'});
equipment.push({...prepare(0, '鸣金虹').equippedItems.weapon1, id:5, slotId:'1', weaponTypeId:'1', name:'测试剑'});
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
try {
    const page = await browser.newPage({viewport:{width:1440,height:950}, serviceWorkers:'block'});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => { errors.push(dialog.message()); return dialog.dismiss(); });
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        const file = path.resolve(site, '.' + decodeURIComponent(url.pathname));
        if (url.origin !== 'http://localhost' || !file.startsWith(site) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.abort();
        return route.fulfill({path:file});
    });
    await page.addInitScript(equipment => {
        if (localStorage.last_selected_account) return;
        localStorage.game_account_list = '["双枪"]';
        localStorage.last_selected_account = '双枪';
        localStorage.game_equip_data_双枪 = JSON.stringify(equipment);
        localStorage.game_sim_data_双枪 = JSON.stringify({currentClass:'鸣金霆', loadouts:{
            鸣金霆:{currentSchemeId:'默认', schemes:{默认:{name:'默认方案', weapon1:1, ring:4}}}
        }});
    }, equipment);
    await page.goto('http://localhost/index.html');
    const filter = page.locator('#filter-container .filter-btn');
    const gun = filter.filter({hasText:/^枪/});
    const wear = id => page.locator('[data-equip-id="' + id + '"] .equip-name').click();
    const slots = async (first, second) => {
        const ids = [first,second].filter(Boolean);
        assert.deepEqual(await page.locator('.sim-slot[data-slot-key^="weapon"]').evaluateAll(
            nodes => nodes.map(node => node.querySelector('b')?.textContent || null)
        ), [first,second].map(id => id && '测试枪'+id));
        assert.equal(await page.locator('#equipped-count').textContent(), (ids.length+1)+' / 8');
        const saved = await page.evaluate(() => JSON.parse(localStorage.game_sim_data_双枪).loadouts.鸣金霆.schemes.默认);
        assert.deepEqual([saved.weapon1, saved.weapon2 ?? null, saved.ring], [first,second,4]);
    };
    await slots(1,null);
    const damage = await page.locator('#total-damage-display').textContent();
    await gun.nth(1).click();
    await wear(2);
    await slots(1,2);
    assert.match(await page.locator('[data-slot-key="weapon2"] small').textContent(), /^枪 2/);
    assert.equal(await page.locator('.equip-card-equipped').count(), 2);
    assert.notEqual(await page.locator('#total-damage-display').textContent(), damage);
    assert.deepEqual(await gun.allTextContents(), ['枪 1','枪 2']);
    await wear(3);
    await slots(1,3);
    await wear(1); // Already in the other slot.
    await slots(1,3);
    await gun.first().click();
    await wear(2);
    await slots(2,3);
    await page.reload();
    await slots(2,3);
    await page.locator('.sim-slot[data-slot-key="weapon2"]').click();
    await slots(2,null);
    await wear(1);
    await slots(2,1);
    await page.locator('.sim-slot[data-slot-key="weapon1"]').click();
    await wear(3);
    await slots(3,1);
    await gun.nth(1).click();
    await page.locator('#add-btn').click();
    assert.equal(await page.inputValue('#weapon-type-select'), '2');
    await page.locator('#close-equip-modal').click();
    await page.selectOption('#class-select','鸣金虹',{force:true});
    assert.deepEqual(await gun.allTextContents(), ['枪']);
    await filter.filter({hasText:'全部'}).click();
    await wear(5);
    await wear(2);
    await wear(3);
    assert.deepEqual(await page.locator('.sim-slot[data-slot-key^="weapon"] b').allTextContents(), ['测试剑','测试枪3']);
    await gun.first().click();
    await page.selectOption('#class-select','鸣金霆',{force:true});
    await slots(3,1);
    assert.equal(await page.locator('#filter-container .active').count(),1);
    await page.locator('.sim-slot[data-slot-key="weapon1"]').click();
    await page.locator('.sim-slot[data-slot-key="weapon2"]').click();
    await gun.nth(1).click();
    await wear(2);
    await slots(null,2);
    assert.deepEqual(errors, []);
    console.log('Dual weapon slot selection, replacement, persistence and class changes passed.');
} finally {
    await browser.close();
}
