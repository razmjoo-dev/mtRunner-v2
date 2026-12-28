// Every indicator and library the app ships loads in the worker, with the libraries the app sends. node test/shipped.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'shipped-'));
const out = join(dir, 'worker.js');
buildSync({ entryPoints: [new URL('../src/indicators/worker.ts', import.meta.url).pathname], bundle: true, format: 'iife', platform: 'browser', outfile: out, logLevel: 'warning' });
const bundle = readFileSync(out, 'utf8');

// The same folders the app reads (src/builtin/index.ts): a file in each is one shipped indicator or library.
const folder = (name) => new URL(`../src/builtin/${name}/`, import.meta.url);
const files = (name) => readdirSync(folder(name)).filter((f) => f.endsWith('.js')).sort();
const libraries = Object.fromEntries(files('libraries').map((f) => [f.replace(/\.js$/, ''), readFileSync(new URL(f, folder('libraries')), 'utf8')]));
const indicators = files('indicators').map((f) => ({ id: `builtin:${f.replace(/\.js$/, '')}`, code: readFileSync(new URL(f, folder('indicators')), 'utf8') }));
assert.ok(indicators.length >= 3, 'the app ships its indicators');
assert.ok(Object.keys(libraries).includes('backtest'), 'the app ships the backtest library');

function worker(id, code) {
  const posted = [];
  const scope = { postMessage: (m) => posted.push(m), onmessage: null };
  globalThis.self = scope;
  new Function(bundle)();
  const send = (message) => { posted.length = 0; scope.onmessage({ data: message }); return [...posted]; };
  return send({ type: 'load', id, code, libraries })[0];
}

const seen = new Map();
for (const { id, code } of indicators) {
  const loaded = worker(id, code);
  assert.equal(loaded.type, 'loaded', `${id}: ${JSON.stringify(loaded)}`);
  assert.ok(loaded.descriptor?.name, `${id} has a name`);
  // An id the code defines is what `ta.custom` finds it by: it must be unique among the shipped ones.
  const defined = /id:\s*'([^']+)'/.exec(code)?.[1];
  assert.ok(defined, `${id} defines an id`);
  assert.equal(seen.has(defined), false, `two shipped indicators share the id "${defined}"`);
  seen.set(defined, id);
}

for (const name of Object.keys(libraries)) {
  // A library is read by an indicator with lib(): it loads through one.
  const probe = `defineIndicator({ id: 'probe_${name}', name: 'Probe', placement: 'panel', plots: [], calculate() { lib('${name}'); return {}; } });`;
  const loaded = worker(`probe_${name}`, probe);
  assert.equal(loaded.type, 'loaded', `library ${name}: ${JSON.stringify(loaded)}`);
}

process.stdout.write(`shipped: ${indicators.length} indicators and ${Object.keys(libraries).length} library all load\n`);
