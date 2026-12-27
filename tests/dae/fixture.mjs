// The two mixed bows use the same gear, set and talents as case 0.
export const variants = [
    {bow:'crit', bowId:'huixin'},
    {bow:'precision', bowId:'jingzhun', setName:'飞隼', setId:'feisun'},
    {bow:'none', bowId:'none', setName:'无', setId:'none'},
    {bow:'intent', bowId:'huiyi', setName:'流火', setId:'liuhuo'},
    {bow:'precision_crit', bowId:'jingzhun_huixin'},
    {bow:'crit_intent', bowId:'huixin_huiyi'}
];

const slots = ['weapon1','weapon2','ring','pendant','head','chest','hands','legs'];
export function prepare(variant, school, model=globalThis.DaeModel) {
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
            const weapon = model.FLOW_WEAPONS[model.PROFESSIONS.find(p=>p.style===school).id][i];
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

// Perturb both the local representation and the native reference representation
// in parallel. No production conversion or calculator is used to build these rows.
export function variedOutfit(index, school, random) {
    const result=prepare(0,school);
    const types=[
        ['劲',96],['势',96],['敏',96],['最大外功攻击',150],['最小外功攻击',150],
        ['最大无相攻击',85],['最小无相攻击',85],['最大'+school.slice(0,2)+'攻击',85],
        ['最小'+school.slice(0,2)+'攻击',85],['会心率',17.3,true],['会意率',8.65,true],
        ['精准率',17,true],['全武学增效',6.11,true],['对首领单位增伤',6.39,true]
    ];
    const round=n=>Math.round(n*100)/100;
    for(const [i,item] of Object.values(result.equippedItems).entries()) {
        const other=result.list[i];
        item.isPurple=random()<0.2;
        other.quality=item.isPurple?'purple':'gold';
        item.isChengyin=other.chengyin=random()<0.5;
        for(const [j,stat] of [item.mainStat,...item.subStats,item.dingyinStat].entries()) {
            const a=other.affixes[j];
            if (j>0 && j<5 && (index===0 || random()<0.8)) {
                const [type,max,percent=false]=index===0 ? types[9+(i+j)%3] : types[Math.floor(random()*types.length)];
                stat.type=a.description=type;
                stat.isPercent=percent;
                stat.value=index===0 ? max : round(max*random());
            } else stat.value=round(stat.value*(0.3+0.7*random()));
            a.value=stat.isPercent ? stat.value/100 : stat.value;
        }
        if (random()<0.25) {
            item.dingyinStat=null;
            other.affixes.pop();
        }
    }
    return result;
}
