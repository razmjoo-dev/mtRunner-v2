import type { Deal } from './market';

/**
 * One closed position, as the history shows it: one box with its prices, its stop and target, its commission and its
 * profit or loss net of that commission. A position's deals (its opening and its closing ones) become one trade.
 */
export interface Trade {
  key: string;
  symbol: string;
  side: 'buy' | 'sell';
  volume: number;
  /** The average price it opened at, and the average it closed at. */
  open: number;
  close: number;
  /** When it opened and when it closed (seconds). */
  openTime: number;
  closeTime: number;
  /** Stop and target as they were: 0 for none. */
  stop: number;
  target: number;
  /** How it closed: `stop` or `target` when one was hit, else `manual`. */
  by: 'stop' | 'target' | 'manual';
  commission: number;
  swap: number;
  /** The profit or loss the position closed with, before the commission and swap. */
  profit: number;
  /** The profit or loss net of the commission and the swap: what the account got. */
  net: number;
}

/** MetaTrader's deal reasons for a stop and a target. */
const REASON_STOP = 4;
const REASON_TARGET = 5;

/** The trades of closed positions, the newest first. A position still open has no trade. */
export function trades(deals: readonly Deal[]): Trade[] {
  const groups = new Map<string, Deal[]>();
  for (const deal of deals) {
    const key = deal.position && deal.position !== '0' ? deal.position : `deal:${deal.deal}`;
    const group = groups.get(key);
    if (group) group.push(deal);
    else groups.set(key, [deal]);
  }
  const out: Trade[] = [];
  for (const [key, group] of groups) {
    const opens = group.filter((deal) => deal.entry === 0);
    const closes = group.filter((deal) => deal.entry !== 0);
    if (opens.length === 0 || closes.length === 0) continue;
    const volume = sum(opens, (deal) => deal.volume);
    const closed = sum(closes, (deal) => deal.volume);
    const commission = sum(group, (deal) => deal.commission);
    const swap = sum(group, (deal) => deal.swap);
    const profit = sum(closes, (deal) => deal.profit);
    const last = closes.reduce((a, b) => (b.time > a.time ? b : a));
    const stopped = closes.some((deal) => deal.reason === REASON_STOP);
    const targeted = closes.some((deal) => deal.reason === REASON_TARGET);
    const first = opens[0];
    out.push({
      key,
      symbol: first.symbol,
      side: first.side,
      volume: Math.min(volume, closed > 0 ? closed : volume),
      open: average(opens),
      close: average(closes),
      openTime: Math.min(...opens.map((deal) => deal.time)),
      closeTime: last.time,
      stop: opens.find((deal) => (deal.stop ?? 0) > 0)?.stop ?? 0,
      target: opens.find((deal) => (deal.target ?? 0) > 0)?.target ?? 0,
      by: stopped ? 'stop' : targeted ? 'target' : 'manual',
      commission,
      swap,
      profit,
      net: profit + swap + commission,
    });
  }
  return out.sort((a, b) => b.closeTime - a.closeTime);
}

function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

/** The average price of the deals, each counted by its volume. */
function average(deals: readonly Deal[]): number {
  const volume = sum(deals, (deal) => deal.volume);
  if (volume <= 0) return deals[0]?.price ?? 0;
  return sum(deals, (deal) => deal.price * deal.volume) / volume;
}
