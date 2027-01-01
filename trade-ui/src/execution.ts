import type { AccountSummary, ConnectionState, ExecutionAdapter, ExecutionEventType, ExecutionListener, OrderCancelIntent, OrderModifyIntent, OrderPlaceIntent, PositionCloseIntent, PositionModifyIntent, PositionReverseIntent, TradingOrder, TradingPosition } from '@tradecanvas/chart';
import type { Market, PendingOrder, Position } from './market';
import { orderError, volumeError } from './orderRules';

const orNone = (price: number): number | undefined => (price > 0 ? price : undefined);

/**
 * On while the positions are said again only because their marks (and so their profit) moved. The chart reads a change of
 * the positions as a change to drop what is asked of them, such as a close waiting for a confirmation: a mark that moves
 * with every tick must not drop it.
 */
export const marksOnly = { on: false };

/** What a move of one in price is worth for a lot, in the account's money, as MetaTrader itself counts this position. */
function worth(position: Position, market: Market): number | undefined {
  const move = (position.price - position.open) * (position.side === 'buy' ? 1 : -1) * position.volume;
  if (Math.abs(position.profit) >= 1 && move !== 0 && position.profit / move > 0) return position.profit / move;
  const spec = market.knownSpec(position.symbol);
  if (!spec) return undefined;
  return spec.tickSize > 0 && spec.tickValue > 0 ? spec.tickValue / spec.tickSize : spec.contract || undefined;
}

const toOrder = (order: PendingOrder): TradingOrder => ({
  id: order.ticket,
  symbol: order.symbol,
  side: order.side,
  type: order.type,
  // A stop-limit is drawn at its limit, with the price that wakes it as its stop.
  price: order.type === 'stopLimit' ? order.limit : order.price,
  stopPrice: order.type === 'stopLimit' ? order.price : undefined,
  quantity: order.volume,
  stopLoss: orNone(order.sl),
  takeProfit: orNone(order.tp),
  draggable: true,
});

/**
 * Trading on the chart itself: the lines of orders, positions, stop losses and take profits, as
 * MetaTrader has them. Every change goes to MetaTrader, and only what it says back is drawn.
 */
export class Mt5Execution implements ExecutionAdapter {
  readonly name = 'MetaTrader 5';
  private readonly listeners = new Map<ExecutionEventType, Set<ExecutionListener<never>>>();
  private readonly stop: () => void;
  private told = '';
  /** The positions without their marks: a change of these, not of a mark, is what the chart must hear as a change. */
  private toldShape = '';

  /** `failed` shows why MetaTrader refused a change made on the chart. */
  constructor(private readonly market: Market, private readonly failed: (error: unknown) => void) {
    this.stop = market.subscribe(() => this.publish());
  }

  connect(): void {
    this.told = '';
    this.toldShape = '';
    this.publish();
  }

