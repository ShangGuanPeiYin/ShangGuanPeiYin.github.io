// Isolated Chrome, no network and no real browser profiles.
// node tests/dae/benchmark.mjs [--ref 83067e4] [--compare <report.json>] [--inventory <export.json>] [--prefix 512]
// Supply --ref to run the previous frontend using git show. A stock run uses a fixed 729-outfit fixture.
// --all-tables --count 32 compares unique inputs per workbook, after a separate warmup.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {prepare} from './fixture.mjs';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const relative = 'static/tools/yysls-tiaolv/';
const site = path.join(root, relative);
const arg = flag => process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : null;
const sweep = process.argv.includes('--all-tables');
const git = (...args) => execFileSync('git',args,{cwd:root,windowsHide:true,maxBuffer:128*1024*1024});
const ref = arg('--ref'), compare = arg('--compare'), input = arg('--inventory');
if (ref) assert.match(ref,/^[a-f\d]{7,40}$/);
const version = git('rev-parse',ref || 'HEAD').toString().trim();
const out = path.join(root, 'logs', 'tiaolv-benchmark', new Date().toISOString().replace(/[:.]/g,'-'));
fs.mkdirSync(out,{recursive:true});
console.log('Artifacts:',out);
const reportPath = path.join(out,'report.json');
const options = {count:Number(arg('--count') || 128),prefix:Number(arg('--prefix') || (input ? 512 : 0)),
    className:'鸣金霆',setName:'飞隼',bow:'intent',mode:input ? 'plan' : 'none',data:input ? 'local' : 'synthetic'};
assert.ok(options.count > 0 && Number.isInteger(options.count));
assert.ok(options.prefix >= 0 && Number.isInteger(options.prefix));
const seed = prepare(0,options.className, {
    PROFESSIONS:[{style:options.className,id:'guns'}], FLOW_WEAPONS:{guns:['枪','枪']}
}).equippedItems;
function fixture() {
    const equipment = [];
    for (const [slot,item] of Object.entries(seed)) {
        const slotId = ({weapon1:1,weapon2:1,ring:3,pendant:4,head:5,chest:6,legs:7,hands:8})[slot];
        for (let i=0; i<(slotId===1 ? 1 : 3);i++) {
            const copy = structuredClone(item);
            copy.subStats[0].value += (equipment.length+1)**2 * 0.021;
            copy.mainStat.value += i * 0.17;
            const id = equipment.length+1;
            equipment.push({...copy,id,name:'测试'+id,slotId:String(slotId),weaponTypeId:'2',level:120,isChengyin:true});
        }
    }
    return {equipData:equipment,zhuanlvData:{}};
}
const account = input ? JSON.parse(fs.readFileSync(input,'utf8')).accounts[Number(arg('--account') || 0)] : fixture();
assert.ok(account?.equipData?.length);
const browser = await chromium.launch({
    headless:true, ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'}),
    args:['--disable-background-networking'],downloadsPath:out
});
const errors = [];
const report = {version,tree:ref ? 'ref' : 'worktree',browser:browser.version(),node:process.version,
    at:new Date().toISOString(),equipment:account.equipData.length,options};
