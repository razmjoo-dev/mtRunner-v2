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
const bars = Array.from({ length: 300 }, (_, i) => ({ time: 1000 + i * 60000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 9 }));

const indicator = { instanceId: 'box-1', id: 'hboxMTF', descriptor: { name: 'Hoshdar Box MTF', inputs: { InpM5Alert: { default: false }, InpM5AlertText: { default: 'x' } } }, params: { InpM5Alert: false } };
const calls = [];
const chart = {
  getActiveIndicators: () => [indicator],
  getData: () => bars,
  getVisibleTimeRange: () => ({ from: 1, to: 2 }),
  scrollBars: (n) => calls.push(['scrollBars', n]),
  setVisibleRangePreset: (p) => calls.push(['preset', p]),
  setVisibleRange: (a, b) => calls.push(['setVisibleRange', a, b]),
  getDrawings: () => [{ id: 'd1', type: 'trendLine', anchors: [{ time: 1, price: 2 }] }],
  addDrawing: (state) => { calls.push(['addDrawing', state.type]); return 'd2'; },
  removeDrawing: (id) => calls.push(['removeDrawing', id]),
  removeDrawings: (ids) => ids.length,
  getAvailableIndicators: () => [{ id: 'hboxMTF', name: 'Hoshdar Box MTF', inputs: { InpM5Alert: { default: false, label: 'M5' } } }],
  addIndicator: (id, params) => { calls.push(['addIndicator', id, params]); return 'box-2'; },
  removeIndicator: (id) => calls.push(['removeIndicator', id]),
  getIndicatorOutput: () => ({ series: { boxM5: [0, 0, 1, 0] } }),
  createAlert: (req) => { calls.push(['createAlert', req.condition]); return 'al-1'; },
  removeAlert: (id) => calls.push(['removeAlert', id]),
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
const deps = { active: () => widget, symbols: () => ['XAUUSD', 'EURUSD'], timeframes: () => ['1m', '5m', '1h'], indicatorDocs: () => '# docs', draftIndicator: (code) => drafts.push(code) };
const drafts = [];

assert.deepEqual(runTool('chart_state', {}, deps), { symbol: 'XAUUSD', timeframe: '5m', visibleRange: { from: 1, to: 2 }, candles: 300, indicators: [{ instanceId: 'box-1', id: 'hboxMTF', name: 'Hoshdar Box MTF', params: { InpM5Alert: false } }] });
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
// Candles: the newest `count`, or those before a time; never more than 500
assert.equal(runTool('chart_bars', { count: 2 }, deps).bars.length, 2);
assert.equal(runTool('chart_bars', { count: 9999 }, deps).bars.length, 300);
assert.equal(runTool('chart_bars', { count: 500, before: 1000 + 10 * 60000 }, deps).bars.length, 10);
assert.deepEqual(runTool('chart_bars', { count: 1 }, deps).bars[0], [1000 + 299 * 60000, 1, 2, 0.5, 1.5, 9]);
// Moving the chart
runTool('chart_scroll', { bars: -40 }, deps);
assert.deepEqual(calls.at(-1), ['scrollBars', -40]);
assert.throws(() => runTool('chart_set_range', { from: 5, to: 3 }, deps), /later/);
assert.throws(() => runTool('chart_range_preset', { preset: '7D' }, deps), /preset/);
assert.deepEqual(runTool('chart_range_preset', { preset: '1m' }, deps), { preset: '1M' });
assert.deepEqual(calls.at(-1), ['preset', '1M']);
// Drawings
assert.deepEqual(runTool('drawing_add', { type: 'horizontalLine', anchors: '[{"time":1,"price":2}]', color: '#ff0000' }, deps), { id: 'd2' });
assert.throws(() => runTool('drawing_add', { type: 'trendLine', anchors: '[{"time":"x"}]' }, deps), /anchors/);
assert.deepEqual(runTool('drawing_clear', {}, deps), { removed: 1 });
// Indicators and alerts
assert.deepEqual(runTool('indicator_add', { id: 'hboxMTF', params: '{"InpM5Alert":true}' }, deps), { instanceId: 'box-2' });
assert.deepEqual(runTool('indicator_output', { instanceId: 'box-1', last: 2 }, deps).lines.boxM5, [1, 0]);
assert.equal(runTool('alert_create', { condition: 'crossingUp', value: 2000, message: 'up' }, deps).id, 'al-1');
assert.throws(() => runTool('alert_create', { condition: 'bogus', value: 1 }, deps), /condition/);
assert.equal(runTool('indicator_docs', {}, deps), '# docs');
assert.throws(() => runTool('chart_state', {}, { ...deps, active: () => null }), /no chart/);

assert.equal(coerce('12.5'), 12.5);
assert.equal(coerce('false'), false);
assert.equal(coerce('ساعت'), 'ساعت');

// No tool in the list places an order: the trade words are not among the names.
const names = mcpToolList().map((t) => t.name);
assert.ok(!names.some((n) => /order|trade|buy|sell|close|position/.test(n)), `no trading tool: ${names}`);
assert.ok(mcpToolList().every((t) => t.inputSchema.type === 'object' && typeof t.annotations.readOnlyHint === 'boolean'));
assert.deepEqual(runTool('indicator_draft', { code: 'defineIndicator({})' }, deps).status, 'opened');
assert.deepEqual(drafts, ['defineIndicator({})']);
assert.throws(() => runTool('indicator_draft', { code: '  ' }, deps));
console.log('mcp: all right');
