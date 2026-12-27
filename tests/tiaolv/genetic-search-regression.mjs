import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = file => fs.readFileSync(new URL("../../static/tools/yysls-tiaolv/assets/js/" + file, import.meta.url), "utf8");
const source = read("app.min.js");
const section = (start, end) => {
    const i = source.indexOf(start), j = source.indexOf(end, i);
    assert(i >= 0 && j > i, start);
    return source.slice(i, j);
};

let db = [], scores, verified, score;
const key = (items, bow) => [bow, ...Object.values(items).map(item => item.id)].join("|");
const runtime = {
    engineId: "test", available: true, createBestBuildContext: options => options,
    compileBestBuildEquip: (slot, item) => [slot, item],
    calculateBestBuildBatch(contexts, entries) {
        return entries.map(({ contextId, compiled }) => {
            const items = Object.fromEntries(compiled), bow = contexts[contextId].bow;
            const id = key(items, bow);
            assert(!scores.has(id), "duplicate evaluation: " + id);
            scores.add(id);
            return { graduationRate: score(items, bow) };
        });
    }
};
const env = {
    window: { YYSLSCalculation: runtime }, AppState: {}, getDB: () => db, getZhuanlvStatusForEquip: () => null,
    ClassConfig: { WEAPON_RULES: { 鸣金霆: ["2", "2"], 鸣金虹: ["1", "2"] } },
    CommonData: {
        BOW_NAMES: { precision: "精准弓", crit: "会心弓", intent: "会意弓" },
        TRANSMUTATION_POOLS: { 鸣金武库: ["势", "劲", "体", "御"] }, PERCENT_STATS: []
    },
    normalizeLoanDingyinValue: () => [], getChengyinValue: () => 1,
    performance: { now: () => 0 }, setTimeout: callback => callback()
};
vm.runInNewContext(read("best-build-algorithms.js"), env);
const owner = vm.runInNewContext(
    section("const BEST_BUILD_MAX_EQUIPMENT_LEVEL", "function getZhuanlvStatusForEquip") +
    "const " + section("BEST_BUILD_BOW_TYPES =", "formatBestBuildEta =") +
    "owner = { state: {}, " + section("countEquipStats: function", "startBestBuild: async function") +
    section("countNeedChengyin: function", "getBestBuildTransmutationStorageKey: function") +
    section("createChengyinVersion: function", "addFullDingyinToEquips: function") +
    section("findBestBuildGenetic: async function", "findBestTransmutation: function") + "}; owner", env);
owner.getTransmutationStateDigest = () => "";
owner.getEquipAveragePercent = () => .94;
owner.addFullDingyinToEquips = items => items;
owner.getSlotName = slot => slot;
owner.calculateBuildRate = (items, school, bow) => {
    verified.push(key(items, bow));
    return { rate: score(items, bow), damage: 1, dps: 1 };
};

