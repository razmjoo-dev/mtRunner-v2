/// <reference lib="webworker" />
import { defineIndicator as define, type IndicatorDefinition } from '@tradecanvas/core';
import type { DataSeries, IndicatorFill, IndicatorPlot, IndicatorPlugin } from '@tradecanvas/chart';
import type { Columns, FromWorker, IndicatorButtons, RunRequest, TimedDrawing, ToWorker } from './protocol';

/**
 * An indicator the user wrote runs here and nowhere else: a worker of its own, with no page, no
 * network and no way to MetaTrader. It gets bars and gives back lines, so an indicator copied from
 * someone else cannot place an order, and one that never ends can be stopped.
 */
declare const self: DedicatedWorkerGlobalScope;

type UserContext = { bars: unknown; inputs: Record<string, unknown>; ta: unknown; mtf: Record<string, Columns>; chart: RunRequest['chart'] };
/** A colour by its CSS value; the chart's own way, an index into its palette, works too. */
type Coloured<T> = Omit<T, 'color' | 'downColor'> & { color?: string | number; downColor?: string | number };
type UserDefinition = Omit<IndicatorDefinition, 'levels' | 'calculate' | 'plots' | 'fills'> & {
  plots?: Coloured<IndicatorPlot>[];
  fills?: Coloured<IndicatorFill>[];
  /** Other timeframes it reads, handed to `calculate` as `mtf['5m']`. */
  timeframes?: string[];
  levels?: number[] | ((context: { inputs: Record<string, unknown> }) => number[]);
  /** Buttons on the chart for its on/off inputs. */
  buttons?: IndicatorButtons;
  /**
   * The range an oscillator swings in, `[min, max]` (RSI: `[0, 100]`). The chart fixes its scale to it,
   * and `ta.custom` hands it on to the indicators that read this one.
   */
  range?: [number, number];
  /** Its lines by their keys, and `drawings`: shapes placed by time or by bar. */
  calculate(context: UserContext): Record<string, unknown>;
};

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, transfer);
const EMPTY: Columns = { length: 0, time: new Float64Array(), open: new Float64Array(), high: new Float64Array(), low: new Float64Array(), close: new Float64Array(), volume: new Float64Array() };
const MOST_LOGS = 40;

let definition: UserDefinition | null = null;
let plugin: IndicatorPlugin | null = null;
let around: Pick<RunRequest, 'mtf' | 'chart'> = { mtf: {}, chart: { timeframe: '1m', period: 60_000, symbol: '', point: 0 } };
let seen: Record<string, unknown> = {};
let drawn: unknown[] = [];
let logs = 0;
/** This indicator's id in the library, and the library's code by id (sent by the page). */
let selfId = '';
let library: Record<string, string> = {};
/** Compiled library indicators, by id, for the code they were compiled from. */
const others = new Map<string, { code: string; user: UserDefinition }>();
/** The shared libraries the app ships, by name (`lib(name)`), sent with each load. */
let libraries: Record<string, string> = {};
/** Libraries already run, by name, for the code they ran from; `null` while one is still running (a loop). */
const shared = new Map<string, { code: string; exports: Record<string, unknown> } | null>();
/** The bars and `ta` of the run in progress, and the chain of indicators down to this one. */
let running: { bars: unknown; ta: unknown } | null = null;
let chain: string[] = [];
const MOST_NESTED = 4;

for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'BroadcastChannel', 'importScripts', 'indexedDB', 'caches', 'Worker', 'SharedWorker']) {
  // On every object it is reached through; the page's content policy blocks the network all the same.
  for (let at: object | null = self; at; at = Object.getPrototypeOf(at) as object | null) {
    if (at !== self && !Object.prototype.hasOwnProperty.call(at, name)) continue;
    try {
      Object.defineProperty(at, name, { value: undefined, configurable: false, writable: false });
    } catch {
      // Fixed by the browser.
    }
  }
}

for (const level of ['log', 'info', 'warn', 'error'] as const) {
  console[level] = (...parts: unknown[]) => {
    if (logs++ >= MOST_LOGS) return;
    post({ type: 'log', level: level === 'log' ? 'info' : level, text: parts.map(show).join(' ') });
  };
}

function show(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  try {
    const text = JSON.stringify(value) ?? String(value);
    return text.length > 400 ? `${text.slice(0, 400)}…` : text;
  } catch {
    return String(value);
  }
}

