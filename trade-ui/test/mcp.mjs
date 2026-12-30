// The chart's MCP tools on a fake chart: they read, they change what the user chose, and they never trade. node test/mcp.mjs
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
const out = join(dir, 'mcp.mjs');
buildSync({ entryPoints: [new URL('../src/mcp.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'warning' });
const { runTool, mcpToolList, coerce } = await import(out);

const indicator = { instanceId: 'box-1', id: 'hboxMTF', descriptor: { name: 'Hoshdar Box MTF', inputs: { InpM5Alert: { default: false }, InpM5AlertText: { default: 'x' } } }, params: { InpM5Alert: false } };
const calls = [];
const chart = {
  getActiveIndicators: () => [indicator],
  getAlerts: () => [{ id: 'a1', message: 'M5: hi', label: 'هشدارباکس M5', triggered: false }],
  updateIndicator: (id, params) => calls.push(['updateIndicator', id, params]),
};
const widget = {
  getSymbol: () => 'XAUUSD',
  getTimeframe: () => '5m',
  getChart: () => chart,
  setSymbol: async (s) => calls.push(['setSymbol', s]),
  setTimeframe: async (t) => calls.push(['setTimeframe', t]),
};
const deps = { active: () => widget, symbols: () => ['XAUUSD', 'EURUSD'], timeframes: () => ['1m', '5m', '1h'] };

assert.deepEqual(runTool('chart_state', {}, deps), { symbol: 'XAUUSD', timeframe: '5m', indicators: [{ instanceId: 'box-1', id: 'hboxMTF', name: 'Hoshdar Box MTF', params: { InpM5Alert: false } }] });
assert.equal(runTool('list_alerts', {}, deps)[0].message, 'M5: hi');
assert.deepEqual(runTool('set_symbol', { symbol: 'EURUSD' }, deps), { symbol: 'EURUSD' });
assert.throws(() => runTool('set_symbol', { symbol: 'BTCUSD' }, deps), /not a symbol/);
assert.throws(() => runTool('set_timeframe', { timeframe: '2m' }, deps), /not a timeframe/);
assert.deepEqual(runTool('set_timeframe', { timeframe: '1h' }, deps), { timeframe: '1h' });
runTool('set_indicator_input', { instanceId: 'box-1', name: 'InpM5Alert', value: 'true' }, deps);
assert.deepEqual(calls.at(-1), ['updateIndicator', 'box-1', { InpM5Alert: true }]);
runTool('set_indicator_input', { instanceId: 'box-1', name: 'InpM5AlertText', value: 'باکس جدید' }, deps);
assert.deepEqual(calls.at(-1), ['updateIndicator', 'box-1', { InpM5AlertText: 'باکس جدید' }]);
assert.throws(() => runTool('set_indicator_input', { instanceId: 'box-1', name: 'Nope', value: '1' }, deps), /not an input/);
assert.throws(() => runTool('set_indicator_input', { instanceId: 'x', name: 'InpM5Alert', value: '1' }, deps), /no indicator/);
assert.throws(() => runTool('set_symbol', {}, deps), /symbol: text is needed/);
assert.throws(() => runTool('place_order', {}, deps), /no tool/);
assert.throws(() => runTool('chart_state', {}, { ...deps, active: () => null }), /no chart/);

assert.equal(coerce('12.5'), 12.5);
assert.equal(coerce('false'), false);
assert.equal(coerce('ساعت'), 'ساعت');

// No tool in the list places an order: the trade words are not among the names.
const names = mcpToolList().map((t) => t.name);
assert.ok(!names.some((n) => /order|trade|buy|sell|close|position/.test(n)), `no trading tool: ${names}`);
assert.ok(mcpToolList().every((t) => t.inputSchema.type === 'object' && typeof t.annotations.readOnlyHint === 'boolean'));
console.log('mcp: all right');
