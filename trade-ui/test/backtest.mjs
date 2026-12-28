// The backtest library, and the Hoshdar backtest built on it, in the worker as in the app. node test/backtest.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const shipped = (name) => readFileSync(new URL(`../src/builtin/${name}`, import.meta.url), 'utf8');
const LIB = shipped('libraries/backtest.js');
const HBT = shipped('indicators/hboxBacktest.js');
const HBOX = shipped('indicators/hboxMTF.js');
// The library as the app runs it: defineLibrary() gives its exports.
const { backtest } = (() => { let given = null; new Function('defineLibrary', LIB)((exported) => { given = exported; }); return given.exports; })();

// The Box Break indicator is kept as it was: the library is a copy, not a change to it.
assert.equal(readFileSync(new URL('../docs/indicators/boxBreak.js', import.meta.url), 'utf8').includes('backtest'), false, 'Box Break is not the library');
// The Hoshdar backtest reads the library with lib(), not a copy of it.
assert.equal(HBT.includes('function backtest('), false, 'the indicator has no copy of the library');
assert.ok(/const \{ backtest, [^}]* \} = lib\('backtest'\);/.test(HBT), "the indicator takes the library with lib('backtest')");

const MIN = 60000;
const IRAN_MIDNIGHT = Date.parse('2026-12-01T20:30:00Z');
/** Bars from [open, high, low, close] rows, one each `minutes` minutes from Iran midnight. */
const bars = (rows, minutes = 5) => {
  const b = { length: rows.length, time: [], open: [], high: [], low: [], close: [], volume: [] };
  rows.forEach(([o, h, l, c], i) => { b.time.push(IRAN_MIDNIGHT + i * minutes * MIN); b.open.push(o); b.high.push(h); b.low.push(l); b.close.push(c); b.volume.push(1); });
  return b;
};
const flat = (count) => Array.from({ length: count }, () => [4000, 4002, 4000, 4002]);
const base = { capital: 1000, lotEvery: 1000, lotAmount: 0.01, contract: 100, leverage: 1000, point: 0.01, spreadPoints: 10, commission: 5, compensate: false, callPercent: 50, reverse: true, session: { on: false } };
const none = (n) => Array.from({ length: n }, () => null);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

// BUY: close 4010 on bar 10 (ask 4010.10), stop behind its low 4000, target 2 × stop = 4030.30. Target reached on bar 11.
{
  const rows = [...flat(10), [4002, 4010, 4000, 4010], [4010, 4035, 4009, 4030]];
  const s = none(rows.length);
  s[10] = { side: 'buy', sl: 4000, rr: 2 };
  const r = backtest(bars(rows), s, base);
  assert.equal(r.trades.length, 1);
  const t = r.trades[0];
  assert.equal(t.why, 'tp');
  near(t.entry, 4010.1); near(t.sl, 4000); near(t.tp, 4030.3);
  near(t.gross, 20.15); // 20.20 move on 0.01 lot less 0.05 commission
}

// SELL: close 3990 (bid), stop behind its high 4000, target 2 × stop = 3970 with the ask. Target on bar 11.
{
  const rows = [...flat(10), [4000, 4000, 3990, 3990], [3990, 3991, 3965, 3968]];
  const s = none(rows.length);
  s[10] = { side: 'sell', sl: 4000, rr: 2 };
  const r = backtest(bars(rows), s, base);
  assert.equal(r.trades[0].why, 'tp');
  near(r.trades[0].gross, 19.95);
}

// The stop is hit on the bid: low 3999 reaches the stop at 4000, the loss is the exact distance plus commission.
{
  const rows = [...flat(10), [4002, 4010, 4000, 4010], [4010, 4011, 3999, 4005]];
  const s = none(rows.length);
  s[10] = { side: 'buy', sl: 4000 };
  const r = backtest(bars(rows), s, base);
  assert.equal(r.trades[0].why, 'sl');
  near(r.trades[0].exit, 4000);
  near(r.trades[0].gross, -10.15);
}

// Reversal: a sell signal while long closes the buy at the bar's close and opens the sell there. With reverse off it is ignored.
{
  const rows = [...flat(10), [4002, 4010, 4000, 4010], [4010, 4012, 4008, 4011], [4011, 4011, 4003, 4005]];
  const s = none(rows.length);
  s[10] = { side: 'buy', sl: 4000 };
  s[12] = { side: 'sell', sl: 4006 };
  const on = backtest(bars(rows), s, base);
  assert.equal(on.trades.length, 1);
  assert.equal(on.trades[0].why, 'reverse');
  near(on.trades[0].exit, 4005);
  near(on.trades[0].gross, -5.15);
  assert.equal(on.open.side, 'sell');
  near(on.open.entry, 4005);
  const off = backtest(bars(rows), s, { ...base, reverse: false });
  assert.equal(off.trades.length, 0);
  assert.equal(off.open.side, 'buy');
}

// Margin call: 0.10 lot long at 4010.10 on 1000 dollars; the call level is 500, reached at 3960.15. The account stops.
{
  const rows = [...flat(10), [4002, 4010, 4000, 4010], [4010, 4010, 3955, 3960]];
  const s = none(rows.length);
  s[10] = { side: 'buy' };
  const r = backtest(bars(rows), s, { ...base, lotEvery: 100, lotAmount: 0.01 });
  assert.equal(r.trades[0].why, 'call');
  near(r.trades[0].exit, 3960.15);
  assert.equal(r.calledAt, 11);
  near(r.balance, 500);
  assert.equal(r.callDays.length, 1);
}

