import { IndicatorBase, IndicatorValueMap, timeframeToMs } from '@tradecanvas/chart';
import type { DataSeries, IndicatorComputeContext, IndicatorConfig, IndicatorDescriptor, IndicatorDrawing, IndicatorIntervalRead, IndicatorOutput, IndicatorPluginHost, IndicatorValue, TimeFrame } from '@tradecanvas/commons';
import type { Columns, FromWorker, IndicatorButtons, RunRequest, TimedDrawing, TimePoint, ToWorker } from './protocol';
import SandboxWorker from './worker?worker&inline';
import { SHARED_LIBRARIES } from '../builtin';

/** An indicator that takes longer than this for one run is stopped. */
const RUN_LIMIT_MS = 6_000;
/** The shortest time between two runs of one indicator: ticks come faster than anyone can see. */
const LEAST_GAP_MS = 200;

export interface IndicatorProblem {
  message: string;
  line: number | null;
}

/** What an indicator says while it runs, for the editor's console. */
export interface IndicatorEvents {
  onLog?(level: 'info' | 'warn' | 'error', text: string): void;
  onProblem?(problem: IndicatorProblem): void;
  onRun?(ms: number): void;
}

function columns(data: DataSeries): Columns {
  const n = data.length;
  const out: Columns = { length: n, time: new Float64Array(n), open: new Float64Array(n), high: new Float64Array(n), low: new Float64Array(n), close: new Float64Array(n), volume: new Float64Array(n) };
  for (let i = 0; i < n; i++) {
    const bar = data[i];
    out.time[i] = bar.time;
    out.open[i] = bar.open;
    out.high[i] = bar.high;
    out.low[i] = bar.low;
    out.close[i] = bar.close;
    out.volume[i] = bar.volume ?? 0;
  }
  return out;
}

const buffersOf = (c: Columns): Transferable[] => [c.time.buffer, c.open.buffer, c.high.buffer, c.low.buffer, c.close.buffer, c.volume.buffer] as Transferable[];

/** Tells one state of a series from the next: its ends and its live bar. */
function stamp(data: DataSeries | undefined): string {
  const last = data?.[data.length - 1];
  return last ? `${data[0].time}:${data.length}:${last.time}:${last.open}:${last.high}:${last.low}:${last.close}:${last.volume ?? 0}` : '-';
}

/** What an indicator needs of the charts it is on. */
export interface Around {
  /** The levels an instance's inputs ask for changed. */
  setLevels(config: IndicatorConfig, levels: number[]): void;
  /** A symbol's smallest price step; 0 when it is not known yet. */
  point(symbol: string): number;
}

/** One indicator on the chart: its latest lines, and what is still to be worked out. */
interface Instance {
  config: IndicatorConfig;
  data: DataSeries;
  context?: IndicatorComputeContext;
  /** What the latest run was asked for, and what the chart last asked for. */
  asked: string;
  wanted: string;
  times: Float64Array;
  output: IndicatorOutput;
  drawings: TimedDrawing[];
  ranAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  levels: string;
}

/**
 * An indicator of the user's on the chart. The work is done in its worker; the chart gets the
 * lines of the last run at once, and is told to draw again when the next ones are in.
 */
export class SandboxIndicator extends IndicatorBase {
  private readonly hosts = new Set<IndicatorPluginHost>();
  private readonly instances = new Map<IndicatorConfig, Instance>();
  private running: { id: number; instance: Instance; times: Float64Array; timer: ReturnType<typeof setTimeout> } | null = null;
  private runs = 0;
  private stopped = false;

  private constructor(
    readonly descriptor: IndicatorDescriptor,
    readonly timeframes: readonly TimeFrame[],
    readonly buttons: IndicatorButtons | null,
    private readonly code: string,
    private worker: Worker,
    private readonly events: IndicatorEvents,
    private readonly around: Around,
  ) {
    super();
    this.listen();
  }

  /** Runs the code once to learn what it defines; rejects with an `IndicatorProblem` when it does not load. */
  static async load(id: string, code: string, events: IndicatorEvents, around: Around): Promise<SandboxIndicator> {
    const { worker, descriptor, timeframes, buttons } = await start(id, code, events);
    const known = timeframes.filter((tf): tf is TimeFrame => {
      try {
        return timeframeToMs(tf as TimeFrame) > 0;
      } catch {
        return false;
      }
    });
    if (known.length < timeframes.length) {
      worker.terminate();
      throw { message: `Unknown timeframe: ${timeframes.find((tf) => !known.includes(tf as TimeFrame))}`, line: null } satisfies IndicatorProblem;
    }
    // Under an id of its own: one the code gives could be that of a built-in indicator.
    descriptor.id = id;
    descriptor.category = { id: 'mine', label: 'JavaScript' };
    descriptor.readsInterval = true;
    descriptor.readsSymbol = true;
    return new SandboxIndicator(descriptor, known, buttons, code, worker, events, around);
  }

