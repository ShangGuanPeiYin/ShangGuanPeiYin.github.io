(function () {
    "use strict";

    const algorithms = new Map();

    function register(algorithm) {
        if (!algorithm || typeof algorithm !== "object") throw new TypeError("最佳配装算法必须是对象");
        const id = String(algorithm.id || "").trim();
        const name = String(algorithm.name || "").trim();
        if (!id) throw new Error("最佳配装算法缺少 id");
        if (!name) throw new Error(`最佳配装算法 ${id} 缺少 name`);
        if (typeof algorithm.search !== "function") throw new Error(`最佳配装算法 ${id} 缺少 search(context)`);
        if (algorithms.has(id)) throw new Error(`最佳配装算法已注册: ${id}`);
        const normalized = Object.freeze({
            id,
            name,
            description: String(algorithm.description || ""),
            search: algorithm.search
        });
        algorithms.set(id, normalized);
        return normalized;
    }

    function get(id) {
        return algorithms.get(String(id || "")) || null;
    }

    function list() {
        return Array.from(algorithms.values());
    }

    function compareBuilds(a, b) {
        return (b.rate ?? b.fastRate) - (a.rate ?? a.fastRate)
            || (a.needChengyinCount ?? 0) - (b.needChengyinCount ?? 0)
            || (a.transmutations?.length ?? 0) - (b.transmutations?.length ?? 0)
            || (a.sequence ?? 0) - (b.sequence ?? 0);
    }

    // Both searches keep the worst candidate at the root. The key excludes the
    // bow and transfer target so alternate versions improve just one entry.
    function createShortlist(capacity) {
        const heap = [], positions = new Map();
        const place = (index, entry) => {
            heap[index] = entry;
            positions.set(entry.key,index);
        };
        function down(i, entry) {
            while (i * 2 + 1 < heap.length) {
                let child = i * 2 + 1;
                if (child + 1 < heap.length && compareBuilds(heap[child+1].value, heap[child].value) > 0) child++;
                if (compareBuilds(heap[child].value, entry.value) <= 0) break;
                place(i, heap[child]);
                i = child;
            }
            place(i,entry);
        }
        return {
            competitive(rate, cost) {
                if (heap.length < capacity) return true;
                const worst = heap[0].value;
                return rate > worst.fastRate || (rate === worst.fastRate && cost <= worst.needChengyinCount);
            },
            keep(key, value) {
                const index = positions.get(key);
                const entry = {key,value};
                if (index !== undefined) {
                    value.sequence = heap[index].value.sequence;
                    if (compareBuilds(value,heap[index].value) < 0) down(index,entry);
                } else if (heap.length === capacity) {
                    if (compareBuilds(value,heap[0].value) >= 0) return;
                    positions.delete(heap[0].key);
                    down(0,entry);
                } else {
                    let i = heap.length;
                    while (i > 0) {
                        const parent = (i-1) >> 1;
                        if (compareBuilds(value,heap[parent].value) <= 0) break;
                        place(i,heap[parent]);
                        i = parent;
                    }
                    place(i,entry);
                }
            },
            sorted: () => heap.map(entry=>entry.value).sort(compareBuilds)
        };
    }

    // 等价只看本次生效的词条。主、副词条计入同一个多重集，定音和品质单独核对。
    // 不就地排序，不预先相加，保留重复条目、原始数值和转律位置。
    function effectKey(item, keepOrder = false) {
        const pair = stat => stat && [stat.type, Number(stat.value)];
        const stats = [item.mainStat, ...(item.subStats || [])].map(s => JSON.stringify(pair(s)));
        if (!keepOrder) stats.sort();
        return JSON.stringify([item.slotId, String(item.slotId) === "1" ? item.weaponTypeId : null,
            !!item.isPurple, pair(item.dingyinStat), stats]);
    }

    function transfer(item) {
        const meta = item.__transmutationMeta;
        return meta?.fromStat && meta.toStat && meta.fromStat !== meta.toStat ? meta : null;
    }

    // level 是实物等级。承音模拟只改变词条，不提高用于择优的等级。
    function preference(a, b) {
        return b.level - a.level || a.transfers - b.transfers || a.cost - b.cost || a.changed - b.changed;
    }

    // 只有两把武器可能共用同一个实物池。每档成本取两个不同 ID 就能避开另一把。
    function bestPerCost(group, slot) {
        const seen = [new Set(), new Set()];
        return group.filter(entry => {
            const ids = seen[entry.cost];
            if (ids.size >= (slot < 2 ? 2 : 1) || ids.has(entry.id)) return false;
            ids.add(entry.id);
            return true;
        });
    }

    function createReplacementIndex(owner, slots, pools, interchangeable, identity, needsChengyin) {
        const prepared = pools.map((pool, i) => {
            const slot = slots[i];
            return pool.map(item => owner.addFullDingyinToEquips({[slot]:item})[slot]);
        });
        const describe = item => ({
            item, id: String(identity(item)), level: Number(item.level) || 105,
            transfers: Number(!!transfer(item)), cost: Number(!!needsChengyin(item)), changed: 1
        });
        // 备用堆使用组中最优实物的短编码，避免大量同效低级装备挤掉其他搭配。
        // 实际替换仍在最终复核时联合考虑两个武器和整套装备的承音预算。
        const codes = new Map();
        let hasAlternatives = false;
        const keys = [];
        const groups = prepared.map((pool, i) => {
            const byEffect = new Map();
            const entries = pool.map(item => {
                const effect = effectKey(item);
                if (!byEffect.has(effect)) byEffect.set(effect, []);
                const entry = describe(item);
                byEffect.get(effect).push(entry);
                return entry;
            });
            for (const [effect, group] of byEffect) {
                group.sort(preference);
                const best = group[0];
                if (preference(best, group[group.length-1]) < 0) hasAlternatives = true;
                const representative = best.id + ":" + Number(String(best.item.id).includes("_chengyin"));
                if (!codes.has(representative)) codes.set(representative, codes.size);
                for (const entry of group) entry.code = codes.get(representative);
                byEffect.set(effect, {all:group, best:bestPerCost(group, i)});
            }
            keys.push(entries.map(entry => entry.code));
            return byEffect;
        });
        function key(indices) {
            let a = keys[0][indices[0]], b = keys[1][indices[1]];
            if (interchangeable && a > b) [a,b] = [b,a];
            let result = a + "/" + b;
            for (let i = 2; i < slots.length; i++) result += "/" + keys[i][indices[i]];
            return result;
        }
        return {prepared, groups, describe, hasAlternatives, key};
    }

    function preferredOutfit(items, {slots, lockedSlot, maxNeedChengyin}, index, keepOrder) {
        const limit = maxNeedChengyin ?? slots.length;
        let states = [{level:0, transfers:0, cost:0, changed:0, choices:[]}];
        for (const [i, slot] of slots.entries()) {
            const original = {...index.describe(items[slot]), changed:0};
            const group = slot === lockedSlot ? null : index.groups[i].get(effectKey(original.item));
            let alternatives = group?.best || [];
            if (keepOrder && group) {
                const exact = effectKey(original.item, true);
                alternatives = bestPerCost(group.all.filter(x => effectKey(x.item, true) === exact), i);
            }
            const next = [];
            for (const entry of [original, ...alternatives]) {
                if (entry.changed && entry.item.id === original.item.id) continue;
                for (const prev of states) {
                    const cost = prev.cost + entry.cost;
                    if (cost > limit || prev.choices.some(other => other.id === entry.id)) continue;
                    const candidate = {
                        cost, level:prev.level + entry.level, transfers:prev.transfers + entry.transfers,
                        changed:prev.changed + entry.changed, choices:prev.choices.concat(entry)
                    };
                    // 第一把武器先保留不同实物；配成一对后每档承音成本只留最优解。
                    if (!i) next.push(candidate);
                    else if (!next[cost] || preference(candidate, next[cost]) < 0) next[cost] = candidate;
                }
            }
            states = next.filter(Boolean);
        }
        return states.sort(preference)[0];
    }

    function sameResult(original, actual) {
        if (!actual || !Number.isFinite(actual.rate)) return false;
        for (const name of ["rate", "damage", "dps", "rdps"]) {
            if (original[name] != null && original[name] !== actual[name]) return false;
        }
        if (!original.panel) return true;
        const keys = Object.keys(original.panel);
        return !!actual.panel && keys.length === Object.keys(actual.panel).length &&
            keys.every(name => original.panel[name] === actual.panel[name]);
    }

    // 共用终审。主堆和后备堆均为有界候选集，不重新遍历装备笛卡尔积。
    function finalizeBuilds(verified, options) {
        if (!verified.length) return [];
        const {owner, slots, pools, identity, needsChengyin, interchangeable, recalculate} = options;
        const index = options.replacementIndex ||
            createReplacementIndex(owner, slots, pools, interchangeable, identity, needsChengyin);
        const exact = (items, bow) => JSON.stringify([bow, ...slots.map(slot => items[slot].id)]);
        const scores = new Map(verified.map(build => [exact(build.equippedItems, build.bowType), build]));
        function verify(items, bow) {
            const key = exact(items, bow);
            if (!scores.has(key)) scores.set(key, recalculate(items, bow));
            return scores.get(key);
        }
        function improve(build, keepOrder = false) {
            if (!index.hasAlternatives) return build;
            const before = build.equippedItems;
            const best = preferredOutfit(before, options, index, keepOrder);
            if (!best?.changed) return build;
            const equippedItems = {}, transmutations = [], replacements = [];
            best.choices.forEach(({item,changed,id,level}, i) => {
                const slotKey = slots[i], source = before[slotKey], meta = transfer(item);
                const slotName = owner.getSlotName(slotKey);
                equippedItems[slotKey] = item;
                if (meta) transmutations.push({...meta, sourceEquipId:id, equipName:item.name, slotKey, slotName});
                if (changed) replacements.push({
                    slotKey, slotName, fromId:identity(source), toId:id, fromName:source.name, toName:item.name,
                    fromLevel:Number(source.level) || 105, toLevel:level,
                    fromTransfer:!!transfer(source), toTransfer:!!meta
                });
            });
            // 若词条排列影响浮点累加顺序，仅在保持原顺序的候选中再选一次。
            if (!sameResult(build, verify(equippedItems, build.bowType))) {
                return keepOrder ? build : improve(build, true);
            }
            return {...build, equippedItems, transmutations, replacements, needChengyinCount:best.cost};
        }

        const unique = new Map();
        function keep(build) {
            const result = improve(build);
            const keys = slots.map(slot => {
                const item = result.equippedItems[slot];
                return identity(item) + ":" + Number(String(item.id).includes("_chengyin"));
            });
            if (interchangeable && keys[0] > keys[1]) [keys[0],keys[1]] = [keys[1],keys[0]];
            const key = JSON.stringify(keys);
            const current = unique.get(key);
            if (!current || compareBuilds(result, current) < 0) unique.set(key, result);
        }
        for (const build of verified) {
            if (options.isCancelled?.()) return [];
            keep(build);
        }
        if (unique.size < 20 && unique.size < verified.length && options.reserve) {
            for (const build of options.reserve()) {
                if (options.isCancelled?.()) return [];
                const score = verify(build.equippedItems, build.bowType);
                if (Number.isFinite(score?.rate)) keep({...build, ...score});
            }
        }
        return [...unique.values()].sort(compareBuilds).slice(0,20)
            .map(({sequence, fastRate, panel, ...result}) => result);
    }

    function createPanelFilter(limits) {
        const checks = [];
        for (const [field, stat] of [
            ["minOuterAttack", "最小外功攻击"], ["maxOuterAttack", "最大外功攻击"],
            ["precisionRate", "实际精准率"], ["critRate", "实际会心率"], ["intentRate", "实际会意率"]
        ]) {
            const {min, max} = limits?.[field] || {};
            if (min || max) checks.push({stat, min, max});
        }
        return checks.length ? panel => {
            for (const {stat, min, max} of checks) {
                const value = panel[stat] ?? 0;
                if ((min && value < min) || (max && value > max)) return false;
            }
            return true;
        } : null;
    }

    // Each gear variant is converted to full Dingyin once. Input objects are stable
    // for the duration of this search, so the panel compiler can reuse their affixes.
    function createSearchRate(owner, slots, pools, bows, optionsFor, limits, replacementIndex) {
        const accept = createPanelFilter(limits);
        const scores = new Map(bows.map(bow => [bow, window.YYSLSCalculation.createSearch(optionsFor(bow), accept)]));
        const prepared = replacementIndex?.prepared || pools.map((pool, i) => {
            const slot = slots[i];
            return pool.map(item => owner.addFullDingyinToEquips({[slot]:item})[slot]);
        });
        const equipped = {};
        return (indices, bow) => {
            for (let i = 0; i < slots.length; i++) equipped[slots[i]] = prepared[i][indices[i]];
            return scores.get(bow)(equipped);
        };
    }
    // Both the counter and the iterator use the same physical IDs, weapon order
    // and Chengyin budget. Count suffixes without building the Cartesian product.
    function createExhaustivePlan(pools, { identity, needsChengyin, interchangeable, maxNeedChengyin, bowCount }) {
        const limit = maxNeedChengyin == null ? pools.length : Math.min(pools.length, maxNeedChengyin);
        const ids = pools.map(pool => pool.map(identity));
        const costs = pools.map(pool => pool.map(item => needsChengyin(item) ? 1 : 0));
        // 0 保留词条，1 已转律切换，2 待转律规划。锁定位置的原词也有元数据。
        const stagesBySlot = pools.map(pool => pool.map(item => {
            const meta = item?.__transmutationMeta;
            if (!meta || meta.fromStat === meta.toStat) return 0;
            return meta.planned ? 2 : 1;
        }));
        const grouped = stage => ids.map((pool, slot) => {
            const byId = new Map();
            pool.forEach((id, index) => {
                if (!byId.has(id)) byId.set(id, [0n, 0n]);
                if (stagesBySlot[slot][index] <= stage) byId.get(id)[costs[slot][index]]++;
            });
            return byId;
        });
        const groups = grouped(2);
        // Only the two weapon slots normally share physical items. Detect a
        // malformed imported inventory once, outside the hot combination loop.
        const seen = new Set();
        const overlaps = groups.some((group,slot) => {
            for (const id of group.keys()) {
                if (slot >= 2 && seen.has(id)) return true;
                seen.add(id);
            }
            return false;
        });
        const distinct = overlaps
            ? indices => new Set(ids.map((pool,i)=>pool[indices[i]])).size === ids.length
            : () => true;
        const outfits = groups.map((group,i)=>{
            const index = new Map(Array.from(group.keys(),(id,k)=>[id,k]));
            return pools[i].map((item,j)=>2*index.get(ids[i][j]) + Number(String(item.id).includes("_chengyin")));
        });
        const outfitKey = indices => {
            let result = '';
            for(let i=0;i<outfits.length;i++) result += '/' + outfits[i][indices[i]];
            return result;
        };
        const order = new Map(Array.from(groups[0].keys(), (id, index) => [id, index]));
        function canPair(left, right) {
            const a = ids[0][left], b = ids[1][right];
            return interchangeable ? order.get(a) < order.get(b) : a !== b;
        }

        const asCount = n => n <= Number.MAX_SAFE_INTEGER ? Number(n) : n;
        // 各层都按同一套配对和承音额度计算，不能用平均转律数乘实物套数。
        // 仅遍历器使用带弓的后缀，以便跳过整枝时计入该枝的所有弓诀。
        function count(layer, physical = false, multiplier = 1n) {
            const weights = pair => !physical ? pair : pair[0] ? [1n, 0n] : [0n, 1n];
            function sum(group) {
                let free = 0n, paid = 0n;
                for (const pair of group.values()) {
                    const [a, b] = weights(pair);
                    free += a;
                    paid += b;
                }
                return [free, paid];
            }
            const extend = (tail, free, paid) => tail.map((n, remaining) =>
                free * n + (remaining ? paid * tail[remaining - 1] : 0n));
            const suffix = [];
            const sizes = layer.map(sum);
            suffix[pools.length] = new Array(limit + 1).fill(multiplier);
            for (let i = pools.length - 1; i >= 2; i--) {
                suffix[i] = extend(suffix[i + 1], ...sizes[i]);
            }

            // Shared weapon pool: remove each weapon and all those preceding it.
            // Fixed or distinct weapon slots: exclude only the exact same item.
            const afterFirst = new Map();
            let [free, paid] = sizes[1], total = 0n, weaponPairs = 0n;
            for (const [id, pair] of layer[0]) {
                const [a, b] = layer[1].has(id) ? weights(layer[1].get(id)) : [0n, 0n];
                const tail = extend(suffix[2], free - a, paid - b);
                const [leftFree, leftPaid] = weights(pair);
                weaponPairs += (leftFree + leftPaid) * (free + paid - a - b);
                afterFirst.set(id, tail);
                total += extend(tail, leftFree, leftPaid)[limit];
                if (interchangeable) {
                    free -= a;
                    paid -= b;
                }
            }
            const counts = sizes.map(([free, paid]) => free + paid);
            const factors = [weaponPairs, ...counts.slice(2)];
            const stage = {
                count: asCount(total / multiplier),
                factors: factors.map(asCount),
                weapons: counts.slice(0, 2).map(asCount),
                beforeLimit: asCount(factors.reduce((a,b) => a * b))
            };
            return { total, suffix, afterFirst, stage };
        }
        const variants = count(groups, false, BigInt(bowCount));
        const stages = {
            equipment: count(groups, true).stage,
            chengyin: count(grouped(0)).stage,
            active: count(grouped(1)).stage,
            planned: variants.stage
        };
        const summary = {
            stages,
            equipmentCount: stages.equipment.count,
            noTransferTotal: asCount(BigInt(stages.chengyin.count) * BigInt(bowCount)),
            total: asCount(variants.total),
            bowCount, interchangeable, limit,
            equipmentFactors: stages.equipment.factors,
            variantFactors: stages.planned.factors
        };
        return {
            summary, costs, canPair, asCount, distinct, outfitKey,
            remaining(depth, index, used) {
                if (used > limit) return 0n;
                const tail = depth === 0 ? variants.afterFirst.get(ids[0][index]) : variants.suffix[depth + 1];
                return tail[limit - used];
            }
        };
    }

    function deduplicateCandidatesByQuality(candidates, getQuality) {
        const bestByStats = new Map();
        const isBetter = (candidate, current) => {
            const qualityDiff = Number(getQuality(candidate)) - Number(getQuality(current));
            if (qualityDiff) return qualityDiff > 0;
            const candidateTransmuted = !!candidate.__transmutationMeta;
            const currentTransmuted = !!current.__transmutationMeta;
            if (candidateTransmuted !== currentTransmuted) return !candidateTransmuted;
            const candidateNeedsChengyin = String(candidate.id || "").includes("_chengyin");
            const currentNeedsChengyin = String(current.id || "").includes("_chengyin");
            return candidateNeedsChengyin !== currentNeedsChengyin && !candidateNeedsChengyin;
        };
        (candidates || []).forEach(candidate => {
            if (!candidate) return;
            const key = [
                candidate.slotId || "",
                candidate.weaponTypeId || "",
                candidate.mainStat && candidate.mainStat.type || "",
                (candidate.subStats || []).map(stat => stat && stat.type || "").sort().join("\u0001")
            ].join("\u0002");
            const current = bestByStats.get(key);
            if (!current || isBetter(candidate, current)) bestByStats.set(key, candidate);
        });
        return Array.from(bestByStats.values());
    }

    const GENETIC_DEFAULTS = Object.freeze({
        islands: 4,
        population: 64,
        generations: 40,
        elitism: 8,
        tournamentSize: 4,
        crossoverRate: .85,
        mutationMin: .12,
        mutationMax: .35,
        migrationEvery: 5,
        migrants: 4,
        stagnationGenerations: 10,
        archiveSize: 200
    });

    // A gene is usable only when a complete suffix fits the remaining Chengyin budget.
    // This also accounts for a fixed second weapon that the first one may not consume.
    function createGeneticPlan(pools, options, random) {
        const { summary, costs, canPair, remaining, distinct, outfitKey } = createExhaustivePlan(pools, options);
        const legal = (genes, slot, index, used) =>
            (slot !== 1 || canPair(genes[0], index)) && remaining(slot, index, used + costs[slot][index]) > 0n;
        function repair(individual) {
            const genes = individual.genes.slice();
            if (options.interchangeable && canPair(genes[1], genes[0])) {
                [genes[0], genes[1]] = [genes[1], genes[0]];
            }
            let used = 0;
            for (let slot = 0; slot < pools.length; slot++) {
                if (!legal(genes, slot, genes[slot], used)) {
                    const size = pools[slot].length, start = Math.floor(random() * size);
                    let step = 0;
                    while (step < size && !legal(genes, slot, (start + step) % size, used)) step++;
                    if (step === size) throw new Error("没有可用的武器搭配或承音额度");
                    genes[slot] = (start + step) % size;
                }
                used += costs[slot][genes[slot]];
            }
            return { genes };
        }

        // When every legal combination fits in the first population, seed each once.
        // Never expand the full product of a large inventory.
        function seeds(capacity) {
            const result = [], genes = [];
            function visit(slot, used) {
                if (slot === pools.length) {
                    for (let bow = 0; bow < options.bowCount; bow++) result.push({ genes: [...genes, bow] });
                    return;
                }
                for (let i = 0; i < pools[slot].length; i++) {
                    if (!legal(genes, slot, i, used)) continue;
                    genes[slot] = i;
                    visit(slot + 1, used + costs[slot][i]);
                }
            }
            if (summary.total > 0 && summary.total <= capacity) visit(0, 0);
            return result;
        }
        return { summary, repair, seeds, distinct, outfitKey, costs };
    }

    function hashSeed(value) {
        let hash = 2166136261;
        const text = String(value || "genetic-optimizer");
        for (let index = 0; index < text.length; index++) {
            hash ^= text.charCodeAt(index);
            hash = Math.imul(hash, 16777619);
        }
        return hash >>> 0 || 1;
    }

    function createGeneticCore(options) {
        let state = hashSeed(options && options.seed);
        const cache = new Map();
        const random = () => {
            state += 0x6D2B79F5;
            let value = state;
            value = Math.imul(value ^ value >>> 15, value | 1);
            value ^= value + Math.imul(value ^ value >>> 7, value | 61);
            return ((value ^ value >>> 14) >>> 0) / 4294967296;
        };
        const clone = individual => ({ ...individual, genes: individual.genes.slice() });
        const tournament = (population, size) => {
            let selected = null;
            for (let index = 0; index < Math.max(1, size); index++) {
                const candidate = population[Math.floor(random() * population.length)];
                if (!selected || candidate.fitness > selected.fitness) selected = candidate;
            }
            return clone(selected);
        };
        const crossover = (left, right, rate) => {
            const first = clone(left), second = clone(right);
            if (random() >= rate) return [first, second];
            for (let index = 0; index < first.genes.length; index++) {
                if (random() < .5) [first.genes[index], second.genes[index]] = [second.genes[index], first.genes[index]];
            }
            // Keep the two weapon genes linked in half of crossovers.
            if (first.genes.length > 1 && random() < .5) {
                [first.genes[0], first.genes[1]] = [left.genes[0], left.genes[1]];
                [second.genes[0], second.genes[1]] = [right.genes[0], right.genes[1]];
            }
            return [first, second];
        };
        const mutate = (individual, pools, rate) => {
            const result = clone(individual);
            const edits = random() < .25 ? 2 : 1;
            for (let edit = 0; edit < edits; edit++) {
                if (random() >= rate) continue;
                const index = Math.floor(random() * result.genes.length);
                const pool = pools[index] || [];
                if (pool.length > 1) {
                    let next = Math.floor(random() * pool.length);
                    if (next === result.genes[index]) next = (next + 1) % pool.length;
                    result.genes[index] = next;
                }
            }
            return result;
        };
        const repair = (individual, pools) => {
            const result = clone(individual), used = new Set();
            result.genes.forEach((gene, index) => {
                const pool = pools[index] || [];
                let candidate = pool[gene];
                const identity = item => {
                    const id = item && (item.originalId || item.sourceEquipId || item.id);
                    return String(id || "").replace(/_chengyin(?:_trans_.*)?$|_trans_.*$/, "");
                };
                if (candidate && used.has(identity(candidate))) {
                    const replacement = pool.findIndex(item => item && !used.has(identity(item)));
                    if (replacement >= 0) {
                        result.genes[index] = replacement;
                        candidate = pool[replacement];
                    }
                }
                if (candidate) used.add(identity(candidate));
            });
            return result;
        };
        const migrate = (islands, count) => {
            const outgoing = islands.map(island => island.slice().sort((left, right) => right.fitness - left.fitness).slice(0, count).map(clone));
            islands.forEach((island, index) => {
                const incoming = outgoing[(index - 1 + islands.length) % islands.length];
                island.sort((left, right) => left.fitness - right.fitness);
                incoming.forEach((individual, incomingIndex) => { island[incomingIndex] = individual; });
            });
        };
        return {
            random, tournament, crossover, mutate, repair, migrate,
            cachedEvaluate(key, evaluate) {
                if (!cache.has(key)) cache.set(key, evaluate());
                return cache.get(key);
            },
            getCached(key) {
                return cache.get(key);
            },
            setCached(key, value) {
                cache.set(key, value);
                return value;
            },
            ensureActive(isCancelled) {
                if (isCancelled && isCancelled()) throw new Error("genetic optimizer cancelled");
            }
        };
    }

    register({
        id: "genetic-optimizer",
        name: "智能遗传搜索",
        description: "近似搜索：多岛遗传优化，适合大型装备库",
        search: context => context.owner.findBestBuildGenetic(context)
    });

    window.YYSLSBestBuildAlgorithms = Object.freeze({
        register, get, list, compareBuilds, createShortlist, createReplacementIndex, finalizeBuilds, createPanelFilter,
        createSearchRate, createExhaustivePlan, createGeneticPlan, deduplicateCandidatesByQuality, createGeneticCore, GENETIC_DEFAULTS
    });
}());
