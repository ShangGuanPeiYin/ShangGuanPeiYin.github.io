// 大鹅家 · https://yysls-hello.cc/ · calculation snapshot, see manifest.json
window.DaeModel = (() => {
"use strict";
const PZDATA = window.DaeTables;
const windowEngine = {PZDATA};
let selectedVersion;
const PZ_VER = windowEngine.PZ_VER = {
pick: name => PZDATA.alternate[name]?.[selectedVersion] || PZDATA.schools[name],
wantOf: name => PZ_VER.pick(name).meta.ver };
((window, globalThis) => {
(function (root, factory) {
  var API = factory();

  if (root) root.PZFAST = API;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  function colIdx(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n;
  }

  function buildGraph(wb) {
    const rev = new Map();
    const exts = new Map();
    let cells = 0, refEdges = 0, rangeUses = 0, badFormulas = 0;
    const t0 = Date.now();

    function addEdge(child, parent) {
      let a = rev.get(child);
      if (!a) rev.set(child, a = []);
      a.push(parent);
    }

    function walk(ast, sheetName, ctxRow, self) {
      if (!ast) return;
      switch (ast.t) {
        case 'num': case 'str': return;
        case 'ref': {
          const t = ast.sheet || sheetName;
          const row = ast.rel != null ? ctxRow + ast.rel : ast.row;
          addEdge(t + '!' + ast.col + row, self);
          refEdges++;
          return;
        }
        case 'range': {
          const t = ast.sheet || sheetName;
          const dim = wb.dims[t] || 1;
          const r1 = ast.r1 === -1 ? 1 : (ast.rel1 != null ? ctxRow + ast.rel1 : ast.r1);
          const r2 = ast.r2 === -1 ? dim : (ast.rel2 != null ? ctxRow + ast.rel2 : ast.r2);
          const c1 = colIdx(ast.c1), c2 = colIdx(ast.c2);
          const k = t + '|' + c1 + ',' + c2 + ',' + r1 + ',' + r2;
          let e = exts.get(k);
          if (!e) { e = { sheet: t, c1, c2, r1, r2, users: [] }; exts.set(k, e); }
          e.users.push(self);
          rangeUses++;
          return;
        }
        case 'neg': walk(ast.x, sheetName, ctxRow, self); return;
        case 'bin': walk(ast.l, sheetName, ctxRow, self); walk(ast.r, sheetName, ctxRow, self); return;
        case 'fn': for (let i = 0; i < ast.args.length; i++) walk(ast.args[i], sheetName, ctxRow, self); return;
        default: return;
      }
    }

    for (const nm in wb.sheets) {
      const sh = wb.sheets[nm];
      for (const b of sh.blocks) {
        for (const row of b.rows) {
          for (const col in b.f) {
            cells++;
            let ast;
            try { ast = sh.astFor(col, b); }
            catch (err) { badFormulas++; continue; }
            walk(ast, nm, row, nm + '!' + col + row);
          }
        }
      }
    }

    const bySheet = new Map();
    for (const e of exts.values()) {
      let rec = bySheet.get(e.sheet);
      if (!rec) { rec = { cols: new Map(), wide: [] }; bySheet.set(e.sheet, rec); }
      if (e.c2 - e.c1 > 32) { rec.wide.push(e); continue; }
      for (let c = e.c1; c <= e.c2; c++) {
        let arr = rec.cols.get(c);
        if (!arr) rec.cols.set(c, arr = []);
        arr.push(e);
      }
    }

    const g = {
      rev, exts, bySheet,
      stat: { cells, refEdges, rangeUses, distinctRanges: exts.size, badFormulas, buildMs: Date.now() - t0 },
    };
    wb.__dep = g;
    return g;
  }

  function invalidate(wb, changedKeys) {
    const g = wb.__dep;
    if (!g) { wb.resetCache(); return -1; }
    const dirty = new Set();
    const q = [];
    for (let i = 0; i < changedKeys.length; i++) {
      const k = changedKeys[i];
      if (!dirty.has(k)) { dirty.add(k); q.push(k); }
    }
    while (q.length) {
      const k = q.pop();
      const ps = g.rev.get(k);
      if (ps) for (let i = 0; i < ps.length; i++) {
        const u = ps[i];
        if (!dirty.has(u)) { dirty.add(u); q.push(u); }
      }
      const p = k.indexOf('!');
      let e = k.length, r = 0, mul = 1;
      while (e > p + 1) {
        const d = k.charCodeAt(e - 1) - 48;
        if (d < 0 || d > 9) break;
        r += d * mul; mul *= 10; e--;
      }
      if (e > p + 1) {
        let c = 0, coordOK = true;
        for (let i = p + 1; i < e; i++) {
          const u = k.charCodeAt(i);
          if (u < 65 || u > 90) { coordOK = false; break; }
          c = c * 26 + (u - 64);
        }
        if (coordOK) {
          const rec = g.bySheet.get(k.slice(0, p));
          if (rec) {
            const list = rec.cols.get(c);
            if (list) for (let i = 0; i < list.length; i++) {
              const ex = list[i];
              if (r >= ex.r1 && r <= ex.r2) for (let j = 0; j < ex.users.length; j++) {
                const u = ex.users[j];
                if (!dirty.has(u)) { dirty.add(u); q.push(u); }
              }
            }
            const wide = rec.wide;
            for (let i = 0; i < wide.length; i++) {
              const ex = wide[i];
              if (c >= ex.c1 && c <= ex.c2 && r >= ex.r1 && r <= ex.r2) for (let j = 0; j < ex.users.length; j++) {
                const u = ex.users[j];
                if (!dirty.has(u)) { dirty.add(u); q.push(u); }
              }
            }
          }
        }
      }
    }
    const cache = wb.valCache;
    if (cache) {
      for (const k of dirty) cache.delete(k);
    } else {
      for (const k of dirty) {
        const p = k.indexOf('!');
        const sh = wb.sheets[k.slice(0, p)];
        if (!sh) continue;
        if (sh.dropCache) sh.dropCache(k.slice(p + 1));
        else sh._cache.delete(k.slice(p + 1));
      }
    }
    wb.__lastDirty = dirty.size;
    return dirty.size;
  }

  const OFF = (typeof process !== 'undefined' && process.env && process.env.PZFAST_OFF === '1');

  function setOverrideIncremental(wb, sheetName, map) {
    const next = map || {};
    const prev = wb.override[sheetName] || {};
    if (OFF || !wb.__dep) {
      wb.override[sheetName] = next;
      wb.resetCache();
      return -1;
    }
    const changed = [];
    for (const k in next) if (prev[k] !== next[k]) changed.push(sheetName + '!' + k);
    for (const k in prev) if (!(k in next)) changed.push(sheetName + '!' + k);
    wb.override[sheetName] = next;
    const sh = wb.sheets[sheetName];
    if (sh) sh._ovRef = null;
    if (!changed.length) { wb.__lastDirty = 0; return 0; }
    return invalidate(wb, changed);
  }

  function fullReset(wb) { wb.resetCache(); wb.__lastDirty = -1; }

  return { buildGraph: buildGraph, invalidate: invalidate, setOverrideIncremental: setOverrideIncremental, fullReset: fullReset, colIdx: colIdx };
});


'use strict';

(function () {
  if (typeof window.PZDATA === 'undefined') {
    console.warn('[毕业率] 数据未加载，模块不可用');
    window.PZ_INIT = function () {};
    return;
  }

  var PZDATA = window.PZDATA;

  function pzSchool(name) {
    try {
      if (window.PZ_VER && typeof window.PZ_VER.pick === 'function') {
        var e = window.PZ_VER.pick(name);
        if (e) return e;
      }
    } catch (err) {  }
    return (PZDATA && PZDATA.schools) ? (PZDATA.schools[name] || null) : null;
  }

  function pzVerOf(name) {
    try {
      if (window.PZ_VER && typeof window.PZ_VER.wantOf === 'function') {
        var v = window.PZ_VER.wantOf(name);
        if (v) return String(v);
      }
    } catch (err) {  }
    var e = pzSchool(name);
    return (e && e.meta && e.meta.ver != null) ? String(e.meta.ver) : '';
  }

  function Err(code) { this.e = code; }
  function isErr(v) { return v instanceof Err; }
  var E_NA = '#N/A', E_DIV = '#DIV/0!', E_VAL = '#VALUE!', E_REF = '#REF!';

  var ERR_LITERALS = {
    'REF!': E_REF, 'N/A': E_NA, 'VALUE!': E_VAL, 'DIV/0!': E_DIV,
    'NAME?': E_VAL, 'NUM!': E_VAL, 'NULL!': E_VAL
  };

  function colToIdx(col) {
    var n = 0;
    for (var i = 0; i < col.length; i++) n = n * 26 + (col.charCodeAt(i) - 64);
    return n;
  }

  function tokenize(src) {
    var s = src.replace(/_xlfn\./g, '').replace(/^\s*=/, '');
    var toks = [], i = 0, n = s.length;
    while (i < n) {
      var ch = s[i];
      if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r') { i++; continue; }
      if (ch === '"') {
        var j = s.indexOf('"', i + 1);
        if (j < 0) throw new Error('字符串未闭合: ' + s);
        toks.push({ t: 'str', v: s.slice(i + 1, j) });
        i = j + 1; continue;
      }
      if (ch === "'") {
        var k = s.indexOf("'", i + 1);
        if (k < 0) throw new Error('sheet 名未闭合: ' + s);
        toks.push({ t: 'sheet', v: s.slice(i + 1, k) });
        i = k + 1;
        if (s[i] === '!') i++;
        continue;
      }
      if (ch === '#') {
        var me = /^#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)/.exec(s.slice(i));
        if (me) {
          toks.push({ t: 'err', v: ERR_LITERALS[me[1]] });
          i += me[0].length; continue;
        }
      }
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(s[i + 1] || ''))) {
        var m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
        var num = parseFloat(m[0]);
        i += m[0].length;
        if (s[i] === '%') { num = num / 100; i++; }
        toks.push({ t: 'num', v: num });
        continue;
      }
      if (/[A-Za-z一-龥_$]/.test(ch)) {
        var rest = s.slice(i);
        var m2 = /^([A-Za-z一-龥][A-Za-z0-9一-龥]*)!/.exec(rest);
        if (m2) { toks.push({ t: 'sheet', v: m2[1] }); i += m2[0].length; continue; }
        var m3 = /^([A-Za-z_][A-Za-z0-9_.]*)\s*\(/.exec(rest);
        if (m3) { toks.push({ t: 'fn', v: m3[1].toUpperCase() }); i += m3[0].length; continue; }
        var m6 = /^(TRUE|FALSE)(?![A-Za-z0-9_{r(])/.exec(rest);
        if (m6) { toks.push({ t: 'num', v: m6[1].toUpperCase() === 'TRUE' ? 1 : 0 }); i += m6[1].length; continue; }
        var m4 = /^(\$?)([A-Z]{1,3})(\$?)(\{r(?:[+-]\d+)?\}|\d+)/.exec(rest);
        if (m4) {
          var rel = null;
          if (m4[4][0] === '{') {
            rel = m4[4] === '{r}' ? 0 : parseInt(m4[4].slice(2, -1), 10) || 0;
          }
          toks.push({ t: 'ref', col: m4[2], row: rel == null ? parseInt(m4[4], 10) : 0, rel: rel, abs: m4[3] === '$' });
          i += m4[0].length; continue;
        }
        var m5 = /^(\$?)([A-Z]{1,3})(?=\s*:)/.exec(rest);
        if (m5) { toks.push({ t: 'col', col: m5[2] }); i += m5[0].length; continue; }
        var m5b = /^(\$?)([A-Z]{1,3})(?![\d{r(A-Za-z0-9一-龥_(])/.exec(rest);
        if (m5b) { toks.push({ t: 'col', col: m5b[2] }); i += m5b[0].length; continue; }
        throw new Error('无法解析标识符: @' + rest.slice(0, 24));
      }
      if (ch === '<') {
        if (s[i + 1] === '=') { toks.push({ t: 'op', v: '<=' }); i += 2; }
        else if (s[i + 1] === '>') { toks.push({ t: 'op', v: '<>' }); i += 2; }
        else { toks.push({ t: 'op', v: '<' }); i++; }
        continue;
      }
      if (ch === '>') {
        if (s[i + 1] === '=') { toks.push({ t: 'op', v: '>=' }); i += 2; }
        else { toks.push({ t: 'op', v: '>' }); i++; }
        continue;
      }
      if ('+-*/^&=(),:'.indexOf(ch) >= 0) { toks.push({ t: 'op', v: ch }); i++; continue; }
      throw new Error('意外字符 "' + ch + '" in ' + s.slice(0, 40));
    }
    toks.push({ t: 'end' });
    return toks;
  }

  function Parser(toks) { this.toks = toks; this.i = 0; this.pendSheet = null; }
  Parser.prototype.peek = function () { return this.toks[this.i]; };
  Parser.prototype.next = function () { return this.toks[this.i++]; };
  Parser.prototype.expectOp = function (v) {
    var t = this.peek();
    if (t.t === 'op' && t.v === v) { this.i++; return true; }
    return false;
  };
  Parser.prototype.parse = function () {
    var e = this.parseCmp();
    if (this.peek().t !== 'end') throw new Error('多余 token: ' + JSON.stringify(this.peek()));
    return e;
  };
  Parser.prototype.parseCmp = function () {
    var l = this.parseConcat();
    while (true) {
      var t = this.peek();
      if (t.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].indexOf(t.v) >= 0) {
        this.i++;
        var r = this.parseConcat();
        l = { t: 'bin', op: t.v, l: l, r: r };
      } else return l;
    }
  };
  Parser.prototype.parseConcat = function () {
    var l = this.parseAdd();
    while (true) {
      var t = this.peek();
      if (t.t === 'op' && t.v === '&') { this.i++; l = { t: 'bin', op: '&', l: l, r: this.parseAdd() }; }
      else return l;
    }
  };
  Parser.prototype.parseAdd = function () {
    var l = this.parseMul();
    while (true) {
      var t = this.peek();
      if (t.t === 'op' && (t.v === '+' || t.v === '-')) {
        this.i++;
        l = { t: 'bin', op: t.v, l: l, r: this.parseMul() };
      } else return l;
    }
  };
  Parser.prototype.parseMul = function () {
    var l = this.parsePow();
    while (true) {
      var t = this.peek();
      if (t.t === 'op' && (t.v === '*' || t.v === '/')) {
        this.i++;
        l = { t: 'bin', op: t.v, l: l, r: this.parsePow() };
      } else return l;
    }
  };
  Parser.prototype.parsePow = function () {
    var l = this.parseUnary();
    var t = this.peek();
    if (t.t === 'op' && t.v === '^') { this.i++; return { t: 'bin', op: '^', l: l, r: this.parseUnary() }; }
    return l;
  };
  Parser.prototype.parseUnary = function () {
    var t = this.peek();
    if (t.t === 'op' && t.v === '-') { this.i++; return { t: 'neg', x: this.parseUnary() }; }
    if (t.t === 'op' && t.v === '+') { this.i++; return this.parseUnary(); }
    return this.parsePostfix();
  };
  Parser.prototype.parsePostfix = function () {
    var e = this.parsePrimary();
    while (this.peek().t === 'op' && this.peek().v === '%') { this.i++; e = { t: 'num', v: toNum(evalErr(e)) / 100 }; }
    return e;
  };
  Parser.prototype.parsePrimary = function () {
    var tk = this.next();
    if (tk.t === 'num') return { t: 'num', v: tk.v };
    if (tk.t === 'str') return { t: 'str', v: tk.v };
    if (tk.t === 'err') return { t: 'err', v: tk.v };
    if (tk.t === 'sheet') {
      this.pendSheet = tk.v;
      var e = this.parsePrimary();
      this.pendSheet = null;
      return e;
    }
    if (tk.t === 'ref') {
      var node = { t: 'ref', sheet: this.pendSheet, col: tk.col, row: tk.row, rel: tk.rel };
      if (this.peek().t === 'op' && this.peek().v === ':') {
        this.i++;
        var tk2 = this.next();
        if (tk2.t !== 'ref') throw new Error('范围右端应为引用: ' + JSON.stringify(tk2));
        node = { t: 'range', sheet: this.pendSheet, c1: tk.col, r1: tk.row, rel1: tk.rel, c2: tk2.col, r2: tk2.row, rel2: tk2.rel };
      }
      return node;
    }
    if (tk.t === 'col') {
      var tkc = this.next();
      if (!(tkc.t === 'op' && tkc.v === ':')) throw new Error('列引用缺少 ":"');
      var tkc2 = this.next();
      if (tkc2.t !== 'col') throw new Error('整列范围右端错误');
      return { t: 'range', sheet: this.pendSheet, c1: tk.col, r1: -1, c2: tkc2.col, r2: -1 };
    }
    if (tk.t === 'fn') {
      var args = [];
      if (!(this.peek().t === 'op' && this.peek().v === ')')) {
        while (true) {
          args.push(this.parseCmp());
          if (this.expectOp(',')) continue;
          break;
        }
      }
      if (!this.expectOp(')')) throw new Error('函数缺少 )');
      return { t: 'fn', name: tk.v, args: args };
    }
    if (tk.t === 'op' && tk.v === '(') {
      var e2 = this.parseCmp();
      if (!this.expectOp(')')) throw new Error('缺少 )');
      return e2;
    }
    throw new Error('意外 token: ' + JSON.stringify(tk));
  };

  function parseFormula(f) {
    return new Parser(tokenize(f)).parse();
  }

  function toNum(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    if (isErr(v)) throw v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }
  function eqVal(a, b) {
    if (a == null && b == null) return true;
    if (a == null) a = (typeof b === 'number') ? 0 : '';
    if (b == null) b = (typeof a === 'number') ? 0 : '';
    if (a === b) return true;
    if (typeof a === 'string' || typeof b === 'string') {
      return String(a).toLowerCase() === String(b).toLowerCase();
    }
    return a === b;
  }
  function cmpVal(op, a, b) {
    if (a == null) a = (typeof b === 'number') ? 0 : '';
    if (b == null) b = (typeof a === 'number') ? 0 : '';
    var c;
    if (a === b) { c = 0; }
    else if (typeof a === typeof b) {
      if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
      c = a < b ? -1 : (a > b ? 1 : 0);
    } else {
      function rank(v) { return typeof v === 'number' ? 0 : (typeof v === 'string' ? 1 : 2); }
      var ta = rank(a), tb = rank(b);
      c = ta < tb ? -1 : (ta > tb ? 1 : 0);
    }
    switch (op) {
      case '=': return c === 0;
      case '<>': return c !== 0;
      case '<': return c < 0;
      case '>': return c > 0;
      case '<=': return c <= 0;
      case '>=': return c >= 0;
    }
  }
  function truthy(v) { return toNum(v) !== 0; }

  function buildRCIndex(obj) {
    var out = [];
    for (var k in obj) {
      var m = /^([A-Z]+)([0-9]+)$/.exec(k);
      if (!m) continue;
      var row = +m[2];
      var rr = out[row];
      if (rr === undefined) rr = out[row] = [];
      rr[colToIdx(m[1])] = obj[k];
    }
    return out;
  }
  function Sheet(name, pack) {
    this.name = name;
    this.const = pack.const;
    this.blocks = pack.blocks;
    this.rowBlock = new Map();
    for (var i = 0; i < pack.blocks.length; i++) {
      var b = pack.blocks[i];
      for (var j = 0; j < b.rows.length; j++) this.rowBlock.set(b.rows[j], b);
    }
    this._constArr = buildRCIndex(pack.const);
    this._cache = [];
    this._ovRC = null;
    this._ovRCRef = null;
  }
  Sheet.prototype.blockF = function (block) {
    var fi = block._fi;
    if (fi === undefined) {
      fi = block._fi = {};
      for (var cn in block.f) fi[colToIdx(cn)] = block.f[cn];
    }
    return fi;
  };
  Sheet.prototype.astFor = function (ci, block) {
    if (typeof ci !== 'number') ci = colToIdx(ci);
    if (!block._ai) block._ai = {};
    var a = block._ai[ci];
    if (!a) {
      a = parseFormula(this.blockF(block)[ci]);
      block._ai[ci] = a;
    }
    return a;
  };
  Sheet.prototype.ovArr = function () {
    var wb = this._wb;
    var ov = (wb && wb.override[this.name]) || EMPTY_OV;
    if (this._ovRCRef === ov) return this._ovRC;
    this._ovRCRef = ov;
    return this._ovRC = buildRCIndex(ov);
  };

  function Wb(school) {
    this.school = school;
    this.dims = school.meta.dims;
    this.override = { '期望': {}, 'RD': {} };
    this.sheets = {};
    for (var name in school.sheets) {
      this.sheets[name] = new Sheet(name, school.sheets[name]);
    }
  }
  Wb.prototype.setOverride = function (sheetName, map) {
    this.override[sheetName] = map || {};
    var sh = this.sheets[sheetName];
    if (sh) sh._ovRef = null;
  };
  Wb.prototype.sheet = function (n) {
    var s = this.sheets[n];
    if (!s) throw new Err(E_REF);
    return s;
  };
  Wb.prototype.get = function (coordExpr) {
    var p = coordExpr.indexOf('!');
    if (p >= 0) return this.sheet(coordExpr.slice(0, p)).get(coordExpr.slice(p + 1));
    return this.sheet('期望').get(coordExpr);
  };
  Wb.prototype.resetCache = function () {
    for (var n in this.sheets) {
      this.sheets[n]._cache = [];
      this.sheets[n]._xlIdx = null;
    }
  };

  var hasOwn = Object.prototype.hasOwnProperty;
  var COORD_PARSE = new Map();
  function parseCoord(coord) {
    var p = COORD_PARSE.get(coord);
    if (p === undefined) {
      var m = /^([A-Z]+)([0-9]+)$/.exec(coord);
      p = m ? { ci: colToIdx(m[1]), row: +m[2] } : null;
      COORD_PARSE.set(coord, p);
    }
    return p;
  }
  Sheet.prototype.get = function (coord) {
    var p = parseCoord(coord);
    if (p === null) return null;
    return this.getByRC(p.ci, p.row);
  };
  Sheet.prototype.dropCache = function (coord) {
    var p = parseCoord(coord);
    if (p === null) return;
    var rr = this._cache[p.row];
    if (rr !== undefined) rr[p.ci] = undefined;
  };
  Sheet.prototype.getByRC = function (col, row) {
    var ci = typeof col === 'number' ? col : colToIdx(col);
    var rr = this._cache[row];
    if (rr === undefined) rr = this._cache[row] = [];
    var v = rr[ci];
    if (v !== undefined) return v;
    var orr = this.ovArr()[row];
    if (orr !== undefined && orr[ci] !== undefined) {
      v = orr[ci];
    } else {
      var crr = this._constArr[row];
      if (crr !== undefined && crr[ci] !== undefined) {
        v = crr[ci];
      } else {
        var block = this.rowBlock.get(row);
        if (block !== undefined && this.blockF(block)[ci] !== undefined) {
          v = evalAst(this.astFor(ci, block), { sheet: this, row: row, wb: this._wb });
        } else v = null;
      }
    }
    rr[ci] = v;
    return v;
  };

  function evalAst(ast, ctx) {
    switch (ast.t) {
      case 'num': return ast.v;
      case 'str': return ast.v;
      case 'err': return new Err(ast.v);
      case 'ref': {
        var sh = ast.sheet ? (ctx.wb.sheets[ast.sheet] || ctx.wb.sheet(ast.sheet)) : ctx.sheet;
        var row = ast.rel != null ? ctx.row + ast.rel : ast.row;
        var rv = sh.getByRC(ast._ci || (ast._ci = colToIdx(ast.col)), row);
        return rv == null ? 0 : rv;
      }
      case 'range': {
        var sh2 = ast.sheet ? (ctx.wb.sheets[ast.sheet] || ctx.wb.sheet(ast.sheet)) : ctx.sheet;
        var dim = sh2._dim !== undefined ? sh2._dim : (sh2._dim = ctx.wb.dims[sh2.name] || 1);
        var r1 = ast.r1 === -1 ? 1 : (ast.rel1 != null ? ctx.row + ast.rel1 : ast.r1);
        var r2 = ast.r2 === -1 ? dim : (ast.rel2 != null ? ctx.row + ast.rel2 : ast.r2);
        return {
          __range: 1, sheet: sh2,
          c1: ast._i1 || (ast._i1 = colToIdx(ast.c1)),
          c2: ast._i2 || (ast._i2 = colToIdx(ast.c2)),
          r1: r1, r2: r2
        };
      }
      case 'neg': return -toNum(evalAst(ast.x, ctx));
      case 'bin': {
        var op = ast.op;
        var a = evalAst(ast.l, ctx);
        if (op === '=' || op === '<>' || op === '<' || op === '>' || op === '<=' || op === '>=') {
          if (isErr(a)) throw a;
          var b = evalAst(ast.r, ctx);
          if (isErr(b)) throw b;
          if (a && a.__range) throw new Err(E_VAL);
          if (b && b.__range) throw new Err(E_VAL);
          return cmpVal(op, a, b);
        }
        if (isErr(a)) throw a;
        var b2 = evalAst(ast.r, ctx);
        if (isErr(b2)) throw b2;
        if ((a && a.__range) || (b2 && b2.__range)) throw new Err(E_VAL);
        var x = toNum(a), y = toNum(b2);
        switch (op) {
          case '+': return x + y;
          case '-': return x - y;
          case '*': return x * y;
          case '/': return y === 0 ? new Err(E_DIV) : x / y;
          case '^': return Math.pow(x, y);
          case '&': return String(a == null ? '' : a) + String(b2 == null ? '' : b2);
        }
        throw new Error('未知运算符 ' + op);
      }
      case 'fn': return evalFn(ast, ctx);
      default: throw new Error('未知节点 ' + ast.t);
    }
  }
  function evalErr(ast, ctx) { return evalAst(ast, ctx); }
  function evalNum(ast, ctx) { return toNum(evalAst(ast, ctx)); }

  var COORD_RE = /^([A-Z]+)([0-9]+)$/;

  var LIVE_OFF = (typeof process !== 'undefined' && process.env && process.env.LIVE_OFF === '1');

  function sheetLive(sh) {
    if (sh._lv) return sh._lv;
    var m = new Map();
    function add(row, ci) { var s = m.get(row); if (!s) m.set(row, s = new Set()); s.add(ci); }
    for (var i = 0; i < sh.blocks.length; i++) {
      var b = sh.blocks[i], cols = [], f = b.f;
      for (var cn in f) cols.push(colToIdx(cn));
      if (!cols.length) continue;
      for (var j = 0; j < b.rows.length; j++) {
        var r = b.rows[j];
        for (var k = 0; k < cols.length; k++) add(r, cols[k]);
      }
    }
    for (var ck in sh.const) {
      var p = COORD_RE.exec(ck);
      if (p) add(+p[2], colToIdx(p[1]));
    }
    var rows = [], rc = new Map();
    m.forEach(function (set, r) {
      rows.push(r);
      var a = []; set.forEach(function (c) { a.push(c); });
      a.sort(function (x, y) { return x - y; });
      rc.set(r, a);
    });
    rows.sort(function (x, y) { return x - y; });
    return sh._lv = { rows: rows, rc: rc };
  }

  function ovLive(sh) {
    var wb = sh._wb, ov = (wb && wb.override[sh.name]) || EMPTY_OV;
    if (sh._ovRef === ov) return sh._ov;
    var m = new Map();
    for (var k in ov) {
      var p = COORD_RE.exec(k);
      if (!p) continue;
      var r = +p[2], s = m.get(r);
      if (!s) m.set(r, s = []);
      s.push(colToIdx(p[1]));
    }
    var rows = [], rc = new Map();
    m.forEach(function (a, r) {
      rows.push(r);
      a.sort(function (x, y) { return x - y; });
      rc.set(r, a);
    });
    rows.sort(function (x, y) { return x - y; });
    sh._ovRef = ov;
    return sh._ov = { rows: rows, rc: rc };
  }
  var EMPTY_OV = {};

  function lowerBound(arr, x) {
    var lo = 0, hi = arr.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (arr[mid] < x) lo = mid + 1; else hi = mid; }
    return lo;
  }
  function upperBound(arr, x) {
    var lo = 0, hi = arr.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (arr[mid] <= x) lo = mid + 1; else hi = mid; }
    return lo;
  }

  function eachLiveInRange(sheet, c1, c2, r1, r2, cb) {
    var A = sheetLive(sheet), B = ovLive(sheet);
    var i = lowerBound(A.rows, r1), iEnd = upperBound(A.rows, r2);
    var j = lowerBound(B.rows, r1), jEnd = upperBound(B.rows, r2);
    while (i < iEnd || j < jEnd) {
      var ra = i < iEnd ? A.rows[i] : Infinity;
      var rb = j < jEnd ? B.rows[j] : Infinity;
      var row, ac = null, bc = null;
      if (ra < rb) { row = ra; ac = A.rc.get(row); i++; }
      else if (rb < ra) { row = rb; bc = B.rc.get(row); j++; }
      else { row = ra; ac = A.rc.get(row); bc = B.rc.get(row); i++; j++; }
      var x = 0, y = 0, na = ac ? ac.length : 0, nb = bc ? bc.length : 0, prev = -1;
      while (x < na || y < nb) {
        var ca = x < na ? ac[x] : Infinity;
        var cb2 = y < nb ? bc[y] : Infinity;
        var col;
        if (ca < cb2) { col = ca; x++; }
        else if (cb2 < ca) { col = cb2; y++; }
        else { col = ca; x++; y++; }
        if (col === prev) continue;
        prev = col;
        if (col >= c1 && col <= c2) cb(col, row);
      }
    }
  }

  function iterNums(args, ctx, cb) {
    for (var i = 0; i < args.length; i++) {
      var v = evalAst(args[i], ctx);
      if (isErr(v)) throw v;
      if (v && v.__range) {
        if (LIVE_OFF) {
          for (var rr0 = v.r1; rr0 <= v.r2; rr0++) {
            for (var cc0 = v.c1; cc0 <= v.c2; cc0++) {
              var cv0 = v.sheet.getByRC(cc0, rr0);
              if (isErr(cv0)) throw cv0;
              if (typeof cv0 === 'number') cb(cv0);
            }
          }
        } else {
          eachLiveInRange(v.sheet, v.c1, v.c2, v.r1, v.r2, function (c, r) {
            var cv = v.sheet.getByRC(c, r);
            if (isErr(cv)) throw cv;
            if (typeof cv === 'number') cb(cv);
          });
        }
      } else if (v && v.__arr) {
        for (var ai = 0; ai < v.a.length; ai++) {
          var av = v.a[ai];
          if (isErr(av)) throw av;
          if (typeof av === 'number') cb(av);
        }
      } else if (typeof v === 'number') cb(v);
    }
  }
  function xlookupIndex(sheet, lk) {
    if (!sheet._xlIdx) sheet._xlIdx = new Map();
    var k = lk.c1 + ',' + lk.c2 + ',' + lk.r1 + ',' + lk.r2;
    var idx = sheet._xlIdx.get(k);
    if (idx) return idx;
    idx = new Map();
    for (var r = lk.r1; r <= lk.r2; r++) {
      for (var c = lk.c1; c <= lk.c2; c++) {
        var v = sheet.getByRC(c, r);
        var key = idxKey(v);
        if (key !== null && !idx.has(key)) idx.set(key, [r, c]);
      }
    }
    sheet._xlIdx.set(k, idx);
    return idx;
  }
  function idxKey(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return 'n' + v;
    if (typeof v === 'boolean') return 'b' + v;
    if (v instanceof Err) return null;
    return 's' + String(v);
  }
  function xlookup1(k, lk, rt, nf) {
    var idx = xlookupIndex(lk.sheet, lk);
    var key = idxKey(k);
    if (key !== null) {
      var hit = idx.get(key);
      if (hit) {
        var rr = hit[0] - lk.r1 + rt.r1, cc = hit[1] - lk.c1 + rt.c1;
        return rt.sheet.getByRC(cc, rr);
      }
      return nf !== undefined ? nf : new Err(E_NA);
    }
    for (var r = lk.r1; r <= lk.r2; r++) {
      for (var c = lk.c1; c <= lk.c2; c++) {
        var v = lk.sheet.getByRC(c, r);
        if (eqVal(v, k)) {
          var rr2 = r - lk.r1 + rt.r1, cc2 = c - lk.c1 + rt.c1;
          return rt.sheet.getByRC(cc2, rr2);
        }
      }
    }
    return nf !== undefined ? nf : new Err(E_NA);
  }
  function keyOfV(v) {
    return (v === null || v === undefined) ? '' : String(v).toLowerCase();
  }
  function vlookupStatic(sheet, rng) {
    var wb = sheet._wb;
    if (!wb || !wb.override || (sheet.name in wb.override)) return false;
    for (var r = rng.r1; r <= rng.r2; r++) {
      var b = sheet.rowBlock.get(r);
      if (b !== undefined && sheet.blockF(b)[rng.c1] !== undefined) return false;
    }
    return true;
  }
  function vlookupIdx(sheet, rng) {
    var m = sheet._vlIdx;
    if (m === null || m === undefined) m = sheet._vlIdx = new Map();
    var gk = rng.c1 + ',' + rng.r1 + ',' + rng.r2;
    var ix = m.get(gk);
    if (ix !== undefined) return ix;
    ix = new Map();
    for (var r = rng.r1; r <= rng.r2; r++) {
      var kk = keyOfV(sheet.getByRC(rng.c1, r));
      if (kk !== '' && !ix.has(kk)) ix.set(kk, r);
    }
    m.set(gk, ix);
    return ix;
  }
  function vlookup1(k, rng, idx) {
    var col = rng.c1 + idx - 1;
    var sheet = rng.sheet;
    if (typeof k === 'string' && k.length > 0) {
      var st = sheet._vlSt;
      if (st === null || st === undefined) st = sheet._vlSt = new Map();
      var gk0 = rng.c1 + ',' + rng.r1 + ',' + rng.r2;
      var flag = st.get(gk0);
      if (flag === undefined) { flag = vlookupStatic(sheet, rng); st.set(gk0, flag); }
      if (flag) {
        var hitRow = vlookupIdx(sheet, rng).get(k.toLowerCase());
        if (hitRow !== undefined) return sheet.getByRC(col, hitRow);
        return new Err(E_NA);
      }
    }
    for (var r = rng.r1; r <= rng.r2; r++) {
      var v = sheet.getByRC(rng.c1, r);
      if (eqVal(v, k)) return sheet.getByRC(col, r);
    }
    if (typeof process !== 'undefined' && process.env.PZ_DEBUG) {
      console.error('[vlookup miss]', JSON.stringify(k), 'range', sheet.name, rng.c1, rng.c2, rng.r1, rng.r2, new Error().stack.split('\n')[2]);
    }
    return new Err(E_NA);
  }
  function evalFn(ast, ctx) {
    var name = ast.name, args = ast.args;
    switch (name) {
      case 'IF': {
        var cond = evalAst(args[0], ctx);
        if (isErr(cond)) throw cond;
        if (truthy(cond)) return args.length > 1 ? evalAst(args[1], ctx) : true;
        return args.length > 2 ? evalAst(args[2], ctx) : false;
      }
      case 'IFERROR': {
        try {
          var v = evalAst(args[0], ctx);
          if (isErr(v)) return args.length > 1 ? evalAst(args[1], ctx) : '';
          return v;
        } catch (e) {
          if (isErr(e)) return args.length > 1 ? evalAst(args[1], ctx) : '';
          throw e;
        }
      }
      case 'SUM': {
        var s = 0;
        iterNums(args, ctx, function (n) { s += n; });
        return s;
      }
      case 'MIN': {
        var mn = Infinity;
        iterNums(args, ctx, function (n) { if (n < mn) mn = n; });
        return mn === Infinity ? 0 : mn;
      }
      case 'MAX': {
        var mx = -Infinity;
        iterNums(args, ctx, function (n) { if (n > mx) mx = n; });
        return mx === -Infinity ? 0 : mx;
      }
      case 'OR': {
        for (var i = 0; i < args.length; i++) {
          var v2 = evalAst(args[i], ctx);
          if (isErr(v2)) throw v2;
          if (truthy(v2)) return true;
        }
        return false;
      }
      case 'AND': {
        for (var ia = 0; ia < args.length; ia++) {
          var va = evalAst(args[ia], ctx);
          if (isErr(va)) throw va;
          if (!truthy(va)) return false;
        }
        return true;
      }
      case 'VLOOKUP': {
        var k = evalAst(args[0], ctx);
        if (isErr(k)) throw k;
        var rng = evalAst(args[1], ctx);
        if (!rng || !rng.__range) throw new Err(E_VAL);
        var idx = evalNum(args[2], ctx);
        return vlookup1(k, rng, idx);
      }
      case 'XLOOKUP': {
        var k2 = evalAst(args[0], ctx);
        if (isErr(k2)) throw k2;
        var lk = evalAst(args[1], ctx);
        var rt = evalAst(args[2], ctx);
        if (!lk || !lk.__range || !rt || !rt.__range) throw new Err(E_VAL);
        var nf;
        if (args.length > 3) {
          nf = evalAst(args[3], ctx);
          if (isErr(nf)) throw nf;
        }
        if (k2 && k2.__range) {
          var out = [];
          for (var r = k2.r1; r <= k2.r2; r++) {
            for (var c = k2.c1; c <= k2.c2; c++) {
              out.push(xlookup1(k2.sheet.getByRC(c, r), lk, rt, nf));
            }
          }
          return { __arr: 1, a: out };
        }
        return xlookup1(k2, lk, rt, nf);
      }
      default:
        throw new Error('不支持的函数 ' + name);
    }
  }
  var _origIter = iterNums;

  function makeWb(schoolName) {
    var school = pzSchool(schoolName);
    if (!school) return null;
    var wb = new Wb(school);
    for (var n in wb.sheets) wb.sheets[n]._wb = wb;
    return wb;
  }

  var _CS_WB = {};
  function _csRec(schoolName) {
    var key = schoolName + '\u0000' + pzVerOf(schoolName);
    var rec = _CS_WB[key];
    if (!rec) rec = _CS_WB[key] = { wb: null, ready: 0 };
    return rec;
  }
  function _csPF() { return (typeof window !== 'undefined' && window.PZFAST) ? window.PZFAST : null; }
  function _csApply(rec, schoolName, ovExp, ovRd) {
    if (!rec.wb) rec.wb = makeWb(schoolName);
    var wb = rec.wb;
    var e = ovExp || {}, r = ovRd || {};
    if (!rec.ready) {
      wb.setOverride('期望', e);
      wb.setOverride('RD', r);
      rec.ready = 1;
      return wb;
    }
    var PF = _csPF();
    if (PF) {
      if (!wb.__dep) { try { PF.buildGraph(wb); } catch (err) { wb.__dep = null; } }
      if (wb.__dep) {
        PF.setOverrideIncremental(wb, '期望', e);
        PF.setOverrideIncremental(wb, 'RD', r);
        return wb;
      }
    }
    wb.setOverride('期望', e);
    wb.setOverride('RD', r);
    wb.resetCache();
    return wb;
  }
  function calcSchool(schoolName, ovExp, ovRd) {
    var school = pzSchool(schoolName);
    var wb = _csApply(_csRec(schoolName), schoolName, ovExp, ovRd);
    var out = school.meta.out;
    function num(x) {
      var v = wb.get(x);
      if (isErr(v)) return NaN;
      return typeof v === 'number' ? v : 0;
    }
    var res = {
      total: num(out.total),
      adps: num(out.adps),
      rate: num(out.rate),
      rdps: num(out.rdps),
      rdDps: num(out.rdDps),
      qi: out.qi ? num(out.qi) : null,
      base: school.meta.base
    };
    return res;
  }

  window.PZ_ENGINE = {
    makeWb: makeWb,
    calcSchool: calcSchool,
    get: function (wb, expr) { return wb.get(expr); }
  };


})();
})(windowEngine, windowEngine);
const PROFESSIONS = [
  { id: 'mingjin_ying', sect: '鸣金', style: '鸣金影', keywords: ['鸣金', '剑增'] },
  { id: 'mingjin_hong', sect: '鸣金', style: '鸣金虹', keywords: ['鸣金', '枪增'] },

  { id: 'mingjin_ting', sect: '鸣金', style: '鸣金霆', keywords: ['鸣金', '枪增'] },
  { id: 'lieshi_wei',   sect: '裂石', style: '裂石威', keywords: ['裂石', '陌刀增'] },
  { id: 'lieshi_jun',   sect: '裂石', style: '裂石钧', keywords: ['裂石', '横刀增'] },
  { id: 'lieshi_xiao',  sect: '裂石', style: '裂石霄', keywords: ['裂石', '横刀增', '盘龙棍增'] },
  { id: 'qiansi_yu',    sect: '牵丝', style: '牵丝玉', keywords: ['牵丝', '伞增', '牵丝穿透'] },
  { id: 'qiansi_yi',    sect: '牵丝', style: '牵丝翊', keywords: ['牵丝', '扇增', '牵丝穿透'] },
  { id: 'qiansi_lin',   sect: '牵丝', style: '牵丝霖', keywords: ['牵丝', '扇增', '牵丝穿透'] },
  { id: 'pozhu_chen',   sect: '破竹', style: '破竹尘', keywords: ['破竹', '伞增'] },
  { id: 'pozhu_feng',   sect: '破竹', style: '破竹风', keywords: ['破竹', '绳镖增'] },
  { id: 'pozhu_yuan',   sect: '破竹', style: '破竹鸢', keywords: ['破竹', '拳甲增'] },
  { id: 'pozhu_zun',    sect: '破竹', style: '破竹樽', keywords: ['破竹', '双刀增'] },
];

const AFFIX_ALIASES = [
  ['最小攻击', '最小外功攻击'],
  ['最大攻击', '最大外功攻击'],
  ['全武增', '全武学增效'],
  ['全武学增伤', '全武学增效'],
  ['首领增', '对首领单位增伤'],
  ['伞增', '伞武学增伤'],
  ['扇增', '扇武学增伤'],
  ['剑增', '剑武学增伤'],
  ['枪增', '枪武学增伤'],
  ['拳甲增', '手甲武学增伤'],
  ['手甲增', '手甲武学增伤'],
  ['陌刀增', '陌刀武学增伤'],
  ['双刀增', '双刀武学增伤'],
  ['绳镖增', '绳镖武学增伤'],
  ['横刀增', '横刀武学增伤'],
  ['鼓增', '舞绫鼓武学增伤'],
  ['唐刀增', '横刀武学增伤'],
  ['棍增', '盘龙棍武学增伤'],
  ['棒增', '盘龙棍武学增伤'],
  ['蓄力技定音', '天志垂象·蓄力技增伤'],
  ['单体奇术增', '全奇术增伤'],
  ['群体奇术增', '全奇术增伤'],
  ['奇术增', '全奇术增伤'],
  ['玩家增', '对玩家单位增效'],
  ['对玩家增效', '对玩家单位增效'],
  ['外功抗性', '外功抗性'],
  ['外防', '外功抗性'],
];

const CURRENT_EQUIP_LEVEL = 115;

const ALIAS_MAP = {};
AFFIX_ALIASES.forEach(([alias, canonical]) => {
  ALIAS_MAP[alias] = canonical;
  ALIAS_MAP[canonical] = canonical;
});


const FLOW_WEAPONS = {
  pozhu_zun:    ['双刀', '拳甲'],
  pozhu_feng:   ['双刀', '绳镖'],
  pozhu_chen:   ['伞', '绳镖'],
  pozhu_yuan:   ['拳甲', '绳镖'],
  qiansi_lin:   ['伞', '扇'],
  qiansi_yu:    ['伞', '扇'],
  qiansi_yi:    ['鼓', '扇'],
  mingjin_hong: ['剑', '枪'],
  mingjin_ying: ['剑', '枪'],
  mingjin_ting: ['枪', '枪'],
  lieshi_wei:   ['陌刀', '枪'],
  lieshi_jun:   ['陌刀', '横刀'],
  lieshi_xiao:  ['横刀', '盘龙棍'],
};

function getFlowWeapons(flowId) {
  if (!flowId) return [];
  return FLOW_WEAPONS[flowId] || [];
}


function getAffixMaxValue(name, format, isChengyin) {
  const n = String(name || '').replace(/\s+/g, '');

  /* ★ 2026-12-25 v0.1.284：120 级词条满值（来源：大鹅家《120级词条一览》2026.12.25 版 · 最大值）
     神力·武学增效词条（X武学增伤）13.0%、全武学增效 6.5%、全奇术增伤 20.3%、对首领/玩家 6.8%
     调律：精准率 16.4%、会心率 18.4%、会意率 9.2%、外功 160.4、属攻/无相 91.0、五维 101.6
     定音：外功穿透 22.4、无相穿透 26.4、武学定音（=指定武学增效/流派技能定音）12.2%、外功抗性同外穿档 22.4 */
  let normal;
  if (/^(劲|敏|势|体|御)$/.test(n)) normal = 101.6;
  else if (/最小|最大/.test(n) && /(鸣金|裂石|牵丝|破竹|无相)攻击/.test(n)) normal = 91.0;
  else if (/最小|最大/.test(n) && /攻击/.test(n)) normal = 160.4;
  else if (/(鸣金|裂石|牵丝|破竹|无相)穿透/.test(n)) normal = 26.4;
  else if (/穿透/.test(n)) normal = 22.4;
  else if (/^外功防御$/.test(n) || /^外功抗性$/.test(n)) normal = 22.4;
  else if (/^最大气血$/.test(n)) normal = 0;
  else if (/精准率/.test(n)) normal = 0.164;
  else if (/会心率/.test(n)) normal = 0.184;
  else if (/会意率/.test(n)) normal = 0.092;
  else if (isSkillDingyinName(n)) normal = 0.122; /* 定音·武学定音 = 指定武学增效 */
  else if (/指定武学增效/.test(n)) normal = 0.122;
  else if (/奇术/.test(n)) normal = 0.203;
  else if (/全武学增|全武增/.test(n)) normal = 0.065;
  else if (/首领/.test(n)) normal = 0.068;
  else if (/玩家/.test(n)) normal = 0.068;
  else if (/武学|增伤|增效|伤害/.test(n)) normal = 0.13;
  else if (String(format || '').includes('%')) normal = 0.1;
  else normal = (typeof RUNTIME_CONFIG !== 'undefined' ? RUNTIME_CONFIG.affixMaxValue : 100);

  if (!isChengyin) return normal;

  if (n.includes('·') && /增伤|增疗|增效/.test(n)) return normal; /* 流派技能定音：无承音区分 */
  if (/穿透|防御|抗性/.test(n)) return normal; /* 定音词条：无承音区分 */

  /* 承音满值 = 原装满值 × 0.94（120 级沿用同口径，逐项按原位数收敛） */
  if (/^(劲|敏|势|体|御)$/.test(n)) return 95.5;
  if (/最小|最大/.test(n) && /(鸣金|裂石|牵丝|破竹|无相)攻击/.test(n)) return 85.54;
  if (/最小|最大/.test(n) && /攻击/.test(n)) return 150.78;
  if (/精准率/.test(n)) return 0.1542;
  if (/会心率/.test(n)) return 0.173;
  if (/会意率/.test(n)) return 0.0865;
  if (/指定武学增效/.test(n)) return 0.122;
  if (/奇术/.test(n)) return 0.1908;
  if (/全武学增|全武增/.test(n)) return 0.0611;
  if (/首领/.test(n)) return 0.0639;
  if (/玩家/.test(n)) return 0.0639;
  if (/武学|增伤|增效|伤害/.test(n)) return 0.1222;
  return normal;
}

let GAIN_RESISTANCE = 0.52; /* v0.1.289：增益抗性 32.25% → 52%（除数 1.3225 → 1.52） */
let GAIN_RESIST_DIVISOR = 1 + GAIN_RESISTANCE;

const OUTER_PENETRATION_ATTR = '外功穿透';

const RUNTIME_CONFIG_DEFAULTS = { gainResistDivisor: 1.52, affixMaxValue: 100, flowBaseAttrsEnabled: true };
const RUNTIME_CONFIG = Object.assign({}, RUNTIME_CONFIG_DEFAULTS);

function applyRuntimeConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return RUNTIME_CONFIG;
  if (typeof cfg.gainResistDivisor === 'number' && isFinite(cfg.gainResistDivisor) && cfg.gainResistDivisor > 0) {
    RUNTIME_CONFIG.gainResistDivisor = cfg.gainResistDivisor;
    GAIN_RESIST_DIVISOR = cfg.gainResistDivisor;
    GAIN_RESISTANCE = cfg.gainResistDivisor - 1;
  }
  if (typeof cfg.affixMaxValue === 'number' && isFinite(cfg.affixMaxValue) && cfg.affixMaxValue > 0) {
    RUNTIME_CONFIG.affixMaxValue = cfg.affixMaxValue;
  }
  if (typeof cfg.flowBaseAttrsEnabled === 'boolean') {
    RUNTIME_CONFIG.flowBaseAttrsEnabled = cfg.flowBaseAttrsEnabled;
  }
  return RUNTIME_CONFIG;
}

const CHARACTER_BASE_ATTRS = {
  /* ★ v0.1.287：五维底值 328 → 351（+23 = 天赋「五维各 +1」+ 单人世界突破「五维各 +22」） */
  '劲': 351,
  '敏': 351,
  '势': 351,
  '体': 351,
  '御': 351,
};

const FIVE_DIM_CONVERT = {
  '劲': { '最小外功攻击': 0.225, '最大外功攻击': 1.36 },
  '敏': { '最小外功攻击': 0.9,   '会心率': 0.076 },
  '势': { '最大外功攻击': 0.9,   '会意率': 0.038 },
};

/* ★ v0.1.287：120 级基础底值再上调（叠音 / 蹊跷 / 武库 / 基础天赋 / 单人世界突破 —— 站内原本没有这五个分类，按约定统一并入每流派底值）
   最小外功攻击 1049.825 +69.2  = 1119.025（叠音 22 + 蹊跷 12 + 天赋 13.2 + 突破 22）
   最大外功攻击 1905.82  +142.4 = 2048.22（叠音 48 = 武器 16 + 环佩 32；蹊跷 24；天赋 26.4；突破 44）
   本系属攻 211→235 / 423→471（武库 小属攻 +24 / 大属攻 +48）
   精准率 1.153→1.198（天赋 +1.5% + 突破 +3%）；会心率 0.28002→0.32002（天赋 +4%）；会意率 0.13996→0.15996（天赋 +2%）
   无相攻击 92.4 / 118.8 不变（清单里没有无相项） */
const FLOW_BASE_ATTRS_BY_SECT = {
  '鸣金': {
    '最小外功攻击': 1119.025, '最大外功攻击': 2048.22,
    '最小鸣金攻击': 235, '最大鸣金攻击': 471,
    '最小无相攻击': 92.4, '最大无相攻击': 118.8,
    '精准率': 1.198, '会心率': 0.32002, '会意率': 0.15996,
    '会心伤害加成': 0.50, '会意伤害加成': 0.35,
    '鸣金穿透': 30, '鸣金伤害加成': 0.15,
  },
  '裂石': {
    '最小外功攻击': 1119.025, '最大外功攻击': 2048.22,
    '最小裂石攻击': 235, '最大裂石攻击': 471,
    '最小无相攻击': 92.4, '最大无相攻击': 118.8,
    '精准率': 1.198, '会心率': 0.32002, '会意率': 0.15996,
    '会心伤害加成': 0.50, '会意伤害加成': 0.35,
    '裂石穿透': 30, '裂石伤害加成': 0.15,
  },
  '牵丝': {
    '最小外功攻击': 1119.025, '最大外功攻击': 2048.22,
    '最小牵丝攻击': 235, '最大牵丝攻击': 471,
    '最小无相攻击': 92.4, '最大无相攻击': 118.8,
    '精准率': 1.198, '会心率': 0.32002, '会意率': 0.15996,
    '会心伤害加成': 0.50, '会意伤害加成': 0.35,
    '牵丝穿透': 30, '牵丝伤害加成': 0.15,
  },
  '破竹': {
    '最小外功攻击': 1119.025, '最大外功攻击': 2048.22,
    '最小破竹攻击': 235, '最大破竹攻击': 471,
    '最小无相攻击': 92.4, '最大无相攻击': 118.8,
    '精准率': 1.198, '会心率': 0.32002, '会意率': 0.15996,
    '会心伤害加成': 0.50, '会意伤害加成': 0.35,
    '破竹穿透': 30, '破竹伤害加成': 0.15,
  },
};
const TALENT_CAP_POINTS = 566;
const TALENT_DYN_RULES = {
  minAtkMin:   { dim: '敏', attr: '最小外功攻击', perPoint: 0.264, cap: 149.4 },
  minAtkJin:   { dim: '劲', attr: '最小外功攻击', perPoint: 0.264, cap: 149.4 },
  maxAtkJin:   { dim: '劲', attr: '最大外功攻击', perPoint: 0.264, cap: 149.4 },
  maxAtkShi:   { dim: '势', attr: '最大外功攻击', perPoint: 0.264, cap: 149.4 },
  /* 120 级：会心每点保持不变（0.0304）、上限 17.2% / 566 点劲（敏） */
  critRateMin: { dim: '敏', attr: '会心率', perPoint: 17.2 / 566, cap: 17.2, isPct: true },
  critRateJin: { dim: '劲', attr: '会心率', perPoint: 17.2 / 566, cap: 17.2, isPct: true },
  /* 120 级：会意率上限 8.6% / 566 点（劲 或 势），每点 8.6/566 */
  yiRateJin:   { dim: '劲', attr: '会意率', perPoint: 8.6 / 566, cap: 8.6, isPct: true },
  yiRateShi:   { dim: '势', attr: '会意率', perPoint: 8.6 / 566, cap: 8.6, isPct: true },
};

function calcTalentBonus(rule, points) {
  const pts = Math.max(0, Number(points) || 0);
  return Math.min(pts * rule.perPoint, rule.cap);
}

/* 120 级：门派/属性攻击天赋统一 189-378（原 176-352） */
const TALENT_ATK_MIN = 189;
const TALENT_ATK_MAX = 378;

function atkTalentPair(prefix, label) {
  return [
    { name: label + '属性提升', fixed: { ['最小' + prefix + '攻击']: TALENT_ATK_MIN, ['最大' + prefix + '攻击']: TALENT_ATK_MAX }, desc: label + '攻击提升 ' + TALENT_ATK_MIN + '-' + TALENT_ATK_MAX },
    { name: label + '属性提升', fixed: { ['最小' + prefix + '攻击']: TALENT_ATK_MIN, ['最大' + prefix + '攻击']: TALENT_ATK_MAX }, desc: label + '攻击提升 ' + TALENT_ATK_MIN + '-' + TALENT_ATK_MAX },
  ];
}

function minAtkTalent(dimName) {
  const d = dimName || '敏';
  return { name: '外功攻击提升', dyn: d === '劲' ? 'minAtkJin' : 'minAtkMin', desc: '最小外功攻击可基于' + d + '额外提升，' + TALENT_CAP_POINTS + ' 点' + d + '达上限 +149.4' };
}
function maxAtkTalent(dimName) {
  return { name: '外功攻击提升', dyn: dimName === '劲' ? 'maxAtkJin' : 'maxAtkShi', desc: '最大外功攻击可基于' + dimName + '额外提升，' + TALENT_CAP_POINTS + ' 点' + dimName + '达上限 +149.4' };
}
function critRateTalent(dimName) {
  const d = dimName || '敏';
  return { name: '会心率提升', dyn: d === '劲' ? 'critRateJin' : 'critRateMin', desc: '会心率可基于' + d + '额外提升，' + TALENT_CAP_POINTS + ' 点' + d + '达上限 +17.2%' };
}
function yiRateTalent(dimName) {
  return { name: '会意率提升', dyn: dimName === '劲' ? 'yiRateJin' : 'yiRateShi', desc: '会意率可基于' + dimName + '额外提升，' + TALENT_CAP_POINTS + ' 点' + dimName + '达上限 +8.6%' };
}

const FLOW_TALENTS = {
  mingjin_ying: [maxAtkTalent('劲'), yiRateTalent('劲'), ...atkTalentPair('鸣金', '鸣金')],
  mingjin_hong: [maxAtkTalent('势'), yiRateTalent('势'), ...atkTalentPair('鸣金', '鸣金')],
  mingjin_ting: [maxAtkTalent('势'), yiRateTalent('势'), ...atkTalentPair('鸣金', '鸣金')],

  lieshi_wei: [maxAtkTalent('劲'),
    Object.assign({}, minAtkTalent('劲'), { name: '基础属性提升' }),
    ...atkTalentPair('裂石', '裂石')],
  lieshi_jun: [minAtkTalent(), critRateTalent(), ...atkTalentPair('裂石', '裂石')],
  /* 裂石霄（120 级）：最大外功攻击基于劲（566 点 +149.4）、会心率基于劲（566 点 +17.2%）、裂石攻击提升 189-378 ×2 */
  lieshi_xiao: [maxAtkTalent('劲'), critRateTalent('劲'), ...atkTalentPair('裂石', '裂石')],
  qiansi_yu:  [minAtkTalent(), critRateTalent(), ...atkTalentPair('牵丝', '牵丝')],
  qiansi_yi:  [minAtkTalent(), critRateTalent(), ...atkTalentPair('牵丝', '牵丝')],
  qiansi_lin: [minAtkTalent(), critRateTalent(), ...atkTalentPair('牵丝', '牵丝')],
  pozhu_chen: [minAtkTalent(), critRateTalent(), ...atkTalentPair('破竹', '破竹')],
  pozhu_feng: [minAtkTalent(), critRateTalent(), ...atkTalentPair('破竹', '破竹')],
  pozhu_yuan: [minAtkTalent(), critRateTalent(), ...atkTalentPair('破竹', '破竹')],
  pozhu_zun:  [minAtkTalent(), critRateTalent(), ...atkTalentPair('破竹', '破竹')],
};

function getFlowTalents(flowId) {
  if (!flowId) return [];
  return FLOW_TALENTS[flowId] || [];
}

const FLOW_SETS = [
  { id: 'yudou',       name: '玉斗套装',   fixed: { '最大外功攻击': 140 } },
  { id: 'feisun',      name: '飞隼套装',   fixed: { '会意率': 8.0 } },
  { id: 'shiyu',       name: '时雨套装',   fixed: { '精准率': 14.3, '会心伤害加成': 10 } },
  { id: 'duanyue',     name: '断岳套装',   fixed: { '最小外功攻击': 140 } },
  { id: 'yanliu',      name: '烟柳套装',   fixed: { '精准率': 14.3 } },
  { id: 'jifengzhou',  name: '急风骤套装', fixed: { '最大外功攻击': 140 } },
  { id: 'yangui',      name: '燕归套装',   fixed: { '最小外功攻击': 140 } },
  { id: 'qingshang',   name: '倾觞套装',   fixed: { '最小外功攻击': 140 } },
  { id: 'lianxing',    name: '连星套装',   fixed: { '最小外功攻击': 140 } },
  { id: 'hantian',     name: '撼天套装',   fixed: { '最小外功攻击': 140 } },
  { id: 'caiyun',      name: '裁云套装',   fixed: { '最小外功攻击': 140 } },
  { id: 'wanhua',      name: '浣花套装',   fixed: { '会心率': 16.1 } },
  { id: 'yueshanqing', name: '岳山倾套装', fixed: { '最小外功攻击': 140 } },

  { id: 'hanmang',     name: '寒芒套装',   fixed: { '最大外功攻击': 140 } },
  { id: 'liuhuo',      name: '流火套装',   fixed: { '最大外功攻击': 160 } },
];

function getFlowSet(setId) {
  if (!setId) return null;
  return FLOW_SETS.find(s => s.id === setId) || null;
}

const FLOW_SET_DEFAULTS = {
  mingjin_hong: 'yudou',
  mingjin_ying: 'feisun',
  mingjin_ting: 'hanmang',
  qiansi_lin:   'shiyu',
  lieshi_wei:   'shiyu',
  lieshi_jun:   'duanyue',
  lieshi_xiao:  'liuhuo',
  pozhu_feng:   'yangui',
  pozhu_zun:    'qingshang',
  pozhu_chen:   'lianxing',
  pozhu_yuan:   'hantian',
  qiansi_yu:    'hantian',
  qiansi_yi:    'caiyun',
};

const BOWS = [
  { id: 'huixin',   name: '会心弓', fixed: { '会心率': 9.2 } },
  { id: 'jingzhun', name: '精准弓', fixed: { '精准率': 8.2 } },
  { id: 'huiyi',    name: '会意弓', fixed: { '会意率': 4.6 } },
  { id: 'jingzhun_huixin', name: '精准会心弓', fixed: { '精准率': 4.1, '会心率': 4.6 } },
  { id: 'huixin_huiyi',    name: '会心会意弓', fixed: { '会心率': 4.6, '会意率': 2.3 } },
];
const DEFAULT_BOW = 'huixin';

function getBow(bowId) {
  if (!bowId) return null;
  return BOWS.find(s => s.id === bowId) || null;
}

const CHARACTER_BASE_PENETRATION = 30;
const SECT_PENETRATION_ATTR = { '鸣金': '鸣金穿透', '裂石': '裂石穿透', '牵丝': '牵丝穿透', '破竹': '破竹穿透' };

function getFlowBaseAttrs(flowId) {
  if (!flowId) return {};
  if (RUNTIME_CONFIG.flowBaseAttrsEnabled === false) return {};
  const f = PROFESSIONS.find(p => p.id === flowId);
  return f ? (FLOW_BASE_ATTRS_BY_SECT[f.sect] || {}) : {};
}

function applyFiveDimConvert(map, enabled) {
  if (enabled === false) return map;
  Object.entries(FIVE_DIM_CONVERT).forEach(([dim, targets]) => {
    const points = Number(map[normalizeAffixName(dim)] || 0);
    if (!points) return;
    Object.entries(targets).forEach(([target, per]) => {
      const key = normalizeAffixName(target);
      if (!map[key]) map[key] = 0;
      map[key] += points * per * (/率$/.test(key) ? 0.01 : 1);
    });
  });
  return map;
}

const XINFA_RATIO_ATTR_RE = /率$|加成$|增伤$|增效$|增疗$/;
function normalizeXinfaAttr(name, value) {
  const n = normalizeAffixName(String(name || ''));
  const v = Number(value || 0);
  if (!XINFA_RATIO_ATTR_RE.test(n)) return v;
  return Math.abs(v) >= 1.5 ? v / 100 : v;
}

const XINFA_LIBRARY = {
  pozhu_zun: [
    { name: '一醉千秋', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 149.6 }, { name: '直接会心率', value: 4.6 }] },
    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
    { name: '飞仙醉言', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 15.6 }, { name: '会心伤害加成', value: 4.0 }] },
    { name: '燕别云岫', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功伤害加成', value: 2.5 }] },
    { name: '断石之构', fixed: null, group: 'g1', attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },
    { name: '征人归', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
  ],
  pozhu_feng: [
    { name: '忘川绝响', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 17.2 }, { name: '会心伤害加成', value: 4.4 }] },
    { name: '心弥泥鱼', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
    { name: '断石之构', fixed: 'fixed', group: null, attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },

    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
  ],
  pozhu_chen: [
    { name: '千营一呼', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 17.2 }, { name: '外功伤害加成', value: 2.8 }] },
    { name: '绳木行舟', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
    { name: '大唐歌', fixed: null, group: 'g1', attrs: [{ name: '精准率', value: 13.8 }, { name: '会心伤害加成', value: 4.0 }] },
    { name: '断石之构', fixed: null, group: 'g1', attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },
  ],
  pozhu_yuan: [
    { name: '扶摇直上', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 149.6 }, { name: '直接会心率', value: 4.6 }] },
    { name: '擒天势', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 15.6 }, { name: '会心伤害加成', value: 4.0 }] },
    { name: '断石之构', fixed: null, group: 'g1', attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },
    { name: '三穷致知', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功伤害加成', value: 2.5 }] },
    { name: '易水歌', fixed: null, group: 'g2', attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
    { name: '征人归', fixed: null, group: 'g2', attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
  ],
  mingjin_ying: [
    { name: '剑气纵横', fixed: 'fixed', group: null, attrs: [{ name: '最大外功攻击', value: 149.6 }, { name: '直接会意率', value: 2.3 }] },
    { name: '凝神章', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功穿透', value: 5.1 }] },
    { name: '逐狼心经', fixed: 'fixed', group: null, attrs: [{ name: '会意率', value: 7.8 }, { name: '会意伤害加成', value: 5.2 }] },

    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
  ],
  mingjin_hong: [
    { name: '无名心法', fixed: 'fixed', group: null, attrs: [{ name: '最大外功攻击', value: 149.6 }, { name: '直接会意率', value: 2.3 }] },
    { name: '千山法', fixed: 'fixed', group: null, attrs: [{ name: '最小鸣金攻击', value: 25.5 }, { name: '最大鸣金攻击', value: 50.9 }, { name: '鸣金穿透', value: 6.0 }] },

    { name: '凝神章', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功穿透', value: 5.1 }] },
    { name: '威猛歌', fixed: 'fixed', group: null, attrs: [{ name: '会意率', value: 7.8 }, { name: '会意伤害加成', value: 5.2 }] },
  ],

  mingjin_ting: [
    { name: '神断青锋', fixed: 'fixed', group: null, attrs: [{ name: '最大外功攻击', value: 149.6 }, { name: '直接会意率', value: 2.3 }] },
    { name: '月涌方圆', fixed: 'fixed', group: null, attrs: [{ name: '最大外功攻击', value: 149.6 }, { name: '直接会意率', value: 2.3 }] },
    { name: '浮梁一夜', fixed: 'fixed', group: null, attrs: [{ name: '会意率', value: 7.8 }, { name: '会意伤害加成', value: 5.2 }] },
    { name: '明非通判', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功伤害加成', value: 2.5 }] },
  ],
  lieshi_wei: [
    { name: '山河绝韵', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 17.2 }, { name: '会心伤害加成', value: 4.4 }] },
    { name: '穿喉诀', fixed: 'fixed', group: null, attrs: [{ name: '最小裂石攻击', value: 25.5 }, { name: '最大裂石攻击', value: 50.9 }, { name: '裂石穿透', value: 6.0 }] },
    { name: '抗造大法', fixed: 'fixed', group: null, attrs: [{ name: '最小裂石攻击', value: 25.5 }, { name: '最大裂石攻击', value: 50.9 }, { name: '裂石穿透', value: 6.0 }] },
    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
  ],

  lieshi_jun: [
    { name: '霜天白夜', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 149.6 }, { name: '直接会心率', value: 4.6 }] },
    { name: '孤忠不辞', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 15.6 }, { name: '会心伤害加成', value: 4.0 }] },
    { name: '穿喉诀', fixed: 'fixed', group: null, attrs: [{ name: '最小裂石攻击', value: 25.5 }, { name: '最大裂石攻击', value: 50.9 }, { name: '裂石穿透', value: 6.0 }] },

    { name: '易水歌', fixed: null, group: 'g0', mode: '陌刀', attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },

    { name: '断石之构', fixed: null, group: 'g1', mode: '唐刀', attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },
    { name: '征人归', fixed: null, group: 'g1', mode: '唐刀', attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
  ],
  lieshi_xiao: [
    { name: '苍龙未旦', fixed: 'fixed', group: null, attrs: [{ name: '最大外功攻击', value: 149.6 }, { name: '直接会心率', value: 4.6 }] },
    { name: '大泽生云', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 15.6 }, { name: '会心伤害加成', value: 4.0 }] },
    { name: '不施衔勒', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功伤害加成', value: 2.5 }] },
    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
  ],
  qiansi_yu: [
    { name: '花上月令', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 17.2 }, { name: '直接会心率', value: 4.6 }] },
    { name: '纵地摘星', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功穿透', value: 5.1 }] },

    { name: '断石之构', fixed: 'fixed', group: null, attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },
    { name: '春雷篇', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功伤害加成', value: 2.5 }] },
    { name: '易水歌', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
    { name: '征人归', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
  ],

  qiansi_yi: [
    { name: '相和歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 149.6 }, { name: '直接会心率', value: 4.6 }] },
    { name: '风知意', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 15.6 }, { name: '会心伤害加成', value: 4.0 }] },
    { name: '易水歌', fixed: 'fixed', group: null, attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
    { name: '断石之构', fixed: null, group: 'g1', attrs: [{ name: '精准率', value: 13.8 }, { name: '直接会心率', value: 4.1 }] },
    { name: '弦墨篇', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 44.9 }, { name: '最大外功攻击', value: 89.7 }, { name: '外功伤害加成', value: 2.5 }] },
  ],
  qiansi_lin: [
    { name: '君臣药', fixed: 'fixed', group: null, attrs: [{ name: '会心率', value: 17.2 }, { name: '直接会心率', value: 4.6 }] },
    { name: '怒斩马', fixed: 'fixed', group: null, attrs: [{ name: '外功防御', value: 67.3 }, { name: '外功抗性', value: 5.1 }] },
    { name: '易水歌', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '直接会心率', value: 4.6 }] },
    { name: '征人归', fixed: null, group: 'g1', attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
    { name: '征人归', fixed: null, group: 'g2', attrs: [{ name: '最小外功攻击', value: 134.6 }, { name: '外功穿透', value: 5.1 }] },
    { name: '四时无常', fixed: null, group: 'g2', attrs: [{ name: '最小外功攻击', value: 49.9 }, { name: '最大外功攻击', value: 99.7 }, { name: '外功伤害加成', value: 2.8 }] },
    { name: '大卷微身', fixed: null, group: 'g2', attrs: [{ name: '最小无相攻击', value: 25.5 }, { name: '最大无相攻击', value: 50.9 }, { name: '无相穿透', value: 6.0 }] },
  ],
};

