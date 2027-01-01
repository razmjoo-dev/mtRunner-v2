// The Double Top backtest: its trades come from the Double Top Reversal signals, with the pattern's own stop and target
// as the defaults. node test/doubleTopBacktest.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const docs = (name) => readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
const LIB = docs('libraries/backtest.js');
const BT = docs('indicators/doubleTopBacktest.js');
assert.ok(BT.startsWith(LIB.trimEnd()), 'the backtest file starts with the library, unchanged');

// Load the two indicators: each defineIndicator call overwrites the last, so capture each one.
const defs = [];
globalThis.defineIndicator = (d) => { defs.push(d); };
new Function(docs('indicators/doubleTopReversal.js'))();
new Function(BT)();
const [dt, bt] = defs;
assert.equal(dt.id, 'doubleTopRev');
assert.equal(bt.id, 'doubleTopBacktest');

// The same hand-built double top as doubleTopReversal.mjs: one short entry at bar 42, the break close at 100.
const closes = [...Array(10).fill(100), 100, 102, 104, 106, 108, 110, 108, 106, 104, 102, 104, 106, 108, 110, 108, 106, 104, 102, 102, 104, 106, 108, 109, 110, 108, 106, 104, 108, 109.5, 107, 105, 102, 100, 99, 98, 97, 96, 95, 94, 93, 92, ...Array(12).fill(100)];
const bars = { length: closes.length, time: [], open: [], high: [], low: [], close: [], volume: [] };
let prev = closes[0];
closes.forEach((c, i) => {
  const o = prev;
  bars.time.push(Date.parse('2026-12-01T00:00:00Z') + i * 60000);
  bars.open.push(o); bars.high.push(Math.max(o, c) + 0.5); bars.low.push(Math.min(o, c) - 0.5);
  bars.close.push(c); bars.volume.push(1);
  prev = c;
});
const ta = {
  atr(b, p) {
    const n = b.close.length;
    const out = new Array(n).fill(null);
    const tr = [];
    for (let i = 0; i < n; i++) {
      tr.push(i === 0 ? b.high[i] - b.low[i] : Math.max(b.high[i] - b.low[i], Math.abs(b.high[i] - b.close[i - 1]), Math.abs(b.low[i] - b.close[i - 1])));
      if (i >= p - 1) { let s = 0; for (let k = i - p + 1; k <= i; k++) s += tr[k]; out[i] = s / p; }
    }
    return out;
  },
  ema() { return []; },
  rsi() { return []; },
};
const chart = { point: 0.01, timeframe: '1m', period: 60000, symbol: 'XAUUSD' };
const defaults = (d) => Object.fromEntries(Object.entries(d.inputs).map(([k, v]) => [k, v.default]));
// the pattern engine sees its own inputs; the backtest forwards them through ta.custom
const tacustom = {
  ...ta,
  custom(id, inputs) {
    assert.equal(id, 'doubleTopRev', 'the signals come from Double Top Reversal');
    for (const key of Object.keys(inputs)) assert.ok(key in dt.inputs, `${key} is a Double Top Reversal input`);
    return { lines: dt.calculate({ bars, inputs: { ...defaults(dt), InpPivLen: 3, ...inputs }, ta, chart }) };
  },
};
const run = (over = {}) => bt.calculate({ bars, inputs: { ...defaults(bt), InpPivLen: 3, ...over }, ta: tacustom, chart });
const statCell = (out, name) => {
  const table = out.drawings.find((d) => d.kind === 'table');
  const i = table.cells.findIndex((c) => c.text === name);
  return i < 0 ? null : table.cells.find((c) => c.row === table.cells[i].row && c.column === 1).text;
};
const stopLine = '#ef5350';
const tpLine = '#26a69a';
// stop and target lines are 1 px solid; trade lines are 2 px
const levelLines = (out, color) => out.drawings.filter((d) => d.kind === 'line' && d.width === 1 && d.color === color);
const hasLine = (out, value, color) => levelLines(out, color).some((d) => Math.abs(d.from.value - value) < 1e-9);

// the pattern's own numbers, from the engine, at the entry bar
const eng = dt.calculate({ bars, inputs: { ...defaults(dt), InpPivLen: 3 }, ta, chart });
const stop = eng.stopPx[42];
assert.ok(stop > 110, 'the pattern stop is above both tops');

// ---- default (model): the stop is the pattern's invalidation; Runner has no target ----
const d = run({});
assert.ok(hasLine(d, stop, stopLine), 'default stop is the pattern invalidation');
assert.equal(levelLines(d, tpLine).length, 0, 'Runner: no default target');
assert.equal(d.sell[42], 100, 'the SELL opens at the break close');
assert.equal(statCell(d, 'معامله‌ها').split(' ')[0], '0', 'a Runner setup stays open (no stop, no target, no reverse)');

