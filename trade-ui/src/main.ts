import { ChartWidgetGrid, DEFAULT_GRID_SYNC, type ChartWidget, type GridLayout, type WidgetGridLayoutContent } from '@tradecanvas/chart/widget';
import { registerWidgetLocales } from '@tradecanvas/chart/widget/locales';
import type { TimeFrame } from '@tradecanvas/chart';
import './style.css';
import { TopBar } from './bar';
import { SHOWN_ZONE } from './clock';
import { ConnectScreen } from './connect';
import * as archive from './archive';
import { openArchive } from './archiveSheet';
import { FreeCrosshair, scrollToLive } from './crosshair';
import { closeTopSheet, confirmSheet, h, ltr, money, openSheet, put, readNumber, toast, tone } from './dom';
import { openDraftEditor, openIndicatorsSheet } from './editor';
import { marksOnly, Mt5Execution } from './execution';
import { icon } from './icons';
import { savePicture, type PictureOptions } from './picture';
import { playAlert, unlockSound } from './sound';
import { ReplayBoxAlerts, flagUp } from './replayAlerts';
import { Library } from './library';
import { CHART_TIMEFRAMES, Market } from './market';
import { native } from './native';
import { trades, type Trade } from './history';
import { TradePanel, ticketVolume } from './panel';
import { explain, explainTrade } from './words';
import { mcpToolList, runTool } from './mcp';
import indicatorDocs from '../docs/WRITING-INDICATORS.md?raw';
import { DemoAccount, DemoVenue, loadDemoSettings, saveDemoSettings, type DemoSettings } from './demo';
import { liveVenue, type Venue } from './venue';

const VIEW = 'mt5:view';
const LOOK = 'mt5:look';

const market = new Market();
const library = new Library();
const root = document.getElementById('app')!;
const connect = new ConnectScreen(market, () => goOffline());
put(root, connect.el);

/** What of the page itself is kept: the bar open, the crosshair on. */
const look: { bar: boolean; crosshair: boolean; days: number; picture: PictureOptions } = { bar: true, crosshair: false, days: 1, picture: { indicators: true, names: true } };
try {
  const kept = JSON.parse(localStorage.getItem(LOOK) ?? '{}') as Partial<typeof look>;
  Object.assign(look, kept, { picture: { indicators: true, names: true, ...kept.picture } });
} catch {
  // As it comes.
}
const keepLook = () => localStorage.setItem(LOOK, JSON.stringify(look));

let grid: ChartWidgetGrid | null = null;
let building = false;
/** The charts on the screen, each with its indicators' buttons over it. */
const charts = new Map<ChartWidget, HTMLElement>();
const active = (): ChartWidget | null => grid?.getActiveWidget() ?? null;
library.active = () => active()?.getChart() ?? null;
library.point = (symbol) => market.knownSpec(symbol)?.point ?? 0;
library.onChange = () => drawButtons();

const chartBox = h('div', { class: 'chart' });
const bar = new TopBar(
  {
    grid: () => grid,
    setLayout,
    indicators: () => openIndicatorsSheet(library),
    picture: pictureSheet,
    days: () => look.days,
    loadDays: (days) => void loadDays(days),
    account: accountSheet,
    data: () => openArchive(market),
    changed: () => changed(),
    demo: () => demoSheet(),
    assistant: () => assistantSheet(),
  },
  look.bar,
  (open) => {
    look.bar = open;
    keepLook();
  },
);
/** How each chart trades: on MetaTrader, or on the demo account while it replays. Declared before the panel reads them. */
const executions = new Map<ChartWidget, 'live' | 'demo'>();
let demo: DemoAccount | null = null;
let demoView: DemoVenue | null = null;
/** The venue the panel trades on: the demo account while the active chart replays, MetaTrader otherwise. */
const live = liveVenue(market);
const venueNow = (): Venue => {
  const widget = active();
  if (demoView && (market.offline || (widget && executions.get(widget) === 'demo'))) return demoView;
  return live;
};
/** Offline the market is closed: no live candle, no stream. The chart is told so (its session phase). */
const OFFLINE_PHASE = { phase: 'closed' as const, reason: 'آفلاین: داده‌های ذخیره‌شده' };
const panel = new TradePanel(market, venueNow, (symbol) => void active()?.setSymbol(symbol), accountSheet);
// The crosshair: a long press on a chart turns it on and a short tap turns it off (crosshair.ts). It has no button of its own.
const crosshair = new FreeCrosshair(() => charts.keys(), (on) => {
  look.crosshair = on;
  keepLook();
});
const liveButton = h('button', { class: 'chart-button', title: 'کندل زنده', 'aria-label': 'رفتن به کندل زنده' }, icon('live'));
// The drawing tools are the chart's own; this button opens them from beside the others, out of the bar.
const drawButton = h('button', { class: 'chart-button', title: 'ابزار رسم', 'aria-label': 'ابزار رسم' }, icon('draw'));
drawButton.addEventListener('click', () => (document.querySelector<HTMLElement>('.chart .tcw-grid-cell-active') ?? document.querySelector<HTMLElement>('.chart .tcw-grid-cell'))?.querySelector<HTMLElement>('.tcw-sidebar-fab')?.click());
// The pending order: an entry line drawn on the chart with its stop and target, as a position's lines are. ✓ sends it, ⇅ turns
// it to the other side, ✕ drops it.
const pendingButton = h('button', { class: 'chart-button', title: 'سفارش در انتظار', 'aria-label': 'سفارش در انتظار' }, icon('pending'));
const bracketConfirm = h('button', { class: 'chart-button ok', title: 'ثبت سفارش', 'aria-label': 'ثبت سفارش' }, icon('check'));
const bracketFlip = h('button', { class: 'chart-button', title: 'خرید یا فروش', 'aria-label': 'خرید یا فروش' }, icon('flip'));
const bracketCancel = h('button', { class: 'chart-button', title: 'لغو سفارش', 'aria-label': 'لغو سفارش' }, icon('cross'));
const bracketBar = h('div', { class: 'bracket-bar' }, bracketConfirm, bracketFlip, bracketCancel);
bracketBar.hidden = true;
const tools = h('div', { class: 'chart-tools' }, bracketBar, pendingButton, drawButton, panel.button, liveButton);
const screen = h('main', { class: 'trade-screen' }, bar.el, h('div', { class: 'stage' }, h('div', { class: 'chart-holder' }, chartBox, tools), panel.el));

