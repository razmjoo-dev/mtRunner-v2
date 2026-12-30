import type { ChartType, TimeFrame } from '@tradecanvas/chart';
import type { ChartWidget, ChartWidgetGrid, GridLayout } from '@tradecanvas/chart/widget';
import { h, ltr, openSheet, put } from './dom';
import { icon, type IconName } from './icons';
import { CHART_TIMEFRAMES } from './market';

/** One to four charts: rows and columns as the chart names them, and how each looks as a small picture (CSS grid areas). */
const LAYOUTS: [GridLayout, string, string][] = [
  ['1x1', 'یک نمودار', '"a"'],
  ['2x1', 'دو تا، زیر هم', '"a" "b"'],
  ['1x2', 'دو تا، کنار هم', '"a b"'],
  ['3x1', 'سه تا، زیر هم', '"a" "b" "c"'],
  ['1/2', 'یکی بالا، دو پایین', '"a a" "b c"'],
  ['1x3', 'سه تا، کنار هم', '"a b c"'],
  ['2x2', 'چهار تا، دو در دو', '"a b" "c d"'],
  ['4x1', 'چهار تا، زیر هم', '"a" "b" "c" "d"'],
];
/** The timeframes always in the bar; the others come in with one button, so the bar stays short. */
const MAIN_FRAMES: readonly TimeFrame[] = ['1m', '3m', '5m', '30m'];
const SYNCS = [
  ['symbol', 'نماد یکسان', 'با عوض‌کردن نماد، همهٔ نمودارها عوض می‌شوند.'],
  ['interval', 'تایم‌فریم یکسان', ''],
  ['time', 'حرکت هم‌زمان', 'با کشیدن یک نمودار، بقیه به همان زمان می‌روند.'],
  ['crosshair', 'نشانگر هم‌زمان', ''],
  ['drawings', 'ترسیم‌های مشترک', 'روی نمودارهای هم‌نماد.'],
] as const;
const TYPES: [ChartType, string][] = [
  ['candlestick', 'کندل استیک'], ['hollowCandle', 'کندل توخالی'], ['bar', 'میله‌ای'], ['heikinAshi', 'هیکن آشی'], ['smoothedHeikinAshi', 'هیکن آشی هموار'], ['line', 'خطی'], ['lineWithMarkers', 'خط + نشانگر'], ['stepLine', 'خط پله‌ای'], ['spline', 'منحنی هموار'], ['area', 'ناحیه‌ای'], ['stepArea', 'ناحیه پله‌ای'], ['hlcArea', 'ناحیه HLC'], ['baseline', 'خط مبنا'], ['volumeCandles', 'کندل‌های حجمی'], ['equivolume', 'اکوولیوم'], ['hiLo', 'سقف-کف'], ['hlcBars', 'میله‌های HLC'], ['columns', 'ستونی'], ['dots', 'نقطه‌ای'], ['renko', 'رنکو'], ['lineBreak', 'شکست خط'], ['kagi', 'کاگی'], ['pointAndFigure', 'نقطه و رقم'], ['rangeBars', 'کندل‌های رنج'],
];

export interface BarActions {
  grid(): ChartWidgetGrid | null;
  setLayout(layout: GridLayout): void;
  indicators(): void;
  /** The trading days the charts load back to: the value kept, and the new one typed in. */
  days(): number;
  loadDays(days: number): void;
  /** The picture of the charts: what goes in it, then saved. */
  picture(): void;
  account(): void;
  /** The data kept on the phone: save, update and delete. */
  data(): void;
  /** Something the saved view holds changed. */
  changed(): void;
  /** The demo account of the replay: its settings, its state, and its reset. */
  demo(): void;
  /** The assistant's connection to the chart (MCP): its address and token. */
  assistant(): void;
}

