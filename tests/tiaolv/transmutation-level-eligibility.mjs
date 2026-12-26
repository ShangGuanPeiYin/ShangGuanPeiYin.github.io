import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const localUrl = new URL(
  "../../static/tools/yysls-tiaolv/assets/js/local-customizations.js",
  import.meta.url,
);
const appUrl = new URL(
  "../../static/tools/yysls-tiaolv/assets/js/app.min.js",
  import.meta.url,
);
const source = fs.readFileSync(localUrl, "utf8");
const appSource = fs.readFileSync(appUrl, "utf8");

// 旧装备的等级、品质、承音和已废弃的勾选字段均不影响转律。
const helpers = source.slice(source.indexOf("const TRANSMUTATION_STATUS_MODEL_VERSION"),
  source.indexOf("    function purgeRemovedTransmutationCooldownData"));
const variants = appSource.match(/getTransmutationVariants: (function [\s\S]*?\n        })/);
assert.ok(variants);
const context = {
  CommonData: { TRANSMUTATION_POOLS: { 通用: ["劲", "会心率", "势"] }, PERCENT_STATS: ["会心率"] },
  getChengyinValue: () => 10,
};
vm.runInNewContext(helpers + "\nthis.getVariants = " + variants[1], context);
const status = { state: "active", subStatIndex: 1, excludedTargets: ["势"], modelVersion: 3 };
for (const level of [96, 100, 105, 110, 115, 120, "96", undefined]) {
  for (const old of [{}, { isTransmutable: false }, { isTransmutable: true, isPurple: true, isChengyin: true }]) {
    const item = { ...old, level, id: 1, subStats: [{ type: "劲" }, { type: "会心率" }] };
    const normalized = context.filterZhuanlvMapForEquips({ 1: status, 2: status }, [item]);
    assert.deepEqual(JSON.parse(JSON.stringify(normalized)), { 1: status });
    assert.equal(context.normalizeZhuanlvStatus({ ...status, subStatIndex: 4 }, item), null);
    assert.equal(context.normalizeZhuanlvStatus({ ...status, state: "none" }, item), null);
    const result = context.getVariants(item, "", null, true);
    assert.deepEqual(Array.from(result, x => x.toStat), ["势", "势"]);
    assert.deepEqual(Array.from(result, x => x.subIndex), [0, 1]);
    assert.equal(context.getVariants(item, "", 1, true).length, 1);
    assert.equal(item.subStats[1].type, "会心率");
  }
}
assert.equal(context.normalizeZhuanlvStatus(status, null), null);
assert.equal(context.getVariants({ subStats: [] }, "", null, true).length, 0);
assert.doesNotMatch(appSource + source, /is-transmutable|transmutableCheck|isTransmutableEquip|isTransmutationLevel/);
console.log("All equipment levels support transmutation and preserve valid slot records");
