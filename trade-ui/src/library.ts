import type { Chart, TimeFrame } from '@tradecanvas/chart';
import type { IndicatorButtons } from './indicators/protocol';
import { SandboxIndicator, type IndicatorEvents, type IndicatorProblem } from './indicators/plugin';
import { SHIPPED_INDICATORS } from './builtin';

/** An indicator's code, kept on the phone. */
export interface Script {
  /** Its id on the chart too, so a saved chart finds it again. */
  id: string;
  name: string;
  code: string;
  /** Came with the app: it can be edited and put back as it was, not deleted. */
  builtIn: boolean;
}

const KEY = 'mt5:indicators';
/** The indicators the app comes with: the files in `src/builtin/indicators`. Their name is their file's until they compile. */
const BUILT_IN: Script[] = SHIPPED_INDICATORS.map(({ id, code }) => ({ id, name: id, code, builtIn: true }));
/** Removed indicators: a copy kept on the phone from an earlier version is dropped, not shown. */
const REMOVED = ['js:boxBreak'];

export const TEMPLATE = `// اندیکاتور تازه: تفاوت دو میانگین متحرک
// bars.open / high / low / close / volume / time  آرایه‌اند؛ آخرین کندل در انتهاست.
defineIndicator({
  id: 'myIndicator',
  name: 'My indicator',
  placement: 'panel',            // 'overlay' = روی قیمت
  timeframes: [],                // مثلاً ['5m', '1h'] و بعد mtf['5m'].close
  inputs: {
    fast: { default: 12, kind: 'int', min: 1, max: 500, label: 'Fast' },
    slow: { default: 26, kind: 'int', min: 1, max: 500, label: 'Slow' },
  },
  plots: [{ key: 'diff', title: 'Diff', color: '#3b82f6', width: 2 }],
  levels: [0],
  calculate({ bars, inputs, ta, mtf, chart }) {
    const fast = ta.ema(bars.close, inputs.fast);
    const slow = ta.ema(bars.close, inputs.slow);
    // return { diff, drawings: [{ kind: 'box' | 'line', from: { time, value }, to: { time, value }, color, fill, behind: true }] } هم می‌شود.
    return { diff: fast.map((v, i) => (v == null || slow[i] == null ? null : v - slow[i])) };
  },
});
`;

/** The user's indicators: their code, and what of it is on the chart. */
export class Library {
  readonly scripts: Script[];
  readonly problems = new Map<string, IndicatorProblem>();
  private readonly plugins = new Map<string, SandboxIndicator>();
  /** The code each indicator was last compiled from, so `ta.custom` runs the same code the chart shows. */
  private readonly compiled = new Map<string, string>();
  private readonly watchers = new Map<string, IndicatorEvents>();
  /** Every chart on the screen. An indicator is switched on the active one, and its code changes on all. */
  readonly charts = new Set<Chart>();
  /** The active chart. */
  active: () => Chart | null = () => null;
  /** A symbol's smallest price step, for the indicators that count in points. */
  point: (symbol: string) => number = () => 0;
  onChange: () => void = () => {};

  constructor() {
    let kept: Script[] = [];
    try {
      const read = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
      if (Array.isArray(read)) kept = read.filter((s): s is Script => typeof s?.id === 'string' && typeof s?.code === 'string' && typeof s?.name === 'string' && !REMOVED.includes(s.id));
    } catch {
      // Unreadable: start with what the app came with.
    }
    this.scripts = [...BUILT_IN.map((own) => ({ ...own, code: kept.find((s) => s.id === own.id)?.code ?? own.code })), ...kept.filter((s) => !BUILT_IN.some((own) => own.id === s.id)).map((s) => ({ ...s, builtIn: false }))];
  }

  private save(): void {
    localStorage.setItem(KEY, JSON.stringify(this.scripts.filter((s) => !s.builtIn || s.code !== this.original(s.id))));
  }

  original = (id: string): string | undefined => BUILT_IN.find((s) => s.id === id)?.code;
  get = (id: string): Script | undefined => this.scripts.find((s) => s.id === id);

  /** What an indicator logs and gets wrong goes to the editor while it is open. */
  watch(id: string, events: IndicatorEvents | null): void {
    if (events) this.watchers.set(id, events);
    else this.watchers.delete(id);
  }

