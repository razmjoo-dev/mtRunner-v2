// ⚠️ این کد از اپ حذف شده است و فقط برای مطالعه و کپی دستی است.
// طلا (XAUUSD): اندازهٔ قرارداد ۱۰۰ اونس، پوینت ۰٫۰۱ (رقم دوم)، پیپ ۰٫۱ (رقم اول = ۱۰ پوینت).
// با ۰٫۰۱ لات طلا (۱ اونس) هر ۱ دلار حرکت = ۱ دلار سود یا زیان؛ مارجین = قیمت × ۱۰۰ × لات ÷ اهرم.
//
// سقف‌شکن جعبه — Box Break (نسخهٔ ۲)
//
// روی کندلی که قیمت روی آن ایستاده، از سقف و کف دو خط کشیده می‌شود. اولین بسته‌شدنی که از یکی از
// دو خط بیرون بزند، در همان جهت یک معامله باز می‌کند و خط دیگر کنار گذاشته می‌شود. حد ضرر به اندازهٔ
// ارتفاع همان کندل (یا فاصلهٔ دستی) و حد سود ضریبی از آن. هر لحظه یک معامله باز است؛ حجم با موجودی
// جلو می‌رود و وقتی مارجین تمام شود حساب کال می‌شود.
//
// هر معامله یک برچسب دارد: سود یا زیان به دلار و فاصلهٔ حد ضرر و حد سود به پیپ.
// آمار و معامله‌ها را می‌شود به چند روز خاص فیلتر کرد (روز پیش، مثلاً «۹» یا «۱۳ تا ۱۷»).
// دو دکمه، جدول آمار و پنل فیلتر را باز و بسته می‌کنند. هیچ سقف تعداد خطی وجود ندارد.

const STEP = 0.01;
const DAY = 86400000;
/** ساعت ایران (+۰۳:۳۰): روز معاملاتی همان روز ساعت ایران است. */
const IRAN = 12600000;

const dayOf = (time) => Math.floor((time + IRAN) / DAY);
const dayDate = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const money = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value) => `${value.toFixed(1)}%`;
const signed = (value) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;
const count = (value, most) => Math.max(0, Math.min(most, Math.floor(Number(value) || 0)));

