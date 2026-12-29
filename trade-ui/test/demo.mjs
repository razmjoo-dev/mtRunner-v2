// The demo account of the replay: margin call, halt, reset, spread, commission, history and the venue's trades. node test/demo.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'demo-'));
const out = join(dir, 'demo.mjs');
buildSync({ entryPoints: [new URL('../src/demo.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { DemoAccount, DemoVenue } = await import(out);

const tick = () => new Promise((done) => setTimeout(done, 0));
const settings = (over = {}) => ({ capital: 1000, leverage: 100, callPercent: 50, commission: 0, spreadPoints: 0, ...over });
const point = () => 0.01;

// Gold: 100 oz a lot, as the chart's market gives it.
function account(over = {}, onCall = () => {}) {
  const acc = new DemoAccount(settings(over), point, onCall);
  acc.setMultiplier(100);
  return acc;
}

// 1) A buy at 4000 on 0.1 lot: the price up 1 is 10 dollars; down 50 is 500 dollars.
{
  let calls = 0;
  const acc = account({}, () => calls++);
  acc.setMarkPrice(4000, 1000, 'XAUUSD');
  await acc.placeOrder({ symbol: 'XAUUSD', side: 'buy', type: 'market', price: 0, quantity: 0.1 });
  assert.equal(acc.getPositions().length, 1, 'the order opens a position');
  assert.equal(acc.getPositions()[0].entryPrice, 4000);
  acc.setMarkPrice(4001, 2000, 'XAUUSD');
  assert.equal(Math.round(acc.getAccount().equity * 100) / 100, 1010, 'a move of 1 up is 10 dollars on 0.1 lot');
  // Just above the margin call: 550 equity, the call is at 500.
  acc.setMarkPrice(3955, 3000, 'XAUUSD');
  assert.equal(calls, 0, 'above the call level nothing happens');
  assert.equal(acc.halted, false);
  // Down to 3950: 500 equity, the call level exactly: the call happens.
  acc.setMarkPrice(3950, 4000, 'XAUUSD');
  await tick();
  assert.equal(calls, 1, 'the call is said once');
  assert.equal(acc.halted, true);
  assert.equal(acc.getPositions().length, 0, 'every position is closed by the call');
  // Trading is stopped: an order is refused, with the reason.
  await assert.rejects(acc.placeOrder({ symbol: 'XAUUSD', side: 'buy', type: 'market', price: 0, quantity: 0.1 }), /کال مارجین/);
  // Further prices do not call it again.
  acc.setMarkPrice(3900, 5000, 'XAUUSD');
  await tick();
  assert.equal(calls, 1);
  // A reset is a new account: it trades again, from the capital.
  const fresh = account();
  fresh.setMarkPrice(4000, 1000, 'XAUUSD');
  await fresh.placeOrder({ symbol: 'XAUUSD', side: 'buy', type: 'market', price: 0, quantity: 0.1 });
  assert.equal(fresh.getPositions().length, 1);
  assert.equal(fresh.halted, false);
}

// 2) Spread: the quote's ask is the mark plus the spread; the bid is the mark. 10 points of 0.01 is 0.10.
{
  const acc = new DemoAccount(settings({ spreadPoints: 10 }), point, () => {});
  acc.setMultiplier(100);
  acc.setMarkPrice(4000, 1000, 'XAUUSD');
  const quote = acc.quoteAt('XAUUSD');
  assert.equal(quote.bid, 4000);
  assert.ok(Math.abs(quote.ask - 4000.1) < 1e-9, 'the ask is the mark plus the spread');
  assert.equal(acc.quoteAt('EURUSD'), undefined, 'no price for a symbol that has none');
}

// 3) Commission: 5 a lot, charged on the open; the history keeps the fill and its commission.
{
  const acc = account({ commission: 5 });
  acc.setMarkPrice(4000, 1000, 'XAUUSD');
  await acc.placeOrder({ symbol: 'XAUUSD', side: 'buy', type: 'market', price: 0, quantity: 0.1 });
  await tick();
  assert.ok(Math.abs(acc.getAccount().balance - 999.5) < 1e-6, 'the commission is 5 a lot, 0.5 here');
  assert.equal(acc.fills.length >= 1, true);
}

// 4) Venue: the panel's sends reach the account, closes whole, and the history maps to deals.
{
  const acc = account();
  acc.setMarkPrice(4000, 1000, 'XAUUSD');
  const venue = new DemoVenue(acc);
  const done = await venue.trade('order', { symbol: 'XAUUSD', side: 'buy', type: 'market', volume: 0.1, price: undefined, limit: undefined, sl: undefined, tp: undefined });
  assert.ok(done.order, 'an order id is given back');
  const [position] = venue.positions();
  assert.equal(position.symbol, 'XAUUSD');
  assert.equal(position.volume, 0.1);
  assert.equal(venue.partialClose, false);
  await assert.rejects(venue.trade('close', { ticket: position.ticket, volume: 0.05 }), /فقط کل معامله/);
  acc.setMarkPrice(4002, 2000, 'XAUUSD');
  assert.ok(Math.abs(venue.positions()[0].profit - 20) < 1e-6, 'the profit is worth the price move on the lot');
  await venue.trade('close', { ticket: position.ticket });
  await tick();
  assert.equal(venue.positions().length, 0);
  const deals = await venue.history(7);
  assert.ok(deals.some((deal) => deal.entry === 1 && Math.abs(deal.profit - 20) < 1e-6), 'the close is in the history with its profit');
  assert.equal(venue.canTrade(), true);
  assert.equal(venue.reason(), '');
}

// 5) Limit order: placed, then cancelled from the venue.
{
  const acc = account();
  acc.setMarkPrice(4000, 1000, 'XAUUSD');
  const venue = new DemoVenue(acc);
  await venue.trade('order', { symbol: 'XAUUSD', side: 'buy', type: 'limit', volume: 0.1, price: 3990 });
  assert.equal(venue.orders().length, 1);
  assert.equal(venue.orders()[0].price, 3990);
  await venue.trade('cancel', { ticket: venue.orders()[0].ticket });
  await tick();
  assert.equal(venue.orders().length, 0);
}

// 6) Clearing the history keeps the open positions; a reset is a new account with no history.
{
  const acc = account();
  acc.setMarkPrice(4000, 1000, 'XAUUSD');
  await acc.placeOrder({ symbol: 'XAUUSD', side: 'buy', type: 'market', price: 0, quantity: 0.1 });
  acc.setMarkPrice(4002, 2000, 'XAUUSD');
  await acc.placeOrder({ symbol: 'XAUUSD', side: 'buy', type: 'market', price: 0, quantity: 0.05 });
  await tick();
  assert.equal(acc.getPositions().length, 2, 'two positions are open');
  acc.clearHistory();
  assert.equal(acc.fills.length, 0, 'the history is cleared');
  assert.equal(acc.getPositions().length, 2, 'the open positions stay');
}

process.stdout.write('demo: all right\n');