  /** Its chart is gone, or has another. */
  disconnect(): void {
    this.dispose();
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  getConnectionState(): ConnectionState {
    return this.market.running && this.market.live!.connected ? 'connected' : 'disconnected';
  }

  on<T>(event: ExecutionEventType, listener: ExecutionListener<T>): void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener as ExecutionListener<never>);
    this.listeners.set(event, set);
  }

  off<T>(event: ExecutionEventType, listener: ExecutionListener<T>): void {
    this.listeners.get(event)?.delete(listener as ExecutionListener<never>);
  }

  private emit(type: ExecutionEventType, data: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) (listener as ExecutionListener)({ type, data, timestamp: Date.now() });
  }

  /** The orders and positions as they are now; `again` also when nothing changed, to put a dragged line back. */
  private publish(again = false): void {
    const live = this.market.live;
    const orders = (live?.orders ?? []).map(toOrder);
    const positions = (live?.positions ?? []).map((position): TradingPosition => ({
      id: position.ticket,
      symbol: position.symbol,
      side: position.side,
      entryPrice: position.open,
      quantity: position.volume,
      stopLoss: orNone(position.sl),
      takeProfit: orNone(position.tp),
      markPrice: position.price,
      multiplier: worth(position, this.market),
    }));
    const now = JSON.stringify([orders, positions]);
    if (now === this.told && !again) return;
    this.told = now;
    const shape = JSON.stringify([orders, positions.map((p) => [p.id, p.symbol, p.side, p.entryPrice, p.quantity, p.stopLoss, p.takeProfit])]);
    const structural = again || shape !== this.toldShape;
    this.toldShape = shape;
    this.emit('orders', orders);
    marksOnly.on = !structural;
    try {
      this.emit('positions', positions);
    } finally {
      marksOnly.on = false;
    }
    const account = this.getAccount();
    if (account) this.emit('account', account);
  }

  getAccount(): AccountSummary | null {
    const account = this.market.live?.account;
    if (!account) return null;
    return { balance: account.balance, equity: account.equity, unrealisedPnl: account.profit, realisedPnl: 0, marginUsed: account.margin, freeMargin: account.free, commission: 0, currency: account.currency, marginLevel: account.margin > 0 ? account.level / 100 : undefined };
  }

  private async send(run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.failed(error);
      this.publish(true);
    }
  }

  /**
   * An order asked for on the chart (a pending order drawn with its stop and target, or a bracket): checked as the order sheet
   * checks one, and sent to MetaTrader the same way. What MetaTrader refuses is shown, and the order is not listed.
   */
  placeOrder(intent: OrderPlaceIntent): Promise<TradingOrder> {
    const fail = (error: unknown): Promise<never> => {
      this.failed(error);
      return Promise.reject(error);
    };
    const symbol = intent.symbol ?? '';
    const spec = this.market.knownSpec(symbol);
    const quote = this.market.quotes.get(symbol);
    if (!spec || !quote) return fail(new Error('قیمت این نماد در دسترس نیست.'));
    const kind = intent.type;
    const lots = intent.quantity ?? 0;
    // A stop-limit order has its trigger (the stop price) and its limit; the others have one price.
    const trigger = kind === 'stopLimit' ? (intent.stopPrice ?? 0) : kind === 'market' ? 0 : intent.price;
    const limit = kind === 'stopLimit' ? intent.price : 0;
    const stop = intent.stopLoss ?? 0;
    const target = intent.takeProfit ?? 0;
    const now = intent.side === 'buy' ? quote.ask : quote.bid;
    const wrong = volumeError(lots, spec) || orderError(intent.side, kind, now, trigger, limit, stop, target);
    if (wrong) return fail(new Error(wrong));
    return this.market
      .trade('order', { symbol, side: intent.side, type: kind, volume: lots, price: trigger || undefined, limit: limit || undefined, sl: stop || undefined, tp: target || undefined }, intent.clientOrderId)
      .then(
        (done): TradingOrder => ({
          id: done.order,
          symbol,
          side: intent.side,
          type: kind,
          price: kind === 'stopLimit' ? limit : trigger,
          stopPrice: kind === 'stopLimit' ? trigger : undefined,
          quantity: lots,
          clientOrderId: intent.clientOrderId,
          stopLoss: stop || undefined,
          takeProfit: target || undefined,
        }),
        fail,
      );
  }

  modifyOrder({ orderId, newPrice, newStopPrice }: OrderModifyIntent): Promise<void> {
    const order = this.market.live?.orders.find((o) => o.ticket === orderId);
    if (order?.type !== 'stopLimit') return this.send(() => this.market.trade('modify', { ticket: orderId, price: newPrice }));
    const wake = newStopPrice ?? order.price + (newPrice - order.limit);
    return this.send(() => this.market.trade('modify', { ticket: orderId, price: wake, limit: newPrice }));
  }

  cancelOrder({ orderId }: OrderCancelIntent): Promise<void> {
    return this.send(() => this.market.trade('cancel', { ticket: orderId }));
  }

  modifyPosition({ positionId, stopLoss, takeProfit }: PositionModifyIntent): Promise<void> {
    // null takes a stop away, which MetaTrader writes as 0; left out, it stays.
    return this.send(() => this.market.trade('protect', { ticket: positionId, sl: stopLoss === null ? 0 : stopLoss, tp: takeProfit === null ? 0 : takeProfit }));
  }

  closePosition({ positionId }: PositionCloseIntent): Promise<void> {
    return this.send(() => this.market.trade('close', { ticket: positionId }));
  }

  reversePosition({ positionId }: PositionReverseIntent): Promise<void> {
    return this.send(() => this.market.trade('reverse', { ticket: positionId }));
  }
}
