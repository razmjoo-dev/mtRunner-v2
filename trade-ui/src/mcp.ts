/**
 * The chart's tools for an assistant that connects over MCP (the phone's loopback server, Kotlin side).
 * They read the chart and change what it shows: a symbol, a timeframe, an indicator's inputs. Nothing
 * here places, changes or closes an order: trading is not reachable from the MCP at all.
 */
import type { ChartWidget } from '@tradecanvas/chart/widget';

export interface McpDeps {
  /** The chart the user is looking at. */
  active(): ChartWidget | null;
  /** The symbols the chart may show. */
  symbols(): readonly string[];
  /** The timeframes a chart may show. */
  timeframes(): readonly string[];
  /** The guide for writing an indicator (WRITING-INDICATORS.md). */
  indicatorDocs(): string;
  /** Opens the indicator editor with the code, for the user to review and run. Runs nothing itself. */
  draftIndicator(code: string): void;
}

export interface McpTool {
  name: string;
  description: string;
  readOnly: boolean;
  properties: Record<string, { type: 'string' | 'number' | 'boolean'; description: string }>;
  required: string[];
}

const PROP = (type: 'string' | 'number' | 'boolean', description: string) => ({ type, description });
const NONE = {};

export const MCP_TOOLS: readonly McpTool[] = [
  // the chart on screen
  { name: 'chart_state', description: 'The chart on screen: its symbol, timeframe, whether it shows saved data offline, its visible time range, and its indicators with their inputs.', readOnly: true, properties: NONE, required: [] },
  { name: 'chart_bars', description: 'Candles of the chart, oldest first: [time ms, open, high, low, close, volume]. Ask for `before` (ms) to read further back. At most 500 at a time.', readOnly: true, properties: { count: PROP('number', 'How many candles, 1 to 500 (default 100)'), before: PROP('number', 'Only candles before this time, ms (optional)') }, required: [] },
  { name: 'chart_scroll', description: 'Scroll the chart by a number of candles: later for a positive count, earlier (back into history) for a negative one.', readOnly: false, properties: { bars: PROP('number', 'Candles, -5000 to 5000') }, required: ['bars'] },
  { name: 'chart_scroll_end', description: 'Scroll to the newest candle.', readOnly: false, properties: NONE, required: [] },
  { name: 'chart_go_to', description: 'Centre the chart on a time (ms).', readOnly: false, properties: { time: PROP('number', 'Time, ms since the epoch') }, required: ['time'] },
  { name: 'chart_set_range', description: 'Show the candles between two times (ms), edge to edge.', readOnly: false, properties: { from: PROP('number', 'Start, ms'), to: PROP('number', 'End, ms') }, required: ['from', 'to'] },
  { name: 'chart_range_preset', description: 'Show a standard span that ends at the last candle.', readOnly: false, properties: { preset: PROP('string', '1D, 5D, 1M, 3M, 6M, YTD, 1Y, 5Y or All') }, required: ['preset'] },
  { name: 'chart_zoom', description: 'Zoom the chart in or out one step.', readOnly: false, properties: { direction: PROP('string', 'in or out') }, required: ['direction'] },
  { name: 'chart_fit', description: 'Fit all the loaded candles on the screen.', readOnly: false, properties: NONE, required: [] },
  { name: 'set_symbol', description: 'Show another symbol on the active chart. The symbol must be one the app knows.', readOnly: false, properties: { symbol: PROP('string', 'For example XAUUSD or EURUSD') }, required: ['symbol'] },
  { name: 'set_timeframe', description: 'Show another timeframe on the active chart.', readOnly: false, properties: { timeframe: PROP('string', 'For example 1m, 5m, 1h or 1d') }, required: ['timeframe'] },
  // drawings
  { name: 'drawing_list', description: 'The drawings on the chart: id, type, anchors (time, price) and style.', readOnly: true, properties: NONE, required: [] },
  { name: 'drawing_add', description: 'Draw on the chart: a trend line, a horizontal line, a rectangle, a Fibonacci retracement and every other drawing tool (type names as drawing_list shows them). Anchors are times (ms) and prices.', readOnly: false, properties: { type: PROP('string', 'For example trendLine, horizontalLine, rectangle, fibRetracement'), anchors: PROP('string', 'JSON array of {"time": ms, "price": number}'), color: PROP('string', 'Colour, #rrggbb (optional)') }, required: ['type', 'anchors'] },
  { name: 'drawing_remove', description: 'Remove one drawing by its id.', readOnly: false, properties: { id: PROP('string', 'The drawing id from drawing_list') }, required: ['id'] },
  { name: 'drawing_clear', description: 'Remove every drawing on the chart.', readOnly: false, properties: NONE, required: [] },
  // indicators
  { name: 'indicator_catalog', description: 'Every indicator that can be added: its id, name and inputs with their defaults. Custom ones (for example hboxMTF) are in it too.', readOnly: true, properties: NONE, required: [] },
  { name: 'indicator_draft', description: 'Open the indicator editor on the phone with this JavaScript code, as a draft. It is not run or saved: the user reviews it and taps «ذخیره و اجرا» to put it on the chart. Follow indicator_docs when writing it.', readOnly: false, properties: { code: PROP('string', 'The complete indicator source, with one defineIndicator(...) call') }, required: ['code'] },
  { name: 'indicator_add', description: 'Add an indicator to the chart by its id, with optional inputs. Returns its instance id.', readOnly: false, properties: { id: PROP('string', 'The indicator id from indicator_catalog'), params: PROP('string', 'JSON object of inputs (optional)') }, required: ['id'] },
  { name: 'indicator_remove', description: 'Remove an indicator from the chart.', readOnly: false, properties: { instanceId: PROP('string', 'The instance id from chart_state') }, required: ['instanceId'] },
  { name: 'indicator_output', description: 'The last values of an indicator on the chart: each line, for the last N candles.', readOnly: true, properties: { instanceId: PROP('string', 'The instance id from chart_state'), last: PROP('number', 'How many candles from the end, 1 to 500 (default 50)') }, required: ['instanceId'] },
  { name: 'set_indicator_input', description: 'Change one input of an indicator on the chart (for example the box alert of a timeframe, its text, or a number).', readOnly: false, properties: { instanceId: PROP('string', 'The indicator instance from chart_state'), name: PROP('string', 'The input name, for example InpM5Alert'), value: PROP('string', 'The value: a number, true/false, or text (as text)') }, required: ['instanceId', 'name', 'value'] },
  // alerts
  { name: 'list_alerts', description: 'The alerts set on the active chart, with their messages.', readOnly: true, properties: NONE, required: [] },
  { name: 'alert_create', description: 'Set an alert: on the price (condition with a value) or on a moment an indicator says (instanceId and the condition key). Fires every time, with the message.', readOnly: false, properties: { instanceId: PROP('string', 'An indicator instance: the alert is on its moment (optional)'), condition: PROP('string', 'For a price: crossingUp, crossingDown or crossing. For an indicator moment: its condition key'), value: PROP('number', 'The price, for a price alert'), message: PROP('string', 'The text the notification shows') }, required: ['condition'] },
  { name: 'alert_remove', description: 'Remove one alert by its id.', readOnly: false, properties: { id: PROP('string', 'The alert id from list_alerts') }, required: ['id'] },
  // knowledge
  { name: 'indicator_docs', description: 'How to write an indicator for this app (defineIndicator, inputs, plots, calculate, alerts, drawings): the full guide.', readOnly: true, properties: NONE, required: [] },
];

