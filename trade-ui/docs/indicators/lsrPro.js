// Liquidity Sweep Reversal PRO V6 (LSR PRO) — تبدیل‌شدهٔ اسکریپت Pine «LSR pro v6» (ReubenMiles، MPL 2.0).
//
// منطق: سطح‌های نقدینگی از سقف و کف‌های محلی (پیووت) ساخته می‌شوند.
//   BSL = سطح نقدینگی خریدار (بالای قیمت، سقف محلی): اگر قیمت از آن بالاتر برود و زیر آن ببندد → فروش.
//   SSL = سطح نقدینگی فروشنده (زیر قیمت، کف محلی): اگر قیمت از آن پایین‌تر برود و بالای آن ببندد → خرید.
// پیووت: کندل p وقتی سقف/کف محلی است که از L کندل چپ و L کندل راستش بالاتر/پایین‌تر باشد؛
//   پس در کندل p+L «تأیید» می‌شود (مثل ta.pivothigh در Pine). تساوی: سمت چپ مجاز، سمت راست نه.
//
// ورودی‌ها و خروجی‌های هشدار (بافرهای ۰/۱ که در «alertConditions» آمده‌اند):
//   buyFlag        ۱ روی کندل سیگنال خرید (پس از sweep کف و تأیید کندلی و فیلتر)
//   sellFlag       ۱ روی کندل سیگنال فروش
//   bslSweepFlag   ۱ وقتی یک سطح BSL شکسته شد (حتی بدون سیگنال)
//   sslSweepFlag   ۱ وقتی یک سطح SSL شکسته شد
//   newBslFlag     ۱ وقتی سطح BSL تازه تأیید شد
//   newSslFlag     ۱ وقتی سطح SSL تازه تأیید شد
// بافرهای رسم‌شونده: ema (اختیاری)، buyMark و sellMark (علامت BUY / SELL).
// بافر buyFlag و sellFlag را «بک‌تست LSR PRO» (lsrBacktest.js) می‌خواند؛ ورودی‌های سیگنال آنجا باید با این‌ها یکی باشند.
//
// تفاوت‌های جزئی با Pine: ترسیم هر سطح از روی کل داده، یک‌جا ساخته می‌شود (نه کندل‌به‌کندل)؛
// محدودهٔ «سقف/کف برابر» ممکن است در چند کندل نادر با Pine فرق کند. `barstate.isconfirmed` در تاریخچه همیشه درست است و نادیده گرفته شده.

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

