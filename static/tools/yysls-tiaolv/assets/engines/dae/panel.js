// 装备层只交付当前方案的有效穿戴。上游比例用小数，本站输入与面板用百分数。
window.DaePanel = (() => {
    "use strict";
    const model = window.DaeModel, config = window.DaeConfig;
    const slots = {weapon1:1,weapon2:2,ring:10,pendant:11,head:3,chest:4,hands:5,legs:8};
    const labels = Object.fromEntries(Object.entries(config.aliases).map(([key,name])=>[name,key]));
    labels.全奇术增伤 = "全奇术增伤";

    function affix(stat, school, source) {
        const description = config.statName(stat.type,school);
        const value = Number(stat.value) || 0;
        return {description, source, value:model.isPercentAffix(description) ? value/100 : value};
    }
    function translate(options) {
        const items = [];
        const max = config.metadata.maxValues;
        const full = [4*max.外功穿透,0,4*max.指定武学技能增伤];
        const custom = options.loanDingyin && options.loanDingyinValue?.some(Number)
            && full.some((v,i) => Math.abs(v-Number(options.loanDingyinValue[i] || 0)) > 1e-8);
        for (const [key,slot] of Object.entries(slots)) {
            const item = options.equippedItems?.[key];
            if (!item) continue;
            const affixes = [];
            const add = (s,source) => {
                if (s?.type && !["无","生存向","生存类词条"].includes(s.type)) affixes.push(affix(s,options.className,source));
            };
            // 原装备按实际录入值算。承音模拟和转律方案已在候选生成时换好词条。
            add(item.mainStat,"首词条");
            for (const s of item.subStats || []) add(s,"调律");
            if (!custom) add(item.dingyinStat,"定音");
            const translated = {slot,chengyin:!!item.isChengyin,quality:item.isPurple ? "purple" : "gold",affixes};
            translated.affixes = model.applyLoan(translated, {
                dingyin:!!options.loanDingyin && !custom,
                affix:!!options.classInputOverrides?.loan_affix
            });
            items.push(translated);
        }
        const extra = [];
        if (custom) {
            const [pen,element,bonus] = options.loanDingyinValue || [];
            for (const [type,value] of [["外功穿透",pen],["属攻穿透",element],["指定武学技能增伤",bonus]]) {
                if (value) extra.push(affix({type,value},options.className,"定音"));
            }
        }
        for (const mod of [options.modifiers || []].flat()) {
            if (!mod?.type) continue;
            const a = affix(mod, options.className,"调律");
            if (mod.operation === "remove") {
                let rest = a.value;
                for (const item of items) for (const current of item.affixes) {
                    if (current.description !== a.description) continue;
                    const delta = Math.min(rest,current.value);
                    current.value -= delta;
                    rest -= delta;
                }
            } else extra.push(a);
        }
        if (extra.length) items.push({slot:0,affixes:extra});
        return items;
    }

    function display(raw) {
        const panel = {};
        for (const [name,value] of Object.entries(raw)) {
            const rate = model.RATE_DIVISORS[name];
            if (rate?.cap) {
                const yellow = model.whiteToYellowRate(name,value*100);
                panel["实际"+name] = model.applyRateCapValue(name,yellow);
                panel[name+"溢出"] = Math.max(0,yellow-rate.cap)*rate.divisor;
            } else {
                const amount = model.pzToEffectiveValue(name,value);
                panel[labels[name] || name] = model.isPercentAffix(name) ? amount*100 : amount;
            }
        }
        const crit = panel.实际会心率 + (panel.直接会心率 || 0);
        const intent = panel.实际会意率 + (panel.直接会意率 || 0);
        const precision = panel.实际精准率;
        panel.最终生效会心率 = precision * crit / 100;
        panel.最终生效会意率 = intent;
        panel.最终生效擦伤率 = Math.max(0,(100-precision)*(100-intent)/100);
        panel.最终生效普伤率 = Math.max(0,100-panel.最终生效会心率-intent-panel.最终生效擦伤率);
        return panel;
    }

    function calculate(options, ctx) {
        const raw = model.buildPanelAttrMap({
            selectedFlow:ctx.id, xinfaLoadout:ctx.xinfaLoadout,
            talentsEnabled:options.talentsEnabled ?? !options.classInputOverrides?.disable_talents, equipments:translate(options)
        }, () => ctx.set, () => ctx.bow);
        return {raw, panel:display(raw)};
    }

    // 手填模式接受已折算的最终值。以当前流派表的单位还原，避免二次折算。
    function fromDisplay(panel, ctx) {
        const raw = {};
        for (const [key,value] of Object.entries(panel)) {
            if (!Number.isFinite(value) || key.startsWith("最终生效") || key.endsWith("溢出") || key.startsWith("_")) continue;
            const name = config.statName(key.replace(/^实际/,""),ctx.name);
            const rule = model.RATE_DIVISORS[name];
            if (rule?.cap) {
                const base = rule.baseline || 0;
                raw[name] = (value <= base ? value : base + (value-base)*rule.divisor)/100;
            } else {
                raw[name] = value / (model.isPercentAffix(name) ? 100 : 1) / model.pzToEffectiveValue(name,1);
            }
        }
        return {raw,panel};
    }
    return {calculate, fromDisplay};
})();
