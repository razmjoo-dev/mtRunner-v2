// ⚠️ این کد از اپ حذف شده است و فقط برای مطالعه و کپی دستی است.
// طلا (XAUUSD): اندازهٔ قرارداد ۱۰۰ اونس، پوینت ۰٫۰۱ (رقم دوم)، پیپ ۰٫۱ (رقم اول = ۱۰ پوینت).
// با ۰٫۰۱ لات طلا (۱ اونس) هر ۱ دلار حرکت = ۱ دلار سود یا زیان؛ مارجین = قیمت × ۱۰۰ × لات ÷ اهرم.
//
// سقف‌شکن جعبه — Box Break (نسخهٔ ۳)
//
// روی کندلی که قیمت روی آن ایستاده، از سقف و کف دو خط کشیده می‌شود. اولین بسته‌شدنی که از یکی از
// دو خط بیرون بزند، در همان جهت یک معامله باز می‌کند و خط دیگر کنار گذاشته می‌شود. حد ضرر به اندازهٔ
// ارتفاع همان کندل (یا فاصلهٔ دستی) و حد سود ضریبی از آن. هر لحظه یک معامله باز است.
//
// حجم: به ازای هر «X دلار بالانس» به اندازهٔ «Y لات» (مثلاً هر ۵۰ دلار، ۰٫۰۱ لات). با بالانس بیشتر حجم بیشتر می‌شود.
// بازهٔ معاملات: ساعت شروع و پایان به وقت ایران. معامله فقط در این بازه باز می‌شود؛ با «بستن در پایان بازه»
// معاملهٔ باز در لحظهٔ پایان بازه، با قیمت باز شدن کندل بعدی بسته می‌شود.
//
// دو شبیه‌سازی: (۱) کل بازه با بالانس پیوسته (سود و زیان روزهای قبل و بعد اثر دارد) برای آمار و نمودار؛
// (۲) هر روز معاملاتی جدا از سرمایهٔ اولیه، بدون توجه به روزهای دیگر، تا معلوم شود با سرمایهٔ اولیه
// در چند روز کال مارجین می‌شویم.
//
// خطوط حد ضرر (قرمز) و حد سود (سبز) بدون متن کشیده می‌شوند. دو دکمه، جدول آمار و پنل فیلتر را باز
// و بسته می‌کنند؛ هر دو زیر هم در یک جدول گوشهٔ بالا-راست. هیچ سقف تعداد خطی وجود ندارد.

const STEP = 0.01;
const DAY = 86400000;
const MINUTE = 60000;
/** ساعت ایران (+۰۳:۳۰): روز معاملاتی همان روز ساعت ایران است. */
const IRAN = 12600000;

/** هموار کردن وایلدری-نمایی به سبک hboxMTF: مقدار اول از یک میانگین می‌آید. */
function smooth(values, first, period, alpha, seed) {
  const out = new Float64Array(values.length);
  out[first] = seed / period;
  for (let i = first + 1; i < values.length; i++) out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
  return out;
}

/**
 * کپی ComputeUpDown() هشدارباکس (hboxMTF). کندل سفید یعنی up > down، خاکستری یعنی غیر آن.
 * هر اندیکاتور جدا اجرا می‌شود و به بافر بقیه دسترسی ندارد، پس این محاسبه اینجا تکرار شده است.
 */
function upDown(bars, smoother) {
  const n = bars.length;
  const period = Math.max(1, smoother);
  if (n < period + 2) return { up: new Float64Array(n), down: new Float64Array(n) };
  const first = period - 1;
  const alpha = 2 / (period + 1);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) ys[i] = (bars.high[i] + bars.low[i] + bars.close[i] * 2) / 4;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += ys[i];
  const mean = smooth(ys, first, period, alpha, sum);
  const raw = new Float64Array(n);
  for (let i = first; i < n; i++) {
    let total = 0;
    for (let k = 0; k < period; k++) total += ys[i - k];
    const average = total / period;
    let squares = 0;
    for (let k = 0; k < period; k++) squares += (ys[i - k] - average) ** 2;
    const deviation = Math.sqrt(squares / period);
    raw[i] = deviation !== 0 ? ((ys[i] - mean[i]) * 200) / deviation : 0;
  }
  const line = smooth(raw, first, period, alpha, raw[first]);
  const up = smooth(line, first, period, alpha, line[first]);
  const down = smooth(up, first, period, alpha, up[first]);
  return { up, down };
}

