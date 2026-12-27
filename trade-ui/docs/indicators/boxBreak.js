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
    InpSpread: { default: 0, kind: 'number', min: 0, label: 'اسپرد (پوینت؛ طلا: ۱۰ = ۰٫۱ دلار)' },
    InpCommission: { default: 0, kind: 'number', min: 0, label: 'کمیسیون به ازای هر لات (دلار، رفت و برگشت)' },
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
    InpShowEntry: { default: true, label: 'سطح ورود به معامله' },
    InpShowLabels: { default: true, label: 'برچسب سود یا زیان و پیپ' },
    InpStatsOpen: { default: true, label: 'جدول آمار باز باشد' },
    InpPanelOpen: { default: true, label: 'پنل فیلتر باز باشد' },
    InpLevelColor: { default: '#7d9bff', kind: 'color', label: 'رنگ سطوح' },
    InpEntryColor: { default: '#9aa4b2', kind: 'color', label: 'رنگ سطح ورود' },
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
    // اسپرد: قیمت کندل‌ها «بید» است. خرید با «اسک» باز می‌شود (بید + اسپرد)؛ فروش که با بید باز می‌شود،
    // با اسک بسته می‌شود، پس حد ضرر و حد سود فروش وقتی زده می‌شوند که سقف و کف اسک به سطح برسد.
    const spread = Math.max(0, inputs.InpSpread) * point;
    const commission = Math.max(0, inputs.InpCommission);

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
        const hi = dir < 0 ? high + spread : high;
        const lo = dir < 0 ? low + spread : low;
        if (open.sl > 0 && (dir > 0 ? lo <= open.sl : hi >= open.sl)) {
          exit = open.sl;
          why = 'sl';
        } else if (open.tp > 0 && (dir > 0 ? hi >= open.tp : lo <= open.tp)) {
          exit = open.tp;
          why = 'tp';
        } else if (open.margin > 0) {
          const equity = balance + (close - open.entry) * dir * contract * open.lots - commission * open.lots;
          if (equity <= 0 || (equity / open.margin) * 100 <= inputs.InpCallLevel) {
            exit = close;
            why = 'call';
          }
        }
        if (exit > 0) {
          const fee = commission * open.lots;
          const gross = (exit - open.entry) * dir * contract * open.lots - fee;
          balance += gross;
          if (balance > peak) peak = balance;
          worst = Math.max(worst, peak > 0 ? ((peak - balance) / peak) * 100 : 100);
          if (balance <= 0) {
            balance = 0;
            dead = true;
          }
          trades.push({ ...open, to: i, exit, why, gross, fee, day: dayOf(bars.time[i]) });
          open = null;
          continue;
        }
        const equity = balance + (close - open.entry) * dir * contract * open.lots - commission * open.lots;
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
      // خرید با اسک باز می‌شود: حد ضرر و حد سود و حجم از همان قیمت حساب می‌شوند.
      if (side === 'buy') entry += spread;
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
    // هر برچسب جدا و ثابت روی یک کندل است: TP سبز بالای سقف کندل خروج، SL قرمز زیر کف آن، و سود یا زیان بالا یا زیر کندل ورود.
    const text = (time, value, label, position, color) => ({
      kind: 'label', at: { time, value }, text: label, position, style: 'text', color, textColor: color, size: 11, align: 'center', bold: true, italic: false,
    });
    if (inputs.InpShowLevels) {
      for (const level of levels) {
        if (!inScope(level.day)) continue;
        const from = { time: bars.time[level.from], value: level.high };
        const to = { time: bars.time[level.to], value: level.high };
        drawings.push({ kind: 'line', from, to, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
        drawings.push({ kind: 'line', from: { time: from.time, value: level.low }, to: { time: to.time, value: level.low }, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
      }
    }

    const pipText = (distance) => (Number.isFinite(distance) ? pips(distance) : '—');

    for (const trade of shown) {
      const won = trade.gross >= 0;
      const color = trade.why === 'call' ? inputs.InpCallColor : won ? inputs.InpWonColor : inputs.InpLostColor;
      if (inputs.InpShowEntry) {
        drawings.push({
          kind: 'line',
          from: { time: bars.time[trade.bar], value: trade.entry },
          to: { time: bars.time[trade.to], value: trade.entry },
          color: inputs.InpEntryColor, width: 1, lineStyle: 'dashed',
        });
      }
      if (inputs.InpShowTrades) {
        drawings.push({
          kind: 'line',
          from: { time: bars.time[trade.bar], value: trade.entry },
          to: { time: bars.time[trade.to], value: trade.exit },
          color, width: 2, lineStyle: 'dashed',
        });
      }
      if (inputs.InpShowLabels) {
        const entryAbove = trade.side === 'buy';
        drawings.push(text(bars.time[trade.bar], entryAbove ? bars.high[trade.bar] : bars.low[trade.bar], `${signed(trade.gross)} $`, entryAbove ? 'above' : 'below', color));
        if (trade.tpDistance > 0) drawings.push(text(bars.time[trade.to], bars.high[trade.to], `TP ${pipText(trade.tpDistance)} پیپ`, 'above', inputs.InpWonColor));
        if (trade.slDistance > 0) drawings.push(text(bars.time[trade.to], bars.low[trade.to], `SL ${pipText(trade.slDistance)} پیپ`, 'below', inputs.InpLostColor));
      }
    }

    // معاملهٔ باز: خط تا آخرین کندل و برچسب‌ها روی همان کندل‌ها.
    if (open && inScope(dayOf(bars.time[open.bar]))) {
      const lastClose = bars.close[n - 1];
      const dir = open.side === 'buy' ? 1 : -1;
      const floating = (lastClose - open.entry) * dir * contract * open.lots - commission * open.lots;
      const color = floating >= 0 ? inputs.InpWonColor : inputs.InpLostColor;
      if (inputs.InpShowEntry) {
        drawings.push({ kind: 'line', from: { time: bars.time[open.bar], value: open.entry }, to: { time: bars.time[n - 1], value: open.entry }, color: inputs.InpEntryColor, width: 1, lineStyle: 'dashed' });
      }
      if (inputs.InpShowTrades) {
        drawings.push({ kind: 'line', from: { time: bars.time[open.bar], value: open.entry }, to: { time: bars.time[n - 1], value: lastClose }, color, width: 2, lineStyle: 'dotted' });
      }
      if (inputs.InpShowLabels) {
        const entryAbove = open.side === 'buy';
        drawings.push(text(bars.time[open.bar], entryAbove ? bars.high[open.bar] : bars.low[open.bar], `باز ${signed(floating)} $`, entryAbove ? 'above' : 'below', color));
        if (open.tpDistance > 0) drawings.push(text(bars.time[n - 1], bars.high[n - 1], `TP ${pipText(open.tpDistance)} پیپ`, 'above', inputs.InpWonColor));
        if (open.slDistance > 0) drawings.push(text(bars.time[n - 1], bars.low[n - 1], `SL ${pipText(open.slDistance)} پیپ`, 'below', inputs.InpLostColor));
      }
    }

    // ---- جدول آمار: بالا-راست، کوچک، با دکمه باز و بسته می‌شود ----
    const statsCells = [];
    const statsRows = [
      ['سرمایه', money(capital)],
      ['موجودی پایان', money(balance)],
      ['روزهای معاملاتی', String(scopeDays.size)],
      ['معامله‌ها', String(shown.length)],
      ['سودده / ضررده', `${wins.length} / ${losses.length}`],
      ['کال مارجین / افت', `${calls} / ${percent(worst)}`],
      ['سود', money(won)],
      ['زیان', money(lost)],
      ['خالص', signed(net)],
      ['بازده', percent((net / capital) * 100)],
    ];
    statsCells.push({ column: 0, row: 0, text: inputs.InpFilterOn ? `آمار: ${scopeText}` : 'آمار معامله', columnSpan: 2, align: 'center', bold: true, size: 10, textColor: '#e6e9ee' });
    if (inputs.InpStatsOpen) {
      statsRows.forEach(([name, value], i) => {
        const color = name === 'خالص' ? (net >= 0 ? inputs.InpWonColor : inputs.InpLostColor) : undefined;
        statsCells.push({ column: 0, row: i + 1, text: name, align: 'right', size: 10 });
        statsCells.push({ column: 1, row: i + 1, text: value, align: 'left', textColor: color, bold: true, size: 10 });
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

    // ---- پنل فیلتر: زیر جدول آمار، در پایین-راست ----
    const panelCells = [];
    panelCells.push({ column: 0, row: 0, text: 'فیلتر روز', columnSpan: 2, align: 'center', bold: true, size: 10, textColor: '#e6e9ee' });
    if (inputs.InpPanelOpen) {
      const panelRows = [
        ['وضعیت', inputs.InpFilterOn ? 'فعال' : 'خاموش', inputs.InpFilterOn ? inputs.InpWonColor : '#97a0ae'],
        ['بازه', inputs.InpFilterOn ? scopeText : 'همه'],
        ['تاریخ', inputs.InpFilterOn ? `${dayDate(dayLow)} تا ${dayDate(dayHigh)}` : '—'],
        ['روز معاملاتی در بازه', String(scopeDays.size)],
        ['روز معاملاتی کل', String(allDays.size)],
      ];
      panelRows.forEach(([name, value, color], i) => {
        panelCells.push({ column: 0, row: i + 1, text: name, align: 'right', size: 10 });
        panelCells.push({ column: 1, row: i + 1, text: value, align: 'left', textColor: color, bold: true, size: 10 });
      });
    }
    drawings.push({
      kind: 'table',
      position: 'bottom-right',
      columns: 2,
      rows: inputs.InpPanelOpen ? 6 : 1,
      cells: panelCells,
      background: '#0f1217e6',
      frameColor: '#2a303a',
      borderColor: '#2a303a',
    });

    return { buy, sell, drawings };
  },
});