pendingButton.addEventListener('click', () => {
  const widget = active();
  if (!widget) return;
  const chart = widget.getChart();
  if (chart.isBracketActive()) return chart.cancelBracket();
  const symbol = widget.getSymbol();
  const quantity = ticketVolume(symbol) ?? market.knownSpec(symbol)?.volumeMin;
  if (!quantity || !chart.startBracket('buy', undefined, { quantity })) toast('سفارش در انتظار الان ممکن نیست.', true);
  else toast('خط ورود را روی نمودار بکشید، سپس ✓ را بزنید.');
});
bracketConfirm.addEventListener('click', () => {
  const chart = active()?.getChart();
  if (chart && !chart.confirmBracket()) toast('سفارش فرستاده نشد: حجم یا قیمت را بررسی کنید.', true);
});
bracketFlip.addEventListener('click', () => {
  const chart = active()?.getChart();
  const draft = chart?.getBracket();
  if (!chart || !draft) return;
  chart.cancelBracket();
  chart.startBracket(draft.side === 'buy' ? 'sell' : 'buy', draft.entry, { quantity: draft.quantity });
});
bracketCancel.addEventListener('click', () => active()?.getChart().cancelBracket());

/**
 * The buttons stand at the bottom-left of the price pane: above the indicator panes, which they must not cover, and they move
 * with its height when a pane is resized. Above the replay's bar too.
 */
function placeTools(): void {
  const widget = active();
  const holder = tools.parentElement;
  const slot = widget?.getSlot('chart');
  if (!widget || !holder || !slot) return;
  const chart = widget.getChart();
  const placing = chart.isBracketActive();
  bracketBar.hidden = !placing;
  pendingButton.classList.toggle('on', placing);
  const plot = chart.getPlotRect();
  const origin = holder.getBoundingClientRect().top;
  let bottom = slot.getBoundingClientRect().top - origin + plot.y + plot.height;
  const replay = holder.querySelector<HTMLElement>('.tcw-replay-bar');
  if (replay) bottom = Math.min(bottom, replay.getBoundingClientRect().top - origin);
  tools.style.top = `${Math.max(0, bottom - tools.offsetHeight - 12)}px`;
}
setInterval(placeTools, 120);

liveButton.addEventListener('click', () => {
  if (!grid || market.offline) return;
  scrollToLive(grid, crosshair.enabled);
  toast('به کندل زنده رفتیم.');
});

unlockSound();

/** The trading day a bar is on, in Iran's time (the chart's zone). */
const tradingDay = (time: number): number => Math.floor((time + 12_600_000) / 86_400_000);

/**
 * Pages older bars in until the chart holds `days` trading days, from the oldest one it has. The indicators
 * then count from the first candle loaded, so the figures are the same whatever the number of days.
 */
async function loadDays(days: number): Promise<void> {
  look.days = days;
  keepLook();
  const widget = active();
  if (!widget) return;
  const chart = widget.getChart();
  const held = () => new Set(chart.getData().map((bar) => tradingDay(bar.time))).size;
  chart.setHistoryLoader((before, limit) => market.bars(widget.getSymbol(), widget.getTimeframe(), limit, before), { pageSize: 1000 });
  let rounds = 0;
  while (held() < days && rounds < 400 && chart.hasMoreHistory()) {
    rounds++;
    if ((await chart.loadMoreHistory()) === 0) break;
  }
  const got = held();
  toast(got < days ? `${got} روز معاملاتی لود شد؛ تاریخچهٔ بیشتری نیست.` : `${got} روز معاملاتی لود شد.`);
}

/** عکس از همهٔ نمودارها: اندیکاتورها و نام‌هایشان می‌توانند در عکس بمانند یا نمانند. */
function pictureSheet(): void {
  const sheet = openSheet('عکس از نمودار');
  const switches = h('div', { class: 'list' });
  const draw = () => {
    const row = (name: string, key: keyof PictureOptions, note: string) =>
      h('div', { class: 'item flat' }, h('span', { class: 'grow' }, name, h('small', {}, note)), h('button', { class: `switch${look.picture[key] ? ' on' : ''}`, role: 'switch', 'aria-checked': String(look.picture[key]), 'aria-label': name, onclick: () => {
                look.picture[key] = !look.picture[key];
                keepLook();
                draw();
              } }));
    put(switches, row('اندیکاتورها', 'indicators', 'خط‌ها و نشانه‌های اندیکاتورها در عکس بیایند.'), row('نام اندیکاتورها', 'names', 'اگر خاموش باشد، ردیف بالای نمودار (نام‌ها و OHLC) هم در عکس نمی‌آید.'));
  };
  draw();
  put(
    sheet.body,
    switches,
    h('button', {
      class: 'wide',
      onclick: () => {
        sheet.close();
        if (!grid) return;
        const path = savePicture(grid, look.picture);
        if (path) toast(`عکس ذخیره شد: ${path}`);
        else toast('عکس ذخیره نشد.', true);
      },
    }, 'ذخیره عکس'),
  );
}

