/**
 * MetaTrader stamps everything with its broker's clock, seconds as if that clock were UTC. This tells
 * how far that clock is from UTC, so the chart can hold real times and show them in Iran's.
 */
const STEP = 1800;
const KEY = 'mt5:clock:';
export const SHOWN_ZONE = 'Asia/Tehran';

/** New York's summer time: from the second Sunday of March to the first of November, at two in the morning. */
function newYorkOffset(utc: number): number {
  const year = new Date(utc * 1000).getUTCFullYear();
  const sunday = (month: number, nth: number) => {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
    return Date.UTC(year, month, 1 + ((7 - first) % 7) + (nth - 1) * 7) / 1000;
  };
  return utc >= sunday(2, 2) + 7 * 3600 && utc < sunday(10, 1) + 6 * 3600 ? -4 * 3600 : -5 * 3600;
}

/** Most brokers' day ends with New York's: GMT+2, and GMT+3 while New York is on summer time. */
const NEW_YORK_CLOSE = 7 * 3600;

export class BrokerClock {
  /** How far the broker's clock is ahead of UTC now, in seconds; null while it is not known. */
  offset: number | null = null;
  private server = '';
  /** Each symbol's latest price time, and an offset seen but not yet believed. */
  private readonly prices = new Map<string, number>();
  private seen = { offset: 0, times: 0 };
  private first = 0;
  /** The offset turned out to be another than the one in use. */
  onChange: () => void = () => {};

  /**
   * One live.json: `utc` is the phone's own clock, `clock` the server's as MetaTrader reckons it,
   * `quotes` each symbol's latest price time. A price that has just come tells the clock best;
   * MetaTrader's reckoning stands in while the market is closed.
   */
  look(server: string, utc: number, clock: number | undefined, quotes: readonly (readonly [string, number])[]): void {
    if (!server) return;
    if (server !== this.server) {
      this.server = server;
      // Kept as `ny` when it was New York's day: half a year later it is an hour off.
      const kept = localStorage.getItem(KEY + server);
      this.offset = kept === 'ny' ? newYorkOffset(utc) + NEW_YORK_CLOSE : kept !== null && Number.isFinite(Number(kept)) ? Number(kept) : null;
      this.prices.clear();
      this.first = utc;
      this.seen = { offset: 0, times: 0 };
    }
    let newest = 0;
    for (const [symbol, time] of quotes) {
      const before = this.prices.get(symbol);
      this.prices.set(symbol, time);
      // One that moved is of this moment; one seen for the first time can be of last night.
      if (before !== undefined && time > before) newest = Math.max(newest, time);
    }
    if (newest > 0) {
      const offset = Math.round((newest - utc) / STEP) * STEP;
      // Near a half hour by a slow price or a wrong phone clock proves nothing.
      if (Math.abs(newest - utc - offset) > 300 || Math.abs(offset) > 14 * 3600) return;
      this.seen = offset === this.seen.offset ? { offset, times: this.seen.times + 1 } : { offset, times: 1 };
      if (this.seen.times >= 2) this.use(offset, utc);
    } else if (this.offset === null && clock && utc - this.first >= 8) {
      const offset = Math.round((clock - utc) / STEP) * STEP;
      // Not kept for the next time: only a price proves it.
      if (Math.abs(offset) <= 14 * 3600) this.offset = offset;
    }
  }

  private use(offset: number, utc: number): void {
    localStorage.setItem(KEY + this.server, offset === newYorkOffset(utc) + NEW_YORK_CLOSE ? 'ny' : String(offset));
    if (offset === this.offset) return;
    const had = this.offset !== null;
    this.offset = offset;
    if (had) this.onChange();
  }

  /** The offset at a time: a broker on New York's day is an hour nearer in its winter. */
  private at(utc: number): number {
    const now = this.offset ?? 0;
    return now === newYorkOffset(Date.now() / 1000) + NEW_YORK_CLOSE ? newYorkOffset(utc) + NEW_YORK_CLOSE : now;
  }

  toUtc = (server: number): number => (server > 0 ? server - this.at(server - (this.offset ?? 0)) : server);
  toServer = (utc: number): number => utc + this.at(utc);

  /**
   * Whether days, weeks and months move with the rest. Iran is three and a half hours ahead of UTC,
   * so the start of a broker's day falls on the same date there, unless its clock is further ahead.
   */
  get daysMove(): boolean {
    return (this.offset ?? 0) <= 3.5 * 3600;
  }
}

/** A time from MetaTrader, already in UTC seconds, as Iran reads it. */
export const inIran = (utc: number): string => new Date(utc * 1000).toLocaleString('en-GB', { timeZone: SHOWN_ZONE, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
