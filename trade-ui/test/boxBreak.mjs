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
  InpCapital: 1000, InpLotEvery: 1000, InpLotAmount: 0.01, InpContract: 100, InpSpread: 10, InpCommission: 5, InpLeverage: 1000, InpCallPercent: 50,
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

// ---- کال مارجین: نسبت به سرمایهٔ اولیه (۵۰٪ = ۵۰۰ دلار از ۱۰۰۰) ----
const buyCount = (r) => r.buy.filter((v) => v !== null).length;
const cell = (r, name) => { const c = r.drawings.find((d) => d.kind === 'table').cells; const i = c.findIndex((x) => x.text === name); return i < 0 ? undefined : c[i + 1].text; };
const flat = { InpSpread: 0, InpCommission: 0, InpLotEvery: 1000, InpLotAmount: 1, InpStop: 'off', InpTarget: 'off' };
const boxThen = (fn) => make((i) => (i < 10 ? [4000, 4004, 4000, 4002] : i === 10 ? [4001, 4011, 4001, 4010] : fn(i)));
const callLabels = (r) => r.drawings.filter((d) => d.kind === 'label' && d.text === 'کال مارجین');

// 1) Price falls 5 dollars on 1 lot: equity 1000 → 500 is the call. Closed at 4005, balance 500, no more trades.
const c1 = calc(boxThen((i) => (i === 11 ? [4010, 4010, 4004, 4006] : [4006, 4020, 4005, 4019])), flat);
assert.equal(cell(c1, 'موجودی پایان'), '500.00', 'balance stops at the call level');
assert.equal(cell(c1, 'خالص'), '−500.00');
assert.ok(cell(c1, 'وضعیت حساب').startsWith('کال شد'), 'status says called');
assert.equal(buyCount(c1), 1, 'no new trade after the call');
assert.equal(callLabels(c1).length, 1, 'call announced on the chart');

// 2) Drawdown to 4008 (equity 800): above 500, no call, trade stays open.
const c2 = calc(boxThen((i) => (i === 11 ? [4010, 4010, 4008, 4009] : [4009, 4010, 4008, 4009])), flat);
assert.equal(cell(c2, 'وضعیت حساب'), 'سالم');
assert.equal(callLabels(c2).length, 0);

// 3) Profit first (close 4030, equity 3000), then the price falls to 4004: the drop is still measured from the
// initial 1000, so equity 400 ≤ 500 is a call at 4005.
const c3 = calc(boxThen((i) => (i === 11 ? [4010, 4031, 4010, 4030] : i === 12 ? [4030, 4030, 4004, 4006] : [4006, 4010, 4005, 4007])), flat);
assert.equal(cell(c3, 'موجودی پایان'), '500.00', 'profit does not save the account; call at 4005');
assert.ok(cell(c3, 'وضعیت حساب').startsWith('کال شد'));

// 4) Sell: breakdown at 3990, price rises to 3995.5 → equity 450 ≤ 500, call at 3995.
const sellCall = make((i) => (i < 10 ? [4000, 4004, 4000, 4002] : i === 10 ? [4000, 4000, 3989, 3990] : i === 11 ? [3990, 3995.5, 3990, 3995] : [3995, 3996, 3994, 3995]));
const c4 = calc(sellCall, flat);
assert.equal(cell(c4, 'موجودی پایان'), '500.00', 'sell call closes at 3995');
assert.ok(cell(c4, 'وضعیت حساب').startsWith('کال شد'));

// 5) Per-day count from the initial capital: day 1 calls, day 2 is flat → "1 از 2".
const d1 = boxThen((i) => (i === 11 ? [4010, 4010, 4004, 4006] : [4006, 4020, 4005, 4019]));
const d2 = make(() => [4000, 4001, 3999, 4000]);
const shiftDay = { ...d2, time: d2.time.map((t) => t + 24 * 60 * MIN * 60) }; // +1 day
const both = { length: 32, time: [...d1.time, ...shiftDay.time], open: [...d1.open, ...shiftDay.open], high: [...d1.high, ...shiftDay.high], low: [...d1.low, ...shiftDay.low], close: [...d1.close, ...shiftDay.close], volume: [...d1.volume, ...shiftDay.volume] };
assert.equal(cell(calc(both, flat), 'روز کال مارجین از سرمایهٔ اولیه'), '1 از 2');

// ---- افت شناور: بالانس بسته ۵۰۲، معامله بعدی شناور زیر مرز ۵۰۰ می‌رود؛ کال همان لحظه، حتی بدون رسیدن به حد ضرر ----
// حجم ثابت ۰٫۰۱ لات (هر پوینت = ۱ دلار). معامله اول با ضرر ۴۹۸ بسته می‌شود.
const floatBase = { InpLotEvery: 100000, InpLotAmount: 0.01, InpStop: 'manual', InpSlPoints: 49800, InpTarget: 'manual', InpTpPoints: 100000 };
const floatRows = (tail) => make((i) => {
  if (i < 10) return [4000, 4004, 4000, 4002];
  if (i === 10) return [4001, 4011, 4001, 4010]; // buy 4010, SL 3512
  if (i === 11) return [4010, 4010, 3512, 3512]; // SL: balance 502
  if (i === 12) return [3512, 3513, 3511, 3512]; // new pool
  if (i === 13) return [4010, 4015, 4010, 4015]; // buy 4015, SL 3517, TP 5015
  return tail[i - 14];
});
// 6) Floating down to 4005 (equity 492): call at 4013 (equity 500), before the stop at 3517 and far from the target.
const f6 = calc(floatRows([[4015, 4015, 4005, 4006], [4006, 5020, 4006, 5015], [5015, 5020, 5015, 5015]]), floatBase);
assert.equal(cell(f6, 'موجودی پایان'), '500.00', 'called on floating loss at the call level');
assert.ok(cell(f6, 'وضعیت حساب').startsWith('کال شد'));
assert.equal(callLabels(f6).length, 1);
assert.equal(callLabels(f6)[0].at.value, 4005, 'the call label sits on the candle that reached it');
assert.equal(buyCount(f6), 2, 'no trade after the call');
// 7) Floating down only to 4013.5 (equity 500.5, above the call): no call, the target is reached.
const f7 = calc(floatRows([[4015, 4015, 4013.5, 4015], [4015, 5020, 4015, 5015], [5015, 5020, 5015, 5015]]), floatBase);
assert.equal(cell(f7, 'وضعیت حساب'), 'سالم', 'no call above the level');
assert.equal(cell(f7, 'موجودی پایان'), '1,501.90', 'target reached: 502 + 1000, less spread 0.10 and two commissions of 0.05');

