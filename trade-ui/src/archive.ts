import type { OHLCBar, TimeFrame } from '@tradecanvas/chart';
import { barsBefore, merge, pack, span, tradingDay, tradingDays, type Packed } from './archiveSeries';
import type { Market, SymbolRow, SymbolSpec } from './market';

/**
 * The bars kept on the phone, in IndexedDB: one record per symbol and timeframe, and the symbols' own
 * details. The charts read them with no MetaTrader running; saving and updating need it, once.
 */

const NAME = 'mt5-archive';
/** The timeframes kept on the phone: the only ones a save may ask for. */
export const SAVED_TIMEFRAMES: readonly TimeFrame[] = ['1m', '3m', '5m', '30m'];
/** Bars asked for in one go from MetaTrader. */
const PAGE = 5000;
/** A safety stop: this many pages at most in one save or update. */
const MOST_PAGES = 400;
/**
 * MetaTrader answers an empty page only after it has waited for its own history (about 15 s). A symbol or timeframe
 * it has not loaded yet comes back empty at first; asking again after a pause gets the bars once it has them.
 */
const EMPTY_TRIES = 4;
const EMPTY_WAIT_MS = 3000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface SavedSeries {
  key: string;
  symbol: string;
  timeframe: TimeFrame;
  /** The trading days asked for when it was saved. */
  wanted: number;
  savedAt: number;
  time: Float64Array;
  values: Float64Array;
}

interface SavedSymbol {
  symbol: string;
  row: SymbolRow;
  spec: SymbolSpec;
}

/** What the list of saved data shows of one series. */
export interface SeriesInfo {
  key: string;
  symbol: string;
  timeframe: TimeFrame;
  wanted: number;
  days: number;
  bars: number;
  from: number;
  to: number;
  savedAt: number;
}

const keyOf = (symbol: string, timeframe: TimeFrame): string => `${symbol}|${timeframe}`;