const XINFA_VER_PATCH = {

  '牵丝玉': {
    '5':   { drop: ['春雷篇'], head: { g1: '易水歌' } },
    '4.1': { head: { g1: '春雷篇' } },
  },

  '破竹尘': {
    '5':   { head: { g1: '大唐歌' } },
    '4.1': { head: { g1: '断石之构' } },
  },

  '破竹樽': {
    '5':   { head: { g1: '燕别云岫' } },
    '4.1': { head: { g1: '断石之构' } },
  },

  '裂石钧': {
    '5':   { head: { g1: '征人归' } },
    '4.1': { head: { g1: '断石之构' } },
  },
};

function xinfaPatchOf(flowId) {

  let school = null;
  try {
    if (typeof flowIdToPzSchool === 'function') school = flowIdToPzSchool(flowId);
  } catch (e) {  }
  if (!school) return null;
  const byVer = XINFA_VER_PATCH[school];
  if (!byVer) return null;

  let ver = '';
  try {
    if (typeof PZ_VER !== 'undefined' && PZ_VER && typeof PZ_VER.wantOf === 'function') {
      ver = PZ_VER.wantOf(school) || '';
      if (!ver) ver = String(PZ_VER.defaultVerOf(school) || '');
    }
  } catch (e) { ver = ''; }
  if (!ver) {
    try {
      const e0 = (typeof PZDATA !== 'undefined' && PZDATA.schools) ? PZDATA.schools[school] : null;
      ver = (e0 && e0.meta && e0.meta.ver != null) ? String(e0.meta.ver) : '';
    } catch (e) { ver = ''; }
  }
  return (ver && byVer[ver]) ? byVer[ver] : null;
}

