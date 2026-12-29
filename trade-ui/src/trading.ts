import { trades } from './history';
import type { Market, PendingOrder, Position, SymbolSpec } from './market';
import type { Venue } from './venue';
import { busy, confirmSheet, decimals, h, ltr, money, openSheet, put, readNumber, toast, tone } from './dom';
import { inIran } from './clock';
import { KINDS, SIDES, explain, explainTrade } from './words';

type Kind = keyof typeof KINDS;

const field = (label: string, input: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), input);
const numberInput = (value: string, placeholder = ''): HTMLInputElement => h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', autocomplete: 'off', value, placeholder });
const priceText = (price: number, digits: number): string => (price > 0 ? price.toFixed(digits) : '');

/** A number typed into `input`; tells what is wrong with it and gives undefined when it cannot be used. */
function take(input: HTMLInputElement, name: string, needed: boolean): number | undefined {
  const value = readNumber(input.value);
  if (value === null && !needed) return 0;
  if (value === null || !Number.isFinite(value) || value < 0 || (needed && value === 0)) {
    toast(`${name} را درست وارد کنید.`, true);
    input.focus();
    return undefined;
  }
  return value;
}

function volumeError(volume: number, spec: SymbolSpec): string {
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

/** A part of the trading panel, and what ends it. */
export interface Part {
  el: HTMLElement;
  stop(): void;
}

/** The form for a new order. */
export function orderForm(venue: Venue, symbol: string, spec: SymbolSpec, volumeText: string, onVolume: (text: string) => void): Part {
  let kind: Kind = 'market';
  const volume = numberInput(volumeText || String(spec.volumeMin));
  const price = numberInput('');
  const limit = numberInput('');
  const sl = numberInput('', 'بدون حد');
  const tp = numberInput('', 'بدون حد');
  const kinds = h('div', { class: 'segments' });
  const prices = h('div', { class: 'fields' });
  const buttons = h('div', { class: 'row' });
  const make = (side: 'buy' | 'sell') => h('button', { class: `wide trade ${side}` }, h('span', {}, SIDES[side]), ltr('—'));
  const sell = make('sell');
  const buy = make('buy');
  const why = h('p', { class: 'note bad' });

  const drawKind = () => {
    put(kinds, ...(Object.keys(KINDS) as Kind[]).map((k) => h('button', { class: k === kind ? 'on' : '', onclick: () => pick(k) }, KINDS[k])));
    put(prices, kind !== 'market' && field(kind === 'stopLimit' ? 'قیمت فعال‌شدن' : 'قیمت سفارش', price), kind === 'stopLimit' && field('قیمت لیمیت', limit));
  };
  const pick = (k: Kind) => {
    kind = k;
    const quote = venue.quote(symbol);
    if (k !== 'market' && !price.value && quote) price.value = quote.bid.toFixed(spec.digits);
    if (k === 'stopLimit' && !limit.value) limit.value = price.value;
    drawKind();
  };
  const step = (by: number) => {
    const now = readNumber(volume.value) || 0;
    const next = Math.min(spec.volumeMax, Math.max(spec.volumeMin, Math.round((now + by * spec.volumeStep) / spec.volumeStep) * spec.volumeStep));
    volume.value = next.toFixed(decimals(spec.volumeStep));
  };
  const drawQuote = () => {
    const quote = venue.quote(symbol);
    sell.lastElementChild!.textContent = quote ? quote.bid.toFixed(spec.digits) : '—';
    buy.lastElementChild!.textContent = quote ? quote.ask.toFixed(spec.digits) : '—';
    spread.textContent = quote ? String(Math.round((quote.ask - quote.bid) * 10 ** spec.digits)) : '';
    if (!sell.classList.contains('busy') && !buy.classList.contains('busy')) sell.disabled = buy.disabled = !venue.canTrade() || !quote;
    why.textContent = venue.reason();
  };

  const send = (side: 'buy' | 'sell', button: HTMLButtonElement, other: HTMLButtonElement) => {
    const quote = venue.quote(symbol);
    const lots = take(volume, 'حجم', true);
    if (lots === undefined || !quote) return;
    const at = kind === 'market' ? 0 : take(price, 'قیمت', true);
    const then = kind === 'stopLimit' ? take(limit, 'قیمت لیمیت', true) : 0;
    const stop = take(sl, 'حد ضرر', false);
    const target = take(tp, 'حد سود', false);
    if (at === undefined || then === undefined || stop === undefined || target === undefined) return;
    const wrong = volumeError(lots, spec) || orderError(side, kind, side === 'buy' ? quote.ask : quote.bid, at, then, stop, target);
    if (wrong) return toast(wrong, true);
    onVolume(volume.value);
    other.disabled = true;
    void busy(button, async () => {
      try {
        const done = await venue.trade('order', { symbol, side, type: kind, volume: lots, price: at || undefined, limit: then || undefined, sl: stop || undefined, tp: target || undefined });
        toast(kind === 'market' ? `${SIDES[side]} ${done.volume || lots} لات ${symbol} انجام شد.` : `سفارش ${KINDS[kind]} ${SIDES[side]} ثبت شد.`);
        for (const input of [price, limit, sl, tp]) input.value = '';
        pick('market');
        // The buttons stay where they are: a double tap is not a second order.
        await new Promise((ready) => setTimeout(ready, 1200));
      } catch (error) {
        toast(explainTrade(error), true);
      }
    }).then(drawQuote);
  };
  sell.addEventListener('click', () => send('sell', sell, buy));
  buy.addEventListener('click', () => send('buy', buy, sell));

  const spread = ltr('', 'spread');
  put(buttons, sell, spread, buy);
  const el = h(
    'div',
    { class: 'order' },
    h('div', { class: 'deal' }, buttons, why),
    kinds,
    field('حجم (لات)', h('div', { class: 'stepper', dir: 'ltr' }, h('button', { 'aria-label': 'کمتر', onclick: () => step(-1) }, '−'), volume, h('button', { 'aria-label': 'بیشتر', onclick: () => step(1) }, '+'))),
    prices,
    h('div', { class: 'fields two' }, field('حد ضرر', sl), field('حد سود', tp)),
  );
  drawKind();
  drawQuote();
  return { el, stop: venue.subscribe(drawQuote) };
}

function positionSheet(market: Market, venue: Venue, ticket: string): void {
  const find = () => venue.positions().find((p) => p.ticket === ticket);
  const first = find();
  if (!first) return;
  const { symbol } = first;
  void market.spec(symbol).then((spec) => {
    const sl = numberInput(priceText(first.sl, spec.digits), 'بدون حد');
    const tp = numberInput(priceText(first.tp, spec.digits), 'بدون حد');
    const part = numberInput(String(first.volume));
    const facts = h('div', { class: 'facts' });
    const draw = () => {
      const position = find();
      if (!position) {
        // Closed here, or by its stop: there is nothing left to manage.
        if (venue.account() !== null) sheet.close();
        return;
      }
      put(
        facts,
        h('b', { class: position.side }, SIDES[position.side]),
        ltr(`${position.volume} @ ${position.open.toFixed(spec.digits)} → ${position.price.toFixed(spec.digits)}`),
        ltr(money(position.profit), tone(position.profit)),
        h('small', {}, 'سواپ ', ltr(money(position.swap)), ' · شماره ', ltr(ticket)),
      );
    };
    const run = (event: Event, op: 'protect' | 'close' | 'reverse', fields: Record<string, number>, done: string) =>
      busy(event.currentTarget as HTMLButtonElement, async () => {
        try {
          await venue.trade(op, { ticket, ...fields });
          toast(done);
        } catch (error) {
          toast(explainTrade(error), true);
        }
      });
    const stop = venue.subscribe(draw);
    const sheet = openSheet(`مدیریت معامله · ${symbol}`, stop);
    put(
      sheet.body,
      facts,
      h('div', { class: 'fields two' }, field('حد ضرر', sl), field('حد سود', tp)),
      h('button', {
        class: 'wide main',
        onclick: (event: Event) => {
          const position = find();
          const s = take(sl, 'حد ضرر', false);
          const t = take(tp, 'حد سود', false);
          if (!position || s === undefined || t === undefined) return;
          void run(event, 'protect', { sl: s, tp: t }, 'حد ضرر و حد سود ثبت شد.');
        },
      }, 'ثبت حد ضرر و حد سود'),
      venue.partialClose && field('حجم برای بستن (لات)', part),
      h('button', {
        class: 'wide danger',
        onclick: (event: Event) => {
          const position = find();
          const volume = venue.partialClose ? take(part, 'حجم', true) : position?.volume;
          if (!position || volume === undefined) return;
          if (volume > position.volume + 1e-9) return toast('حجم از حجم معامله بیشتر است.', true);
          const all = Math.abs(volume - position.volume) < 1e-9;
          const wrong = all ? '' : volumeError(volume, spec);
          if (wrong) return toast(wrong, true);
          void run(event, 'close', all ? {} : { volume }, all ? 'معامله بسته شد.' : `${volume} لات بسته شد.`);
        },
      }, 'بستن معامله'),
      h('button', {
        class: 'wide',
        onclick: async (event: Event) => {
          const button = event.currentTarget as HTMLButtonElement;
          const position = find();
          if (!position || !(await confirmSheet('معکوس کردن معامله', `معاملهٔ ${SIDES[position.side]} ${position.volume} لات ${symbol} بسته و همان حجم در جهت مخالف باز می‌شود.`, 'معکوس کن'))) return;
          await run({ currentTarget: button } as unknown as Event, 'reverse', {}, 'معامله معکوس شد.');
        },
      }, 'معکوس کردن'),
    );
    draw();
  }, (error) => toast(explain(error), true));
}

function pendingSheet(market: Market, venue: Venue, ticket: string): void {
  const find = () => venue.orders().find((o) => o.ticket === ticket);
  const order = find();
  if (!order) return;
  void market.spec(order.symbol).then((spec) => {
    const price = numberInput(priceText(order.price, spec.digits));
    const limit = numberInput(priceText(order.limit, spec.digits));
    const sl = numberInput(priceText(order.sl, spec.digits), 'بدون حد');
    const tp = numberInput(priceText(order.tp, spec.digits), 'بدون حد');
    const stop = venue.subscribe(() => venue.account() !== null && !find() && sheet.close());
    const sheet = openSheet(`مدیریت سفارش · ${order.symbol}`, stop);
    const run = (event: Event, op: 'modify' | 'cancel', fields: Record<string, number>, done: string) =>
      busy(event.currentTarget as HTMLButtonElement, async () => {
        try {
          await venue.trade(op, { ticket, ...fields });
          toast(done);
          sheet.close();
        } catch (error) {
          toast(explainTrade(error), true);
        }
      });
    put(
      sheet.body,
      h('div', { class: 'facts' }, h('b', { class: order.side }, `${SIDES[order.side]} ${KINDS[order.type]}`), ltr(`${order.volume} @ ${order.price.toFixed(spec.digits)}`), h('small', {}, 'شماره ', ltr(ticket))),
      h('div', { class: 'fields' }, field(order.type === 'stopLimit' ? 'قیمت فعال‌شدن' : 'قیمت سفارش', price), order.type === 'stopLimit' && field('قیمت لیمیت', limit)),
      h('div', { class: 'fields two' }, field('حد ضرر', sl), field('حد سود', tp)),
      h('button', {
        class: 'wide main',
        onclick: (event: Event) => {
          const p = take(price, 'قیمت', true);
          const l = order.type === 'stopLimit' ? take(limit, 'قیمت لیمیت', true) : 0;
          const s = take(sl, 'حد ضرر', false);
          const t = take(tp, 'حد سود', false);
          if (p === undefined || l === undefined || s === undefined || t === undefined) return;
          void run(event, 'modify', { price: p, sl: s, tp: t, ...(l ? { limit: l } : {}) }, 'سفارش تغییر کرد.');
        },
      }, 'ثبت تغییرها'),
      h('button', { class: 'wide danger', onclick: (event: Event) => void run(event, 'cancel', {}, 'سفارش لغو شد.') }, 'لغو سفارش'),
    );
  }, (error) => toast(explain(error), true));
}

const digitsOf = (market: Market, symbol: string, ...prices: number[]): number => market.knownSpec(symbol)?.digits ?? Math.max(...prices.map(decimals));

/** Open positions and pending orders; a press on one opens what can be done with it. */
export function tradesList(market: Market, venue: Venue, show: (symbol: string) => void): Part {
  const positions = h('div', { class: 'list' });
  const orders = h('div', { class: 'list' });
  const total = h('div', { class: 'facts' });
  const row = (item: Position | PendingOrder, detail: string, end: HTMLElement, open: () => void) =>
    h('div', { class: 'item' }, h('button', { class: 'item-main', onclick: open }, h('b', { class: item.side }, SIDES[item.side]), h('span', { class: 'grow' }, ltr(item.symbol, 'strong'), ltr(detail)), end), h('button', { class: 'icon', 'aria-label': `نمودار ${item.symbol}`, onclick: () => show(item.symbol) }, '📈'));
  let drawn = '';
  const draw = () => {
    const live = venue.account();
    const open = venue.positions();
    const waiting = venue.orders();
    const now = JSON.stringify([open, waiting, live]);
    if (now === drawn) return;
    drawn = now;
    put(total, h('span', {}, 'سود و زیان باز'), ltr(live ? `${money(live.profit, live.digits)} ${live.currency}` : '—', tone(live?.profit ?? 0)));
    put(positions, h('h3', {}, `معامله‌های باز (${open.length})`), open.length === 0 && h('p', { class: 'note' }, 'معاملهٔ بازی نیست.'), ...open.map((p) => {
      const d = digitsOf(market, p.symbol, p.open, p.price);
      return row(p, `${p.volume} · ${p.open.toFixed(d)} → ${p.price.toFixed(d)}`, ltr(money(p.profit), `strong ${tone(p.profit)}`), () => positionSheet(market, venue, p.ticket));
    }));
    put(orders, h('h3', {}, `سفارش‌های در انتظار (${waiting.length})`), waiting.length === 0 && h('p', { class: 'note' }, 'سفارشی در انتظار نیست.'), ...waiting.map((o) => row(o, `${o.volume} @ ${o.price.toFixed(digitsOf(market, o.symbol, o.price))}`, h('span', {}, KINDS[o.type]), () => pendingSheet(market, venue, o.ticket))));
  };
  draw();
  return { el: h('div', {}, total, positions, orders), stop: venue.subscribe(draw) };
}

export function historyList(venue: Venue): Part {
  const list = h('div', { class: 'list' });
  const ranges = h('div', { class: 'segments' });
  let asked = 0;
  const load = async (days: number) => {
    const mine = ++asked;
    put(ranges, ...([[1, 'امروز'], [7, 'هفته'], [30, 'ماه'], [365, 'سال']] as const).map(([d, name]) => h('button', { class: d === days ? 'on' : '', onclick: () => void load(d) }, name)));
    put(list, h('p', { class: 'note' }, 'در حال گرفتن…'));
    try {
      // One box per position: its prices, its stop and target, its commission, and what it made or lost after the commission.
      const closed = trades(await venue.history(days));
      if (mine !== asked) return;
      const sum = closed.reduce((s, t) => s + t.net, 0);
      const BY = { stop: 'حد ضرر', target: 'حد سود', manual: 'بسته‌شده' } as const;
      put(
        list,
        h('div', { class: 'facts' }, h('span', {}, `جمع ${closed.length} معامله`), ltr(money(sum), tone(sum))),
        closed.length === 0 && h('p', { class: 'note' }, 'در این بازه معامله‌ای نیست.'),
        ...closed.map((t) =>
          h(
            'div',
            { class: `item trade-box ${t.by}` },
            h('div', { class: 'trade-head' }, h('b', { class: t.side }, SIDES[t.side]), ltr(t.symbol, 'strong'), ltr(String(t.volume)), h('small', {}, BY[t.by])),
            ltr(`باز ${t.open} · بسته ${t.close}`),
            ltr(`حد ضرر ${t.stop > 0 ? t.stop : '—'} · حد سود ${t.target > 0 ? t.target : '—'}`),
            ltr(`کمیسیون ${money(t.commission)}`),
            h('small', {}, `${inIran(t.openTime)} تا ${inIran(t.closeTime)}`),
            h('div', { class: 'trade-net' }, ltr(money(t.net), tone(t.net))),
          ),
        ),
      );
    } catch (error) {
      if (mine === asked) put(list, h('p', { class: 'note bad' }, explain(error)));
    }
  };
  void load(7);
  return { el: h('div', {}, ranges, list), stop: () => void asked++ };
}
