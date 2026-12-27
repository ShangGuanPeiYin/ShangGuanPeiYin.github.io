const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
const assets = '../../static/tools/yysls-tiaolv/assets/';
require(assets+'js/equipment-schema.js');
for (const file of ['tables','model','config']) require(assets+'engines/dae/'+file+'.js');
const api = require(assets+'js/backpack-scan.js')({...EquipmentSchema,...DaeConfig.common});

const lines = (...texts) => texts.map(text=>({text,confidence:.99}));
const sample = (n=0) => ({
    title:lines('伞 已佩戴 120阶 金装 已承音'),
    stats:lines('最大外功攻击 荐 '+(61.2+n),'[转]最大外功攻击 荐 77.8','劲 荐 50.0',
        '伞武学增效 荐 7.0%','精准率 荐 8.3%','外功穿透 荐 12.3')
});
const parse = (...items) => api.parse({format:'yysls-scan-v1',items});
const account='测试', db='game_equip_data_'+account, status='zhuanlv_status_'+account;
const baseline='[{"id":1,"name":"保留"}]';
function storage() {
    const map = new Map([[db,baseline],[status,'{"1":{}}'],['game_equip_data_其他','[]']]);
    return {
        getItem:key=>map.get(key)??null, removeItem:key=>map.delete(key),
        setItem:(key,val)=>map.set(key,val)
    };
}
const commit=(store,rows)=>api.commit(store,account,rows,baseline,types=>types.join('/'));

test('more than eight items, OCR units, Chengyin and Zhuanlv, no screenshot persisted',()=>{
    const store=storage(), rows=parse(...Array.from({length:23},(_,i)=>sample(i)),sample(4));
    api.assess(rows,[]);
    assert.equal(rows.filter(x=>x.duplicate).length,1);
    for (const row of rows) {
        assert.equal(row.error,'');
        assert.deepEqual(row.warn,[]);
        row.selected=!row.duplicate;
    }
    assert.equal(commit(store,rows),23);
    const items=JSON.parse(store.getItem(db)), z=JSON.parse(store.getItem(status));
    assert.equal(items.length,24);
    assert.deepEqual(items[0],JSON.parse(baseline)[0]);
    assert.equal(store.getItem('game_equip_data_其他'),'[]');
    assert.equal(new Set(items.map(x=>x.id)).size,24);
    for (const item of items.slice(1)) {
        assert.equal(item.weaponTypeId,'3');
        assert.equal(item.isChengyin,true);
        assert.ok(!('isTransmutable' in item));
        assert.equal(z[item.id].subStatIndex,0);
        assert.equal(item.dingyinStat.type,'外功穿透');
        assert.deepEqual(item.subStats[3],{type:'精准率',value:8.3,isPercent:true});
        assert.ok(!('raw' in item || 'image' in item));
    }
    api.assess(rows,items);
    assert.ok(rows.every(r=>r.duplicate && !r.selected));
});

test('unsupported input, low confidence, stale frame and mismatched stats require review',()=>{
    for (const title of ['伞 120阶','伞 120级 110级 金装','长剑 120级 金装','伞 金装 紫装 120级']) {
        assert.ok(api.validate(parse({...sample(),title:lines(title)})[0]));
    }
    const bad=sample();
    bad.stats[2].confidence=.4;
    assert.ok(parse(bad)[0].warn.length);
    assert.ok(parse({...sample(),unchanged:true})[0].warn.length);
    for (const text of ['劲 -55','劲 999','不明 50']) {
        bad.stats[2].text=text;
        const [row]=parse(bad);
        assert.ok(row.warn.length || api.validate(row));
    }
    assert.throws(()=>api.parse({items:[]}));
    assert.throws(()=>parse({...sample(),stats:[null]}));
    assert.equal(parse({...sample(),image:'https://example.org'})[0].image,'');
});

test('a second tab changing the library or a quota failure leaves the original records intact',()=>{
    const store=storage(),rows=parse(sample());
    rows[0].selected=true;
    store.setItem(db,'[]');
    assert.throws(()=>commit(store,rows),/装备库发生变化/);
    store.setItem(db,baseline);
    const set=store.setItem;
    store.setItem=(key,val)=>{ if (key===db) throw Error('quota'); set(key,val); };
    assert.throws(()=>commit(store,rows),/quota/);
    assert.equal(store.getItem(db),baseline);
    assert.equal(store.getItem(status),'{"1":{}}');
    store.removeItem(status);
    assert.throws(()=>commit(store,rows),/quota/);
    assert.equal(store.getItem(status),null);
});

