// hboxMTF.js against what the original drew in MetaTrader (test/DumpBox.mq5, hboxMTF-reference/). node test/hbox.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const at = (name) => new URL(name, import.meta.url);
const rows = (name) => readFileSync(at(`hboxMTF-reference/${name}.csv`), 'utf8').trim().split('\n').map((line) => line.split(','));
const bars = (name) => {
  const all = rows(name).map((row) => row.map(Number));
  const column = (i, by = 1) => Float64Array.from(all, (row) => row[i] * by);
  return { length: all.length, time: column(0, 1000), open: column(1), high: column(2), low: column(3), close: column(4) };
};
let indicator;
new Function('defineIndicator', readFileSync(at('../src/indicators/hboxMTF.js'), 'utf8'))((definition) => (indicator = definition));
const inputs = Object.fromEntries(Object.entries(indicator.inputs).map(([name, input]) => [name, input.default]));
const mtf = { '1m': bars('PERIOD_M1'), '3m': bars('PERIOD_M3'), '5m': bars('PERIOD_M5'), '30m': bars('PERIOD_M30') };
const out = indicator.calculate({ bars: mtf['5m'], inputs, mtf, chart: { timeframe: '5m', period: 300_000, symbol: 'TESTFX', point: 0.00001 } });

const objects = rows('objects');
const key = (from, to, top, bottom, live) => [from, to, top.toFixed(5), bottom.toFixed(5), live].join();
const css = { M1: '#1e90ff', M3: '#00ff00', M5: '#ffd700', M30: '#ff0000' };
let compared = 0;
for (const [tag, color] of Object.entries(css)) {
  const want = objects.filter(([name]) => name.startsWith(`Hosh_${tag}_box_`)).map(([, , t0, p0, t1, p1, fill]) => key(t0, t1, +p0, +p1, fill === '1'));
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).join(', ');
  const got = out.drawings.filter((d) => d.kind === 'box' && (d.color === color || d.color.startsWith(`rgba(${rgb},`))).map((d) => key(d.from.time / 1000, d.to.time / 1000, d.from.value, d.to.value, d.fill !== undefined));
  const missing = want.filter((k) => !got.includes(k));
  const extra = got.filter((k) => !want.includes(k));
  console.log(tag, 'boxes in MetaTrader', want.length, 'here', got.length, 'missing', missing.length, 'extra', extra.length, 'live', want.filter((k) => k.endsWith('true')).length);
  if (missing.length + extra.length) console.log(missing.slice(0, 4), extra.slice(0, 4));
  assert.equal(missing.length + extra.length, 0);
  compared += want.length;
}
const crosses = (prefix) => objects.filter(([name]) => name.startsWith(prefix)).map(([, , time]) => +time);
const marked = (line) => [...mtf['5m'].time].filter((_, i) => line[i] !== null).map((time) => time / 1000);
assert.deepEqual(marked(out.over), crosses('Hosh_sup_').sort());
assert.deepEqual(marked(out.under), crosses('Hosh_sdn_').sort());
const colors = new Map(rows('buffers').map(([time, , , , , color]) => [+time * 1000, +color]));
let candles = 0;
mtf['5m'].time.forEach((time, i) => {
  if (!colors.has(time)) return;
  assert.equal(out.rising[i] !== null ? 0 : 1, colors.get(time), String(time));
  candles++;
});
console.log(`same: ${compared} boxes, ${crosses('Hosh_s').length} objects of crosses, ${candles} candle colours`);
