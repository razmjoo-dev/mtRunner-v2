/**
 * The bars kept on the phone, as plain numbers: no browser or chart in here, so it can be tested on its own.
 * A series is two arrays: `time` (ms, ascending) and `values` (open, high, low, close, volume, five a bar).
 */

export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Packed {
  time: Float64Array;
  values: Float64Array;
}

export const DAY_MS = 86_400_000;
/** Iran's time (+03:30): a trading day is a day by Iran's clock, the chart's zone. */
const IRAN_MS = 12_600_000;

export const tradingDay = (time: number): number => Math.floor((time + IRAN_MS) / DAY_MS);

/** The bars, sorted by time and without a bar twice (the later one wins). */
export function pack(bars: readonly Bar[]): Packed {
  const byTime = new Map<number, Bar>();
  for (const bar of bars) byTime.set(bar.time, bar);
  const sorted = [...byTime.values()].sort((a, b) => a.time - b.time);
  const time = new Float64Array(sorted.length);
  const values = new Float64Array(sorted.length * 5);
  sorted.forEach((bar, i) => {
    time[i] = bar.time;
    values.set([bar.open, bar.high, bar.low, bar.close, bar.volume], i * 5);
  });
  return { time, values };
}

export function barAt(packed: Packed, i: number): Bar {
  const at = i * 5;
  return {
    time: packed.time[i],
    open: packed.values[at],
    high: packed.values[at + 1],
    low: packed.values[at + 2],
    close: packed.values[at + 3],
    volume: packed.values[at + 4],
  };
}

/** The bars of `packed` with `bars` put in: a bar from `bars` replaces the one with its time. */
export function merge(packed: Packed, bars: readonly Bar[]): Packed {
  const all: Bar[] = [];
  for (let i = 0; i < packed.time.length; i++) all.push(barAt(packed, i));
  return pack([...all, ...bars]);
}

/** How many trading days (by Iran's clock) the bars cover. */
export function tradingDays(time: Float64Array): number {
  const days = new Set<number>();
  for (let i = 0; i < time.length; i++) days.add(tradingDay(time[i]));
  return days.size;
}

/** The newest `count` bars strictly before `before` (or the newest of all when `before` is missing). */
export function barsBefore(packed: Packed, count: number, before?: number): Bar[] {
  const n = packed.time.length;
  let end = n;
  if (before !== undefined) {
    let low = 0;
    let high = n;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (packed.time[middle] < before) low = middle + 1;
      else high = middle;
    }
    end = low;
  }
  const start = Math.max(0, end - Math.max(1, Math.floor(count)));
  const out: Bar[] = [];
  for (let i = start; i < end; i++) out.push(barAt(packed, i));
  return out;
}

/** Time of the newest and oldest bar, or null without bars. */
export function span(packed: Packed): { from: number; to: number } | null {
  const n = packed.time.length;
  return n === 0 ? null : { from: packed.time[0], to: packed.time[n - 1] };
}