function accountSheet(): void {
  if (market.offline) {
    void confirmSheet('حالت آفلاین', 'از داده‌های ذخیره‌شده نمودار کار می‌کنید و معامله‌ای ممکن نیست. به صفحهٔ ورود برگردید؟', 'خروج از آفلاین').then((yes) => {
      if (yes) location.reload();
    });
    return;
  }
  const facts = h('div', { class: 'list' });
  const draw = () => {
    const account = market.live?.account;
    const line = (name: string, value: string, cls = '') => h('div', { class: 'facts' }, h('span', {}, name), ltr(value, cls));
    put(
      facts,
      h('p', { class: market.canTrade ? 'note' : 'note bad' }, status()),
      ...(account
        ? [
            line('حساب', `${account.login} · ${account.demo ? 'Demo' : 'Real'}`),
            line('سرور', account.server),
            line('ساعت بروکر', clockText()),
            line('موجودی', `${money(account.balance, account.digits)} ${account.currency}`),
            line('ارزش لحظه‌ای', `${money(account.equity, account.digits)} ${account.currency}`),
            line('سود و زیان باز', money(account.profit, account.digits), tone(account.profit)),
            line('مارجین', money(account.margin, account.digits)),
            line('مارجین آزاد', money(account.free, account.digits)),
            line('سطح مارجین', account.margin > 0 ? `${account.level.toFixed(0)}%` : '—'),
            line('اهرم', `1:${account.leverage}`),
          ]
        : []),
    );
  };
  const sheet = openSheet('حساب', market.subscribe(draw));
  put(
    sheet.body,
    facts,
    h('button', { class: 'wide', onclick: () => native.openPrograms() }, 'برنامه‌ها و نصب'),
    h('button', {
      class: 'wide danger',
      onclick: async () => {
        if (!(await confirmSheet('قطع اتصال', 'متاتریدرِ پس‌زمینه بسته می‌شود. معامله‌های باز نزد بروکر می‌مانند؛ حد ضرر و حد سود آن‌ها هم فعال می‌ماند.', 'قطع اتصال'))) return;
        sheet.close();
        native.stop();
      },
    }, 'قطع اتصال و تغییر حساب'),
  );
  draw();
}

function clockText(): string {
  const { offset } = market.clock;
  if (offset === null) return '—';
  const minutes = Math.abs(offset) / 60;
  return `GMT${offset < 0 ? '-' : '+'}${Math.floor(minutes / 60)}${minutes % 60 ? `:${minutes % 60}` : ''}`;
}

function status(): string {
  if (market.offline) return 'آفلاین: داده‌های ذخیره‌شده، بدون معامله';
  if (!market.live) return market.state.phase === 'stopped' ? 'متاتریدر متوقف است.' : 'در انتظار متاتریدر…';
  if (!market.live.connected) return 'ارتباط با سرور بروکر قطع است.';
  return market.live.trading ? `معامله ممکن نیست: ${market.live.trading}` : 'متصل';
}

type Cell = WidgetGridLayoutContent['cells'][number] & { symbol?: string; timeframe?: TimeFrame };

/** The charts as they were left. A view of the app's first version, of one chart, is the first of one. */
function readView(known: (symbol: string) => boolean): WidgetGridLayoutContent | null {
  try {
    const kept = JSON.parse(localStorage.getItem(VIEW) ?? 'null') as (WidgetGridLayoutContent & { cells?: Cell[] }) | null;
    if (!kept) return null;
    const view: WidgetGridLayoutContent = kept.kind === 'grid' ? kept : { v: 1, kind: 'grid', layout: '1x1', sync: { ...DEFAULT_GRID_SYNC }, active: 0, cells: [kept as unknown as Cell] };
    const cells = view.cells as Cell[];
    // The chart's settings are kept on their own, each chart under its place (persistSettings). A layout's copy of `settings`
    // can be older, and restoring it would put back a setting the user changed. The scale mode is kept only by the layout.
    for (const cell of cells) delete (cell as unknown as Record<string, unknown>).settings;
    const good = cells.find((cell) => known(cell.symbol ?? ''));
    if (!good) return null;
    // Another broker does not have every symbol of the last one.
    for (const cell of cells) if (!known(cell.symbol ?? '')) cell.symbol = good.symbol;
    return view;
  } catch {
    return null;
  }
}

/** The charts from the data kept on the phone: no MetaTrader, no bridge. */
function goOffline(): void {
  market.goOffline(true);
  void build();
}

/** Builds the charts once MetaTrader is connected and its symbols are known, or offline from the saved data. */
async function build(): Promise<void> {
  building = true;
  try {
    const [symbols] = await Promise.all([market.loadSymbols(), library.loadAll()]);
    if (symbols.length === 0) throw new Error(market.offline ? 'هنوز داده‌ای روی دستگاه ذخیره نشده. اول با متاتریدر داده ذخیره کنید.' : 'بروکر هیچ نمادی نداده است.');
    // Offline, a chart shows only what was saved: a layout that points at a timeframe with no saved bars is not restored.
    const saved = market.offline ? await archive.list() : [];
    const hasSaved = (name: string | undefined, frame: string | undefined) => saved.some((s) => s.symbol === name && s.timeframe === frame);
    let view = readView((name) => symbols.some((s) => s.name === name));
    if (market.offline && (view?.cells as Cell[] | undefined)?.some((cell) => !hasSaved(cell.symbol, cell.timeframe))) view = null;
    const first = (view?.cells as Cell[] | undefined)?.[0];
    const watched = symbols.filter((s) => s.watched);
    const symbol = first?.symbol || (watched.find((s) => /^EURUSD/i.test(s.name)) ?? watched[0] ?? symbols[0]).name;
    const timeframe = market.offline
      ? (first?.timeframe && hasSaved(symbol, first.timeframe) ? first.timeframe : archive.SAVED_TIMEFRAMES.find((frame) => hasSaved(symbol, frame)) ?? '5m')
      : first?.timeframe && CHART_TIMEFRAMES.includes(first.timeframe) ? first.timeframe : '5m';
    await market.knowClock([...new Set([symbol, ...watched.slice(0, 12).map((s) => s.name)])]);
    if (market.offline) demoAccount();
    liveButton.hidden = market.offline;

    put(root, screen);
    registerWidgetLocales();
    let loaded!: () => void;
    const ready = new Promise<void>((resolve) => (loaded = resolve));
    grid = new ChartWidgetGrid(chartBox, {
      layout: '1x1',
      bar: false,
      onChartAdd: adopt,
      onActiveChange: () => {
        refresh();
        library.onChange();
      },
      widget: {
        feed: market.feed,
        symbol,
        timeframe,
        timeframes: CHART_TIMEFRAMES,
        symbols: watched.slice(0, 60).map((s) => ({ symbol: s.name, description: s.description })),
        locale: 'fa',
        theme: 'dark',
        historyLimit: 1500,
        historyPageSize: 1000,
        persistSettings: true,
        plugins: library.latest().map((plugin) => ({ kind: 'indicator' as const, plugin })),
        // Orders and the account have this app's own panel, in reach of a thumb.
        features: { accountPanel: false, orderTicket: false, tradeButtons: false, bracketOrders: false, 'toolbar.trade': false, 'menu.chart.order': false, 'menu.chart.orderTicket': false, 'menu.chart.timezone': false, layouts: false, shareView: false, themeToggle: false, fullscreen: false, dragDropImport: false, goToDate: false, statusBar: false, symbolInfo: false },
        onReady: () => loaded(),
      },
    });
    await ready;
    if (view) await grid.restoreLayout(view).catch(() => {});
    // The charts are as they were left.
    for (const widget of charts.keys()) settle(widget);
    market.onIntervalBars = (symbol, timeframe, bars) => {
      for (const widget of charts.keys()) {
        // Only what goes on from the bars the chart has: with a gap between, it fetches them itself.
        const held = symbol === widget.getSymbol() ? widget.getChart().getIntervalSeries(timeframe) : null;
        if (held && held.length > 0 && bars[0].time <= held[held.length - 1].time) widget.getChart().updateIntervalSeries(timeframe, bars);
      }
    };
    // The crosshair as it was left: on, the charts hold still and the finger moves the line.
    if (look.crosshair) crosshair.toggle(true);
    keeping = true;
    changed();
  } catch (error) {
    toast(explain(error), true);
    grid?.destroy();
    grid = null;
    charts.clear();
    library.charts.clear();
    put(root, connect.el);
    market.goOffline(false);
    setTimeout(() => (building = false, refresh()), 5000);
    return;
  }
  building = false;
  refresh();
}