const dayOf = (time) => Math.floor((time + IRAN) / DAY);
/** دقیقهٔ روز به وقت ایران (۰ تا ۱۴۳۹). */
const minuteOf = (time) => Math.floor((((time + IRAN) % DAY) + DAY) % DAY / MINUTE);
const dayDate = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const money = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value) => `${value.toFixed(1)}%`;
const signed = (value) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;
const count = (value, most) => Math.max(0, Math.min(most, Math.floor(Number(value) || 0)));
const clock = (hour, minute) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
const clockOf = (time) => { const m = minuteOf(time); return clock(Math.floor(m / 60), m % 60); };

defineIndicator({
  id: 'boxBreak',
  name: 'سقف‌شکن جعبه (بک‌تست)',
  shortName: 'Box Break',
  placement: 'overlay',
  inputs: {
    // سرمایه و حجم
    InpCapital: { default: 1000, kind: 'number', min: 1, label: 'سرمایهٔ اولیه (دلار)' },
    InpLotEvery: { default: 100, kind: 'number', min: 1, label: 'حجم: هر چند دلار بالانس' },
    InpLotAmount: { default: 0.01, kind: 'number', min: 0.01, step: 0.01, label: 'حجم: به ازای آن مقدار، چند لات' },
    InpContract: { default: 100, kind: 'number', min: 1, label: 'اندازهٔ قرارداد (طلا ۱۰۰ اونس؛ فارکس ۱۰۰٬۰۰۰)' },
    InpSpread: { default: 0, kind: 'number', min: 0, label: 'اسپرد (پوینت؛ طلا: ۱۰ = ۰٫۱ دلار)' },
    InpCommission: { default: 0, kind: 'number', min: 0, label: 'کمیسیون به ازای هر لات (دلار؛ کل رفت و برگشت، یک بار کسر می‌شود)' },
    InpCompensate: { default: false, label: 'جبران اسپرد و کمیسیون در حد سود' },
    InpLeverage: { default: 100, kind: 'int', min: 1, max: 1000, label: 'اهرم' },
    InpCallPercent: { default: 50, kind: 'number', min: 0, max: 100, label: 'کال مارجین: ٪ ضرر از سرمایهٔ اولیه (وقتی کل سود و این درصد از سرمایه برود)' },
    // بازهٔ معاملات (وقت ایران)
    InpSessionOn: { default: false, label: 'محدود کردن ساعت معامله' },
    InpStartHour: { default: 0, kind: 'int', min: 0, max: 23, label: 'شروع معامله: ساعت' },
    InpStartMinute: { default: 0, kind: 'int', min: 0, max: 59, label: 'شروع معامله: دقیقه' },
    InpEndHour: { default: 23, kind: 'int', min: 0, max: 23, label: 'پایان معامله: ساعت' },
    InpEndMinute: { default: 59, kind: 'int', min: 0, max: 59, label: 'پایان معامله: دقیقه' },
    InpCloseAtEnd: { default: true, label: 'بستن معامله باز در پایان بازه' },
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
    // تأیید با رنگ کندل هشدارباکس: کندل سفید فقط شکست خرید، کندل خاکستری فقط شکست فروش.
    InpHboxFilter: { default: false, label: 'تأیید ورود با رنگ کندل هشدارباکس (سفید: فقط خرید، خاکستری: فقط فروش)' },
    InpHboxSmoother: { default: 5, kind: 'int', min: 1, max: 200, label: 'هشدارباکس: Smoother' },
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
    InpShowPips: { default: true, label: 'خط حد ضرر (قرمز) و حد سود (سبز)' },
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
  // The moments an alert can be set on: a buy, a sell (the flags above, not drawn).
  alertConditions: [
    { key: 'buyFlag', title: 'خرید', message: 'سیگنال خرید' },
    { key: 'sellFlag', title: 'فروش', message: 'سیگنال فروش' },
  ],

  calculate({ bars, inputs, chart }) {
    const n = bars.length;
    const buy = new Array(n).fill(null);
    const sell = new Array(n).fill(null);
    // 1 on the bars with an entry: what an alert can be set on (`alertConditions`).
    const buyFlag = new Array(n).fill(0);
    const sellFlag = new Array(n).fill(0);
    const drawings = [];
    if (n < 2) return { buy, sell, buyFlag, sellFlag, drawings };

    // پوینت: طلا ۰٫۰۱ (پیپ ۰٫۱ = ۱۰ پوینت). خطوط حد ضرر و حد سود دقیقاً روی قیمت حد کشیده می‌شوند.
    const point = chart.point > 0 ? chart.point : 0;
    const contract = Math.max(1, inputs.InpContract);
    const leverage = Math.max(1, inputs.InpLeverage);
    const capital = Math.max(1, inputs.InpCapital);
    // اسپرد: قیمت کندل‌ها «بید» است. خرید با «اسک» باز می‌شود (بید + اسپرد)؛ فروش که با بید باز می‌شود،
    // با اسک بسته می‌شود، پس حد ضرر و حد سود فروش وقتی زده می‌شوند که سقف و کف اسک به سطح برسد.
    const spread = Math.max(0, inputs.InpSpread) * point;
    const commission = Math.max(0, inputs.InpCommission);
    const every = Math.max(1, inputs.InpLotEvery);
    const perStep = Math.max(STEP, inputs.InpLotAmount);
    // حد کال: سرمایهٔ اولیه منهای درصد ضرر. رسیدن سرمایه به این عدد یعنی کال مارجین، نسبت به بالانس اولیه.
    const callLevel = capital * (1 - Math.min(100, Math.max(0, inputs.InpCallPercent)) / 100);
    const hbox = inputs.InpHboxFilter ? upDown(bars, inputs.InpHboxSmoother) : null;
    /** کندل سفید؟ (بالای هشدارباکس از پایینش بیشتر است) */
    const white = (i) => hbox.up[i] > hbox.down[i];

    // بازهٔ معاملات بر حسب دقیقهٔ روز به وقت ایران.
    const startAt = count(inputs.InpStartHour, 23) * 60 + count(inputs.InpStartMinute, 59);
    const endAt = count(inputs.InpEndHour, 23) * 60 + count(inputs.InpEndMinute, 59);
    const inWindow = (i) => {
      if (!inputs.InpSessionOn) return true;
      const m = minuteOf(bars.time[i]);
      // بازهٔ شبانه (مثلاً ۲۲ تا ۰۲) هم درست کار می‌کند.
      return startAt <= endAt ? m >= startAt && m <= endAt : m >= startAt || m <= endAt;
    };

    /** حجم: به ازای هر «هر چند دلار» بالانس، «چند لات»؛ با مارجین سقف می‌خورد. */
    const lotsFor = (available, price) => {
      const blocks = Math.floor(Math.max(0, available) / every + 1e-9);
      let lots = Math.max(STEP, Math.floor((blocks * perStep) / STEP + 1e-9) * STEP);
      const most = Math.floor((Math.max(0, available) * leverage) / (price * contract) / STEP + 1e-9) * STEP;
      return Math.round(Math.min(lots, most) * 100) / 100;
    };

    /**
     * شبیه‌سازی از کندل from (سطح از آن ساخته می‌شود) تا کندل to، با سرمایهٔ balance0.
     * همان قاعده‌ها برای هر بار اجرا؛ فقط نقطهٔ شروع و سرمایه فرق می‌کند.
     */
    const simulate = (from, to, balance0) => {
      let balance = balance0;
      let peak = balance0;
      let worst = 0;
      let dead = false;
      let calledAt = -1;
      let open = null;
      let pool = null;
      const levels = [];
      const trades = [];

      for (let i = from + 1; i <= to; i++) {
        const high = bars.high[i];
        const low = bars.low[i];
        const close = bars.close[i];

        // ۱) معاملهٔ باز: پایان بازه، حد ضرر، حد سود، یا کال مارجین.
        if (open) {
          const dir = open.side === 'buy' ? 1 : -1;
          let exit = 0;
          let why = '';
          const hi = dir < 0 ? high + spread : high;
          const lo = dir < 0 ? low + spread : low;
          const fee = commission * open.lots;
          const worstPrice = dir > 0 ? lo : hi;
          // کال مارجین: اگر در این کندل، در بدترین قیمت، سرمایه به حد کال برسد، همان قیمت بستن است.
          const worstEquity = balance + (worstPrice - open.entry) * dir * contract * open.lots - fee;
          let callPrice = 0;
          if (worstEquity <= callLevel) callPrice = open.entry + (dir * (callLevel - balance + fee)) / (contract * open.lots);
          const slHit = open.sl > 0 && (dir > 0 ? lo <= open.sl : hi >= open.sl);
          const tpHit = open.tp > 0 && (dir > 0 ? hi >= open.tp : lo <= open.tp);
          // اگر کال پیش از حد ضرر برسد، کال اول است؛ اگر هم‌زمان با حد سود باشد، محافظه‌کارانه کال اول است.
          const callFirst = callPrice > 0 && (!slHit || (dir > 0 ? callPrice >= open.sl : callPrice <= open.sl));
          if (inputs.InpSessionOn && inputs.InpCloseAtEnd && !inWindow(i)) {
            exit = bars.open[i];
            why = 'session';
          } else if (callFirst) {
            exit = callPrice;
            why = 'call';
          } else if (slHit) {
            exit = open.sl;
            why = 'sl';
          } else if (tpHit) {
            exit = open.tp;
            why = 'tp';
          }
          if (exit > 0) {
            const gross = (exit - open.entry) * dir * contract * open.lots - fee;
            balance += gross;
            if (balance > peak) peak = balance;
            worst = Math.max(worst, peak > 0 ? ((peak - balance) / peak) * 100 : 100);
            if (balance <= 0) {
              balance = 0;
              dead = true;
            }
            if (why === 'call') {
              // کال شد: حساب دیگر معامله نمی‌کند.
              calledAt = i;
              dead = true;
            }
            trades.push({ ...open, to: i, exit, why, gross, fee, day: dayOf(bars.time[i]) });
            open = null;
            continue;
          }
          const equity = balance + (close - open.entry) * dir * contract * open.lots - fee;
          if (equity > peak) peak = equity;
          worst = Math.max(worst, peak > 0 ? ((peak - equity) / peak) * 100 : 100);
          continue;
        }

        // ۲) بی‌معامله: اگر سطحی نیست، از کندل قبلی ساخته می‌شود.
        if (!pool) pool = { from: i - 1, high: bars.high[i - 1], low: bars.low[i - 1] };
        // بیرون از بازهٔ معاملات، جعبه ساخته می‌شود ولی شکست معامله نمی‌سازد.
        if (!inWindow(i)) continue;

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

        // تأیید رنگ: خرید فقط روی کندل سفید، فروش فقط روی کندل خاکستری. شکست ردشده، جعبه را تمام نمی‌کند.
        if (side && hbox && (side === 'buy' ? !white(i) : white(i))) side = null;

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
        // حد ضرر خودکار دقیقاً روی انتهای جعبه: کف برای خرید، سقف برای فروش. اسپرد در ورود است، نه در فاصلهٔ حد ضرر.
        const edge = side === 'buy' ? pool.low : pool.high;
        pool = null;

        if (dead) continue;
        // خرید با اسک باز می‌شود: حد ضرر و حد سود و حجم از همان قیمت حساب می‌شوند.
        if (side === 'buy') entry += spread;
        const lots = lotsFor(balance, entry);
        if (lots < STEP) continue;
        const dir = side === 'buy' ? 1 : -1;
        const slDistance = inputs.InpStop === 'manual' ? inputs.InpSlPoints * point : inputs.InpStop === 'auto' ? Math.abs(entry - edge) : 0;
        const tpBase = inputs.InpTarget === 'manual' ? inputs.InpTpPoints * point : inputs.InpTarget === 'auto' ? range * inputs.InpTpMultiple : 0;
        // جبران: حد سود به اندازهٔ کمیسیون (به ازای این حجم) دورتر می‌شود. اسپرد خودش در قیمت ورود است
        // (خرید با اسک باز می‌شود و فروش با ask بسته می‌شود)، پس دوباره اضافه نمی‌شود.
        const tpDistance = tpBase > 0 ? tpBase + (inputs.InpCompensate ? commission / contract : 0) : 0;
        open = {
          side,
          bar: i,
          entry,
          lots,
          sl: slDistance > 0 ? entry - dir * slDistance : 0,
          tp: tpDistance > 0 ? entry + dir * tpDistance : 0,
          slDistance,
          tpDistance,
        };
        if (side === 'buy') { buy[i] = entry; buyFlag[i] = 1; }
        else { sell[i] = entry; sellFlag[i] = 1; }
      }
      if (pool) levels.push({ ...pool, to, day: dayOf(bars.time[to]) });
      return { balance, worst, levels, trades, open, calledAt, calls: calledAt >= 0 ? 1 : 0 };
    };

    // ---- شبیه‌سازی اصلی: بالانس پیوسته روی کل بازه ----
    const main = simulate(0, n - 1, capital);
    const { worst, levels, trades, calledAt } = main;
    const balance = main.balance;
    const open = main.open;

    // ---- شبیه‌سازی هر روز جدا، از سرمایهٔ اولیه: چند روز کال مارجین می‌شویم ----
    const dayStarts = [];
    for (let i = 0; i < n; i++) if (i === 0 || dayOf(bars.time[i]) !== dayOf(bars.time[i - 1])) dayStarts.push(i);
    const days = dayStarts.map((s, k) => ({ first: s, last: (k + 1 < dayStarts.length ? dayStarts[k + 1] : n) - 1, day: dayOf(bars.time[s]) }));
    const callDayList = days.filter((d) => simulate(d.first, d.last, capital).calls > 0).map((d) => d.day);

    // ---- فیلتر روز ----
    const last = dayOf(bars.time[n - 1]);
    const near = count(inputs.InpDayFrom, 36500);
    const far = count(inputs.InpDayTo, 36500);
    const dayLow = last - Math.max(near, far); // بازه، به روز تقویمی
    const dayHigh = last - Math.min(near, far);
    const inScope = (day) => !inputs.InpFilterOn || (day >= dayLow && day <= dayHigh);
    const scopeText = Math.min(near, far) === Math.max(near, far) ? `${near} روز پیش` : `${Math.max(near, far)} تا ${Math.min(near, far)} روز پیش`;

    const shown = trades.filter((t) => inScope(t.day));
    const allDays = new Set(trades.map((t) => t.day));
    const scopeDays = new Set(shown.map((t) => t.day));
    const daysInScope = days.filter((d) => inScope(d.day)).length;
    const callDaysInScope = callDayList.filter((day) => inScope(day)).length;

    // ---- آمار (فقط بازهٔ انتخاب‌شده، یا همه) ----
    const wins = shown.filter((t) => t.gross >= 0);
    const losses = shown.filter((t) => t.gross < 0);
    const calls = shown.filter((t) => t.why === 'call').length;
    const won = wins.reduce((sum, t) => sum + t.gross, 0);
    const lost = losses.reduce((sum, t) => sum - t.gross, 0);
    const net = won - lost;

    // ---- شکل‌ها ----
    const label = (time, value, text, position, color) => ({
      kind: 'label', at: { time, value }, text, position, style: 'text', color, textColor: color, size: 11, align: 'center', bold: true, italic: false,
    });
    if (calledAt >= 0 && inScope(dayOf(bars.time[calledAt]))) {
      const below = trades.some((t) => t.why === 'call' && t.side === 'buy' && t.to === calledAt);
      drawings.push(label(bars.time[calledAt], below ? bars.low[calledAt] : bars.high[calledAt], 'کال مارجین', below ? 'below' : 'above', inputs.InpCallColor));
    }
    if (inputs.InpShowLevels) {
      for (const level of levels) {
        if (!inScope(level.day)) continue;
        const from = { time: bars.time[level.from], value: level.high };
        const to = { time: bars.time[level.to], value: level.high };
        drawings.push({ kind: 'line', from, to, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
        drawings.push({ kind: 'line', from: { time: from.time, value: level.low }, to: { time: to.time, value: level.low }, color: inputs.InpLevelColor, width: 1, lineStyle: 'dashed' });
      }
    }

    // خط حد ضرر و حد سود: از کندل ورود تا کندل خروج، دقیقاً روی قیمت حد؛ بدون متن.
    const pipLines = (from, to, sl, tp, slDistance, tpDistance) => {
      if (tpDistance > 0) drawings.push({ kind: 'line', from: { time: bars.time[from], value: tp }, to: { time: bars.time[to], value: tp }, color: inputs.InpWonColor, width: 1, lineStyle: 'solid' });
      if (slDistance > 0) drawings.push({ kind: 'line', from: { time: bars.time[from], value: sl }, to: { time: bars.time[to], value: sl }, color: inputs.InpLostColor, width: 1, lineStyle: 'solid' });
    };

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
      if (inputs.InpShowPips) pipLines(trade.bar, trade.to, trade.sl, trade.tp, trade.slDistance, trade.tpDistance);
    }

    // معاملهٔ باز: خط تا آخرین کندل.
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
      if (inputs.InpShowPips) pipLines(open.bar, n - 1, open.sl, open.tp, open.slDistance, open.tpDistance);
    }

    // ---- جدول: آمار و زیر آن پنل فیلتر، هر دو در یک جدول کوچک گوشهٔ بالا-راست ----
    // هر بخش با دکمهٔ خودش باز و بسته می‌شود؛ یک جدول، چون هر گوشه فقط یک جدول می‌گیرد.
    const cells = [];
    let row = 0;
    const header = (text) => {
      cells.push({ column: 0, row, text, columnSpan: 2, align: 'center', bold: true, size: 9, textColor: '#e6e9ee' });
      row++;
    };
    const line2 = (name, value, color) => {
      cells.push({ column: 0, row, text: name, align: 'right', size: 9 });
      cells.push({ column: 1, row, text: value, align: 'left', textColor: color, bold: true, size: 9 });
      row++;
    };
    header(inputs.InpFilterOn ? `آمار: ${scopeText}` : 'آمار معامله');
    if (inputs.InpStatsOpen) {
      line2('سرمایه', money(capital));
      line2('موجودی پایان', money(balance));
      line2('روزهای معاملاتی', String(scopeDays.size));
      line2('معامله‌ها', String(shown.length));
      line2('سودده / ضررده', `${wins.length} / ${losses.length}`);
      line2('کال مارجین / افت', `${calls} / ${percent(worst)}`);
      line2('خالص', signed(net), net >= 0 ? inputs.InpWonColor : inputs.InpLostColor);
      line2('بازده', percent((net / capital) * 100));
      line2('وضعیت حساب', calledAt >= 0 ? `کال شد ${dayDate(dayOf(bars.time[calledAt]))} ${clockOf(bars.time[calledAt])}` : 'سالم', calledAt >= 0 ? inputs.InpCallColor : inputs.InpWonColor);
      line2('روز کال مارجین از سرمایهٔ اولیه', `${callDayList.length} از ${days.length}`, callDayList.length > 0 ? inputs.InpCallColor : undefined);
      if (inputs.InpFilterOn) line2('کال در بازه', `${callDaysInScope} از ${daysInScope}`, callDaysInScope > 0 ? inputs.InpCallColor : undefined);
    }
    header('فیلتر روز و قواعد');
    if (inputs.InpPanelOpen) {
      line2('وضعیت', inputs.InpFilterOn ? 'فعال' : 'خاموش', inputs.InpFilterOn ? inputs.InpWonColor : '#97a0ae');
      line2('بازه', inputs.InpFilterOn ? scopeText : 'همه');
      line2('تاریخ', inputs.InpFilterOn ? `${dayDate(dayLow)} تا ${dayDate(dayHigh)}` : '—');
      line2('روز معاملاتی کل', String(allDays.size));
      line2('ساعت معامله', inputs.InpSessionOn ? `${clock(count(inputs.InpStartHour, 23), count(inputs.InpStartMinute, 59))} تا ${clock(count(inputs.InpEndHour, 23), count(inputs.InpEndMinute, 59))}` : 'همهٔ روز');
      line2('حجم', `${perStep} لات به ازای ${every} دلار`);
      line2('جبران اسپرد/کمیسیون در TP', inputs.InpCompensate ? 'روشن' : 'خاموش', inputs.InpCompensate ? inputs.InpWonColor : '#97a0ae');
    }
    drawings.push({
      kind: 'table',
      position: 'top-right',
      columns: 2,
      rows: row,
      cells,
      background: '#0f1217e6',
      frameColor: '#2a303a',
      borderColor: '#2a303a',
    });

    return { buy, sell, buyFlag, sellFlag, drawings };
  },
});