defineIndicator({
  id: 'boxBreak',
  name: 'سقف‌شکن جعبه (بک‌تست)',
  shortName: 'Box Break',
  placement: 'overlay',
  inputs: {
    // سرمایه و حجم
    InpCapital: { default: 1000, kind: 'number', min: 1, label: 'سرمایهٔ اولیه (دلار)' },
    InpLotPer100: { default: 0.01, kind: 'number', min: 0.001, step: 0.001, label: 'لات به ازای هر ۱۰۰ دلار' },
    InpContract: { default: 100, kind: 'number', min: 1, label: 'اندازهٔ قرارداد (طلا ۱۰۰ اونس؛ فارکس ۱۰۰٬۰۰۰)' },
    InpLeverage: { default: 100, kind: 'int', min: 1, max: 1000, label: 'اهرم' },
    InpCallLevel: { default: 50, kind: 'number', min: 0, max: 100, label: 'کال مارجین (٪ سطح مارجین)' },
    // شکست
    InpConfirm: {
      default: 'close',
      options: [
        { value: 'close', label: 'بسته‌شدن کندل بیرون سطح' },
        { value: 'touch', label: 'لمس سطح' },
      ],
      label: 'تأیید شکست',
    },
    InpMaxBars: { default: 0, kind: 'int', min: 0, label: 'عمر سطح (کندل، ۰ = بی‌پایان)' },
    // حد ضرر و حد سود
    InpStop: {
      default: 'auto',
      options: [
        { value: 'auto', label: 'ارتفاع کندل' },
        { value: 'manual', label: 'دستی (پوینت)' },
        { value: 'off', label: 'بدون حد ضرر' },
      ],
      label: 'حد ضرر',
    },
    InpTarget: {
      default: 'auto',
      options: [
        { value: 'auto', label: 'ضریبی از ارتفاع کندل' },
        { value: 'manual', label: 'دستی (پوینت)' },
        { value: 'off', label: 'بدون حد سود' },
      ],
      label: 'حد سود',
    },
    InpTpMultiple: { default: 2, kind: 'number', min: 0, label: 'ضریب حد سود' },
    InpSlPoints: { default: 200, kind: 'number', min: 0, label: 'حد ضرر دستی (پوینت؛ طلا: ۲۰۰ = ۲ دلار)' },
    InpTpPoints: { default: 400, kind: 'number', min: 0, label: 'حد سود دستی (پوینت؛ طلا: ۴۰۰ = ۴ دلار)' },
    // فیلتر روز: «از» و «تا» بر حسب روز پیش نسبت به آخرین کندل؛ ۹ و ۹ یعنی ۹ روز پیش، ۱۷ و ۱۳ یعنی ۱۳ تا ۱۷ روز پیش
    InpFilterOn: { default: false, label: 'فیلتر روز فعال' },
    InpDayFrom: { default: 0, kind: 'int', min: 0, max: 36500, label: 'از (روز پیش)' },
    InpDayTo: { default: 0, kind: 'int', min: 0, max: 36500, label: 'تا (روز پیش)' },
    // نمایش
    InpShowLevels: { default: true, label: 'خطوط سقف و کف' },
    InpShowTrades: { default: true, label: 'خط معامله‌ها' },
    InpShowLabels: { default: true, label: 'برچسب سود یا زیان و پیپ' },
    InpStatsOpen: { default: true, label: 'جدول آمار باز باشد' },
    InpPanelOpen: { default: true, label: 'پنل فیلتر باز باشد' },
    InpLevelColor: { default: '#7d9bff', kind: 'color', label: 'رنگ سطوح' },
    InpWonColor: { default: '#26a69a', kind: 'color', label: 'رنگ معاملهٔ سودده' },
    InpLostColor: { default: '#ef5350', kind: 'color', label: 'رنگ معاملهٔ ضررده' },
    InpCallColor: { default: '#ffb300', kind: 'color', label: 'رنگ کال مارجین' },
  },
  // دو دکمهٔ کوچک روی نمودار: جدول آمار و پنل فیلتر را باز و بسته می‌کنند.
  buttons: {
    items: [
      { input: 'InpStatsOpen', label: 'آمار' },
      { input: 'InpPanelOpen', label: 'فیلتر' },
    ],
  },
  plots: [
    { key: 'buy', title: 'خرید', kind: 'markers', shape: 'triangleUp', position: 'belowBar', color: '#26a69a' },
    { key: 'sell', title: 'فروش', kind: 'markers', shape: 'triangleDown', position: 'aboveBar', color: '#ef5350' },
  ],

  calculate({ bars, inputs, chart }) {
    const n = bars.length;
    const buy = new Array(n).fill(null);
    const sell = new Array(n).fill(null);
    const drawings = [];
    if (n < 2) return { buy, sell, drawings };

    // پوینت و پیپ: طلا پوینت ۰٫۰۱ و پیپ ۰٫۱؛ پیپ همیشه ۱۰ پوینت است.
    const point = chart.point > 0 ? chart.point : 0;
    const pip = point > 0 ? point * 10 : 0.1;
    const pips = (distance) => {
      const value = distance / pip;
      return Number.isInteger(value) ? String(value) : value.toFixed(1);
    };
    const contract = Math.max(1, inputs.InpContract);
    const leverage = Math.max(1, inputs.InpLeverage);
    const capital = Math.max(1, inputs.InpCapital);
    const onStep = (lots) => Math.round(lots * 100) / 100;

    let balance = capital;
    let peak = capital;
    let worst = 0;
    let dead = false;
    let open = null;
    let pool = null;
    const levels = [];
    const trades = [];

    /** حجمی که به موجودی می‌خورد و با مارجین جواب می‌دهد؛ ۰ یعنی با این موجودی نمی‌شود معامله کرد. */
    const lotsFor = (available, price) => {
      let lots = Math.floor((Math.max(0, available) / 100) * inputs.InpLotPer100 / STEP + 1e-9) * STEP;
      if (lots < STEP) lots = STEP;
      const most = Math.floor((Math.max(0, available) * leverage) / (price * contract) / STEP + 1e-9) * STEP;
      return onStep(Math.min(lots, most));
    };

    for (let i = 1; i < n; i++) {
      const high = bars.high[i];
      const low = bars.low[i];
      const close = bars.close[i];

      // ۱) معاملهٔ باز: حد ضرر، حد سود، یا کال مارجین.
      if (open) {
        const dir = open.side === 'buy' ? 1 : -1;
        let exit = 0;
        let why = '';
        if (open.sl > 0 && (dir > 0 ? low <= open.sl : high >= open.sl)) {
          exit = open.sl;
          why = 'sl';
        } else if (open.tp > 0 && (dir > 0 ? high >= open.tp : low <= open.tp)) {
          exit = open.tp;
          why = 'tp';
        } else if (open.margin > 0) {
          const equity = balance + (close - open.entry) * dir * contract * open.lots;
          if (equity <= 0 || (equity / open.margin) * 100 <= inputs.InpCallLevel) {
            exit = close;
            why = 'call';
          }
        }
        if (exit > 0) {
          const gross = (exit - open.entry) * dir * contract * open.lots;
          balance += gross;
          if (balance > peak) peak = balance;
          worst = Math.max(worst, peak > 0 ? ((peak - balance) / peak) * 100 : 100);
          if (balance <= 0) {
            balance = 0;
            dead = true;
          }
          trades.push({ ...open, to: i, exit, why, gross, day: dayOf(bars.time[i]) });
          open = null;
          continue;
        }
        const equity = balance + (close - open.entry) * dir * contract * open.lots;
        if (equity > peak) peak = equity;
        worst = Math.max(worst, peak > 0 ? ((peak - equity) / peak) * 100 : 100);
        continue;
      }

      // ۲) بی‌معامله: اگر سطحی نیست، از کندل قبلی ساخته می‌شود.
      if (!pool) pool = { from: i - 1, high: bars.high[i - 1], low: bars.low[i - 1] };

      // ۳) عبور از یکی از دو سطح.
      let side = null;
      let entry = 0;
      if (inputs.InpConfirm === 'touch') {
        const up = high >= pool.high;
        const down = low <= pool.low;
        if (up && down) side = close >= bars.open[i] ? 'buy' : 'sell';
        else if (up) side = 'buy';
        else if (down) side = 'sell';
        entry = side === 'buy' ? pool.high : side === 'sell' ? pool.low : 0;
      } else if (close > pool.high) {
        side = 'buy';
        entry = close;
      } else if (close < pool.low) {
        side = 'sell';
        entry = close;
      }

      if (!side) {
        // بین دو سطح: هیچ معامله‌ای ساخته نمی‌شود.
        if (inputs.InpMaxBars > 0 && i - pool.from >= inputs.InpMaxBars) {
          levels.push({ ...pool, to: i, day: dayOf(bars.time[i]) });
          pool = null;
        }
        continue;
      }

      // سطحی که شکست، تا همین کندل کشیده می‌شود و سطح دیگر کنار می‌رود.
      levels.push({ ...pool, to: i, day: dayOf(bars.time[i]) });
      const range = pool.high - pool.low;
      pool = null;

      if (dead) continue;
      const lots = lotsFor(balance, entry);
      if (lots < STEP) continue;
      const dir = side === 'buy' ? 1 : -1;
      const slDistance = inputs.InpStop === 'manual' ? inputs.InpSlPoints * point : inputs.InpStop === 'auto' ? range : 0;
      const tpDistance = inputs.InpTarget === 'manual' ? inputs.InpTpPoints * point : inputs.InpTarget === 'auto' ? range * inputs.InpTpMultiple : 0;
      open = {
        side,
        bar: i,
        entry,
        lots,
        sl: slDistance > 0 ? entry - dir * slDistance : 0,
        tp: tpDistance > 0 ? entry + dir * tpDistance : 0,
        slDistance,
        tpDistance,
        margin: (entry * contract * lots) / leverage,
      };
      if (side === 'buy') buy[i] = entry;
      else sell[i] = entry;
    }
    if (pool) levels.push({ ...pool, to: n - 1, day: dayOf(bars.time[n - 1]) });

    // ---- فیلتر روز ----
    const last = dayOf(bars.time[n - 1]);
    const near = count(inputs.InpDayFrom, 36500);
    const far = count(inputs.InpDayTo, 36500);
    const dayLow = last - Math.max(near, far); // بازه، به روز تقویمی
    const dayHigh = last - Math.min(near, far);
    const inScope = (day) => !inputs.InpFilterOn || (day >= dayLow && day <= dayHigh);
    const scopeText = Math.min(near, far) === Math.max(near, far) ? `${near} روز پیش` : `${Math.max(near, far)} تا ${Math.min(near, far)} روز پیش`;

    const closed = trades;
    const shown = closed.filter((t) => inScope(t.day));
    const allDays = new Set(closed.map((t) => t.day));
    const scopeDays = new Set(shown.map((t) => t.day));

    // ---- آمار (فقط بازهٔ انتخاب‌شده، یا همه) ----
    const wins = shown.filter((t) => t.gross >= 0);
    const losses = shown.filter((t) => t.gross < 0);
    const calls = shown.filter((t) => t.why === 'call').length;
    const won = wins.reduce((sum, t) => sum + t.gross, 0);
    const lost = losses.reduce((sum, t) => sum - t.gross, 0);
    const net = won - lost;

    // ---- شکل‌ها ----
    if (inputs.InpShowLevels) {
      for (const level of levels) {
        if (!inScope(level.day)) continue;
        const from = { time: bars.time[level.from], value: level.high };
        const to = { time: bars.time[level.to], value: level.high };
        drawings.push({ kind: 'line', from, to, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
        drawings.push({ kind: 'line', from: { time: from.time, value: level.low }, to: { time: to.time, value: level.low }, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
      }
    }

    const slText = (distance) => (distance > 0 ? `SL ${pips(distance)} پیپ` : 'SL —');
    const tpText = (distance) => (distance > 0 ? `TP ${pips(distance)} پیپ` : 'TP —');

    if (inputs.InpShowTrades) {
      for (const trade of shown) {
        const color = trade.why === 'tp' ? inputs.InpWonColor : trade.why === 'call' ? inputs.InpCallColor : trade.gross >= 0 ? inputs.InpWonColor : inputs.InpLostColor;
        drawings.push({
          kind: 'line',
          from: { time: bars.time[trade.bar], value: trade.entry },
          to: { time: bars.time[trade.to], value: trade.exit },
          color,
          width: 2,
          lineStyle: 'dashed',
        });
        if (inputs.InpShowLabels) {
          const reason = trade.why === 'call' ? 'کال مارجین' : trade.why === 'tp' ? 'TP' : trade.why === 'sl' ? 'SL' : '';
          drawings.push({
            kind: 'label',
            at: { time: bars.time[trade.to], value: trade.exit },
            text: `${signed(trade.gross)} $ ${reason ? `(${reason}) ` : ''}· ${slText(trade.slDistance)} · ${tpText(trade.tpDistance)}`,
            position: trade.side === 'buy' ? 'above' : 'below',
            style: 'bubble',
            color,
            textColor: '#ffffff',
            size: 11,
            align: 'center',
            bold: false,
            italic: false,
          });
        }
      }
    }

    // معاملهٔ باز: خط چین تا آخرین کندل و برچسب شناور.
    if (open && inScope(dayOf(bars.time[open.bar])) && inputs.InpShowTrades) {
      const lastClose = bars.close[n - 1];
      const dir = open.side === 'buy' ? 1 : -1;
      const floating = (lastClose - open.entry) * dir * contract * open.lots;
      const color = floating >= 0 ? inputs.InpWonColor : inputs.InpLostColor;
      drawings.push({
        kind: 'line',
        from: { time: bars.time[open.bar], value: open.entry },
        to: { time: bars.time[n - 1], value: lastClose },
        color,
        width: 2,
        lineStyle: 'dotted',
      });
      if (inputs.InpShowLabels) {
        drawings.push({
          kind: 'label',
          at: { time: bars.time[n - 1], value: lastClose },
          text: `باز ${signed(floating)} $ · ${slText(open.slDistance)} · ${tpText(open.tpDistance)}`,
          position: open.side === 'buy' ? 'above' : 'below',
          style: 'bubble',
          color,
          textColor: '#ffffff',
          size: 11,
          align: 'center',
          bold: false,
          italic: false,
        });
      }
    }

    // ---- جدول آمار: با دکمه باز و بسته می‌شود ----
    const title = (cells, text, rows) => {
      cells.push({ column: 0, row: 0, text, columnSpan: 2, align: 'center', bold: true, textColor: '#e6e9ee' });
      return rows;
    };
    const statsCells = [];
    const statsRows = [
      ['سرمایه', money(capital)],
      ['موجودی پایان', money(balance)],
      ['روزهای معاملاتی ثبت‌شده', String(scopeDays.size)],
      ['معامله‌ها', String(shown.length)],
      ['سودده', String(wins.length)],
      ['ضررده', String(losses.length)],
      ['کال مارجین', String(calls)],
      ['سود', money(won)],
      ['زیان', money(lost)],
      ['خالص', `${signed(net)}`],
      ['بازده', percent((net / capital) * 100)],
      ['بیشترین افت', percent(worst)],
    ];
    title(statsCells, inputs.InpFilterOn ? `آمار: ${scopeText}` : 'آمار معامله', 1);
    if (inputs.InpStatsOpen) {
      statsRows.forEach(([name, value], i) => {
        const color = name === 'خالص' ? (net >= 0 ? inputs.InpWonColor : inputs.InpLostColor) : undefined;
        statsCells.push({ column: 0, row: i + 1, text: name, align: 'right' });
        statsCells.push({ column: 1, row: i + 1, text: value, align: 'left', textColor: color, bold: true });
      });
    }
    drawings.push({
      kind: 'table',
      position: 'top-right',
      columns: 2,
      rows: inputs.InpStatsOpen ? statsRows.length + 1 : 1,
      cells: statsCells,
      background: '#0f1217e6',
      frameColor: '#2a303a',
      borderColor: '#2a303a',
    });

    // ---- پنل فیلتر: کنار جدول آمار ----
    const panelCells = [];
    title(panelCells, 'فیلتر روز', 1);
    if (inputs.InpPanelOpen) {
      const panelRows = [
        ['وضعیت', inputs.InpFilterOn ? 'فعال' : 'خاموش', inputs.InpFilterOn ? inputs.InpWonColor : '#97a0ae'],
        ['بازه', inputs.InpFilterOn ? scopeText : 'همه'],
        ['تاریخ', inputs.InpFilterOn ? `${dayDate(dayLow)} تا ${dayDate(dayHigh)}` : '—'],
        ['روزهای معاملاتی در بازه', String(scopeDays.size)],
        ['روزهای معاملاتی کل', String(allDays.size)],
        ['آخرین کندل', dayDate(last)],
      ];
      panelRows.forEach(([name, value, color], i) => {
        panelCells.push({ column: 0, row: i + 1, text: name, align: 'right' });
        panelCells.push({ column: 1, row: i + 1, text: value, align: 'left', textColor: color, bold: true });
      });
      panelCells.push({ column: 0, row: panelRows.length + 1, text: 'از و تا را در تنظیمات (روز پیش) وارد کنید.', columnSpan: 2, align: 'center', textColor: '#97a0ae' });
    }
    drawings.push({
      kind: 'table',
      position: 'top-center',
      columns: 2,
      rows: inputs.InpPanelOpen ? 8 : 1,
      cells: panelCells,
      background: '#0f1217e6',
      frameColor: '#2a303a',
      borderColor: '#2a303a',
    });

    return { buy, sell, drawings };
  },
});
