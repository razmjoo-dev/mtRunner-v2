import type { IndicatorDescriptor } from '@tradecanvas/chart';
import type { IndicatorDrawing } from '@tradecanvas/commons';

/** Bars as columns, the way an indicator reads them. */
export interface Columns {
  length: number;
  time: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
}

export interface RunRequest {
  type: 'run';
  id: number;
  params: Record<string, unknown>;
  bars: Columns;
  mtf: Record<string, Columns>;
  chart: ChartFacts;
}

export interface ChartFacts {
  timeframe: string;
  /** One bar, in milliseconds. */
  period: number;
  symbol: string;
  /** The symbol's smallest price step, MetaTrader's `_Point`; 0 when it is not known yet. */
  point: number;
}

/** Small buttons on the chart, each of which switches an on/off input of the indicator. */
export interface IndicatorButtons {
  /** The on/off input that shows or hides them all. */
  show?: string;
  items: { input: string; label: string; color?: string; /** The input that holds its colour. */ colorInput?: string }[];
}

/** A place on the chart: a time in milliseconds, and a price. */
export interface TimePoint {
  time: number;
  value: number;
}
type Timed<T> = T extends unknown ? { [K in keyof T]: K extends 'from' | 'to' | 'at' ? TimePoint : K extends 'points' ? TimePoint[] : T[K] } : never;
/** The chart's own shapes, placed by time, so bars loaded later do not move them; and a table, which sits in a corner of the pane. */
export type TimedDrawing = (
  | Timed<Extract<IndicatorDrawing, { kind: 'box' | 'line' | 'label' | 'polyline' }>>
  | Extract<IndicatorDrawing, { kind: 'table' }>
) & {
  /** Drawn behind the candles, by an indicator that has a `background` plot. */
  behind?: boolean;
};

/**
 * The other indicators of the library, by id, as code: `ta.custom(id)` runs one of them inside this worker.
 * `load` says which id this indicator has in the library, so a loop back to itself is found.
 */
export type ToWorker =
  | { type: 'load'; id: string; code: string; /** The shared libraries the app ships, by name: `lib(name)` reads them. */ libraries: Record<string, string> }
  | { type: 'library'; sources: Record<string, string> }
  | RunRequest;

export type FromWorker =
  | { type: 'loaded'; descriptor: IndicatorDescriptor; timeframes: string[]; buttons: IndicatorButtons | null }
  | { type: 'result'; id: number; lines: Record<string, Float64Array>; levels: number[] | null; drawings: TimedDrawing[]; ms: number }
  | { type: 'failed'; id: number | null; message: string; line: number | null }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; text: string };