// Session: a trade open when the window ends closes at the next bar's open.
{
  const rows = [...flat(10), [4002, 4010, 4000, 4010], [4010, 4011, 4009, 4010], [4010, 4011, 4009, 4010], [4020, 4021, 4019, 4020]];
  const s = none(rows.length);
  s[10] = { side: 'buy' };
  const r = backtest(bars(rows), s, { ...base, session: { on: true, start: 0, end: 60, closeAtEnd: true } });
  assert.equal(r.trades[0].why, 'session');
  near(r.trades[0].exit, 4020);
}

process.stdout.write('backtest library: all right\n');

// ---- The Hoshdar backtest in the worker, with the real Hoshdar box indicator ----
const dir = mkdtempSync(join(tmpdir(), 'bt-'));
const out = join(dir, 'worker.js');
buildSync({ entryPoints: [new URL('../src/indicators/worker.ts', import.meta.url).pathname], bundle: true, format: 'iife', platform: 'browser', outfile: out, logLevel: 'warning' });
const bundle = readFileSync(out, 'utf8');
// As the app sends them: the shipped libraries with each load, the indicators' code (shipped or the user's) for ta.custom.
const LIBRARY = { 'builtin:hboxMTF': HBOX, 'builtin:hboxBacktest': HBT };
const SHIPPED = { backtest: LIB };

function worker(id, code) {
  const posted = [];
  const scope = { postMessage: (m) => posted.push(m), onmessage: null };
  globalThis.self = scope;
  new Function(bundle)();
  const send = (message) => { posted.length = 0; scope.onmessage({ data: message }); return [...posted]; };
  const loaded = send({ type: 'load', id, code, libraries: SHIPPED });
  send({ type: 'library', sources: LIBRARY });
  return { loaded, send };
}

// A random walk of one-minute bars, deterministic.
let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const N = 500;
const walk = [];
let price = 4000;
for (let i = 0; i < N; i++) {
  const o = price;
  price += (rnd() - 0.5) * 8;
  walk.push([o, Math.max(o, price) + rnd() * 2, Math.min(o, price) - rnd() * 2, price]);
}
const data = bars(walk, 1);
const chart = { timeframe: '1m', period: MIN, symbol: 'XAU', point: 0.01 };
const run = (w, params = {}) => {
  const [result] = w.send({ type: 'run', id: 1, params, bars: data, mtf: {}, chart });
  return result;
};

const hbox = worker('builtin:hboxMTF', HBOX);
assert.equal(hbox.loaded[0].type, 'loaded');
const colours = run(hbox, { InpSmoother: 5, InpShowBox: false });
assert.equal(colours.type, 'result', JSON.stringify(colours));
const colour = (i) => (Number.isFinite(colours.lines.rising[i]) ? 1 : Number.isFinite(colours.lines.falling[i]) ? -1 : 0);

const bt = worker('builtin:hboxBacktest', HBT);
assert.equal(bt.loaded[0].type, 'loaded', JSON.stringify(bt.loaded));
const result = run(bt);
assert.equal(result.type, 'result', JSON.stringify(result));

// Every entry sits on a colour change, buy on white, sell on grey, at the close of that candle.
const warm = 10;
const flips = [];
for (let i = warm; i < N; i++) if (colour(i) !== 0 && colour(i) !== colour(i - 1)) flips.push(i);
const buys = [], sells = [];
for (let i = 0; i < N; i++) {
  if (Number.isFinite(result.lines.buy[i])) buys.push(i);
  if (Number.isFinite(result.lines.sell[i])) sells.push(i);
}
assert.ok(buys.length + sells.length > 0, 'the walk makes trades');
for (const i of buys) { assert.equal(colour(i), 1, `buy at ${i} is on a white candle`); assert.ok(flips.includes(i), `buy at ${i} is a colour change`); near(result.lines.buy[i], data.close[i]); }
for (const i of sells) { assert.equal(colour(i), -1, `sell at ${i} is on a grey candle`); assert.ok(flips.includes(i), `sell at ${i} is a colour change`); near(result.lines.sell[i], data.close[i]); }

// The stop of each entry sits exactly behind its candle, and the target is 2 × that stop from the entry.
const lineAt = (bar, value, color) => result.drawings.some((d) => d.kind === 'line' && d.from && d.from.time === data.time[bar] && Math.abs(d.from.value - value) < 1e-6 && d.color === color);
for (const i of buys) {
  assert.ok(lineAt(i, data.low[i], '#ef5350'), `buy at ${i}: stop on the candle low ${data.low[i]}`);
  const entry = data.close[i];
  assert.ok(lineAt(i, entry + 2 * (entry - data.low[i]), '#26a69a'), `buy at ${i}: target 2 × stop`);
}
for (const i of sells) {
  assert.ok(lineAt(i, data.high[i], '#ef5350'), `sell at ${i}: stop on the candle high ${data.high[i]}`);
  const entry = data.close[i];
  assert.ok(lineAt(i, entry - 2 * (data.high[i] - entry), '#26a69a'), `sell at ${i}: target 2 × stop`);
}

// The library key is found by the indicator's own id (hboxMTF), not only by the editor's js:… key.
assert.ok(result.drawings.some((d) => d.kind === 'table'), 'the stats table is drawn');
process.stdout.write(`hoshdar backtest: ${buys.length} buys, ${sells.length} sells, all on colour changes\n`);
process.stdout.write('backtest: all right\n');
