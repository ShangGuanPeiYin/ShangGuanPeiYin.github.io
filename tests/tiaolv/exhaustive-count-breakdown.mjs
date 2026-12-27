import assert from 'node:assert/strict';

globalThis.window = globalThis;
await import('../../static/tools/yysls-tiaolv/assets/js/best-build-algorithms.js');
const {createExhaustivePlan} = window.YYSLSBestBuildAlgorithms;
const settings = {
    identity: item => item.physical, needsChengyin: item => item.paid,
    interchangeable: false, maxNeedChengyin: null, bowCount: 5
};

function versions(physical, paid, targets, planned = false) {
    const id = physical + (paid ? '_chengyin' : '');
    const base = {id, physical, paid};
    const choices = [base];
    for (let i = 0; i < targets; i++) {
        const subStatIndex = planned ? i % 4 : 0;
        const toStat = 'target' + (planned ? Math.floor(i / 4) : i);
        choices.push({...base, id:id + '_trans_' + subStatIndex + '_' + toStat,
            __transmutationMeta:{subStatIndex, fromStat:'original', toStat, planned}});
    }
    return choices;
}

// Grouped synthetic items. Each tuple is [items, options per item, Chengyin cost, planned].
// The extra free crown is the original version of one of the four six-option crowns.
const groups = [
    [[1,7,1], [3,6,1]],
    [[2,6,1], [2,7,1], [2,21,1,true]],
    [[4,6,1], [3,5,1], [2,5,0], [1,25,1,true]],
    [[1,5,1], [3,6,1]],
    [[1,6,0], [4,6,1], [1,8,1], [1,7,1], [2,7,0], [1,29,1,true], [2,25,1,true]],
    [[7,6,1], [2,7,1], [2,7,0], [4,25,1,true]],
    [[1,7,0], [6,6,1], [4,7,1], [1,21,1,true], [1,29,1,true]],
    [[2,6,0], [1,7,0], [4,6,1], [5,7,1], [2,29,1,true]]
];
const pools = groups.map((definitions, slot) => definitions.flatMap(([n, options, cost, planned], group) =>
    Array.from({length:n}, (_, i) => versions([slot,group,i].join('-'), !!cost, options - 1, planned)).flat()
));
pools[2].push(...versions(pools[2][0].physical, false, 5));
const {summary} = createExhaustivePlan(pools, settings);
for (const [stage, sizes, count] of [
    ['equipment', [4,6,10,4,12,15,13,14], 31_449_600],
    ['chengyin', [4,6,11,4,12,15,13,14], 34_594_560],
    ['active', [25,28,56,23,62,74,73,80], 24_157_398_272_000],
    ['planned', [25,68,80,23,138,170,121,136], 1_207_588_673_280_000]
]) {
    const row = summary.stages[stage];
    assert.deepEqual(row.weapons, sizes.slice(0, 2));
    assert.deepEqual(row.factors, [sizes[0] * sizes[1], ...sizes.slice(2)]);
    assert.equal(row.beforeLimit, count);
    assert.equal(row.count, count);
}
assert.equal(summary.noTransferTotal, 172_972_800);
assert.equal(summary.total, 6_037_943_366_400_000);
const limited = createExhaustivePlan(pools, {...settings, maxNeedChengyin:4}).summary;
assert.equal(limited.equipmentCount, 147_744);
assert.equal(limited.total, 5_182_082_528_000);
assert.equal(limited.stages.planned.beforeLimit, summary.stages.planned.count);

// Verify the stages independently by brute force. Count physical sets only once,
// regardless of the number of versions that fit the budget.
function brute(groups, options, stage, limit) {
    const bags = new Set();
    const chosen = [];
    const actual = item => {
        const meta = item.__transmutationMeta;
        return meta && meta.fromStat !== meta.toStat;
    };
    function visit(slot, paid) {
        if (slot === groups.length) {
            bags.add(chosen.map(item => stage === 'equipment' ? item.physical : item.id).join('|'));
            return;
        }
        for (const item of groups[slot]) {
            if (paid + item.paid > limit || chosen.some(x => item.physical === x.physical)) continue;
            if (slot === 1 && options.interchangeable && chosen[0].physical > item.physical) continue;
            if (actual(item) && (stage === 'chengyin' || (stage === 'active' && item.__transmutationMeta.planned))) continue;
            chosen.push(item);
            visit(slot+1,paid + item.paid);
            chosen.pop();
        }
    }
    visit(0,0);
    return bags.size;
}

const weapons = [...versions('a',false,2), ...versions('a',true,2),
    ...versions('b',true,4,true), ...versions('c',false,1)];
const fixed = versions('b',true,1);
fixed[0].__transmutationMeta = {fromStat:'original', toStat:'original', planned:false};
const others = [ [...versions('d',true,4,true), ...versions('e',false,1)],
    ...['f','g','h','i','j'].map(id => versions(id,false,0)) ];
for (const [left, right, interchangeable] of [
    [weapons, [...weapons].reverse(), true],
    [fixed, weapons, false], [weapons, fixed, false], [fixed, fixed, false]
]) for (const mode of ['none','active','plan']) {
    const chain = [left,right,...others].map(pool => pool.filter(({__transmutationMeta:m}) =>
        !m || m.fromStat === m.toStat || mode === 'plan' || (mode === 'active' && !m.planned)));
    for (const maxNeedChengyin of [0,1,2,8]) for (const bowCount of [1,5]) {
        const opts = {...settings,interchangeable,maxNeedChengyin,bowCount};
        const plan = createExhaustivePlan(chain,opts);
        const summary = plan.summary;
        for (const key of ['equipment','chengyin','active','planned']) {
            const layer = summary.stages[key];
            assert.equal(layer.beforeLimit,brute(chain,opts,key,8));
            assert.equal(layer.count,brute(chain,opts,key,maxNeedChengyin));
        }
        assert.equal(summary.noTransferTotal,summary.stages.chengyin.count * bowCount);
        assert.equal(summary.total,summary.stages.planned.count * bowCount);
        assert.equal(summary.equipmentCount,summary.stages.equipment.count);
        // Check every suffix used by the iterator, including exhausted budgets.
        function walk(slot, first, spent) {
            if (slot === chain.length) return BigInt(bowCount);
            let n = 0n;
            for (let index = 0; index < chain[slot].length; index++) {
                if (slot === 1 && !plan.canPair(first,index)) continue;
                const used = spent + plan.costs[slot][index];
                const expected = used > maxNeedChengyin ? 0n : walk(slot+1,slot ? first : index,used);
                assert.equal(plan.remaining(slot,index,used),expected);
                n += expected;
            }
            return n;
        }
        assert.equal(walk(0,null,0),BigInt(summary.total));
    }
}
const wide = Array.from({length:8}, (_,slot) => versions('s'+slot,false,100,true));
const huge = createExhaustivePlan(wide,settings).summary;
assert.equal(huge.stages.planned.count,101n ** 8n);
assert.equal(huge.total,5n * 101n ** 8n);
assert.equal(huge.noTransferTotal,5);
console.log('Exhaustive count breakdown and iterator checks passed.');