const base = ["1", "1", "3", "4", "5", "6", "7", "8"].map((slotId, i) => ({
    slotId, id: i + 1, weaponTypeId: "2", level: 120, isChengyin: true,
    mainStat: { type: "会意率", value: 1 }, subStats: [{ type: "势", value: 1 }]
}));
async function search(inventory, { lock, max = null, bows = ["crit"], settings, mode = "none", rate = () => 50 } = {}) {
    db = inventory;
    score = rate;
    owner.state.bestBuildTransmutationMode = mode;
    scores = new Set();
    verified = [];
    let completed = 0, evaluated = 0;
    const result = await owner.findBestBuildGenetic({
        className: db[0].weaponTypeId === "1" ? "鸣金虹" : "鸣金霆", setName: "", xinfa: [],
        ignoreAvailableClasses: true, bowType: bows[0], bowTypes: bows, advancedSettings: settings,
        maxNeedChengyin: max, useLockedConvertible: !!lock, lockedConvertible: lock,
        isCancelled: () => false, onProgress(message, done, total, skipped, checked) {
            const match = message.match(/第 (\d+) \//);
            if (match) completed = Number(match[1]);
            if (checked != null) {
                assert(checked >= evaluated);
                evaluated = checked;
            }
        }
    });
    assert.equal(result.approximate, true);
    assert.equal(result.generations, completed);
    assert.equal(result.checkedCount, evaluated);
    assert.equal(verified.length, new Set(verified).size);
    for (const id of verified) assert(scores.has(id), "only scored candidates may be verified");
    return result;
}

const single = await search(base);
assert.equal(single.checkedCount, 1);
assert.equal(scores.size, 1);
assert.equal(verified.length, 1);
const guns = [...base, { ...base[0], id: 9 }];
const pairs = await search(guns, { bows: ["crit", "intent"], rate: (_, bow) => bow === "intent" ? 60 : 50 });
assert.equal(pairs.checkedCount, 6);
assert.equal(pairs.top10Builds.length, 3);
for (const { equippedItems, bowType } of pairs.top10Builds) {
    assert(equippedItems.weapon1.id < equippedItems.weapon2.id);
    assert.equal(bowType, "intent");
}
for (const [slotKey, equipId] of [["weapon1", 9], ["weapon2", 1]]) {
    const locked = await search(guns, { lock: { slotKey, equipId, subIndex: 0 } });
    assert.equal(locked.checkedCount, 8);
    assert.equal(locked.top10Builds.length, 2);
    for (const build of locked.top10Builds) {
        assert.equal(build.equippedItems[slotKey].id, equipId);
        assert.equal(build.transmutations.length, 0, "keeping a locked affix has no transfer cost");
    }
}

// Only one of 3^8 outfits fits this budget, with the valid choice at a different index in each pool.
const mixed = [{ ...base[0], weaponTypeId: "1" }, ...base.slice(1)];
const sparse = mixed.flatMap((item, i) => Array.from({ length: 3 }, (_, j) =>
    j === i % 3 ? item : { ...item, id: 100 + i * 3 + j, level: 115, isChengyin: false }));
const restricted = await search(sparse, { max: 0 });
assert.equal(restricted.checkedCount, 1);
assert.equal(restricted.top10Builds[0].needChengyinCount, 0);
const missing = await search(sparse.filter(item => item.id !== 8), { max: 0 });
assert.equal(missing.checkedCount, 0);
assert.match(missing.constraintMessage, /承音/);

// Above the seeding limit, repair must reserve the final slot's required cost.
const optional = [{ id: "free" }, { id: "paid", cost: 1 }];
const helmets = Array.from({ length: 300 }, (_, id) => ({ id }));
const plan = env.window.YYSLSBestBuildAlgorithms.createGeneticPlan(
    [[{ id: "a" }, { id: "b" }], [{ id: "a" }], helmets, optional, [{ id: "last", cost: 1 }]],
    { identity: item => item.id, needsChengyin: item => item.cost, interchangeable: false, maxNeedChengyin: 1, bowCount: 1 },
    () => .5
);
assert.equal(plan.seeds(256).length, 0);
assert.deepEqual([...plan.repair({ genes: [0, 0, 2, 1, 0, 0] }).genes], [1, 0, 2, 0, 0, 0]);

// The last candidate should survive the 200-place shortlist on an exact score tie.
const expensive = Array.from({ length: 201 }, (_, i) => ({ ...base[7], id: 100 + i, level: 115, isChengyin: false }));
const tied = await search([...base.slice(0, -1), ...expensive, base[7]]);
assert.equal(tied.top10Builds[0].equippedItems.hands.id, 8);
assert.equal(tied.top10Builds[0].needChengyinCount, 0);
assert.equal(verified.length, 200);

// Hundreds of variants of the best outfit must not evict the other 19 physical outfits.
const rings = Array.from({ length: 20 }, (_, i) => ({ ...base[2], id: i + 100, subStats: [] }));
const varied = [...mixed.filter(item => item.slotId !== "3"), ...rings];
const diverse = await search(varied, {
    mode: "plan", bows: ["crit", "intent", "precision"],
    rate: items => (items.ring.id === 100 ? 100 : 10) + Object.values(items).filter(item => item.subStats[0]?.type === "劲").length
});
assert.equal(diverse.checkedCount, scores.size);
assert.equal(diverse.top10Builds.length, 20);
assert.equal(new Set(diverse.top10Builds.map(build => build.equippedItems.ring.id)).size, 20);
assert.equal(diverse.top10Builds[0].equippedItems.ring.id, 100);
assert.equal(verified.length, 20);
assert(diverse.generations >= 10);

const settings = { statCountLimits: { 势: { min: 99 } } };
const none = await search(mixed, { settings });
assert.match(none.constraintMessage, /全部候选/);
const partial = await search(varied, { settings, mode: "plan" });
assert.match(partial.constraintMessage, /尚未找到.*默认遍历/);
assert.equal(scores.size, 0);
console.log("genetic search regression tests passed");
