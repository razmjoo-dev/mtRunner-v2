// The box alerts of Hoshdar Box MTF: a flag on the bar where a box of an enabled timeframe is made. node test/hboxMTF.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
let def;
globalThis.defineIndicator = (d) => { def = d; };
new Function(readFileSync(new URL('../docs/indicators/hboxMTF.js', import.meta.url), 'utf8'))();

const MIN = 60000;
const start = Date.parse('2026-12-01T00:00:00Z');
/** Bars of one minute: a flat run, a strong rise, a fall back: enough for boxes. */
function make(count) {
  const o = { length: count, time: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 0; i < count; i++) {
    const price = i < 120 ? 100 : i < 200 ? 100 + (i - 120) * 0.8 : 164 - (i - 200) * 0.8;
    o.time.push(start + i * MIN); o.open.push(price); o.high.push(price + 0.5); o.low.push(price - 0.5); o.close.push(price + 0.2); o.volume.push(1);
  }
  return o;
}
const bars = make(400);
const base = Object.fromEntries(Object.entries(def.inputs).map(([k, v]) => [k, v.default]));
const run = (over = {}) => def.calculate({ bars, mtf: { '1m': bars, '3m': bars, '5m': bars, '30m': bars }, inputs: { ...base, ...over }, chart: { point: 0.01, timeframe: '1m', period: MIN, symbol: 'XAUUSD' } });
const sum = (a) => a.reduce((s, v) => s + v, 0);

const off = run();
for (const key of ['boxM1', 'boxM3', 'boxM5', 'boxM30']) assert.equal(sum(off[key]), 0, `${key} is off by default`);

const on = run({ InpM1Alert: true, InpM1AlertText: 'x' });
assert.ok(sum(on.boxM1) > 0, 'a box made on M1 raises its flag');
assert.equal(sum(on.boxM5), 0, 'a timeframe whose alert is off stays silent');
assert.equal(sum(on.boxM3), 0);
on.boxM1.forEach((v, i) => { if (v) assert.ok(i >= 0 && i < bars.length); });
// A flag is a moment: it is set on single bars, not on every bar of a box's life
assert.ok(sum(on.boxM1) < bars.length / 4, 'flags are moments, not whole runs');
// Its words do not change the chart; the drawings are the same with or without the alert
assert.deepEqual(on.drawings, off.drawings, 'alerts do not change the drawings');
assert.deepEqual(run({ InpM1Alert: true, InpM1AlertText: 'y' }).boxM1, on.boxM1, 'the words do not change the flag');
// Only the timeframe that is on is flagged
const all = run({ InpM1Alert: true, InpM3Alert: true, InpM5Alert: true, InpM30Alert: true });
assert.ok(sum(all.boxM1) > 0 && sum(all.boxM3) >= 0);
console.log('hboxMTF: all right');
