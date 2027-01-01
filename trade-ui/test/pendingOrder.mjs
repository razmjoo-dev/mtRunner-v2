// An order asked for on the chart (a pending order with its stop and target) is checked as the order sheet checks it, and
// sent to MetaTrader as the sheet sends it; a refused one is not sent. node test/pendingOrder.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'pending-'));
const out = join(dir, 'execution.mjs');
buildSync({ entryPoints: [new URL('../src/execution.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { Mt5Execution } = await import(out);

const spec = { symbol: 'EURUSD', digits: 5, point: 0.00001, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, tickSize: 0.00001, tickValue: 1, contract: 100000 };
const sent = [];
const errors = [];
const market = {
  running: true,
  live: null,
  quotes: new Map([['EURUSD', { bid: 1.1, ask: 1.1002, last: 1.1, time: 0 }]]),
  subscribe: () => () => {},
  knownSpec: () => spec,
  trade: async (op, fields, cid) => {
    sent.push({ op, fields, cid });
    return { order: '555', deal: '', price: 0, volume: fields.volume };
  },
};
const exec = new Mt5Execution(market, (error) => errors.push(error));
const intent = (over) => ({ side: 'buy', type: 'limit', price: 1.099, quantity: 0.1, symbol: 'EURUSD', stopLoss: 1.097, takeProfit: 1.103, clientOrderId: 'c1', ...over });

// A buy limit below the price, its stop under it and its target above it: sent as the order sheet sends one.
const done = await exec.placeOrder(intent({}));
assert.equal(sent.length, 1);
assert.equal(sent[0].op, 'order');
assert.deepEqual(JSON.parse(JSON.stringify(sent[0].fields)), { symbol: 'EURUSD', side: 'buy', type: 'limit', volume: 0.1, price: 1.099, sl: 1.097, tp: 1.103 });
assert.equal(sent[0].cid, 'c1', 'the order keeps its id, so a press sent twice is one order');
assert.equal(done.id, '555');
assert.equal(done.quantity, 0.1);

// A sell stop: its price is above the bid, and it is sent as a stop.
await exec.placeOrder(intent({ side: 'sell', type: 'stop', price: 1.0995, stopLoss: 1.1005, takeProfit: 1.097, clientOrderId: 'c2' }));
assert.equal(sent[1].fields.type, 'stop');

// A stop-limit: the trigger is its stop price, the limit its price.
await exec.placeOrder(intent({ type: 'stopLimit', price: 1.1012, stopPrice: 1.1008, stopLoss: 1.0998, takeProfit: 0, clientOrderId: 'c3' }));
assert.deepEqual([sent[2].fields.price, sent[2].fields.limit], [1.1008, 1.1012]);

// Refused before it is sent: a buy limit above the price, a stop on the wrong side, a stop under the bid, no volume.
const before = sent.length;
await assert.rejects(exec.placeOrder(intent({ price: 1.1005 })), /لیمیت/);
await assert.rejects(exec.placeOrder(intent({ stopLoss: 1.1001 })), /حد ضرر/);
await assert.rejects(exec.placeOrder(intent({ quantity: 0.005 })), /حجم/);
await assert.rejects(exec.placeOrder(intent({ symbol: 'GBPUSD' })), /قیمت/);
assert.equal(sent.length, before, 'nothing refused is sent');
assert.equal(errors.length, 4, 'each refusal is said');

// MetaTrader's own refusal is said too, and the error goes on.
market.trade = async () => {
  throw new Error('no money');
};
await assert.rejects(exec.placeOrder(intent({ clientOrderId: 'c9' })), /no money/);
assert.equal(errors.at(-1).message, 'no money');
console.log('pending order: all right');
process.exit(0);
