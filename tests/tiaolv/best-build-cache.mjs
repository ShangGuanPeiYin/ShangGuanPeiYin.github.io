import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const app = fs.readFileSync(new URL("../../static/tools/yysls-tiaolv/assets/js/app.min.js", import.meta.url), "utf8");
function section(start, end) {
    const i = app.indexOf(start), j = app.indexOf(end, i);
    assert(i >= 0 && j > i, start);
    return app.slice(i, j);
}

const gear = {
    id: 1, level: 115, slotId: "1", weaponTypeId: "2", flowType: "大外流",
    availableClasses: ["鸣金虹"], mainStat: {type: "势", value: 90}, subStats: [{type: "劲", value: 90}]
};
const status = {state: "active", subStatIndex: 0, modelVersion: 3, excludedTargets: []};
const loadout = {}, AppState = {
    currentAccount: "甲", currentArmory: "鸣金", currentXinfaLoadout: [], allClassLoadouts: {鸣金虹: loadout}
};
const dom = {classSelect: {value: "鸣金虹"}, setSelect: {value: ""}, bowSelect: {value: "none"}};
const tasks = [], alerts = [];
let progress;
const area = {
    classList: {add() {}, remove() {}},
    replaceChildren() {
        if (progress) progress.isConnected = false;
        progress = null;
    },
    set innerHTML(html) {
        this.replaceChildren();
        if (html.includes("best-build-progress-text")) progress = {isConnected: true};
    },
    querySelector(selector) {
        return selector === "#best-build-progress-text" ? progress : {querySelector: () => ({})};
    }
};
const context = {
    AppState, UIManager: {dom}, ClassConfig: {ROTATIONS: {}}, CommonData: {BOW_NAMES: {crit: "会心弓"}},
    window: {TiaolvLocalCustomizations: {loadZhuanlvMap: () => ({1: status})}},
    localStorage: {getItem: () => null, setItem() {}},
    getDB: () => [gear], getCurrentFlowVersionKey: () => "v1", calculationKey: () => AppState.currentArmory,
    document: {
        getElementById: id => id === "best-build-results-area" ? area : null,
        querySelector: () => progress, querySelectorAll: () => []
    },
    alert: message => alerts.push(message), setTimeout: task => tasks.push(task), performance, console, Calculator: {}
};
const owner = vm.runInNewContext(
    section("function getOriginalEquipId(", "function getZhuanlvStatusForEquip(") +
    "const " + section("BEST_BUILD_BOW_TYPES =", "window.YYSLSBestBuildAlgorithms && window.YYSLSBestBuildAlgorithms.register(") +
    "GradModal", context);
owner.dom.modal = {dataset: {view: "best-build"}};
const key = () => owner.getBestBuildCacheKey();
const baseline = key();
function verifyKey(target, changes) {
    for (const [field, changed] of Object.entries(changes)) {
        const original = target[field];
        target[field] = changed;
        assert.notEqual(key(), baseline, field);
        target[field] = original;
        assert.equal(key(), baseline, field);
    }
}
verifyKey(gear, {level: 120, isChengyin: true, isPurple: true, availableClasses: [], flowType: "小外流", weaponTypeId: "1"});
verifyKey(gear.mainStat, {value: 91});
verifyKey(gear.subStats[0], {value: 91, type: "势"});
verifyKey(status, {excludedTargets: ["势"], state: "pending", subStatIndex: 1});
verifyKey(loadout, {advancedSettings: {maxOuterAttack: {min: 999999}}});
verifyKey(AppState, {currentAccount: "乙", currentArmory: "破竹", earlySeasonBonus: true, currentXinfaLoadout: ["易水歌"]});
verifyKey(owner.state, {
    maxNeedChengyin: 0, bestBuildIgnoreAvailableClasses: true, bestBuildBowTypes: ["crit"],
    bestBuildFlowType: "小外流", bestBuildTransmutationMode: "plan", bestBuildAlgorithmId: "genetic-optimizer"
});

// Double click while loading, then replace a running search. The old task must never publish late.
let loads = 0, release;
context.Calculator.ensureExcel = () => { loads++; return new Promise(resolve => { release = resolve; }); };
const runs = [], rendered = [];
owner.runBestBuildAlgorithm = ctx => new Promise(resolve => runs.push({ctx, resolve}));
owner.renderBestBuildResults = result => rendered.push(result);
const pending = [owner.startBestBuild(), owner.startBestBuild()];
assert.equal(loads, 1);
release();
await Promise.all(pending);
const oldTask = tasks.shift()();
assert.equal(runs.length, 1);
owner.clearBestBuildCache();
context.Calculator.ensureExcel = async () => {};
await owner.startBestBuild();
const newTask = tasks.shift()();
assert.equal(runs[0].ctx.isCancelled(), true);
assert.equal(runs[1].ctx.isCancelled(), false);
runs[0].resolve({checkedCount: 123});
await oldTask;
assert.equal(rendered.length, 0);
owner.state.bestBuildCancelled = true;
runs[1].resolve({checkedCount: 456});
await newTask;
assert.equal(rendered.length, 1);
assert.equal(rendered[0].cancelled, true);
assert.equal(rendered[0].checkedCount, undefined);

owner.state.bestBuildCacheKey = key();
owner.state.bestBuildResult = {top10Builds: [{}]};
assert(owner.canApplyBestBuild());
status.excludedTargets.push("势");
assert(!owner.canApplyBestBuild());
assert.equal(owner.state.bestBuildResult, null);
assert.equal(progress, null);
assert.match(alerts[0], /重新搜索/);
console.log("best-build cache and cancellation tests passed");
