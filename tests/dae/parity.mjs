// Compare the app contract to a separate instance of the original calculator.
// With no source folder, check against the saved reference outputs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';

const assets = new URL('../../static/tools/yysls-tiaolv/assets/', import.meta.url);
const json = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const fixture = new URL('expected.json', import.meta.url);
const source = process.argv[2];
const expected = source ? {} : json(fixture);
const manifest = json(new URL('engines/dae/manifest.json', assets));
globalThis.window = globalThis;
await import(new URL('js/equipment-schema.js',assets));
for (const name of ['tables','model','config','panel','damage']) await import(new URL('engines/dae/'+name+'.js',assets));
await import(new URL('js/engine-runtime-adapter.js',assets));
const runtime = window.YYSLSCalculation;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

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
    const app = read('app.js');
    function extract(start,end) {
        const i = app.indexOf('function '+start+'(');
        assert(i>=0 && app.indexOf('function '+end+'(',i)>i);
        run(app.slice(i,app.indexOf('function '+end+'(',i)));
    }
    extract('isLoanAffixOn','countLoanTargets');
    extract('buildPanelAttrMap','resolveCurrentSectName');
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
        return {raw:buildPanelAttrMap(),result,xinfa:loadout.map(x=>x.name)};
    }`);
}
const compare = source && reference();
const slots = ['weapon1','weapon2','ring','pendant','head','chest','hands','legs'];
function prepare(variant, school) {
    const equippedItems={}, list=[];
    for (const [i,slot] of slots.entries()) {
        if(variant===2 && i>1) break;
        const isPurple=variant===1 && i%2===0;
        const item=equippedItems[slot]={id:i+1,isPurple,isChengyin:i%3===0,level:120,subStats:[]};
        const affixes=[];
        list.push({chengyin:i%3===0,slot:[1,2,10,11,3,4,5,8][i],quality:isPurple?'purple':'gold',affixes});
        function add(source,type,value,description=type,percent=false) {
            const stat={type,value,isPercent:percent};
            if(source==='调律') item.subStats.push(stat);
            else item[source==='定音'?'dingyinStat':'mainStat']=stat;
            affixes.push({source,description,value:percent?value/100:value});
        }
        if (i<4) add('首词条',i%2?'最大外功攻击':'最小外功攻击',110.4+i);
        else add('首词条','会意率',6.3,undefined,true);
        add('调律',['劲','势','敏'][i%3],56+i);
        add('调律','精准率',variant===1?16.4:7.3,undefined,true);
        add('调律','会心率',8.6,undefined,true);
        if (i<2) {
            const weapon = DaeModel.FLOW_WEAPONS[DaeModel.PROFESSIONS.find(p=>p.style===school).id][i];
            const alias = {'绳镖':'绳标'}[weapon] || weapon;
            const upstream = {'拳甲':'手甲','鼓':'舞绫鼓'}[weapon] || weapon;
            add('调律',alias+'武学增效',9+i,upstream+'武学增伤',true);
        } else if(i<4) add('调律','全武学增效',4.6,undefined,true);
        else if(i<6) add('调律','全奇术增伤',12.5,undefined,true);
        else add('调律','对首领单位增伤',4.6,undefined,true);
        if(i<4) add('定音','外功穿透',13.4);
        else add('定音','指定武学技能增伤',7.8,'指定武学增效',true);
    }
    return {equippedItems,list};
}
let cases=0;
for (const className of runtime.config.classes.CLASSES) {
    for (const {key:flowVersion} of runtime.metadata.classTableVersions[className]) {
        for(let v=0;v<4;v++) {
            const key=[className,flowVersion,v].join('/');
            const {equippedItems,list}=prepare(v,className);
            const before=JSON.stringify(equippedItems);
            const ref=compare && compare(className,flowVersion,list,['huixin','jingzhun','none','huiyi'][v],
                [undefined,'feisun','none','liuhuo'][v],v===1?'唐刀':'陌刀',v);
            if (ref) {
                const {adps,rdps,rate,total}=ref.result;
                expected[key]={xinfa:ref.xinfa,dps:adps,rdps,graduationRate:rate*100,totalDamage:total};
            }
            const target=expected[key];
            const opts={className,flowVersion,equippedItems,bow:['crit','precision','none','intent'][v],
                setName:[undefined,'飞隼','无','流火'][v],xinfa:target.xinfa,loanDingyin:v===3,
                classInputOverrides:{loan_affix:v===1?1:0,output_mode:v===1?1:0,disable_talents:v===2?1:0}};
            const ctx=DaeConfig.context(opts);
            assert.deepEqual(ctx.xinfaLoadout.map(x=>x.name),Array.from(target.xinfa),key);
            const values=DaePanel.calculate(opts,ctx);
            const book=runtime.exportClassInputData(opts);
            assert(fs.existsSync(new URL('../excels/dae/'+book.workbookName,assets)));
            if(ref) {
                assert.deepEqual(values.raw,JSON.parse(JSON.stringify(ref.raw)),key+' panel');
                assert.deepEqual(Object.fromEntries(book.fields.map((x,i)=>[x,book.values[i]])),
                    JSON.parse(JSON.stringify(ref.result.override)),key+' Excel');
            }
            const direct=runtime.calculate(opts);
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
assert.equal(cases,84);
if(source && process.argv.includes('--save')) fs.writeFileSync(fixture,JSON.stringify(expected,null,2)+'\n');
console.log('大鹅家 '+manifest.version+' — '+cases+' cases matched '+(source?'upstream scripts':'reference fixtures'));