function applyXinfaPatch(list, patch) {
  if (!patch || !Array.isArray(list)) return list;
  let out = list;
  if (Array.isArray(patch.drop) && patch.drop.length) {
    out = out.filter(x => patch.drop.indexOf(x.name) < 0);
  }
  if (patch.head) {
    const order = {};
    Object.keys(patch.head).forEach(g => { order[g] = patch.head[g]; });
    const moved = {};
    const heads = [];
    const rest = [];
    out.forEach(x => {
      const want = x.group ? order[x.group] : null;
      if (want && x.name === want && !moved[x.group]) {
        moved[x.group] = 1;
        heads.push(x);
      } else {
        rest.push(x);
      }
    });
    if (heads.length) {

      out = [];
      const done = {};
      const pool = list.filter(x => (patch.drop || []).indexOf(x.name) < 0);
      pool.forEach(x => {
        const want = x.group ? order[x.group] : null;
        if (!want) { out.push(x); return; }
        if (!done[x.group]) {
          done[x.group] = 1;
          const h = pool.find(y => y.group === x.group && y.name === want);
          if (h) out.push(h);
        }
        if (x.name !== want) out.push(x);
      });

      out = out.filter((x, i) => out.indexOf(x) === i);
    }
  }
  return out;
}

const XINFA_NEW_ATTRS = [
  '直接会心率', '直接会意率', '会心伤害加成', '会意伤害加成', '外功伤害加成', '外功防御',
];

