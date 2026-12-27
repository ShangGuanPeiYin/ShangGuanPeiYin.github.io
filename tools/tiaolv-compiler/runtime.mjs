// This function is copied verbatim to the generated script. Decode only the
// selected workbook; unselected versions do not create instances or memories.
export function runtime(version, programs) {
    const instances = new WeakMap();
    function load(table) {
        let entry = instances.get(table);
        if (entry) return entry;
        const program = programs[table.file];
        if (!program || version !== window.DaeTables.version)
            throw new Error('找不到相应版本的预编译表格 ' + table.file);
        const {binary, pack, names} = program;
        const bytes = typeof Uint8Array.fromBase64 === 'function'
            ? Uint8Array.fromBase64(binary)
            : Uint8Array.from(atob(binary), c => c.charCodeAt(0));
        const module = new WebAssembly.Module(bytes);
        const {m,f} = new WebAssembly.Instance(module).exports;
        const mem = new Float64Array(m.buffer);
        const id = name => names[name] ?? names[name.toLowerCase()] ?? -1;
        const rate = cells => {
            pack(mem,cells,id);
            return f(0);
        };
        const calculate = cells => {
            pack(mem,cells,id);
            const rate = f(1);
            return {total:mem[0],adps:mem[1],rdps:mem[2],rdDps:mem[3],
                qi:table.meta.out.qi ? mem[4] : null, rate,base:table.meta.base};
        };
        entry = {rate,calculate};
        instances.set(table,entry);
        return entry;
    }
    // The selected mode is already present in the workbook override (E24).
    return Object.freeze({
        version,
        scorer(table) { return load(table).rate; },
        rate(table,cells) { return load(table).rate(cells); },
        calculate(table,cells) { return load(table).calculate(cells); }
    });
}
