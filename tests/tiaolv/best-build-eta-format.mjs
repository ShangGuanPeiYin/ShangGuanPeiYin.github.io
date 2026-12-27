import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(
  new URL("../../static/tools/yysls-tiaolv/assets/js/app.min.js", import.meta.url),
  "utf8",
);
const match = source.match(/formatBestBuildEta = seconds => \{[\s\S]*?\n    \},/);
assert.ok(match, "best-build ETA formatter must exist");

const context = {};
vm.runInNewContext(`${match[0].replace(/,$/, ";")} this.format = formatBestBuildEta;`, context);

assert.equal(context.format(0.4), "不到 1 秒", "sub-second remainder is described as under one second");
assert.equal(context.format(30), "30 秒", "under a minute uses whole seconds");
assert.equal(context.format(90), "1 分 30 秒", "under an hour uses minutes and seconds");
assert.equal(context.format(119.6), "2 分 0 秒");
assert.equal(context.format(3725), "1 小时 2 分", "an hour or more uses hours and minutes");
assert.equal(context.format(90000), "1 天 1 小时");
assert.equal(context.format(31536000 * 1388.9), "约 1,388.9 年");
assert.equal(context.format(Infinity), "--", "an unknown speed yields a placeholder");
assert.equal(context.format(NaN), "--", "a non-numeric estimate yields a placeholder");
assert.equal(context.format(-1), "--", "a negative estimate yields a placeholder");

// Checks per second exclude pruned branches, but ETA and progress include them.
const start = source.indexOf("let lastPaint = -Infinity;", source.indexOf("executeBestBuild: function"));
const end = source.indexOf("this.state.bestBuildCancelled = false;", start);
assert.ok(start > 0 && end > start);
const fill = {
  style:{}, classList:{toggle() {}},
  parentElement:{setAttribute(name,value) { this[name] = value; }}
};
const detail = {};
let elapsed = 10000;
const report = vm.runInNewContext(source.slice(start,end) + "\nreport;", {
  progress:{isConnected:true}, fill, detail, space:{hidden:false}, alternative:{},
  performance:{now:()=>elapsed}, started:0, formatBestBuildEta:context.format
});
report(null, 100, 1000, 400, null, {});
assert.match(detail.textContent, /50%.*按条件跳过 400 个.*10\.0 个方案\/秒.*预计剩余 10 秒/);
elapsed += 1000;
report(null, 0, 1100, 550, null, {});
assert.match(detail.textContent, /0\.0 个方案\/秒.*预计剩余 11 秒/);
const huge = 10n ** 18n;
elapsed += 1000;
report(null, 1, huge, huge - 2n, null, {});
assert.match(detail.textContent, /^99\.99%/);
assert.equal(fill.style.width, "99.99%");
assert.equal(fill.parentElement["aria-valuenow"], "99.99");
report(null, 2, huge, huge - 2n, null, {});
assert.equal(fill.style.width, "100%");
assert.equal(fill.parentElement["aria-valuenow"], "100");
elapsed += 1000;
report("智能遗传搜索", .5, 40, 0, 130);
assert.match(detail.textContent, /^1\.25%.*10\.0 个候选\/秒/);

console.log("best-build ETA format tests passed");
