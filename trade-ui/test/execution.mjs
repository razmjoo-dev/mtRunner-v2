// The positions the chart is told: a tick that moves only the marks must not read as a change of the positions. node test/execution.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'exec-'));
const out = join(dir, 'execution.mjs');
buildSync({ entryPoints: [new URL('../src/execution.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { Mt5Execution, marksOnly } = await import(out);

// A market stub: its live state is changed by the test, and its subscribers are called by the test.
const subscribers = [];
const market = {
  running: true,
  live: null,
  subscribe(fn) { subscribers.push(fn); return () => {}; },
  knownSpec: () => ({ tickSize: 0.01, tickValue: 1, contract: 100 }),
};
const tick = () => subscribers.forEach((fn) => fn());
const account = { login: 1, server: 's', balance: 1000, equity: 1000, profit: 0, margin: 0, free: 1000, level: 0, currency: 'USD', digits: 2 };
const position = (profit, price) => ({ ticket: '7', symbol: 'XAUUSD', side: 'buy', volume: 0.1, open: 4000, price, sl: 0, tp: 0, profit, swap: 0, currency: 'USD' });

const exec = new Mt5Execution(market, () => {});
const told = [];
exec.on('positions', ({ data }) => told.push({ data, on: marksOnly.on }));

// Opening: the first positions are a change of the positions.
market.live = { connected: true, orders: [], positions: [position(10, 4010)], account };
exec.connect();
assert.equal(told.length, 1);
assert.equal(told[0].on, false, 'the first positions are a change');

// A tick: only the mark and the profit move. The chart is told again, but as marks only.
market.live = { ...market.live, positions: [position(12, 4011)] };
tick();
assert.equal(told.length, 2, 'the mark is said again');
assert.equal(told[1].on, true, 'a mark-only tick is marked');
assert.equal(told[1].data[0].markPrice, 4011);
assert.equal(marksOnly.on, false, 'the flag is off again after the tick');

// Another tick with no change at all: nothing is said.
tick();
assert.equal(told.length, 2, 'an unchanged tick says nothing');

// A second position opens: a change of the positions.
market.live = { ...market.live, positions: [position(12, 4011), { ...position(-3, 4011), ticket: '8', side: 'sell' }] };
tick();
assert.equal(told.length, 3);
assert.equal(told[2].on, false, 'a new position is a change');

// The first one closes: a change of the positions too.
market.live = { ...market.live, positions: [{ ...position(-3, 4011), ticket: '8', side: 'sell' }] };
tick();
assert.equal(told[3].on, false, 'a closed position is a change');

// A mark moves again after that: marks only once more.
market.live = { ...market.live, positions: [{ ...position(-5, 4013), ticket: '8', side: 'sell' }] };
tick();
assert.equal(told[4].on, true);

// A failed send says the positions again (publish with `again`): that is a change, though nothing moved.
exec.publish(true);
assert.equal(told.length, 6);
assert.equal(told[5].on, false, 'a forced re-send is a change');
process.stdout.write('execution: all right\n');