/** Where in the user's own code an error is from. The lines before it are those `new Function` adds. */
const ADDED_LINES = 2;
function failure(error: unknown, id: number | null): FromWorker {
  const message = error instanceof Error ? `${error.name === 'Error' ? '' : `${error.name}: `}${error.message}` : String(error);
  const at = error instanceof Error ? /indicator\.js:(\d+)/.exec(error.stack ?? '') : null;
  return { type: 'failed', id, message, line: at ? Math.max(1, Number(at[1]) - ADDED_LINES) : null };
}

function levelsFor(inputs: Record<string, unknown>): number[] | null {
  const levels = definition?.levels;
  return typeof levels === 'function' ? levels({ inputs }).filter((v) => Number.isFinite(v)) : null;
}

const PALETTE = ['#3b82f6', '#f59e0b', '#22c55e', '#ef4444', '#a855f7', '#06b6d4'];

/** The colours named in the definition as a palette of the chart's, and each line's place in it. */
function paint({ plots, fills }: UserDefinition) {
  const colors: string[] = [];
  const place = (color: string | number | undefined, i: number): number => {
    if (typeof color === 'number') return color;
    const css = color ?? PALETTE[i % PALETTE.length];
    if (!colors.includes(css)) colors.push(css);
    return colors.indexOf(css);
  };
  const painted = <T extends object>(item: Coloured<T>, i: number) => ({ ...item, color: place(item.color, i), ...(item.downColor !== undefined ? { downColor: place(item.downColor, i) } : {}) });
  const looks = { ...(plots ? { plots: plots.map(painted) } : {}), ...(fills ? { fills: fills.map(painted) } : {}) };
  // Palette places past the named colours keep the usual ones.
  return { looks, colors: colors.length > 0 ? [...colors, ...PALETTE.slice(colors.length)] : null };
}

type Place = { time?: number; bar?: number; value: number };
const SHAPES = ['box', 'line', 'label', 'polyline', 'table'];

/** The shapes an indicator returned, all placed by time; one with no place is left out. */
function placed(times: Float64Array): TimedDrawing[] {
  const place = (at: Place | undefined): { time: number; value: number } | null => {
    const time = at?.time ?? (at?.bar === undefined ? undefined : times[Math.min(times.length - 1, Math.max(0, Math.round(at.bar)))]);
    return at && Number.isFinite(time) && Number.isFinite(at.value) ? { time: time!, value: at.value } : null;
  };
  const out: TimedDrawing[] = [];
  // Every drawing the indicator returns is drawn: no cap, however far back the chart goes.
  for (const item of drawn) {
    const shape = item as { kind: string; from?: Place; to?: Place; at?: Place; points?: Place[] };
    if (!shape || !SHAPES.includes(shape.kind)) throw new Error(`A drawing's kind is one of ${SHAPES.join(', ')}.`);
    // A table sits in a corner of the pane: it has no place on the bars to put on the chart's.
    if (shape.kind === 'table') {
      out.push(shape as unknown as TimedDrawing);
      continue;
    }
    const ends = shape.kind === 'label' ? { at: place(shape.at) } : shape.kind === 'polyline' ? { points: (shape.points ?? []).map(place).filter((p) => p !== null) } : { from: place(shape.from), to: place(shape.to) };
    if (Object.values(ends).every((end) => end !== null)) out.push({ ...shape, ...ends } as TimedDrawing);
  }
  return JSON.parse(JSON.stringify(out)) as TimedDrawing[];
}

/**
 * Runs the code inside a function of its own, so a name it declares (`lib`, `defineIndicator`) cannot clash with
 * the ones given to it. The prefix is on the first line, so the line numbers of errors stay the same.
 */
function runCode(code: string, names: string[], values: unknown[], source: string): void {
  new Function(...names, `return (function () { "use strict";${code}\n})();\n//# sourceURL=${source}`)(...values);
}

