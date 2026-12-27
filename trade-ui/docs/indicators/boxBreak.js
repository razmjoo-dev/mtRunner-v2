// ⚠️ این کد از اپ حذف شده است و فقط برای مطالعه و کپی دستی است.
// اصلاح محاسبات: اندازهٔ قرارداد پیش‌فرض طلا ۱۰۰ اونس است (نه ۱۰۰٬۰۰۰ فارکس). با ۰٫۰۱ لات طلا،
// هر ۱ دلار حرکت قیمت = ۱ دلار سود یا زیان است؛ مارجین = قیمت × ۱۰۰ × لات ÷ اهرم.
// نماد: طلا (XAUUSD) دو رقم اعشار دارد؛ پوینت = ۰٫۰۱ (رقم دوم) و پیپ = ۰٫۱ (رقم اول).
// سقف‌شکن جعبه — Box Break
//
// روی کندلی که قیمت روی آن ایستاده، از سقف و کفش دو خط کشیده می‌شود. اولین بسته‌شدنی که از یکی از
// دو خط بیرون بزند، در همان جهت یک معامله باز می‌کند و خط دیگر کنار گذاشته می‌شود: کندل‌هایی که بین دو
// سطح ماندند و عبور نکردند هیچ معامله‌ای نمی‌سازند. حد ضرر به اندازهٔ ارتفاع همان کندل است (یا فاصلهٔ
// دستی خودتان) و حد سود ضریبی از آن. هر لحظه یک معامله باز است، حجم با موجودی حساب جلو می‌رود و
// وقتی مارجین تمام شود حساب کال می‌شود. جدولی گوشهٔ نمودار می‌گوید کار چگونه پیش رفته است.

/** کوچک‌ترین پلهٔ حجم: ۰٫۰۱ لات. */
const STEP = 0.01;
/** بیشترین سطح و معامله‌ای که کشیده می‌شود؛ تاریخچهٔ بلندتر از این در جدول شمرده می‌شود و کشیده نمی‌شود. */
const MOST_LEVELS = 300;
const MOST_TRADES = 400;

