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

    // Initial ranking needs only the workbook's graduation cell. Isolate this
    // workbook from the full calculator and always rescore finalists there.
    function createSearchRate(runtime, total) {
        const model = window.DaeModel;
        if (total <= 512 || runtime?.engineId !== "dae" || !runtime.available ||
            !model?.makeWb || !runtime.exportClassInputData || !runtime.config?.context) return null;
        let table, mode, workbook, disabled = false;
        const rates = new Map();
        return options => {
            if (disabled) return null;
            try {
                const input = runtime.exportClassInputData(options);
                const context = runtime.config.context(options);
                if (context.table !== table || context.mode !== mode) {
                    table = context.table;
                    mode = context.mode;
                    workbook = model.makeWb(input.className);
                    rates.clear();
                }
                const cells = Object.fromEntries(input.fields.map((field, i) => [field, input.values[i]]));
                const key = JSON.stringify(cells);
                if (rates.has(key)) return rates.get(key);
                workbook.setOverride("期望", cells);
                workbook.setOverride("RD", {});
                workbook.resetCache();
                const value = workbook.get(table.meta.out.rate);
                if (!Number.isFinite(value)) return null;
                const rate = value * 100;
                if (rates.size >= 4096) rates.delete(rates.keys().next().value);
                rates.set(key, rate);
                return rate;
            } catch {
                // An incompatible table or runtime must use the full calculation.
                disabled = true;
                return null;
            }
        };
    }

    // Both the counter and the iterator use the same physical IDs, weapon order
    // and Chengyin budget. Count suffixes without building the Cartesian product.
    function createExhaustivePlan(pools, { identity, needsChengyin, interchangeable, maxNeedChengyin, bowCount }) {
        const limit = maxNeedChengyin == null ? pools.length : Math.min(pools.length, maxNeedChengyin);
        const ids = pools.map(pool => pool.map(identity));
        const costs = pools.map(pool => pool.map(item => needsChengyin(item) ? 1 : 0));
        const groups = ids.map((pool, slot) => {
            const byId = new Map();
            pool.forEach((id, index) => {
                if (!byId.has(id)) byId.set(id, [0n, 0n]);
                byId.get(id)[costs[slot][index]]++;
            });
            return byId;
        });
        const order = new Map(Array.from(groups[0].keys(), (id, index) => [id, index]));
        function canPair(left, right) {
            const a = ids[0][left], b = ids[1][right];
            return interchangeable ? order.get(a) < order.get(b) : a !== b;
        }

        // For physical outfits count each item once, using its lowest possible cost.
        // For simulations count every legal variant and every selected bow.
        function count(physical) {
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
            suffix[pools.length] = new Array(limit + 1).fill(physical ? 1n : BigInt(bowCount));
            for (let i = pools.length - 1; i >= 2; i--) {
                suffix[i] = extend(suffix[i + 1], ...sum(groups[i]));
            }

            // Shared weapon pool: remove each weapon and all those preceding it.
            // Fixed or distinct weapon slots: exclude only the exact same item.
            const afterFirst = new Map();
            let [free, paid] = sum(groups[1]), total = 0n, weaponPairs = 0n;
            for (const [id, pair] of groups[0]) {
                const [a, b] = groups[1].has(id) ? weights(groups[1].get(id)) : [0n, 0n];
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
            return { total, suffix, afterFirst, weaponPairs };
        }
        const variants = count(false), physical = count(true);
        const asCount = n => n <= Number.MAX_SAFE_INTEGER ? Number(n) : n;
        const summary = {
            equipmentCount: asCount(physical.total),
            total: asCount(variants.total),
            bowCount, interchangeable, limit,
            equipmentFactors: [asCount(physical.weaponPairs), ...groups.slice(2).map(group => group.size)],
            variantFactors: [asCount(variants.weaponPairs), ...pools.slice(2).map(pool => pool.length)]
        };
        return {
            summary, costs, canPair, asCount,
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
        const { summary, costs, canPair, remaining } = createExhaustivePlan(pools, options);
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
        return { summary, repair, seeds };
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

    window.YYSLSBestBuildAlgorithms = Object.freeze({ register, get, list, compareBuilds, createSearchRate, createExhaustivePlan, createGeneticPlan, deduplicateCandidatesByQuality, createGeneticCore, GENETIC_DEFAULTS });
}());
