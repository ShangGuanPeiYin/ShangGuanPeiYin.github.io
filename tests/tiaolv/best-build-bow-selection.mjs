import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(
  new URL("../../static/tools/yysls-tiaolv/assets/js/app.min.js", import.meta.url),
  "utf8",
);
const root = new URL("../../static/tools/yysls-tiaolv/", import.meta.url);
globalThis.window = globalThis;
for (const name of ["js/equipment-schema", "engines/dae/tables", "engines/dae/model", "engines/dae/config"]) {
  await import(new URL("assets/" + name + ".js", root));
}
const names = DaeConfig.common.BOW_NAMES;
const html = fs.readFileSync(new URL("index.html", root), "utf8");
const select = html.match(/<select id="bow-select"[^>]*>([\s\S]*?)<\/select>/)[1];
const options = Object.fromEntries(Array.from(select.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g), m => [m[1],m[2]]));
assert.deepEqual(options, {...names, none:"无弓诀"});
assert.deepEqual(Object.values(names).sort(), DaeModel.BOWS.map(b => b.name).sort());
for (const [key,name] of Object.entries(names)) {
  assert.equal(DaeConfig.context({className:"鸣金霆", bow:key}).bow.name, name);
}
assert.equal(DaeConfig.context({className:"鸣金霆", bow:"none"}).bow, null);

const match = source.match(/BEST_BUILD_BOW_TYPES = [\s\S]+?(?=\s*formatBestBuildEta =)/);
assert.ok(match, "best-build bow selection normalizer must exist");
const context = { CommonData:DaeConfig.common };
vm.runInNewContext(`const ${match[0].replace(/,$/, ";")} this.normalize = normalizeBestBuildBowTypes; this.checks = renderBestBuildBowChecks();`, context);
assert.equal(context.checks.match(/type="checkbox"/g).length, 5);
for (const [key,name] of Object.entries(names)) {
  assert.ok(context.checks.includes('value="' + key + '"'));
  assert.ok(context.checks.includes("<span>" + name + "</span>"));
}

assert.deepEqual(
  Array.from(context.normalize(undefined, "crit")),
  ["crit"],
  "an unset selection defaults to the current bow",
);
assert.deepEqual(
  Array.from(context.normalize(["precision", "intent"], "crit")),
  ["precision", "intent"],
  "any two selected bows are searched together",
);
assert.deepEqual(
  Array.from(context.normalize(["intent", "precision", "crit"], "precision")),
  ["precision", "crit", "intent"],
  "the three original bows keep their search order",
);
assert.deepEqual(Array.from(context.normalize([], "precision_crit")), ["precision_crit"]);
assert.deepEqual(Array.from(context.normalize(undefined, "none")), ["none"]);
assert.deepEqual(Array.from(context.normalize([], "none")), ["none"]);
assert.deepEqual(Array.from(context.normalize(["none"], "none")), ["none"]);
assert.deepEqual(Array.from(context.normalize(["crit"], "none")), ["crit"]);
assert.deepEqual(Array.from(context.normalize(["crit_intent","precision_crit","crit_intent"], "intent")),
  ["precision_crit","crit_intent"]);
assert.deepEqual(Array.from(context.normalize(Object.keys(names).reverse(), "crit")), Object.keys(names));
assert.deepEqual(
  Array.from(context.normalize(["crit", "crit", "invalid"], "precision")),
  ["crit"],
  "duplicates and unknown bow types are ignored",
);
assert.deepEqual(
  Array.from(context.normalize([], "intent")),
  ["intent"],
  "an empty selection falls back to the current bow",
);

console.log("best-build bow selection tests passed");
