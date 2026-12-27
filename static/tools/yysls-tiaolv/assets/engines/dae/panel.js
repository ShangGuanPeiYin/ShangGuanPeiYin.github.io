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
    function oneItem(item, slot, options, custom) {
        const affixes = [];
        function add(stat, source) {
            if (stat?.type && !["无","生存向","生存类词条"].includes(stat.type)) {
                affixes.push(affix(stat, options.className, source));
            }
        }
        // 原装备按实录值计算。搜索传入的装备已包含方案中选择的承音和转律。
        add(item.mainStat,"首词条");
        for (const s of item.subStats || []) add(s,"调律");
        if (!custom) add(item.dingyinStat,"定音");
        const translated = {slot,chengyin:!!item.isChengyin,quality:item.isPurple ? "purple" : "gold",affixes};
        translated.affixes = model.applyLoan(translated, {
            dingyin:!!options.loanDingyin && !custom,
            affix:!!options.classInputOverrides?.loan_affix
        });
        return translated;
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
            items.push(oneItem(item, slot, options, custom));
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

    // 白值只供界面查看，与这次计算的面板同寿命，不参与枚举、导出或缓存键。
    const whiteByPanel = new WeakMap();
    function whiteRates(panel, source = panel) {
        const original = whiteByPanel.get(source);
        if (!original) return;
        const rates = {};
        // 手填修正会复制面板。只显示仍对应原计算结果的白值，不从封顶值反推。
        for (const [name, rate] of Object.entries(original)) {
            if (panel["实际"+name] === rate.actual && panel[name+"溢出"] === rate.overflow) rates[name] = rate.value;
        }
        return rates;
    }
    function display(raw) {
        const panel = {}, white = {};
        for (const [name,value] of Object.entries(raw)) {
            const rate = model.RATE_DIVISORS[name];
            if (rate?.cap) {
                const yellow = model.whiteToYellowRate(name,value*100);
                panel["实际"+name] = model.applyRateCapValue(name,yellow);
                panel[name+"溢出"] = Math.max(0,yellow-rate.cap)*rate.divisor;
                white[name] = {value:value*100, actual:panel["实际"+name], overflow:panel[name+"溢出"]};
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
        whiteByPanel.set(panel,white);
        return panel;
    }

    function calculate(options, ctx) {
        const raw = model.buildPanelAttrMap({
            selectedFlow:ctx.id, xinfaLoadout:ctx.xinfaLoadout,
            talentsEnabled:options.talentsEnabled ?? !options.classInputOverrides?.disable_talents, equipments:translate(options)
        }, () => ctx.set, () => ctx.bow);
        return {raw, panel:display(raw)};
    }

    // 单次搜索内装备对象不可变。分槽缓存，换角色、版本、弓或心法时由调用方新建上下文。
    function createSearch(ctx, options) {
        if (options.modifiers || (options.loanDingyin && options.loanDingyinValue?.some(Number))) {
            return equippedItems => calculate({...options, equippedItems}, ctx);
        }
        const enabled = options.talentsEnabled ?? !options.classInputOverrides?.disable_talents;
        const sum = model.createPanel(ctx, enabled);
        const cache = Object.entries(slots).map(([key, slot]) => ({key, slot, items:new WeakMap()}));
        const compiled = [];
        return (equippedItems, needsPanel) => {
            compiled.length = 0;
            for (let i = 0; i < cache.length; i++) {
                const {key,slot,items} = cache[i];
                const item = equippedItems[key];
                if (!item) continue;
                let code = items.get(item);
                if (!code) {
                    code = model.compileItem(oneItem(item, slot, options, false));
                    items.set(item, code);
                }
                compiled.push(code);
            }
            const raw = sum(compiled);
            const panel = needsPanel ? {
                最小外功攻击:raw.最小外功攻击,
                最大外功攻击:raw.最大外功攻击,
                实际精准率:model.rate("精准率", raw.精准率),
                实际会心率:model.rate("会心率", raw.会心率),
                实际会意率:model.rate("会意率", raw.会意率)
            } : null;
            return {raw, panel};
        };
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
    return {calculate, fromDisplay, createSearch, whiteRates};
})();
