import { h, readNumber } from './dom';
import { levelAt, pipsTo, type LevelKind, type LevelSide, type LevelUnit } from './levels';

/** A stop-loss or take-profit field: in pips by default, or in price when its unit is switched to price. */
export interface LevelField {
  el: HTMLElement;
  /**
   * The level's price for an order or position on `side` (0: none). Undefined when the text is not usable: the caller says so.
   */
  read(side: LevelSide): number | undefined;
  /** Shows a price (0: nothing) in the field's unit. */
  write(price: number, side: LevelSide): void;
  /** Empties the field. */
  clear(): void;
}

/**
 * `entryOf(side)` is the price the pips are counted from: the entry of the order or the position (0: not known yet).
 */
export function levelField(label: string, spec: { digits: number; point: number }, kind: LevelKind, entryOf: (side: LevelSide) => number): LevelField {
  let unit: LevelUnit = 'pips';
  // The side the text was last read or written for: a price typed in pips is turned into one with it.
  let hint: LevelSide = 'buy';
  const input = h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', autocomplete: 'off', placeholder: 'بدون حد' });
  const toggle = h('button', { type: 'button', class: 'level-unit', title: 'واحد حد ضرر یا حد سود' }, 'پیپ');
  const show = () => {
    toggle.textContent = unit === 'pips' ? 'پیپ' : 'قیمت';
    input.setAttribute('placeholder', unit === 'pips' ? 'بدون حد (پیپ)' : 'بدون حد');
  };
  const text = (price: number, side: LevelSide): string => {
    if (!(price > 0)) return '';
    const entry = entryOf(side);
    if (unit === 'pips' && entry > 0) return String(pipsTo(entry, price, spec));
    return price.toFixed(spec.digits);
  };

  toggle.addEventListener('click', () => {
    const value = readNumber(input.value);
    const entry = entryOf(hint);
    // The value is kept as a price while the unit changes: a pip count is turned into the price it stands for.
    let price: number | null = null;
    if (value !== null && Number.isFinite(value) && value > 0) {
      if (unit === 'pips') price = entry > 0 ? levelAt(entry, hint, kind, value, spec) : null;
      else price = value;
    }
    unit = unit === 'pips' ? 'price' : 'pips';
    show();
    input.value = price === null ? '' : text(price, hint);
  });

  show();
  return {
    el: h('label', { class: 'field' }, h('span', {}, label), h('div', { class: 'level-row' }, input, toggle)),
    read(side) {
      hint = side;
      const raw = input.value.trim();
      if (!raw) return 0;
      const value = readNumber(raw);
      if (value === null || !Number.isFinite(value) || value < 0) return undefined;
      if (value === 0 || unit === 'price') return value;
      const entry = entryOf(side);
      if (!(entry > 0)) return undefined;
      return levelAt(entry, side, kind, value, spec);
    },
    write(price, side) {
      hint = side;
      input.value = text(price, side);
    },
    clear() {
      input.value = '';
    },
  };
}
