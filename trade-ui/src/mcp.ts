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
}

export interface McpTool {
  name: string;
  description: string;
  readOnly: boolean;
  properties: Record<string, { type: 'string' | 'number' | 'boolean'; description: string }>;
  required: string[];
}

export const MCP_TOOLS: readonly McpTool[] = [
  { name: 'chart_state', description: 'The chart on screen: its symbol, timeframe, whether it shows saved data offline, and its indicators with their inputs.', readOnly: true, properties: {}, required: [] },
  { name: 'set_symbol', description: 'Show another symbol on the active chart. The symbol must be one the app knows.', readOnly: false, properties: { symbol: { type: 'string', description: 'For example XAUUSD or EURUSD' } }, required: ['symbol'] },
  { name: 'set_timeframe', description: 'Show another timeframe on the active chart.', readOnly: false, properties: { timeframe: { type: 'string', description: 'For example 1m, 5m, 1h or 1d' } }, required: ['timeframe'] },
  { name: 'set_indicator_input', description: 'Change one input of an indicator on the chart (for example the box alert of a timeframe, its text, or a number).', readOnly: false, properties: { instanceId: { type: 'string', description: 'The indicator instance from chart_state' }, name: { type: 'string', description: 'The input name, for example InpM5Alert' }, value: { type: 'string', description: 'The value: a number, true/false, or text (as text)' } }, required: ['instanceId', 'name', 'value'] },
  { name: 'list_alerts', description: 'The alerts set on the active chart, with their messages.', readOnly: true, properties: {}, required: [] },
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

/** Runs one tool by its name. Throws with the reason when it cannot. */
export function runTool(name: string, args: Args, deps: McpDeps): unknown {
  switch (name) {
    case 'chart_state': {
      const widget = chart(deps);
      return { symbol: widget.getSymbol(), timeframe: widget.getTimeframe(), indicators: indicators(widget) };
    }
    case 'list_alerts': {
      const widget = chart(deps);
      return widget.getChart().getAlerts().map((alert) => ({ id: alert.id, message: alert.message ?? '', label: alert.label ?? '', triggered: alert.triggered }));
    }
    case 'set_symbol': {
      const symbol = text(args, 'symbol');
      if (!deps.symbols().includes(symbol)) throw new Error(`${symbol} is not a symbol of the app`);
      const widget = chart(deps);
      void widget.setSymbol(symbol);
      return { symbol };
    }
    case 'set_timeframe': {
      const timeframe = text(args, 'timeframe');
      if (!deps.timeframes().includes(timeframe)) throw new Error(`${timeframe} is not a timeframe of the chart (${deps.timeframes().join(', ')})`);
      const widget = chart(deps);
      void widget.setTimeframe(timeframe as Parameters<ChartWidget['setTimeframe']>[0]);
      return { timeframe };
    }
    case 'set_indicator_input': {
      const widget = chart(deps);
      const instanceId = text(args, 'instanceId');
      const name = text(args, 'name');
      const found = widget.getChart().getActiveIndicators().find((indicator) => indicator.instanceId === instanceId);
      if (!found) throw new Error(`no indicator ${instanceId} on the chart`);
      if (!Object.prototype.hasOwnProperty.call(found.descriptor.inputs ?? {}, name)) throw new Error(`${name} is not an input of ${found.descriptor.name}`);
      const raw = args.value;
      const value = typeof raw === 'string' ? coerce(raw) : raw;
      if (typeof value !== 'number' && typeof value !== 'boolean' && typeof value !== 'string') throw new Error('value: a number, true/false or text is needed');
      widget.getChart().updateIndicator(instanceId, { [name]: value });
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
