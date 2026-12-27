// Cross-check the generated programs against a local upstream snapshot.
// The upstream interpreter runs only here, never in the shipped calculator.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

const source = process.argv[2];
const extra = Number(process.argv[3] ?? 8);
if (!source || !Number.isSafeInteger(extra) || extra < 0)
    throw new Error('Usage: node tools/tiaolv-compiler/verify.mjs <snapshot-directory> [extra-cases]');
const base = new URL('../../static/tools/yysls-tiaolv/assets/engines/dae/',import.meta.url);
globalThis.window = globalThis;
await import(new URL('tables.js',base));
await import(new URL('fast-engine.js',base));
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json',base),'utf8'));
const read = name => {
    const bytes = fs.readFileSync(path.join(source,name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.sha256[name],name);
    return bytes.toString();
};
// Only load reviewed, hash-checked snapshots. The reference gets its own
// globals and intrinsics, with no host functions, module loader or I/O.
const reference = vm.createContext(Object.create(null), {
    name:'offline-formula-reference', codeGeneration:{strings:false,wasm:false},
    microtaskMode:'afterEvaluate'
});
const run = (script,filename='reference-check.js') =>
    vm.runInContext(script,reference,{filename,timeout:15000});
run('const window = globalThis;');
for (const name of ['pzdata','pzdata-alt','pzfast','pzcalc']) {
    run(read(name+'.js')+'\n;void 0;',name+'.js');
}
run(`
    let current;
    window.PZ_VER = {pick:()=>current, wantOf:()=>current.meta.ver};
    function choose(name, version) {
        current = PZDATA_ALT[name]?.[version] || PZDATA.schools[name];
        return current;
    }
    function calculate(cells) {
        return PZ_ENGINE.calcSchool(current.meta.school,cells,{});
    }
`);
// Only serialized primitives cross the boundary. Ordinary JSON would turn
// -0 into 0 and non-finite outputs into null, weakening Object.is checks.
function readValue(expression) {
    const text = run(`JSON.stringify(${expression}, (key,x) =>
        typeof x === 'number' && (!Number.isFinite(x) || Object.is(x,-0))
            ? {__float:Object.is(x,-0) ? '-0' : String(x)} : x)`);
    if (typeof text !== 'string') throw new Error('Invalid reference response');
    return JSON.parse(text, (key,x)=>x && typeof x.__float === 'string' ? Number(x.__float) : x);
}
assert.equal(readValue('PZDATA.version'),TiaolvEngine.version);
const versionsBySchool = readValue('PZDATA.versions');
assert.deepEqual(versionsBySchool,DaeTables.versions);

let state = 729821;
function random() {
    state = (Math.imul(1664525,state)+1013904223) >>> 0;
    return state / 4294967296;
}
function selectors(table,offset) {
    const data = {};
    for (const [k,choices] of Object.entries(table.meta.dv)) {
        if (!choices.length) continue;
        const value = choices[offset % choices.length];
        data[k] = typeof table.meta.cells[k]==='number' ? parseFloat(value)/100 : value;
    }
    return data;
}
function* cases(table) {
    yield {};
    yield {G1:'无关配置',G2:'无关配置',E22:'无关配置',XFD999:100};
    yield {B2:0,C2:0,B8:0,B9:0,B10:0};
    yield {B2:8192.000000000002,C2:8192,B8:1-Number.EPSILON,B9:1,B10:1+Number.EPSILON};
    yield {B2:617.0000000000001,C2:1234.0000000000002,B7:0,C7:0,D2:0,E2:0,B8:1,B9:0,B10:0};
    const options = Object.values(table.meta.dv);
    for (let i=0; i<Math.max(...options.map(o=>o.length)); ++i) yield selectors(table,i);
    for (let i=0; i<extra; ++i) {
        const data = selectors(table,i);
        for (const col of 'BCDE') {
            for (let r=2; r<=7; ++r) data[col+r] = random()*({B:2800,C:6500,D:120,E:0.45}[col]);
        }
        for (let r=8; r<=20; ++r) data['B'+r] = random();
        yield data;
    }
    yield {}; // Verify that a previous override cannot leak into another build.
}

let count = 0, tables = 0, differences = 0;
const start = performance.now();
for (const [name,versions] of Object.entries(versionsBySchool)) {
    for (const version of versions) {
        const current = readValue(`choose(${JSON.stringify(name)},${JSON.stringify(version)})`);
        const t = DaeTables.alternate[name]?.[version] || DaeTables.schools[name];
        assert.deepEqual(t,current);
        const score = TiaolvEngine.scorer(t);
        let checks = 0;
        for (const cells of cases(t)) {
            const ref = readValue(`calculate(${JSON.stringify(cells)})`);
            const out = TiaolvEngine.calculate(t,cells);
            assert.deepEqual(Object.keys(ref).sort(),Object.keys(out).sort());
            for (const k of Object.keys(ref)) if (!Object.is(ref[k],out[k])) {
                if (++differences<25) console.error(t.file,checks,k,ref[k],out[k]);
            }
            assert.ok(Object.is(score(cells),out.rate));
            assert.ok(Object.is(TiaolvEngine.rate(t,cells),out.rate));
            checks++;
        }
        count += checks;
        tables++;
        console.log(t.file,checks+' cases; cumulative differences '+differences);
    }
}
console.log({tables,count,differences,ms:Math.round(performance.now()-start)});
assert.equal(differences,0);