  private compile(id: string, code: string): Promise<SandboxIndicator> {
    return SandboxIndicator.load(
      id,
      code,
      {
        onLog: (level, text) => this.watchers.get(id)?.onLog?.(level, text),
        onProblem: (problem) => {
          this.problems.set(id, problem);
          this.watchers.get(id)?.onProblem?.(problem);
          this.onChange();
        },
        onRun: (ms) => {
          if (this.problems.delete(id)) this.onChange();
          this.watchers.get(id)?.onRun?.(ms);
        },
      },
      {
        setLevels: ({ instanceId, params }, levels) => {
          // Levels follow from the inputs alone: a chart with the same name for another instance, with the same inputs, has the same ones.
          for (const chart of this.charts) {
            const own = chart.getIndicatorConfig(instanceId);
            if (own?.id === id && JSON.stringify(own.params) === JSON.stringify(params)) chart.setIndicatorLevels(instanceId, levels);
          }
        },
        point: (symbol) => this.point(symbol),
      },
    );
  }

  /** Every indicator as a plugin of the chart; one whose code does not load is left out, with its problem. */
  async loadAll(): Promise<SandboxIndicator[]> {
    await Promise.all(this.scripts.map(async ({ id, code }) => {
      try {
        const plugin = await this.compile(id, code);
        this.plugins.set(id, plugin);
        this.compiled.set(id, code);
        const script = this.get(id);
        if (script?.builtIn) script.name = plugin.descriptor.name;
      } catch (problem) {
        this.problems.set(id, problem as IndicatorProblem);
      }
    }));
    this.share();
    return [...this.plugins.values()];
  }

  onChart = (id: string, chart: Chart | null = this.active()): string[] => (chart?.getActiveIndicators() ?? []).filter((active) => active.id === id).map((active) => active.instanceId);
  buttonsOf = (id: string): IndicatorButtons | null => this.plugins.get(id)?.buttons ?? null;
  /** The indicators as they are now, for a chart added later. */
  latest = (): SandboxIndicator[] => [...this.plugins.values()];

  toggle(id: string): void {
    const shown = this.onChart(id);
    if (shown.length > 0) this.active()?.removeIndicators(shown);
    else if (this.plugins.has(id)) this.active()?.addIndicator(id);
    this.onChange();
  }

  /** Loads the code and, when it is good, keeps it and puts it on the chart in place of what was there. */
  async apply(id: string, code: string, show: boolean): Promise<void> {
    const plugin = await this.compile(id, code);
    this.problems.delete(id);
    const script = this.get(id);
    if (script) Object.assign(script, { code, name: plugin.descriptor.name });
    else this.scripts.push({ id, code, name: plugin.descriptor.name, builtIn: false });
    this.save();
    const before = this.plugins.get(id);
    this.plugins.set(id, plugin);
    this.compiled.set(id, code);
    this.share();
    for (const chart of this.charts) {
      const shown = this.onChart(id, chart).map((instanceId) => ({ instanceId, params: chart.getIndicatorConfig(instanceId)?.params ?? {} }));
      chart.removeIndicators(shown.map((s) => s.instanceId));
      chart.registerIndicator(plugin);
      const names = Object.keys(chart.getIndicatorInputs(id)?.params ?? {});
      // The inputs it still has keep what the user set.
      for (const { params } of shown) chart.addIndicator(id, Object.fromEntries(Object.entries(params).filter(([name]) => names.includes(name))) as Record<string, number>);
      if (shown.length === 0 && show && chart === this.active()) chart.addIndicator(id);
    }
    before?.dispose();
    this.onChange();
  }

  /** Keeps code that does not work yet, so nothing typed is lost. */
  keep(id: string, code: string): void {
    const script = this.get(id);
    if (script) script.code = code;
    else this.scripts.push({ id, code, name: 'اندیکاتور ناتمام', builtIn: false });
    this.save();
    this.onChange();
  }

  remove(id: string): void {
    for (const chart of this.charts) chart.removeIndicators(this.onChart(id, chart));
    this.plugins.get(id)?.dispose();
    this.plugins.delete(id);
    this.compiled.delete(id);
    this.problems.delete(id);
    this.share();
    const at = this.scripts.findIndex((s) => s.id === id && !s.builtIn);
    if (at >= 0) this.scripts.splice(at, 1);
    this.save();
    this.onChange();
  }

  /** Sends every indicator the code of the others, so one can read another's lines with `ta.custom`. */
  private share(): void {
    const sources = Object.fromEntries(this.compiled);
    for (const plugin of this.plugins.values()) plugin.share(sources);
  }

  /** The timeframes read by the indicators that are on `chart`. */
  reads(chart: Chart): TimeFrame[] {
    return [...new Set([...this.plugins].filter(([id]) => this.onChart(id, chart).length > 0).flatMap(([, plugin]) => [...plugin.timeframes]))];
  }
}
