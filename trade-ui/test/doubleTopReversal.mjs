// The Double Top Reversal indicator on a hand-built double top: the entry on the neckline break, the exits. node test/doubleTopReversal.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
let def;
globalThis.defineIndicator = (d) => { def = d; };
new Function(readFileSync(new URL('../docs/indicators/doubleTopReversal.js', import.meta.url), 'utf8'))();

// closes: a flat start, the first top near 110, a neckline near 101.5, a second top near 110.5, then a fall
const tail = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
const path = [100, 102, 104, 106, 108, 110, 108, 106, 104, 102, 104, 106, 108, 110, 108, 106, 104, 102, 102, 104, 106, 108, 109, 110, 108, 106, 104, 108, 109.5, 107, 105, 102, 100, 99, 98, 97, 96, 95, 94, 93, 92, ...tail];
const closes = [...Array(10).fill(100), ...path];

const bars = { length: closes.length, time: [], open: [], high: [], low: [], close: [], volume: [] };
let prev = closes[0];
closes.forEach((c, i) => {
  const o = prev;
  bars.time.push(Date.parse('2026-12-01T00:00:00Z') + i * 60000);
  bars.open.push(o); bars.high.push(Math.max(o, c) + 0.5); bars.low.push(Math.min(o, c) - 0.5);
  bars.close.push(c); bars.volume.push(1);
  prev = c;
});
// Wilder-free simple ATR stand-in (true range averaged over the period)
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
const base = Object.fromEntries(Object.entries(def.inputs).map(([k, v]) => [k, v.default]));
const run = (over) => def.calculate({ bars, inputs: { ...base, InpPivLen: 3, ...over }, ta, chart: { symbol: 'TEST', timeframe: '1m' } });
const idx = (arr) => arr.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);

// ---- Runner (default): one short entry on the neckline break, and the setup is still live at the end ----
const r = run({});
assert.deepEqual(idx(r.entryShort), [42], 'one short entry, on the neckline break at bar 42');
assert.deepEqual(idx(r.entryLong), [], 'no long');
assert.equal(r.entryPx[42], 100, 'entry is the break close');
assert.ok(r.stopPx[42] > 110, 'invalidation sits above both tops');
assert.equal(r.tgtPx[42], null, 'Runner has no fixed target');
assert.deepEqual(idx(r.topCand), [23], 'the second top is a candidate at bar 23');
assert.ok(r.drawings.some((d) => d.kind === 'table'), 'the dashboard is drawn');
assert.ok(r.drawings.filter((d) => d.kind === 'box').length >= 2, 'the pattern and position boxes are drawn');

// ---- Fixed R 0.5R: the target is hit when price reaches it, and the exit is flagged there ----
const f = run({ InpExitModel: 'Fixed R', InpFixedR: 0.5 });
assert.deepEqual(idx(f.entryShort), [42], 'same entry under Fixed R');
assert.ok(Math.abs(f.tgtPx[42] - (100 - 0.5 * (f.stopPx[42] - 100))) < 1e-9, 'target is 0.5R below the entry');
assert.deepEqual(idx(f.exitFlag), [idx(f.exitFlag)[0]], 'one exit');
assert.equal(f.exitRes[idx(f.exitFlag)[0]], 1, 'result 1: target reached');

// ---- time exit: a short maxHold closes the setup at the close of that bar ----
const t = run({ InpMaxHold: 10 });
const tExit = idx(t.exitFlag)[0];
assert.equal(t.exitRes[tExit], 4, 'result 4: time exit');
assert.equal(tExit, 42 + 10, 'closed maxHold bars after the entry');
assert.equal(t.exitPx[tExit], closes[tExit], 'time exit at that bar close');

// ---- the side filter: only double bottoms, so the short never prints ----
const s = run({ InpSide: 'Double Bottoms' });
assert.deepEqual(idx(s.entryShort), [], 'no short when only double bottoms are traded');

// ---- the money backtest inside the indicator ----
const btTable = (out) => out.drawings.find((d) => d.kind === 'table' && d.position === 'bottom-right');
const cellOf = (table, name) => {
  const c = table.cells.find((x) => x.column === 0 && x.text === name);
  return c ? table.cells.find((x) => x.column === 1 && x.row === c.row).text : null;
};
// a Fixed R 0.5 target: one short trade, closed with a gain
const won = run({ InpExitModel: 'Fixed R', InpFixedR: 0.5, InpBtCapital: 10000, InpBtRisk: 1 });
const wt = btTable(won);
assert.ok(wt, 'the backtest table is drawn at the bottom right');
assert.equal(cellOf(wt, 'معامله‌ها'), '1 (برد 1)', 'one closed trade, a win');
const bal = cellOf(wt, 'سرمایه → پایان').split('→')[1].trim();
assert.ok(Number(bal) > 10000, 'the balance grows on a winning target');
// the lot size: risk money 100 / (risk distance × 100), rounded down to 0.01
const risk = won.stopPx[42] - 100;
const lots = Math.floor((100 / (risk * 100)) / 0.01 + 1e-9) * 0.01;
const expectGain = (100 - (100 - 0.5 * risk)) * lots * 100;
assert.ok(Math.abs(Number(bal) - (10000 + expectGain)) < 0.01, 'the gain is the target distance × lots × contract');

// a small account: the lot size is below 0.01, so the trade is skipped
const small = run({ InpExitModel: 'Fixed R', InpFixedR: 0.5, InpBtCapital: 100, InpBtRisk: 1 });
assert.equal(cellOf(btTable(small), 'معامله‌ها'), '0 (برد 0)', 'no trade fits the account');
assert.equal(cellOf(btTable(small), 'ردشده (حجم کمتر از ۰٫۰۱)'), '1', 'the skipped trade is counted');

// switched off: no table
const off = run({ InpBtOn: false });
assert.equal(btTable(off), undefined, 'no backtest table when it is off');

console.log('doubleTopReversal: all right');
