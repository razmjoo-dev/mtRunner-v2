// The box alerts in a replay: told once per bar their box is made on, as the replay reaches it; a jump starts again. node test/replayAlerts.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'replay-'));
const out = join(dir, 'replayAlerts.mjs');
buildSync({ entryPoints: [new URL('../src/replayAlerts.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { ReplayBoxAlerts, flagUp } = await import(out);

assert.equal(flagUp({ boxM1: 1 }, 'boxM1'), true);
assert.equal(flagUp({ boxM1: 0 }, 'boxM1'), false);
assert.equal(flagUp({ boxM1: null }, 'boxM1'), false);
assert.equal(flagUp(null, 'boxM1'), false);

const M1 = { id: 'a|boxM1', flagged: true };
const quiet = { id: 'a|boxM1', flagged: false };
const step = (time, cause = 'play') => ({ barIndex: time, time, cause });

const r = new ReplayBoxAlerts();
assert.deepEqual(r.due(step(10), [quiet]), [], 'no flag, no alert');
assert.deepEqual(r.due(step(11), [M1]), ['a|boxM1'], 'a flag on the bar the replay shows is told');
assert.deepEqual(r.due(step(11), [M1]), [], 'the same bar is not told twice (pause, resume, series carry over)');
assert.deepEqual(r.due(step(11, 'series'), [M1]), [], 'a carry-over of the same bar is not told again');
assert.deepEqual(r.due(step(12), [quiet]), [], 'a bar without a box tells nothing');
assert.deepEqual(r.due(step(13), [M1]), ['a|boxM1'], 'the next box is told');

assert.deepEqual(r.due(step(13, 'seek'), [M1]), [], 'a jump onto a box tells nothing');
assert.deepEqual(r.due(step(13), [M1]), ['a|boxM1'], 'after a jump the bar is told again when the replay plays onto it');

r.reset();
assert.deepEqual(r.due(step(13), [M1]), ['a|boxM1'], 'after a stop the same bar is told again in the next replay');

const two = r.due(step(20), [M1, { id: 'a|boxM5', flagged: true }]);
assert.deepEqual(two, ['a|boxM1', 'a|boxM5'], 'several timeframes on one bar are each told');
console.log('replayAlerts: ok');
