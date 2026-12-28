// ta.custom: one indicator reads another's lines and declared range, inside the worker. node test/custom.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The worker bundled once, the way the page gets it; each indicator gets a worker of its own, as in the app.
const dir = mkdtempSync(join(tmpdir(), 'worker-'));
const out = join(dir, 'worker.js');
buildSync({ entryPoints: [new URL('../src/indicators/worker.ts', import.meta.url).pathname], bundle: true, format: 'iife', platform: 'browser', outfile: out, logLevel: 'warning' });
const bundle = readFileSync(out, 'utf8');

const OSC = `defineIndicator({ id: 'osc', name: 'Osc', placement: 'panel', range: [0, 100],
  inputs: { period: { default: 5, kind: 'int' } },
  plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, inputs }) { return { k: Array.from(bars.close, (c) => ((c * inputs.period) % 100)) }; } });`;
const READER = `defineIndicator({ id: 'reader', name: 'Reader', placement: 'panel',
  plots: [{ key: 'seen', title: 'Seen', kind: 'line', color: '#ffffff' }],
  calculate({ bars, ta }) { const r = ta.custom('osc', { period: 9 }); return { seen: r.lines.k, low: bars.close.map(() => r.range[0]), high: bars.close.map(() => r.range[1]) }; } });`;
const READ_DEFAULT = `defineIndicator({ id: 'readDefault', name: 'Read default', placement: 'panel',
  plots: [{ key: 'seen', title: 'Seen', kind: 'line', color: '#ffffff' }],
  calculate({ ta }) { return { seen: ta.custom('osc').lines.k }; } });`;
const LOOP = `defineIndicator({ id: 'loop', name: 'Loop', placement: 'panel', plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, ta }) { ta.custom('loop'); return { k: bars.close }; } });`;
const PING = `defineIndicator({ id: 'ping', name: 'Ping', placement: 'panel', plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, ta }) { ta.custom('pong'); return { k: bars.close }; } });`;
const PONG = `defineIndicator({ id: 'pong', name: 'Pong', placement: 'panel', plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, ta }) { ta.custom('ping'); return { k: bars.close }; } });`;
const GHOST = `defineIndicator({ id: 'ghostReader', name: 'Ghost', placement: 'panel', plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, ta }) { ta.custom('ghost'); return { k: bars.close }; } });`;
const BAD_RANGE = `defineIndicator({ id: 'badRange', name: 'Bad', placement: 'panel', range: [100, 0],
  plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars }) { return { k: bars.close }; } });`;
const HOURLY = `defineIndicator({ id: 'hourly', name: 'Hourly', placement: 'panel', timeframes: ['1h'],
  calculate({ mtf }) { return { k: mtf['1h'].close }; } });`;
const NEEDS_HOURLY = `defineIndicator({ id: 'needsHourly', name: 'Needs', placement: 'panel', plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, ta }) { ta.custom('hourly'); return { k: bars.close }; } });`;

const LIBRARY = { osc: OSC, reader: READER, readDefault: READ_DEFAULT, loop: LOOP, ping: PING, pong: PONG, ghostReader: GHOST, badRange: BAD_RANGE, hourly: HOURLY, needsHourly: NEEDS_HOURLY };

/** A worker with its own scope, loaded with `id`'s code and given the library, as the page does. */
function worker(id, code) {
  const posted = [];
  const scope = { postMessage: (m) => posted.push(m), onmessage: null };
  globalThis.self = scope;
  new Function(bundle)();
  const send = (message) => { posted.length = 0; scope.onmessage({ data: message }); return [...posted]; };
  const loaded = send({ type: 'load', id, code, libraries: {} });
  send({ type: 'library', sources: LIBRARY });
  return { send, loaded };
}

const N = 40;
const start = Date.parse('2026-12-01T00:00:00Z');
const close = Array.from({ length: N }, (_, i) => 4000 + i * 1.3);
const bars = { length: N, time: Float64Array.from({ length: N }, (_, i) => start + i * 300000), open: Float64Array.from(close), high: Float64Array.from(close, (c) => c + 1), low: Float64Array.from(close, (c) => c - 1), close: Float64Array.from(close), volume: new Float64Array(N).fill(1) };
const chart = { timeframe: '5m', period: 300000, symbol: 'XAU', point: 0.01 };
const run = (w, params = {}) => {
  const [result] = w.send({ type: 'run', id: 1, params, bars, mtf: {}, chart });
  return result;
};
const arr = (x) => Array.from(x);

// Loads: a declared range becomes the chart's fixed scale; a wrong one is refused.
const osc = worker('osc', OSC);
assert.deepEqual(osc.loaded[0].descriptor.scale, { min: 0, max: 100 }, 'the declared range is the pane scale');
assert.equal(worker('reader', READER).loaded[0].type, 'loaded');
const bad = worker('badRange', BAD_RANGE).loaded[0];
assert.equal(bad.type, 'failed');
assert.match(bad.message, /range: \[min, max\]/);

// The reader gets the other's lines, computed with the inputs it gave, and the other's range.
const reader = worker('reader', READER);
const seen = run(reader);
assert.equal(seen.type, 'result', JSON.stringify(seen));
const direct = run(worker('osc', OSC), { period: 9 });
assert.deepEqual(arr(seen.lines.seen), arr(direct.lines.k), 'the lines are the other indicator\'s, with its inputs');
assert.ok(arr(seen.lines.low).every((v) => v === 0) && arr(seen.lines.high).every((v) => v === 100), 'the range comes with the lines');

// No inputs given: its own defaults (period 5).
const withDefault = run(worker('readDefault', READ_DEFAULT));
assert.deepEqual(arr(withDefault.lines.seen), arr(run(worker('osc', OSC)).lines.k), 'defaults when no inputs are given');

// Loops and mistakes are refused with a reason, not run forever.
const loop = run(worker('loop', LOOP));
assert.equal(loop.type, 'failed');
assert.match(loop.message, /leads back to itself/);
const cycle = run(worker('ping', PING));
assert.equal(cycle.type, 'failed');
assert.match(cycle.message, /ping → pong → ping|leads back to itself/);
const ghost = run(worker('ghostReader', GHOST));
assert.equal(ghost.type, 'failed');
assert.match(ghost.message, /no indicator "ghost"/);
const timeframe = run(worker('needsHourly', NEEDS_HOURLY));
assert.equal(timeframe.type, 'failed');
assert.match(timeframe.message, /reads 1h/);

process.stdout.write('custom: all right\n');
