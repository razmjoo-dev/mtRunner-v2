// One box per closed position: commission counted in its net, no separate commission line, stop and target detected. node test/history.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'history-'));
const out = join(dir, 'history.mjs');
buildSync({ entryPoints: [new URL('../src/history.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { trades } = await import(out);

const deal = (over) => ({ deal: '1', order: '', position: 'p1', symbol: 'XAUUSD', side: 'buy', entry: 0, reason: 0, volume: 0.01, price: 2000, time: 1000, profit: 0, swap: 0, commission: 0, ...over });

// 1) Gold, 0.01 lot, bought at 2000 with a commission of 0.5 on each side; closed at the target 2010 (stop 1990, target 2010).
{
  const out = trades([
    deal({ deal: 'a', entry: 0, price: 2000, time: 1000, commission: -0.5, stop: 1990, target: 2010 }),
    deal({ deal: 'b', entry: 1, side: 'sell', price: 2010, time: 2000, profit: 1, reason: 5, commission: -0.5 }),
  ]);
  assert.equal(out.length, 1, 'two deals of one position make one box');
  assert.equal(out[0].by, 'target');
  assert.equal(out[0].stop, 1990);
  assert.equal(out[0].target, 2010);
  assert.equal(out[0].commission, -1, 'the commission of both sides is counted once in the box');
  assert.equal(out[0].net, 0, 'net is profit less the commission');
}

// 2) A stop-out, and an open position that has no box yet.
{
  const out = trades([
    deal({ deal: 'c', position: 'p2', entry: 0, time: 3000, stop: 1990 }),
    deal({ deal: 'd', position: 'p2', entry: 1, side: 'sell', price: 1990, time: 4000, profit: -10, reason: 4 }),
    deal({ deal: 'e', position: 'p3', entry: 0, time: 5000 }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].by, 'stop');
  assert.equal(out[0].net, -10);
}

// 3) Newest first, by the close.
{
  const out = trades([
    deal({ deal: 'f', position: 'old', entry: 0, time: 100 }),
    deal({ deal: 'g', position: 'old', entry: 1, side: 'sell', time: 200, profit: 1 }),
    deal({ deal: 'h', position: 'new', entry: 0, time: 300 }),
    deal({ deal: 'i', position: 'new', entry: 1, side: 'sell', time: 400, profit: 2 }),
  ]);
  assert.deepEqual(out.map((t) => t.key), ['new', 'old']);
}
console.log('history: all right');