const XINFA_SLOT_COUNT = 4;

const XINFA_DATA_VERSION = 10; /* v0.1.288：心法数值 25 档 → 26 档 */

const JUN_OUTPUT_FLOW = 'lieshi_jun';
const JUN_OUTPUT_MODES = ['陌刀', '唐刀'];
let _junOutputMode = '陌刀';
function getJunOutputMode() { return _junOutputMode; }
function setJunOutputMode(m) { if (JUN_OUTPUT_MODES.indexOf(m) >= 0 && m !== _junOutputMode) _junOutputMode = m; }
function flowHasJunMode(flowId) { return flowId === JUN_OUTPUT_FLOW; }

function getXinfaForFlow(flowId) {
  if (!flowId) return [];

  const base = (XINFA_LIBRARY[flowId] || []).filter(x => !x.mode || x.mode === _junOutputMode);
  return applyXinfaPatch(base, xinfaPatchOf(flowId));
}

function getDefaultXinfaLoadout(flowId) {
  const list = getXinfaForFlow(flowId);
  const slots = new Array(XINFA_SLOT_COUNT).fill(null);
  if (!list.length) return slots;

  const fixedList = list.filter(x => x.fixed === 'fixed');
  fixedList.forEach((x, i) => { if (i < XINFA_SLOT_COUNT) slots[i] = x; });

  const groups = [];
  list.forEach(x => {
    if (x.fixed === 'fixed' || !x.group) return;
    let g = groups.find(g => g.id === x.group);
    if (!g) { g = { id: x.group, items: [] }; groups.push(g); }
    g.items.push(x);
  });

  const freeList = list.filter(x => x.fixed !== 'fixed' && !x.group);

  let slotIdx = fixedList.length;
  groups.forEach(g => {
    if (slotIdx < XINFA_SLOT_COUNT) { slots[slotIdx] = g.items[0]; slotIdx += 1; }
  });
  freeList.forEach(x => {
    if (slotIdx < XINFA_SLOT_COUNT) { slots[slotIdx] = x; slotIdx += 1; }
  });
  return slots;
}