/** A chart was added: trading, the user's indicators and this page's own ways go on it. */
function adopt(widget: ChartWidget): void {
  const chart = widget.getChart();
  const over = h('div', { class: 'over', dir: 'ltr' });
  widget.getSlot('chart')?.append(over);
  // زیر دکمه‌ها: نشانگر روشن، دکمه‌های اندیکاتور را از دسترس بیرون نمی‌کند.
  crosshair.attach(widget);
  charts.set(widget, over);
  library.charts.add(chart);
  executions.set(widget, market.offline ? 'demo' : 'live');
  chart.connectExecution(market.offline ? demoAccount() : new Mt5Execution(market, (error) => toast(explainTrade(error), true)));
  if (market.offline) {
    chart.setSessionPhase(OFFLINE_PHASE);
    // The phase belongs to the symbol: a new symbol starts without one, so it is said again.
    chart.on('symbolChange', () => chart.setSessionPhase(OFFLINE_PHASE));
  }
  // Offline the older bars come from the saved data, a page at a time, as the chart scrolls back: none is left out at the start.
  if (market.offline) chart.setHistoryLoader((before, limit) => archive.bars(widget.getSymbol(), widget.getTimeframe() as TimeFrame, limit, before), { pageSize: 1000 });
  // A replay switches the chart to the demo account, and the end of it back to MetaTrader.
  chart.on('replayState', ({ payload }) => {
    if (payload.state === 'stopped') replayBoxes.get(widget)?.reset();
    syncExecution(widget);
  });
  // The box alerts, in a replay: the chart tells none of an indicator's channels while it replays.
  chart.on('replayStep', ({ payload }) => replayBoxAlerts(widget, payload));
  chart.on('executionError', () => {});
  // An alert that goes off makes its sound, and says what it is: on the headset when one is in use.
  chart.on('alertTriggered', ({ payload: alert }) => {
    const text = alert.message || alert.label || alert.symbol || 'قیمت به سطح رسید';
    toast(`هشدار: ${text}`);
    native.alert('هشدار نمودار', text);
    playAlert();
  });
  chart.on('indicatorAlert', ({ payload: alert }) => {
    toast(`هشدار ${alert.name}: ${alert.message}`);
    native.alert(`هشدار ${alert.name}`, alert.message);
    playAlert();
  });
  // A finger held on the chart pins a box of that bar's figures: not wanted here, and the chart has no switch for it.
  (chart as unknown as { interactionManager?: { setAltClickHandler?(handler: null): void } }).interactionManager?.setAltClickHandler?.(null);
  // A position's line keeps its close button only: reversing is in the position's sheet, where it asks first.
  chart.setTradingConfig({ enabled: true, lineButtons: { cancel: true, close: true, reverse: false, removeStops: true, trailStop: true, addStops: true } });
  // The chart drops a confirmation of a position whenever the positions are said again. Their marks move with every tick, so
  // only a change of the positions themselves may drop it (see Mt5Execution.publish).
  const pending = widget as unknown as { dropConfirmation(about?: string): void };
  const dropConfirmation = pending.dropConfirmation.bind(widget);
  pending.dropConfirmation = (about?: string) => {
    if (about === 'position' && marksOnly.on) return;
    dropConfirmation(about);
  };
  // Profit on the chart's tags is money, not a price: the chart writes it in the symbol's decimals each time it learns them.
  const inMoney = () => chart.setTradingConfig({ pricePrecision: undefined });
  chart.on('symbolInfoChange', () => queueMicrotask(inMoney));
  inMoney();
  for (const event of ['indicatorAdd', 'indicatorRemove', 'stateChange', 'symbolChange', 'timeframeChange'] as const) chart.on(event, changed);
  // A Chart Setting changed: its own store keeps it, and the view (the scale mode among it) is kept now as well.
  widget.onSettingsChange(() => {
    if (keeping) keepView();
  });
  settle(widget);
}

/** Iran's time; the crosshair, its "+" and the chart holding still are the crosshair's own. */
function settle(widget: ChartWidget): void {
  const now = widget.getSettings();
  if (now.timezone !== SHOWN_ZONE) widget.setSettings({ timezone: SHOWN_ZONE });
}

