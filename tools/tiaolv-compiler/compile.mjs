import {parse, address} from './parse.mjs';

// Nodes are interned by ordered operands. Do not reassociate sums/products,
// even when doing so would reduce the number of double-precision operations.
const parsed = new Map();
const key = (col, row) => row * 32768 + col;
const offset = (r, base) => typeof r === 'object' ? base + r.offset : r;
const normalize = value => typeof value === 'string' ? value.toLowerCase() : value;
const rank = { number:0, string:1, boolean:2 };
const numeric = value => typeof value === 'string' ? (parseFloat(value) || 0) : Number(value);
const operations = {
    '+':(a,b)=>a+b, '-':(a,b)=>a-b, '*':(a,b)=>a*b, '/':(a,b)=>a/b, neg:a=>-a,
    MIN:(a,b)=>a>b ? b : a, MAX:(a,b)=>a<b ? b : a,
    '=':(a,b)=>a===b, '<>':(a,b)=>a!==b, '<':(a,b)=>a<b, '<=':(a,b)=>a<=b,
    '>':(a,b)=>a>b, '>=':(a,b)=>a>=b, AND:(a,b)=>a&&b, OR:(a,b)=>a||b
};
const ERR = {error:true};

export function compile(table) {
    const nodes = [], shared = new Map(), inputs = [], symbols = new Map();
    function node(op, type, args, value) {
        const id = nodes.length;
        const code = op + ':' + type + ':' + (op === 'const' ? (Object.is(value,-0) ? '-0' : value)
            : op === 'input' ? value : args.map(a=>a.id).join(':'));
        if (shared.has(code)) return shared.get(code);
        const n = {id, op, type, args, value, constant:op === 'const'};
        if (n.constant && type === 'string' && !symbols.has(value)) symbols.set(value,symbols.size+1);
        shared.set(code,n);
        nodes.push(n);
        return n;
    }
    const literal = value => node('const',typeof value,[],normalize(value));
    const zero = literal(0);
    function number(x) {
        if (x.type === 'number') return x;
        if (x.constant) return literal(numeric(x.value));
        if (x.type === 'boolean') return node('num','number',[x]);
        throw new Error('Cannot coerce a dynamic name to a number');
    }
    function truth(x) {
        return x.type === 'boolean' ? x : binary('<>',number(x),zero);
    }
    function binary(op, a, b) {
        if (a.error || b.error) return ERR;
        let type = 'number';
        if (['=','<>','<','<=','>','>='].includes(op)) {
            type = 'boolean';
            if (a.type !== b.type) return literal(operations[op](rank[a.type],rank[b.type]));
            if (a.type === 'string' && op !== '=' && op !== '<>' && !(a.constant && b.constant))
                throw new Error('String ordering is not supported');
        } else if (op === 'OR' || op === 'AND') {
            type = 'boolean';
            a = truth(a);
            b = truth(b);
            if (a.constant) return a.value === (op === 'OR') ? a : b;
            if (b.constant) return b.value === (op === 'OR') ? b : a;
        } else {
            a = number(a);
            b = number(b);
        }
        if (op === '/' && b.constant && b.value === 0) return ERR;
        if (a.constant && b.constant) return literal(operations[op](a.value,b.value));
        if ((op === '*' || op === '/') && b.constant && b.value === 1) return a;
        if (op === '*' && a.constant && a.value === 1) return b;
        if (op === '-' && b.constant && Object.is(b.value,0)) return a;
        if (op === '+' && b.constant && Object.is(b.value,-0)) return a;
        if (a === b && (op === 'MIN' || op === 'MAX')) return a;
        return node(op,type,[a,b]);
    }

    const tabs = new Map();
    for (const [name,source] of Object.entries(table.sheets)) {
        const cells = new Map(), formulas = new Map();
        for (const [coord,value] of Object.entries(source.const)) {
            const {col,row} = address(coord);
            if (value != null) cells.set(key(col,row),literal(value));
        }
        for (const block of source.blocks) {
            for (const [letters,f] of Object.entries(block.f)) {
                const {col} = address(letters+'1');
                if (!parsed.has(f)) parsed.set(f,parse(f));
                for (const row of block.rows) formulas.set(key(col,row),parsed.get(f));
            }
        }
        tabs.set(name,{name, cells, formulas, overrides:new Map(), height:table.meta.dims[name]});
    }

    // The panel adapter writes numeric base attributes and a small number
    // of selectors. Missing overrides fall back to workbook literals/formulas.
    const home = tabs.get('期望');
    function input(coord,type) {
        const {col,row} = address(coord);
        home.overrides.set(key(col,row),{coord,type});
    }
    for (let i=2; i<=24; ++i) {
        input('B'+i,'number');
        if (i<=7) for (const c of 'CDE') input(c+i,'number');
    }
    for (const coord of Object.keys(table.meta.dv)) {
        input(coord,typeof table.meta.cells[coord] === 'number' ? 'number' : 'string');
    }
    // An override can replace a fixed set or 牵丝玉's fourth manual even
    // when the original sheet provides no validation list.
    input('G2','string');
    input('E22','string');

    const busy = new Set();
    function cell(tab,col,row) {
        const pos = key(col,row);
        const override = tab.overrides.get(pos);
        let result = tab.cells.get(pos);
        if (!result) {
            const source = tab.formulas.get(pos);
            if (!source) {
                if (!override) return null;
            } else {
                const tag = tab.name + ':' + pos;
                if (busy.has(tag)) throw new Error('Cyclic reference '+tag);
                busy.add(tag);
                result = lower(source,tab,row);
                busy.delete(tag);
            }
        }
        if (override) {
            const {coord,type} = override;
            const v = node('input',type,[],coord);
            if (result && type !== result.type) throw new Error('Override type mismatch '+coord);
            inputs.push({coord,type,default:result?.constant ? result.value : null});
            result = result && !result.constant ? node('fallback',type,[v,result]) : v;
            tab.overrides.delete(pos);
        }
        if (result) tab.cells.set(pos,result);
        return result;
    }

    const lookups = new Map();
    function literalValue(n) {
        if (!n) return null;
        if (!n.constant) throw new Error('Dynamic lookup key '+[n.id,n.op,n.value,n.type,n.error].join(':'));
        return n.value;
    }
    function lookup(k,range,ret,missing,exact=false) {
        const tag = [range.tab.name,range.lo,range.hi,range.col].join(':');
        if (!lookups.has(tag)) {
            const index = new Map();
            for (let row=range.lo; row<=range.hi; ++row) {
                const val = literalValue(cell(range.tab,range.col,row));
                if (!index.has(val)) index.set(val,row);
            }
            lookups.set(tag,index);
        }
        const index = lookups.get(tag);
        // The mixed AK range in 鸣金虹 contains computed numbers as well as
        // skill names. XLOOKUP never matches a number against a text column.
        if (exact && k && !k.constant && ![...index.keys()].some(value=>typeof value===k.type))
            return missing;
        const row = index.get(literalValue(k));
        return row === undefined ? missing : cell(ret.tab,ret.col,ret.lo + row - range.lo);
    }
    function values(range) {
        if (Array.isArray(range)) return range;
        if (!range.tab) return [range];
        const out = [];
        for (let row=range.lo; row<=range.hi; ++row) {
            for (let col=range.col; col<=range.end; ++col) out.push(cell(range.tab,col,row));
        }
        return out;
    }
    function lower(ast,tab,row) {
        if ('value' in ast) return literal(ast.value);
        if (ast.error) return ERR;
        if (ast.col) {
            const sheet = ast.sheet ? tabs.get(ast.sheet) : tab;
            if (!sheet) throw new Error('Missing sheet '+ast.sheet);
            if (!ast.end) return cell(sheet,ast.col,offset(ast.row,row)) ?? zero;
            return {tab:sheet, col:ast.col, end:ast.end.col,
                lo:ast.row == null ? 1 : offset(ast.row,row),
                hi:ast.end.row == null ? sheet.height : offset(ast.end.row,row)};
        }
        const {op,args} = ast;
        const arg = i => lower(args[i],tab,row);
        if (op === 'IF') {
            const cond = truth(arg(0));
            const branch = i => i<args.length ? arg(i) : literal(i===1);
            if (cond.constant) return branch(cond.value ? 1 : 2);
            const yes = branch(1), no = branch(2);
            if (yes === no) return yes;
            if (yes?.type !== no?.type || !yes?.type) throw new Error('Unsupported IF '+JSON.stringify(ast));
            return node('select',yes.type,[yes,no,cond]);
        }
        if (op === 'IFERROR') {
            if (args[0].op !== 'VLOOKUP') throw new Error('Only static VLOOKUP errors can be folded');
            const out = arg(0);
            return out?.error ? arg(1) : out;
        }
        if (op === 'VLOOKUP') {
            const range = arg(1), idx = literalValue(arg(2));
            if (literalValue(arg(3)) !== 0 || !Number.isInteger(idx)) throw new Error('Expected exact lookup');
            return lookup(arg(0),range,{...range,col:range.col+idx-1},ERR) ?? zero;
        }
        if (op === 'XLOOKUP') {
            const keys = arg(0), range = arg(1), dest = arg(2), missing = arg(3);
            if (range.col !== range.end || dest.col !== dest.end || args.length !== 4)
                throw new Error('Expected single lookup column');
            return values(keys).map(k => lookup(k,range,dest,missing,true));
        }
        if (op === 'SUM' || op === 'MIN' || op === 'MAX') {
            let acc = op === 'SUM' ? zero : null;
            for (let i=0; i<args.length; ++i) {
                for (const item of values(arg(i))) {
                    if (item?.error) return ERR;
                    if (item?.type !== 'number') continue;
                    acc = acc ? binary(op === 'SUM' ? '+' : op,acc,item) : item;
                }
            }
            return acc ?? zero;
        }
        if (op === 'neg') {
            const n = number(arg(0));
            return n.constant ? literal(-n.value) : node(op,'number',[n]);
        }
        if (op === 'OR' || op === 'AND') {
            let out = truth(arg(0));
            for (let i=1; i<args.length; ++i) out = binary(op,out,arg(i));
            return out;
        }
        if (!Object.hasOwn(operations,op) || args.length !== 2) throw new Error('Unsupported operation '+op);
        return binary(op,arg(0),arg(1));
    }

    const outputs = {};
    for (const [name,coord] of Object.entries(table.meta.out)) {
        if (!coord) continue;
        const result = lower(parse(coord),home,1);
        if (result.type !== 'number') throw new Error('Invalid output '+name+' in '+table.file);
        outputs[name] = result;
    }
    return {outputs,nodes,inputs,symbols};
}
