// Only run this offline on a reviewed reference snapshot. Nothing from the
// reference JavaScript is shipped here. JSON is the only output of this step.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const directory = process.argv[2];
const data = fs.readFileSync(path.join(directory, 'data.js'), 'utf8');
const app = fs.readFileSync(path.join(directory, 'app.js'), 'utf8');
const configFile = path.join(directory, 'config.json');
const ctx = vm.createContext({}, {codeGeneration:{strings:false, wasm:false}});
const evaluate = code => vm.runInContext(code, ctx, {timeout:3000});
evaluate(data);
if (fs.existsSync(configFile)) {
    const values = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    evaluate('applyRuntimeConfig(' + JSON.stringify(values.config ?? values) + ')');
}
const stats = JSON.parse(evaluate('(' + collect.toString() + ')()'));
function collect() {
    const names = new Set([
        ...Object.values(AFFIX_LIBRARY).flat().map(item => item.name),
        ...Object.values(WEAPON_KIND_TO_SHENLI), ...DINGYIN_COMMON, ...DINGYIN_RIGHT,
        ...AFFIX_ALIASES.flat(), ...Object.keys(CHARACTER_BASE_ATTRS),
        ...Object.values(FLOW_BASE_ATTRS_BY_SECT).flatMap(Object.keys),
        '外功防御', '最大气血', '指定武学增效', '对玩家单位增效', '全奇术增伤'
    ]);
    const limits = {};
    for (const name of names) {
        limits[name] = [getAffixMaxValue(name, '', false), getAffixMaxValue(name, '', true)];
    }
    // Strip descriptions, helper functions and any other presentation data.
    const talents = {};
    for (const [id, rows] of Object.entries(FLOW_TALENTS)) {
        talents[id] = rows.map(row => row.dyn ? TALENT_DYN_RULES[row.dyn] : {fixed:row.fixed});
    }
    return JSON.stringify({
        professions:PROFESSIONS, aliases:AFFIX_ALIASES, weapons:FLOW_WEAPONS, limits,
        fallbackPercent:getAffixMaxValue('', '%', false), config:RUNTIME_CONFIG,
        base:CHARACTER_BASE_ATTRS, convert:FIVE_DIM_CONVERT, sects:FLOW_BASE_ATTRS_BY_SECT,
        talents, sets:FLOW_SETS, defaults:FLOW_SET_DEFAULTS, bows:BOWS,
        xinfa:XINFA_LIBRARY, patches:XINFA_VER_PATCH, slots:XINFA_SLOT_COUNT,
        gear:EQUIP_BASE_ATTRS, left:LEFT_SLOTS, rates:RATE_DIVISORS,
        inputs:PZ_RATE_COORD_MAP, weaponLabel:PZ_WEAPON_BOOST_RE.source,
        resist:PZ_GAIN_RESIST_ATTRS, directCrit:PZ_B11_OVERRIDE
    });
}
stats.weaponMax = app.match(/const WEAPON_BOOST_KEY_RE\s*=\s*\/(.+)\/;/)[1];
stats.noMax = [...app.match(/const NO_MAX_VALUE_ATTRS\s*=\s*\[([^\]]+)]/)[1].matchAll(/'([^']+)'/g)].map(x=>x[1]);
assert(stats.noMax.length && stats.weaponMax);
for (const values of Object.values(stats.limits)) assert(values.every(Number.isFinite));
for (const {id, sect} of stats.professions) {
    assert(stats.talents[id]?.length && stats.talents[id].every(Boolean));
    assert(stats.sects[sect] && stats.xinfa[id]?.length && stats.weapons[id]?.length === 2);
}
process.stdout.write(JSON.stringify(stats));