// ---- حد ضرر خودکار دقیقاً روی انتهای جعبه، با اسپرد روشن ----
const lineAt = (r) => r.drawings.filter((d) => d.kind === 'line' && d.width === 1 && d.lineStyle === 'solid' && d.color === base.InpLostColor).map((d) => d.from.value);
const edgeRun = { InpStop: 'auto', InpTarget: 'off', InpSpread: 10, InpCommission: 0, InpShowPips: true };
// Buy: box 4000–4004, breakout closes 4010, ask 4010.10. The stop is the box low, 4000 (not 4000.10).
const edgeBuy = make((i) => (i < 10 ? [4000, 4004, 4000, 4002] : i === 10 ? [4009, 4010, 4008, 4010] : [4010, 4011, 4009, 4010]));
assert.deepEqual(lineAt(calc(edgeBuy, edgeRun)).map((v) => Number(v.toFixed(6))), [4000], 'buy stop on the box low');
// Sell: box 4000–4004, breakdown closes 3990. The stop is the box high, 4004.
const edgeSell = make((i) => (i < 10 ? [4000, 4004, 4000, 4002] : i === 10 ? [4000, 4000, 3989, 3990] : [3990, 3991, 3989, 3990]));
assert.deepEqual(lineAt(calc(edgeSell, edgeRun)).map((v) => Number(v.toFixed(6))), [4004], 'sell stop on the box high');

// ---- تأیید رنگ کندل هشدارباکس ----
// کپی ComputeUpDown() همان بالا، فقط برای مقایسه: رنگ هر کندل.
const smoothT = (v, first, period, alpha, seed) => { const o = new Float64Array(v.length); o[first] = seed / period; for (let i = first + 1; i < v.length; i++) o[i] = alpha * v[i] + (1 - alpha) * o[i - 1]; return o; };
const colourOf = (b, period) => {
  const n = b.length; const first = period - 1; const alpha = 2 / (period + 1);
  const ys = new Float64Array(n); for (let i = 0; i < n; i++) ys[i] = (b.high[i] + b.low[i] + b.close[i] * 2) / 4;
  let sum = 0; for (let i = 0; i < period; i++) sum += ys[i];
  const mean = smoothT(ys, first, period, alpha, sum); const raw = new Float64Array(n);
  for (let i = first; i < n; i++) { let t = 0; for (let k = 0; k < period; k++) t += ys[i - k]; const avg = t / period; let q = 0; for (let k = 0; k < period; k++) q += (ys[i - k] - avg) ** 2; const dev = Math.sqrt(q / period); raw[i] = dev !== 0 ? ((ys[i] - mean[i]) * 200) / dev : 0; }
  const line = smoothT(raw, first, period, alpha, raw[first]); const up = smoothT(line, first, period, alpha, line[first]); const down = smoothT(up, first, period, alpha, up[first]);
  return (i) => up[i] > down[i];
};
// A deterministic walk: 400 five-minute bars.
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const walk = { length: 400, time: [], open: [], high: [], low: [], close: [], volume: [] };
let price = 4000;
for (let i = 0; i < 400; i++) {
  const o = price; price += (rnd() - 0.5) * 6; const h = Math.max(o, price) + rnd() * 2; const l = Math.min(o, price) - rnd() * 2;
  walk.time.push(start + i * 5 * MIN); walk.open.push(o); walk.high.push(h); walk.low.push(l); walk.close.push(price); walk.volume.push(1);
}
const colourRun = { InpStop: 'auto', InpTarget: 'auto', InpSpread: 0, InpCommission: 0, InpLotEvery: 100000, InpLotAmount: 0.01, InpHboxSmoother: 5 };
const hits = (r, key) => r[key].map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0);
const white = colourOf(walk, 5);
const offRun = calc(walk, { ...colourRun, InpHboxFilter: false });
const onRun = calc(walk, { ...colourRun, InpHboxFilter: true });
const offBuys = hits(offRun, 'buy'), offSells = hits(offRun, 'sell');
const onBuys = hits(onRun, 'buy'), onSells = hits(onRun, 'sell');
assert.ok(offBuys.length + offSells.length > 0, 'the walk has breakouts');
assert.ok(onBuys.every((i) => white(i)), 'with the filter, every buy is on a white candle');
assert.ok(onSells.every((i) => !white(i)), 'with the filter, every sell is on a grey candle');
assert.ok(onBuys.length + onSells.length > 0, 'some breaks survive the filter');
// The switch off means the old behaviour, same as leaving it out.
assert.deepEqual(hits(calc(walk, colourRun), 'buy'), offBuys, 'filter off = default');
assert.deepEqual(hits(calc(walk, colourRun), 'sell'), offSells, 'filter off = default (sell)');
console.log(`hbox filter: buys ${offBuys.length}→${onBuys.length}, sells ${offSells.length}→${onSells.length}`);
console.log('boxBreak: all right');
