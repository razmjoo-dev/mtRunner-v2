/**
 * Stops and targets in pips. Pure: the form and the sheets read and show them through levelField.ts.
 * A pip is 10 points on a 3- or 5-digit price (EURUSD 1.10000, USDJPY 110.000); on a 2- or 4-digit one it is a point.
 */

export type LevelSide = 'buy' | 'sell';
export type LevelKind = 'sl' | 'tp';
export type LevelUnit = 'pips' | 'price';

export function pipSize(spec: { digits: number; point: number }): number {
  return spec.digits === 3 || spec.digits === 5 ? spec.point * 10 : spec.point;
}

/** The price `pips` away from `entry`: a stop goes against the side, a target goes with it. Rounded to the symbol's digits. */
export function levelAt(entry: number, side: LevelSide, kind: LevelKind, pips: number, spec: { digits: number; point: number }): number {
  const up = side === 'buy' ? 1 : -1;
  const sign = kind === 'sl' ? -up : up;
  return Number((entry + sign * pips * pipSize(spec)).toFixed(spec.digits));
}

/** The distance of `price` from `entry`, in pips (how far it is, whichever side it is on). */
export function pipsTo(entry: number, price: number, spec: { digits: number; point: number }): number {
  return Math.round((Math.abs(price - entry) / pipSize(spec)) * 10) / 10;
}