function getXinfaAttrs(loadout) {
  const out = {};
  (loadout || []).forEach(x => {
    if (!x) return;
    (x.attrs || []).forEach(a => {
      const key = normalizeAffixName(a.name);
      if (!key) return;
      out[key] = (out[key] || 0) + normalizeXinfaAttr(a.name, a.value);
    });
  });
  return out;
}

const EQUIP_QUALITY = {
  gold:   { key: 'gold',   name: '金装' },
  purple: { key: 'purple', name: '紫装' },
};
const EQUIP_BASE_ATTRS = {
  1:  { gold: { '最小外功攻击': 130, '最大外功攻击': 302 }, purple: { '最小外功攻击': 117, '最大外功攻击': 272 } },
  2:  { gold: { '最小外功攻击': 130, '最大外功攻击': 302 }, purple: { '最小外功攻击': 117, '最大外功攻击': 272 } },
  10: { gold: { '最小外功攻击': 173 }, purple: { '最小外功攻击': 156 } },
  11: { gold: { '最大外功攻击': 259 }, purple: { '最大外功攻击': 233 } },
};

function getEquipQualityAttrs(slotNum, quality) {
  const table = EQUIP_BASE_ATTRS[Number(slotNum)];
  if (!table) return {};
  return table[quality === 'purple' ? 'purple' : 'gold'] || {};
}
function getEquipBaseAttrs(equip) {
  if (!equip) return {};
  return getEquipQualityAttrs(equip.slot, equip.quality);
}

