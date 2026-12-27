// Compare the app contract to a separate instance of the original calculator.
// With no source folder, check against the saved reference outputs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {prepare, variants} from './fixture.mjs';

const assets = new URL('../../static/tools/yysls-tiaolv/assets/', import.meta.url);
const json = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const fixture = new URL('expected.json', import.meta.url);
const source = process.argv[2];
const expected = source ? {} : json(fixture);
const manifest = json(new URL('engines/dae/manifest.json', assets));
globalThis.window = globalThis;
await import(new URL('js/engine-bootstrap.js',assets));
await import(new URL('js/equipment-schema.js',assets));
for (const name of ['tables','model','config','panel','damage']) await import(new URL('engines/dae/'+name+'.js',assets));
await import(new URL('js/engine-runtime-adapter.js',assets));
await import(new URL('js/best-build-algorithms.js',assets));
const runtime = window.YYSLSCalculation;
assert.equal(runtime.engineId, 'dae');
const {createSearchRate} = window.YYSLSBestBuildAlgorithms;
assert.equal(createSearchRate(runtime, 512), null);
const searchRate = createSearchRate(runtime, 513);
assert.equal(typeof searchRate, 'function');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const template = file => new URL('../excels/dae/'+file,assets);
const schools = Object.keys(DaeTables.versions).sort();
const tableCount = Object.values(DaeTables.versions).flat().length;
assert.equal(manifest.version,DaeTables.version);
assert.deepEqual([...runtime.config.classes.CLASSES].sort(),schools);
assert.deepEqual(Object.keys(runtime.metadata.classTableVersions).sort(),schools);
assert.deepEqual(variants.map(v=>v.bowId).filter(id=>id!=='none').sort(),DaeModel.BOWS.map(b=>b.id).sort());

