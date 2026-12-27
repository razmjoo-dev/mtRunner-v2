// The Box Break source on gold bars: the trade net after spread and commission. node test/boxBreak.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
let def;
globalThis.defineIndicator = (d) => { def = d; };
new Function(readFileSync(new URL('../docs/indicators/boxBreak.js', import.meta.url), 'utf8'))();

const MIN = 60000;
const start = Date.parse('2026-12-01T20:30:00Z'); // Iran midnight
/** 16 five-minute bars; fn(i) gives [open, high, low, close]. */
const make = (fn) => {
  const o = { length: 16, time: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 0; i < 16; i++) {
    const [a, b, d, e] = fn(i);
    o.time.push(start + i * 5 * MIN); o.open.push(a); o.high.push(b); o.low.push(d); o.close.push(e); o.volume.push(1);
  }
  return o;
};
const base = {
  InpCapital: 1000, InpLotEvery: 1000, InpLotAmount: 0.01, InpContract: 100, InpSpread: 10, InpCommission: 5, InpLeverage: 1000, InpCallLevel: 0,
  InpSessionOn: false, InpConfirm: 'close', InpMaxBars: 0, InpStop: 'off', InpTarget: 'manual', InpTpPoints: 400, InpTpMultiple: 2, InpSlPoints: 200,
  InpStartHour: 0, InpStartMinute: 0, InpEndHour: 23, InpEndMinute: 59, InpCloseAtEnd: true, InpCompensate: false,
  InpFilterOn: false, InpDayFrom: 0, InpDayTo: 0, InpShowLevels: false, InpShowTrades: false, InpShowEntry: false, InpShowPips: false,
  InpStatsOpen: true, InpPanelOpen: true, InpLevelColor: '#fff', InpEntryColor: '#fff', InpWonColor: '#0f0', InpLostColor: '#f00', InpCallColor: '#ff0',
};
const calc = (bars, over = {}) => def.calculate({ bars, inputs: { ...base, ...over }, chart: { point: 0.01 } });
/** The "خالص" (net) figure of the stats table. */
const net = (r) => {
  const cells = r.drawings.find((d) => d.kind === 'table').cells;
  const i = cells.findIndex((c) => c.text === 'خالص');
  return Number(cells[i + 1].text.replace(/[+,]/g, '').replace('−', '-'));
};

// BUY: box 4000–4004; bar 10 closes 4010 → buy at ask 4010.10 (spread 10 points = 0.10).
// Target 400 points = 4 dollars at 0.01 lot. Bar 11 high 4015 reaches the target.
const buy = make((i) => (i < 10 ? [4000, 4004, 4000, 4002] : i === 10 ? [4001, 4011, 4001, 4010] : [4010, 4015, 4009, 4012]));
assert.equal(net(calc(buy)), 3.95, 'off: 4 minus the 0.05 commission (spread is in the ask entry)');
assert.equal(net(calc(buy, { InpCompensate: true })), 4.00, 'on: exactly 4 after spread and commission');

// SELL: bar 10 closes 3990 → sell at bid 3990. Bar 11 low 3985.8 → ask 3985.9 reaches the target.
const sell = make((i) => (i < 10 ? [4000, 4004, 4000, 4002] : i === 10 ? [4000, 4000, 3989, 3990] : [3990, 3991, 3985.8, 3986]));
assert.equal(net(calc(sell, { InpCompensate: true })), 4.00, 'sell on: exactly 4');

// Commission is per lot and taken once: 0.10 lot × 5 = 0.50 total, so 40.50 gross becomes 40.00.
assert.equal(net(calc(buy, { InpCompensate: true, InpLotEvery: 100, InpLotAmount: 0.01 })), 40.00, '0.10 lot: commission 0.50 once');

// The stats row for compensation shows in the panel.
const cells = calc(buy, { InpCompensate: true }).drawings.find((d) => d.kind === 'table').cells;
assert.ok(cells.some((c) => c.text === 'جبران اسپرد/کمیسیون در TP'));
console.log('boxBreak: all right');
