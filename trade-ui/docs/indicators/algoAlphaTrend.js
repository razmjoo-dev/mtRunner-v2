// Trend Volume Profile & Reversal Signals [AlgoAlpha] — تبدیل‌شدهٔ اسکریپت Pine (AlgoAlpha، MPL 2.0).
//
// منطق:
//   VWAP غلتان: میانگین وزنی حجم قیمت (src) روی InpVwapLen کندل آخر.
//   سیگنال: EMA همان VWAP با طول InpSignalLen (از میانگین ساده‌ی اولین مقدار شروع می‌شود، مثل ta.ema).
//   روند: اگر VWAP بالای سیگنال باشد ۱ (صعودی)، زیرش ۱- (نزولی)، برابرش نگه می‌دارد (چسبنده).
//   بولیش/بیرش: لحظه‌ای که روند عوض می‌شود. فقط با بسته‌شدن کندل تأیید می‌شود (در تاریخچه همیشه تأیید است).
//   پروفایل حجم: برای هر بخش روند، حجم هر کندل بین سطح‌های قیمتی (تیک) آن کندل پخش می‌شود. POC = بیشترین حجم.
//     پروفایل‌های قبلی هم (تا InpHistory تا) کشیده می‌شوند.
//   POC پویا: سطح POC روند فعلی روی هر کندل.
//
// بافرها:
//   bullFlag  ۱ روی کندلی که روند صعودی شد (بک‌تست از آن ورود خرید می‌گیرد)
//   bearFlag  ۱ روی کندلی که روند نزولی شد
//   pocCrossFlag ۱ وقتی کلوز از بالای POC عبور کرد (هشدار)
//   trendDir  روند: ۱، ۰ یا ۱-
//   vwap, signal, poc, atr  (برای بک‌تست)
//
// تفاوت‌های جزئی با Pine:
//   · «گرادیان» زیر VWAP و رنگ‌کردن کندل‌ها در این نسخه ساده‌تر است (خط‌ها و کندل‌ها هستند، سایهٔ گرادیان نه).
//   · پروفایل‌ها با کادر (box) رسم می‌شوند، نه چندضلعی.
//   · تیک قیمت از chart.point می‌آید؛ اگر معلوم نباشد ۰٫۰۱ فرض می‌شود.

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** EMA که از میانگین سادهٔ اولین len مقدار غیرخالی شروع می‌شود. خالی‌ها را رد می‌کند. */
function emaSeeded(values, len) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (len + 1);
  let count = 0;
  let sum = 0;
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    if (prev == null) {
      count += 1;
      sum += v;
      if (count === len) {
        prev = sum / len;
        out[i] = prev;
      }
    } else {
      prev = v * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

/** قیمت منبع: hlc3 و … */
function sourceOf(bars, name) {
  const { high, low, close, open } = bars;
  const n = bars.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    if (name === 'close') out[i] = close[i];
    else if (name === 'hl2') out[i] = (high[i] + low[i]) / 2;
    else if (name === 'ohlc4') out[i] = (open[i] + high[i] + low[i] + close[i]) / 4;
    else out[i] = (high[i] + low[i] + close[i]) / 3;
  }
  return out;
}

/** بخش حجم یک کندل را بین سطح‌های bins پخش می‌کند (همان distribute در Pine). */
function distribute(bins, barHigh, barLow, barVol, base, stepSize) {
  const last = bins.length - 1;
  const first = Math.max(0, Math.min(last, Math.floor((barLow - base) / stepSize)));
  const top = Math.max(0, Math.min(last, Math.floor((barHigh - base) / stepSize)));
  const tickCount = barHigh - barLow + 1;
  if (!(barVol > 0)) return;
  for (let j = first; j <= top; j++) {
    const bottom = base + j * stepSize;
    const upper = bottom + stepSize;
    const overlap = Math.max(0, Math.min(barHigh + 1, upper) - Math.max(barLow, bottom));
    bins[j] += (barVol * overlap) / tickCount;
  }
}

