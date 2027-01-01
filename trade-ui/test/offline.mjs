// Offline: nothing of MetaTrader or the expert advisor is asked or answered, and the chart's feed never says 'disconnected'
// (that would make it load its bars again from the start). node test/offline.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

globalThis.window = {};
const posts = [];
window.Mt5Native = {
  post: (text) => { posts.push(text); return 'r1'; },
  state: () => JSON.stringify({ phase: 'running' }),
  connect() {}, stop() {}, openPrograms() {}, saveImage: () => '', alert() {}, mcpDone() {}, mcpTools() {}, mcpInfo: () => 'null',
};
const dir = mkdtempSync(join(tmpdir(), 'offline-'));
const out = join(dir, 'market.mjs');
buildSync({ entryPoints: [new URL('../src/market.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { Market } = await import(out);

const market = new Market();
assert.equal(market.offline, false);
market.goOffline(true);
assert.equal(market.offline, true);
assert.equal(market.running, false, 'offline: no MetaTrader');
assert.equal(market.canTrade, false, 'offline: no orders');

const states = [];
const sub = market.feed.subscribeBars({ symbol: 'EURUSD', timeframe: '5m' }, {
  bar() {}, tick() {}, symbolInfo() {}, error() {},
  connection: (s) => states.push(s),
});
assert.deepEqual(states, [], 'offline the feed says nothing about the connection (no reload from the start)');
assert.equal(typeof sub, 'function');

market.setShown([{ symbol: 'EURUSD', reads: ['1h'] }]);
assert.equal(posts.length, 0, 'offline nothing is sent to the expert advisor (no watch)');

await assert.rejects(market.trade('order', { symbol: 'EURUSD' }), /آفلاین/, 'offline no trade reaches MetaTrader');
assert.equal(posts.length, 0);
assert.deepEqual(await market.deals(7), [], 'offline no history from MetaTrader');
assert.equal(posts.length, 0, 'no request to the expert advisor at all');

// What the expert advisor says is not taken while offline
market.takeLive?.(JSON.stringify({}));
assert.equal(market.live, null, 'offline a live message is ignored');
console.log('offline: all right');
process.exit(0);