defineIndicator({
  id: 'lsrPro',
  name: 'Liquidity Sweep Reversal PRO V6',
  shortName: 'LSR PRO',
  placement: 'overlay',
  timeframes: [],
  inputs: {
    InpSwing: { default: 8, kind: 'int', min: 2, max: 50, label: 'قدرت سوینگ (کندل هر طرف)' },
    InpMaxLevels: { default: 12, kind: 'int', min: 1, max: 40, label: 'حداکثر سطح هر طرف' },
    InpShowBSL: { default: true, label: 'نمایش BSL (سطح خرید، سبز)' },
    InpShowSSL: { default: true, label: 'نمایش SSL (سطح فروش، قرمز)' },
    InpShowLevelLabels: { default: true, label: 'برچسب سطح‌ها' },
    InpShowSwept: { default: true, label: 'خط‌های شکسته‌شده (خاکستری)' },
    InpShowButtons: { default: true, label: 'دکمه‌های کوچک روی نمودار' },
    InpEnableBuy: { default: true, label: 'فعال بودن خرید' },
    InpEnableSell: { default: true, label: 'فعال بودن فروش' },
    InpConfirmation: {
      default: 'engulfOrRejection',
      options: [
        { value: 'engulfOrRejection', label: 'پوشا یا رد قیمت' },
        { value: 'engulf', label: 'فقط پوشا' },
        { value: 'rejection', label: 'فقط رد قیمت (سایهٔ بلند)' },
        { value: 'reclaim', label: 'فقط بستن برگشتی' },
      ],
      label: 'تأیید کندلی',
    },
    InpCooldown: { default: 5, kind: 'int', min: 0, label: 'فاصلهٔ سیگنال‌ها (کندل)' },
    InpShowSignals: { default: true, label: 'نمایش برچسب BUY / SELL' },
    InpUseEMA: { default: false, label: 'فیلتر روند EMA' },
    InpEMALength: { default: 50, kind: 'int', min: 1, label: 'طول EMA' },
    InpUseRSI: { default: false, label: 'فیلتر RSI' },
    InpRSILength: { default: 14, kind: 'int', min: 2, max: 500, label: 'طول RSI' },
    InpBuyRSI: { default: 50, kind: 'int', min: 1, max: 99, label: 'حداقل RSI برای خرید' },
    InpSellRSI: { default: 50, kind: 'int', min: 1, max: 99, label: 'حداکثر RSI برای فروش' },
    InpShowDashboard: { default: true, label: 'جدول داشبورد' },
    InpShowEMA: { default: false, label: 'نمایش EMA' },
  },
  plots: [
    { key: 'ema', title: 'EMA', color: '#ffa500', width: 2 },
    { key: 'buyMark', title: 'BUY', kind: 'markers', shape: 'labelUp', position: 'belowBar', color: '#00ff00', text: 'BUY', size: 10 },
    { key: 'sellMark', title: 'SELL', kind: 'markers', shape: 'labelDown', position: 'aboveBar', color: '#ff0000', text: 'SELL', size: 10 },
  ],
  // دکمهٔ روشن/خاموش خط‌های شکسته‌شده، گوشهٔ بالا-چپ نمودار.
  buttons: {
    show: 'InpShowButtons',
    items: [{ input: 'InpShowSwept', label: 'شکسته' }],
  },
  alertConditions: [
    { key: 'buyFlag', title: 'BUY', message: 'سیگنال خرید: sweep سطح SSL' },
    { key: 'sellFlag', title: 'SELL', message: 'سیگنال فروش: sweep سطح BSL' },
    { key: 'bslSweepFlag', title: 'شکست BSL', message: 'قیمت سطح BSL را شکست' },
    { key: 'sslSweepFlag', title: 'شکست SSL', message: 'قیمت سطح SSL را شکست' },
    { key: 'newBslFlag', title: 'BSL تازه', message: 'سطح BSL تازه ساخته شد' },
    { key: 'newSslFlag', title: 'SSL تازه', message: 'سطح SSL تازه ساخته شد' },
  ],

  calculate({ bars, inputs, ta }) {
    const n = bars.length;
    const { open, high, low, close } = bars;
    const L = Math.max(2, Math.floor(inputs.InpSwing));
    const maxLevels = Math.max(1, Math.floor(inputs.InpMaxLevels));
    const cooldown = Math.max(0, Math.floor(inputs.InpCooldown));
    const last = n - 1;

    const emaValues = ta.ema(close, Math.max(1, Math.floor(inputs.InpEMALength)));
    const rsiValues = ta.rsi(close, Math.max(2, Math.floor(inputs.InpRSILength)));
    const ema = Array.from({ length: n }, (_, i) => num(emaValues[i]));
    const rsi = Array.from({ length: n }, (_, i) => num(rsiValues[i]));

    // ---- ۱. پیووت‌ها: در کندل p+L تأیید می‌شوند ----
    const pivotHighAt = new Array(n).fill(null);
    const pivotLowAt = new Array(n).fill(null);
    for (let p = L; p + L < n; p++) {
      let isHigh = true;
      let isLow = true;
      for (let j = p - L; j <= p + L && (isHigh || isLow); j++) {
        if (j === p) continue;
        if (j < p) {
          if (high[j] > high[p]) isHigh = false;
          if (low[j] < low[p]) isLow = false;
        } else {
          if (high[j] >= high[p]) isHigh = false;
          if (low[j] <= low[p]) isLow = false;
        }
      }
      if (isHigh) pivotHighAt[p + L] = { price: high[p], at: p };
      if (isLow) pivotLowAt[p + L] = { price: low[p], at: p };
    }

    // ---- ۲. تأیید کندلی و فیلترها ----
    const bodyOf = (i) => Math.abs(close[i] - open[i]);
    const lowerWick = (i) => Math.min(open[i], close[i]) - low[i];
    const upperWick = (i) => high[i] - Math.max(open[i], close[i]);
    const bullEngulf = (i) => i >= 1 && close[i] > open[i] && close[i - 1] < open[i - 1] && open[i] <= close[i - 1] && close[i] >= open[i - 1];
    const bearEngulf = (i) => i >= 1 && close[i] < open[i] && close[i - 1] > open[i - 1] && open[i] >= close[i - 1] && close[i] <= open[i - 1];
    const bullReject = (i) => close[i] > open[i] && bodyOf(i) > 0 && lowerWick(i) >= bodyOf(i) * 1.5;
    const bearReject = (i) => close[i] < open[i] && bodyOf(i) > 0 && upperWick(i) >= bodyOf(i) * 1.5;
    const mode = inputs.InpConfirmation;
    const bullConfirm = (i) => (mode === 'engulf' ? bullEngulf(i) : mode === 'rejection' ? bullReject(i) : mode === 'reclaim' ? true : bullEngulf(i) || bullReject(i));
    const bearConfirm = (i) => (mode === 'engulf' ? bearEngulf(i) : mode === 'rejection' ? bearReject(i) : mode === 'reclaim' ? true : bearEngulf(i) || bearReject(i));
    // فیلتر با مقدار ناشناخته (EMA/RSI هنوز حساب نشده) رد می‌شود، نه قبول.
    const buyFilter = (i) => (!inputs.InpUseEMA || (ema[i] !== null && close[i] > ema[i])) && (!inputs.InpUseRSI || (rsi[i] !== null && rsi[i] >= inputs.InpBuyRSI));
    const sellFilter = (i) => (!inputs.InpUseEMA || (ema[i] !== null && close[i] < ema[i])) && (!inputs.InpUseRSI || (rsi[i] !== null && rsi[i] <= inputs.InpSellRSI));

    // ---- ۳. سطح‌ها و sweep، کندل به کندل ----
    const bsl = [];
    const ssl = [];
    const all = [];
    const addLevel = (list, side, pivot) => {
      const level = { side, price: pivot.price, at: pivot.at, end: -1, dropped: false };
      all.push(level);
      list.push(level);
      if (list.length > maxLevels) {
        list.shift().dropped = true; // سطح قدیمی‌تر از سقف، از نمودار برداشته می‌شود
      }
    };

    const buyMark = new Array(n).fill(null);
    const sellMark = new Array(n).fill(null);
    const buyFlag = new Array(n).fill(0);
    const sellFlag = new Array(n).fill(0);
    const bslSweepFlag = new Array(n).fill(0);
    const sslSweepFlag = new Array(n).fill(0);
    const newBslFlag = new Array(n).fill(0);
    const newSslFlag = new Array(n).fill(0);

    let lastSignal = null;
    for (let i = 0; i < n; i++) {
      // سطح‌های تازهٔ این کندل، پیش از بررسی sweep، به فهرست می‌آیند (مثل Pine).
      if (pivotHighAt[i]) {
        addLevel(bsl, 'bsl', pivotHighAt[i]);
        newBslFlag[i] = 1;
      }
      if (pivotLowAt[i]) {
        addLevel(ssl, 'ssl', pivotLowAt[i]);
        newSslFlag[i] = 1;
      }

      const canSignal = lastSignal === null || i - lastSignal > cooldown;
      let buy = false;
      let sell = false;

      // BSL: قیمت از سطح بالاتر رفت و زیرش بست → فروش.
      for (let k = bsl.length - 1; k >= 0; k--) {
        const level = bsl[k];
        if (high[i] > level.price && close[i] < level.price) {
          bslSweepFlag[i] = 1;
          level.end = i;
          bsl.splice(k, 1);
          if (inputs.InpEnableSell && bearConfirm(i) && sellFilter(i) && canSignal) sell = true;
        }
      }

      // SSL: قیمت از سطح پایین‌تر رفت و بالایش بست → خرید.
      for (let k = ssl.length - 1; k >= 0; k--) {
        const level = ssl[k];
        if (low[i] < level.price && close[i] > level.price) {
          sslSweepFlag[i] = 1;
          level.end = i;
          ssl.splice(k, 1);
          if (inputs.InpEnableBuy && bullConfirm(i) && buyFilter(i) && canSignal) buy = true;
        }
      }

      if (buy || sell) lastSignal = i;
      if (buy) {
        buyFlag[i] = 1;
        buyMark[i] = inputs.InpShowSignals ? true : null;
      }
      if (sell) {
        sellFlag[i] = 1;
        sellMark[i] = inputs.InpShowSignals ? true : null;
      }
    }

    // ---- ۴. شکل‌ها: خط سطح‌ها، برچسب‌ها، داشبورد ----
    const drawings = [];
    const GREEN = '#00ff00';
    const RED = '#ff0000';
    for (const level of all) {
      if (level.dropped) continue;
      const isBsl = level.side === 'bsl';
      const active = level.end < 0;
      const to = active ? last : level.end;
      const from = { time: bars.time[level.at], value: level.price };
      const target = { time: bars.time[to], value: level.price };
      if (active) {
        const shown = isBsl ? inputs.InpShowBSL : inputs.InpShowSSL;
        drawings.push({
          kind: 'line',
          from,
          to: target,
          color: shown ? (isBsl ? GREEN : RED) : 'transparent',
          width: 2,
          lineStyle: 'solid',
          extend: 'right',
        });
        if (inputs.InpShowLevelLabels) {
          drawings.push({
            kind: 'label',
            at: from,
            text: isBsl ? 'BSL' : 'SSL',
            position: isBsl ? 'above' : 'below',
            style: 'bubble',
            color: isBsl ? GREEN : RED,
            textColor: isBsl ? '#000000' : '#ffffff',
            size: 8,
            align: 'center',
            bold: false,
            italic: false,
          });
        }
      } else if (inputs.InpShowSwept) {
        // سطح شکسته‌شده: خط خاکستری نقطه‌چین تا کندل شکست، بدون برچسب.
        drawings.push({ kind: 'line', from, to: target, color: '#808080', width: 2, lineStyle: 'dotted', extend: 'none' });
      }
    }

    if (inputs.InpShowDashboard && n > 0) {
      const activeBsl = bsl.length;
      const activeSsl = ssl.length;
      const e = ema[last];
      const trend = e === null ? 'NEUTRAL' : close[last] > e ? 'BULLISH' : close[last] < e ? 'BEARISH' : 'NEUTRAL';
      const trendColor = trend === 'BULLISH' ? GREEN : trend === 'BEARISH' ? RED : '#808080';
      const r = rsi[last];
      const signal = buyFlag[last] ? 'BUY' : sellFlag[last] ? 'SELL' : 'WAIT';
      const signalColor = signal === 'BUY' ? GREEN : signal === 'SELL' ? RED : '#ffffff';
      const head = { color: '#232d3c', textColor: '#ffffff', bold: true, size: 9 };
      const rows = [
        [{ text: 'LIQUIDITY SWEEP PRO', ...head }, { text: 'V6', ...head, textColor: '#ffff00' }],
        [{ text: 'Active BSL', textColor: GREEN }, { text: String(activeBsl), textColor: '#ffffff' }],
        [{ text: 'Active SSL', textColor: RED }, { text: String(activeSsl), textColor: '#ffffff' }],
        [{ text: 'Market Trend', textColor: '#ffffff' }, { text: trend, textColor: trendColor }],
        [{ text: 'RSI', textColor: '#ffffff' }, { text: r === null ? '—' : r.toFixed(1), textColor: '#ffffff' }],
        [{ text: 'Latest Signal', textColor: '#ffffff' }, { text: signal, textColor: signalColor }],
      ];
      const cells = [];
      rows.forEach((row, rowIndex) => row.forEach((cell, column) => cells.push({ column, row: rowIndex, size: 9, align: 'left', ...cell })));
      drawings.push({
        kind: 'table',
        position: 'top-right',
        columns: 2,
        rows: rows.length,
        cells,
        background: '#000000e6',
        frameColor: '#808080',
        borderColor: '#808080',
      });
    }

    return {
      ema: inputs.InpShowEMA ? ema : ema.map(() => null),
      buyMark,
      sellMark,
      buyFlag,
      sellFlag,
      bslSweepFlag,
      sslSweepFlag,
      newBslFlag,
      newSslFlag,
      drawings,
    };
  },
});