/** The bar over the chart: one row that scrolls sideways, in a drawer with its handle under it. */
export class TopBar {
  readonly el: HTMLElement;
  private readonly symbol = ltr('—', 'strong');
  private readonly symbolButton = h('button', { class: 'bar-symbol', onclick: () => this.press('toolbar.symbol') }, this.symbol);
  private readonly frames = new Map<TimeFrame, HTMLButtonElement>();
  /** The timeframes that are not in the bar until its button for them is pressed. */
  private readonly more: HTMLButtonElement;
  private readonly extra: HTMLButtonElement[] = [];
  private expanded = false;
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly layout: HTMLButtonElement;
  /** How many trading days back the chart loads: the history is paged in until they are all there. */
  private readonly days: HTMLInputElement = h('input', { class: 'days', type: 'number', min: '1', max: '400', inputmode: 'numeric', 'aria-label': 'روز معاملاتی', title: 'روز معاملاتی که لود می‌شود', onchange: () => this.actions.loadDays(Math.max(1, Math.min(400, Math.floor(Number(this.days.value) || 1)))) }) as HTMLInputElement;
  readonly status = h('button', { class: 'account', onclick: () => this.actions.account() });
  private readonly row: HTMLElement;
  private readonly handle: HTMLButtonElement;
  readonly handleText = h('span', { class: 'handle-text' });
  private frame = '';

  constructor(private readonly actions: BarActions, private open: boolean, private readonly onOpen: (open: boolean) => void) {
    const tool = (name: IconName, label: string, run: () => void) => h('button', { class: 'tool', onclick: run }, icon(name), h('span', {}, label));
    const part = (name: IconName, label: string, on: string) => tool(name, label, () => this.press(on));
    for (const timeframe of CHART_TIMEFRAMES) {
      const button = h('button', { class: 'frame', dir: 'ltr', onclick: () => void this.widget?.setTimeframe(timeframe) }, timeframe);
      this.frames.set(timeframe, button);
      if (!MAIN_FRAMES.includes(timeframe)) {
        button.hidden = true;
        this.extra.push(button);
      }
    }
    this.more = h('button', { class: 'frame more', dir: 'ltr', title: 'تایم‌فریم‌های بیشتر', 'aria-label': 'تایم‌فریم‌های بیشتر', 'aria-expanded': 'false', onclick: () => this.expand(!this.expanded) }, '…');
    this.undo = part('undo', 'واگرد', 'toolbar.undo');
    this.redo = part('redo', 'ازنو', 'toolbar.redo');
    this.layout = tool('layout', 'چند نمودار', () => this.layoutSheet());
    const gap = () => h('i', { class: 'gap' });
    this.row = h(
      'div',
      { class: 'bar-row' },
      this.symbolButton,
      gap(),
      ...MAIN_FRAMES.map((timeframe) => this.frames.get(timeframe)!),
      this.more,
      ...this.extra,
      gap(),
      this.layout,
      h('label', { class: 'days-label' }, h('span', {}, 'روز'), this.days),
      tool('code', 'اندیکاتورهای من', () => this.actions.indicators()),
      part('indicators', 'همهٔ اندیکاتورها', 'toolbar.indicators'),
      tool('candles', 'نوع نمودار', () => this.typeSheet()),
      part('compare', 'مقایسه', 'toolbar.compare'),
      this.undo,
      this.redo,
      part('bell', 'هشدارها', 'toolbar.alerts'),
      part('layers', 'اشیا', 'toolbar.objectTree'),
      part('replay', 'بازپخش', 'toolbar.replay'),
      tool('camera', 'عکس', () => this.actions.picture()),
      tool('wallet', 'حساب دمو', () => this.actions.demo()),
      tool('code', 'دستیار', () => this.actions.assistant()),
      tool('settings', 'تنظیمات', () => this.settingsSheet()),
      gap(),
      this.status,
    );
    this.handle = h('button', { class: 'handle', onclick: () => this.toggle() });
    this.el = h('header', { class: 'top' }, this.row, this.handle);
    this.toggle(open);
  }

  private get widget(): ChartWidget | null {
    return this.actions.grid()?.getActiveWidget() ?? null;
  }

  private cell(): HTMLElement | null {
    return this.widget ? document.querySelector<HTMLElement>('.chart .tcw-grid-cell-active') ?? document.querySelector<HTMLElement>('.chart .tcw-grid-cell') : null;
  }

  /** The chart's own toolbar is there but not seen: this bar presses its buttons, on the active chart. */
  private press(part: string): void {
    this.cell()?.querySelector<HTMLElement>(`.tcw-toolbar button[data-tcw-part~="${part}"]`)?.click();
  }

  toggle(open = !this.open): void {
    this.open = open;
    this.row.hidden = !open;
    this.handle.setAttribute('aria-expanded', String(open));
    this.handle.setAttribute('aria-label', open ? 'بستن نوار ابزار' : 'بازکردن نوار ابزار');
    put(this.handle, this.handleText, icon(open ? 'up' : 'down'));
    this.onOpen(open);
    this.frame = '';
    this.refresh();
  }

