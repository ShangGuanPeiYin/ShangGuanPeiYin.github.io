// Run in a fresh offline Chrome profile with playwright-core on NODE_PATH.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {prepare} from '../dae/fixture.mjs';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const site = fileURLToPath(new URL('../../static/tools/yysls-tiaolv/', import.meta.url));
globalThis.window = globalThis;
await import('../../static/tools/yysls-tiaolv/assets/js/equipment-schema.js');
await import('../../static/tools/yysls-tiaolv/assets/engines/dae/tables.js');
await import('../../static/tools/yysls-tiaolv/assets/engines/dae/model.js');
await import('../../static/tools/yysls-tiaolv/assets/engines/dae/config.js');
const {classes,metadata} = DaeConfig;
const name = '鸣金霆';
const version = metadata.classTableVersions[name].find(v=>v.default).key;
const ref = JSON.parse(fs.readFileSync(new URL('../dae/expected.json',import.meta.url),'utf8'))[[name,version,0].join('/')];
const slots = {weapon1:'1',weapon2:'1',ring:'3',pendant:'4',head:'5',chest:'6',legs:'7',hands:'8'};
const base = {setType:classes.DEFAULT_SETS[name],bowType:'crit',flowVersion:version,xinfa:ref.xinfa};
const inventory = Object.entries(prepare(0,name).equippedItems).map(([slot,item])=>{
    base[slot] = item.id;
    return {...item,slotId:slots[slot],name:'测试'+slot,weaponTypeId:slot.startsWith('weapon')?'2':undefined};
});
const schemes = Object.fromEntries([
    ['旧本系','鸣金'],['旧通用','通用'],['旧跨系','裂石'],['旧空值',undefined],['未选过',undefined],['无效','未知']
].map(([key,armory])=>[key,{...base,name:key,armory}]));
const initial = {currentClass:name,currentArmory:'破竹',loadouts:{[name]:{currentSchemeId:'旧空值',schemes}}};
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
try {
    const page = await browser.newPage({serviceWorkers:'block',locale:'zh-CN',viewport:{width:1440,height:970}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>{
        if (d.type()==='prompt' && d.message().includes('方案名称')) return d.accept('新方案');
        errors.push(d.message());
        return d.dismiss();
    });
    page.setDefaultTimeout(15000);
    await page.route('**/*',route=>{
        const u = new URL(route.request().url());
        const file = path.resolve(site,'.'+decodeURIComponent(u.pathname));
        if (u.origin!=='http://localhost' || !file.startsWith(site) ||
            !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.abort();
        return route.fulfill({path:file});
    });
    await page.addInitScript(({initial,inventory})=>{
        if (localStorage.last_selected_account) return;
        localStorage.last_selected_account='武库测试';
        localStorage.game_account_list='["武库测试"]';
        localStorage.game_sim_data_武库测试=JSON.stringify(initial);
        localStorage.game_equip_data_武库测试=JSON.stringify(inventory);
    },{initial,inventory});
    await page.goto('http://localhost/index.html');
    const select = (field,value)=>page.selectOption('#'+field+'-select',value,{force:true});
    const armory = page.locator('#armory-select');
    const warning = page.locator('#armory-warning');
    const rate = ()=>page.locator('#graduation-rate-display').textContent();
    const saved = ()=>page.evaluate(()=>JSON.parse(localStorage.game_sim_data_武库测试));
    const original = await page.evaluate(()=>localStorage.game_equip_data_武库测试);
    const check = async (school, manual)=>{
        const active=manual || school.slice(0,2);
        assert.equal(await page.inputValue('#class-select'),school);
        assert.equal(await armory.inputValue(),manual || '通用');
        assert.equal(await page.evaluate(()=>AppState.currentArmory),active);
        assert.equal(await warning.isVisible(),!!manual);
        if (manual) {
            assert.ok((await warning.innerText()).includes(manual));
        } else {
            const caption=await armory.locator('option:checked').textContent();
            assert.ok(caption.includes('跟随') && caption.includes(active),caption);
        }
        if (school===name) {
            const {score,g1}=await page.evaluate(()=>{
                const {classSelect,bowSelect,setSelect}=UIManager.dom;
                const {equippedItems,currentXinfaLoadout}=AppState;
                const score=GradModal.calculateBuildRate(equippedItems,classSelect.value,bowSelect.value,
                    setSelect.value,currentXinfaLoadout,false).rate;
                const options=Calculator._panelOptions(equippedItems,classSelect.value,bowSelect.value,
                    currentXinfaLoadout,setSelect.value,false,false);
                const book=YYSLSCalculation.exportClassInputData(options);
                return {score,g1:book.values[book.fields.indexOf('G1')]};
            });
            assert.equal(g1,active);
            assert.equal(await rate(),score.toFixed(2)+'%');
            if (!manual) assert.equal(score,ref.graduationRate);
        }
    };
    const choose = async value=>{
        const menu = page.locator('.calc-settings');
        if (!await menu.evaluate(e=>e.open)) await menu.locator('summary').click();
        await page.locator('[data-tiaolv-select-for="armory-select"]').click();
        await page.locator('#tiaolv-select-list-armory-select [data-tiaolv-option-value="'+value+'"]').click();
        if (await menu.evaluate(e=>e.open)) await menu.locator('summary').click();
    };
    // A legacy root override is for the last active loadout only.
    await check(name,'破竹');
    await select('class','裂石威');
    await check('裂石威');
    await select('flow-version','4.1');
    await check('裂石威');
    await choose('牵丝');
    await select('flow-version','5');
    await check('裂石威','牵丝');
    await choose('裂石');
    await check('裂石威');
    await select('class',name);
    await check(name,'破竹');
    await select('scheme','未选过');
    await check(name);
    for (const school of classes.CLASSES) {
        await select('class',school);
        await check(school);
    }
    await select('class',name);
    for (const key of ['无效','旧通用','旧本系','旧跨系']) {
        await select('scheme',key);
        await check(name,key==='旧跨系'?'裂石':null);
    }
    const foreign = await rate();
    assert.notEqual(foreign,ref.graduationRate.toFixed(2)+'%');
    await page.click('#follow-armory');
    await check(name);
    assert.equal((await saved()).loadouts[name].schemes.旧跨系.armory,'通用');
    await page.reload();
    await check(name);
    const key = await page.evaluate(()=>GradModal.getBestBuildCacheKey());
    await choose('裂石');
    await check(name,'裂石');
    assert.equal(await rate(),foreign);
    assert.notEqual(await page.evaluate(()=>GradModal.getBestBuildCacheKey()),key);
    await page.reload();
    await check(name,'裂石');
    await page.click('#new-scheme-btn');
    await check(name);
    assert.equal((await saved()).loadouts[name].schemes.旧跨系.armory,'裂石');
    await select('scheme','旧跨系');
    await page.reload();
    assert.equal(await page.inputValue('#scheme-select'),'旧跨系');
    await check(name,'裂石');
    await select('class','牵丝玉');
    await check('牵丝玉');
    await select('class',name);
    await check(name,'裂石');
    await choose('通用');
    await page.reload();
    await check(name);
    assert.equal(await page.evaluate(()=>localStorage.game_equip_data_武库测试),original);
    assert.deepEqual(errors,[]);
    console.log('PASS automatic armory, manual overrides, old loadouts, scheme copy, refresh and inventory');
} finally {
    await browser.close();
}