  /** The library's code, for `ta.custom`: sent whenever an indicator is added, changed or removed. */
  share(sources: Record<string, string>): void {
    this.worker.postMessage({ type: 'library', sources } satisfies ToWorker);
  }

  dispose(): void {
    this.stopped = true;
    if (this.running) clearTimeout(this.running.timer);
    for (const instance of this.instances.values()) if (instance.timer) clearTimeout(instance.timer);
    this.worker.terminate();
  }

  connect(host: IndicatorPluginHost): () => void {
    this.hosts.add(host);
    return () => this.hosts.delete(host);
  }

  release(config: IndicatorConfig): void {
    const instance = this.instances.get(config);
    if (instance?.timer) clearTimeout(instance.timer);
    this.instances.delete(config);
  }

  intervalsOf(): readonly IndicatorIntervalRead[] {
    return this.timeframes.map((interval) => ({ interval }));
  }

  calculate(data: DataSeries, config: IndicatorConfig, context?: IndicatorComputeContext): IndicatorOutput {
    let instance = this.instances.get(config);
    if (!instance) {
      instance = { config, data, asked: '', wanted: '', times: new Float64Array(), output: { values: new IndicatorValueMap(), series: [] }, drawings: [], ranAt: 0, timer: null, levels: '' };
      this.instances.set(config, instance);
    }
    instance.data = data;
    instance.context = context;
    instance.wanted = [stamp(data), JSON.stringify(config.params), config.interval ?? '', this.around.point(config.symbol?.symbol ?? ''), ...this.timeframes.map((tf) => stamp(context?.intervalSeries?.(tf)))].join('|');
    if (instance.wanted !== instance.asked) this.schedule(instance);
    const lines = this.fitted(instance);
    return instance.drawings.length > 0 ? { ...lines, drawings: onBars(instance.drawings, data) } : lines;
  }

  /** Its shapes marked `behind` in the pass before the candles, the rest where the chart draws them. */
  render(...[ctx, output, viewport, style, context]: Parameters<IndicatorBase['render']>): void {
    const all = (output.drawings ?? []) as (IndicatorDrawing & { behind?: boolean })[];
    const behind = context?.layer ? all.filter((drawing) => drawing.behind) : [];
    if (context?.layer === 'background' && behind.length > 0) super.render(ctx, { values: output.values, series: [], drawings: behind }, viewport, style, { ...context, layer: 'front' });
    super.render(ctx, behind.length > 0 ? { ...output, drawings: all.filter((drawing) => !drawing.behind) } : output, viewport, style, context);
  }

  private schedule(instance: Instance): void {
    if (this.stopped || this.running || instance.timer) return;
    const wait = instance.ranAt + LEAST_GAP_MS - Date.now();
    if (wait <= 0) return this.run(instance);
    instance.timer = setTimeout(() => {
      instance.timer = null;
      if (!this.running && instance.wanted !== instance.asked) this.run(instance);
    }, wait);
  }

  private run(instance: Instance): void {
    const { config, data, context } = instance;
    instance.asked = instance.wanted;
    instance.ranAt = Date.now();
    const bars = columns(data);
    const mtf: Record<string, Columns> = {};
    for (const tf of this.timeframes) mtf[tf] = columns(context?.intervalSeries?.(tf) ?? []);
    const interval = (config.interval ?? '1m') as TimeFrame;
    const id = ++this.runs;
    const request: RunRequest = { type: 'run', id, params: { ...config.params }, bars, mtf, chart: { timeframe: interval, period: timeframeToMs(interval), symbol: config.symbol?.symbol ?? '', point: this.around.point(config.symbol?.symbol ?? '') } };
    this.running = { id, instance, times: bars.time.slice(), timer: setTimeout(() => this.tooLong(), RUN_LIMIT_MS) };
    this.worker.postMessage(request satisfies ToWorker, [bars, ...Object.values(mtf)].flatMap(buffersOf));
  }

