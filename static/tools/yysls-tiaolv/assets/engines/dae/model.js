// 只读面板数据 → 角色属性 → 计算表输入。公式执行由独立编译模块负责。
window.DaeModel = (() => {
    "use strict";
    const d = window.DaeStats, tables = window.DaeTables;
    const schools = new Map(d.professions.map(p => [p.id, p]));
    const aliases = new Map(d.aliases);
    const canonical = name => aliases.get(name) || name;
    const sets = new Map(d.sets.map(x => [x.id, x]));
    const bows = new Map(d.bows.map(x => [x.id, x]));
    const getFlowSet = id => sets.get(id) || null;
    const getBow = id => bows.get(id) || null;
    const resist = new Set(d.resist.map(canonical));
    const weaponMax = new RegExp(d.weaponMax);
    const weaponLabel = new RegExp(d.weaponLabel);
    const gainDivisor = d.config.gainResistDivisor;
    // 旧调用方可以显式选择默认版本。计算闭包只使用创建时的上下文。
    let version, output = "陌刀";
    function select(ver, mode) {
        version = ver;
        output = mode;
    }

    function getXinfaForFlow(id, ver = version, mode = output) {
        const name = schools.get(id)?.style;
        const patch = d.patches[name]?.[ver || tables.schools[name]?.meta.ver];
        const list = (d.xinfa[id] || []).filter(x =>
            (!x.mode || x.mode === mode) && !patch?.drop?.includes(x.name));
        for (const [group, first] of Object.entries(patch?.head || {})) {
            const pos = list.findIndex(x => x.group === group);
            const preferred = list.findIndex(x => x.group === group && x.name === first);
            if (preferred > pos) list.splice(pos, 0, ...list.splice(preferred, 1));
        }
        return list;
    }

    function getDefaultXinfaLoadout(id, list = getXinfaForFlow(id)) {
        const locked = [], free = [], groups = new Map();
        for (const x of list) {
            if (x.fixed === "fixed") locked.push(x);
            else if (!x.group) free.push(x);
            else if (!groups.has(x.group)) groups.set(x.group, x);
        }
        const items = [...locked, ...groups.values(), ...free];
        return Array.from({length:d.slots}, (_, i) => items[i] || null);
    }

    const skill = name => /[·・]/.test(name) && /增伤|增疗|增效/.test(name);
    const isPercentAffix = name => /精准率|会心率|会意率|增伤|增效|增疗|伤害加成/.test(canonical(name));
    function getAffixMaxValue(name, format, transferred) {
        const key = String(name || "").replace(/\s/g, "");
        const col = transferred ? 1 : 0;
        if (Object.hasOwn(d.limits, key)) return d.limits[key][col];
        // 仅历史存档、自定义词条需要按同类名称查表。
        if (skill(key)) return d.limits.指定武学增效[0];
        if (/穿透/.test(key)) return d.limits.外功穿透[0];
        if (/攻击/.test(key) && /最小|最大/.test(key)) return d.limits.最大外功攻击[col];
        for (const rate of ["精准率","会心率","会意率"]) if (key.includes(rate)) return d.limits[rate][col];
        if (key.includes("指定武学增效")) return d.limits.指定武学增效[col];
        if (key.includes("奇术")) return d.limits.全奇术增伤[col];
        if (/全武学增|全武增/.test(key)) return d.limits.全武学增效[col];
        if (/首领|玩家/.test(key)) return d.limits.对首领单位增伤[col];
        if (/武学|增伤|增效|伤害/.test(key)) return d.limits.剑武学增伤[col];
        return format?.includes("%") ? d.fallbackPercent : d.config.affixMaxValue;
    }

    function applyLoan(equip, loan) {
        const affixes = equip?.affixes || [];
        if (!equip || (!loan.dingyin && !(loan.affix && equip.chengyin))) return affixes;
        const pen = d.left.includes(equip.slot);
        let hasTone = false;
        const projected = affixes.map(a => {
            const tone = a.source === "定音";
            const reroll = loan.affix && equip.chengyin && (a.source === "首词条" || a.source === "调律");
            if (!reroll && !(tone && loan.dingyin)) return a;
            if (tone) hasTone = true;
            const description = tone && pen ? "外功穿透" : a.description;
            if (!description || d.noMax.includes(canonical(description))) return a;
            const value = getAffixMaxValue(description, "", !tone && equip.chengyin);
            if (!value || (description === a.description && value === Number(a.value))) return a;
            return {...a, description, value, maxValue:value, __loanMax:true,
                ...(tone && pen ? {__loanDingyinPen:true} : {})};
        });
        if (loan.dingyin && !hasTone) {
            const description = pen ? "外功穿透" : "指定武学增效";
            const value = getAffixMaxValue(description, "", false);
            projected.push({description, value, source:"定音", maxValue:value, ratio:100, order:99,
                __loanMax:true, __loanSynthesized:true, [pen ? "__loanDingyinPen" : "__loanDingyinSkill"]:true});
        }
        return projected;
    }

    const pzToEffectiveValue = (name, value) => resist.has(canonical(name)) ? value / gainDivisor : Number(value);
    function whiteToYellowRate(name, value) {
        const rule = d.rates[name];
        if (!Number.isFinite(value)) return 0;
        if (!rule || value <= rule.baseline) return value;
        const base = rule.baseline ?? 0;
        return base + (value - base) / rule.divisor;
    }
    const applyRateCapValue = (name, value) => Math.min(value, d.rates[name]?.cap ?? Infinity);
    const rate = (name, value) => applyRateCapValue(name, whiteToYellowRate(name, value * 100));
    const asUnit = (value, pct) => pct && Math.abs(value) >= 1.5 ? value / 100 : value;
    const add = (map, key, value) => { map[key] = (map[key] || 0) + value; };
    const conversions = Object.entries(d.convert).flatMap(([dim, rules]) =>
        Object.entries(rules).map(([key, coeff]) => ({dim, key, coeff, scale:key.endsWith("率") ? 0.01 : 1})));

    // 每件装备只保留有序增量。重复词条不得预先求和，以免改变舍入顺序。
    function compileItem(item) {
        const entries = [];
        for (const a of item.affixes) {
            const tone = a.source === "定音";
            let key = canonical(a.description);
            if (!key) continue;
            if (tone && skill(key)) key = "指定武学增效";
            const value = asUnit(Number(a.value) || 0, isPercentAffix(key));
            const kind = weaponMax.test(key) ? 1 : tone && key === "外功穿透" ? 2 : 0;
            entries.push({key, value, kind});
        }
        const base = d.gear[item.slot]?.[item.quality === "purple" ? "purple" : "gold"];
        if (base) for (const [key, value] of Object.entries(base)) entries.push({key, value, kind:0});
        return entries;
    }

    function createPanel({id, xinfaLoadout, set, bow}, talentsEnabled) {
        const base = {...d.base}, books = {};
        if (d.config.flowBaseAttrsEnabled) Object.assign(base, d.sects[schools.get(id)?.sect]);
        for (const book of xinfaLoadout || []) {
            for (const {name, value} of book?.attrs || []) {
                const key = canonical(name);
                add(books, key, asUnit(value, /率$|加成$|增伤$|增效$|增疗$/.test(key)));
            }
        }
        for (const key in books) add(base, key, books[key]);
        const dynamics = [], extra = [];
        if (talentsEnabled !== false) {
            for (const rule of d.talents[id] || []) {
                if (rule.fixed) extra.push(...Object.entries(rule.fixed));
                else dynamics.push(rule);
            }
        }
        for (const cfg of [set, bow]) {
            if (!cfg) continue;
            for (const [name, value] of Object.entries(cfg.fixed)) {
                extra.push([canonical(name), asUnit(value, isPercentAffix(name))]);
            }
        }
        return items => {
            const raw = {...base}, boosts = {};
            let penetration = 0;
            for (let i = 0; i < items.length; i++) {
                const entries = items[i];
                for (let j = 0; j < entries.length; j++) {
                    const {key, value, kind} = entries[j];
                    if (!kind) add(raw, key, value);
                    else if (kind === 2) penetration += value;
                    else if (boosts[key] === undefined || value > boosts[key]) boosts[key] = value;
                }
            }
            for (const key in boosts) add(raw, key, boosts[key]);
            for (const rule of dynamics) {
                const bonus = Math.min(Math.max(0, raw[rule.dim] || 0) * rule.perPoint, rule.cap);
                add(raw, rule.attr, rule.isPct ? bonus / 100 : bonus);
            }
            for (let i = 0; i < extra.length; i++) add(raw, extra[i][0], extra[i][1]);
            if (id) for (const {dim, key, coeff, scale} of conversions) {
                if (raw[dim]) add(raw, key, raw[dim] * coeff * scale);
            }
            if (raw.外功穿透 || penetration) add(raw, "外功穿透", penetration / gainDivisor);
            return raw;
        };
    }

    function buildPanelAttrMap(state, pickSet, pickBow) {
        const id = state.selectedFlow;
        const sum = createPanel({id, xinfaLoadout:state.xinfaLoadout, set:pickSet(id), bow:pickBow(id)}, state.talentsEnabled);
        return sum(state.equipments.map(compileItem));
    }

    // 同一张表的输入位置与公式列固定，按版本缓存，不依赖全局选中的流派。
    const layouts = new WeakMap();
    function layout(table) {
        if (layouts.has(table)) return layouts.get(table);
        const {cells, dv = {}} = table.meta;
        const formulas = new Set();
        const force = new Set(["B7","C7","D7","D2","E2"]);
        for (const block of table.sheets.期望.blocks) {
            for (const row of block.rows) {
                if (row > 11) continue;
                for (const col of Object.keys(block.f)) formulas.add(col + row);
            }
        }

        const mappings = [];
        function input(coord, key, zero = false, divisor = 1) {
            mappings.push({coord, key, zero, divisor});
        }
        for (const [coord, names] of Object.entries(d.inputs)) {
            const key = canonical(names[0]);
            if (!d.rates[key]) input(coord, key, true, resist.has(key) ? gainDivisor : 1);
        }
        for (let row = 2; row <= 7; row++) {
            const type = row === 2 ? "外功" : cells["A" + row]?.trim();
            if (!["外功","鸣金","裂石","牵丝","破竹","无相"].includes(type)) continue;
            const attrs = {B:"最小"+type+"攻击", C:"最大"+type+"攻击", D:type+"穿透", E:type+"伤害加成"};
            for (const col in attrs) {
                const coord = col + row;
                if (formulas.has(coord) && !force.has(coord)) continue;
                input(coord, attrs[col], coord === "D2" || coord === "E2");
            }
        }
        const tones = [], buffs = [];
        let target;
        for (let i = 15; i <= 23; i++) {
            const name = cells["A" + i] || "";
            const cell = "B" + i;
            if (name.includes("定音")) {
                tones.push(cell);
                if (!name.includes("轻击定音")) target = cell;
            } else if (weaponLabel.test(name)) {
                buffs.push([cell, aliases.get(name) || name.slice(0, -1) + "武学增伤"]);
            }
        }
        for (const cell of tones) input(cell, cell === target ? "指定武学增效" : "", true, gainDivisor);
        for (const [coord, key] of buffs) input(coord, key, true, gainDivisor);
        const xinfa = Object.keys(dv).filter(c => /^[CE]\d+$/.test(c) && dv[c].length > 1)
            .sort((a,b) => Number(a.slice(1)) - Number(b.slice(1)));
        const plan = {mappings, xinfa, direct:!formulas.has("B11")};
        layouts.set(table, plan);
        return plan;
    }

    function createInputs({table, name, xinfaLoadout = [], armory, set, mode}) {
        const {mappings, xinfa, direct} = layout(table);
        const {dv = {}, cells} = table.meta;
        const fixed = {};
        const sect = name.slice(0, 2);
        if (dv.G1?.includes(armory)) fixed.G1 = armory;
        else if (dv.G1?.includes(sect)) fixed.G1 = sect;
        const setName = set?.name.replace(/套装$/, "");
        if (setName && dv.G2?.includes(setName)) fixed.G2 = setName;

        const chosen = xinfaLoadout.map(x => x?.name).filter(Boolean);
        let cursor = 0;
        for (const coord of xinfa) {
            const choices = dv[coord];
            if (!chosen.some(n => choices.includes(n))) continue;
            while (cursor < chosen.length && !choices.includes(chosen[cursor])) cursor++;
            if (cursor === chosen.length) break;
            fixed[coord] = chosen[cursor++];
        }
        if (name === "裂石钧" && dv.E24?.includes(mode)) fixed.E24 = mode;
        const fourth = xinfaLoadout[3]?.name;
        if (name === "牵丝玉" && fourth && fourth !== cells.E22) fixed.E22 = fourth;
        const crit = d.directCrit[name];
        if (direct && crit) {
            const value = crit.map[fixed[crit.coord] ?? cells[crit.coord]] ?? crit.fallback;
            if (Number.isFinite(value)) fixed.B11 = value / 100;
        }
        return raw => {
            const values = {};
            if (raw.精准率 != null) values.B8 = rate("精准率", raw.精准率) / 100;
            if (raw.会心率 != null) values.B9 = rate("会心率", raw.会心率) / 100;
            if (raw.会意率 != null) values.B10 = rate("会意率", raw.会意率) / 100;
            for (let i = 0; i < mappings.length; i++) {
                const m = mappings[i];
                const value = raw[m.key];
                if (Number.isFinite(value)) values[m.coord] = value / m.divisor;
                else if (m.zero) values[m.coord] = 0;
            }
            for (const key in fixed) values[key] = fixed[key];
            return values;
        };
    }

    function buildPzOverrideFromPanel(raw, id, state) {
        const name = schools.get(id)?.style;
        if (!name || !raw) return null;
        const table = tables.alternate[name]?.[version] || tables.schools[name];
        const set = getFlowSet(state?.sets?.[id] || d.defaults[id]);
        return createInputs({name, table, set, xinfaLoadout:state?.xinfaLoadout, mode:output})(raw);
    }

    return {
        PROFESSIONS:d.professions, FLOW_WEAPONS:d.weapons, FLOW_SETS:d.sets, FLOW_SET_DEFAULTS:d.defaults,
        BOWS:d.bows, RATE_DIVISORS:d.rates, getFlowSet, getBow, select, getXinfaForFlow, getDefaultXinfaLoadout,
        getAffixMaxValue, applyLoan, isPercentAffix, pzToEffectiveValue, whiteToYellowRate, applyRateCapValue,
        rate, compileItem, createPanel, createInputs, buildPanelAttrMap, buildPzOverrideFromPanel
    };
})();
