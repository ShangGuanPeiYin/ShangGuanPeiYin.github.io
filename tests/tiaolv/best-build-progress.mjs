import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const file = name => fs.readFileSync(new URL("../../static/tools/yysls-tiaolv/assets/js/" + name, import.meta.url), "utf8");
const app = file("app.min.js");
const section = (start, end) => {
    const i = app.indexOf(start), j = app.indexOf(end, i);
    assert(i >= 0 && j > i, start);
    return app.slice(i, j);
};

// The two weapons share a pool. Only distinct physical weapons can form a pair.
const db = [];
for (const [slotId, count] of [["1", 3], ["3", 2], ["4", 2], ["5", 2], ["6", 2], ["7", 2], ["8", 2]]) {
    for (let i = 0; i < count; i++) db.push({
        slotId, id: db.length + 1, weaponTypeId: "2", isChengyin: true, level: 120,
        mainStat: { type: "劲", value: i + 1 }, subStats: []
    });
}
let inventory = db;
const context = {
    window: {YYSLSCalculation: {engineId: "test"}}, getDB: () => inventory, Calculator: { clearCache() {} }, isEquipAvailableForClass: () => true,
    ClassConfig: { WEAPON_RULES: { 鸣金霆: ["2", "2"], 鸣金虹: ["1", "2"] } }, AppState: {}, getZhuanlvStatusForEquip: () => null,
    CommonData: {
        BOW_NAMES: {precision:"精准弓", crit:"会心弓", intent:"会意弓", precision_crit:"精准会心弓", crit_intent:"会心会意弓"},
        TRANSMUTATION_POOLS: {鸣金武库: ["势", "体"]}, PERCENT_STATS: []
    }, getChengyinValue: () => 1,
    setTimeout, performance: { now: () => ++clock }, console
};
let clock = 0;
vm.runInNewContext(file("best-build-algorithms.js"), context);

// Reproduce the reported counter without running a quadrillion evaluations.
const planFor = pools => context.window.YYSLSBestBuildAlgorithms.createExhaustivePlan(pools, {
    identity: id => id, needsChengyin: () => false, interchangeable: true, maxNeedChengyin: null, bowCount: 3
});
// Eight eligible guns from the 96-item browser case, after weapon-specific target filtering.
const guns = [6, 5, 6, 5, 25, 7, 6, 5].flatMap((n, id) => Array(n).fill(id));
const otherSlots = [[79,10], [21,4], [123,11], [119,9], [121,13], [136,14]]
    .map(([variants, items], slot) => Array.from({length: variants}, (_, i) => slot + ":" + (i % items)));
const large = planFor([guns, guns, ...otherSlots]);
const suffix = 79 * 21 * 123 * 119 * 121 * 136 * 3;
assert.equal(65 * 65 * suffix, 5_064_898_021_583_400);
assert.equal(6 * suffix + 14_688, 7_192_754_601_552);
assert.equal(large.summary.equipmentCount, 20_180_160);
assert.equal(large.summary.total, 2_018_766_454_046_496);
assert.deepEqual([...large.summary.equipmentFactors], [28, 10, 4, 11, 9, 13, 14]);
assert.deepEqual([...large.summary.variantFactors], [1684, 79, 21, 123, 119, 121, 136]);
assert.equal(large.remaining(0, 0, 0), 59n * BigInt(suffix));
// Above 2^53, odd totals must still be exact.
const wide = Array.from({length: 6}, (_, i) => Array(463).fill("slot" + i));
assert.equal(planFor([[0,1], [0,1], ...wide]).summary.total, 3n * 463n ** 6n);

const owner = vm.runInNewContext(
    section("function calculateEquipAveragePercent", "function handleSaveEquip") +
    section("const BEST_BUILD_MAX_EQUIPMENT_LEVEL", "function getZhuanlvStatusForEquip") +
    "const " + section("BEST_BUILD_BOW_TYPES =", "formatBestBuildEta =") +
    "owner = {state:{}, " + section("countEquipStats: function", "startBestBuild: async function") +
    section("countNeedChengyin: function", "getBestBuildTransmutationStorageKey: function") +
    section("getEquipAveragePercent: function", "addFullDingyinToEquips: function") +
    section("getSlotName: function", "renderBestBuildResults: function") +
    section("findBestBuild: function", "findBestTransmutation: function") +
    "}; owner", context);