const rgba = (hex, opacity) => {
  const v = parseInt(hex.slice(1), 16);
  const a = Math.max(0, Math.min(1, opacity));
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a.toFixed(3)})`;
};

defineIndicator({
  id: 'algoTrend',
  name: 'Trend Volume Profile & Reversal Signals',
  shortName: 'AA TVP',
  placement: 'overlay',
  timeframes: [],
  inputs: {
    InpShowTrend: { default: true, label: 'نمایش روند (VWAP و سیگنال)' },
    InpShowProfile: { default: true, label: 'نمایش پروفایل حجم' },
    InpShowHistory: { default: true, label: 'نمایش پروفایل‌های قبلی' },
    InpShowPOC: { default: true, label: 'نمایش POC پویا' },
    InpShowSignals: { default: true, label: 'نشانهٔ بازگشت روند' },
    InpShowBars: { default: false, label: 'رنگ‌کردن کندل‌ها با روند' },
    InpVwapLen: { default: 33, kind: 'int', min: 2, max: 5000, label: 'طول VWAP' },
    InpSignalLen: { default: 21, kind: 'int', min: 2, label: 'طول سیگنال (EMA)' },
    InpSource: { default: 'hlc3', options: [{ value: 'hlc3', label: 'HLC3' }, { value: 'close', label: 'کلوز' }, { value: 'hl2', label: 'HL2' }, { value: 'ohlc4', label: 'OHLC4' }], label: 'منبع قیمت' },
    InpRows: { default: 48, kind: 'int', min: 10, max: 200, label: 'وضوح پروفایل (سطح)' },
    InpWidth: { default: 30, kind: 'int', min: 5, max: 150, label: 'عرض پروفایل (کندل)' },
    InpOffset: { default: 5, kind: 'int', min: 1, max: 100, label: 'فاصلهٔ پروفایل از کندل آخر' },
    InpHistory: { default: 20, kind: 'int', min: 1, max: 32, label: 'تعداد پروفایل‌های قبلی' },
    InpTransp: { default: 40, kind: 'int', min: 0, max: 100, label: 'شفافیت پروفایل' },
    InpBullColor: { default: '#00ffbb', kind: 'color', label: 'رنگ صعودی' },
    InpBearColor: { default: '#ff1100', kind: 'color', label: 'رنگ نزولی' },
    InpPocColor: { default: '#ffbb00', kind: 'color', label: 'رنگ POC' },
  },
  plots: [
    { key: 'vwapUp', title: 'VWAP (صعودی)', kind: 'line', color: '#00ffbb', width: 2 },
    { key: 'vwapDn', title: 'VWAP (نزولی)', kind: 'line', color: '#ff1100', width: 2 },
    { key: 'signal', title: 'خط سیگنال', kind: 'line', color: '#9aa3b2', width: 1 },
    { key: 'pocUp', title: 'POC صعودی', kind: 'line', color: '#ffbb00', width: 2 },
    { key: 'pocDn', title: 'POC نزولی', kind: 'line', color: '#ffbb00', width: 2 },
    { key: 'barUp', title: 'کندل صعودی', kind: 'barColor', color: '#00ffbb' },
    { key: 'barDn', title: 'کندل نزولی', kind: 'barColor', color: '#ff1100' },
    { key: 'bullSig', title: 'بازگشت صعودی', kind: 'markers', shape: 'triangleUp', position: 'value', color: '#00ffbb', size: 8 },
    { key: 'bearSig', title: 'بازگشت نزولی', kind: 'markers', shape: 'triangleDown', position: 'value', color: '#ff1100', size: 8 },
  ],
  alertConditions: [
    { key: 'bullFlag', title: 'روند صعودی', message: 'روند صعودی شد' },
    { key: 'bearFlag', title: 'روند نزولی', message: 'روند نزولی شد' },
    { key: 'pocCrossFlag', title: 'عبور از POC', message: 'کلوز از بالای POC گذشت' },
  ],

  calculate({ bars, inputs, ta, chart }) {
    const n = bars.length;
    const { high, low, close, volume } = bars;
    const tick = chart?.point > 0 ? chart.point : 0.01;
    const drawings = [];
    const empty = () => new Array(n).fill(null);
    const zeros = () => new Array(n).fill(0);
    const out = {
      vwapUp: empty(), vwapDn: empty(), signal: empty(), pocUp: empty(), pocDn: empty(),
      barUp: empty(), barDn: empty(), bullSig: empty(), bearSig: empty(),
      bullFlag: zeros(), bearFlag: zeros(), pocCrossFlag: zeros(), trendDir: zeros(),
      vwap: empty(), signalLine: empty(), poc: empty(), atr: empty(),
      drawings,
    };
    if (n < 2) return out;

    // ── روند: VWAP غلتان، EMA آن، و روند چسبنده ──
    const src = sourceOf(bars, inputs.InpSource);
    const L = Math.max(2, Math.floor(inputs.InpVwapLen));
    const pv = new Float64Array(n + 1);
    const pvol = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const v = Number(volume[i]) || 0;
      pv[i + 1] = pv[i] + src[i] * v;
      pvol[i + 1] = pvol[i] + v;
    }
    const vwap = new Array(n).fill(null);
    for (let i = L - 1; i < n; i++) {
      const lo = i - L + 1;
      const totalVolume = pvol[i + 1] - pvol[lo];
      if (totalVolume > 0) vwap[i] = (pv[i + 1] - pv[lo]) / totalVolume;
    }
    const signal = emaSeeded(vwap, Math.max(2, Math.floor(inputs.InpSignalLen)));
    const trend = new Array(n).fill(0);
    const bullFlag = zeros();
    const bearFlag = zeros();
    let cur = 0;
    for (let i = 0; i < n; i++) {
      if (vwap[i] != null && signal[i] != null) {
        if (vwap[i] > signal[i]) cur = 1;
        else if (vwap[i] < signal[i]) cur = -1;
      }
      trend[i] = cur;
      const prevT = i > 0 ? trend[i - 1] : 0;
      const newTrend = cur !== prevT && cur !== 0;
      if (newTrend && cur === 1 && prevT === -1) bullFlag[i] = 1;
      if (newTrend && cur === -1 && prevT === 1) bearFlag[i] = 1;
    }

    // ── پروفایل حجم: بخش روند فعلی، پروفایل‌های قبلی، و POC پویا ──
    const rows = Math.max(10, Math.floor(inputs.InpRows));
    const W = Math.max(5, Math.floor(inputs.InpWidth));
    const bins = new Float64Array(rows);
    let highs = [];
    let lows = [];
    let vols = [];
    let times = [];
    let trendHigh = null;
    let trendLow = null;
    let prevBase = null;
    let prevStep = null;
    let stepSize = 1;
    let activeRows = 0;
    let maxVolume = 0;
    let pocIndex = 0;
    let poc = null;
    const pocArr = new Array(n).fill(null);
    const history = [];
    const snapshot = () => ({
      bins: Array.from(bins), base: trendLow, step: stepSize, rows: activeRows, tHigh: trendHigh,
    });
    for (let i = 0; i < n; i++) {
      const hT = Math.round(high[i] / tick);
      const lT = Math.round(low[i] / tick);
      const prevT = i > 0 ? trend[i - 1] : 0;
      const newTrend = trend[i] !== prevT && trend[i] !== 0;
      if (newTrend) {
        if (times.length > 0) {
          if (times.length <= W) times.push(i);
          history.push({ ...snapshot(), start: times[0], count: times.length, up: prevT === 1 });
          while (history.length > Math.max(1, inputs.InpHistory)) history.shift();
        }
        highs = [];
        lows = [];
        vols = [];
        times = [];
        bins.fill(0);
        trendHigh = hT;
        trendLow = lT;
        prevBase = null;
        prevStep = null;
        stepSize = 1;
        activeRows = 0;
      }
      poc = null;
      if (trend[i] !== 0) {
        trendHigh = trendHigh == null ? hT : Math.max(trendHigh, hT);
        trendLow = trendLow == null ? lT : Math.min(trendLow, lT);
        const vol = Number(volume[i]) || 0;
        highs.push(hT);
        lows.push(lT);
        vols.push(vol);
        if (times.length <= W) times.push(i);
        const tickRange = trendHigh - trendLow + 1;
        stepSize = Math.max(1, Math.ceil(tickRange / rows));
        activeRows = Math.ceil(tickRange / stepSize);
        const rebuild = prevBase == null || prevStep == null || trendLow !== prevBase || stepSize !== prevStep;
        if (rebuild) {
          bins.fill(0);
          for (let k = 0; k < highs.length; k++) distribute(bins, highs[k], lows[k], vols[k], trendLow, stepSize);
        } else {
          distribute(bins, hT, lT, vol, trendLow, stepSize);
        }
        prevBase = trendLow;
        prevStep = stepSize;
        maxVolume = 0;
        pocIndex = 0;
        for (let k = 0; k < rows; k++) {
          if (bins[k] > maxVolume) {
            maxVolume = bins[k];
            pocIndex = k;
          }
        }
        if (maxVolume > 0) {
          const pocBottom = trendLow + pocIndex * stepSize;
          const pocTop = Math.min(trendHigh, pocBottom + stepSize - 1);
          poc = ((pocBottom + pocTop) / 2) * tick;
        }
      }
      pocArr[i] = poc;
    }

    // ── خروجی‌های خطی و نشانه‌ها ──
    const atr = ta.atr(bars, 14);
    for (let i = 0; i < n; i++) {
      out.vwap[i] = vwap[i];
      out.signalLine[i] = signal[i];
      out.poc[i] = pocArr[i];
      out.atr[i] = num(atr[i]);
      out.trendDir[i] = trend[i];
      if (vwap[i] != null && signal[i] != null) {
        if (trend[i] === 1) out.vwapUp[i] = vwap[i];
        if (trend[i] === -1) out.vwapDn[i] = vwap[i];
        out.signal[i] = signal[i];
      }
      if (trend[i] === 1 && pocArr[i] != null) out.pocUp[i] = pocArr[i];
      if (trend[i] === -1 && pocArr[i] != null) out.pocDn[i] = pocArr[i];
      if (inputs.InpShowBars && trend[i] === 1) out.barUp[i] = true;
      if (inputs.InpShowBars && trend[i] === -1) out.barDn[i] = true;
      if (inputs.InpShowSignals && (bullFlag[i] || bearFlag[i]) && vwap[i] != null && signal[i] != null) {
        const a = num(atr[i]) ?? high[i] - low[i];
        const gap = Math.max(Math.max(a, (Math.abs(vwap[i] - signal[i])) * 0.04), tick * 20);
        if (bullFlag[i]) out.bullSig[i] = Math.min(low[i], vwap[i], signal[i]) - gap;
        if (bearFlag[i]) out.bearSig[i] = Math.max(high[i], vwap[i], signal[i]) + gap;
      }
    }
    // هشدار: کلوز از زیر به بالای POC (همان ta.crossover(close, poc) و قید «نه روند تازه»)
    for (let i = 1; i < n; i++) {
      if (pocArr[i] != null && pocArr[i - 1] != null && close[i] > pocArr[i] && close[i - 1] <= pocArr[i - 1] && !bullFlag[i] && !bearFlag[i]) out.pocCrossFlag[i] = 1;
    }
    out.bullFlag = bullFlag;
    out.bearFlag = bearFlag;

    // ── شکل‌ها ──
    const last = n - 1;
    const period = bars.time[last] - bars.time[last - 1];
    const TF = (k) => bars.time[last] + k * period;
    const T = (b) => bars.time[Math.max(0, Math.min(last, b))];
    const cUp = inputs.InpBullColor;
    const cDn = inputs.InpBearColor;
    const cPoc = inputs.InpPocColor;
    const TR = inputs.InpTransp;

    if (inputs.InpShowProfile && trend[last] !== 0 && maxVolume > 0) {
      const c = trend[last] === 1 ? cUp : cDn;
      const left = last + Math.floor(inputs.InpOffset);
      for (let i = 0; i < activeRows; i++) {
        const v = bins[i];
        if (!(v > 0)) continue;
        const intensity = v / maxVolume;
        const bottomTick = trendLow + i * stepSize;
        const topTick = Math.min(trendHigh + 1, bottomTick + stepSize);
        const bottom = (bottomTick - 0.5) * tick;
        const top = (topTick - 0.5) * tick;
        const pad = (top - bottom) * 0.05;
        const right = left + Math.max(1, Math.round(intensity * W));
        // شفافیت گرادیانی، مثل color.from_gradient در Pine
        const tr = 97 + (TR - 97) * intensity;
        let opacity = (100 - tr) / 100;
        if (i === pocIndex && inputs.InpShowPOC) opacity = (100 - Math.max(0, TR - 25)) / 100;
        drawings.push({ kind: 'box', from: { time: TF(left), value: top - pad }, to: { time: TF(right), value: bottom + pad }, color: 'transparent', fill: rgba(c, opacity), width: 0, lineStyle: 'solid', behind: true });
      }
      if (inputs.InpShowPOC && poc != null) {
        drawings.push({ kind: 'line', from: { time: TF(left), value: poc }, to: { time: TF(left + W), value: poc }, color: rgba(cPoc, 0.9), width: 1, lineStyle: 'dashed' });
      }
    }

    if (inputs.InpShowProfile && inputs.InpShowHistory) {
      for (const h of history) {
        const width = Math.min(W, h.count - 1);
        if (width <= 0) continue;
        let peak = 0;
        let peakIdx = 0;
        for (let k = 0; k < h.rows; k++) {
          if (h.bins[k] > peak) {
            peak = h.bins[k];
            peakIdx = k;
          }
        }
        if (!(peak > 0)) continue;
        const c = h.up ? cUp : cDn;
        for (let k = 0; k < h.rows; k++) {
          const v = h.bins[k];
          if (!(v > 0)) continue;
          const intensity = v / peak;
          let rowWidth = Math.min(width, Math.max(1, Math.round(intensity * width)));
          const bottomTick = h.base + k * h.step;
          const topTick = Math.min(h.tHigh + 1, bottomTick + h.step);
          const bottom = (bottomTick - 0.5) * tick;
          const top = (topTick - 0.5) * tick;
          const opacity = ((100 - TR) / 100) * (0.3 + 0.7 * intensity);
          drawings.push({ kind: 'box', from: { time: T(h.start), value: top }, to: { time: T(h.start + rowWidth), value: bottom }, color: 'transparent', fill: rgba(c, opacity), width: 0, lineStyle: 'solid', behind: true });
        }
        if (inputs.InpShowPOC) {
          const pBottom = h.base + peakIdx * h.step;
          const pTop = Math.min(h.tHigh, pBottom + h.step - 1);
          const price = ((pBottom + pTop) / 2) * tick;
          drawings.push({ kind: 'line', from: { time: T(h.start), value: price }, to: { time: T(h.start + width), value: price }, color: rgba(cPoc, 0.5), width: 1, lineStyle: 'dashed' });
        }
      }
    }

    // سطح‌های نگهدارندهٔ نمایش: اگر روند نیست یا پروفایل خاموش است، POC پویا تنها خط است.
    return out;
  },
});