let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('series', { keyPath: 'key' });
      request.result.createObjectStore('symbols', { keyPath: 'symbol' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function run<T>(store: string, mode: IDBTransactionMode, work: (objects: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = work(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** The bars in memory, so the chart's page-by-page reads do not read the whole series each time. */
const loaded = new Map<string, Packed>();

async function series(symbol: string, timeframe: TimeFrame): Promise<Packed | null> {
  const key = keyOf(symbol, timeframe);
  const known = loaded.get(key);
  if (known) return known;
  const record = await run<SavedSeries | undefined>('series', 'readonly', (objects) => objects.get(key));
  if (!record) return null;
  const packed = { time: record.time, values: record.values };
  loaded.set(key, packed);
  return packed;
}

async function putSeries(record: SavedSeries): Promise<void> {
  await run('series', 'readwrite', (objects) => objects.put(record));
  loaded.delete(record.key);
  // The data must survive the phone's own cleaning of its storage: asked once, it is kept.
  void navigator.storage?.persist?.();
}

/** Fetches back in time until `days` trading days are there, or, with `stopAt`, until the bars reach the time it names. */
async function fetchBars(market: Market, symbol: string, timeframe: TimeFrame, days: number, stopAt: number, progress: (text: string) => void): Promise<OHLCBar[]> {
  const collected: OHLCBar[] = [];
  const dayset = new Set<number>();
  let before: number | undefined;
  for (let page = 0; page < MOST_PAGES; page++) {
    let bars = (await market.bars(symbol, timeframe, PAGE, before)).slice().sort((a, b) => a.time - b.time);
    for (let retry = 1; bars.length === 0 && retry < EMPTY_TRIES; retry++) {
      progress(`${symbol} ${timeframe}: متاتریدر هنوز کندلی نداده، تلاش دوباره (${retry + 1} از ${EMPTY_TRIES})`);
      await wait(EMPTY_WAIT_MS);
      bars = (await market.bars(symbol, timeframe, PAGE, before)).slice().sort((a, b) => a.time - b.time);
    }
    // Still nothing: on a first page MetaTrader has no bars of this symbol and timeframe; later, it has no more older ones.
    if (bars.length === 0) break;
    const oldest = bars[0].time;
    for (const bar of bars) {
      if (bar.time <= stopAt) continue;
      collected.push(bar);
      dayset.add(tradingDay(bar.time));
    }
    progress(`${symbol} ${timeframe}: ${dayset.size} روز معاملاتی، ${collected.length} کندل`);
    if (oldest <= stopAt) break;
    if (days > 0 && dayset.size >= days) break;
    // No older bar came: the broker has no more of them.
    if (before !== undefined && oldest >= before) break;
    before = oldest;
  }
  return collected;
}

/** Saves `days` trading days of one timeframe of a symbol, and what is needed to show it offline. */
export async function save(market: Market, symbol: string, timeframe: TimeFrame, days: number, progress: (text: string) => void): Promise<number> {
  const spec = await market.spec(symbol);
  const row = market.symbols.find((s) => s.name === symbol) ?? { name: symbol, description: spec.description, path: spec.path, watched: false };
  if (!SAVED_TIMEFRAMES.includes(timeframe)) throw new Error(`فقط ${SAVED_TIMEFRAMES.join('، ')} ذخیره می‌شود.`);
  const fetched = await fetchBars(market, symbol, timeframe, days, 0, progress);
  // The pages come whole: only the newest `days` trading days are kept, not what the last page reached into.
  const newest = new Set([...new Set(fetched.map((bar) => tradingDay(bar.time)))].sort((a, b) => b - a).slice(0, days));
  const bars = fetched.filter((bar) => newest.has(tradingDay(bar.time)));
  const packed = pack(bars);
  if (packed.time.length === 0) throw new Error(`برای ${symbol} ${timeframe} کندلی از متاتریدر نیامد. متاتریدر را باز کنید، نماد را در Market Watch ببینید و چند لحظه بعد دوباره امتحان کنید.`);
  const key = keyOf(symbol, timeframe);
  await putSeries({ key, symbol, timeframe, wanted: days, savedAt: Date.now(), time: packed.time, values: packed.values });
  await run('symbols', 'readwrite', (objects) => objects.put({ symbol, row, spec } satisfies SavedSymbol));
  return packed.time.length;
}

/** Brings a saved series up to date: the bars after its newest one, from MetaTrader. */
export async function update(market: Market, key: string, progress: (text: string) => void): Promise<number> {
  const record = await run<SavedSeries | undefined>('series', 'readonly', (objects) => objects.get(key));
  if (!record) throw new Error('این داده ذخیره نشده است.');
  const newest = record.time.length > 0 ? record.time[record.time.length - 1] : 0;
  const fresh = await fetchBars(market, record.symbol, record.timeframe, 0, newest, progress);
  const packed = merge({ time: record.time, values: record.values }, fresh);
  await putSeries({ ...record, savedAt: Date.now(), time: packed.time, values: packed.values });
  return fresh.length;
}

export async function remove(key: string): Promise<void> {
  await run('series', 'readwrite', (objects) => objects.delete(key));
  loaded.delete(key);
}

export async function list(): Promise<SeriesInfo[]> {
  const records = await run<SavedSeries[]>('series', 'readonly', (objects) => objects.getAll());
  return records
    .map((record) => {
      const range = span({ time: record.time, values: record.values });
      return {
        key: record.key,
        symbol: record.symbol,
        timeframe: record.timeframe,
        wanted: record.wanted,
        days: tradingDays(record.time),
        bars: record.time.length,
        from: range?.from ?? 0,
        to: range?.to ?? 0,
        savedAt: record.savedAt,
      };
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.timeframe.localeCompare(b.timeframe));
}

/** The symbols that have saved data: what the offline chart can open. */
export async function symbols(): Promise<SymbolRow[]> {
  const saved = await run<SavedSymbol[]>('symbols', 'readonly', (objects) => objects.getAll());
  const have = new Set((await list()).map((info) => info.symbol));
  return saved.filter((item) => have.has(item.symbol)).map((item) => item.row);
}

export async function spec(symbol: string): Promise<SymbolSpec | undefined> {
  const saved = await run<SavedSymbol | undefined>('symbols', 'readonly', (objects) => objects.get(symbol));
  return saved?.spec;
}

/** The bars of a saved series, as the chart asks for them: `count` before `before` (or the newest). */
/** Reads every saved timeframe of a symbol into memory once, so switching between them does not wait for the disk. */
const warmed = new Set<string>();
export async function warm(symbol: string): Promise<void> {
  if (warmed.has(symbol)) return;
  warmed.add(symbol);
  await Promise.all(SAVED_TIMEFRAMES.map((frame) => series(symbol, frame).catch(() => null)));
}

export async function bars(symbol: string, timeframe: TimeFrame, count: number, before?: number): Promise<OHLCBar[]> {
  const packed = await series(symbol, timeframe);
  if (!packed) return [];
  return barsBefore(packed, count, before);
}

export async function storage(): Promise<{ used: number; quota: number }> {
  const estimate = await navigator.storage?.estimate?.();
  return { used: estimate?.usage ?? 0, quota: estimate?.quota ?? 0 };
}