context.window.GradModal = owner;
owner.addFullDingyinToEquips = e => e;
context.CommonData.MAX_VALUES = {劲: 100, 生存类词条: 100, 生存向: 100};
const qualityOf = owner.getEquipAveragePercent;
owner.getEquipAveragePercent = () => .94;
owner.findBestTransmutation = () => assert.fail("Locked targets were already expanded before scoring");
owner.getTransmutationStateDigest = () => "";
const checked = [];
owner.calculateBuildRate = (equipped, school, bow, set, xinfa, fast) => {
    assert.notEqual(context.getOriginalEquipId(equipped.weapon1), context.getOriginalEquipId(equipped.weapon2));
    if (fast) checked.push([equipped.weapon1.id, equipped.weapon2.id, equipped.hands.id, bow].join("|"));
    return { rate: equipped.ring.id, dps: 1, damage: 1 };
};
context.Calculator._panelOptions = (_,school,bow,xinfa,set) => ({school,bow,xinfa,set});
context.window.YYSLSCalculation.createSearch = ({school,bow,xinfa,set}) =>
    items => owner.calculateBuildRate(items,school,bow,set,xinfa,true).rate;
const run = async ({school = "鸣金霆", bows = ["precision"], max = null, lock = null, settings = null} = {}) => {
    owner.state.bestBuildLockedConvertible = lock;
    checked.length = 0;
    const samples = [];
    const report = (msg, done, total, skipped, evaluated, summary) => {
        if (!msg) samples.push({done, total, skipped, outfits: summary.equipmentCount});
    };
    const result = await owner.findBestBuild(school, "precision", "", [], settings, !!lock, bows, false, report, max);
    assert.equal(result.checkedCount, checked.length);
    const final = samples.at(-1);
    if (final) {
        assert.equal(final.done, checked.length);
        assert.equal(final.done + final.skipped, final.total);
        assert(samples.every((s,i) => s.total === final.total && s.outfits === final.outfits &&
            s.done + s.skipped <= s.total && (!i || (s.done >= samples[i-1].done && s.skipped >= samples[i-1].skipped))));
    }
    return {result, samples, final};
};
for (const bows of [["precision"], ["precision", "crit"], ["precision", "crit", "intent"], Object.keys(context.CommonData.BOW_NAMES)]) {
    const {result, samples, final} = await run({bows});
    const total = 3 * 64 * bows.length;
    assert.deepEqual(final, {done: total, total, skipped: 0, outfits: 192});
    assert.equal(result.top10Builds.length, 20);
    assert(samples.length > 1);
}
inventory = db.map(item => item === db.at(-1) ? {...item, isChengyin: false, level: 115} : item);
assert.deepEqual((await run({max: 0})).final, {done: 96, total: 96, skipped: 0, outfits: 96});

// Keep one item per armour/accessory slot so every check has a distinct key.
const small = db.filter(e => e.slotId === "1" || e.mainStat.value === 1);
for (const incomplete of [small.filter(e => e.slotId !== "8"), small.filter(e => e.slotId !== "1" || e.id === 1)]) {
    inventory = incomplete;
    const {result} = await run();
    assert(result.constraintMessage && !result.checkedCount && !result.top10Builds.length);
}
inventory = small.map(e => e.id === 3 ? {...e, weaponTypeId: "1"} : e);
assert.equal((await run({school: "鸣金虹"})).final.outfits, 2);
assert.deepEqual(checked.sort(), ["3|1|14|precision", "3|2|14|precision"]);
inventory = small.map(e => e.slotId === "1" ? {...e, subStats: [{type: "势", value: 1}]} : e);
for (const [slotKey, equipId] of [["weapon1", 3], ["weapon2", 1]]) {
    const {final} = await run({lock: {slotKey, equipId, subIndex: 0}});
    assert.equal(final.outfits, 2);
    assert.equal(checked.length, 4);
    const locked = checked.map(key => key.split("|")[slotKey === "weapon1" ? 0 : 1]);
    assert.deepEqual(new Set(locked), new Set([String(equipId), equipId + "_trans_0_体"]));
}

// Independently enumerate all physical pairs, transfer targets, optional Chengyin and bows.
// Only weapon 2 always needs Chengyin. The first and second weapons have different
// numbers of transfer targets, so simply halving the Cartesian product is incorrect.
inventory = structuredClone(small);
inventory[0].subStats = [{type: "御", value: 1}];
Object.assign(inventory[1], {subStats: [{type: "势", value: 1}], level: 115, isChengyin: false});
inventory.at(-1).isChengyin = false;
owner.state.bestBuildTransmutationMode = "plan";
const variants = [["1", "1_trans_0_势", "1_trans_0_体"], ["2_chengyin", "2_chengyin_trans_0_体"], ["3"]];
const bows = ["crit", "intent"];
const expected = [];
let total = 0;
for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
    for (const a of variants[i]) for (const b of variants[j]) {
        for (const wrist of ["14", "14_chengyin"]) for (const bow of bows) {
            if (wrist === "14_chengyin" && (i === 1 || j === 1)) continue;
            total++;
            if ([a,b].some(id => id === "1_trans_0_势" || id === "2_chengyin")) continue;
            expected.push([a,b,wrist,bow].join("|"));
        }
    }
}
const filtered = await run({bows, max: 1, settings: {statCountLimits: {势: {max: 0}}}});
assert.deepEqual(checked.sort(), expected.sort());
assert.deepEqual(filtered.final, {done: expected.length, total, skipped: total - expected.length, outfits: 3});
assert(filtered.final.skipped > 0);

