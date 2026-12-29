// The broker's clock against real time, over both changes of the hour. node test/clock.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformWithOxc } from 'vite';
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const { code } = await transformWithOxc(readFileSync(new URL('../src/clock.ts', import.meta.url), 'utf8'), 'clock.ts');
const { BrokerClock, inIran } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
const at = (text) => Date.parse(text) / 1000;
const realNow = Date.now;
const now = (text) => { Date.now = () => Date.parse(text); return at(text); };
const prices = (clock, server, utc, ahead) => { for (let i = 0; i < 4; i++) clock.look(server, utc + i, undefined, [['EURUSD', utc + i + ahead], ['XAU', 1000]]); };

let utc = now('2026-12-23T12:00:00Z');
let clock = new BrokerClock();
prices(clock, 'NY', utc, 7200);
assert.equal(clock.offset, 7200);
// A bar at 14:00 on the broker's clock is 12:00 UTC, 15:30 in Iran.
assert.equal(clock.toUtc(at('2026-12-23T14:00:00Z')), at('2026-12-23T12:00:00Z'));
assert.match(inIran(clock.toUtc(at('2026-12-23T14:00:00Z'))), /15:30/);
// In summer the same broker was three hours ahead.
assert.equal(clock.toUtc(at('2026-07-01T15:00:00Z')), at('2026-07-01T12:00:00Z'));
assert.equal(clock.toServer(at('2026-07-01T12:00:00Z')), at('2026-07-01T15:00:00Z'));

// Opened again in summer, on a Sunday with no prices: already three hours.
utc = now('2027-07-04T12:00:00Z');
clock = new BrokerClock();
clock.look('NY', utc, undefined, []);
assert.equal(clock.offset, 10800);

// A broker that never changes stays as it is.
prices(clock, 'Fixed', utc, 0);
assert.equal(clock.offset, 0);
assert.equal(clock.toUtc(at('2027-01-01T12:00:00Z')), at('2027-01-01T12:00:00Z'));

// Market closed, never seen before: MetaTrader's own reckoning, after a few seconds; old prices prove nothing.
clock = new BrokerClock();
let told = 0;
clock.onChange = () => told++;
clock.look('New', utc, utc, [['A', utc - 90000]]);
assert.equal(clock.offset, null);
clock.look('New', utc + 9, utc + 9 + 7200, [['A', utc - 90000]]);
assert.equal(clock.offset, 7200);
prices(clock, 'New', utc + 20, 10800);
assert.equal(clock.offset, 10800);
assert.equal(told, 1);
Date.now = realNow;
console.log('clock: all right');
