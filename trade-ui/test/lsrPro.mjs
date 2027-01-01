// The Liquidity Sweep Reversal PRO indicator on bars built by hand: the sweeps, the confirmation, the cooldown. node test/lsrPro.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
let def;
globalThis.defineIndicator = (d) => { def = d; };
new Function(readFileSync(new URL('../docs/indicators/lsrPro.js', import.meta.url), 'utf8'))();

const MIN = 60000;
const start = Date.parse('2026-12-01T00:00:00Z');
/** Bars from [open, high, low, close] rows, one a minute. */
const bars = (rows) => {
  const b = { length: rows.length, time: [], open: [], high: [], low: [], close: [], volume: [] };
  rows.forEach(([o, h, l, c], i) => { b.time.push(start + i * MIN); b.open.push(o); b.high.push(h); b.low.push(l); b.close.push(c); b.volume.push(1); });
  return b;
};
/** Plain stand-ins for the app's ta functions (null before they are ready). */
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
  rsi(values, period) {
    const out = new Array(values.length).fill(null);
    let gain = 0;
    let loss = 0;
    for (let i = 1; i <= period && i < values.length; i++) { const d = values[i] - values[i - 1]; if (d > 0) gain += d; else loss -= d; }
    gain /= period; loss /= period;
    if (values.length > period) out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (let i = period + 1; i < values.length; i++) {
      const d = values[i] - values[i - 1];
      gain = (gain * (period - 1) + Math.max(d, 0)) / period;
      loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  },
};
const base = Object.fromEntries(Object.entries(def.inputs).map(([k, v]) => [k, v.default]));
const run = (rows, over = {}) => def.calculate({ bars: bars(rows), inputs: { ...base, ...over }, ta, chart: { point: 0.01, timeframe: '1m', period: MIN, symbol: 'XAUUSD' } });
const sum = (a) => a.reduce((s, v) => s + (v ? 1 : 0), 0);
const at = (list, i) => (list[i] ? 1 : 0);

// A flat market at 100, with one BSL high at bar 10 (110) and one SSL low at bar 10 (90).
const flat = () => Array.from({ length: 30 }, () => [100, 101, 99, 100]);
const withLevels = () => { const r = flat(); r[10] = [100, 110, 90, 100]; return r; };

// ---- BSL: bar 19 pokes above 110 and closes back under it, with a bearish candle ----
const sweepDown = withLevels();
sweepDown[19] = [109, 111, 104, 105];
const down = run(sweepDown, { InpConfirmation: 'reclaim' });
assert.equal(down.buyFlag.length, 30);
assert.equal(at(down.bslSweepFlag, 19), 1, 'the BSL sweep is seen on bar 19');
assert.equal(at(down.sellFlag, 19), 1, 'a reclaim after a BSL sweep is a SELL');
assert.equal(sum(down.sellFlag), 1, 'one SELL only');
assert.equal(down.sellMark[19], true, 'the SELL mark sits on bar 19');
assert.equal(at(down.newBslFlag, 18), 1, 'the BSL level is confirmed 8 bars after its pivot (bar 18)');
// The swept level: a grey dotted line that ends on bar 19, and no label
const swept = down.drawings.filter((d) => d.kind === 'line' && d.color === '#808080');
assert.ok(swept.some((d) => d.to.time === bars(sweepDown).time[19] && d.lineStyle === 'dotted'), 'swept BSL ends on bar 19');
// Bar 19 is itself a new BSL pivot (its high is the highest nearby), so one BSL label is right: it sits on bar 19, not on the swept bar 10
const labels = down.drawings.filter((d) => d.kind === 'label' && d.text === 'BSL');
assert.equal(labels.length, 1, 'only the live BSL has a label');
assert.equal(labels[0].at.time, bars(sweepDown).time[19], 'the live label is the new pivot at bar 19');

// ---- default confirmation: the same sweep, but no engulfing or rejection candle, so no SELL ----
const soft = withLevels();
soft[19] = [109, 111, 104, 105];
const strict = run(soft);
assert.equal(at(strict.bslSweepFlag, 19), 1, 'the sweep still happens');
assert.equal(sum(strict.sellFlag), 0, 'no rejection candle, no SELL by default');

// ---- default confirmation with a rejection candle: a long upper wick on the sweep bar ----
const rejection = withLevels();
rejection[19] = [105, 112, 103, 104];
assert.equal(at(run(rejection).sellFlag, 19), 1, 'a long upper wick confirms a SELL by default');

// ---- SSL: bar 21 pokes below 90 and closes back above it, with a bullish candle ----
const sweepUp = withLevels();
sweepUp[21] = [96, 97, 88, 95];
const up = run(sweepUp, { InpConfirmation: 'reclaim' });
assert.equal(at(up.sslSweepFlag, 21), 1, 'the SSL sweep is seen on bar 21');
assert.equal(at(up.buyFlag, 21), 1, 'a reclaim after an SSL sweep is a BUY');

