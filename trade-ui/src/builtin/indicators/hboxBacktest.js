// بک‌تست هشدارباکس (همراه اپ). موتور بک‌تست از کتابخانهٔ همراه اپ می‌آید؛ هشدارباکس از ta.custom.
// هیچ کپی دستی لازم نیست: lib('backtest') و ta.custom('hboxMTF') هر دو از خود اپ پر می‌شوند.

const { backtest, money, percent, signed, count, dayOf, dayDate, clockOf } = lib('backtest');

// ===== بک‌تست هشدارباکس: هر تغییر رنگ کندل یک معامله =====
// کندل سفید شد: خرید؛ خاکستری شد: فروش. ورود با بسته‌شدن همان کندل. رنگ از اندیکاتور «هشدارباکس» (hboxMTF)
// گرفته می‌شود؛ آن هم همراه اپ است و با ta.custom خوانده می‌شود.
// حد ضرر: «کندل» (دقیقاً پشت همان کندل: کف برای خرید، سقف برای فروش)، «دستی» (پوینت) یا «بدون».
// حد سود: «ضریب» از حد ضرر، «دستی» (پوینت) یا «بدون».

defineIndicator({
  id: 'hboxBacktest',
  name: 'بک‌تست هشدارباکس',
  shortName: 'HBT',
  placement: 'overlay',
  // هشدارباکس روی این تایم‌فریم‌ها می‌خواند؛ همان‌ها باید اینجا هم باشند تا ta.custom کار کند.
  timeframes: ['1m', '3m', '5m', '30m'],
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
    InpReverse: { default: true, label: 'سیگنال مخالف، معامله را ببندد و معکوس باز کند' },
    InpSessionOn: { default: false, label: 'محدود کردن ساعت معامله' },
    InpStartHour: { default: 0, kind: 'int', min: 0, max: 23, label: 'شروع معامله: ساعت' },
    InpStartMinute: { default: 0, kind: 'int', min: 0, max: 59, label: 'شروع معامله: دقیقه' },
    InpEndHour: { default: 23, kind: 'int', min: 0, max: 23, label: 'پایان معامله: ساعت' },
    InpEndMinute: { default: 59, kind: 'int', min: 0, max: 59, label: 'پایان معامله: دقیقه' },
    InpCloseAtEnd: { default: true, label: 'بستن معامله باز در پایان بازه' },
    InpHboxSmoother: { default: 5, kind: 'int', min: 1, max: 200, label: 'هشدارباکس: Smoother' },
    InpStop: {
      default: 'candle',
      options: [
        { value: 'candle', label: 'پشت همان کندل' },
        { value: 'manual', label: 'دستی (پوینت)' },
        { value: 'off', label: 'بدون حد ضرر' },
      ],
      label: 'حد ضرر',
    },
    InpSlPoints: { default: 200, kind: 'number', min: 0, label: 'حد ضرر دستی (پوینت؛ طلا: ۲۰۰ = ۲ دلار)' },
    InpTarget: {
      default: 'ratio',
      options: [
        { value: 'ratio', label: 'ضریبی از حد ضرر' },
        { value: 'manual', label: 'دستی (پوینت)' },
        { value: 'off', label: 'بدون حد سود' },
      ],
      label: 'حد سود',
    },
    InpTpRatio: { default: 2, kind: 'number', min: 0, label: 'ضریب حد سود (× حد ضرر)' },
    InpTpPoints: { default: 400, kind: 'number', min: 0, label: 'حد سود دستی (پوینت؛ طلا: ۴۰۰ = ۴ دلار)' },
    InpShowStops: { default: true, label: 'خط حد ضرر (قرمز) و حد سود (سبز)' },
    InpShowTrades: { default: true, label: 'خط معامله‌ها' },
    InpShowStats: { default: true, label: 'جدول آمار' },
    InpWonColor: { default: '#26a69a', kind: 'color', label: 'رنگ معاملهٔ سودده' },
    InpLostColor: { default: '#ef5350', kind: 'color', label: 'رنگ معاملهٔ ضررده' },
    InpCallColor: { default: '#ffb300', kind: 'color', label: 'رنگ کال مارجین' },
  },
  plots: [
    { key: 'buy', title: 'خرید', kind: 'markers', shape: 'triangleUp', position: 'belowBar', color: '#26a69a' },
    { key: 'sell', title: 'فروش', kind: 'markers', shape: 'triangleDown', position: 'aboveBar', color: '#ef5350' },
  ],

  calculate({ bars, inputs, ta, chart }) {
    const n = bars.length;
    const buy = new Array(n).fill(null);
    const sell = new Array(n).fill(null);
    const drawings = [];
    if (n < 2) return { buy, sell, drawings };

    // رنگ کندل از هشدارباکس: 1 سفید، -1 خاکستری، 0 نامعلوم.
    const hbox = ta.custom('hboxMTF', { InpSmoother: inputs.InpHboxSmoother, InpShowBox: false, InpShowShapes: false, InpColorCandles: true });
    const rising = hbox.lines.rising;
    const falling = hbox.lines.falling;
    const colour = (i) => (rising[i] != null ? 1 : falling[i] != null ? -1 : 0);

    const point = chart.point > 0 ? chart.point : 0;
    // سیگنال: هر تغییر رنگ، در کندلی که رنگ تازه‌اش بسته شده. کندل‌های اول، تا هموار شدن هشدارباکس، کنار.
    const signals = new Array(n).fill(null);
    for (let i = Math.max(1, 2 * Math.max(1, inputs.InpHboxSmoother)); i < n; i++) {
      const now = colour(i);
      if (now === 0 || now === colour(i - 1)) continue;
      signals[i] = {
        side: now > 0 ? 'buy' : 'sell',
        sl: inputs.InpStop === 'candle' ? (now > 0 ? bars.low[i] : bars.high[i]) : 0,
        slDistance: inputs.InpStop === 'manual' ? inputs.InpSlPoints * point : 0,
        rr: inputs.InpTarget === 'ratio' ? inputs.InpTpRatio : 0,
        tpDistance: inputs.InpTarget === 'manual' ? inputs.InpTpPoints * point : 0,
      };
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
      cells.push({ column: 0, row, text: 'بک‌تست هشدارباکس', columnSpan: 2, align: 'center', bold: true, size: 9, textColor: '#e6e9ee' });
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

    return { buy, sell, drawings };
  },
});