/** The timeframes new charts start on, each the first that no other chart shows. */
const SPREAD: TimeFrame[] = ['15m', '1h', '4h', '5m', '1m', '1d'];
function setLayout(layout: GridLayout): void {
  if (!grid) return;
  const before = new Set(charts.keys());
  const back = grid.captureLayout().cells.length;
  const symbol = active()!.getSymbol();
  const index = grid.getActiveIndex();
  grid.setLayout(layout);
  const now = grid.getWidgets();
  for (const widget of [...charts.keys()]) {
    if (now.includes(widget)) continue;
    library.charts.forEach((chart) => !now.some((w) => w.getChart() === chart) && library.charts.delete(chart));
    crosshair.detach(widget);
    charts.delete(widget);
  }
  const shown = new Set<TimeFrame>(now.filter((widget) => before.has(widget)).map((widget) => widget.getTimeframe()));
  now.forEach((widget, i) => {
    // One that was put away comes back as it was; a new one is the same symbol on another timeframe.
    if (before.has(widget) || i < back) return;
    const timeframe = SPREAD.find((tf) => !shown.has(tf)) ?? '5m';
    shown.add(timeframe);
    void widget.setSymbol(symbol);
    void widget.setTimeframe(timeframe);
  });
  if (index < now.length) grid.setActive(index);
  // Those that come back bring their settings along.
  for (const wait of [0, 1500]) setTimeout(() => [...charts.keys()].forEach(settle), wait);
  changed();
}

let keeping = false;
let saving = 0;
const save = () => {
  if (keeping && grid) localStorage.setItem(VIEW, grid.getLayoutContent());
};
/** The view is kept a moment after the last change: one write, not one per change. */
setInterval(() => void markTrades(), 20_000);
const keepView = (): void => {
  clearTimeout(saving);
  saving = window.setTimeout(save, 800);
};
document.addEventListener('visibilitychange', () => document.hidden && save());
/** The money a move of one in price is worth for one unit here: what MetaTrader counts (tick value over tick size, else the contract). */
const worthSet = new Map<ChartWidget, string>();
function worthOf(widget: ChartWidget): void {
  const symbol = widget.getSymbol();
  void market.spec(symbol).then((spec) => {
    const worth = spec.tickSize > 0 && spec.tickValue > 0 ? spec.tickValue / spec.tickSize : spec.contract;
    if (!(worth > 0)) return;
    const key = `${symbol}|${worth}`;
    // The chart answers a market change with a change of its state: only a new worth is said.
    if (worthSet.get(widget) === key) return;
    worthSet.set(widget, key);
    // Only the worth is said: the market type is the one the symbols of MetaTrader trade as (no exchange rules).
    widget.getChart().setMarket({ type: 'forex', contractMultiplier: worth });
  }, () => {});
}

/** The trades of the charts, as MetaTrader shows them: a dashed line from open to close (green: the target, red: the stop, grey: by hand), and the fills marked. */
const TRADE_LINE = 'trade: ';
const tradesShown = new Map<ChartWidget, string>();
let tradesBusy = false;
let tradesAt = 0;
const lineColor = (by: 'stop' | 'target' | 'manual'): string => (by === 'stop' ? '#ef5350' : by === 'target' ? '#26a69a' : '#97a0ae');
async function markTrades(): Promise<void> {
  // The history is asked for at most every few seconds, and not again while it is on its way.
  if (tradesBusy || !keeping || charts.size === 0 || Date.now() - tradesAt < 5000) return;
  tradesBusy = true;
  tradesAt = Date.now();
  try {
    const closed: Trade[] = [];
    if (market.live?.connected) closed.push(...trades(await live.history(365)).map((t) => ({ ...t, key: `live:${t.key}` })));
    if (demoView) closed.push(...trades(await demoView.history(0)).map((t) => ({ ...t, key: `demo:${t.key}` })));
    for (const widget of charts.keys()) {
      const symbol = widget.getSymbol();
      const mine = closed.filter((t) => t.symbol === symbol);
      const signature = JSON.stringify(mine.map((t) => [t.key, t.openTime, t.closeTime, t.open, t.close, t.stop, t.target, t.by, t.net]));
      if (tradesShown.get(widget) === signature) continue;
      tradesShown.set(widget, signature);
      const chart = widget.getChart();
      const old = chart.getDrawings().filter((d) => d.name?.startsWith(TRADE_LINE)).map((d) => d.id);
      if (old.length > 0) {
        chart.setDrawingsLocked(old, false);
        chart.removeDrawings(old);
      }
      for (const t of mine) {
        chart.addDrawing({
          type: 'trendLine',
          anchors: [{ time: t.openTime * 1000, price: t.open }, { time: t.closeTime * 1000, price: t.close }],
          style: { color: lineColor(t.by), lineWidth: 1, lineStyle: 'dashed' },
          locked: true,
          name: TRADE_LINE + t.key,
        });
      }
      // The fills are marked as MetaTrader marks them; one that the chart has already is not marked again.
      const have = new Set(chart.getFills().map((f) => `${Math.floor(f.time / 1000)}|${f.price}|${f.side}`));
      for (const t of mine) {
        const opening = { side: t.side as 'buy' | 'sell', time: t.openTime, price: t.open, pnl: undefined, reason: 'order' as const, kind: 'open' };
        const closing = { side: (t.side === 'buy' ? 'sell' : 'buy') as 'buy' | 'sell', time: t.closeTime, price: t.close, pnl: t.profit, reason: (t.by === 'stop' ? 'stopLoss' : t.by === 'target' ? 'takeProfit' : 'close') as 'stopLoss' | 'takeProfit' | 'close', kind: 'close' };
        for (const mark of [opening, closing]) {
          if (have.has(`${mark.time}|${mark.price}|${mark.side}`)) continue;
          chart.addFill({ orderId: `${t.key}:${mark.kind}`, symbol, side: mark.side, price: mark.price, quantity: t.volume, time: mark.time * 1000, positionId: t.key, pnl: mark.pnl, reason: mark.reason });
        }
      }
    }
  } catch {
    // The history did not come (MetaTrader is not answering): the marks wait for the next try.
  } finally {
    tradesBusy = false;
  }
}

