import type { DataFeed, FeedSubscriber, OHLCBar, SymbolInfo, TimeFrame } from '@tradecanvas/chart';
import { BrokerClock } from './clock';
import { native, type NativeState, EMPTY_STATE } from './native';
import * as archive from './archive';

/** A bar as the expert advisor writes it: time in seconds, open, high, low, close, tick volume. */
type RawBar = [number, number, number, number, number, number];

export interface Account {
  login: string;
  name: string;
  server: string;
  company: string;
  currency: string;
  digits: number;
  demo: boolean;
  hedging: boolean;
  leverage: number;
  balance: number;
  credit: number;
  equity: number;
  profit: number;
  margin: number;
  free: number;
  level: number;
}

export interface Position {
  ticket: string;
  symbol: string;
  side: 'buy' | 'sell';
  volume: number;
  open: number;
  price: number;
  sl: number;
  tp: number;
  profit: number;
  swap: number;
  time: number;
}

export interface PendingOrder {
  ticket: string;
  symbol: string;
  side: 'buy' | 'sell';
  type: 'limit' | 'stop' | 'stopLimit';
  volume: number;
  initial: number;
  price: number;
  limit: number;
  sl: number;
  tp: number;
  time: number;
}

export interface Quote {
  bid: number;
  ask: number;
  last: number;
  /** Milliseconds; every other time from MetaTrader is in seconds. */
  time: number;
}

export interface Live {
  n: number;
  /** The phone's clock and the server's as MetaTrader reckons it, in seconds; `clock` only from this app's own expert advisor. */
  time: number;
  clock?: number;
  connected: boolean;
  /** Why trading is not possible now; empty when it is. */
  trading: string;
  account: Account;
  positions: Position[];
  orders: PendingOrder[];
  quotes: [string, number, number, number, number][];
  bars: [string, string, ...RawBar[]][];
}

export interface SymbolRow {
  name: string;
  description: string;
  path: string;
  watched: boolean;
}

export interface SymbolSpec {
  symbol: string;
  description: string;
  path: string;
  digits: number;
  point: number;
  tickSize: number;
  tickValue: number;
  contract: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  stopsLevel: number;
  tradeMode: number;
  orderMode: number;
  profitCurrency: string;
}

export interface Deal {
  deal: string;
  order: string;
  position: string;
  symbol: string;
  side: 'buy' | 'sell';
  /** 0 opened, 1 closed, 2 reversed, 3 closed by an opposite position. */
  entry: number;
  reason: number;
  volume: number;
  price: number;
  time: number;
  profit: number;
  swap: number;
  commission: number;
  /** The stop and the target the position opened with, 0 for none (the MetaTrader order's). */
  stop?: number;
  target?: number;
}

/** MetaTrader's timeframes by the chart's names. The chart builds any other from these. */
const TIMEFRAMES: Record<string, string> = {
  '1m': 'M1', '3m': 'M3', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'H1', '2h': 'H2', '3h': 'H3', '4h': 'H4', '6h': 'H6', '8h': 'H8', '12h': 'H12', '1d': 'D1', '1w': 'W1', '1M': 'MN1',
};
export const CHART_TIMEFRAMES = Object.keys(TIMEFRAMES) as TimeFrame[];
/** The most bars asked for in one go: about two weeks of minutes. */
const MOST_BARS = 20_000;
/** No live.json for this long: MetaTrader no longer answers. It writes one every two seconds at least. */
const QUIET_MS = 12_000;

const DAYS: ReadonlySet<string> = new Set(['D1', 'W1', 'MN1']);

interface Subscription {
  symbol: string;
  timeframe: TimeFrame;
  on: FeedSubscriber;
  /** The time of the newest bar the chart was given. */
  last: number;
  filling: boolean;
}

type Listener = () => void;

/** Everything known of the market and the account, and the chart's data feed. */
export class Market {
  state: NativeState = EMPTY_STATE;
  live: Live | null = null;
  symbols: SymbolRow[] = [];
  readonly quotes = new Map<string, Quote>();
  readonly clock = new BrokerClock();
  private readonly specs = new Map<string, SymbolSpec>();
  private readonly listeners = new Set<Listener>();
  private readonly subscriptions = new Set<Subscription>();
  /** Bars of other timeframes the indicators read, by `symbol|timeframe`, kept live. */
  private readonly reads = new Map<string, { symbol: string; timeframe: TimeFrame }>();
  private lastLive = 0;
  /** Working from the data kept on the phone, with no MetaTrader: nothing is sent, nothing is traded. */
  offline = false;
  private watched = '';
  private shown: readonly string[] = [];

