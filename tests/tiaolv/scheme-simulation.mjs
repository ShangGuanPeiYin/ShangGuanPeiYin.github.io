import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const file = name => fs.readFileSync(new URL("../../static/tools/yysls-tiaolv/assets/js/" + name, import.meta.url), "utf8");
const app = file("app.min.js"), local = file("local-customizations.js");
function section(start, end, source = app) {
    const i = source.indexOf(start), j = source.indexOf(end, i);
    assert(i >= 0 && j > i, start);
    return source.slice(i, j);
}

const slots = ["weapon1", "weapon2", "head", "chest", "ring", "pendant", "legs", "hands"];
const inventory = slots.map((slot, i) => ({
    id: i + 1, name: "同名装备", slotId: ["1", "1", "5", "6", "3", "4", "7", "8"][i], level: 115,
    mainStat: {type: "最大外功攻击", value: 112.5}, isChengyin: false,
    subStats: ["势", "会心率", "最大鸣金攻击", "会意率"].map(type => ({type, value: 1})),
    dingyinStat: {type: "外功穿透", value: 3}
}));
const dbBefore = JSON.stringify(inventory);
const noop = () => {}, alerts = [];
const state = {
    currentAccount: "test", currentXinfaLoadout: [], currentArmory: "鸣金",
    allClassLoadouts: {鸣金霆: {currentSchemeId: "A", schemes: {A: {name: "A"}}}},
    loanDingyin: false, loanDingyinValue: [1, 2, 3]
};
const dom = {classSelect: {value: "鸣金霆"}, setSelect: {value: "飞隼"}, bowSelect: {value: "crit"}, loanDingyinCheck: {}};
let saved;
const summary = {nodes: [], append(...nodes) { this.nodes.push(...nodes); }, replaceChildren() { this.nodes = []; }};
const cancel = action => summary.nodes.find(node => node?.textContent === action).onclick();
const context = vm.createContext({
    AppState: state, EQUIP_SLOT_LABELS: {weapon1:"武器1", weapon2:"武器2", legs:"胫甲", head:"冠胄", chest:"胸甲", hands:"腕甲", ring:"环", pendant:"佩"},
    UIManager: {dom, updateSimulatorGrid: noop, renderLibrary: noop, updateXinfaDisplay: noop,
        updateLoanDingyinLabel: noop, updateBowIcon: noop, updateBannerError: noop, renderStats: noop},
    CommonData: {TRANSMUTATION_POOLS: {鸣金武库: ["劲"]}, PERCENT_STATS: [], MAX_VALUES: {外功穿透: 15, 指定武学技能增伤: 9}},
    window: {YYSLSCalculation: {metadata: {chengyinValues: {最大外功攻击: 150.78, 劲: 95.5, 势: 95.5}}}},
    document: {getElementById: () => summary, createElement: () => ({})},
    alert: msg => alerts.push(msg), DB_KEYS: {getSimKey: () => "test"},
    localStorage: {setItem(key, json) { saved = JSON.parse(json).loadouts; }},
    getDB: () => inventory, getClassExtraInputs: () => [], getHandlers: noop, filterDB: noop, Calculator: {calculateTotal: () => ({})},
    getZhuanlvStatusForEquip: equip => equip.id === 3 ? {state: "active", modelVersion: 3, subStatIndex: 2} : null,
    updateSchemeSelect: noop, normalizeSetTypeForClass: (_, set) => set, normalizeClassInputOverrides: () => ({}),
    normalizeXinfaLoadout: (_, xinfa) => xinfa, renderClassExtraInputs: noop, handleOpenXinfaSelector: noop
});
vm.runInContext(
    section("var EQUIP_SLOT_KEYS =", "function parseStoredObject", local) +
    section("function sanitizeScheme(", "function sanitizeSimulatorData", local) +
    section("function getChengyinValue(", "function getAvailableClassUniverse(") +
    section("function getOriginalEquipId(", "function getZhuanlvStatusForEquip(") +
    section("function schemeChengyinSelections(", "function normalizeChengyinEquip(") +
    section("function updateStats(", "function loadSimulatorState(") +
    section("function loadCurrentClassData(", "function getXinfaRuleForClass(") +
    "GradModal = {" +
    section("inferSlotIdFromSlotKey: function", "startTransmutationCalc: async function") +
    section("createChengyinVersion: function", "calculateBuildRate: function") +
    section("applyBuild: function", "renderTransmutationText: function") + "};", context);
const modal = Object.assign(context.GradModal, {state: {}, canApplyBestBuild: () => true,
    clearCultivationCache: noop, clearBestBuildCache: noop, clearCultivationResults: noop, close: noop});
