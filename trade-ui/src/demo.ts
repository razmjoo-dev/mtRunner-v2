import { PaperExecutionAdapter } from '@tradecanvas/core';
import type { FillEvent, OrderSide, TradingOrder, TradingPosition } from '@tradecanvas/chart';
import type { Deal, PendingOrder, Position, Quote } from './market';
import type { TradeOp, Venue, VenueAccount } from './venue';

/** The demo account's settings, kept on this phone. */
export interface DemoSettings {
  /** The money it starts with, and what a margin call is measured against. */
  capital: number;
  leverage: number;
  /** The margin call: the loss, as a part of the capital, that closes everything and stops trading. */
  callPercent: number;
  /** What a lot costs to open and to close, in the account's money. */
  commission: number;
  /** The spread, in points of the symbol. */
  spreadPoints: number;
}

export const DEMO_DEFAULTS: DemoSettings = { capital: 1000, leverage: 100, callPercent: 50, commission: 0, spreadPoints: 0 };
const KEY = 'mt5:demo';

export function loadDemoSettings(): DemoSettings {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DemoSettings>;
    const pick = (name: keyof DemoSettings): number => (typeof kept[name] === 'number' && Number.isFinite(kept[name]) && kept[name]! >= 0 ? kept[name]! : DEMO_DEFAULTS[name]);
    return { capital: Math.max(1, pick('capital')), leverage: Math.max(1, pick('leverage')), callPercent: Math.min(100, pick('callPercent')), commission: pick('commission'), spreadPoints: pick('spreadPoints') };
  } catch {
    return { ...DEMO_DEFAULTS };
  }
}