  /** Bars of a timeframe an indicator reads moved on. */
  onIntervalBars: (symbol: string, timeframe: TimeFrame, bars: OHLCBar[]) => void = () => {};

  constructor() {
    native.listen((text) => this.takeLive(text), (state) => this.takeState(state));
    this.state = native.state();
    setInterval(() => this.checkQuiet(), 2000);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  /** Offline on or off. */
  goOffline(on: boolean): void {
    this.offline = on;
    // What MetaTrader said is not true offline: it is forgotten here, without telling the charts (they are built again).
    if (on) {
      this.live = null;
      this.watched = '';
      this.quotes.clear();
    }
    this.tell();
  }

  /** The expert advisor answers. */
  get running(): boolean {
    return this.state.phase === 'running' && this.live !== null;
  }

  /** Orders can be sent: MetaTrader is connected, and neither it nor the broker forbids it. */
  get canTrade(): boolean {
    return this.running && this.live!.connected && this.live!.trading === '';
  }

  private takeState(state: NativeState): void {
    if (this.offline) return;
    const was = this.state.phase;
    this.state = state;
    if (state.phase !== 'running' && was === 'running') this.lose();
    this.tell();
  }

  /** MetaTrader is gone: nothing known of it is true any more, and the chart is to load again when it is back. */
  private lose(): void {
    this.live = null;
    this.watched = '';
    this.quotes.clear();
    for (const subscription of this.subscriptions) subscription.on.connection('disconnected');
  }

  private checkQuiet(): void {
    if (!this.live || Date.now() - this.lastLive < QUIET_MS) return;
    this.lose();
    this.tell();
  }

  private takeLive(text: string): void {
    if (this.offline) return;
    let live: Live;
    try {
      live = JSON.parse(text) as Live;
    } catch {
      return;
    }
    this.lastLive = Date.now();
    const back = this.live === null;
    const { toUtc } = this.clock;
    this.clock.look(live.account.server, live.time, live.clock, live.quotes.map(([symbol, , , , time]) => [symbol, time / 1000] as const));
    for (const trade of [...live.positions, ...live.orders]) trade.time = toUtc(trade.time);
    this.live = live;
    for (const [symbol, bid, ask, last, time] of live.quotes) this.quotes.set(symbol, { bid, ask, last, time: toUtc(time / 1000) * 1000 });
    for (const [symbol, name, ...raw] of live.bars) this.takeBars(symbol, name, raw.map((bar) => this.toBar(name, bar)));
    if (back) {
      this.sendWatch();
      for (const subscription of this.subscriptions) subscription.on.connection('disconnected');
    }
    this.tell();
  }

  /** A bar in real time: MetaTrader's are on its broker's clock. `name` is its timeframe there. */
  private toBar = (name: string, [time, open, high, low, close, volume]: RawBar): OHLCBar => ({ time: (DAYS.has(name) && !this.clock.daysMove ? time : this.clock.toUtc(time)) * 1000, open, high, low, close, volume });

  private takeBars(symbol: string, name: string, bars: OHLCBar[]): void {
    if (bars.length === 0) return;
    for (const subscription of this.subscriptions) {
      if (subscription.symbol !== symbol || TIMEFRAMES[subscription.timeframe] !== name) continue;
      // More than one bar went by (the phone slept): what is between is fetched first, so the chart has no hole.
      if (subscription.last > 0 && bars[0].time > subscription.last) void this.fill(subscription);
      else this.give(subscription, bars);
    }
    for (const read of this.reads.values()) {
      if (read.symbol === symbol && TIMEFRAMES[read.timeframe] === name) this.onIntervalBars(symbol, read.timeframe, bars);
    }
  }

  private give(subscription: Subscription, bars: OHLCBar[]): void {
    bars.forEach((bar, i) => {
      const closed = i < bars.length - 1;
      if (bar.time < subscription.last && !closed) return;
      subscription.on.bar(bar, closed);
      subscription.last = Math.max(subscription.last, bar.time);
    });
    const quote = this.quotes.get(subscription.symbol);
    if (quote) subscription.on.tick({ time: Math.max(quote.time, subscription.last), price: bars[bars.length - 1].close, volume: 0, bid: quote.bid, ask: quote.ask });
  }

  private async fill(subscription: Subscription): Promise<void> {
    if (subscription.filling) return;
    subscription.filling = true;
    try {
      const bars = await this.bars(subscription.symbol, subscription.timeframe, 1000);
      if (!this.subscriptions.has(subscription)) return;
      const missing = bars.filter((bar) => bar.time >= subscription.last);
      if (missing.length > 0 && bars[0].time <= subscription.last) this.give(subscription, missing);
      else subscription.on.connection('disconnected');
    } catch {
      subscription.on.connection('disconnected');
    } finally {
      subscription.filling = false;
    }
  }

  async bars(symbol: string, timeframe: TimeFrame, count: number, before?: number): Promise<OHLCBar[]> {
    if (this.offline) return archive.bars(symbol, timeframe, count, before);
    const name = TIMEFRAMES[timeframe];
    const until = before === undefined ? undefined : Math.floor(before / 1000);
    const answer = await native.request<{ bars: RawBar[] }>(
      { op: 'bars', symbol, tf: name, count: Math.min(MOST_BARS, Math.max(1, Math.ceil(count))), before: until === undefined || (DAYS.has(name) && !this.clock.daysMove) ? until : this.clock.toServer(until) },
      45_000,
    );
    return answer.bars.map((bar) => this.toBar(name, bar));
  }

  /** The symbols the app knows, by name (the ones loaded so far). */
  symbolNames(): string[] {
    return this.symbols.map((row) => row.name);
  }

  async loadSymbols(): Promise<SymbolRow[]> {
    if (this.offline) return (this.symbols = await archive.symbols());
    const answer = await native.request<{ symbols: [string, string, string, number][] }>({ op: 'symbols' }, 45_000);
    this.symbols = answer.symbols.map(([name, description, path, watched]) => ({ name, description, path, watched: watched === 1 })).filter((row) => row.name !== 'BRIDGE');
    return this.symbols;
  }

  async spec(symbol: string): Promise<SymbolSpec> {
    const known = this.specs.get(symbol);
    if (known) return known;
    if (this.offline) {
      const saved = await archive.spec(symbol);
      if (!saved) throw new Error(`${symbol} در داده‌های ذخیره‌شده نیست.`);
      this.specs.set(symbol, saved);
      return saved;
    }
    const spec = await native.request<SymbolSpec>({ op: 'symbol', symbol });
    this.specs.set(symbol, spec);
    return spec;
  }

  knownSpec(symbol: string): SymbolSpec | undefined {
    return this.specs.get(symbol);
  }

  /** Another account can have other symbols and other rules for them. */
  forgetSymbols(): void {
    this.specs.clear();
    this.symbols = [];
  }

  async deals(days: number): Promise<Deal[]> {
    if (this.offline) return [];
    const from = this.clock.toServer(Math.floor(Date.now() / 1000) - days * 86_400);
    const { deals } = await native.request<{ deals: (Deal & { sl?: number; tp?: number })[] }>({ op: 'deals', from, limit: 300 });
    return deals.map(({ sl, tp, ...deal }) => ({ ...deal, time: this.clock.toUtc(deal.time), stop: sl ?? 0, target: tp ?? 0 }));
  }

  /**
   * Sends one trade request. It carries a name of its own and the time, so the expert advisor
   * never runs it twice and never runs it late.
   */
  trade(op: 'order' | 'modify' | 'cancel' | 'protect' | 'close' | 'reverse', fields: Record<string, string | number | undefined>, cid: string = crypto.randomUUID()): Promise<{ order: string; deal: string; price: number; volume: number }> {
    if (this.offline) return Promise.reject(new Error('آفلاین: معامله ممکن نیست.'));
    return native.request({ op, ...fields, cid, time: Math.floor(Date.now() / 1000) }, 60_000);
  }

  /** Waits until the broker's clock is known: the bars cannot be put in time before. */
  async knowClock(symbols: readonly string[]): Promise<void> {
    // The saved bars are already in the phone's time: no broker clock to wait for.
    if (this.offline) return;
    if (this.clock.offset === null) this.setShown(symbols.map((symbol) => ({ symbol, reads: [] })));
    for (let i = 0; i < 60 && this.clock.offset === null; i++) await new Promise((done) => setTimeout(done, 250));
  }

  /** What the charts on the screen show: each one's symbol, and the timeframes its indicators read. */
  setShown(charts: readonly { symbol: string; reads: readonly TimeFrame[] }[]): void {
    this.shown = charts.map((chart) => chart.symbol);
    this.reads.clear();
    for (const { symbol, reads } of charts) for (const timeframe of reads) if (TIMEFRAMES[timeframe]) this.reads.set(`${symbol}|${timeframe}`, { symbol, timeframe });
    this.sendWatch();
  }

  /** Tells the expert advisor what live.json is to carry, when that changed. */
  private sendWatch(): void {
    if (!this.live || this.offline) return;
    const symbols = new Set<string>(this.shown);
    const series = new Set<string>();
    for (const { symbol, timeframe } of [...this.subscriptions, ...this.reads.values()]) {
      symbols.add(symbol);
      series.add(`${symbol}:${TIMEFRAMES[timeframe]}`);
    }
    const watched = `${[...symbols].join(';')}|${[...series].join(';')}`;
    if (watched === this.watched) return;
    this.watched = watched;
    native.request({ op: 'watch', symbols: [...symbols].join(';'), series: [...series].join(';') }).catch(() => {
      if (this.watched === watched) this.watched = '';
    });
  }

  readonly feed: DataFeed = {
    name: 'MetaTrader 5',
    supportedTimeframes: CHART_TIMEFRAMES,
    getBars: ({ symbol, timeframe, countBack, before }) => this.bars(symbol, timeframe, countBack, before),
    subscribeBars: ({ symbol, timeframe }, on) => {
      // Offline there is no stream to wait for: the chart shows the saved bars as a closed market's (see main.ts). Saying
      // 'disconnected' here would make the chart load its bars again and start over from the beginning.
      if (this.offline) return () => {};
      const subscription: Subscription = { symbol, timeframe, on, last: 0, filling: false };
      this.subscriptions.add(subscription);
      this.sendWatch();
      on.connection(this.live ? 'connected' : 'disconnected');
      return () => {
        this.subscriptions.delete(subscription);
        this.sendWatch();
      };
    },
    resolveSymbol: async (symbol): Promise<SymbolInfo | null> => {
      const spec = await this.spec(symbol);
      return {
        symbol: spec.symbol,
        description: spec.description,
        exchange: this.live?.account.company || undefined,
        pricePrecision: spec.digits,
        minTick: spec.tickSize || spec.point,
        currency: spec.profitCurrency,
      };
    },
    searchSymbols: async (query, options) => {
      const rows = this.symbols.length > 0 ? this.symbols : await this.loadSymbols();
      return findSymbols(rows, query, options?.limit ?? 50).map((row) => ({ symbol: row.name, description: row.description, exchange: row.path.split('\\')[0] }));
    },
  };
}

/** The symbols matching `query`: names that start with it first, then names and descriptions that hold it. */
export function findSymbols(rows: readonly SymbolRow[], query: string, limit: number): SymbolRow[] {
  const words = query.trim().toLowerCase();
  if (!words) return [...rows].sort((a, b) => Number(b.watched) - Number(a.watched)).slice(0, limit);
  const rank = (row: SymbolRow) => {
    const name = row.name.toLowerCase();
    if (name === words) return 0;
    if (name.startsWith(words)) return 1;
    if (name.includes(words)) return 2;
    return row.description.toLowerCase().includes(words) ? 3 : 9;
  };
  return rows
    .map((row) => ({ row, at: rank(row) }))
    .filter(({ at }) => at < 9)
    .sort((a, b) => a.at - b.at || a.row.name.length - b.row.name.length)
    .slice(0, limit)
    .map(({ row }) => row);
}
