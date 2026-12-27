// Independent checks of equivalence and physical-item / Chengyin constraints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const sandbox = {window:{}};
vm.runInNewContext(fs.readFileSync(new URL('../../static/tools/yysls-tiaolv/assets/js/best-build-algorithms.js',import.meta.url),'utf8'),sandbox);
const {finalizeBuilds} = sandbox.window.YYSLSBestBuildAlgorithms;
const score = {rate:96.123456789, damage:7890, dps:123, rdps:456, panel:{'最大外功攻击':2738}};
const identity = item => String(item.id).split('_')[0];
const needsChengyin = item => String(item.id).includes('_chengyin');
const cost = items => Object.values(items).filter(needsChengyin).length;
const owner = {addFullDingyinToEquips: items => items, getSlotName: slot => slot};
const common = {owner,identity,needsChengyin,interchangeable:true,maxNeedChengyin:null,recalculate:()=>score};
function item(id,level,extra={}) {
    return {id,level,slotId:'1',weaponTypeId:'2',mainStat:{type:'最大外功攻击',value:120},
        subStats:[{type:'劲',value:82},{type:'会心率',value:12.3,isPercent:true},
            {type:'势',value:88},{type:'会意率',value:7.1,isPercent:true}],
        dingyinStat:{type:'外功穿透',value:15},name:'装备'+id,...extra};
}
function transferred(id,level,planned=true) {
    return item(id+'_trans_0_劲',level,{__transmutationMeta:{
        sourceEquipId:String(id),subStatIndex:0,fromStat:'生存类词条',toStat:'劲',planned
    }});
}
const pairs = ['weapon1','weapon2'];
function choose(initial,pools,options={}) {
    const slots = pairs.slice(0,initial.length);
    const equippedItems = Object.fromEntries(slots.map((s,i)=>[s,initial[i]]));
    const transmutations = initial.flatMap((e,i) => e.__transmutationMeta ?
        [{...e.__transmutationMeta,slotKey:slots[i],slotName:slots[i]}]:[]);
    const verified = [{...score,equippedItems,needChengyinCount:cost(equippedItems),transmutations,bowType:'intent',sequence:0}];
    const snapshot = JSON.stringify({verified,pools});
    const [result] = finalizeBuilds(verified,{...common,slots,pools,...options});
    assert.equal(JSON.stringify({verified,pools}),snapshot,'must not mutate the input pools or finalists');
    assert.equal(result.rate,score.rate);
    assert.equal(result.needChengyinCount,cost(result.equippedItems));
    return JSON.parse(JSON.stringify(result));
}
const old = item(1,110), preferred = item(2,115);
const one = (from,to,opts) => choose([from],[[from,to]],{interchangeable:false,...opts});
const id = result => identity(result.equippedItems.weapon1);
const rearranged = structuredClone(preferred);
[rearranged.mainStat,rearranged.subStats[0]]=[rearranged.subStats[0],rearranged.mainStat];
rearranged.subStats.reverse();
assert.equal(id(one(old,rearranged)),'2','main and sub positions do not change the effective stat multiset');
assert.equal(id(one(old,item(2,110))),'1','exact ties keep the selected physical item');
for (const mutate of [
    e=>e.mainStat.value+=1e-8, e=>e.subStats[1].value-=1e-9, e=>e.subStats[0].type='敏',
    e=>e.subStats[0].value=88, e=>e.subStats.pop(), e=>e.isPurple=true, e=>e.weaponTypeId='3',
    e=>e.slotId='3', e=>e.dingyinStat.value--, e=>e.dingyinStat.type='其他定音'
]) {
    const other = structuredClone(preferred);
    mutate(other);
    assert.equal(id(one(old,other)),'1',String(mutate));
}
const repeat = item(1,110);
repeat.subStats[0] = repeat.mainStat;
const wrongMultiplicity = structuredClone(repeat);
Object.assign(wrongMultiplicity,{id:2,level:115});
wrongMultiplicity.subStats[0]=repeat.subStats[2];
assert.equal(id(one(repeat,wrongMultiplicity)),'1');
for(const changed of [{rate:score.rate-1e-12},{dps:124},{rdps:454},{damage:7891},{panel:{'最大外功攻击':2739}}]) {
    assert.equal(id(one(old,preferred,{recalculate:()=>({...score,...changed})})),'1','mismatched final outputs must prevent replacement');
}
const firstChoice = {...rearranged,id:3,level:120};
const fallback = choose([old],[[old,firstChoice,preferred]],{
    interchangeable:false,
    recalculate:items=>items.weapon1.id===3 ? {...score,panel:{'最大外功攻击':2739}} : score
});
assert.equal(id(fallback),'2','if the highest level fails exact panel verification, try the next equivalent upgrade');
for(const planned of [true,false]) {
    const natural = one(transferred(1,115,planned),preferred);
    assert.equal(id(natural),'2');
    assert.deepEqual(natural.transmutations,[]);
    const upgrade = one(old,transferred(3,120,planned));
    assert.equal(id(upgrade),'3');
    assert.equal(upgrade.transmutations.length,1);
    const [t]=upgrade.transmutations;
    assert.deepEqual([String(t.sourceEquipId),t.slotKey,t.fromStat,t.toStat,t.subStatIndex,t.planned],
        ['3','weapon1','生存类词条','劲',0,planned]);
}
const strong = item('3_chengyin',120), backup=item(4,119);
assert.equal(id(one(old,strong,{maxNeedChengyin:0})),'1');
assert.equal(id(one(old,preferred,{lockedSlot:'weapon1'})),'1');
const two = choose([old,preferred],[[old,preferred,strong,backup],[old,preferred,strong]]);
assert.deepEqual(Object.values(two.equippedItems).map(identity).sort(),['3','4'],'overlapping weapon pools need a joint choice');
const locked = choose([old,preferred],[[old,preferred,strong],[old,preferred,strong]],{lockedSlot:'weapon1',interchangeable:false});
assert.deepEqual(Object.values(locked.equippedItems).map(identity),['1','3']);

// Compare every two-weapon pool subset against brute force, with and without a budget.
const variants=[strong,backup,transferred(5,120),item('6_chengyin',118)];
const choices=(base,mask)=>[base,...variants.filter((_,i)=>mask&(1<<i))];
const merit=items=>[items[0].level+items[1].level,-items.filter(i=>i.__transmutationMeta).length,-cost(items)];
const compare=(a,b)=> {
    const x=merit(a),y=merit(b);
    return y[0]-x[0]||y[1]-x[1]||y[2]-x[2];
};
for (let l=0;l<16;l++) for(let r=0;r<16;r++) for(const maxNeedChengyin of [0,1,2]) {
    const left=choices(old,l),right=choices(preferred,r);
    const valid=left.flatMap(a=>right.map(b=>[a,b])).filter(([a,b])=>identity(a)!==identity(b)&&cost([a,b])<=maxNeedChengyin);
    const actual=Object.values(choose([old,preferred],[left,right],{maxNeedChengyin}).equippedItems);
    assert.notEqual(identity(actual[0]),identity(actual[1]));
    assert.deepEqual(merit(actual),merit(valid.sort(compare)[0]));
}
console.log('PASS equivalent equipment rules and 768 exhaustive weapon/budget comparisons');
