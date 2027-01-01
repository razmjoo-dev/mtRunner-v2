import type { SymbolSpec } from './market';

type Kind = 'market' | 'limit' | 'stop' | 'stopLimit';

/**
 * The rules an order is checked by before it is sent, from the order sheet and from the chart. Pure: no page, no bridge.
 */

export function volumeError(volume: number, spec: SymbolSpec): string {
  if (volume < spec.volumeMin - 1e-9 || volume > spec.volumeMax + 1e-9) return `حجم باید بین ${spec.volumeMin} و ${spec.volumeMax} لات باشد.`;
  const steps = volume / spec.volumeStep;
  return spec.volumeStep > 0 && Math.abs(steps - Math.round(steps)) > 1e-6 ? `حجم باید مضربی از ${spec.volumeStep} لات باشد.` : '';
}

/** On which side of the price a stop loss, a take profit and a pending order's price have to be. */
export function orderError(side: 'buy' | 'sell', kind: Kind, now: number, price: number, limit: number, sl: number, tp: number): string {
  const up = side === 'buy' ? 1 : -1;
  if (kind === 'limit' && (now - price) * up <= 0) return side === 'buy' ? 'قیمت خرید لیمیت باید پایین‌تر از قیمت بازار باشد.' : 'قیمت فروش لیمیت باید بالاتر از قیمت بازار باشد.';
  if ((kind === 'stop' || kind === 'stopLimit') && (price - now) * up <= 0) return side === 'buy' ? 'قیمت خرید استاپ باید بالاتر از قیمت بازار باشد.' : 'قیمت فروش استاپ باید پایین‌تر از قیمت بازار باشد.';
  const at = kind === 'market' ? now : kind === 'stopLimit' ? limit : price;
  if (sl > 0 && (at - sl) * up <= 0) return side === 'buy' ? 'حد ضررِ خرید باید پایین‌تر از قیمت باشد.' : 'حد ضررِ فروش باید بالاتر از قیمت باشد.';
  if (tp > 0 && (tp - at) * up <= 0) return side === 'buy' ? 'حد سودِ خرید باید بالاتر از قیمت باشد.' : 'حد سودِ فروش باید پایین‌تر از قیمت باشد.';
  return '';
}