export function saveDemoSettings(settings: DemoSettings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

/** A fill of the demo account, kept for its history. `pnl` is set on the fills that close (part of) a position. */
export interface DemoFill {
  time: number;
  symbol: string;
  side: OrderSide;
  price: number;
  quantity: number;
  pnl: number | undefined;
  commission: number;
  /** The position it opened or closed, and why it filled. */
  position: string;
  reason: string | undefined;
  /** The stop and the target its position had at the fill (0 for none). */
  stop: number;
  target: number;
}

/**
 * The paper account the replay trades on. Everything stays in the app: nothing is sent to MetaTrader. When the loss
 * reaches the margin call's part of the capital, every position and order is closed, and no order is taken again until
 * the account is reset.
 */
export class DemoAccount extends PaperExecutionAdapter {
  readonly fills: DemoFill[] = [];
  private readonly levels = new Map<string, { stop: number; target: number }>();
  /** The margin call has happened: trading stopped. */
  halted = false;
  private readonly lastMark = new Map<string, number>();

  constructor(readonly settings: DemoSettings, private readonly pointOf: (symbol: string) => number, private readonly onCall: () => void) {
    super({ balance: settings.capital, leverage: settings.leverage, commission: settings.commission > 0 ? { perUnit: settings.commission } : undefined });
    this.on<FillEvent>('fill', ({ data }) => {
      // A position keeps its stop and target: the fill of its opening has them, and so does its closing one.
      const open = data.positionId ? this.getPositions().find((p) => p.id === data.positionId) : undefined;
      if (open && data.positionId) this.levels.set(data.positionId, { stop: open.stopLoss ?? 0, target: open.takeProfit ?? 0 });
      const levels = data.positionId ? this.levels.get(data.positionId) : undefined;
      this.fills.push({ time: data.time, symbol: data.symbol ?? '', side: data.side, price: data.price, quantity: data.quantity, pnl: data.pnl, commission: data.commission ?? 0, position: data.positionId ?? '', reason: data.reason, stop: levels?.stop ?? 0, target: levels?.target ?? 0 });
    });
  }

  /** The chart's replay gives each price. The spread is put on it as the quote, and the margin call is checked. */
  setMarkPrice(price: number, time?: number, symbol?: string): void {
    super.setMarkPrice(price, time, symbol);
    const key = symbol ?? '';
    this.lastMark.set(key, price);
    const spread = this.settings.spreadPoints * this.pointOf(key);
    super.setQuote({ bid: price, ask: price + spread }, symbol);
    this.checkCall();
  }

  override placeOrder(...args: Parameters<PaperExecutionAdapter['placeOrder']>): ReturnType<PaperExecutionAdapter['placeOrder']> {
    if (this.halted) return Promise.reject(new Error('کال مارجین: معامله متوقف است. حساب دمو را ریست کنید.'));
    return super.placeOrder(...args);
  }

  /** Forgets the history of fills; positions and orders stay. */
  clearHistory(): void {
    this.fills.length = 0;
  }

  /** The latest price the replay gave the symbol. */
  markAt(symbol: string): number | undefined {
    return this.lastMark.get(symbol);
  }

  quoteAt(symbol: string): Quote | undefined {
    const mark = this.lastMark.get(symbol);
    if (mark === undefined) return undefined;
    const spread = this.settings.spreadPoints * this.pointOf(symbol);
    return { bid: mark, ask: mark + spread, last: mark, time: Date.now() };
  }

  /** Equity under the capital less the margin call's part: everything closed, the orders cancelled, and the call said. */
  private checkCall(): void {
    if (this.halted) return;
    const account = this.getAccount();
    if (!account || account.equity > this.settings.capital * (1 - this.settings.callPercent / 100)) return;
    this.halted = true;
    for (const order of this.getOrders()) void this.cancelOrder({ orderId: order.id }).catch(() => {});
    for (const position of this.getPositions()) void this.closePosition({ positionId: position.id }).catch(() => {});
    this.onCall();
  }
}

/** The demo account as the trading panel reads and sends to it. */
export class DemoVenue implements Venue {
  readonly kind = 'demo' as const;
  readonly name = 'حساب دمو';
  readonly partialClose = false;

  constructor(private readonly demo: DemoAccount) {}

  canTrade(): boolean {
    return !this.demo.halted;
  }

  reason(): string {
    return this.demo.halted ? 'کال مارجین: معامله متوقف است. حساب دمو را ریست کنید.' : '';
  }

  quote(symbol: string): Quote | undefined {
    return this.demo.quoteAt(symbol);
  }

  positions(): Position[] {
    return this.demo.getPositions().map((p: TradingPosition): Position => {
      // The adapter's positions carry no mark of their own: the replay's price for the symbol is theirs.
      const mark = this.demo.markAt(p.symbol ?? '') ?? p.markPrice ?? p.entryPrice;
      const profit = (mark - p.entryPrice) * (p.side === 'buy' ? 1 : -1) * p.quantity * (p.multiplier ?? 1);
      return { ticket: p.id, symbol: p.symbol ?? '', side: p.side, volume: p.quantity, open: p.entryPrice, price: mark, sl: p.stopLoss ?? 0, tp: p.takeProfit ?? 0, profit, swap: 0, time: 0 };
    });
  }

  orders(): PendingOrder[] {
    return this.demo.getOrders().map((o: TradingOrder): PendingOrder => {
      const stopLimit = o.type === 'stopLimit';
      return {
        ticket: o.id,
        symbol: o.symbol ?? '',
        side: o.side,
        type: o.type === 'market' ? 'limit' : o.type,
        volume: o.quantity,
        initial: o.quantity,
        // A stop-limit is drawn at its trigger, with its limit as the price the panel sends.
        price: stopLimit ? o.stopPrice ?? o.price : o.price,
        limit: stopLimit ? o.price : 0,
        sl: o.stopLoss ?? 0,
        tp: o.takeProfit ?? 0,
        time: 0,
      };
    });
  }

  account(): VenueAccount | null {
    const account = this.demo.getAccount();
    if (!account) return null;
    return { balance: account.balance, equity: account.equity, profit: account.unrealisedPnl, margin: account.marginUsed, free: account.freeMargin ?? 0, currency: account.currency ?? 'USD', digits: 2 };
  }

  async trade(op: TradeOp, fields: Record<string, string | number | undefined>): Promise<{ order: string; deal: string; price: number; volume: number }> {
    const ticket = String(fields.ticket ?? '');
    const num = (name: string): number => Number(fields[name] ?? 0) || 0;
    const done = (order = ticket) => ({ order, deal: '', price: 0, volume: num('volume') });
    switch (op) {
      case 'order': {
        const type = fields.type as TradingOrder['type'];
        const limit = num('limit');
        const at = num('price');
        const order = await this.demo.placeOrder({
          symbol: String(fields.symbol ?? ''),
          side: fields.side as OrderSide,
          type,
          // A stop-limit takes its limit as the price and its trigger as the stop price, as the panel has them.
          price: type === 'stopLimit' ? limit : at,
          stopPrice: type === 'stopLimit' ? at : undefined,
          quantity: num('volume'),
          stopLoss: num('sl') || undefined,
          takeProfit: num('tp') || undefined,
        });
        return done(order.id);
      }
      case 'modify': {
        const limit = num('limit');
        if (limit) await this.demo.modifyOrder({ orderId: ticket, newPrice: limit, newStopPrice: num('price') });
        else await this.demo.modifyOrder({ orderId: ticket, newPrice: num('price') });
        return done();
      }
      case 'cancel':
        await this.demo.cancelOrder({ orderId: ticket });
        return done();
      case 'protect':
        await this.demo.modifyPosition({ positionId: ticket, stopLoss: num('sl') || null, takeProfit: num('tp') || null });
        return done();
      case 'close':
        if (fields.volume !== undefined) throw new Error('در حساب دمو فقط کل معامله بسته می‌شود.');
        await this.demo.closePosition({ positionId: ticket });
        return done();
      case 'reverse':
        await this.demo.reversePosition({ positionId: ticket });
        return done();
    }
  }

  /**
   * Every fill of the demo account, whatever the range asked: its times are the replay's, which are days or years back, so a
   * range of days from now would leave them out.
   */
  async history(_days: number): Promise<Deal[]> {
    return this.demo.fills
      .map((fill, index): Deal => ({
        deal: String(index),
        order: '',
        symbol: fill.symbol,
        side: fill.side,
        position: fill.position,
        entry: fill.pnl === undefined ? 0 : 1,
        reason: fill.reason === 'stopLoss' ? 4 : fill.reason === 'takeProfit' ? 5 : 0,
        stop: fill.stop,
        target: fill.target,
        volume: fill.quantity,
        price: fill.price,
        // The adapter's times are in milliseconds; the panel's are in seconds.
        time: Math.floor(fill.time / 1000),
        profit: fill.pnl ?? 0,
        swap: 0,
        commission: -fill.commission,
      }))
      .reverse();
  }

  subscribe(listener: () => void): () => void {
    const events = ['orders', 'positions', 'account', 'fill'] as const;
    for (const event of events) this.demo.on(event, listener);
    return () => {
      for (const event of events) this.demo.off(event, listener);
    };
  }
}