const JUDGE_RESISTANCE = 2.18; /* v0.1.289：判定抗性 180% → 218%（除数 2.8 → 3.18） */
const RATE_WHITE_TO_YELLOW_DIVISOR = 1 + JUDGE_RESISTANCE;

const RATE_DIVISORS = {
  '精准率': { divisor: RATE_WHITE_TO_YELLOW_DIVISOR, cap: 100, baseline: 65 },
  '会心率': { divisor: RATE_WHITE_TO_YELLOW_DIVISOR, cap: 80 },
  '会意率': { divisor: RATE_WHITE_TO_YELLOW_DIVISOR, cap: 40 },
  '蓄力技定音': { divisor: 1.15 },
};

function whiteToYellowRate(name, whitePct) {
  const cfg = RATE_DIVISORS[name];
  const v = Number(whitePct || 0);
  if (!cfg || !Number.isFinite(v)) return Number.isFinite(v) ? v : 0;
  if (cfg.baseline != null) {
    const base = Number(cfg.baseline);
    if (v <= base) return v;
    return base + (v - base) / cfg.divisor;
  }
  return v / cfg.divisor;
}

function isResistAffectedRate(name) {
  const n = normalizeAffixName(String(name || ''));
  return Object.prototype.hasOwnProperty.call(RATE_DIVISORS, n) && n !== '蓄力技定音';
}

