// Compare the app contract to a separate instance of the original calculator.
// With no source folder, check against the saved reference outputs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {prepare, variedOutfit, variants} from './fixture.mjs';

const assets = new URL('../../static/tools/yysls-tiaolv/assets/', import.meta.url);
const json = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const fixture = new URL('expected.json', import.meta.url);
const source = process.argv[2];
const randomCount = process.argv.includes('--random') ? Number(process.argv[process.argv.indexOf('--random')+1]) : 0;
assert.ok(Number.isInteger(randomCount) && randomCount>=0 && (!randomCount || (source && !source.startsWith('--'))),
    'node tests/dae/parity.mjs <source> [--random n] [--save]');
let seed=0x1d9f31;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const expected = source ? {} : json(fixture);
const manifest = json(new URL('engines/dae/manifest.json', assets));
globalThis.window = globalThis;
await import(new URL('js/engine-bootstrap.js',assets));
await import(new URL('js/equipment-schema.js',assets));
for (const name of ['tables','model','config','panel','fast-engine','damage']) await import(new URL('engines/dae/'+name+'.js',assets));
await import(new URL('js/engine-runtime-adapter.js',assets));
await import(new URL('js/best-build-algorithms.js',assets));
const runtime = window.YYSLSCalculation;
assert.equal(runtime.engineId, 'dae');
assert.equal(TiaolvEngine.version,manifest.version);
assert.equal(typeof runtime.createSearch, 'function');
assert.equal(DaeModel.calcSchool,undefined);
assert.equal(DaeModel.makeWb,undefined);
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
    if (fs.existsSync(join(source,'config.json'))) {
        const snapshot=json(join(source,'config.json'));
        run('applyRuntimeConfig')(snapshot.config ?? snapshot);
    }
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
        // This calculator accepts percentages after resistance. Convert a fixed
        // handwritten example back to native units with the source's own rules.
        function hand(panel) {
            const map={};
            for (const key of ['最小外功攻击','最大外功攻击','外功穿透','最小无相攻击','最大无相攻击']) {
                map[key]=panel[key];
            }
            for(const key of ['精准率','会心率','会意率']) {
                const rule=RATE_DIVISORS[key], pct=panel['实际'+key], base=rule.baseline??0;
                map[key]=(pct>base ? (pct-base)*rule.divisor+base : pct)/100;
            }
            for(const key of ['直接会心率','会心伤害加成','会意伤害加成','对首领单位增伤','全武学增效']) {
                map[key]=panel[key]/100/pzToEffectiveValue(key,1);
            }
            map['指定武学增效']=panel['指定武学技能增伤']/100/pzToEffectiveValue('指定武学增效',1);
            const override=buildPzOverrideFromPanel(map,id);
            return {override,...PZ_ENGINE.calcSchool(name,override,{})};
        }
        return {raw,result,hand,xinfa:loadout.map(x=>x.name),file:pzSchoolEntry(name).file,
            derived:buildDerivedRateRows(raw).filter(row=>row.name.startsWith('最终生效'))};
    }`);
}
const compare = source && reference();
let cases=0;
let handCases=0, modifierCases=0;
const retest=[];
for (const className of runtime.config.classes.CLASSES) {
    assert.deepEqual(runtime.metadata.classTableVersions[className].map(entry=>entry.key),DaeTables.versions[className]);
    for (const {key:flowVersion} of runtime.metadata.classTableVersions[className]) {
        for(let i=0;i<variants.length+randomCount;i++) {
            const extra=i>=variants.length;
            const v=i%variants.length, {bow,bowId,setName,setId}=variants[v];
            const key=[className,flowVersion,i].join('/');
            const {equippedItems,list}=extra ? variedOutfit(i-variants.length,className,random) : prepare(v,className);
            const before=JSON.stringify(equippedItems);
            const ref=compare && compare(className,flowVersion,list,bowId,setId,v===1?'唐刀':'陌刀',v);
            let target=expected[key];
            if (ref) {
                assert(ref.result,key+' upstream calculator failed');
                const {adps,rdps,rate,total}=ref.result;
                target={xinfa:ref.xinfa,dps:adps,rdps,graduationRate:rate*100,totalDamage:total};
                if (!extra) expected[key]=target;
            }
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
            const searchRate=runtime.createSearch(opts);
            assert.equal(searchRate(equippedItems),direct.graduationRate,key+' best-build initial ranking');
            assert.equal(searchRate(equippedItems),direct.graduationRate,key+' repeated candidate');
            const filtered=runtime.createSearch(opts, panel=>{
                for(const field of ['最小外功攻击','最大外功攻击','实际精准率','实际会心率','实际会意率']) {
                    assert.equal(panel[field],direct.panel[field],key+' filter '+field);
                }
                return false;
            });
            assert.equal(filtered(equippedItems),null,key+' rejected candidate');
            retest.push(()=>assert.equal(searchRate(equippedItems),direct.graduationRate,key+' reused after switching modes'));
            assert.deepEqual(direct.panel,runtime.calculatePanel(opts));
            const manual=runtime.calculateFromPanel({...direct.panel},opts);
            for(const f of ['dps','rdps','graduationRate','totalDamage']) {
                assert.equal(direct[f],target[f],key+' '+f);
                // A manually re-entered display panel reverses percentage conversions with a rounding step.
                assert(Math.abs(manual[f]-target[f])<1e-7,key+' manual '+f+' '+manual[f]+' vs '+target[f]);
            }
            assert.equal(JSON.stringify(equippedItems),before);
            if (ref && !extra) {
                const hand={
                    最小外功攻击:2720.4,最大外功攻击:6030.2,最小无相攻击:92.4,最大无相攻击:118.8,
                    实际精准率:[100,65,64,70.03,94,100][v],实际会心率:51.29,实际会意率:25.11,
                    直接会心率:9.2,会心伤害加成:54,会意伤害加成:35,外功穿透:68.2,
                    对首领单位增伤:9.1,全武学增效:4.2,指定武学技能增伤:11.21
                };
                const oracle=ref.hand(hand);
                assert.deepEqual(DaeModel.createInputs(ctx)(DaePanel.fromDisplay(hand,ctx).raw),
                    JSON.parse(JSON.stringify(oracle.override)),key+' hand-entered cells');
                const actual=runtime.calculateFromPanel(hand,opts);
                assert.equal(actual.totalDamage,oracle.total,key+' manual damage');
                assert.equal(actual.dps,oracle.adps,key+' manual DPS');
                assert.equal(actual.rdps,oracle.rdps,key+' manual RDPS');
                assert.equal(actual.graduationRate,oracle.rate*100,key+' manual rate');
                handCases++;
                if(v===0) {
                    const changed=structuredClone(list);
                    changed[0].affixes[0].value-=3.25;
                    changed.push({slot:0,affixes:[{source:'调律',description:'最大外功攻击',value:14.5}]});
                    const target=compare(className,flowVersion,changed,bowId,setId,'陌刀',v);
                    const edited={...opts,modifiers:[{type:'最小外功攻击',value:3.25,operation:'remove'},
                        {type:'最大外功攻击',value:14.5}]};
                    const actual=runtime.calculate(edited);
                    assert.deepEqual(DaePanel.calculate(edited,ctx).raw,JSON.parse(JSON.stringify(target.raw)),key+' modifiers');
                    assert.equal(actual.graduationRate,target.result.rate*100,key+' modifier rate');
                    assert.equal(actual.totalDamage,target.result.total,key+' modifier damage');
                    assert.equal(actual.dps,target.result.adps,key+' modifier DPS');
                    assert.equal(actual.rdps,target.result.rdps,key+' modifier RDPS');
                    assert.equal(JSON.stringify(equippedItems),before,key+' modifiers mutated equipment');
                    modifierCases++;
                }
            }
            cases++;
        }
    }
}
assert.equal(cases,tableCount*(variants.length+randomCount));
for(const check of retest.reverse()) check();
if(source) {
    assert.equal(handCases,tableCount*variants.length);
    assert.equal(modifierCases,tableCount);
    console.log(handCases+' hand-entered panels and '+modifierCases+' stat edits matched source formulas exactly');
}
assert.equal(Object.keys(expected).length,tableCount*variants.length);
if(source && process.argv.includes('--save')) fs.writeFileSync(fixture,JSON.stringify(expected,null,2)+'\n');
console.log('大鹅家 '+manifest.version+' — '+cases+' cases matched '+(source?'upstream scripts':'reference fixtures'));
