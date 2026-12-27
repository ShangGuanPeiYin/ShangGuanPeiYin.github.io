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
const context = {
    window: {YYSLSCalculation: {engineId: "test"}}, getDB: () => db, Calculator: { clearCache() {} }, isEquipAvailableForClass: () => true,
    ClassConfig: { WEAPON_RULES: { 鸣金霆: ["2", "2"] } }, AppState: {}, getZhuanlvStatusForEquip: () => null,
    setTimeout, performance: { now: () => ++clock }, console
};
let clock = 0;
vm.runInNewContext(file("best-build-algorithms.js"), context);
const owner = vm.runInNewContext(
    section("const BEST_BUILD_MAX_EQUIPMENT_LEVEL", "function getZhuanlvStatusForEquip") +
    "const " + section("BEST_BUILD_BOW_TYPES =", "formatBestBuildEta =") +
    "owner = {state:{}, " + section("findBestBuild: function", "findBestTransmutation: function") +
    "}; owner", context);
context.window.GradModal = owner;
owner.addFullDingyinToEquips = e => e;
owner.matchesStatCountLimits = () => true;
owner.countNeedChengyin = () => 0;
owner.getTransmutationStateDigest = () => "";
owner.calculateBuildRate = equipped => {
    assert.notEqual(equipped.weapon1.id, equipped.weapon2.id);
    return { rate: equipped.ring.id, dps: 1, damage: 1 };
};
const run = (bows, report, max = null) => owner.findBestBuild("鸣金霆", "precision", "", [], null, false, bows, false, report, max);
for (const bows of [["precision"], ["precision", "crit"], ["precision", "crit", "intent"]]) {
    const samples = [];
    const result = await run(bows, (msg, done, total, skipped) => {
        if (!msg) samples.push({done, total, skipped});
    });
    assert.equal(result.checkedCount, 6 * 64 * bows.length);
    assert.equal(result.top10Builds.length, 20);
    assert(samples.length > 1);
    assert(samples.every((s,i) => s.total === 9 * 64 * bows.length && s.done <= s.total &&
        (!i || s.done >= samples[i - 1].done)));
    assert(samples.some(s => s.done > 0 && s.skipped > 0));
    assert.equal(samples.at(-1).done, samples.at(-1).total);
    assert.equal(samples.at(-1).skipped, 3 * 64 * bows.length);
}
db.at(-1).isChengyin = false;
db.at(-1).level = 115;
owner.createChengyinVersion = item => ({...item, id: item.id + "_chengyin"});
let final;
const limited = await run(["precision"], (msg,done,total,skipped) => {
    if (!msg) final = {done,total,skipped};
}, 0);
assert.equal(limited.checkedCount, 192);
assert.deepEqual(final, {done:576, total:576, skipped:384});
db.at(-1).isChengyin = true;
db.at(-1).level = 120;
const cancelled = await run(["precision"], (_,done) => {
    if (done > 0) owner.state.bestBuildCancelled = true;
});
assert(cancelled.cancelled);
assert(cancelled.checkedCount < 384);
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