/** The tools as MCP lists them (`tools/list`): name, text, the input's schema and whether they only read. */
export function mcpToolList() {
  return MCP_TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: { type: 'object', properties: tool.properties, required: tool.required },
    annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false },
  }));
}

type Args = Record<string, unknown>;

function text(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${key}: text is needed`);
  return value.trim();
}

function chart(deps: McpDeps) {
  const widget = deps.active();
  if (!widget) throw new Error('no chart is on the screen');
  return widget;
}

function indicators(widget: ChartWidget) {
  return widget.getChart().getActiveIndicators().map((indicator) => ({
    instanceId: indicator.instanceId,
    id: indicator.id,
    name: indicator.descriptor.name,
    params: indicator.params,
  }));
}

const PRESETS = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'All'] as const;

function number(args: Args, key: string, fallback?: number): number {
  const value = args[key];
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key}: a number is needed`);
  return value;
}

function json<T>(args: Args, key: string): T {
  const value = args[key];
  if (typeof value !== 'string') throw new Error(`${key}: a JSON text is needed`);
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Error(`${key}: not valid JSON`);
  }
}

/** Runs one tool by its name. Throws with the reason when it cannot. */
export function runTool(name: string, args: Args, deps: McpDeps): unknown {
  // Drawings, indicators and alerts are the chart's own: the docs need no chart.
  if (name === 'indicator_docs') return deps.indicatorDocs();
  if (name === 'indicator_draft') {
    const code = text(args, 'code');
    if (!code.trim()) throw new Error('code is empty');
    deps.draftIndicator(code);
    return { status: 'opened', note: 'The user must review the code on the phone and tap «ذخیره و اجرا» to run it.' };
  }
  const widget = chart(deps);
  const c = widget.getChart() as any;
  switch (name) {
    case 'chart_state': {
      return { symbol: widget.getSymbol(), timeframe: widget.getTimeframe(), visibleRange: c.getVisibleTimeRange(), candles: c.getData().length, indicators: indicators(widget) };
    }
    case 'chart_bars': {
      const count = Math.min(500, Math.max(1, Math.floor(number(args, 'count', 100))));
      const data = c.getData() as { time: number; open: number; high: number; low: number; close: number; volume: number }[];
      const before = args.before === undefined ? Infinity : number(args, 'before');
      const upTo = data.filter((bar) => bar.time < before);
      const rows = upTo.slice(-count).map((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume]);
      return { timeframe: widget.getTimeframe(), format: '[time ms, open, high, low, close, volume]', bars: rows };
    }
    case 'chart_scroll': {
      const bars = Math.max(-5000, Math.min(5000, Math.round(number(args, 'bars'))));
      c.scrollBars(bars);
      return { bars };
    }
    case 'chart_scroll_end': {
      c.scrollToEnd();
      return { ok: true };
    }
    case 'chart_go_to': {
      return { index: c.goToTime(number(args, 'time')) };
    }
    case 'chart_set_range': {
      const from = number(args, 'from');
      const to = number(args, 'to');
      if (to <= from) throw new Error('to must be later than from');
      c.setVisibleRange(from, to);
      return { from, to };
    }
    case 'chart_range_preset': {
      const preset = text(args, 'preset').toUpperCase();
      const known = PRESETS.find((p) => p.toUpperCase() === preset);
      if (!known) throw new Error(`preset: ${PRESETS.join(', ')}`);
      c.setVisibleRangePreset(known);
      return { preset: known };
    }
    case 'chart_zoom': {
      const direction = text(args, 'direction');
      if (direction !== 'in' && direction !== 'out') throw new Error('direction: in or out');
      if (direction === 'in') c.zoomIn();
      else c.zoomOut();
      return { direction };
    }
    case 'chart_fit': {
      c.fitContent();
      return { ok: true };
    }
    case 'list_alerts': {
      return c.getAlerts().map((alert: any) => ({ id: alert.id, message: alert.message ?? '', label: alert.label ?? '', triggered: alert.triggered }));
    }
    case 'alert_create': {
      const condition = text(args, 'condition');
      const message = typeof args.message === 'string' ? args.message : undefined;
      const instanceId = typeof args.instanceId === 'string' && args.instanceId ? args.instanceId : undefined;
      let id: string | null;
      if (instanceId) {
        id = c.createAlert({ on: { indicator: instanceId, condition }, trigger: 'everyTime', message });
      } else {
        const value = number(args, 'value');
        const allowed = ['crossingUp', 'crossingDown', 'crossing'];
        if (!allowed.includes(condition)) throw new Error(`condition: ${allowed.join(', ')}`);
        id = c.createAlert({ condition, value, trigger: 'everyTime', message });
      }
      if (!id) throw new Error('alerts are off on this chart');
      return { id };
    }
    case 'alert_remove': {
      const id = text(args, 'id');
      c.removeAlert(id);
      return { id };
    }
    case 'set_symbol': {
      const symbol = text(args, 'symbol');
      if (!deps.symbols().includes(symbol)) throw new Error(`${symbol} is not a symbol of the app`);
      void widget.setSymbol(symbol);
      return { symbol };
    }
    case 'set_timeframe': {
      const timeframe = text(args, 'timeframe');
      if (!deps.timeframes().includes(timeframe)) throw new Error(`${timeframe} is not a timeframe of the chart (${deps.timeframes().join(', ')})`);
      void widget.setTimeframe(timeframe as Parameters<ChartWidget['setTimeframe']>[0]);
      return { timeframe };
    }
    case 'drawing_list': {
      return (c.getDrawings() as any[]).map((d) => ({ id: d.id, type: d.type, anchors: d.anchors, style: d.style, locked: d.locked, visible: d.visible }));
    }
    case 'drawing_add': {
      const type = text(args, 'type');
      const anchors = json<{ time: number; price: number }[]>(args, 'anchors');
      if (!Array.isArray(anchors) || anchors.length === 0 || anchors.some((a) => typeof a?.time !== 'number' || typeof a?.price !== 'number')) throw new Error('anchors: [{"time": ms, "price": number}, ...]');
      const color = typeof args.color === 'string' && /^#[0-9a-f]{6}$/i.test(args.color) ? args.color : undefined;
      const id = c.addDrawing({ type, anchors, ...(color ? { style: { color } } : {}) });
      return { id: typeof id === 'string' ? id : null };
    }
    case 'drawing_remove': {
      const id = text(args, 'id');
      c.removeDrawing(id);
      return { id };
    }
    case 'drawing_clear': {
      const ids = (c.getDrawings() as { id: string }[]).map((d) => d.id);
      return { removed: c.removeDrawings(ids) };
    }
    case 'indicator_catalog': {
      return (c.getAvailableIndicators() as any[]).map((d) => ({
        id: d.id,
        name: d.name,
        shortName: d.shortName ?? '',
        inputs: Object.fromEntries(Object.entries(d.inputs ?? {}).map(([key, spec]: [string, any]) => [key, { default: spec?.default, label: spec?.label ?? '' }])),
      }));
    }
    case 'indicator_add': {
      const id = text(args, 'id');
      const params = args.params === undefined ? undefined : json<Record<string, unknown>>(args, 'params');
      const instanceId = c.addIndicator(id, params);
      if (!instanceId) throw new Error(`${id} could not be added`);
      return { instanceId };
    }
    case 'indicator_remove': {
      const instanceId = text(args, 'instanceId');
      c.removeIndicator(instanceId);
      return { instanceId };
    }
    case 'indicator_output': {
      const instanceId = text(args, 'instanceId');
      const last = Math.min(500, Math.max(1, Math.floor(number(args, 'last', 50))));
      const out = c.getIndicatorOutput(instanceId) as { series?: Record<string, unknown[]> } | null;
      if (!out) throw new Error(`no output for ${instanceId}`);
      const series = out.series ?? {};
      return { instanceId, lines: Object.fromEntries(Object.entries(series).map(([key, values]) => [key, values.slice(-last)])) };
    }
    case 'set_indicator_input': {
      const instanceId = text(args, 'instanceId');
      const name = text(args, 'name');
      const found = c.getActiveIndicators().find((indicator: any) => indicator.instanceId === instanceId);
      if (!found) throw new Error(`no indicator ${instanceId} on the chart`);
      if (!Object.prototype.hasOwnProperty.call(found.descriptor.inputs ?? {}, name)) throw new Error(`${name} is not an input of ${found.descriptor.name}`);
      const raw = args.value;
      const value = typeof raw === 'string' ? coerce(raw) : raw;
      if (typeof value !== 'number' && typeof value !== 'boolean' && typeof value !== 'string') throw new Error('value: a number, true/false or text is needed');
      c.updateIndicator(instanceId, { [name]: value });
      return { instanceId, name, value };
    }
    default:
      throw new Error(`no tool ${name}`);
  }
}

/** A text value as the input takes it: true/false, then a number when it is one, else the text itself. */
export function coerce(raw: string): string | number | boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  const number = Number(raw);
  return raw.trim() !== '' && Number.isFinite(number) ? number : raw;
}
