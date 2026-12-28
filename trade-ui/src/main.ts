import { ChartWidgetGrid, DEFAULT_GRID_SYNC, type ChartWidget, type GridLayout, type WidgetGridLayoutContent } from '@tradecanvas/chart/widget';
import { registerWidgetLocales } from '@tradecanvas/chart/widget/locales';
import type { TimeFrame } from '@tradecanvas/chart';
import './style.css';
import { TopBar } from './bar';
import { SHOWN_ZONE } from './clock';
import { ConnectScreen } from './connect';
import { openArchive } from './archiveSheet';
import { FreeCrosshair, scrollToLive } from './crosshair';
import { closeTopSheet, confirmSheet, h, ltr, money, openSheet, put, toast, tone } from './dom';
import { openIndicatorsSheet } from './editor';
import { marksOnly, Mt5Execution } from './execution';
import { icon } from './icons';
import { savePicture, type PictureOptions } from './picture';
import { playAlert, unlockSound } from './sound';
import { Library } from './library';
import { CHART_TIMEFRAMES, Market } from './market';
import { native } from './native';
import { TradePanel } from './panel';
import { explain, explainTrade } from './words';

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
  },
  look.bar,
  (open) => {
    look.bar = open;
    keepLook();
  },
);
const panel = new TradePanel(market, (symbol) => void active()?.setSymbol(symbol), accountSheet);
// The crosshair has no button: a long press on a chart turns it on, a short tap turns it off (crosshair.ts).
const crosshair = new FreeCrosshair(() => charts.keys(), (on) => {
  look.crosshair = on;
  keepLook();
});
const liveButton = h('button', { class: 'chart-button', title: 'کندل زنده', 'aria-label': 'رفتن به کندل زنده' }, icon('live'));
const tools = h('div', { class: 'chart-tools' }, panel.button, liveButton);
const screen = h('main', { class: 'trade-screen' }, bar.el, h('div', { class: 'stage' }, h('div', { class: 'chart-holder' }, chartBox, tools), panel.el));

liveButton.addEventListener('click', () => {
  if (!grid) return;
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
    const view = readView((name) => symbols.some((s) => s.name === name));
    const first = (view?.cells as Cell[] | undefined)?.[0];
    const watched = symbols.filter((s) => s.watched);
    const symbol = first?.symbol || (watched.find((s) => /^EURUSD/i.test(s.name)) ?? watched[0] ?? symbols[0]).name;
    const timeframe = first?.timeframe && CHART_TIMEFRAMES.includes(first.timeframe) ? first.timeframe : '5m';
    await market.knowClock([...new Set([symbol, ...watched.slice(0, 12).map((s) => s.name)])]);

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
  chart.connectExecution(new Mt5Execution(market, (error) => toast(explainTrade(error), true)));
  chart.on('executionError', () => {});
  // An alert that goes off makes its sound, and says what it is: on the headset when one is in use.
  chart.on('alertTriggered', ({ payload: alert }) => {
    toast(`هشدار: ${alert.message || alert.label || alert.symbol || 'قیمت به سطح رسید'}`);
    playAlert();
  });
  chart.on('indicatorAlert', ({ payload: alert }) => {
    toast(`هشدار ${alert.name}: ${alert.message}`);
    playAlert();
  });
  // A finger held on the chart pins a box of that bar's figures: not wanted here, and the chart has no switch for it.
  (chart as unknown as { interactionManager?: { setAltClickHandler?(handler: null): void } }).interactionManager?.setAltClickHandler?.(null);
  // A position's line keeps its close button only: reversing is in the position's sheet, where it asks first.
  chart.setTradingConfig({ lineButtons: { cancel: true, close: true, reverse: false, removeStops: true, trailStop: true, addStops: true } });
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
const keepView = (): void => {
  clearTimeout(saving);
  saving = window.setTimeout(save, 800);
};
document.addEventListener('visibilitychange', () => document.hidden && save());
/** What a chart shows changed: MetaTrader is told what to send, and the view is kept. */
function changed(): void {
  if (!keeping) return;
  market.setShown([...charts.keys()].map((widget) => ({ symbol: widget.getSymbol(), reads: library.reads(widget.getChart()) })));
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
