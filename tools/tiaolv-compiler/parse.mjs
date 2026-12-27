// Build-time grammar for the cell formulas in the rotation tables. No source
// from the workbook is passed to JavaScript's evaluator.
const precedences = { '=':1, '<>':1, '<=':1, '>=':1, '<':1, '>':1,
    '+':2, '-':2, '*':3, '/':3 };
const token = /\s*(?:"([^"]*)"|(\d+(?:\.\d+)?|\.\d+)(%?)|(#[A-Z0-9/]+[?!]?)|([A-Za-z0-9一-龥]+)!|(?:_xlfn\.)?([A-Z]+)(?=\s*\()|\$?([A-Z]+)(?:\$?(\d+|\{r(?:[+-]\d+)?\}))?|(<[=>]|>=|[=<>:,+*/()-]))/y;
const arity = {IF:3, IFERROR:2, VLOOKUP:4, XLOOKUP:4, SUM:0, MIN:0, MAX:0, OR:0, AND:0};

function column(letters) {
    let index = 0;
    for (const c of letters) index = index * 26 + c.charCodeAt(0) - 64;
    return index;
}

function row(s) {
    if (!s) return null;
    return s.startsWith('{') ? { offset:Number(s.slice(2,-1)) } : Number(s);
}

export function parse(formula) {
    const src = formula.trim();
    let cursor = src.startsWith('=') ? 1 : 0;
    let next;
    function fail() {
        throw new Error('Unsupported formula near ' + src.slice(Math.max(0,cursor-24),cursor+35));
    }
    function advance() {
        if (cursor >= src.length) {
            next = {};
            return;
        }
        token.lastIndex = cursor;
        const parts = token.exec(src);
        if (!parts) fail();
        cursor = token.lastIndex;
        const [,str,num,pct,error,sheet,func,col,r,op] = parts;
        if (str != null) next = {value:str};
        else if (num) next = {value:pct ? Number(num) / 100 : Number(num)};
        else if (error) next = {error};
        else if (sheet) next = {sheet};
        else if (func) next = {func};
        else if (col === 'FALSE' || col === 'TRUE') next = {value:+(col === 'TRUE')};
        else if (col) next = {col:column(col),row:row(r)};
        else next = {op};
    }
    function take(op) {
        if (next.op !== op) return false;
        advance();
        return true;
    }
    function atom() {
        if (take('(')) {
            const e = expression(1);
            if (!take(')')) fail();
            return e;
        }
        if (take('-')) return {op:'neg',args:[atom()]};
        if (take('+')) return atom();
        const sheet = next.sheet;
        if (sheet) advance();
        const a = next;
        advance();
        if (a.col) {
            a.sheet = sheet;
            if (take(':')) {
                if (!next.col || (a.row === null) !== (next.row === null)) fail();
                a.end = next;
                advance();
            } else if (!a.row) fail();
            return a;
        }
        if (sheet) fail();
        if (a.func) {
            if (!take('(')) fail();
            const args = [];
            do args.push(expression(1)); while (take(','));
            if (!take(')')) fail();
            // Validate even formulas outside the chosen output's dependency
            // graph, so an upstream dialect change cannot silently pass.
            if (!Object.hasOwn(arity,a.func) || (arity[a.func] && args.length !== arity[a.func]))
                throw new Error('Unsupported function or argument count: '+a.func+'/'+args.length);
            return {op:a.func,args};
        }
        if (a.error || 'value' in a) return a;
        fail();
    }
    function expression(priority) {
        let left = atom();
        while (precedences[next.op] >= priority) {
            const op = next.op;
            advance();
            left = {op,args:[left,expression(precedences[op]+1)]};
        }
        return left;
    }
    advance();
    const root = expression(1);
    if (Object.keys(next).length) fail();
    return root;
}

export function address(coord) {
    const match = /^([A-Z]+)(\d+)$/.exec(coord);
    if (!match) throw new Error('Invalid input coordinate ' + coord);
    return {col:column(match[1]), row:Number(match[2])};
}
