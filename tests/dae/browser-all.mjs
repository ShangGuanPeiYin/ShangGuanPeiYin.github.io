// Run node tests/dae/browser-all.mjs with playwright-core on NODE_PATH, Chrome and Python 3.
// CHROME_PATH and PYTHON may point to explicit binaries. Never attach to an existing profile.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {prepare, variants} from './fixture.mjs';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const site = path.join(root, 'static/tools/yysls-tiaolv');
const out = path.join(root, 'logs/tiaolv-windows/dae-browser-' + new Date().toISOString().replace(/[:.]/g,'-'));
fs.mkdirSync(out, {recursive:true});
console.log('Artifacts:', out);
const expected = JSON.parse(fs.readFileSync(new URL('expected.json',import.meta.url),'utf8'));
globalThis.window = globalThis;
for (const file of ['js/equipment-schema','engines/dae/tables','engines/dae/model',
    'engines/dae/config','engines/dae/panel','engines/dae/fast-engine','engines/dae/damage','js/engine-runtime-adapter']) {
    await import(new URL('../../static/tools/yysls-tiaolv/assets/'+file+'.js',import.meta.url));
}
const {classes, metadata} = DaeConfig;
const tables = metadata.classTableVersions;
const equipment = [], loadouts = {}, outfits = {};
const slots = {weapon1:'1',weapon2:'1',ring:'3',pendant:'4',head:'5',chest:'6',legs:'7',hands:'8'};

// Each version has its own saved scheme because default xinfa can differ by version.
for (const name of classes.CLASSES) {
    const equip = outfits[name] = prepare(0,name).equippedItems;
    const ids = {};
    for (const [slot,item] of Object.entries(equip)) {
        ids[slot] = item.id = equipment.length+1;
        item.slotId = slots[slot];
        item.name = name+slot;
        if (slot.startsWith('weapon')) item.weaponTypeId = classes.WEAPON_RULES[name][Number(slot.at(-1))-1];
        equipment.push(item);
    }
    const schemes = {};
    for (const {key} of tables[name]) {
        schemes[key] = {...ids, name:key, flowVersion:key, bowType:'crit',
            setType:classes.DEFAULT_SETS[name], xinfa:expected[[name,key,0].join('/')].xinfa};
    }
    loadouts[name] = {currentSchemeId:tables[name].find(v=>v.default).key, schemes};
}

const browser = await chromium.launch({
    headless:true, ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'}),
    args:['--disable-background-networking'], downloadsPath:out
});
const errors = [], books = [];
let checked = 0;
try {
    const page = await browser.newPage({serviceWorkers:'block', locale:'zh-CN', acceptDownloads:true,
        viewport:{width:1440,height:950}});
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => { errors.push(dialog.message()); return dialog.dismiss(); });
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost') return route.abort();
        const file = path.resolve(site, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
        if (!file.startsWith(site+path.sep) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.abort();
        return route.fulfill({path:file});
    });
    await page.addInitScript(({equipment,loadouts})=>{
        const name='DAE';
        localStorage.game_account_list=JSON.stringify([name]);
        localStorage.last_selected_account=name;
        localStorage['game_sim_data_'+name]=JSON.stringify({currentClass:Object.keys(loadouts)[0],loadouts});
        localStorage['game_equip_data_'+name]=JSON.stringify(equipment);
    }, {equipment,loadouts});
    await page.goto('http://localhost/');
    assert.equal(await page.evaluate(()=>window.YYSLSCalculation.engineId),'dae');
    const select = (selector, value) => page.selectOption(selector, value, {force:true});
    for (const name of classes.CLASSES) {
        await select('#class-select',name);
        const keys = await page.locator('#flow-version-select option').evaluateAll(list=>list.map(item=>item.value));
        assert.deepEqual(keys, tables[name].map(v=>v.key),name);
        for (const {key} of tables[name]) {
            await select('#scheme-select',key);
            assert.equal(await page.inputValue('#flow-version-select'),key,name+' restored version');
            await select('#flow-version-select',key);
            // Change bows without changing gear or talents, then export the last selection.
            for (const i of [0,4,5]) {
                const test = [name,key,i].join('/');
                const bow = variants[i].bow;
                await select('#bow-select',bow);
                const display = await page.evaluate(()=>{
                    const text = id => document.getElementById(id).textContent.trim();
                    return [text('graduation-rate-display'),text('total-damage-display'),text('rdps-display')];
                });
                const ref = expected[test];
                const integer = n => Math.round(n).toLocaleString('zh-CN');
                assert.deepEqual(display, [(Math.round(ref.graduationRate*100)/100).toFixed(2)+'%',
                    integer(ref.dps), integer(ref.rdps)],test+' '+bow);
                checked++;
            }
            const bow = await page.inputValue('#bow-select');
            const {workbookName,cells,values} = YYSLSCalculation.exportClassInputData({
                className:name,flowVersion:key,bow,equippedItems:outfits[name],xinfa:expected[[name,key,0].join('/')].xinfa
            });
            const [download,response] = await Promise.all([
                page.waitForEvent('download'),
                page.waitForResponse(r=>r.url().endsWith('.xlsx')),
                page.click('#download-filled-excel-btn')
            ]);
            assert.equal(response.status(),200);
            assert.equal(decodeURIComponent(new URL(response.url()).pathname),'/excels/dae/'+workbookName);
            const file = path.join(out,name+'-'+key+'.xlsx');
            await download.saveAs(file);
            books.push({file, cells, values});
            console.log(name,key,'OK',cells.length,'cells');
        }
    }
    assert.deepEqual(errors,[]);
} catch (err) {
    if (errors.length) console.error(errors);
    throw err;
} finally {
    await browser.close();
}

// Use an independent ZIP and XML reader. Check cell contents, not just the download event.
const report = path.join(out,'workbooks.json');
fs.writeFileSync(report,JSON.stringify(books,null,2));
const python = process.env.PYTHON || (process.platform==='win32'?'python':'python3');
execFileSync(python,['-X','utf8','-c',`
import json, sys, zipfile, posixpath
from xml.etree import ElementTree as ET
ns = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
for book in json.load(open(sys.argv[1], encoding='utf8')):
    with zipfile.ZipFile(book['file']) as z:
        assert z.testzip() is None, book['file']
        wb = ET.fromstring(z.read('xl/workbook.xml'))
        assert wb.find('{*}calcPr').get('fullCalcOnLoad') == '1'
        rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        refs = {r.get('Id'):posixpath.normpath(posixpath.join('xl',r.get('Target'))).lstrip('/') for r in rels}
        paths = {s.get('name'):refs[s.get(ns+'id')] for s in wb.findall('.//{*}sheet')}
        parsed = {}
        assert len(book['cells']) == len(book['values']) > 0
        for address, expected in zip(book['cells'],book['values']):
            sheet, cell = address.rsplit('!',1)
            if sheet not in parsed:
                xml = ET.fromstring(z.read(paths[sheet]))
                parsed[sheet] = {c.get('r'):c for c in xml.iterfind('.//{*}c')}
            node = parsed[sheet][cell]
            value = node.findtext('{*}is/{*}t') if node.get('t') == 'inlineStr' else float(node.findtext('{*}v'))
            assert value == expected, (book['file'],address,value,expected)
`,report],{stdio:'inherit',windowsHide:true});
console.log('DAE', metadata.version, classes.CLASSES.length,'schools,',checked,'UI cases,',books.length,'verified XLSX files');