// ---- Fixed R 0.5R: the default target is the pattern's own target, and it is hit ----
const f = run({ InpExitModel: 'Fixed R', InpFixedR: 0.5 });
const tgt = eng.tgtPx[42] ?? dt.calculate({ bars, inputs: { ...defaults(dt), InpPivLen: 3, InpExitModel: 'Fixed R', InpFixedR: 0.5 }, ta, chart }).tgtPx[42];
assert.ok(hasLine(f, tgt, tpLine), 'default target is the Fixed R target of the pattern');
assert.ok(hasLine(f, stop, stopLine), 'default stop is still the invalidation');
assert.equal(statCell(f, 'معامله‌ها').split(' ')[0], '1', 'the target is reached: one closed trade');

// ---- manual stop and target replace the pattern's ----
const m = run({ InpStop: 'manual', InpSlPoints: 300, InpTarget: 'manual', InpTpPoints: 200 });
assert.ok(hasLine(m, 100 + 3, stopLine), 'manual stop: 300 points above the entry (gold 0.01)');
assert.ok(hasLine(m, 100 - 2, tpLine), 'manual target: 200 points below the entry');

// ---- off: no stop and no target lines ----
const o = run({ InpStop: 'off', InpTarget: 'off' });
assert.equal(levelLines(o, stopLine).length + levelLines(o, tpLine).length, 0, 'no stop or target when both are off');

// ---- the library's new exits: trail (Runner) and time, checked on their own ----
const LIBFN = new Function(`${BT}\nreturn backtest;`)();
const settings = { capital: 1000, lotEvery: 100, lotAmount: 0.01, contract: 100, leverage: 100, point: 0.01, spreadPoints: 0, commission: 0, compensate: false, callPercent: 50, reverse: false, session: { on: false } };
const rawBars = (cl) => {
  const b = { length: cl.length, time: [], open: [], high: [], low: [], close: [] };
  let pv = cl[0];
  cl.forEach((c, i) => { b.time.push(i * 60000); b.open.push(pv); b.high.push(Math.max(pv, c) + 0.5); b.low.push(Math.min(pv, c) - 0.5); b.close.push(c); pv = c; });
  return b;
};
const one = (len, at, sig) => { const a = new Array(len).fill(null); a[at] = sig; return a; };
{
  const lb = { length: 6, time: [0, 1, 2, 3, 4, 5].map((i) => i * 60000), open: [100, 100, 105, 118, 109, 109], high: [100.5, 100.5, 106, 120, 110, 110], low: [99.5, 99.5, 104.5, 117.5, 108.5, 108.5], close: [100, 100, 105, 118, 109, 109] };
  const t = LIBFN(lb, one(6, 1, { side: 'buy', sl: 90, trailR: 1 }), settings).trades;
  assert.equal(t.length, 1);
  assert.equal(t[0].why, 'trail', 'the trail closes the trade on the close that falls back to the trail');
  assert.equal(t[0].to, 4);
  assert.equal(t[0].exit, 109);
  const flat = rawBars(new Array(10).fill(100));
  const h = LIBFN(flat, one(10, 1, { side: 'sell', sl: 0, maxHold: 3 }), settings).trades;
  assert.equal(h[0].why, 'time');
  assert.equal(h[0].to, 4, 'the time exit is maxHold bars after the entry');
}

// ---- the backtest matches the indicator: same bar, same reason, same price ----
const pathTail = [92, 88, 87, 89, 93, 98.5, 100, ...Array(12).fill(100)];
const closesTrail = [...closes.slice(0, closes.length - 12), ...pathTail];
const runEngine = (cl, over) => {
  const b = rawBars(cl);
  const inp = { ...defaults(dt), InpPivLen: 3, ...over };
  return { b, eng: dt.calculate({ bars: b, inputs: inp, ta, chart }) };
};
const reasonOf = { 1: 'tp', 2: 'sl', 3: 'trail', 4: 'time' };
for (const [label, cl, over, expect] of [
  ['trail', closesTrail, { InpTrailR: 1 }, 3],
  ['time', closes, { InpTrailR: 50, InpMaxHold: 10 }, 4],
]) {
  const { b, eng } = runEngine(cl, over);
  const entry = eng.entryShort.findIndex((v) => v === 1);
  assert.equal(entry, 42, `${label}: the pattern enters at bar 42`);
  const exitBar = eng.exitFlag.findIndex((v) => v === 1);
  assert.equal(eng.exitRes[exitBar], expect, `${label}: the engine exits with result ${expect}`);
  const tr = LIBFN(b, one(b.length, entry, { side: 'sell', sl: eng.stopPx[entry], tpDistance: 0, trailR: over.InpTrailR <= 10 ? over.InpTrailR : 0, maxHold: over.InpMaxHold ?? 50 }), settings).trades;
  assert.equal(tr.length, 1, `${label}: one trade`);
  assert.equal(tr[0].why, reasonOf[expect], `${label}: the backtest closes for the same reason`);
  assert.equal(tr[0].to, exitBar, `${label}: the same bar`);
  assert.ok(Math.abs(tr[0].exit - eng.exitPx[exitBar]) < 1e-9, `${label}: the same price`);
}

console.log('doubleTopBacktest: all right');