/** Runs a library's code and returns what it gave to `defineLibrary`. */
function libraryExports(code: string): Record<string, unknown> {
  const found: { exports: Record<string, unknown> | null } = { exports: null };
  const defineLibrary = (given: { name?: string; exports?: Record<string, unknown> }) => {
    if (found.exports) throw new Error('One library a file: defineLibrary() was called twice.');
    if (!given || typeof given.exports !== 'object' || given.exports === null) throw new Error('defineLibrary() needs an exports object.');
    found.exports = given.exports;
  };
  runCode(code, ['defineLibrary', 'lib'], [defineLibrary, lib], 'library.js');
  if (!found.exports) throw new Error('The library never called defineLibrary().');
  return found.exports;
}

/**
 * `lib(name)`: what a shared library of the app gives (`defineLibrary({ name, exports })`), run once per code.
 * An indicator gets the library's functions here, so no code is copied into it.
 */
function lib(name: unknown): Record<string, unknown> {
  if (typeof name !== 'string') throw new Error("lib(name): the name is the text of a library, e.g. lib('backtest').");
  const code = libraries[name];
  if (code === undefined) throw new Error(`lib: there is no library "${name}".`);
  const known = shared.get(name);
  if (known?.code === code) return known.exports;
  if (known === null) throw new Error(`lib: "${name}" leads back to itself.`);
  shared.set(name, null);
  try {
    const exports = libraryExports(code);
    shared.set(name, { code, exports });
    return exports;
  } catch (error) {
    shared.delete(name);
    throw error;
  }
}

/** Runs the code and returns what it defined through `defineIndicator`. Throws when it does not define one. */
function evaluate(code: string): UserDefinition {
  const found: { definition: UserDefinition | null } = { definition: null };
  const defineIndicator = (given: UserDefinition) => {
    if (found.definition) throw new Error('One indicator a file: defineIndicator() was called twice.');
    if (!given || typeof given.calculate !== 'function') throw new Error('defineIndicator() needs a calculate() function.');
    if (!given.id || !given.name) throw new Error('defineIndicator() needs an id and a name.');
    found.definition = given;
  };
  runCode(code, ['defineIndicator', 'lib'], [defineIndicator, lib], 'indicator.js');
  if (!found.definition) throw new Error('The code never called defineIndicator().');
  return found.definition;
}

/** The declared range, checked: two numbers, the lower first. Nothing declared is `null`. */
function rangeOf(range: unknown): { min: number; max: number } | null {
  if (range === undefined) return null;
  if (!Array.isArray(range) || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1]) || !(range[0] < range[1])) {
    throw new Error('range: [min, max], two numbers with the lower one first.');
  }
  return { min: range[0], max: range[1] };
}

/** Defaults of the inputs that have one, by name. */
function defaultsOf(user: UserDefinition): Record<string, unknown> {
  return Object.fromEntries(Object.entries(user.inputs ?? {}).map(([name, input]) => [name, input.default]));
}

/** The library's code of `key`, compiled once per code. */
function compiled(key: string): { code: string; user: UserDefinition } {
  const code = library[key] as string;
  let entry = others.get(key);
  if (!entry || entry.code !== code) {
    entry = { code, user: evaluate(code) };
    others.set(key, entry);
  }
  return entry;
}

/**
 * The library key of the indicator `id` names: its key in the library, or the `id` its code defines
 * (`defineIndicator({ id })`, the name the docs use). A key of the form `js:…` is what the editor gives.
 */
function resolve(id: string): string | null {
  if (library[id] !== undefined) return id;
  for (const key of Object.keys(library)) {
    try {
      if (compiled(key).user.id === id) return key;
    } catch {
      // A library indicator whose code is broken is not the one asked for.
    }
  }
  return null;
}

/**
 * `ta.custom(id, inputs)`: another indicator of the library, run on the same bars with its own defaults
 * (the given inputs change them). It gives its lines, and its declared range, so a reader knows what the
 * values mean: an oscillator at 70 of [0, 100] is high. Its shapes are not drawn here.
 */
