// ⚠️ کتابخانهٔ بک‌تست — بدون هیچ منطق شکست یا سیگنال. این کد از اپ حذف شده است و فقط برای کپی دستی است:
// اول این فایل را بالای اندیکاتور خود کپی کن (قبل از defineIndicator)، بعد سیگنال‌هایت را بده.
//
// طلا (XAUUSD): اندازهٔ قرارداد ۱۰۰ اونس، پوینت ۰٫۰۱، پیپ ۰٫۱ (۱۰ پوینت). با ۰٫۰۱ لات هر ۱ دلار حرکت = ۱ دلار.
//
// ورودی: backtest(bars, signals, settings)
//   bars      کندل‌های اندیکاتور (time, open, high, low, close)
//   signals   آرایهٔ هم‌طول کندل‌ها؛ هر خانه null یا یک سیگنال:
//             { side: 'buy' | 'sell', sl, slDistance, tpDistance, rr }
//             sl          قیمت حد ضرر (۰ = ندارد)
//             slDistance  فاصلهٔ حد ضرر از قیمت ورود (۰ = ندارد؛ اگر sl هم بدهی، sl مهم‌تر است)
//             tpDistance  فاصلهٔ حد سود از قیمت ورود (۰ = ندارد)
//             rr          حد سود = rr × فاصلهٔ حد ضرر (۰ = ندارد؛ اگر tpDistance هم بدهی، rr مهم‌تر است)
//             trailR      (اختیاری، ۰ = ندارد) Runner: وقتی بهترین قیمت به trailR برابر فاصلهٔ حد ضرر رسید، حد ترِیل
//                         فعال می‌شود و بسته‌شدن کندل زیر آن (یا بالای آن، برای فروش) معامله را می‌بندد. نیاز به sl یا slDistance.
//             maxHold     (اختیاری، ۰ = ندارد) خروج زمانی: معامله در بستهٔ کندلی که maxHold کندل بعد از ورود است بسته می‌شود.
//   settings  { capital, lotEvery, lotAmount, contract, leverage, point, spreadPoints, commission,
//               compensate, callPercent, reverse, session: { on, start, end, closeAtEnd } }
//             session.start/end: دقیقهٔ روز به وقت ایران (۰ تا ۱۴۳۹)؛ reverse: سیگنال مخالف، معامله را می‌بندد و معکوس باز می‌کند.
//
// قاعدهٔ اجرا: ورود با قیمت بسته‌شدن همان کندل سیگنال؛ خرید با اسک (بید + اسپرد). حد ضرر و حد سود از کندل بعد بررسی می‌شوند.
// کال مارجین: وقتی سرمایه به «سرمایهٔ اولیه منهای درصد کال» برسد، معامله بسته و حساب دیگر معامله نمی‌کند.
// خروجی: { balance, worst, calledAt, trades, open, days, callDays }؛ هر معامله: side, bar, entry, lots, sl, tp,
//         slDistance, tpDistance, to, exit, why ('sl'|'tp'|'call'|'session'|'reverse'|'trail'|'time'), gross, fee, day.

const STEP = 0.01;
const DAY = 86400000;
const MINUTE = 60000;
/** ساعت ایران (+۰۳:۳۰): روز معاملاتی همان روز ساعت ایران است. */
const IRAN = 12600000;

const dayOf = (time) => Math.floor((time + IRAN) / DAY);
const minuteOf = (time) => Math.floor((((time + IRAN) % DAY) + DAY) % DAY / MINUTE);
const dayDate = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const money = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value) => `${value.toFixed(1)}%`;
const signed = (value) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;
const count = (value, most) => Math.max(0, Math.min(most, Math.floor(Number(value) || 0)));
const clock = (hour, minute) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
const clockOf = (time) => { const m = minuteOf(time); return clock(Math.floor(m / 60), m % 60); };

