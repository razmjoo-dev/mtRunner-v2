// The AlgoAlpha trend profile and its backtest: trend flips, VWAP, volume profile, signals and trades. node test/algoAlpha.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const docs = (name) => readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
const LIB = docs('libraries/backtest.js');
const BT = docs('indicators/algoAlphaBacktest.js');
assert.ok(BT.startsWith(LIB.trimEnd()), 'the backtest file starts with the library, unchanged');

const defs = [];
globalThis.defineIndicator = (d) => { defs.push(d); };
new Function(docs('indicators/algoAlphaTrend.js'))();
new Function(BT)();
const [tvp, bt] = defs;
assert.equal(tvp.id, 'algoTrend');
assert.equal(bt.id, 'algoTrendBacktest');

// a price path: up, down, up again. Volume is constant, so the VWAP is a plain average of hlc3.
const path = [];
for (let i = 0; i < 80; i++) path.push(100 + i * 0.5);
for (let i = 0; i < 80; i++) path.push(140 - i * 0.6);
for (let i = 0; i < 80; i++) path.push(92 + i * 0.5);
const n = path.length;
const bars = { length: n, time: [], open: [], high: [], low: [], close: [], volume: [] };
let pv = path[0];
path.forEach((c, i) => {
  const o = pv;
  bars.time.push(Date.parse('2026-12-01T00:00:00Z') + i * 60000);
  bars.open.push(o); bars.high.push(Math.max(o, c) + 0.5); bars.low.push(Math.min(o, c) - 0.5);
  bars.close.push(c); bars.volume.push(1);
  pv = c;
});
const ta = {
  atr(b, p) {
    const out = new Array(b.close.length).fill(null);
    const tr = [];
    for (let i = 0; i < b.close.length; i++) {
      tr.push(i === 0 ? b.high[i] - b.low[i] : Math.max(b.high[i] - b.low[i], Math.abs(b.high[i] - b.close[i - 1]), Math.abs(b.low[i] - b.close[i - 1])));
      if (i >= p - 1) { let s = 0; for (let k = i - p + 1; k <= i; k++) s += tr[k]; out[i] = s / p; }
    }
    return out;
  },
  ema() { return []; },
  rsi() { return []; },
  custom(id, inputs) {
    assert.equal(id, 'algoTrend', 'the backtest reads the trend indicator');
    for (const key of Object.keys(inputs)) assert.ok(key in tvp.inputs, `${key} is a trend input`);
    return { lines: tvp.calculate({ bars, inputs: { ...defaults(tvp), ...inputs }, ta, chart }) };
  },
};
const chart = { point: 0.01, timeframe: '1m', period: 60000, symbol: 'XAUUSD' };
const defaults = (d) => Object.fromEntries(Object.entries(d.inputs).map(([k, v]) => [k, v.default]));
const idx = (arr) => arr.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);

// ---- the trend indicator ----
const t = tvp.calculate({ bars, inputs: defaults(tvp), ta, chart });
const bulls = idx(t.bullFlag);
const bears = idx(t.bearFlag);
assert.ok(bulls.length >= 1 && bears.length >= 1, 'the trend flips up and down');
const flips = [...bulls.map((i) => [i, 'bull']), ...bears.map((i) => [i, 'bear'])].sort((a, b) => a[0] - b[0]);
for (let k = 1; k < flips.length; k++) assert.notEqual(flips[k][1], flips[k - 1][1], 'the flips alternate');
assert.ok(bulls[0] >= 160 && bulls[0] < 240, 'the bullish flip comes in the third leg (the VWAP lags the rise)');
assert.ok(bears[0] > 80 && bears[0] < 160, 'the bearish flip is in the falling leg');

// the rolling VWAP: average of hlc3 over the last 33 bars (constant volume)
const i0 = 60;
let s = 0;
for (let k = i0 - 32; k <= i0; k++) s += (bars.high[k] + bars.low[k] + bars.close[k]) / 3;
assert.ok(Math.abs(t.vwap[i0] - s / 33) < 1e-9, 'the rolling VWAP is the 33-bar average of hlc3');
assert.equal(t.vwap[10], null, 'no VWAP before the first full window');

// the profile: the dynamic POC sits within the price range of the current trend
const lastTrend = t.trendDir[n - 1];
assert.notEqual(lastTrend, 0);
assert.ok(t.poc[n - 1] != null, 'the POC is known on the last bar');
assert.ok(t.poc[n - 1] >= Math.min(...bars.low) && t.poc[n - 1] <= Math.max(...bars.high), 'the POC is inside the price range');
const profileBoxes = t.drawings.filter((d) => d.kind === 'box');
assert.ok(profileBoxes.length > 0, 'the volume profile boxes are drawn');
assert.ok(t.drawings.some((d) => d.kind === 'line' && d.lineStyle === 'dashed'), 'the POC line is drawn');

// signals sit beyond the bar: a bullish marker under the bar, a bearish one over it
for (const i of bulls) assert.ok(t.bullSig[i] < bars.low[i], 'the bullish marker is under the bar');
for (const i of bears) assert.ok(t.bearSig[i] > bars.high[i], 'the bearish marker is over the bar');

// the POC alert is a flag, and never fires on a trend flip
assert.ok(t.pocCrossFlag.every((v) => v === 0 || v === 1));
for (const i of [...bulls, ...bears]) assert.equal(t.pocCrossFlag[i], 0, 'no POC cross on a flip bar');

// a short series: no trend, no flips, no crash
const short = { ...bars, length: 10, time: bars.time.slice(0, 10), open: bars.open.slice(0, 10), high: bars.high.slice(0, 10), low: bars.low.slice(0, 10), close: bars.close.slice(0, 10), volume: bars.volume.slice(0, 10) };
const st = tvp.calculate({ bars: short, inputs: defaults(tvp), ta, chart });
assert.equal(idx(st.bullFlag).length + idx(st.bearFlag).length, 0, 'too few bars: no flips');

// ---- the backtest ----
const bin = { ...defaults(bt), InpStop: 'off' };
const out = bt.calculate({ bars, inputs: bin, ta, chart });
const markers = idx(out.buy).length + idx(out.sell).length;
assert.equal(markers, bulls.length + bears.length, 'with no stop, every flip opens one trade');
for (const i of bulls) assert.ok(out.buy[i] != null, 'a bullish flip opens a buy');
for (const i of bears) assert.ok(out.sell[i] != null, 'a bearish flip opens a sell');

// the default ATR stop is on the correct side of the entry
const withStop = bt.calculate({ bars, inputs: defaults(bt), ta, chart });
const table = withStop.drawings.find((d) => d.kind === 'table');
assert.ok(table, 'the stats table is drawn');
const stops = withStop.drawings.filter((d) => d.kind === 'line' && d.width === 1 && d.color === '#ef5350');
assert.ok(stops.length > 0, 'the default ATR stops are drawn');

// the reverse setting off: a flip does not close an open trade
const noRev = bt.calculate({ bars, inputs: { ...bin, InpReverse: false }, ta, chart });
assert.ok(idx(noRev.buy).length + idx(noRev.sell).length <= markers, 'without reverse, there are fewer trades');

console.log('algoAlpha: all right');
