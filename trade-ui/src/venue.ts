import type { Deal, Market, PendingOrder, Position, Quote } from './market';

/** The account's money as the trading panel shows it. */
export interface VenueAccount {
  balance: number;
  equity: number;
  profit: number;
  margin: number;
  free: number;
  currency: string;
  digits: number;
}

export type TradeOp = 'order' | 'modify' | 'cancel' | 'protect' | 'close' | 'reverse';

/**
 * Where the trading panel sends its orders and reads its trades from: MetaTrader (`live`), or the replay's own demo account
 * (`demo`), which never sends anything to MetaTrader.
 */
export interface Venue {
  readonly kind: 'live' | 'demo';
  readonly name: string;
  /** Whether a change can be sent now. */
  canTrade(): boolean;
  /** Why it cannot now; empty when it can. */
  reason(): string;
  quote(symbol: string): Quote | undefined;
  positions(): Position[];
  orders(): PendingOrder[];
  account(): VenueAccount | null;
  trade(op: TradeOp, fields: Record<string, string | number | undefined>): Promise<{ order: string; deal: string; price: number; volume: number }>;
  history(days: number): Promise<Deal[]>;
  /** Whether a position can be closed in part. */
  readonly partialClose: boolean;
  subscribe(listener: () => void): () => void;
}

/** MetaTrader: what the bridge reports, and the changes sent to it. */
export function liveVenue(market: Market): Venue {
  return {
    kind: 'live',
    name: 'متاتریدر ۵',
    canTrade: () => market.canTrade,
    reason: () => (market.canTrade ? '' : market.live?.trading || 'ارتباط با سرور معاملات برقرار نیست.'),
    quote: (symbol) => market.quotes.get(symbol),
    positions: () => market.live?.positions ?? [],
    orders: () => market.live?.orders ?? [],
    account: () => {
      const account = market.live?.account;
      return account ? { balance: account.balance, equity: account.equity, profit: account.profit, margin: account.margin, free: account.free, currency: account.currency, digits: account.digits } : null;
    },
    trade: (op, fields) => market.trade(op, fields),
    history: (days) => market.deals(days),
    partialClose: true,
    subscribe: (listener) => market.subscribe(listener),
  };
}