/** The box alerts of Hoshdar Box MTF (hboxMTF): one for each timeframe whose input is on, made from the indicator's own inputs. */
const BOX_ALERTS = [
  { key: 'boxM1', on: 'InpM1Alert', text: 'InpM1AlertText', label: 'M1' },
  { key: 'boxM3', on: 'InpM3Alert', text: 'InpM3AlertText', label: 'M3' },
  { key: 'boxM5', on: 'InpM5Alert', text: 'InpM5AlertText', label: 'M5' },
  { key: 'boxM30', on: 'InpM30Alert', text: 'InpM30AlertText', label: 'M30' },
];
/** The alert each chart holds for an indicator's timeframe: `instanceId|key` → alert id. */
const boxAlerts = new Map<ChartWidget, Map<string, string>>();
/** An input's value of an indicator: what it was set to, else its default. */
function indicatorInput(indicator: { params: Record<string, unknown>; descriptor: { inputs?: object } }, name: string): unknown {
  return indicator.params[name] ?? (indicator.descriptor.inputs?.[name as keyof typeof indicator.descriptor.inputs] as { default?: unknown } | undefined)?.default;
}
/** The box alerts each chart tells during a replay, by what the replay has told already. */
const replayBoxes = new WeakMap<ChartWidget, ReplayBoxAlerts>();
/**
 * A replay step: the box alerts of hboxMTF whose box is made on the bar shown are told as the live ones are (sound, the phone's
 * notification, a toast). The chart itself does not tell an indicator's channels during a replay.
 */
function replayBoxAlerts(widget: ChartWidget, step: { barIndex: number; time: number; cause?: 'play' | 'seek' | 'series' }): void {
  const chart = widget.getChart();
  const told = replayBoxes.get(widget) ?? new ReplayBoxAlerts();
  replayBoxes.set(widget, told);
  const candidates: { id: string; flagged: boolean }[] = [];
  const messages = new Map<string, string>();
  for (const indicator of chart.getActiveIndicators().filter((active) => active.id === 'hboxMTF')) {
    const entry = chart.getIndicatorOutput(indicator.instanceId)?.series?.[step.barIndex];
    for (const { key, on, text, label } of BOX_ALERTS) {
      if (indicatorInput(indicator, on) !== true) continue;
      const id = `${indicator.instanceId}|${key}`;
      candidates.push({ id, flagged: flagUp(entry, key) });
      messages.set(id, `${label}: ${String(indicatorInput(indicator, text) ?? '')}`);
    }
  }
  for (const id of told.due(step, candidates)) {
    const text = messages.get(id) ?? 'باکس جدید';
    toast(`هشدار: ${text}`);
    native.alert('هشدار نمودار', text);
    playAlert();
  }
}
/** Keeps the box alerts as the hboxMTF inputs say: made when a timeframe is switched on, its words kept, removed when it goes off. */
function syncBoxAlerts(widget: ChartWidget): void {
  const chart = widget.getChart();
  const held = boxAlerts.get(widget) ?? new Map<string, string>();
  boxAlerts.set(widget, held);
  const indicators = chart.getActiveIndicators().filter((indicator) => indicator.id === 'hboxMTF');
  const live = new Set<string>();
  const inputs = indicatorInput;
  for (const indicator of indicators) {
    for (const { key, on, text, label } of BOX_ALERTS) {
      const id = `${indicator.instanceId}|${key}`;
      const message = `${label}: ${String(inputs(indicator, text) ?? '')}`;
      const existing = held.get(id);
      const made = existing !== undefined && chart.getAlerts().some((alert) => alert.id === existing);
      if (inputs(indicator, on) !== true) {
        if (made) chart.removeAlert(existing!);
        held.delete(id);
        continue;
      }
      live.add(id);
      if (made) {
        if (chart.getAlerts().find((alert) => alert.id === existing)?.message !== message) chart.updateAlert(existing!, { message });
        continue;
      }
      // Every time a box is made: no end to it.
      const alert = chart.createAlert({ on: { indicator: indicator.instanceId, condition: key }, trigger: 'everyTime', message, label: `هشدارباکس ${label}` });
      if (alert) held.set(id, alert);
    }
  }
  // An indicator that went has its alerts go with it.
  for (const [id, alert] of held) {
    if (live.has(id) || indicators.some((indicator) => id.startsWith(`${indicator.instanceId}|`))) continue;
    if (chart.getAlerts().some((a) => a.id === alert)) chart.removeAlert(alert);
    held.delete(id);
  }
}
setInterval(() => { if (keeping) for (const widget of charts.keys()) syncBoxAlerts(widget); }, 2000);

/** Offline the demo account has no live price: each chart's last saved close is its mark, unless a replay gives the prices. */
const offlineMark = new Map<ChartWidget, string>();
async function offlineMarks(): Promise<void> {
  for (const widget of charts.keys()) {
    if (executions.get(widget) !== 'demo' || widget.getChart().isReplayActive() || !demo) continue;
    const symbol = widget.getSymbol();
    const frame = widget.getTimeframe() as TimeFrame;
    const [last] = await archive.bars(symbol, frame, 1);
    if (!last) continue;
    const key = `${last.time}|${last.close}`;
    if (offlineMark.get(widget) === key) continue;
    offlineMark.set(widget, key);
    demo.setMarkPrice(last.close, last.time, symbol);
  }
}

/** What a chart shows changed: MetaTrader is told what to send, and the view is kept. */
function changed(): void {
  if (!keeping) return;
  void markTrades();
  if (market.offline) void offlineMarks();
  if (market.offline) for (const symbol of new Set([...charts.keys()].map((widget) => widget.getSymbol()))) void archive.warm(symbol);
  market.setShown([...charts.keys()].map((widget) => ({ symbol: widget.getSymbol(), reads: library.reads(widget.getChart()) })));
  for (const widget of charts.keys()) worthOf(widget);
  for (const symbol of new Set([...charts.keys()].map((widget) => widget.getSymbol()))) void market.spec(symbol).then(refresh, () => {});
  keepView();
  library.onChange();
}