function reference() {
    const world = vm.createContext({});
    const read = name => {
        const bytes = fs.readFileSync(join(source,name));
        assert.equal(hash(bytes), manifest.sha256[name],name);
        return bytes.toString();
    };
    const run = code => vm.runInContext(code,world);
    run('var window=globalThis, STATE={}, LOAN={};');
    for (const name of ['pzdata','pzdata-alt','pzfast','pzcalc','data']) run(read(name+'.js'));
    assert.equal(run('PZDATA.version'),manifest.version);
    assert.deepEqual(JSON.parse(run('JSON.stringify(PZDATA.versions)')),DaeTables.versions);
    // The upstream index can contain unrelated templates. Validate only the
    // workbooks actually selected by its school/version registry.
    const index = JSON.parse(read('index.js').split('=',2)[1].trim().replace(/;$/, ''));
    const files = new Set();
    for (const [school, versions] of Object.entries(DaeTables.versions)) {
        for (const version of versions) {
            const table = DaeTables.alternate[school]?.[version] || DaeTables.schools[school];
            const entry = index.find(item=>item.file===table.file);
            assert(entry,table.file+' missing from upstream template index');
            const encoded = read(entry.js).match(/b64:\s*"([^"]+)"/);
            assert(encoded,entry.js);
            assert.equal(hash(gunzipSync(Buffer.from(encoded[1],'base64'))),
                hash(fs.readFileSync(template(table.file))),table.file);
            files.add(table.file);
        }
    }
    assert.equal(files.size,tableCount);
    const app = read('app.js');
    function extract(start,end) {
        const i = app.indexOf('function '+start+'(');
        assert(i>=0 && app.indexOf('function '+end+'(',i)>i);
        run(app.slice(i,app.indexOf('function '+end+'(',i)));
    }
    extract('fmtPctDisplay','isAffixFull');
    extract('fmtRate2','isLoanAffixOn');
    extract('isLoanAffixOn','countLoanTargets');
    extract('buildPanelAttrMap','resolveCurrentSectName');
    extract('buildDerivedRateRows','renderAttrRowsHtml');
    extract('getSetForFlow','renderSetSelect');
    return run(`(name,ver,equipments,bow,set,mode,variant) => {
        PZ_VER.setQuiet(name,ver);
        const id = PROFESSIONS.find(x=>x.style===name).id;
        setJunOutputMode(mode);
        const all = getXinfaForFlow(id);
        const loadout = getDefaultXinfaLoadout(id);
        if (variant===1) {
            for(let i=3;i>=0;i--) {
                const item=loadout[i];
                if(!item.group) continue;
                const next=all.filter(x=>x.group===item.group&&!loadout.some(y=>y.name===x.name)).pop();
                if(next) loadout[i]=next;
            }
        }
        LOAN.dingyin = variant===3;
        LOAN.affix = variant===1;
        STATE = {selectedFlow:id, equipments, talentsEnabled:variant!==2, sets:{[id]:set},
            bows:{[id]:bow}, xinfaLoadout:loadout};
        const result=calculatePanelGraduation(equipments,id);
        const raw=buildPanelAttrMap();
        return {raw,result,xinfa:loadout.map(x=>x.name),file:pzSchoolEntry(name).file,
            derived:buildDerivedRateRows(raw).filter(row=>row.name.startsWith('最终生效'))};
    }`);
}
const compare = source && reference();
let cases=0;
for (const className of runtime.config.classes.CLASSES) {
    assert.deepEqual(runtime.metadata.classTableVersions[className].map(entry=>entry.key),DaeTables.versions[className]);
    for (const {key:flowVersion} of runtime.metadata.classTableVersions[className]) {
        for(const [v,{bow,bowId,setName,setId}] of variants.entries()) {
            const key=[className,flowVersion,v].join('/');
            const {equippedItems,list}=prepare(v,className);
            const before=JSON.stringify(equippedItems);
            const ref=compare && compare(className,flowVersion,list,bowId,setId,v===1?'唐刀':'陌刀',v);
            if (ref) {
                assert(ref.result,key+' upstream calculator failed');
                const {adps,rdps,rate,total}=ref.result;
                expected[key]={xinfa:ref.xinfa,dps:adps,rdps,graduationRate:rate*100,totalDamage:total};
            }
            const target=expected[key];
            assert(target,key+' missing reference');
            const opts={className,flowVersion,equippedItems,bow,setName,xinfa:target.xinfa,loanDingyin:v===3,
                classInputOverrides:{loan_affix:v===1?1:0,output_mode:v===1?1:0,disable_talents:v===2?1:0}};
            const ctx=DaeConfig.context(opts);
            assert.equal(ctx.bow?.id || 'none',bowId,key+' bow');
            assert.equal(ctx.table.meta.ver,flowVersion,key+' table');
            assert.deepEqual(ctx.xinfaLoadout.map(x=>x.name),Array.from(target.xinfa),key);
            const values=DaePanel.calculate(opts,ctx);
            const book=runtime.exportClassInputData(opts);
            assert.equal(book.workbookName,ctx.table.file,key+' workbook');
            assert(fs.existsSync(template(book.workbookName)),book.workbookName);
            assert.deepEqual(book.panel,values.panel,key+' exported panel');
            assert.deepEqual(book.cells,book.fields.map(field=>'期望!'+field),key+' cells');
            assert.deepEqual(book.kinds,book.values.map(val=>typeof val==='string'?'str':'num'),key+' kinds');
            if(ref) {
                assert.equal(book.workbookName,ref.file,key+' upstream workbook');
                assert.deepEqual(values.raw,JSON.parse(JSON.stringify(ref.raw)),key+' panel');
                assert.equal(ref.derived.length,4,key+' final rates');
                for(const row of ref.derived) {
                    assert.equal((Math.round(values.panel[row.name]*100)/100).toFixed(2)+'%',row.display,key+' '+row.name);
                }
                assert.deepEqual(Object.fromEntries(book.fields.map((x,i)=>[x,book.values[i]])),
                    JSON.parse(JSON.stringify(ref.result.override)),key+' Excel');
            }
            const direct=runtime.calculate(opts);
            assert.equal(searchRate(opts),direct.graduationRate,key+' best-build initial ranking');
            assert.equal(searchRate(opts),direct.graduationRate,key+' repeated candidate');
            assert.deepEqual(direct.panel,runtime.calculatePanel(opts));
            for(const result of [direct,runtime.calculateFromPanel({...direct.panel},opts)]) {
                for(const f of ['dps','rdps','graduationRate','totalDamage']) {
                    assert(Math.abs(result[f]-target[f])<1e-7,key+' '+f+' '+result[f]+' vs '+target[f]);
                }
            }
            assert.equal(JSON.stringify(equippedItems),before);
            cases++;
        }
    }
}
assert.equal(cases,tableCount*variants.length);
assert.equal(Object.keys(expected).length,cases);
if(source && process.argv.includes('--save')) fs.writeFileSync(fixture,JSON.stringify(expected,null,2)+'\n');
console.log('大鹅家 '+manifest.version+' — '+cases+' cases matched '+(source?'upstream scripts':'reference fixtures'));