test('a low-level scan retains the marked substat without a separate eligibility flag',()=>{
    const store=storage(), rows=parse({...sample(),title:lines('伞 96级 紫装')});
    assert.equal(api.validate(rows[0]),'');
    rows[0].selected=true;
    commit(store,rows);
    const item=JSON.parse(store.getItem(db))[1];
    assert.equal(item.level,96);
    assert.ok(!('isTransmutable' in item));
    assert.equal(JSON.parse(store.getItem(status))[item.id].subStatIndex,0);
    rows[0].stats[1]={type:'',value:''};
    assert.match(api.validate(rows[0]),/转律位置/);
});

test('survival affixes use zero-value slots and retain the raw OCR text and transfer index',()=>{
    const store=storage();
    const rows=parse({...sample(),stats:lines('御 55.2','气血最大值 4484','体 77.3','[转]精准率 7.0%','外功防御 38','外功抗性 17.6')});
    const row=rows[0];
    assert.equal(api.validate(row),'');
    assert.match(row.raw,/气血最大值 4484/);
    row.selected=true;
    commit(store,rows);
    const item=JSON.parse(store.getItem(db))[1];
    assert.deepEqual(item.mainStat,{type:'生存类词条',value:0,isPercent:false});
    assert.deepEqual(item.subStats.map(s=>s.type),['生存类词条','生存类词条','精准率','生存类词条']);
    assert.equal(item.dingyinStat.type,'外功抗性');
    assert.equal(JSON.parse(store.getItem(status))[item.id].subStatIndex,2);
    assert.ok(api.validate(parse({...sample(),stats:lines('未知防御 30','气血最大值 4484','体 77.3','精准率 7.0%','外功防御 38')})[0]));
});

test('skip incomplete gear in older files and retain original indexes and transfer positions',()=>{
    const store=storage(), plain=sample();
    plain.stats[1].text='最大外功攻击 77.8';
    const rows=parse(plain,{...plain,stats:plain.stats.slice(0,1)},sample(1),
        {...plain,stats:plain.stats.filter((_,i)=>i!==4)});
    assert.deepEqual(rows.map(r=>r.index),[0,2]);
    assert.deepEqual(rows.map(r=>r.transfer),[0,1]);
    for(const r of rows) r.selected=true;
    assert.equal(commit(store,rows),2);
    const [,full,marked]=JSON.parse(store.getItem(db));
    const map=JSON.parse(store.getItem(status));
    assert.equal(Object.hasOwn(map,full.id),false);
    assert.equal(Object.hasOwn(full,'subStatIndex'),false);
    assert.equal(map[marked.id].subStatIndex,0);
});

test('equipped and backpack scans share deduplication, optional dingyin and unchanged loadouts',()=>{
    const store=storage(), sim='game_sim_data_'+account;
    store.setItem(sim,'{"equippedItems":{"1":{"id":1}}}');
    const noTone={...sample(),stats:sample().stats.slice(0,5)};
    const rows=parse({...noTone,source:'equipped'},{...noTone,source:'backpack'},sample(2));
    assert.deepEqual(rows.map(r=>r.source),['equipped','backpack','']);
    api.assess(rows,[]);
    assert.deepEqual(rows.map(r=>r.duplicate),[false,true,false]);
    assert.deepEqual(rows[0].warn,[]);
    rows[0].selected=true;
    assert.equal(commit(store,rows),1);
    const gear=JSON.parse(store.getItem(db))[1];
    assert.equal(gear.subStats.length,4);
    assert.equal(gear.dingyinStat,null);
    assert.ok(!('source' in gear));
    assert.equal(store.getItem(sim),'{"equippedItems":{"1":{"id":1}}}');
});

test('only five ordinary affixes are accepted, including after manual edits',()=>{
    const store=storage(), item=sample();
    assert.deepEqual(parse({...item,stats:[]},{...item,stats:item.stats.slice(0,4)},
        {...item,stats:[...item.stats,...lines('劲 20.0')]}),[]);
    const rows=parse(item);
    rows[0].stats[4]={type:'',value:''};
    rows[0].selected=true;
    assert.throws(()=>commit(store,rows),/4 条副词条/);
    assert.equal(store.getItem(db),baseline);
    assert.equal(store.getItem(status),'{"1":{}}');
});

test('conflicting, malformed and misplaced transfer tags require a manual choice',()=>{
    for(const i of [0,1,2,5]){
        const item=sample();
        item.stats[i].text='[转]'+item.stats[i].text;
        const [row]=parse(item);
        assert.equal(row.transfer,null);
        assert.match(api.validate(row),/转律位置/);
        row.transfer=0;
        assert.equal(api.validate(row),'');
    }
});

test('extra OCR noise does not displace five recognized affixes or set a transfer',()=>{
    const item=sample();
    item.stats.splice(1,0,...lines('套装 1/4'));
    const [row]=parse(item);
    assert.equal(row.transfer,1);
    assert.equal(row.stats[1].type,'最大外功攻击');
    assert.equal(api.validate(row),'');
    assert.ok(row.warn.length);
    item.stats[1].text='[转]未知 12';
    assert.match(api.validate(parse(item)[0]),/转律位置/);
});
