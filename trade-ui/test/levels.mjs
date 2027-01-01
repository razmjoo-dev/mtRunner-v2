// Stops and targets in pips: a pip is 10 points on 3- and 5-digit prices. node test/levels.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'levels-'));
const out = join(dir, 'levels.mjs');
buildSync({ entryPoints: [new URL('../src/levels.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { pipSize, levelAt, pipsTo } = await import(out);

const eur = { digits: 5, point: 0.00001 };
const jpy = { digits: 3, point: 0.001 };
const gold = { digits: 2, point: 0.01 };
const four = { digits: 4, point: 0.0001 };

assert.equal(pipSize(eur), 0.0001, '5 digits: a pip is 10 points');
assert.equal(pipSize(jpy), 0.01, '3 digits: a pip is 10 points');
assert.equal(pipSize(four), 0.0001, '4 digits: a pip is a point');
assert.equal(pipSize(gold), 0.01, '2 digits: a pip is a point');

// A buy: the stop under the entry, the target above it. A sell: the other way round.
assert.equal(levelAt(1.1, 'buy', 'sl', 20, eur), 1.098);
assert.equal(levelAt(1.1, 'buy', 'tp', 20, eur), 1.102);
assert.equal(levelAt(1.1, 'sell', 'sl', 20, eur), 1.102);
assert.equal(levelAt(1.1, 'sell', 'tp', 20, eur), 1.098);
assert.equal(levelAt(150.0, 'sell', 'tp', 15, jpy), 149.85, 'JPY: 15 pips is 0.15');
assert.equal(levelAt(2000, 'buy', 'sl', 50, gold), 1999.5, 'gold: 50 points');
assert.equal(levelAt(1.1, 'buy', 'sl', 12.5, eur), 1.09875, 'fractions of a pip are kept');

// And back: the distance from the entry, in pips, whichever side.
assert.equal(pipsTo(1.1, 1.098, eur), 20);
assert.equal(pipsTo(1.1, 1.102, eur), 20);
assert.equal(pipsTo(1.1, 1.09875, eur), 12.5);
assert.equal(pipsTo(1.1, 1.1, eur), 0);
console.log('levels: all right');