/** Runs the signals over the bars. See the header for the inputs and the output. */
function backtest(bars, signals, settings) {
  const n = bars.length;
  const point = settings.point > 0 ? settings.point : 0;
  const contract = Math.max(1, settings.contract);
  const leverage = Math.max(1, settings.leverage);
  const capital = Math.max(1, settings.capital);
  const spread = Math.max(0, settings.spreadPoints) * point;
  const commission = Math.max(0, settings.commission);
  const every = Math.max(1, settings.lotEvery);
  const perStep = Math.max(STEP, settings.lotAmount);
  // حد کال: سرمایهٔ اولیه منهای درصد ضرر؛ رسیدن سرمایه به این عدد یعنی کال مارجین، نسبت به بالانس اولیه.
  const callLevel = capital * (1 - Math.min(100, Math.max(0, settings.callPercent)) / 100);
  const session = settings.session && settings.session.on ? settings.session : null;

  const inWindow = (i) => {
    if (!session) return true;
    const m = minuteOf(bars.time[i]);
    // بازهٔ شبانه (مثلاً ۲۲ تا ۰۲) هم درست کار می‌کند.
    return session.start <= session.end ? m >= session.start && m <= session.end : m >= session.start || m <= session.end;
  };

  /** حجم: به ازای هر «هر چند دلار» بالانس، «چند لات»؛ با مارجین سقف می‌خورد. */
  const lotsFor = (available, price) => {
    const blocks = Math.floor(Math.max(0, available) / every + 1e-9);
    const lots = Math.max(STEP, Math.floor((blocks * perStep) / STEP + 1e-9) * STEP);
    const most = Math.floor((Math.max(0, available) * leverage) / (price * contract) / STEP + 1e-9) * STEP;
    return Math.round(Math.min(lots, most) * 100) / 100;
  };

  /** معامله‌ای که سیگنال کندل i می‌سازد؛ null اگر حجم یا حد‌ها معتبر نباشند. */
  const openFor = (i, signal, balance) => {
    const dir = signal.side === 'buy' ? 1 : -1;
    const entry = bars.close[i] + (dir > 0 ? spread : 0);
    const lots = lotsFor(balance, entry);
    if (lots < STEP) return null;
    let sl = signal.sl > 0 ? signal.sl : 0;
    if (!sl && signal.slDistance > 0) sl = entry - dir * signal.slDistance;
    if (sl && (dir > 0 ? sl >= entry : sl <= entry)) return null; // حد ضرر به سمت اشتباه: سیگنال باطل است
    const slDistance = sl ? Math.abs(entry - sl) : 0;
    let tpDistance = 0;
    if (signal.rr > 0 && slDistance > 0) tpDistance = signal.rr * slDistance;
    else if (signal.tpDistance > 0) tpDistance = signal.tpDistance;
    // جبران: حد سود به اندازهٔ کمیسیون (به ازای این حجم) دورتر می‌شود؛ اسپرد خودش در قیمت ورود است.
    if (tpDistance > 0 && settings.compensate) tpDistance += commission / contract;
    return {
      side: signal.side, bar: i, entry, lots, sl, slDistance,
      tp: tpDistance > 0 ? entry + dir * tpDistance : 0,
      tpDistance,
      trailR: signal.trailR > 0 && slDistance > 0 ? signal.trailR : 0,
      maxHold: signal.maxHold > 0 ? signal.maxHold : 0,
      bestR: 0,
    };
  };

  /** شبیه‌سازی از کندل from تا to با سرمایهٔ balance0. */
  const simulate = (from, to, balance0) => {
    let balance = balance0;
    let peak = balance0;
    let worst = 0;
    let dead = false;
    let calledAt = -1;
    let open = null;
    const trades = [];

    const close = (exit, why, i) => {
      const dir = open.side === 'buy' ? 1 : -1;
      const fee = commission * open.lots;
      const gross = (exit - open.entry) * dir * contract * open.lots - fee;
      balance += gross;
      if (balance > peak) peak = balance;
      worst = Math.max(worst, peak > 0 ? ((peak - balance) / peak) * 100 : 100);
      if (balance <= 0) { balance = 0; dead = true; }
      if (why === 'call') { calledAt = i; dead = true; }
      trades.push({ ...open, to: i, exit, why, gross, fee, day: dayOf(bars.time[i]) });
      open = null;
    };

    for (let i = from + 1; i <= to; i++) {
      const high = bars.high[i];
      const low = bars.low[i];
      const closePrice = bars.close[i];
      const signal = signals[i];

      // ۱) معاملهٔ باز: پایان بازه، کال مارجین، حد ضرر، حد سود، یا سیگنال مخالف (معکوس).
      if (open) {
        const dir = open.side === 'buy' ? 1 : -1;
        // خرید با بید بسته می‌شود، فروش با اسک؛ پس در کندل، بدترین قیمت خرید پایین‌ترین بید و فروش بالاترین اسک است.
        const hi = dir < 0 ? high + spread : high;
        const lo = dir < 0 ? low + spread : low;
        const fee = commission * open.lots;
        const worstPrice = dir > 0 ? lo : hi;
        const worstEquity = balance + (worstPrice - open.entry) * dir * contract * open.lots - fee;
        let callPrice = 0;
        if (worstEquity <= callLevel) callPrice = open.entry + (dir * (callLevel - balance + fee)) / (contract * open.lots);
        const slHit = open.sl > 0 && (dir > 0 ? lo <= open.sl : hi >= open.sl);
        const tpHit = open.tp > 0 && (dir > 0 ? hi >= open.tp : lo <= open.tp);
        // اگر کال پیش از حد ضرر برسد، کال اول است؛ هم‌زمان با حد سود، محافظه‌کارانه کال اول است.
        const callFirst = callPrice > 0 && (!slHit || (dir > 0 ? callPrice >= open.sl : callPrice <= open.sl));
        if (session && settings.session.closeAtEnd && !inWindow(i)) {
          close(bars.open[i], 'session', i);
          continue;
        }
        if (callFirst) { close(callPrice, 'call', i); continue; }
        if (slHit) { close(open.sl, 'sl', i); continue; }
        if (tpHit) { close(open.tp, 'tp', i); continue; }
        // Runner: بهترین قیمت از بار ورود، و ترِیل روی کلوز (همان قاعدهٔ Double Top Reversal).
        if (open.trailR > 0) {
          open.bestR = Math.max(open.bestR, ((dir > 0 ? high : low) - open.entry) * dir / open.slDistance);
          if (open.bestR >= open.trailR) {
            const lvR = open.bestR - open.trailR;
            const cR = ((closePrice - open.entry) * dir) / open.slDistance;
            if (cR <= lvR) { close(closePrice, 'trail', i); continue; }
          }
        }
        // خروج زمانی: پس از maxHold کندل از ورود، با بسته‌شدن همان کندل.
        if (open.maxHold > 0 && i - open.bar >= open.maxHold) { close(closePrice, 'time', i); continue; }
        const equity = balance + (closePrice - open.entry) * dir * contract * open.lots - fee;
        if (equity > peak) peak = equity;
        worst = Math.max(worst, peak > 0 ? ((peak - equity) / peak) * 100 : 100);
        // سیگنال مخالف با «معکوس» روشن: بستن با بسته‌شدن همین کندل، و بقیه‌اش همان ورود پایین.
        const reverses = settings.reverse && signal && signal.side !== open.side && !dead && inWindow(i);
        if (!reverses) continue;
        close(dir > 0 ? closePrice : closePrice + spread, 'reverse', i);
      }

      // ۲) بی‌معامله (یا بعد از معکوس): سیگنال که در بازه باشد یک معامله می‌سازد. بسته‌شدن با حد ضرر، حد سود،
      // کال یا پایان بازه در همین کندل، با «continue» بالا، معامله‌ای تازه در همان کندل نمی‌سازد.
      if (dead || !signal || !inWindow(i)) continue;
      open = openFor(i, signal, balance);
    }
    return { balance, worst, calledAt, trades, open };
  };

  // ---- شبیه‌سازی اصلی: بالانس پیوسته روی کل بازه ----
  const main = simulate(0, n - 1, capital);

  // ---- هر روز جدا از سرمایهٔ اولیه: چند روز کال مارجین می‌شویم ----
  const days = [];
  for (let i = 0; i < n; i++) {
    if (i === 0 || dayOf(bars.time[i]) !== dayOf(bars.time[i - 1])) days.push({ first: i, last: i, day: dayOf(bars.time[i]) });
    else days[days.length - 1].last = i;
  }
  const callDays = days.filter((d) => simulate(d.first, d.last, capital).calledAt >= 0).map((d) => d.day);

  return {
    balance: main.balance,
    worst: main.worst,
    calledAt: main.calledAt,
    trades: main.trades,
    open: main.open,
    days,
    callDays,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// بک‌تست Double Top Reversal — معامله‌ها از سیگنال‌های «Double Top Reversal» (doubleTopRev) می‌آیند.
// «doubleTopReversal.js» باید قبلاً در اپ باشد؛ این اندیکاتور با همان ورودی‌ها آن را صدا می‌زند.
//
// حد ضرر و حد سود پیش‌فرض، خود الگو هستند:
//   حد ضرر «الگو»: ابطال الگو (بالای دو سقف، یا زیر دو کف، با بافر ATR).
//   حد سود «الگو»: هدف مدل خروج (Fixed R یا حرکت اندازه‌گیری‌شده). در مدل Runner هدف ثابتی وجود ندارد؛
//                  پس حد سود خالی است و معامله با حد ضرر، یا با سیگنال مخالف (در تنظیم «معکوس») بسته می‌شود.
// می‌توانی حد ضرر یا حد سود را دستی (پوینت) بگذاری یا کامل خاموش کنی.
//
// خروج‌های دیگر الگو هم در بک‌تست هستند: trail مدل Runner (روی کلوز، همان قاعدهٔ اندیکاتور) و خروج زمانی
// (DT: خروج زمانی). با همان ورودی‌ها، معامله‌ها و نتیجه‌ها با خود اندیکاتور یکی‌اند.
// «معکوس» پیش‌فرض خاموش است، چون الگو خروج خودش را دارد؛ اگر روشن شود، سیگنال مخالف معامله را زودتر می‌بندد.
// ورود با بسته‌شدن همان کندل سیگنال، طبق قاعدهٔ کتابخانه.

defineIndicator({
  id: 'doubleTopBacktest',
  name: 'بک‌تست Double Top Reversal',
  shortName: 'DT BT',
  placement: 'overlay',
  timeframes: [],
  inputs: {
    InpCapital: { default: 1000, kind: 'number', min: 1, label: 'سرمایهٔ اولیه (دلار)' },
    InpLotEvery: { default: 100, kind: 'number', min: 1, label: 'حجم: هر چند دلار بالانس' },
    InpLotAmount: { default: 0.01, kind: 'number', min: 0.01, step: 0.01, label: 'حجم: به ازای آن مقدار، چند لات' },
    InpContract: { default: 100, kind: 'number', min: 1, label: 'اندازهٔ قرارداد (طلا ۱۰۰ اونس)' },
    InpLeverage: { default: 100, kind: 'int', min: 1, max: 1000, label: 'اهرم' },
    InpSpread: { default: 0, kind: 'number', min: 0, label: 'اسپرد (پوینت؛ طلا: ۱۰ = ۰٫۱ دلار)' },
    InpCommission: { default: 0, kind: 'number', min: 0, label: 'کمیسیون به ازای هر لات (دلار)' },
    InpCompensate: { default: false, label: 'جبران اسپرد و کمیسیون در حد سود' },
    InpCallPercent: { default: 50, kind: 'number', min: 0, max: 100, label: 'کال مارجین: ٪ ضرر از سرمایهٔ اولیه' },
    InpReverse: { default: false, label: 'سیگنال مخالف، معامله را ببندد و معکوس باز کند' },
    InpSessionOn: { default: false, label: 'محدود کردن ساعت معامله' },
    InpStartHour: { default: 0, kind: 'int', min: 0, max: 23, label: 'شروع معامله: ساعت' },
    InpStartMinute: { default: 0, kind: 'int', min: 0, max: 59, label: 'شروع معامله: دقیقه' },
    InpEndHour: { default: 23, kind: 'int', min: 0, max: 23, label: 'پایان معامله: ساعت' },
    InpEndMinute: { default: 59, kind: 'int', min: 0, max: 59, label: 'پایان معامله: دقیقه' },
    InpCloseAtEnd: { default: true, label: 'بستن معامله باز در پایان بازه' },
    InpStop: {
      default: 'model',
      options: [
        { value: 'model', label: 'ابطال الگو (پیش‌فرض)' },
        { value: 'manual', label: 'دستی (پوینت)' },
        { value: 'off', label: 'بدون حد ضرر' },
      ],
      label: 'حد ضرر',
    },
    InpSlPoints: { default: 200, kind: 'number', min: 0, label: 'حد ضرر دستی (پوینت؛ طلا: ۲۰۰ = ۲ دلار)' },
    InpTarget: {
      default: 'model',
      options: [
        { value: 'model', label: 'هدف الگو (پیش‌فرض؛ Runner: بدون هدف)' },
        { value: 'manual', label: 'دستی (پوینت)' },
        { value: 'off', label: 'بدون حد سود' },
      ],
      label: 'حد سود',
    },
    InpTpPoints: { default: 400, kind: 'number', min: 0, label: 'حد سود دستی (پوینت؛ طلا: ۴۰۰ = ۴ دلار)' },
    // ---- سیگنال‌ها: همان ورودی‌های Double Top Reversal ----
    InpSide: { default: 'Both', options: [{ value: 'Both', label: 'هر دو' }, { value: 'Double Tops', label: 'فقط دابل تاپ (شورت)' }, { value: 'Double Bottoms', label: 'فقط دابل باتم (لانگ)' }], label: 'DT: الگوها' },
    InpPivLen: { default: 5, kind: 'int', min: 2, max: 20, label: 'DT: طول سوینگ' },
    InpTolAtr: { default: 0.5, kind: 'number', min: 0.05, max: 2, step: 0.05, label: 'DT: تلورانس سقف دوم (ATR)' },
    InpMinDepth: { default: 1.5, kind: 'number', min: 0, max: 10, step: 0.25, label: 'DT: حداقل عمق الگو (ATR)' },
    InpMinSep: { default: 8, kind: 'int', min: 2, max: 100, label: 'DT: حداقل فاصلهٔ دو سقف' },
    InpMaxSep: { default: 150, kind: 'int', min: 10, max: 1000, label: 'DT: حداکثر فاصلهٔ دو سقف' },
    InpMaxConf: { default: 60, kind: 'int', min: 5, max: 500, label: 'DT: پنجرهٔ شکست گردن' },
    InpInvBuf: { default: 0.25, kind: 'number', min: 0, max: 2, step: 0.05, label: 'DT: بافر ابطال (ATR)' },
    InpExitModel: { default: 'Runner', options: [{ value: 'Runner', label: 'Runner (دنبال‌کردن)' }, { value: 'Fixed R', label: 'هدف ثابت (R)' }, { value: 'Measured Move', label: 'حرکت اندازه‌گیری‌شده' }], label: 'DT: مدل خروج' },
    InpTrailR: { default: 4, kind: 'number', min: 1, max: 10, step: 0.5, label: 'DT: Runner trail (R)' },
    InpFixedR: { default: 3, kind: 'number', min: 0.5, max: 10, step: 0.25, label: 'DT: هدف ثابت (R)' },
    InpMaxHold: { default: 50, kind: 'int', min: 10, max: 2000, label: 'DT: خروج زمانی (کندل)' },
    // ---- نمایش ----
    InpShowTrades: { default: true, label: 'خط معامله‌ها' },
    InpShowStops: { default: true, label: 'خط حد ضرر (قرمز) و حد سود (سبز)' },
    InpShowStats: { default: true, label: 'جدول آمار' },
    InpWonColor: { default: '#26a69a', kind: 'color', label: 'رنگ معاملهٔ سودده' },
    InpLostColor: { default: '#ef5350', kind: 'color', label: 'رنگ معاملهٔ ضررده' },
    InpCallColor: { default: '#ffb300', kind: 'color', label: 'رنگ کال مارجین' },
  },
  plots: [
    { key: 'buy', title: 'خرید', kind: 'markers', shape: 'triangleUp', position: 'belowBar', color: '#26a69a' },
    { key: 'sell', title: 'فروش', kind: 'markers', shape: 'triangleDown', position: 'aboveBar', color: '#ef5350' },
  ],
  alertConditions: [
    { key: 'buyFlag', title: 'خرید معامله', message: 'معامله خرید باز شد' },
    { key: 'sellFlag', title: 'فروش معامله', message: 'معامله فروش باز شد' },
  ],

  calculate({ bars, inputs, ta, chart }) {
    const n = bars.length;
    const buy = new Array(n).fill(null);
    const sell = new Array(n).fill(null);
    const buyFlag = new Array(n).fill(0);
    const sellFlag = new Array(n).fill(0);
    const drawings = [];
    if (n < 2) return { buy, sell, buyFlag, sellFlag, drawings };

    // سیگنال‌ها و حد ضرر/سود الگو، از خود Double Top Reversal با همین ورودی‌ها.
    const dt = ta.custom('doubleTopRev', {
      InpSide: inputs.InpSide,
      InpPivLen: inputs.InpPivLen,
      InpTolAtr: inputs.InpTolAtr,
      InpMinDepth: inputs.InpMinDepth,
      InpMinSep: inputs.InpMinSep,
      InpMaxSep: inputs.InpMaxSep,
      InpMaxConf: inputs.InpMaxConf,
      InpInvBuf: inputs.InpInvBuf,
      InpExitModel: inputs.InpExitModel,
      InpTrailR: inputs.InpTrailR,
      InpFixedR: inputs.InpFixedR,
      InpMaxHold: inputs.InpMaxHold,
    });
    const L = dt.lines;
    const point = chart.point > 0 ? chart.point : 0;

    const signals = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      const b = L.entryLong[i] === 1;
      const s = L.entryShort[i] === 1;
      if (b === s) continue;
      const dir = b ? 'buy' : 'sell';
      const entry = L.entryPx[i];
      const patStop = L.stopPx[i];
      const patTgt = L.tgtPx[i];

      let sl = 0;
      let slDistance = 0;
      if (inputs.InpStop === 'model' && patStop != null) sl = patStop;
      else if (inputs.InpStop === 'manual') slDistance = inputs.InpSlPoints * point;

      // خروج‌های الگو: خروج زمانی همیشه؛ trail فقط در مدل Runner (همان قاعدهٔ اندیکاتور).
      const maxHold = inputs.InpMaxHold;
      const trailR = inputs.InpExitModel === 'Runner' ? inputs.InpTrailR : 0;

      let rr = 0;
      let tpDistance = 0;
      if (inputs.InpTarget === 'model' && patTgt != null && entry != null) tpDistance = Math.abs(patTgt - entry);
      else if (inputs.InpTarget === 'manual') tpDistance = inputs.InpTpPoints * point;

      signals[i] = { side: dir, sl, slDistance, tpDistance, rr, trailR, maxHold };
    }

    const result = backtest(bars, signals, {
      capital: inputs.InpCapital,
      lotEvery: inputs.InpLotEvery,
      lotAmount: inputs.InpLotAmount,
      contract: inputs.InpContract,
      leverage: inputs.InpLeverage,
      point,
      spreadPoints: inputs.InpSpread,
      commission: inputs.InpCommission,
      compensate: inputs.InpCompensate,
      callPercent: inputs.InpCallPercent,
      reverse: inputs.InpReverse,
      session: {
        on: inputs.InpSessionOn,
        start: count(inputs.InpStartHour, 23) * 60 + count(inputs.InpStartMinute, 59),
        end: count(inputs.InpEndHour, 23) * 60 + count(inputs.InpEndMinute, 59),
        closeAtEnd: inputs.InpCloseAtEnd,
      },
    });

    const all = result.open ? [...result.trades, { ...result.open, to: n - 1, exit: bars.close[n - 1], why: 'open', gross: 0 }] : result.trades;
    for (const t of all) (t.side === 'buy' ? buy : sell)[t.bar] = t.entry;
    for (const t of all) (t.side === 'buy' ? buyFlag : sellFlag)[t.bar] = 1;

    const line = (from, to, value, color, width, lineStyle) => ({ kind: 'line', from: { time: bars.time[from], value }, to: { time: bars.time[to], value }, color, width, lineStyle });
    for (const t of all) {
      const won = t.gross >= 0;
      const color = t.why === 'call' ? inputs.InpCallColor : won ? inputs.InpWonColor : inputs.InpLostColor;
      if (inputs.InpShowTrades) {
        drawings.push({ kind: 'line', from: { time: bars.time[t.bar], value: t.entry }, to: { time: bars.time[t.to], value: t.exit }, color, width: 2, lineStyle: t.why === 'open' ? 'dotted' : 'dashed' });
      }
      if (inputs.InpShowStops) {
        if (t.sl > 0) drawings.push(line(t.bar, t.to, t.sl, inputs.InpLostColor, 1, 'solid'));
        if (t.tp > 0) drawings.push(line(t.bar, t.to, t.tp, inputs.InpWonColor, 1, 'solid'));
      }
    }
    if (result.calledAt >= 0) {
      const at = result.calledAt;
      drawings.push({ kind: 'label', at: { time: bars.time[at], value: bars.low[at] }, text: 'کال مارجین', position: 'below', style: 'text', color: inputs.InpCallColor, textColor: inputs.InpCallColor, size: 11, align: 'center', bold: true, italic: false });
    }

    if (inputs.InpShowStats) {
      const closed = result.trades;
      const wins = closed.filter((t) => t.gross >= 0).length;
      const net = closed.reduce((sum, t) => sum + t.gross, 0);
      const callDays = result.callDays.length;
      const cells = [];
      let row = 0;
      const pair = (name, value, color) => {
        cells.push({ column: 0, row, text: name, align: 'right', size: 9 });
        cells.push({ column: 1, row, text: value, align: 'left', textColor: color, bold: true, size: 9 });
        row++;
      };
      cells.push({ column: 0, row, text: 'بک‌تست Double Top Reversal', columnSpan: 2, align: 'center', bold: true, size: 9, textColor: '#e6e9ee' });
      row++;
      pair('سرمایه', money(inputs.InpCapital));
      pair('موجودی پایان', money(result.balance));
      pair('معامله‌ها', `${closed.length} (سودده ${wins})`);
      pair('خالص', signed(net), net >= 0 ? inputs.InpWonColor : inputs.InpLostColor);
      pair('بازده', percent((net / Math.max(1, inputs.InpCapital)) * 100));
      pair('افت', percent(result.worst));
      pair('وضعیت حساب', result.calledAt >= 0 ? `کال شد ${dayDate(dayOf(bars.time[result.calledAt]))} ${clockOf(bars.time[result.calledAt])}` : 'سالم', result.calledAt >= 0 ? inputs.InpCallColor : inputs.InpWonColor);
      pair('روز کال از سرمایهٔ اولیه', `${callDays} از ${result.days.length}`, callDays > 0 ? inputs.InpCallColor : undefined);
      drawings.push({ kind: 'table', position: 'top-right', columns: 2, rows: row, cells, background: '#0f1217e6', frameColor: '#2a303a', borderColor: '#2a303a' });
    }

    return { buy, sell, buyFlag, sellFlag, drawings };
  },
});
