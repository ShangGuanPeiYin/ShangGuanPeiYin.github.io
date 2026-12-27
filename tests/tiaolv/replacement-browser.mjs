// Run with playwright-core on NODE_PATH. All profiles, inventory and routes are isolated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {prepare} from '../dae/fixture.mjs';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const site = fileURLToPath(new URL('../../static/tools/yysls-tiaolv/', import.meta.url));
const seed = prepare(0,'鸣金霆',{PROFESSIONS:[{style:'鸣金霆',id:'guns'}],FLOW_WEAPONS:{guns:['枪','枪']}}).equippedItems;
const others = Object.entries(seed).filter(([slot])=>slot!=='ring').map(([slot,item])=>({
    ...item,slotId:({weapon1:'1',weapon2:'1',pendant:'4',head:'5',chest:'6',legs:'7',hands:'8'})[slot],
    weaponTypeId:'2',name:'固定'+slot,isChengyin:true
}));
const ring = (id,level,value=140) => ({
    ...structuredClone(seed.ring),slotId:'3',id,level,isChengyin:true,name:'测试环'+id,
    mainStat:{type:'最大外功攻击',value,isPercent:false}
});
const high = ring(400,120);
// Swap the main and fourth affix and reverse the rest. Only type, value and multiplicity matter.
[high.mainStat,high.subStats[3]] = [high.subStats[3],high.mainStat];
high.subStats.reverse();
const low = Array.from({length:201},(_,i)=>ring(100+i,110));
const weaker = Array.from({length:19},(_,i)=>ring(500+i,120,139-i));
const inventory = [...others,...low,high,...weaker];
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
try {
    const page = await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('dialog',d=>{errors.push(d.message());return d.dismiss();});
    page.setDefaultTimeout(15000);
    await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        const file=path.resolve(site,'.'+decodeURIComponent(url.pathname));
        if(url.origin!=='http://localhost'||!file.startsWith(site)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return route.abort();
        return route.fulfill({path:file});
    });
    await page.addInitScript(equipment=>{
        if (localStorage.last_selected_account) return;
        localStorage.last_selected_account='替换';
        localStorage.game_account_list='["替换"]';
        localStorage.game_equip_data_替换=JSON.stringify(equipment);
        localStorage.game_sim_data_替换=JSON.stringify({currentClass:'鸣金霆',currentArmory:'鸣金'});
    },inventory);
    await page.goto('http://localhost/index.html');
    const snapshot=()=>page.evaluate(()=>[localStorage.game_equip_data_替换,localStorage.zhuanlv_status_替换]);
    const before=await snapshot();
    for(const algorithmId of ['legacy-exhaustive','genetic-optimizer']) {
        await page.locator('.optimize:visible').first().click();
        await page.waitForSelector('.best-build-start-btn');
        const output=await page.evaluate(async algorithmId=>{
            const owner=GradModal;
            owner.state.bestBuildTransmutationMode='none';
            const className=UIManager.dom.classSelect.value,setName=UIManager.dom.setSelect.value;
            const ctx={algorithmId,owner,className,setName,xinfa:AppState.currentXinfaLoadout,
                bowType:'intent',bowTypes:['intent'],flowType:'不限制',maxNeedChengyin:null,
                isCancelled:()=>false,ignoreAvailableClasses:true};
            const result=await owner.runBestBuildAlgorithm(ctx);
            owner.renderBestBuildResults(result);
            const first=result.top10Builds[0];
            const original={...first.equippedItems,ring:getDB().find(i=>i.id===100)};
            const reference=owner.calculateBuildRate(original,className,'intent',setName,ctx.xinfa,true);
            return {count:result.checkedCount,
                ids:result.top10Builds.map(b=>b.equippedItems.ring.id),
                rates:result.top10Builds.map(b=>b.rate),
                ref:[reference.rate,reference.damage,reference.dps],
                top:[first.rate,first.damage,first.dps],trans:first.transmutations,cost:first.needChengyinCount};
        },algorithmId);
        assert.equal(output.count,221);
        assert.deepEqual(output.ids,[400,...weaker.map(e=>e.id)],'duplicates cannot evict other top-20 outfits');
        assert.ok(output.rates.every((r,i,a)=>!i||a[i-1]>r));
        assert.deepEqual(output.top,output.ref);
        assert.deepEqual(output.trans,[]);
        assert.equal(output.cost,0);
        const detail=page.locator('#best-build-results-area .best-build-replacements');
        assert.match(await detail.locator('summary').innerText(),/等效替换\s*1\s*件/);
        await detail.locator('summary').click();
        assert.match(await detail.innerText(),/测试环400/);
        await page.locator('#best-build-results-area').getByText('使用该方案',{exact:true}).first().click();
        const selected=()=>page.evaluate(()=>({
            id:AppState.equippedItems.ring?.id, transfers:Object.keys(AppState.currentTransmutationSelections),
            loans:Object.keys(AppState.currentChengyinSelections),rate:document.querySelector('#graduation-rate-display').textContent
        }));
        const expected={id:400,transfers:[],loans:[],rate:output.top[0].toFixed(2)+'%'};
        assert.deepEqual(await selected(),expected);
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('#graduation-rate-display')?.textContent.includes('%'));
        assert.deepEqual(await selected(),expected);
        assert.deepEqual(await snapshot(),before);
    }
    // A plug-in supplies only one result. The superior ring is outside its result list.
    // Recover matching items from the inventory, not the plug-in's score or spoofed item data.
    await page.locator('.optimize:visible').first().click();
    await page.waitForSelector('.best-build-start-btn');
    const custom=await page.evaluate(async()=>{
        const owner=GradModal, className='鸣金霆', setName=UIManager.dom.setSelect.value;
        owner.state.bestBuildTransmutationMode='active';
        const inventory=getDB();
        const higher={...inventory.find(e=>e.id===100),id:700,name:'高等级环',level:115,isChengyin:false};
        higher.subStats[0]={type:'生存类词条',value:0,isPercent:false};
        const converted=owner.createChengyinVersion(higher);
        const target=owner.getTransmutationVariants(converted,className,0,true).find(e=>e.toStat==='劲').variant;
        const natural={...target,id:701,name:'免转环',level:110,isChengyin:true};
        const equippedItems={...Object.fromEntries(inventory.filter(e=>e.slotId!=='3')
            .map(e=>[({1:e.id===1?'weapon1':'weapon2',4:'pendant',5:'head',6:'chest',7:'legs',8:'hands'})[e.slotId],e])),ring:natural};
        const save=()=>{localStorage.game_equip_data_替换=JSON.stringify([...Object.values(equippedItems),higher]);};
        save();
        localStorage.zhuanlv_status_替换=JSON.stringify({700:{state:'active',subStatIndex:0,excludedTargets:[],modelVersion:3}});
        const ctx={owner,className,setName,xinfa:AppState.currentXinfaLoadout,algorithmId:'single-outfit',
            bowType:'intent',bowTypes:['intent'],flowType:'不限制',maxNeedChengyin:1,isCancelled:()=>false,ignoreAvailableClasses:true};
        let selected=natural;
        YYSLSBestBuildAlgorithms.register({id:ctx.algorithmId,name:'单结果测试',search:()=>({
            top10Builds:[{equippedItems:{...equippedItems,ring:{id:selected.id,level:1}},rate:-1,bowType:'intent'}],checkedCount:1
        })});
        const first=async options=>(await owner.runBestBuildAlgorithm({...ctx,...options})).top10Builds[0];
        const budget=await first({maxNeedChengyin:0});
        const rejected=await first({advancedSettings:{intentRate:{min:999}}});
        selected=target;
        natural.level=115;
        save();
        const sameLevel=await first({});
        selected=natural;
        natural.level=110;
        save();
        const result=await owner.runBestBuildAlgorithm(ctx);
        const winner=result.top10Builds[0];
        owner.renderBestBuildResults(result);
        return {budget:budget.equippedItems.ring.id,rejected:!!rejected,
            sameLevel:[sameLevel.equippedItems.ring.id,sameLevel.transmutations.length,sameLevel.needChengyinCount],
            chosen:[winner.equippedItems.ring.id,winner.transmutations.length,winner.needChengyinCount],
            rate:winner.rate,expected:budget.rate,transfer:winner.transmutations[0]};
    });
    assert.equal(custom.budget,701);
    assert.equal(custom.rejected,false);
    assert.deepEqual(custom.sameLevel,[701,0,0]);
    assert.deepEqual(custom.chosen,['700_chengyin_trans_0_劲',1,1]);
    assert.equal(custom.rate,custom.expected);
    assert.equal(String(custom.transfer.sourceEquipId),'700');
    assert.equal(custom.transfer.planned,false);
    const unchanged=await snapshot();
    await page.locator('#best-build-results-area').getByText('使用该方案',{exact:true}).first().click();
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>AppState.equippedItems.ring?.id),700);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#graduation-rate-display')?.textContent.includes('%'));
    const reloaded=await page.evaluate(()=>({
        id:AppState.equippedItems.ring.id,cy:AppState.currentChengyinSelections,
        transfers:AppState.currentTransmutationSelections,rate:document.querySelector('#graduation-rate-display').textContent
    }));
    assert.deepEqual(reloaded,{id:700,cy:{ring:700},
        transfers:{700:{subStatIndex:0,fromStat:'生存类词条',targetStat:'劲',planned:false}},
        rate:custom.rate.toFixed(2)+'%'});
    assert.deepEqual(await snapshot(),unchanged);
    assert.deepEqual(errors,[]);
    console.log('PASS exhaustive, genetic and registered searches: 201 equivalent items, top 20, transfer, apply and reload');
} finally {
    await browser.close();
}