// An equal-rate, cheaper candidate arriving after the 200-entry heap fills
// must survive both shortlisting and final rescoring.
owner.state.bestBuildTransmutationMode = "none";
const wrist = small.at(-1);
inventory = [
    ...small.filter(item => item.id !== 3 && item !== wrist),
    ...Array.from({length: 201}, (_, i) => ({...wrist, id: 100 + i, level: 115, isChengyin: false})),
    wrist
];
const identical = await run();
assert.equal(identical.result.checkedCount, 202);
assert.equal(identical.result.top10Builds.length, 1, "all 201 below-cap simulations have the high-level item's exact affixes");
assert.equal(identical.result.top10Builds[0].equippedItems.hands.id, wrist.id);
assert.equal(identical.result.top10Builds[0].needChengyinCount, 0);
// With a different stat the items still tie in this score oracle but must NOT be replaced.
inventory = inventory.map(item => item.level === 115 ? {...item, mainStat: {type:"势",value:1}} : item);
const tied = await run();
assert.equal(tied.result.checkedCount, 202);
assert.equal(tied.result.top10Builds.length, 20);
assert.equal(tied.result.top10Builds[0].equippedItems.hands.id, wrist.id);
assert.equal(tied.result.top10Builds[0].needChengyinCount, 0);
assert.equal(tied.result.top10Builds[1].needChengyinCount, 1);
const {compareBuilds} = context.window.YYSLSBestBuildAlgorithms;
assert(compareBuilds({rate: 100.004, needChengyinCount: 1}, {rate: 100.001, needChengyinCount: 0}) < 0);
assert(compareBuilds({rate: 90, transmutations: []}, {rate: 90, transmutations: [{}]}) < 0);

// Search uses the same quality definition as the inventory. Survival, unknown
// stats and Dingyin do not dilute the average even if a survival cap exists.
owner.getEquipAveragePercent = qualityOf;
for (const [level, quality, expectedIds] of [
    [115, 100, ["14_chengyin"]], [119, 100, ["14_chengyin"]], [120, 91.99, ["14_chengyin"]],
    [120, 92, ["14", "14_chengyin"]], [120, 95.99, ["14", "14_chengyin"]], [120, 96, ["14"]]
]) {
    const item = {...wrist, level, isChengyin: false, mainStat: {type: "劲", value: quality},
        subStats: [{type: "生存类词条", value: 1}, {type: "生存向", value: 1}, {type: "未知", value: 3}],
        dingyinStat: {type: "劲", value: 1}};
    assert.equal(qualityOf(item), quality / 100);
    inventory = [...small.filter(e => e.id !== 3 && e !== wrist), item];
    const {result} = await run();
    assert.deepEqual(Array.from(result.top10Builds, b => String(b.equippedItems.hands.id)), expectedIds);
}
inventory = [...small.filter(e => e.id !== 3 && e !== wrist), {...wrist, level: 110}];
assert.equal((await run({max: 0})).result.top10Builds[0].needChengyinCount, 0);
inventory.at(-1).isChengyin = false;
assert.equal((await run({max: 0})).result.top10Builds.length, 0);

inventory = db;
owner.state.bestBuildTransmutationMode = "none";
const cancelled = await owner.findBestBuild("鸣金霆", "precision", "", [], null, false, ["precision"], false, (_,done) => {
    if (done > 0) owner.state.bestBuildCancelled = true;
});
assert(cancelled.cancelled);
assert(cancelled.checkedCount < 192);
owner.state.bestBuildCancelled = false;
const detached = await owner.findBestBuild("鸣金霆", "precision", "", [], null,
    false, ["precision"], false, null, null, "不限制", () => true);
assert(detached.cancelled && detached.checkedCount === 0);
const progress = [];
const genetic = await owner.findBestBuildGenetic({
    className: "鸣金霆", bowType: "precision", bowTypes: ["precision"], setName: "", xinfa: [],
    flowType: "不限制", ignoreAvailableClasses: true, maxNeedChengyin: null, isCancelled: () => false,
    onProgress: (message, done, total) => progress.push({message,done,total})
});
assert(genetic.approximate && genetic.top10Builds.length > 0);
assert(progress.some(s => s.message.includes("初始种群") && s.done > 0 && s.done < 1));
assert(progress.some(s => s.message.includes("第 1 / 40 代")));
console.log("best-build progress tests passed");