// ---- cooldown: a SELL on bar 19 and a BUY on bar 21 are two bars apart ----
const both = withLevels();
both[19] = [109, 111, 104, 105];
both[21] = [96, 97, 88, 95];
assert.equal(sum(run(both, { InpConfirmation: 'reclaim', InpCooldown: 5 }).buyFlag), 0, 'with cooldown 5, the BUY two bars later is skipped');
assert.equal(at(run(both, { InpConfirmation: 'reclaim', InpCooldown: 0 }).buyFlag, 21), 1, 'with cooldown 0, the BUY is taken');

// ---- switches: a disabled side never signals ----
assert.equal(sum(run(sweepDown, { InpConfirmation: 'reclaim', InpEnableSell: false }).sellFlag), 0, 'SELL off: no SELL');
assert.equal(sum(run(sweepUp, { InpConfirmation: 'reclaim', InpEnableBuy: false }).buyFlag), 0, 'BUY off: no BUY');
// The sweep itself still shows when a side is off (it is a fact, not a trade)
assert.equal(at(run(sweepDown, { InpConfirmation: 'reclaim', InpEnableSell: false }).bslSweepFlag, 19), 1);

// ---- filters: a rising market with a BSL at 200 that bar 45 sweeps and closes under (199), with price far above its EMA ----
const rising = Array.from({ length: 60 }, (_, i) => { const p = 100 + i; return [p, p + 1, p - 1, p + 0.5]; });
rising[30] = [130, 200, 129, 130.5];
rising[45] = [145, 205, 144, 199];
const plain = run(rising, { InpConfirmation: 'reclaim' });
assert.equal(at(plain.sellFlag, 45), 1, 'without the filter, the sweep of 200 is a SELL');
const filtered = run(rising, { InpConfirmation: 'reclaim', InpUseEMA: true, InpEMALength: 10 });
assert.equal(at(filtered.bslSweepFlag, 45), 1, 'the sweep still happens');
assert.equal(sum(filtered.sellFlag), 0, 'with the EMA filter, no SELL while price is above its EMA');

// ---- RSI filter: a SELL needs RSI at or under its limit; a rising market sits far above it ----
const rsiBlocked = run(rising, { InpConfirmation: 'reclaim', InpUseRSI: true, InpSellRSI: 50, InpRSILength: 14 });
assert.equal(sum(rsiBlocked.sellFlag), 0, 'RSI is high in a rising market: no SELL');

// ---- the grey dotted swept lines can be hidden, and the button toggles the same switch ----
const greyOf = (o) => run(sweepDown, { InpConfirmation: 'reclaim', ...o }).drawings.filter((d) => d.kind === 'line' && d.color === '#808080');
assert.ok(greyOf({}).length > 0, 'swept lines are drawn by default');
assert.equal(greyOf({ InpShowSwept: false }).length, 0, 'hidden when the switch is off');
assert.equal(def.buttons.show, 'InpShowButtons');
assert.equal(def.buttons.items[0].input, 'InpShowSwept', 'the button toggles the swept-lines switch');
assert.equal(def.inputs[def.buttons.items[0].input].default, true);
assert.equal(def.inputs[def.buttons.show].default, true);

// ---- the EMA line is only drawn when asked ----
assert.equal(run(sweepDown).ema.every((v) => v === null), true, 'EMA hidden by default');
assert.equal(run(sweepDown, { InpShowEMA: true, InpEMALength: 5 }).ema.some((v) => v !== null), true, 'EMA shown when asked');

// ---- the dashboard is a table on top right, with six rows ----
const shown = run(sweepDown, { InpConfirmation: 'reclaim' }).drawings.filter((d) => d.kind === 'table');
assert.equal(shown.length, 1);
assert.equal(shown[0].rows, 6);
const latest = shown[0].cells.find((c) => c.column === 1 && c.row === 5);
assert.equal(latest.text, 'WAIT', 'bar 29 has no signal');
assert.equal(run(sweepDown, { InpShowDashboard: false }).drawings.filter((d) => d.kind === 'table').length, 0, 'no table when off');

// ---- the drawings are all known kinds, and the alert flags are 0 or 1 ----
const kinds = new Set(['line', 'label', 'table', 'box', 'polyline']);
for (const d of run(sweepDown).drawings) assert.ok(kinds.has(d.kind), `kind ${d.kind}`);
for (const key of ['buyFlag', 'sellFlag', 'bslSweepFlag', 'sslSweepFlag', 'newBslFlag', 'newSslFlag']) {
  assert.ok(def.alertConditions.some((a) => a.key === key), `${key} can be alerted on`);
  assert.ok(run(sweepDown)[key].every((v) => v === 0 || v === 1), `${key} is 0 or 1`);
}

// ---- nothing to see on a short run: it does not fail ----
assert.equal(run([[1, 1, 1, 1], [1, 1, 1, 1]]).buyFlag.length, 2);

console.log('lsrPro: all right');