/** The small buttons an indicator has on its chart, at the top right beside the prices. */
function drawButtons(): void {
  for (const [widget, over] of charts) {
    const chart = widget.getChart();
    const boxes = chart.getActiveIndicators().flatMap(({ id, instanceId }) => {
      const buttons = library.buttonsOf(id);
      const params = chart.getIndicatorConfig(instanceId)?.params ?? {};
      const inputs = (chart.getIndicatorInputs(id)?.params ?? {}) as Record<string, unknown>;
      const value = (name: string): unknown => params[name] ?? inputs[name];
      if (!buttons || (buttons.show && value(buttons.show) === false)) return [];
      return [{ instanceId, items: buttons.items.map((item) => ({ ...item, on: value(item.input) !== false, css: String((item.colorInput && value(item.colorInput)) ?? item.color ?? '#97a0ae') })) }];
    });
    const now = JSON.stringify(boxes);
    if (over.dataset.now !== now) {
      over.dataset.now = now;
      put(over, ...boxes.map(({ instanceId, items }) => h('div', { class: 'indicator-buttons' }, ...items.map(({ input, label, on, css }) => h('button', { class: on ? 'on' : '', 'aria-pressed': String(on), style: `--own: ${css}`, onclick: () => chart.updateIndicator(instanceId, { [input]: !on }) }, label)))));
    }
    const plot = chart.getPlotRect();
    const { x, width } = plot;
    // On a small chart the price of each bar leaves no room for the bars: its name and change alone.
    const narrow = width < 230;
    if (over.classList.toggle('narrow', narrow) !== (over.dataset.narrow === 'true')) {
      over.dataset.narrow = String(narrow);
      chart.setLegend({ showOHLC: !narrow, showVolume: !narrow });
    }
    over.classList.toggle('thin', width < 160);
    if (boxes.length > 0) {
      over.style.left = `${x}px`;
      over.style.width = `${width}px`;
      // زیر راهنمای نمودار و روی اسم اندیکاتورها نمی‌نشینند: پایین-چپ قیمت، بالای محور زمان.
      over.style.top = `${plot.y + plot.height - 36}px`;
    }
  }
}

/** The demo account of the session: a reset makes a new one with the settings given. */
function demoAccount(): DemoAccount {
  if (!demo) newDemo(loadDemoSettings());
  return demo!;
}

function newDemo(settings: DemoSettings): DemoAccount {
  const account = new DemoAccount(settings, (symbol) => market.knownSpec(symbol)?.point ?? 0.01, () => {
    toast('کال مارجین: همهٔ معامله‌های دمو بسته شد و معامله متوقف شد. برای ادامه، حساب را ریست کنید.', true);
    playAlert();
    panel.refresh();
  });
  demo = account;
  demoView = new DemoVenue(account);
  for (const event of ['account', 'positions', 'orders'] as const) account.on(event, () => panel.refresh());
  return account;
}

/** A chart trades on the demo account while it replays, and on MetaTrader otherwise. One chart at a time has the demo account. */
function syncExecution(widget: ChartWidget): void {
  const chart = widget.getChart();
  // Offline there is no MetaTrader: the charts trade on the demo account, as a replay does.
  const want: 'live' | 'demo' = market.offline || chart.isReplayActive() ? 'demo' : 'live';
  if (executions.get(widget) === want) return;
  if (want === 'demo' && !market.offline && [...executions].some(([other, mode]) => other !== widget && mode === 'demo')) {
    toast('حساب دمو فقط روی یک نمودار بازپخش می‌شود؛ این نمودار روی متاتریدر می‌ماند.', true);
    return;
  }
  executions.set(widget, want);
  chart.disconnectExecution();
  chart.connectExecution(want === 'demo' ? demoAccount() : new Mt5Execution(market, (error) => toast(explainTrade(error), true)));
  panel.refresh();
}

/** Starts the demo account afresh with these settings: its positions, orders and history go. */
function resetDemo(settings: DemoSettings): void {
  const widgets = [...executions].filter(([, mode]) => mode === 'demo').map(([widget]) => widget);
  for (const widget of widgets) widget.getChart().disconnectExecution();
  demo?.dispose();
  const next = newDemo(settings);
  for (const widget of widgets) widget.getChart().connectExecution(next);
  for (const widget of charts.keys()) widget.getChart().clearFills();
  panel.refresh();
}

/** The demo account: its settings (capital, leverage, margin call, commission, spread), its state, reset and history. */
native.mcpTools(JSON.stringify(mcpToolList()));

