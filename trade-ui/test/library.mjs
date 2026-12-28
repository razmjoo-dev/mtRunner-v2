// lib(name): the shared libraries an indicator reads, and the rules around them, in the worker. node test/library.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'lib-'));
const out = join(dir, 'worker.js');
buildSync({ entryPoints: [new URL('../src/indicators/worker.ts', import.meta.url).pathname], bundle: true, format: 'iife', platform: 'browser', outfile: out, logLevel: 'warning' });
const bundle = readFileSync(out, 'utf8');

const MATH = `defineLibrary({ name: 'math', exports: { add: (a, b) => a + b, twice: (x) => x * 2 } });`;
const LOOP_A = `const b = lib('loopB'); defineLibrary({ name: 'loopA', exports: { a: () => b } });`;
const LOOP_B = `const a = lib('loopA'); defineLibrary({ name: 'loopB', exports: { b: () => a } });`;
const NO_DEFINE = `const x = 1;`;
const TWICE = `defineLibrary({ exports: { a: 1 } }); defineLibrary({ exports: { b: 2 } });`;
const SHIPPED = { math: MATH, loopA: LOOP_A, loopB: LOOP_B, noDefine: NO_DEFINE, twice: TWICE };

/** A worker with its own scope, as the page makes one per indicator; `libraries` is what the app sends with the load. */
function worker(code, libraries = SHIPPED) {
  const posted = [];
  const scope = { postMessage: (m) => posted.push(m), onmessage: null };
  globalThis.self = scope;
  new Function(bundle)();
  const send = (message) => { posted.length = 0; scope.onmessage({ data: message }); return [...posted]; };
  const loaded = send({ type: 'load', id: 'probe', code, libraries })[0];
  return { loaded, send };
}
const bars = { length: 3, time: Float64Array.from([1, 2, 3], (v) => v * 60000), open: Float64Array.from([1, 2, 3]), high: Float64Array.from([1, 2, 3]), low: Float64Array.from([1, 2, 3]), close: Float64Array.from([1, 2, 3]), volume: new Float64Array(3) };
const chart = { timeframe: '1m', period: 60000, symbol: 'X', point: 0.01 };
const run = (w) => w.send({ type: 'run', id: 1, params: {}, bars, mtf: {}, chart })[0];
const indicator = (body, top = '') => `${top}defineIndicator({ id: 'probe', name: 'Probe', placement: 'panel', plots: [{ key: 'k', title: 'K', kind: 'line', color: '#ffffff' }],
  calculate({ bars, inputs, ta, mtf, chart }) { ${body} } });`;

// 1) The library's functions, at load and in calculate.
{
  const w = worker(indicator('return { k: bars.close.map((c) => add(c, 1)) };', `const { add } = lib('math');\n`));
  assert.equal(w.loaded.type, 'loaded', JSON.stringify(w.loaded));
  const r = run(w);
  assert.equal(r.type, 'result', JSON.stringify(r));
  assert.deepEqual(Array.from(r.lines.k), [2, 3, 4]);
}
{
  const w = worker(indicator('return { k: bars.close.map((c) => lib("math").twice(c)) };'));
  assert.equal(w.loaded.type, 'loaded', JSON.stringify(w.loaded));
  assert.deepEqual(Array.from(run(w).lines.k), [2, 4, 6]);
}

// 2) A library shared by two indicators runs once per worker; the same object comes back.
{
  const w = worker(indicator('return { k: bars.close.map(() => (lib("math") === lib("math") ? 1 : 0)) };'));
  assert.deepEqual(Array.from(run(w).lines.k), [1, 1, 1]);
}

// 3) A name the indicator declares is its own: `lib` as a variable does not clash with the function.
{
  const w = worker(indicator('const lib = 5; return { k: bars.close.map(() => lib) };'));
  assert.equal(w.loaded.type, 'loaded', JSON.stringify(w.loaded));
  assert.deepEqual(Array.from(run(w).lines.k), [5, 5, 5]);
}

// 4) What is not there, or does not work, says so.
{
  const w = worker(indicator('return { k: bars.close };', `lib('nope');\n`));
  assert.equal(w.loaded.type, 'failed');
  assert.match(w.loaded.message, /there is no library "nope"/);
}
{
  const w = worker(indicator('return { k: bars.close };', `lib('loopA');\n`));
  assert.equal(w.loaded.type, 'failed');
  assert.match(w.loaded.message, /leads back to itself/);
}
{
  const w = worker(indicator('return { k: bars.close };', `lib('noDefine');\n`));
  assert.equal(w.loaded.type, 'failed');
  assert.match(w.loaded.message, /never called defineLibrary/);
}
{
  const w = worker(indicator('return { k: bars.close };', `lib('twice');\n`));
  assert.equal(w.loaded.type, 'failed');
  assert.match(w.loaded.message, /defineLibrary\(\) was called twice/);
}
{
  const w = worker(indicator('return { k: bars.close };', `lib(42);\n`));
  assert.equal(w.loaded.type, 'failed');
  assert.match(w.loaded.message, /the name is the text of a library/);
}
{
  // A library cannot define an indicator: that is not in its scope, so it fails.
  const w = worker(indicator('return { k: bars.close };', `lib('indicatorish');\n`), { indicatorish: `defineIndicator({ id: 'x', name: 'x', calculate() { return {}; } });` });
  assert.equal(w.loaded.type, 'failed');
  assert.match(w.loaded.message, /defineIndicator is not defined/);
}

process.stdout.write('library: all right\n');