const DIRECT_RATE_SOURCE = { '会心率': '直接会心率', '会意率': '直接会意率' };

function applyRateCapValue(name, value) {
  const cfg = RATE_DIVISORS[name];
  const v = Number(value || 0);
  if (!cfg || cfg.cap === undefined || cfg.cap === null) return v;
  return Math.min(v, cfg.cap);
}

function computeFinalRate(name, basePct, directPct) {
  const cfg = RATE_DIVISORS[name];
  if (!cfg) return null;
  const b = Number(basePct || 0);
  const dp = Number(directPct || 0);
  const base = applyRateCapValue(name, whiteToYellowRate(name, Number.isFinite(b) ? b : 0));
  const direct = Number.isFinite(dp) ? dp : 0;
  return { base, direct, final: base + direct };
}


function isPercentAffix(name) {
  const n = normalizeAffixName(String(name || ''));
  if (/精准率|会心率|会意率/.test(n)) return true;
  if (/增伤|增效|增疗|伤害加成/.test(n)) return true;
  return false;
}

function affixValueToPanelUnit(name, value) {
  const n = normalizeAffixName(String(name || ''));
  const v = Number(value || 0);
  if (!Number.isFinite(v)) return 0;
  const isRate = isPercentAffix(n) || /^直接会[心意]率$/.test(n);
  if (!isRate) return v;
  return Math.abs(v) >= 1.5 ? v / 100 : v;
}


function normalizeAffixName(name) {
  return ALIAS_MAP[name] || name;
}

/* ★ 2026-12-24：流派技能定音名（如「悬身断水·浓醺技能增伤」）在面板/毕业率口径里
   就是「指定武学增效」——主站毕业率表只认后者的 B21，这里统一判定，避免官方同步来的装备算不进。 */
function isSkillDingyinName(name) {
  const s = String(name == null ? '' : name);
  return /[·・]/.test(s) && /增伤|增疗|增效/.test(s);
}


const PZ_RATE_COORD_MAP = {
  B8:  ['精准率'],
  B9:  ['会心率'],
  B10: ['会意率'],
  B15: ['全武学增效', '全武学增伤', '全武增'],
  B16: ['对首领单位增伤', '首领增'],
  B19: ['全奇术增伤', '单体奇术增'],
  B20: ['全奇术增伤', '群体奇术增'],
};
const PZ_WEAPON_BOOST_RE = /^(伞|扇|剑|枪|陌刀|横刀|绳镖|双刀|拳甲|鼓|盘龙棍|棍)增$/;

const PZ_GAIN_RESIST_ATTRS = [
  '外功抗性',
  '全武学增伤',
  '指定武学增效',
  '对首领单位增伤', '对玩家单位增效', '全奇术增伤',
  '剑武学增伤', '枪武学增伤', '伞武学增伤', '扇武学增伤', '绳镖武学增伤',
  '双刀武学增伤', '陌刀武学增伤', '横刀武学增伤', '手甲武学增伤', '舞绫鼓武学增伤', '盘龙棍武学增伤',
];
function pzToEffectiveValue(attrName, raw) {
  const n = normalizeAffixName(String(attrName || ''));
  const v = Number(raw);
  if (!isFinite(v)) return NaN;
  return PZ_GAIN_RESIST_ATTRS.some(x => normalizeAffixName(x) === n) ? v / GAIN_RESIST_DIVISOR : v;
}

function flowIdToPzSchool(flowId) {
  if (!flowId || typeof PROFESSIONS === 'undefined') return null;
  const p = PROFESSIONS.find(x => x.id === flowId);
  return p ? p.style : null;
}

function pzSchoolEntry(schoolName) {
  try {
    if (typeof PZ_VER !== 'undefined' && PZ_VER && typeof PZ_VER.pick === 'function') {
      const e = PZ_VER.pick(schoolName);
      if (e) return e;
    }
  } catch (e) {  }
  return (typeof PZDATA !== 'undefined' && PZDATA.schools) ? (PZDATA.schools[schoolName] || null) : null;
}

function pzRowLabels(schoolName) {
  const s = pzSchoolEntry(schoolName);
  if (!s) return null;
  const cells = s.meta.cells || {};
  return function label(r) { const v = cells['A' + r]; return v == null ? '' : String(v); };
}

function pzMakeFormulaChecker(schoolName) {
  try {
    const s = pzSchoolEntry(schoolName);
    const blocks = (s && s.sheets && s.sheets['期望'] && s.sheets['期望'].blocks) || [];
    return function (coord) {
      const m = /^([A-Z]+)([0-9]+)$/.exec(coord);
      if (!m) return true;
      for (let i = 0; i < blocks.length; i++) {
        const blk = blocks[i];
        if (blk && Array.isArray(blk.rows) && blk.rows.indexOf(Number(m[2])) >= 0 &&
            blk.f && Object.prototype.hasOwnProperty.call(blk.f, m[1])) return true;
      }
      return false;
    };
  } catch (e) { return function () { return true; }; }
}

const PZ_B11_OVERRIDE = {
  '牵丝霖': { coord: 'E20', map: { '易水歌': 9.2, '征人归': 4.6 }, fallback: null },

};

function pzDirectCritRateOverride(schoolName, picked) {
  const rule = PZ_B11_OVERRIDE[schoolName];
  if (!rule) return null;
  let pick = (typeof picked === 'string' && picked) ? picked : null;
  if (!pick) {
    const s = pzSchoolEntry(schoolName);
    const c = (s && s.meta && s.meta.cells) || {};
    if (Object.prototype.hasOwnProperty.call(c, rule.coord)) pick = String(c[rule.coord]);
  }
  if (pick && Object.prototype.hasOwnProperty.call(rule.map, pick)) return rule.map[pick];
  return rule.fallback;
}