/** The MCP server on the phone calls this for each tool: the chart runs it and the answer goes back to the app. */
window.tcMcp = (reqId, name, argsJson) => {
  let out: { ok: boolean; result?: unknown; error?: string };
  try {
    const result = runTool(name, JSON.parse(argsJson || '{}') as Record<string, unknown>, { active, symbols: () => market.symbolNames(), timeframes: () => CHART_TIMEFRAMES, indicatorDocs: () => indicatorDocs, draftIndicator: (code) => openDraftEditor(library, code) });
    out = { ok: true, result };
  } catch (error) {
    out = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  native.mcpDone(reqId, JSON.stringify(out));
};

/** The assistant's connection: the address and the token the assistant needs (MCP over the phone's loopback). */
function assistantSheet(): void {
  const info = native.mcpInfo();
  const sheet = openSheet('دستیار (MCP)', () => {});
  if (!info) {
    put(sheet.body, h('p', { class: 'note bad' }, 'سرور دستیار روی این گوشی روشن نیست؛ صفحهٔ نمودار را باز نگه دارید.'));
    return;
  }
  const copy = (value: string) => () => void navigator.clipboard?.writeText(value).then(() => toast('کپی شد'), () => toast('کپی نشد', true));
  put(
    sheet.body,
    h('p', {}, 'این دو مقدار را در نانوموز (Connections، MCP servers) وارد کنید: آدرس را به‌عنوان URL و توکن را به‌عنوان هدر Authorization با مقدار Bearer.'),
    h('p', { dir: 'ltr' }, h('code', {}, info.url)),
    h('button', { onclick: copy(info.url) }, 'کپی آدرس'),
    h('p', { dir: 'ltr' }, h('code', {}, `Authorization: Bearer ${info.token}`)),
    h('button', { onclick: copy(`Bearer ${info.token}`) }, 'کپی توکن'),
    h('p', { class: 'note' }, 'تا وقتی این صفحه باز است، دستیار به نمودار دسترسی دارد. دستیار فقط نماد، تایم‌فریم و ورودی اندیکاتور را عوض می‌کند و هیچ معامله‌ای نمی‌فرستد.'),
  );
}

function demoSheet(): void {
  const kept = loadDemoSettings();
  const account = demoAccount();
  const listener = () => draw();
  const events = ['account', 'positions', 'orders'] as const;
  const sheet = openSheet('حساب دمو', () => {
    for (const event of events) account.off(event, listener);
  });
  const input = (value: number) => h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', autocomplete: 'off', value: String(value) });
  const capital = input(kept.capital);
  const leverage = input(kept.leverage);
  const call = input(kept.callPercent);
  const commission = input(kept.commission);
  const spread = input(kept.spreadPoints);
  const state = h('div', { class: 'facts' });
  const field = (label: string, control: HTMLElement) => h('label', { class: 'field' }, h('span', {}, label), control);
  const number = (control: HTMLInputElement, name: string, min: number, max = Infinity): number | undefined => {
    const value = readNumber(control.value);
    if (value === null || !Number.isFinite(value) || value < min || value > max) {
      toast(`${name} را درست وارد کنید.`, true);
      control.focus();
      return undefined;
    }
    return value;
  };
  const draw = () => {
    const account = demo?.getAccount();
    put(
      state,
      h('span', {}, demo?.halted ? 'وضعیت: کال مارجین، معامله متوقف' : 'وضعیت: آماده'),
      account && h('small', {}, `موجودی ${money(account.balance, 2)} · ارزش ${money(account.equity, 2)} · مارجین ${money(account.marginUsed, 2)}`),
      h('small', {}, demoView ? `${demo!.fills.length} معاملهٔ ثبت‌شده در تاریخچه` : 'حساب هنوز ساخته نشده است.'),
    );
  };
  draw();
  for (const event of events) account.on(event, listener);
  put(
    sheet.body,
    h('p', { class: 'note' }, 'معاملهٔ دمو فقط وقتی بازپخش فعال است ممکن است. هیچ‌چیزی به متاتریدر فرستاده نمی‌شود، و نگه‌داشتن نمودار در بازپخش، پایین‌ترین قیمت را هم ثبت می‌کند.'),
    state,
    h('div', { class: 'fields two' }, field('سرمایهٔ اولیه (دلار)', capital), field('اهرم', leverage)),
    h('div', { class: 'fields two' }, field('کال مارجین: ٪ ضرر از سرمایه', call), field('کمیسیون هر لات (دلار)', commission)),
    field('اسپرد (پوینت)', spread),
    h('button', {
      class: 'wide main',
      onclick: () => {
        const capitalValue = number(capital, 'سرمایه', 1);
        const leverageValue = number(leverage, 'اهرم', 1, 1000);
        const callValue = number(call, 'کال مارجین', 0, 100);
        const commissionValue = number(commission, 'کمیسیون', 0);
        const spreadValue = number(spread, 'اسپرد', 0);
        if (capitalValue === undefined || leverageValue === undefined || callValue === undefined || commissionValue === undefined || spreadValue === undefined) return;
        const next: DemoSettings = { capital: capitalValue, leverage: leverageValue, callPercent: callValue, commission: commissionValue, spreadPoints: spreadValue };
        saveDemoSettings(next);
        resetDemo(next);
        toast('حساب دمو با تنظیمات تازه ریست شد.');
      },
    }, 'ذخیره و ریست حساب'),
    h('button', { class: 'wide', onclick: () => { resetDemo(loadDemoSettings()); toast('حساب دمو ریست شد.'); } }, 'ریست حساب با تنظیمات ذخیره‌شده'),
    h('button', {
      class: 'wide danger',
      onclick: () => {
        demo?.clearHistory();
        for (const widget of charts.keys()) widget.getChart().clearFills();
        toast('تاریخچهٔ دمو پاک شد.');
        draw();
      },
    }, 'پاک کردن تاریخچه'),
  );
}

let account = '';
function refresh(): void {
  const live = market.live;
  if (!grid && !building && (live?.connected || market.offline)) void build();
  if (grid && !market.offline && market.state.phase === 'stopped') return void location.reload();
  if (!grid || !keeping) return;
  // Another account: other symbols, other rules.
  const now = live?.connected ? `${live.account.login}@${live.account.server}` : account;
  if (account && now !== account) return void location.reload();
  account = now;

  const widget = active()!;
  panel.setSymbol(widget.getSymbol());
  panel.refresh();
  bar.refresh();
  drawButtons();
  const dot = () => h('i', { class: `dot ${market.canTrade ? 'ok' : live?.connected ? 'warn' : 'off'}` });
  put(bar.status, dot(), live?.connected ? ltr(live.account.login) : status(), live && ltr(`${money(live.account.equity, live.account.digits)} ${live.account.currency}`), live && live.positions.length > 0 && ltr(money(live.account.profit, live.account.digits), tone(live.account.profit)));
  put(bar.handleText, dot(), live?.connected ? ltr(`${widget.getSymbol()} · ${widget.getTimeframe()}`) : status());
}
market.subscribe(refresh);
market.clock.onChange = () => {
  // Every bar on the charts is at another time than was thought.
  save();
  location.reload();
};
refresh();

/** For the phone's back button: true when the page had something to close. */
(window as unknown as { __back: () => boolean }).__back = closeTopSheet;
