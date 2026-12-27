// The compiler emits a closed WebAssembly module for each sheet version.
// It imports nothing. One call takes a flag (0 = rate, 1 = all outputs).
// The first 5 double words in memory are outputs. The rest are inputs.
export const outputFields = ['total','adps','rdps','rdDps','qi'];
const f64 = 0x7c, i32 = 0x7f;
const opcodes = {
    '+':0xa0, '-':0xa1, '*':0xa2, '/':0xa3, neg:0x9a,
    '=':0x61, '<>':0x62, '<':0x63, '>':0x64, '<=':0x65, '>=':0x66,
    AND:0x71, OR:0x72, num:0xb7, select:0x1b
};

function uint(value) {
    const bytes = [];
    do {
        const n = value & 127;
        value >>>= 7;
        bytes.push(value ? n | 128 : n);
    } while (value);
    return bytes;
}

const constants = new Map();
function f64const(n) {
    const key = Object.is(n,-0) ? '-0' : n;
    if (!constants.has(key)) {
        const bytes = Buffer.alloc(9);
        bytes[0] = 0x44;
        bytes.writeDoubleLE(n,1);
        constants.set(key,bytes);
    }
    return constants.get(key);
}
function section(id,payload) {
    return Buffer.concat([Buffer.from([id,...uint(payload.length)]),Buffer.from(payload)]);
}

export function emitWasm({outputs,nodes,inputs,symbols}) {
    const offsets = new Map(inputs.map((v,i)=>[v.coord,8*(i+outputFields.length)]));
    const users = new Uint32Array(nodes.length);
    // One-use values remain on the operand stack. Reused subexpressions are
    // saved in typed locals on their first visit (local.tee).
    function use(x) {
        if (users[x.id]++) return;
        for (const arg of x.args) use(arg);
        if (x.op === 'fallback') use(x.args[0]);
        if (x.op === 'MIN' || x.op === 'MAX')
            for (const arg of x.args) use(arg);
    }
    for (const root of Object.values(outputs)) use(root);
    const local = new Uint32Array(nodes.length);
    let doubles = 0, predicates = 0;
    for (const n of nodes) {
        if (users[n.id] > 1 && n.type !== 'boolean') local[n.id] = ++doubles;
    }
    for (const n of nodes) {
        if (users[n.id] > 1 && n.type === 'boolean') local[n.id] = doubles + ++predicates;
    }
    const code = [2,...uint(doubles),f64,...uint(predicates),i32];
    const sent = new Uint8Array(nodes.length);
    function emit(n) {
        if (sent[n.id]) {
            if (!local[n.id]) throw new Error('Missing shared local');
            code.push(0x20,...uint(local[n.id]));
            return;
        }
        sent[n.id] = 1;
        const [x,y] = n.args;
        if (n.op === 'const') {
            if (n.type === 'boolean') code.push(0x41,+n.value);
            else code.push(...f64const(n.type === 'string' ? symbols.get(n.value) : n.value));
        } else if (n.op === 'input') {
            code.push(0x41,0,0x2b,3,...uint(offsets.get(n.value)));
        } else if (n.op === 'fallback') {
            // NaN is reserved for an absent input with a formula default.
            emit(x);
            emit(y);
            emit(x);
            emit(x);
            code.push(0x61,0x1b);
        } else if (n.op === 'MIN' || n.op === 'MAX') {
            // Keep the earlier operand on ties, including signed zero.
            emit(y);
            emit(x);
            emit(y);
            emit(x);
            code.push(n.op === 'MIN' ? 0x63 : 0x64,0x1b);
        } else {
            const opcode = opcodes[n.op];
            if (!opcode) throw new Error('Unhandled operation '+n.op);
            for (const arg of n.args) emit(arg);
            code.push(opcode);
        }
        if (local[n.id]) code.push(0x22,...uint(local[n.id]));
    }
    emit(outputs.rate);
    code.push(0x20,0,0x04,0x40); // if (all)
    outputFields.forEach((name,i)=>{
        const value = outputs[name];
        if (!value) return;
        code.push(0x41,0);
        emit(value);
        code.push(0x39,3,...uint(8*i));
    });
    code.push(0x0b,0x0b);
    const body = Buffer.concat([Buffer.from([1,...uint(code.length)]),Buffer.from(code)]);
    const bytes = Buffer.concat([
        Buffer.from([0,97,115,109,1,0,0,0]),
        section(1,[1,0x60,1,i32,1,f64]),
        section(3,[1,0]),
        section(5,[1,1,1,1]),
        section(7,[2,1,109,2,0,1,102,0,0]), // exports "m" = memory, "f" = function
        section(10,body)
    ]);
    if (!WebAssembly.validate(bytes)) new WebAssembly.Module(bytes);
    return bytes;
}
