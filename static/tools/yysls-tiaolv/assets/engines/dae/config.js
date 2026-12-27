// 将游戏内名字与本站历史存档中的名字对应。每次计算都显式选定版本和输出模式。
window.DaeConfig = (() => {
    "use strict";
    const model = window.DaeModel, tables = window.DaeTables, schema = window.EquipmentSchema;
    const names = { 绳标: "绳镖", 拳甲: "手甲", 鼓: "舞绫鼓" };
    const aliases = { 指定武学技能增伤: "指定武学增效", 单体类奇术增伤: "全奇术增伤", 群体类奇术增伤: "全奇术增伤" };
    const weapons = {};
    for (const weapon of schema.WEAPON_TYPES) {
        weapons[weapon.name === "绳标" ? "绳镖" : weapon.name] = weapon.id;
        aliases[weapon.stat] = (names[weapon.name] || weapon.name) + "武学增伤";
    }
    const statName = (key, school) => key === "属攻穿透" ? school.slice(0, 2) + "穿透" : aliases[key] || key;
    const xinfaAliases = { 无名剑法: "无名心法", 穿喉决: "穿喉诀", 霜天百夜: "霜天白夜", 绳舟行木: "绳木行舟" };
    const flows = new Map(model.PROFESSIONS.map(p => [p.style, p.id]));
    const sets = new Map(model.FLOW_SETS.map(x => [x.name.replace(/套装$/, ""), x]));
    const bows = {
        precision: "jingzhun", crit: "huixin", intent: "huiyi",
        precision_crit: "jingzhun_huixin", crit_intent: "huixin_huiyi"
    };
    const metadata = {
        version:tables.version, classTableVersions: {}, classRotationStats: {}, maxValues: {}, chengyinValues: {},
        classExtraInputs: { 裂石钧: [{field:"output_mode", label:"输出模式", default:0, choices:["陌刀","唐刀"]}] }
    };
    const classes = { CLASSES: [...flows.keys()], WEAPON_RULES:{}, DEFAULT_SETS:{}, XINFA_RULES:{}, XINFA_LOCKED:{}, ROTATIONS:{} };
    classes.AVAILABLE_CLASSES = [...classes.CLASSES, "pvp"];
    const allXinfa = new Set();
    const versionOf = (name, key) => tables.alternate[name]?.[key] || tables.schools[name];

    function context(options) {
        const name = options.className, id = flows.get(name);
        if (!id) throw new Error("没有对应的流派表格：" + name);
        const table = versionOf(name, options.flowVersion);
        const mode = Number(options.classInputOverrides?.output_mode) === 1 ? "唐刀" : "陌刀";
        model.select(table.meta.ver, mode);
        const list = model.getXinfaForFlow(id, table.meta.ver, mode);
        const defaults = model.getDefaultXinfaLoadout(id, list);
        const choices = defaults.map(x => x?.group ? list.filter(y => y.group === x.group) : [x]);
        const requested = (options.xinfa || []).map(x => xinfaAliases[x] || x);
        const used = new Set();
        const xinfaLoadout = choices.map((group, index) => {
            const available = group.filter(x => !used.has(x.name));
            const picked = available.find(x => x.name === requested[index])
                || available.find(x => requested.includes(x.name))
                || available.find(x => x.name === defaults[index].name) || available[0] || defaults[index];
            used.add(picked.name);
            return picked;
        });
        const set = options.setName === "无" ? null : sets.get(options.setName) || model.getFlowSet(model.FLOW_SET_DEFAULTS[id]);
        const bow = options.bow === "none" ? null : model.getBow(bows[options.bow] || "huixin");
        return { name, id, armory:options.armory, table, mode, set, bow, choices, xinfaLoadout };
    }

    // Workbook defaults are reference inputs. The calculated baseline is the sheet's own ADPS.
    function referenceRows(cells) {
        const rows = [];
        const fmt = value => Number(value.toFixed(2));
        for (let r = 2; r <= 7; r++) {
            const name = cells["A"+r], min = cells["B"+r], max = cells["C"+r], pen = cells["D"+r];
            if (!name) continue;
            if (min || max) rows.push([name+"攻击", fmt(min || 0)+" – "+fmt(max || 0)]);
            if (pen) rows.push([name+"穿透", fmt(pen)]);
        }
        for (let r = 8; r <= 23; r++) {
            const label = cells["A"+r], value = cells["B"+r];
            if (label && /率|定音|增$|加成/.test(label) && !/固伤|食物/.test(label)
                && Number.isFinite(value)) rows.push([label,fmt(value*100)+"%"]);
        }
        return rows;
    }

    for (const [name,id] of flows) {
        (metadata.classExtraInputs[name] ||= []).push({field:"disable_talents", label:"流派天赋", default:0, choices:["开启","关闭"]},
            {field:"loan_affix", label:"承音词条", default:0, choices:["实际值","贷款满值"]});
        const entries = tables.versions[name].map(key => {
            const table = versionOf(name,key);
            const flowName = name + "@" + key;
            const info = {version:table.file.replace(/\.xlsx$/, ""), author:"大鹅家", referenceRows:referenceRows(table.meta.cells), useTime:table.meta.cells.I8,
                baselineDps:table.meta.base, baseline:table.meta.base * (table.meta.cells.I8 || 1), rotation:[],skillDatabase:{}};
            metadata.classRotationStats[flowName] = info;
            const current = table === tables.schools[name];
            if (current) classes.ROTATIONS[name] = info;
            for (const mode of ["陌刀","唐刀"]) {
                model.select(key,mode);
                for (const x of model.getXinfaForFlow(id)) allXinfa.add(x.name);
            }
            return {key,flowName,label:table.meta.stage+"阶 v"+key,default:current};
        });
        metadata.classTableVersions[name] = entries;
        const c = context({className:name});
        classes.DEFAULT_SETS[name] = c.set.name.replace(/套装$/, "");
        classes.WEAPON_RULES[name] = model.FLOW_WEAPONS[id].map(w => weapons[w]);
        classes.XINFA_RULES[name] = {default:c.xinfaLoadout.map(x => x.name), extra:[]};
        classes.XINFA_LOCKED[name] = c.xinfaLoadout.filter(x => x.fixed === "fixed").map(x => x.name);
    }
    const keys = ["最小无相攻击","最大无相攻击","外功抗性",...schema.BASE_SUB_STATS, ...schema.WEAPON_TYPES.map(w=>w.stat),
        "单体类奇术增伤","群体类奇术增伤","全武学增效","对首领单位增伤","对玩家单位增效","全奇术增伤","外功穿透","属攻穿透","无相穿透","指定武学技能增伤"];
    for (const key of keys) {
        const type = statName(key,"鸣金");
        const unit = model.isPercentAffix(type) ? 100 : 1;
        const max = flag => Number((model.getAffixMaxValue(type,"",flag)*unit).toFixed(5));
        metadata.maxValues[key] = max(false);
        metadata.chengyinValues[key] = max(true);
    }
    const common = {
        MAX_VALUES:metadata.maxValues, XINFA_LIST:[...allXinfa], GENERIC_XINFA:[],
        BOW_NAMES:Object.fromEntries(Object.entries(bows).map(([key,id]) => [key,model.getBow(id).name])),
        SET_DATA:Object.fromEntries([...sets].map(([k,v])=>[k,v.fixed]).concat([["无",{}]])),
        SEASON_STATS:{"赛季抗性":model.RATE_DIVISORS.会心率.divisor,"当前是上半赛季":false}
    };
    return { common,classes,metadata,context,statName,aliases };
})();
