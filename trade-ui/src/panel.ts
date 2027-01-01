import { closing, h, ltr, money, put, readNumber, toast, tone } from './dom';
import { icon } from './icons';
import type { Market } from './market';
import type { Venue } from './venue';
import { historyList, orderForm, tradesList, type Part } from './trading';
import { explain } from './words';

const VOLUME = 'mt5:volume';
const TABS = { order: 'سفارش', trades: 'معامله‌ها', history: 'تاریخچه' } as const;
type Tab = keyof typeof TABS;

const volumes = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(VOLUME) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
};

/** The volume last typed in the ticket for `symbol`, in lots; undefined when none was. */
export function ticketVolume(symbol: string): number | undefined {
  const value = readNumber(volumes()[symbol] ?? '');
  return value !== null && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** The trading panel: a drawer under the chart (beside it on a phone held sideways), opened from the button on the chart. */
export class TradePanel {
  /** دکمهٔ گرد پنل، در ردیف دکمه‌های پایین‌چپ نمودار. */
  readonly button = h('button', { class: 'chart-button trade-open', title: 'پنل معامله', 'aria-label': 'پنل معامله', 'aria-expanded': 'false', onclick: () => this.toggle() });
  readonly el = h('section', { class: 'panel', hidden: true, 'aria-label': 'پنل معامله' });
  private readonly tabs = h('div', { class: 'segments' });
  private readonly body = h('div', { class: 'panel-body' });
  private readonly money = h('button', { class: 'panel-money', onclick: () => this.onAccount() });
  private tab: Tab = 'order';
  private part: Part | null = null;
  private symbol = '';
  private built = '';
  private asked = 0;
  private stopBack: (() => void) | null = null;

  /** The venue orders go to now: MetaTrader, or the replay's demo account. */
  constructor(private readonly market: Market, private readonly venue: () => Venue, private readonly show: (symbol: string) => void, private readonly onAccount: () => void) {
    this.el.append(h('header', {}, this.tabs, h('button', { class: 'icon', 'aria-label': 'بستن پنل معامله', onclick: () => this.toggle(false) }, '✕')), this.money, this.body);
    this.refresh();
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.el.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    this.stopBack?.();
    // The phone's back button closes it too.
    this.stopBack = open ? closing(() => this.toggle(false)) : null;
    if (open) void this.build();
    else this.end();
    this.refresh();
  }

  /** The symbol new orders are for: the active chart's. */
  setSymbol(symbol: string): void {
    if (symbol === this.symbol) return;
    this.symbol = symbol;
    if (this.open && this.tab === 'order') void this.build();
  }

  refresh(): void {
    const venue = this.venue();
    const live = venue.account();
    const count = venue.positions().length + venue.orders().length;
    const now = JSON.stringify([this.open, count, this.tab, live, venue.kind]);
    if (now === this.built) return;
    this.built = now;
    put(this.button, icon(this.open ? 'down' : 'trade'), count > 0 && h('b', { class: 'count' }, count));
    this.button.setAttribute('aria-label', this.open ? 'بستن پنل معامله' : 'پنل معامله');
    put(this.tabs, ...(Object.keys(TABS) as Tab[]).map((tab) => h('button', { class: tab === this.tab ? 'on' : '', onclick: () => this.pick(tab) }, TABS[tab], tab === 'trades' && h('b', { class: 'count' }, count > 0 && count))));
    put(this.money, live && h('span', {}, venue.kind === 'demo' ? 'حساب دمو · ' : 'ارزش حساب '), live && ltr(`${money(live.equity, live.digits)} ${live.currency}`), live && venue.positions().length > 0 && ltr(money(live.profit, live.digits), `strong ${tone(live.profit)}`));
  }

  private pick(tab: Tab): void {
    this.tab = tab;
    this.refresh();
    void this.build();
  }

  private end(): void {
    this.asked++;
    this.part?.stop();
    this.part = null;
    put(this.body);
  }

  private async build(): Promise<void> {
    this.end();
    const mine = this.asked;
    const { symbol, tab } = this;
    try {
      const spec = tab === 'order' ? await this.market.spec(symbol) : null;
      if (mine !== this.asked) return;
      const venue = this.venue();
      if (spec) this.part = orderForm(venue, symbol, spec, volumes()[symbol] ?? '', (text) => localStorage.setItem(VOLUME, JSON.stringify({ ...volumes(), [symbol]: text })));
      else this.part = tab === 'trades' ? tradesList(this.market, venue, this.show) : historyList(venue);
      put(this.body, tab === 'order' && h('p', { class: 'panel-symbol' }, ltr(symbol, 'strong')), this.part.el);
      this.body.scrollTop = 0;
    } catch (error) {
      if (mine === this.asked) toast(explain(error), true);
    }
  }
}