const money = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value) => `${value.toFixed(1)}%`;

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
    // نمایش
    InpShowLevels: { default: true, label: 'خطوط سقف و کف' },
    InpShowTrades: { default: true, label: 'خط معامله‌ها' },
    InpShowStats: { default: true, label: 'جدول آمار' },
    InpLevelColor: { default: '#7d9bff', kind: 'color', label: 'رنگ سطوح' },
    InpWonColor: { default: '#26a69a', kind: 'color', label: 'رنگ معاملهٔ سودده' },
    InpLostColor: { default: '#ef5350', kind: 'color', label: 'رنگ معاملهٔ ضررده' },
    InpCallColor: { default: '#ffb300', kind: 'color', label: 'رنگ کال مارجین' },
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

    const point = chart.point > 0 ? chart.point : 0;
    const contract = Math.max(1, inputs.InpContract);
    const leverage = Math.max(1, inputs.InpLeverage);
    const capital = Math.max(1, inputs.InpCapital);
    /** حجم را روی پلهٔ ۰٫۰۱ لات می‌برد و صفرهای اضافهٔ اعشار شناور را پاک می‌کند. */
    const onStep = (lots) => Math.round(lots * 100) / 100;

    let balance = capital;
    let peak = capital;
    let worst = 0;
    let dead = false;
    let open = null;
    let pool = null;
    const levels = [];
    const trades = [];
    const stats = { trades: 0, wins: 0, losses: 0, calls: 0, won: 0, lost: 0 };

    /** حجمی که به موجودی می‌خورد و با مارجین جواب می‌دهد؛ ۰ یعنی با این موجودی نمی‌شود معامله کرد. */
    const lotsFor = (balance, price) => {
      let lots = Math.floor((Math.max(0, balance) / 100) * inputs.InpLotPer100 / STEP + 1e-9) * STEP;
      if (lots < STEP) lots = STEP;
      const most = Math.floor((Math.max(0, balance) * leverage) / (price * contract) / STEP + 1e-9) * STEP;
      return onStep(Math.min(lots, most));
    };

    if (n > 1) {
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
            // ارزش لحظه‌ای با بستهٔ همین کندل: اگر به سطح کال برسد، همان‌جا بسته می‌شود.
            const equity = balance + (close - open.entry) * dir * contract * open.lots;
            if (equity <= 0 || (equity / open.margin) * 100 <= inputs.InpCallLevel) {
              exit = close;
              why = 'call';
            }
          }
          if (exit > 0) {
            const gross = (exit - open.entry) * dir * contract * open.lots;
            balance += gross;
            stats.trades++;
            if (why === 'call') stats.calls++;
            if (gross >= 0) {
              stats.wins++;
              stats.won += gross;
            } else {
              stats.losses++;
              stats.lost += -gross;
            }
            if (balance > peak) peak = balance;
            worst = Math.max(worst, peak > 0 ? ((peak - balance) / peak) * 100 : 100);
            if (balance <= 0) {
              balance = 0;
              dead = true;
            }
            trades.push({ side: open.side, bar: open.bar, entry: open.entry, to: i, exit, why });
            open = null;
            continue;
          }
          // هنوز باز است: این کندل معاملهٔ تازه‌ای نمی‌سازد.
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
          // بین دو سطح: سطح‌ها بلندتر می‌شوند و هیچ معامله‌ای ساخته نمی‌شود.
          if (inputs.InpMaxBars > 0 && i - pool.from >= inputs.InpMaxBars) {
            levels.push({ ...pool, to: i });
            pool = null;
          }
          continue;
        }

        // سطحی که شکست، تا همین کندل کشیده می‌شود و سطح دیگر کنار می‌رود.
        levels.push({ ...pool, to: i });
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
          margin: (entry * contract * lots) / leverage,
        };
        if (side === 'buy') buy[i] = entry;
        else sell[i] = entry;
      }

      if (pool) levels.push({ ...pool, to: n - 1 });
    }

    // ۴) شکل‌ها: خطوط سقف و کف، و خط چین هر معامله از ورود تا خروج.
    if (inputs.InpShowLevels) {
      for (const level of levels.slice(-MOST_LEVELS)) {
        const from = { time: bars.time[level.from], value: level.high };
        const to = { time: bars.time[level.to], value: level.high };
        drawings.push({ kind: 'line', from, to, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
        drawings.push({ kind: 'line', from: { time: from.time, value: level.low }, to: { time: to.time, value: level.low }, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
      }
    }
    if (inputs.InpShowTrades) {
      for (const trade of trades.slice(-MOST_TRADES)) {
        const color = trade.why === 'tp' ? inputs.InpWonColor : trade.why === 'call' ? inputs.InpCallColor : inputs.InpLostColor;
        drawings.push({
          kind: 'line',
          from: { time: bars.time[trade.bar], value: trade.entry },
          to: { time: bars.time[trade.to], value: trade.exit },
          color,
          width: 2,
          lineStyle: 'dashed',
        });
      }
    }
    // معاملهٔ باز، خط چینش تا آخرین کندل کشیده می‌شود تا پیدای باشد.
    if (open && inputs.InpShowTrades) {
      const last = bars.close[n - 1];
      const dir = open.side === 'buy' ? 1 : -1;
      const won = (last - open.entry) * dir >= 0;
      drawings.push({
        kind: 'line',
        from: { time: bars.time[open.bar], value: open.entry },
        to: { time: bars.time[n - 1], value: last },
        color: won ? inputs.InpWonColor : inputs.InpLostColor,
        width: 2,
        lineStyle: 'dotted',
      });
    }

    // ۵) جدول آمار.
    if (inputs.InpShowStats) {
      const last = n > 0 ? bars.close[n - 1] : 0;
      const floating = open ? (last - open.entry) * (open.side === 'buy' ? 1 : -1) * contract * open.lots : 0;
      const equity = balance + floating;
      const net = balance - capital;
      const cells = [];
      const row = (r, name, value, color) => {
        cells.push({ column: 0, row: r, text: name, align: 'right' });
        cells.push({ column: 1, row: r, text: value, align: 'left', textColor: color, bold: true });
      };
      cells.push({ column: 0, row: 0, text: 'آمار معامله', columnSpan: 2, align: 'center', bold: true, textColor: '#e6e9ee' });
      const rows = [
        ['سرمایه', money(capital)],
        ['موجودی', money(balance)],
        ['ارزش لحظه‌ای', money(equity)],
        ['معامله‌ها', String(stats.trades)],
        ['سودده', String(stats.wins)],
        ['ضررده', String(stats.losses)],
        ['کال مارجین', String(stats.calls)],
        ['سود', money(stats.won)],
        ['زیان', money(stats.lost)],
        ['خالص', `${net >= 0 ? '+' : '−'}${money(Math.abs(net))}`],
        ['بازده', percent((net / capital) * 100)],
        ['بیشترین افت', percent(worst)],
      ];
      rows.forEach(([name, value], i) => row(i + 1, name, value, name === 'خالص' ? (net >= 0 ? inputs.InpWonColor : inputs.InpLostColor) : undefined));
      drawings.push({
        kind: 'table',
        position: 'top-right',
        columns: 2,
        rows: rows.length + 1,
        cells,
        background: '#0f1217e6',
        frameColor: '#2a303a',
        borderColor: '#2a303a',
      });
    }

    return { buy, sell, drawings };
  },
});
