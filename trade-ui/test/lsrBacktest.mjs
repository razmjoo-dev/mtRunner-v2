// The LSR PRO backtest: its trades come from the LSR PRO signals, and it uses the backtest library as it is. node test/lsrBacktest.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const docs = (name) => readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
const LSR = docs('indicators/lsrPro.js');
const BT = docs('indicators/lsrBacktest.js');
const LIB = docs('libraries/backtest.js');

// The backtest file carries the library exactly (pasting the library is the same as using the file).
assert.ok(BT.startsWith(LIB.trimEnd()), 'the backtest file starts with the library, unchanged');

/** Loads an indicator file and returns its definition. */
const load = (source) => {
  let def;
  globalThis.defineIndicator = (d) => { def = d; };
  new Function(source)();
  return def;
};
const lsr = load(LSR);
const bt = load(BT);
const defaults = (def) => Object.fromEntries(Object.entries(def.inputs).map(([k, v]) => [k, v.default]));

// Plain stand-ins for the app's ta functions (as in test/lsrPro.mjs).
const ta = {
  ema(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let prev = 0;
    for (let i = 0; i < period; i++) prev += values[i];
    prev /= period;
    out[period - 1] = prev;
    const k = 2 / (period + 1);
    for (let i = period; i < values.length; i++) { prev = values[i] * k + prev * (1 - k); out[i] = prev; }
    return out;
  },
  rsi: (values) => new Array(values.length).fill(null),
};

const MIN = 60000;
const start = Date.parse('2026-12-01T00:00:00Z');
const bars = (rows) => {
  const b = { length: rows.length, time: [], open: [], high: [], low: [], close: [], volume: [] };
  rows.forEach(([o, h, l, c], i) => { b.time.push(start + i * MIN); b.open.push(o); b.high.push(h); b.low.push(l); b.close.push(c); b.volume.push(1); });
  return b;
};

// The same market as test/lsrPro.mjs: a BSL at 110 from bar 10, swept on bar 19 (high 111, close 105, bearish).
const rows = Array.from({ length: 30 }, () => [100, 101, 99, 100]);
rows[10] = [100, 110, 90, 100];
rows[19] = [109, 111, 104, 105];
const b = bars(rows);
const chart = { point: 0.01, timeframe: '1m', period: MIN, symbol: 'XAUUSD' };

/** Runs the backtest; `ta.custom('lsrPro')` gives the LSR PRO output with the inputs it was sent. */
const run = (over = {}) => {
  const tacustom = {
    ...ta,
    custom(id, inputs) {
      assert.equal(id, 'lsrPro', 'the signals come from the LSR PRO indicator');
      // The LSR PRO settings forwarded by the backtest must be LSR PRO inputs.
      for (const key of Object.keys(inputs)) assert.ok(key in lsr.inputs, `${key} is an LSR PRO input`);
      return { lines: lsr.calculate({ bars: b, inputs: { ...defaults(lsr), ...inputs }, ta, chart }) };
    },
  };
  return bt.calculate({ bars: b, inputs: { ...defaults(bt), InpConfirmation: 'reclaim', ...over }, ta: tacustom, chart });
};

const out = run();
assert.equal(out.sell[19], 105, 'the SELL opens at the close of the sweep bar');
assert.equal(out.buy.every((v) => v === null), true, 'no BUY in this market');
assert.equal(out.sellFlag[19], 1);
// The candle stop sits over the sweep candle's high (111), and the stop line is drawn
const stopLines = out.drawings.filter((d) => d.kind === 'line' && d.color === defaults(bt).InpLostColor && d.width === 1);
assert.ok(stopLines.some((d) => d.from.value === 111), 'the stop is the high of the sweep candle');

// The trade is open (its target and stop are not reached here): the statistics say so
const stats = out.drawings.find((d) => d.kind === 'table');
assert.ok(stats, 'the statistics table is drawn');
const trades = stats.cells.find((c) => c.row > 0 && c.column === 0 && c.text === 'معامله‌ها');
const tradesValue = stats.cells.find((c) => c.row === trades.row && c.column === 1);
assert.ok(tradesValue.text.startsWith('0'), 'no trade is closed yet');

// A SELL switched off: no trade at all
assert.equal(run({ InpEnableSell: false }).sellFlag.reduce((s, v) => s + v, 0), 0, 'SELL off: no SELL trade');

// A stop by the signal candle and a target at twice the risk: the trade closes when the target is reached
const won = Array.from({ length: 30 }, () => [100, 101, 99, 100]);
won[10] = [100, 110, 90, 100];
won[19] = [109, 111, 104, 105];
won[22] = [103, 104, 90, 92]; // low 90 reaches the target (105 - 2×6 = 93)
const bw = bars(won);
const closed = (() => {
  const tacustom = { ...ta, custom: () => ({ lines: lsr.calculate({ bars: bw, inputs: { ...defaults(lsr), InpConfirmation: 'reclaim' }, ta, chart }) }) };
  return bt.calculate({ bars: bw, inputs: { ...defaults(bt), InpConfirmation: 'reclaim' }, ta: tacustom, chart });
})();
const targetLines = closed.drawings.filter((d) => d.kind === 'line' && d.color === defaults(bt).InpWonColor && d.width === 1);
assert.ok(targetLines.some((d) => Math.abs(d.from.value - 93) < 1e-9), 'the target is 2 × the stop distance below the entry');
const wonStats = closed.drawings.find((d) => d.kind === 'table');
const wonTrades = wonStats.cells.find((c) => c.row > 0 && c.column === 0 && c.text === 'معامله‌ها');
const wonValue = wonStats.cells.find((c) => c.row === wonTrades.row && c.column === 1);
assert.ok(wonValue.text.startsWith('1'), 'one trade is closed');

console.log('lsrBacktest: all right');