function buildPzOverrideFromPanel(map, flowId, STATE) {
  const schoolName = flowIdToPzSchool(flowId);
  if (!schoolName) return null;
  if (!pzSchoolEntry(schoolName)) return null;
  if (!map || typeof map !== 'object') return null;

  const label = pzRowLabels(schoolName);
  if (!label) return null;

  const s = pzSchoolEntry(schoolName);
  const cells = s.meta.cells || {};

  const ov = {};
  const put = (coord, val) => { if (coord && typeof val === 'number' && isFinite(val)) ov[coord] = val; };
  const putStr = (coord, val) => {
    if (coord && typeof val === 'string' && val.length) ov[coord] = val;
  };
  const asTableUnit = v => { const n = Number(v); return isFinite(n) ? n : NaN; };
  const pick = names => { for (const n of names) { const k = normalizeAffixName(n); if (map[k] !== undefined && map[k] !== null) return map[k]; } return undefined; };

  const rateNameMap = { B8: '精准率', B9: '会心率', B10: '会意率' };
  for (const [coord, names] of Object.entries(PZ_RATE_COORD_MAP)) {

    if (rateNameMap[coord]) {
      const raw = pick(names);
      if (raw === undefined) continue;
      const name = rateNameMap[coord];
      const whitePct = Number(raw) * 100;
      const yellowPct = applyRateCapValue(name, whiteToYellowRate(name, whitePct));
      put(coord, yellowPct / 100);
      continue;
    }

    const v = pick(names);
    put(coord, asTableUnit(v !== undefined ? pzToEffectiveValue(names[0], v) : 0));
  }

  const pzIsFormula = pzMakeFormulaChecker(schoolName);
  const PZ_FORCE_VALUE_COORDS = { B7: true, C7: true, D7: true, D2: true, E2: true };
  const tryPutNum = (coord, raw, zeroWhenMissing) => {
    let v = raw;
    if ((v === undefined || v === null) && zeroWhenMissing) v = 0;
    if (v === undefined || v === null) return;
    const n = Number(v);
    if (!isFinite(n)) return;
    if (pzIsFormula(coord) && !PZ_FORCE_VALUE_COORDS[coord]) return;
    put(coord, n);
  };
  tryPutNum('B2', pick(['最小外功攻击']));
  tryPutNum('C2', pick(['最大外功攻击']));
  tryPutNum('D2', pick(['外功穿透']), true);
  tryPutNum('E2', pick(['外功伤害加成']), true);
  for (let r = 3; r <= 7; r++) {
    const lb = label(r);
    const nm = lb ? String(lb).trim() : '';
    if (!nm) continue;
    if (['鸣金', '裂石', '牵丝', '破竹', '无相'].indexOf(nm) < 0) continue;
    tryPutNum('B' + r, pick(['最小' + nm + '攻击']));
    tryPutNum('C' + r, pick(['最大' + nm + '攻击']));
    tryPutNum('D' + r, pick([nm + '穿透']));
    tryPutNum('E' + r, pick([nm + '伤害加成']));
  }

  const dingCoords = [];
  for (let r = 15; r <= 23; r++) {
    const lb = label(r);
    if (lb && /定音/.test(lb)) dingCoords.push({ coord: 'B' + r, label: lb });
  }
  let dingTarget = null;
  for (let i = dingCoords.length - 1; i >= 0; i--) {
    if (!/轻击定音/.test(dingCoords[i].label)) { dingTarget = dingCoords[i].coord; break; }
  }
  dingCoords.forEach(it => {
    if (it.coord === dingTarget) {
      const v = pick(['指定武学增效']);
      put(it.coord, asTableUnit(v !== undefined ? pzToEffectiveValue('指定武学增效', v) : 0));
    } else {
      put(it.coord, 0);
    }
  });

  for (let r = 15; r <= 23; r++) {
    const coord = 'B' + r;
    const lb = label(r);
    if (!lb) continue;
    if (/定音/.test(lb)) continue;
    if (PZ_WEAPON_BOOST_RE.test(lb)) {
      const aliased = normalizeAffixName(lb);
      const attrName = aliased !== lb ? aliased : (lb.replace(/增$/, '') + '武学增伤');
      const v = pick([attrName]);
      put(coord, asTableUnit(v !== undefined ? pzToEffectiveValue(attrName, v) : 0));
      continue;
    }
  }

  const sectName = schoolName.slice(0, 2);

  const dvAll = s.meta.dv || {};
  const optsOf = c => (Array.isArray(dvAll[c]) ? dvAll[c] : null);
  const g1opts = optsOf('G1');
  if (g1opts && g1opts.indexOf(sectName) >= 0) putStr('G1', sectName);
  try {
    const curFlow = (typeof flowId === 'string' && flowId)
      ? flowId
      : (typeof STATE !== 'undefined' ? STATE.selectedFlow : null);
    let setId = null;
    if (curFlow) {
      const raw = (typeof STATE !== 'undefined' && STATE.sets) ? STATE.sets[curFlow] : null;
      if (raw === 'none') setId = null;
      else if (raw) setId = raw;
      else if (typeof FLOW_SET_DEFAULTS !== 'undefined') setId = FLOW_SET_DEFAULTS[curFlow] || null;
    }
    if (setId && setId !== 'none' && typeof FLOW_SETS !== 'undefined') {
      const setCfg = FLOW_SETS.find(x => x.id === setId);
      const setName = setCfg ? String(setCfg.name).replace(/套装$/, '') : null;
      const g2opts = optsOf('G2');
      if (setName && g2opts && g2opts.indexOf(setName) >= 0) putStr('G2', setName);
    }
  } catch (e) {  }

  try {
    const loadout = (typeof STATE !== 'undefined' && Array.isArray(STATE.xinfaLoadout))
      ? STATE.xinfaLoadout.map(x => (x && x.name) || null).filter(Boolean) : [];
    if (loadout.length) {
      const xinfaSlots = [];
      for (const c of Object.keys(dvAll)) {
        if (!/^[CE]\d+$/.test(c)) continue;
        const o = optsOf(c);
        if (o && o.length >= 2 && loadout.some(n => o.indexOf(n) >= 0)) xinfaSlots.push(c);
      }
      xinfaSlots.sort((a, b) => (+a.slice(1)) - (+b.slice(1)));
      let li = 0;
      for (const c of xinfaSlots) {
        const o = optsOf(c);
        while (li < loadout.length && o.indexOf(loadout[li]) < 0) li++;
        if (li >= loadout.length) break;
        putStr(c, loadout[li]);
        li++;
      }
    }
  } catch (e) {  }

  try {
    if (schoolName === '裂石钧' && typeof getJunOutputMode === 'function') {
      const jm = getJunOutputMode();
      const jo = optsOf('E24');
      if (jm && jo && jo.indexOf(jm) >= 0) putStr('E24', jm);
    }
  } catch (e) {  }

  try {
    if (schoolName === '牵丝玉' && typeof STATE !== 'undefined' && Array.isArray(STATE.xinfaLoadout) && STATE.xinfaLoadout.length >= 4) {
      const qs4 = STATE.xinfaLoadout[3] && STATE.xinfaLoadout[3].name;
      const tabE22 = (cells && cells.E22 != null) ? String(cells.E22) : null;
      if (qs4 && qs4 !== tabE22) putStr('E22', qs4);
    }
  } catch (e) {  }

  try {
    const b11rule = PZ_B11_OVERRIDE[schoolName];
    if (b11rule && !pzIsFormula('B11')) {
      const picked = (typeof ov[b11rule.coord] === 'string') ? ov[b11rule.coord] : null;
      const pct = pzDirectCritRateOverride(schoolName, picked);
      if (pct !== null && pct !== undefined && isFinite(pct)) put('B11', pct / 100);
    }
  } catch (e) {  }

  return ov;
}


const LEFT_SLOTS  = [1, 2, 10, 11];
const NO_MAX_VALUE_ATTRS = ['最大气血', '气血'];
function isNoMaxValueAttr(name) {
  return NO_MAX_VALUE_ATTRS.includes(normalizeAffixName(String(name || '')));
}


function applyLoan(e, LOAN) {
function isLoanAffixOn() { return LOAN.affix === true; }
function isLoanDingyinOn() { return LOAN.dingyin === true; }
function isLoanAnyOn() { return isLoanAffixOn() || isLoanDingyinOn(); }

const LOAN_DINGYIN_PEN_ATTR = '外功穿透';

function isLoanPenSlot(e) { return !!(e && LEFT_SLOTS.indexOf(e.slot) >= 0); }

function loanDingyinPenValue() {
  const v = Number(getAffixMaxValue(LOAN_DINGYIN_PEN_ATTR, '', false) || 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

const LOAN_DINGYIN_SKILL_ATTR = '指定武学增效';

function loanDingyinSkillValue() {
  const v = Number(getAffixMaxValue(LOAN_DINGYIN_SKILL_ATTR, '', false) || 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

function isLoanDingyinToPen(a, e) {
  return !!(a && a.source === '定音' && isLoanPenSlot(e));
}

function isLoanTargetAffix(a, equip) {
  if (!a) return false;
  if (isLoanAffixOn() && a.source === '调律') return true;
  if (isLoanAffixOn() && a.source === '首词条' && !!(equip && equip.chengyin)) return true;
  if (isLoanDingyinOn() && a.source === '定音') return true;
  return false;
}

function getLoanMaxValue(a, equip) {
  const name = a && a.description;
  if (!name) return 0;
  if (typeof isNoMaxValueAttr === 'function' && isNoMaxValueAttr(name)) return 0;
  const chengyin = !!(equip && equip.chengyin);

  if (a.source === '定音') {
    const dmax = Number(getAffixMaxValue(name, '', false) || 0);
    return Number.isFinite(dmax) && dmax > 0 ? dmax : 0;
  }

  if (!chengyin) return 0;
  const max = Number(getAffixMaxValue(name, '', chengyin) || 0);
  return Number.isFinite(max) && max > 0 ? max : 0;
}

function loanAffixValue(a, equip) {
  if (!isLoanTargetAffix(a, equip)) return a;

  if (isLoanDingyinToPen(a, equip)) {
    const pen = loanDingyinPenValue();
    if (!pen) return a;
    if (a.description === LOAN_DINGYIN_PEN_ATTR && Number(a.value) === pen) return a;
    return Object.assign({}, a, {
      description: LOAN_DINGYIN_PEN_ATTR,
      value: pen, maxValue: pen,
      __loanMax: true, __loanDingyinPen: true,
    });
  }

  const max = getLoanMaxValue(a, equip);
  if (!max) return a;
  if (Number(a.value) === max) return a;
  return Object.assign({}, a, { value: max, __loanMax: true, maxValue: max });
}

function getAffixesWithLoan(e) {
  if (!e || !isLoanAnyOn()) return (e && e.affixes) || [];
  const out = ((e && e.affixes) || []).map(a => loanAffixValue(a, e));

  if (isLoanDingyinOn() && isLoanPenSlot(e)) {
    const hasDy = ((e && e.affixes) || []).some(a => a && a.source === '定音');
    const pen = loanDingyinPenValue();
    if (!hasDy && pen) {
      out.push({
        description: LOAN_DINGYIN_PEN_ATTR, value: pen, source: '定音',
        maxValue: pen, ratio: 100, order: 99,
        __loanMax: true, __loanDingyinPen: true, __loanSynthesized: true,
      });
    }
  }

  if (isLoanDingyinOn() && !isLoanPenSlot(e)) {
    const hasDy = ((e && e.affixes) || []).some(a => a && a.source === '定音');
    const v = loanDingyinSkillValue();
    if (!hasDy && v) {
      out.push({
        description: LOAN_DINGYIN_SKILL_ATTR, value: v, source: '定音',
        maxValue: v, ratio: 100, order: 99,
        __loanMax: true, __loanDingyinSkill: true, __loanSynthesized: true,
      });
    }
  }
  return out;
}


return getAffixesWithLoan(e); }
function buildPanelAttrMap(STATE, getSetForFlow, getBowForFlow) {
  const map = {};
  let dingPenRaw = 0;
  Object.entries(CHARACTER_BASE_ATTRS).forEach(([name, val]) => {
    map[normalizeAffixName(name)] = Number(val || 0);
  });
  Object.entries(getFlowBaseAttrs(STATE.selectedFlow)).forEach(([name, val]) => {
    const key = normalizeAffixName(name);
    map[key] = (map[key] || 0) + Number(val || 0);
  });
  Object.entries(getXinfaAttrs(STATE.xinfaLoadout)).forEach(([key, val]) => {
    if (!key) return;
    map[key] = (map[key] || 0) + Number(val || 0);
  });

  const WEAPON_BOOST_KEY_RE = /^(剑|枪|伞|扇|绳镖|双刀|陌刀|横刀|手甲|舞绫鼓)武学增伤$/;
  const weaponBoostMax = {};
  STATE.equipments.forEach(e => {
    e.affixes.forEach(a => {
      /* ★ 2026-12-24：官方流派技能定音（如「悬身断水·浓醺技能增伤」）按「指定武学增效」计入面板，
         否则毕业率表 B21 认不到、官方同步来的装备会少算约 19pp；装备卡片仍显示原名。 */
      let key = normalizeAffixName(a.description);
      if (a.source === '定音' && typeof isSkillDingyinName === 'function' && isSkillDingyinName(key)) key = '指定武学增效';
      if (!key) return;
      if (WEAPON_BOOST_KEY_RE.test(key)) {
        const v = affixValueToPanelUnit(key, a.value);
        if (!(key in weaponBoostMax) || v > weaponBoostMax[key]) weaponBoostMax[key] = v;
      } else if (key === OUTER_PENETRATION_ATTR && a.source === '定音') {
        dingPenRaw += Number(a.value || 0);
      } else {
        if (!map[key]) map[key] = 0;
        map[key] += affixValueToPanelUnit(key, a.value);
      }
    });
    const baseAttrs = getEquipBaseAttrs(e);
    Object.entries(baseAttrs).forEach(([name, val]) => {
      const key = normalizeAffixName(name);
      if (!map[key]) map[key] = 0;
      map[key] += affixValueToPanelUnit(key, val);
    });
  });

  Object.keys(weaponBoostMax).forEach(k => { map[k] = (map[k] || 0) + weaponBoostMax[k]; });

  if (STATE.talentsEnabled !== false) {
    getFlowTalents(STATE.selectedFlow).forEach(t => {
      if (t.dyn) {
        const rule = TALENT_DYN_RULES[t.dyn];
        const pts = Number(map[normalizeAffixName(rule.dim)] || 0);
        const bonus = calcTalentBonus(rule, pts);
        const key = normalizeAffixName(rule.attr);
        map[key] = (map[key] || 0) + (rule.isPct ? bonus / 100 : bonus);
      } else if (t.fixed) {
        Object.entries(t.fixed).forEach(([name, val]) => {
          const key = normalizeAffixName(name);
          map[key] = (map[key] || 0) + Number(val || 0);
        });
      }
    });
  }

  const curSet = getSetForFlow(STATE.selectedFlow);
  const curBow = getBowForFlow(STATE.selectedFlow);
  [curSet, curBow].forEach(cfg => {
    if (!cfg) return;
    Object.entries(cfg.fixed).forEach(([name, val]) => {
      const key = normalizeAffixName(name);
      map[key] = (map[key] || 0) + affixValueToPanelUnit(key, val);
    });
  });

  applyFiveDimConvert(map, !!STATE.selectedFlow);

  if (map[OUTER_PENETRATION_ATTR] || dingPenRaw) {
    map[OUTER_PENETRATION_ATTR] = (Number(map[OUTER_PENETRATION_ATTR]) || 0) + dingPenRaw / GAIN_RESIST_DIVISOR;
  }

  return map;
}


return {applyLoan, PROFESSIONS, FLOW_WEAPONS, FLOW_SETS, FLOW_SET_DEFAULTS, BOWS, RATE_DIVISORS,
getXinfaForFlow, getDefaultXinfaLoadout, getAffixMaxValue, isPercentAffix, getFlowSet, getBow,
buildPanelAttrMap, buildPzOverrideFromPanel, whiteToYellowRate, applyRateCapValue, pzToEffectiveValue,
calcSchool: windowEngine.PZ_ENGINE.calcSchool, makeWb: windowEngine.PZ_ENGINE.makeWb,
select(version, mode) { selectedVersion = version; setJunOutputMode(mode); } };
})();
