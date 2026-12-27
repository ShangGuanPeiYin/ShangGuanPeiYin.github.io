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