  /** The timeframes not in the bar: shown with their button, or hidden again. */
  private expand(on: boolean): void {
    this.expanded = on;
    for (const button of this.extra) button.hidden = !on;
    this.more.setAttribute('aria-expanded', String(on));
    this.more.textContent = on ? '‹' : '…';
  }

  refresh(): void {
    const { widget } = this;
    if (!widget) return;
    const symbol = widget.getSymbol();
    const timeframe = widget.getTimeframe();
    // A timeframe that is not in the bar shows on its button, so the one on the chart is always seen.
    const hidden = !MAIN_FRAMES.includes(timeframe);
    this.more.classList.toggle('on', hidden);
    if (!this.expanded) this.more.textContent = hidden ? timeframe : '…';
    if (this.symbol.textContent !== symbol) this.symbol.textContent = symbol;
    if (timeframe !== this.frame) {
      this.frame = timeframe;
      for (const [name, button] of this.frames) button.classList.toggle('on', name === timeframe);
      const on = this.frames.get(timeframe);
      const { left, right } = this.row.getBoundingClientRect();
      const at = on?.getBoundingClientRect();
      if (on && at && this.open && (at.left < left || at.right > right)) this.row.scrollTo({ left: on.offsetLeft - this.row.clientWidth / 2 + on.offsetWidth / 2 });
    }
    this.layout.classList.toggle('on', this.actions.grid()!.getLayout() !== '1x1');
    if (document.activeElement !== this.days) this.days.value = String(this.actions.days());
    for (const [button, part] of [[this.undo, 'undo'], [this.redo, 'redo']] as const) button.disabled = this.cell()?.querySelector<HTMLButtonElement>(`.tcw-toolbar [data-role="${part}"]`)?.disabled ?? true;
  }

  private layoutSheet(): void {
    const grid = this.actions.grid();
    if (!grid) return;
    const sheet = openSheet('چند نمودار');
    const draw = () => {
      const sync = grid.getSync();
      put(
        sheet.body,
        h('div', { class: 'layouts' }, ...LAYOUTS.map(([layout, name, areas]) =>
          h('button', { class: layout === grid.getLayout() ? 'on' : '', 'data-layout': layout, onclick: () => (this.actions.setLayout(layout), sheet.close()) }, h('span', { class: 'layout-look', dir: 'ltr', style: `grid-template-areas: ${areas.replace(/"/g, "'")}` }, ...[...new Set(areas.replace(/[" ]/g, ''))].map((area) => h('i', { style: `grid-area: ${area}` }))), name))),
        h('h3', {}, 'هماهنگی نمودارها'),
        ...SYNCS.map(([key, name, what]) =>
          h('div', { class: 'item flat' }, h('span', { class: 'grow' }, name, what && h('small', {}, what)), h('button', { class: `switch${sync[key] ? ' on' : ''}`, role: 'switch', 'aria-checked': String(sync[key]), 'aria-label': name, onclick: () => (grid.setSync({ [key]: !sync[key] }), this.actions.changed(), draw()) }))),
        h('p', { class: 'note' }, 'روی هر نمودار بزنید تا فعال شود؛ نماد، تایم‌فریم و ابزارهای نوار بالا برای نمودار فعال است.'),
      );
    };
    draw();
  }

  /** The chart settings: the library's panel, and the data kept on the phone (save, update, delete). */
  private settingsSheet(): void {
    const sheet = openSheet('تنظیمات');
    put(sheet.body, h('div', { class: 'types' },
      h('button', { onclick: () => (sheet.close(), this.press('toolbar.settings')) }, 'تنظیمات نمودار'),
      h('button', { onclick: () => (sheet.close(), this.actions.data()) }, 'داده‌های ذخیره‌شده'),
    ));
  }

  private typeSheet(): void {
    const { widget } = this;
    if (!widget) return;
    const sheet = openSheet('نوع نمودار');
    const now = widget.getChart().getChartType();
    put(sheet.body, h('div', { class: 'types' }, ...TYPES.map(([type, name]) => h('button', { class: type === now ? 'on' : '', onclick: () => (widget.getChart().setChartType(type), sheet.close()) }, name))));
  }
}