const equippedItems = {}, transmutations = [];
for (const [i, item] of inventory.entries()) {
    let candidate = modal.createChengyinVersion(item);
    if (i >= 1 && i <= 5) {
        candidate = modal.getTransmutationVariants(candidate, "鸣金霆", 2, true)[0].variant;
        transmutations.push({sourceEquipId: item.id, subStatIndex: 2, toStat: "劲", planned: item.id !== 3});
    }
    equippedItems[slots[i]] = candidate;
}
const build = {equippedItems: modal.addFullDingyinToEquips(equippedItems), transmutations, bowType: "intent"};
modal.state.bestBuildResult = {top10Builds: [build]};
const effective = () => context.applySchemeTransmutationSelections(state.equippedItems);
function checkApplied() {
    const overlay = effective();
    assert.equal(overlay.invalid.length, 0);
    assert.equal(dom.loanDingyinCheck.checked, true);
    assert.deepEqual([...state.loanDingyinValue], [60, 0, 36]);
    assert.equal(dom.bowSelect.value, build.bowType);
    for (const slot of slots) {
        const original = state.equippedItems[slot], item = overlay.equippedItems[slot];
        assert.equal(original.isChengyin, false);
        assert.equal(original.mainStat.value, 112.5);
        assert.equal(item.__simulatedChengyin, true);
        const {__simulatedChengyin, __transmutationMeta, ...actual} = item;
        assert.deepEqual(actual, {...build.equippedItems[slot]});
        const change = transmutations.find(t => t.sourceEquipId === original.id);
        assert.equal(__transmutationMeta?.planned, change?.planned);
    }
    assert.equal(JSON.stringify(inventory), dbBefore);
}
modal.applyBuild(0);
assert.deepEqual(alerts, []);
checkApplied();
const scheme = saved.鸣金霆.schemes.A, ids = new Set(inventory.map(item => String(item.id)));
assert.equal(Object.keys(scheme.chengyinSelections).length, 8);
assert.equal(Object.keys(scheme.transmutationSelections).length, 5);
assert(!JSON.stringify(scheme).includes("_chengyin"));
const sanitize = value => context.sanitizeScheme(value, ids, {missingEquipRefs: 0});
const restored = sanitize(scheme);
assert.deepEqual({...restored.chengyinSelections}, scheme.chengyinSelections);
assert.equal(restored.transmutationSelections[3].fromStat, "最大鸣金攻击");
assert.throws(() => sanitize({...scheme, chengyinSelections: []}), /方案承音模拟格式错误/);
assert.deepEqual({...sanitize({...scheme, chengyinSelections: {head: 2, other: 3}}).chengyinSelections}, {});

// 旧 v3 没有模拟字段。切换方案后再切回来，不能串用前一方案的承音或贷款。
const legacy = {...structuredClone(scheme), loanDingyin: false};
delete legacy.chengyinSelections;
delete legacy.transmutationSelections[3].fromStat;
state.allClassLoadouts.鸣金霆 = {currentSchemeId: "B", schemes: {A: restored, B: sanitize(legacy)}};
context.loadCurrentClassData();
assert.equal(effective().equippedItems.weapon1.mainStat.value, 112.5);
assert.equal(effective().equippedItems.head.subStats[2].type, "劲");
assert.equal(dom.loanDingyinCheck.checked, false);
state.allClassLoadouts.鸣金霆.currentSchemeId = "A";
context.loadCurrentClassData();
checkApplied();
cancel("取消转律模拟");
assert.equal(Object.keys(state.currentTransmutationSelections).length, 0);
assert.equal(effective().equippedItems.head.mainStat.value, 150.78);
assert.equal(effective().equippedItems.head.subStats[2].type, "最大鸣金攻击");
modal.applyBuild(0);
cancel("取消承音模拟");
assert.equal(effective().equippedItems.weapon1.mainStat.value, 112.5);
assert.equal(saved.鸣金霆.schemes.A.chengyinSelections, undefined);
assert.equal(Object.keys(state.currentTransmutationSelections).length, 5);
assert.equal(state.loanDingyin, true);

// 同名装备无法替代其他 ID。失败时保留使用前的方案。
const original = inventory.shift();
modal.applyBuild(0);
assert.match(alerts.pop(), /装备已失效/);
assert.equal(effective().equippedItems.weapon1.mainStat.value, 112.5);
inventory.unshift(original);
modal.applyBuild(0);
checkApplied();
// 同一实物同一行被改成另一种词条，旧转律必须移除，其他四处仍然有效。
inventory[2].subStats[2].type = "最大无相攻击";
context.updateStats();
assert.equal(effective().equippedItems.head.subStats[2].type, "最大无相攻击");
assert.equal(Object.keys(state.currentTransmutationSelections).length, 4);
assert.equal(saved.鸣金霆.schemes.A.transmutationSelections[3], undefined);
assert.match(summary.nodes.join(""), /已取消失效转律/);
inventory[2].subStats[2].type = "最大鸣金攻击";
context.loadCurrentClassData();
assert.equal(effective().equippedItems.head.subStats[2].type, "最大鸣金攻击");
modal.applyBuild(0);
state.equippedItems.head = {...inventory[2], id: 99};
assert.equal(effective().equippedItems.head.mainStat.value, 112.5);
assert.equal(effective().equippedItems.head.__transmutationMeta, undefined);
context.saveSimulatorState();
assert.equal(saved.鸣金霆.schemes.A.chengyinSelections.head, undefined);
assert.equal(saved.鸣金霆.schemes.A.transmutationSelections[3], undefined);

// 实物已承音后按实录值。改用自定义贷款时不应继续补满每件定音。
state.equippedItems.weapon1 = {...original, isChengyin: true, mainStat: {...original.mainStat, value: 123.45}};
state.loanDingyinValue = [12, 0, 8];
const real = effective().equippedItems.weapon1;
assert.equal(real.mainStat.value, 123.45);
assert.equal(real.dingyinStat.value, 3);
assert.equal(real.__simulatedChengyin, undefined);
context.updateStats();
assert.match(summary.nodes[0], /6 件需承音（武器2、胸甲、环、佩、胫甲、腕甲）/);
context.saveSimulatorState();
assert.equal(saved.鸣金霆.schemes.A.chengyinSelections.weapon1, undefined);
assert.equal(JSON.stringify(inventory), dbBefore);
vm.runInContext(section("(function(root, factory)", "(function() {", file("equip-recycle-bin.js")), context);
context.window.YYSLSEquipRecycleBin.removeEquipReferences(saved, 2);
assert.equal(saved.鸣金霆.schemes.A.chengyinSelections.weapon2, undefined);
assert.equal(saved.鸣金霆.schemes.A.transmutationSelections[2], undefined);
console.log("PASS scheme simulation, transmutation and backup isolation");