  private listen(): void {
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'log') return this.events.onLog?.(data.level, data.text);
      if (data.type === 'loaded' || !this.running || data.id !== this.running.id) return;
      const { instance, times, timer } = this.running;
      clearTimeout(timer);
      this.running = null;
      if (data.type === 'result') {
        instance.times = times;
        instance.output = outputOf(times, data.lines);
        instance.drawings = data.drawings;
        this.events.onRun?.(data.ms);
        const levels = data.levels ? data.levels.join() : '';
        if (data.levels && levels !== instance.levels) {
          instance.levels = levels;
          if (this.instances.has(instance.config)) this.around.setLevels(instance.config, data.levels);
        }
        if (this.instances.has(instance.config)) for (const host of this.hosts) host.recompute(instance.config);
      } else {
        this.events.onProblem?.({ message: data.message, line: data.line });
      }
      this.next();
    };
  }

  /** What came while the worker was busy, one instance after the other. */
  private next(): void {
    for (const instance of this.instances.values()) if (instance.wanted !== instance.asked) this.schedule(instance);
  }

  private tooLong(): void {
    this.worker.terminate();
    this.running = null;
    this.events.onProblem?.({ message: `Stopped: one run took longer than ${RUN_LIMIT_MS / 1000} seconds.`, line: null });
    // It starts again with the next change of its inputs or timeframe, not on every tick.
    void start(this.descriptor.id, this.code, this.events).then(({ worker }) => {
      if (this.stopped) return worker.terminate();
      this.worker = worker;
      this.listen();
    }, () => {});
  }

  /** The last lines laid over the chart's bars as they are now: bars that came since have none yet. */
  private fitted(instance: Instance): IndicatorOutput {
    const { data, times, output } = instance;
    const series = output.series ?? [];
    if (series.length === data.length && (data.length === 0 || times[0] === data[0].time)) return output;
    if (series.length === 0 || data.length === 0) return { values: new IndicatorValueMap(), series: new Array(data.length).fill(null) };
    const from = data.findIndex((bar) => bar.time >= times[0]);
    const skip = from === 0 ? Math.max(0, times.indexOf(data[0].time)) : 0;
    const moved: (IndicatorValue | null)[] = new Array(data.length).fill(null);
    if (from >= 0) for (let i = from; i < data.length && i - from + skip < series.length; i++) if (times[i - from + skip] === data[i].time) moved[i] = series[i - from + skip];
    return { values: output.values, series: moved };
  }
}

/** Shapes placed by time put on the chart's bars: each end on the bar that holds its time. */
function onBars(drawings: readonly TimedDrawing[], data: DataSeries): IndicatorDrawing[] {
  if (data.length === 0) return [];
  const first = data[0].time;
  const barAt = (time: number): number => {
    let low = 0;
    let high = data.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (data[middle].time <= time) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const point = ({ time, value }: TimePoint) => ({ bar: barAt(time), value });
  const out: IndicatorDrawing[] = [];
  for (const drawing of drawings) {
    // A table sits in a corner of the pane, not on a bar.
    if (drawing.kind === 'table') {
      out.push(drawing);
    } else if (drawing.kind === 'label') {
      if (drawing.at.time >= first) out.push({ ...drawing, at: point(drawing.at) } as IndicatorDrawing);
    } else if (drawing.kind === 'polyline') {
      out.push({ ...drawing, points: drawing.points.filter((p) => p.time >= first).map(point) } as IndicatorDrawing);
    } else if (Math.max(drawing.from.time, drawing.to.time) >= first) {
      // One that began before the bars loaded so far begins at the first of them.
      out.push({ ...drawing, from: point(drawing.from), to: point(drawing.to) } as IndicatorDrawing);
    }
  }
  return out;
}

function outputOf(times: Float64Array, lines: Record<string, Float64Array>): IndicatorOutput {
  const keys = Object.keys(lines);
  const values = new IndicatorValueMap();
  const series: (IndicatorValue | null)[] = new Array(times.length).fill(null);
  for (let i = 0; i < times.length; i++) {
    let point: IndicatorValue | null = null;
    for (const key of keys) {
      const value = lines[key][i];
      if (Number.isFinite(value)) (point ??= {})[key] = value;
    }
    if (!point) continue;
    series[i] = point;
    values.set(times[i], point);
  }
  return { values, series };
}

function start(id: string, code: string, events: IndicatorEvents): Promise<{ worker: Worker; descriptor: IndicatorDescriptor; timeframes: string[]; buttons: IndicatorButtons | null }> {
  return new Promise((resolve, reject: (problem: IndicatorProblem) => void) => {
    const worker = new SandboxWorker();
    const fail = (problem: IndicatorProblem) => {
      clearTimeout(timer);
      worker.terminate();
      reject(problem);
    };
    const timer = setTimeout(() => fail({ message: 'The code did not finish loading.', line: null }), RUN_LIMIT_MS);
    worker.onerror = (event) => fail({ message: event.message || 'The indicator could not start.', line: null });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'log') events.onLog?.(data.level, data.text);
      else if (data.type === 'failed') fail({ message: data.message, line: data.line });
      else if (data.type === 'loaded') {
        clearTimeout(timer);
        worker.onerror = null;
        resolve({ worker, descriptor: data.descriptor, timeframes: data.timeframes, buttons: data.buttons });
      }
    };
    worker.postMessage({ type: 'load', id, code, libraries: SHARED_LIBRARIES } satisfies ToWorker);
  });
}