const save = () => fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
async function sweepTables(page) {
    report.tables=[];
    const model=await page.evaluate(()=>({PROFESSIONS:DaeModel.PROFESSIONS,FLOW_WEAPONS:DaeModel.FLOW_WEAPONS}));
    const tables=await page.evaluate(()=>YYSLSCalculation.metadata.classTableVersions);
    const reference=compare && JSON.parse(fs.readFileSync(compare,'utf8')).tables;
    for (const [className,versions] of Object.entries(tables)) for(const {key:flowVersion} of versions) {
        const sample=await page.evaluate(({className,flowVersion,seed,count})=>{
            const r=YYSLSCalculation, opts={className,flowVersion,bow:'intent',armory:className.slice(0,2)};
            const table=r.config.context(opts).table;
            const rows=Array.from({length:count+8},(_,i)=>{
                const eq={...seed,weapon1:structuredClone(seed.weapon1)};
                eq.weapon1.mainStat.value=80+((i*103+37)%10007)*0.007;
                eq.weapon1.subStats[0].value=50+((i*67+131)%321)*0.14;
                return {...opts,equippedItems:eq};
            });
            const bound=r.createSearch?.(opts);
            const initial=bound ? o=>bound(o.equippedItems) : YYSLSBestBuildAlgorithms.createSearchRate(r,1024);
            const full=o=>r.calculate(o).graduationRate;
            function measure(fn) {
                r.clearCache();
                for (const row of rows.slice(0,8)) fn(row);
                const cases=rows.slice(8);
                const start=performance.now();
                const values=cases.map(fn);
                const ms=performance.now()-start;
                return {values,ms,perSecond:Math.round(count*1000/ms)};
            }
            const a=measure(initial),b=measure(full);
            if (a.values.some((v,i)=>!Number.isFinite(v)||v!==b.values[i])) throw Error('Initial score mismatch '+table.file);
            return {className,flowVersion,file:table.file,count,initialMs:a.ms,fullMs:b.ms,initial:a.perSecond,
                full:b.perSecond,values:a.values,unique:new Set(rows.slice(8).map(o=>JSON.stringify(r.exportClassInputData(o).values))).size};
        },{className,flowVersion,seed:prepare(0,className,model).equippedItems,count:options.count});
        assert.equal(sample.unique,sample.count);
        if(reference) {
            const prev=reference.find(t=>t.file===sample.file);
            assert.ok(prev,sample.file);
            const n=Math.min(prev.count,sample.count);
            assert.deepEqual(prev.values.slice(0,n),sample.values.slice(0,n),sample.file);
            sample.initialGain=sample.count*prev.initialMs/(sample.initialMs*prev.count);
            sample.fullGain=sample.count*prev.fullMs/(sample.fullMs*prev.count);
        }
        report.tables.push(sample);
        save();
        console.log(sample.className,sample.flowVersion,sample.initial,sample.full,sample.initialGain?.toFixed(1),sample.fullGain?.toFixed(1));
    }
    for (const field of ['initial','full',...(reference ? ['initialGain','fullGain'] : [])]) {
        const ordered=report.tables.slice().sort((a,b)=>a[field]-b[field]);
        console.log(field,...[ordered[0],ordered[Math.floor(ordered.length/2)],ordered.at(-1)]
            .map(row=>row.className+' v'+row.flowVersion+' '+row[field].toFixed(1)));
    }
}
try {
    const page = await browser.newPage({viewport:{width:1366,height:768},serviceWorkers:'block'});
    page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>{errors.push(dialog.message());return dialog.dismiss();});
    await page.route('**/*',route=>{
        const u = new URL(route.request().url());
        const file = path.resolve(site,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
        if (u.origin!=='http://localhost' || !file.startsWith(site)) return route.abort();
        if (ref && /\.(?:html|js|wasm)$/.test(file)) {
            const rel=path.relative(root,file).replaceAll('\\','/');
            const contentType=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.wasm')?'application/wasm':'text/javascript';
            return route.fulfill({body:git('show',version+':'+rel),contentType});
        }
        if (!fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.abort();
        return route.fulfill({path:file});
    });
    await page.addInitScript(({equipData,zhuanlvData,className})=>{
        localStorage.game_account_list='["基准"]';
        localStorage.last_selected_account='基准';
        localStorage.game_sim_data_基准=JSON.stringify({currentClass:className,currentArmory:'鸣金'});
        localStorage.game_equip_data_基准=JSON.stringify(equipData);
        localStorage.zhuanlv_status_基准=JSON.stringify(zhuanlvData||{});
    },{equipData:account.equipData,zhuanlvData:account.zhuanlvData,className:options.className});
    await page.goto('http://localhost/');
    assert.deepEqual(errors,[]);
    const snapshot=await page.evaluate(()=>localStorage.game_equip_data_基准);
    if (sweep) await sweepTables(page);
    else await measureSearch(page);
    assert.equal(await page.evaluate(()=>localStorage.game_equip_data_基准),snapshot);
    assert.deepEqual(errors,[]);
} finally {
    await browser.close();
}

async function measureSearch(page) {
    report.scores=await page.evaluate(({className,bow,setName,count,seed})=>{
        const r=YYSLSCalculation;
        const base={className,bow,setName,armory:'鸣金'};
        const rows=Array.from({length:count},(_,i)=>{
            const eq={...seed,weapon1:structuredClone(seed.weapon1)};
            eq.weapon1.mainStat.value=80+((i*103+37)%10007)*0.007;
            eq.weapon1.subStats[0].value=50+((i*67+131)%321)*0.14;
            return {...base,equippedItems:eq};
        });
        const {table}=r.config.context(base);
        const result={source:r.metadata.version,table:table.file,count};
        let oracle;
        function measure(name,fn,repeat) {
            r.clearCache();
            const start=performance.now();
            const values=rows.map(o=>fn(repeat ? rows[0] : o));
            const ms=performance.now()-start;
            result[name]={ms,perSecond:Math.round(count*1000/ms)};
            if (!values.every(Number.isFinite)) throw Error(name+' invalid score');
            if (!oracle) oracle=values;
            if (values.some((x,i)=>x!==oracle[repeat ? 0 : i])) throw Error(name+' changed the score');
        }
        for (const phase of ['cold','warm','repeat']) {
            const bound=r.createSearch?.(base);
            const score=bound ? o=>bound(o.equippedItems) : YYSLSBestBuildAlgorithms.createSearchRate(r,1024);
            measure('initial_'+phase,score,phase==='repeat');
            measure('full_'+phase,o=>r.calculate(o).graduationRate,phase==='repeat');
        }
        const books=rows.map(o=>r.exportClassInputData(o));
        result.unique=new Set(books.map(b=>JSON.stringify(b.values))).size;
        result.graduationRates=oracle;
        return result;
    },{...options,seed});
    assert.equal(report.scores.count,report.scores.unique);
    console.log('Scores', {...report.scores,graduationRates:undefined});
    save();
    await page.locator('.optimize:visible').first().click();
    await page.waitForSelector('.best-build-start-btn');
    for (const algorithm of ['legacy-exhaustive','genetic-optimizer']) {
        const result=await page.evaluate(async({opts,algorithm})=>{
            const {className,setName,bow,mode,prefix}=opts;
            const owner=GradModal;
            const xinfa=AppState.currentXinfaLoadout;
            owner.state.bestBuildTransmutationMode=mode;
            owner.state.bestBuildCancelled=false;
            const settings={intentRate:{min:20}};
            let first=null,finished=null,checked=0,total=0,skippedCount=0,progress=0;
            let evaluations=0,rejected=0,verified=0;
            const r=YYSLSCalculation,create=r.createSearch,calculate=r.calculate;
            if (create) r.createSearch=(...args)=>{
                const evaluate=create.apply(r,args);
                return items=>{
                    const rate=evaluate(items);
                    if(rate===null) rejected++;
                    else evaluations++;
                    return rate;
                };
            };
            r.calculate=function(o){verified++;return calculate.call(r,o);};
            const started=performance.now();
            const onProgress=(msg,n,t,skipped,candidates)=>{
                if (msg && !candidates) return;
                first??=performance.now()-started;
                progress++;
                skippedCount=Number(skipped||0);
                checked=candidates??n;
                total=t;
                if (algorithm==='legacy-exhaustive' && checked===t) finished=performance.now()-started;
            };
            const isCancelled=()=>algorithm==='legacy-exhaustive' && prefix>0 && checked>=prefix;
            const result=await owner.runBestBuildAlgorithm({algorithmId:algorithm,owner,className,
                bowType:bow,bowTypes:[bow],setName,xinfa,advancedSettings:settings,
                maxNeedChengyin:null,ignoreAvailableClasses:false,flowType:'大外流',onProgress,isCancelled});
            const ms=performance.now()-started;
            if(create) r.createSearch=create;
            r.calculate=calculate;
            const top=result.top10Builds.map(b=>[b.rate,b.dps,b.damage,b.bowType,b.needChengyinCount,
                Object.values(b.equippedItems).map(item=>item.id),b.transmutations.map(t=>[t.slotKey,t.subStatIndex,t.toStat])]);
            return {ms,checked:result.checkedCount,total,first,finished,perSecond:Math.round(1000*result.checkedCount/ms),
                progress,skippedCount,settings,xinfa,verified,evaluations:create?evaluations:null,rejected:create?rejected:null,
                cancelled:!!result.cancelled,generations:result.generations,top};
        },{opts:options,algorithm});
        report[algorithm]=result;
        console.log(algorithm,{...result,top:result.top.length});
        if (algorithm==='legacy-exhaustive' && !options.prefix && !input) assert.equal(result.checked,729);
        assert.ok(result.checked>0);
        if (!result.cancelled) assert.equal(result.top.length,20);
        else assert(result.checked>=options.prefix && options.prefix>0);
        save();
    }
    if (compare) {
        const old=JSON.parse(fs.readFileSync(compare,'utf8'));
        if (report['legacy-exhaustive'].cancelled && old['legacy-exhaustive'].cancelled) {
            assert.deepEqual({...old.options,prefix:options.prefix},options);
        } else assert.deepEqual(old.options,options);
        assert.equal(old.scores.table,report.scores.table);
        assert.deepEqual(old.scores.graduationRates,report.scores.graduationRates);
        for (const id of ['legacy-exhaustive','genetic-optimizer']) {
            assert.deepEqual(old[id].top,report[id].top,id+' finalists changed');
            if (!report[id].cancelled) assert.equal(old[id].checked,report[id].checked);
        }
        console.log('All scores and ordered finalists match');
    }
}