function custom(id: unknown, given: unknown): { lines: Record<string, unknown>; range: [number, number] | null } {
  if (typeof id !== 'string') throw new Error('ta.custom(id, inputs): the id is the text of an indicator.');
  if (!running) throw new Error('ta.custom() works inside calculate() only.');
  if (chain.length > MOST_NESTED) throw new Error(`ta.custom: more than ${MOST_NESTED} indicators inside each other.`);
  const key = resolve(id);
  if (key === null) throw new Error(`ta.custom: there is no indicator "${id}" in the library.`);
  if (chain.includes(key)) throw new Error(`ta.custom: "${id}" leads back to itself (${[...chain, key].join(' → ')}).`);
  const entry = compiled(key);
  const { user } = entry;
  // Its timeframes are loaded only when this indicator lists them too: nothing is fetched in the middle of a run.
  for (const tf of user.timeframes ?? []) {
    if (!(tf in around.mtf)) throw new Error(`ta.custom: "${id}" reads ${tf}; list ${tf} in this indicator's timeframes too.`);
  }
  const overrides = given && typeof given === 'object' ? (given as Record<string, unknown>) : {};
  const inputs = { ...defaultsOf(user), ...overrides };
  const saved = chain;
  chain = [...chain, key];
  try {
    const result = user.calculate({ bars: running.bars, inputs, ta: running.ta, mtf: around.mtf, chart: around.chart }) as Record<string, unknown>;
    const lines: Record<string, unknown> = { ...result };
    delete lines.drawings;
    const range = rangeOf(user.range);
    return { lines, range: range ? [range.min, range.max] : null };
  } finally {
    chain = saved;
  }
}

function load(id: string, code: string, shipped: Record<string, string>): void {
  definition = null;
  selfId = id;
  libraries = shipped;
  const user = evaluate(code);
  definition = user;
  const timeframes = user.timeframes ?? [];
  around = { ...around, mtf: Object.fromEntries(timeframes.map((tf) => [tf, EMPTY])) };
  const defaults = defaultsOf(user);
  const { levels, buttons, range, ...rest } = user;
  for (const { input } of buttons?.items ?? []) if (typeof user.inputs?.[input]?.default !== 'boolean') throw new Error(`buttons: "${input}" is not an on/off input.`);
  const scale = rangeOf(range);
  const { looks, colors } = paint(user);
  plugin = define({
    ...rest,
    shortName: user.shortName ?? user.name,
    ...looks,
    ...(scale ? { scale } : {}),
    levels: typeof levels === 'function' ? levels({ inputs: defaults }) : levels,
    calculate: ({ bars, inputs, ta }) => {
      seen = inputs;
      const extended = Object.assign(Object.create(ta as object), { custom });
      chain = [selfId];
      running = { bars, ta: extended };
      try {
        const { drawings, ...lines } = user.calculate({ bars, inputs, ta: extended, ...around });
        drawn = Array.isArray(drawings) ? drawings : [];
        return lines as never;
      } finally {
        running = null;
        chain = [];
      }
    },
  } as IndicatorDefinition);
  // What cannot be sent (a function) has no meaning on the other side.
  const descriptor = JSON.parse(JSON.stringify(plugin.descriptor)) as IndicatorPlugin['descriptor'];
  if (colors) descriptor.defaultStyle = { colors };
  post({ type: 'loaded', descriptor, timeframes, buttons: buttons ? (JSON.parse(JSON.stringify(buttons)) as IndicatorButtons) : null });
}

function run(request: RunRequest): void {
  if (!plugin) throw new Error('The indicator is not loaded.');
  logs = 0;
  drawn = [];
  const started = performance.now();
  around = { mtf: { ...around.mtf, ...request.mtf }, chart: request.chart };
  const { bars } = request;
  const data: DataSeries = new Array(bars.length);
  for (let i = 0; i < bars.length; i++) data[i] = { time: bars.time[i], open: bars.open[i], high: bars.high[i], low: bars.low[i], close: bars.close[i], volume: bars.volume[i] };
  const { series = [] } = plugin.calculate(data, { id: plugin.descriptor.id, instanceId: '', params: request.params } as never);
  const lines: Record<string, Float64Array> = {};
  for (let i = 0; i < series.length; i++) {
    const point = series[i];
    if (!point) continue;
    for (const key in point) {
      const value = point[key];
      if (value !== undefined) (lines[key] ??= new Float64Array(bars.length).fill(NaN))[i] = value;
    }
  }
  post({ type: 'result', id: request.id, lines, levels: levelsFor(seen), drawings: placed(bars.time), ms: performance.now() - started }, Object.values(lines).map((line) => line.buffer));
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'load') load(data.id, data.code, data.libraries);
    else if (data.type === 'library') library = data.sources;
    else run(data);
  } catch (error) {
    post(failure(error, data.type === 'run' ? data.id : null));
  }
};
