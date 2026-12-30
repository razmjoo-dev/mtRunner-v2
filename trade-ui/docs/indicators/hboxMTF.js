// Hoshdar Box MTF
// The MetaTrader indicator "HboxMTF v2" rewritten for this chart. On the 1, 3, 5 and 30 minute bars
// each run of overbought or oversold bars becomes a box, carried on to the right until the price is
// too far from it or a newer box covers it. It also colours the candles and marks the chart's own
// overbought and oversold bars. The small buttons at the top right switch each timeframe's boxes.

const FRAMES = [
  { tf: '1m', on: 'InpTF_M1_Enabled', color: 'InpM1Color', label: 'M1', css: '#1e90ff', alert: 'InpM1Alert', text: 'InpM1AlertText', flag: 'boxM1' },
  { tf: '3m', on: 'InpTF_M3_Enabled', color: 'InpM3Color', label: 'M3', css: '#00ff00', alert: 'InpM3Alert', text: 'InpM3AlertText', flag: 'boxM3' },
  { tf: '5m', on: 'InpTF_M5_Enabled', color: 'InpM5Color', label: 'M5', css: '#ffd700', alert: 'InpM5Alert', text: 'InpM5AlertText', flag: 'boxM5' },
  { tf: '30m', on: 'InpTF_M30_Enabled', color: 'InpM30Color', label: 'M30', css: '#ff0000', alert: 'InpM30Alert', text: 'InpM30AlertText', flag: 'boxM30' },
];

/** An EMA that starts at bar `first` with the values so far shared over `period`, as the original's do. */
function smooth(values, first, period, alpha, seed) {
  const out = new Float64Array(values.length);
  out[first] = seed / period;
  for (let i = first + 1; i < values.length; i++) out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
  return out;
}

/** The original's ComputeUpDown(): the two lines that tell overbought and oversold. */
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
  // The bars before `first` hold nothing, so each line's first value is its one bar's share.
  const line = smooth(raw, first, period, alpha, raw[first]);
  const up = smooth(line, first, period, alpha, line[first]);
  const down = smooth(up, first, period, alpha, up[first]);
  return { up, down };
}

/** One timeframe's boxes, from the oldest bar to the newest: the original's FullScanTF(). */
function findBoxes(bars, inputs, distance, made) {
  const { up, down } = upDown(bars, inputs.InpSmoother);
  let boxes = [];
  let run = null;
  for (let i = 0; i < bars.length; i++) {
    const time = bars.time[i];
    if (up[i] > inputs.InpOB || down[i] < inputs.InpOS) {
      if (!run) run = { from: time, to: time, top: bars.high[i], bottom: bars.low[i], live: true };
      run.top = Math.max(run.top, bars.high[i]);
      run.bottom = Math.min(run.bottom, bars.low[i]);
    } else if (run) {
      // A new box fades those it covers.
      for (const box of boxes) if (box.live && run.bottom <= box.top && run.top >= box.bottom) box.live = false;
      run.to = time;
      made.push(time);
      boxes.push(run);
      if (boxes.length > inputs.InpMaxBoxes) boxes.shift();
      run = null;
    }
    const close = bars.close[i];
    for (const box of boxes) {
      if (!box.live) continue;
      if (inputs.InpUseDist && (close - box.top > distance || box.bottom - close > distance)) box.live = false;
      else box.to = time;
    }
  }
  return boxes;
}

/** The index of the newest bar at or before `time`, -1 before the first bar. */
function indexAt(times, time) {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** `#rrggbb` seen through: MetaTrader's per cent of transparency. */
function see(css, transparency) {
  const hex = /^#([0-9a-f]{6})/i.exec(css);
  if (!hex) return css;
  const value = parseInt(hex[1], 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${1 - Math.min(100, Math.max(0, transparency)) / 100})`;
}

defineIndicator({
  id: 'hboxMTF',
  name: 'Hoshdar Box MTF',
  shortName: 'Hbox MTF',
  placement: 'overlay',
  timeframes: FRAMES.map((frame) => frame.tf),
  inputs: {
    InpShowPanel: { default: true, label: 'Show the timeframe buttons' },
    InpTF_M1_Enabled: { default: true, label: 'M1 boxes' },
    InpTF_M3_Enabled: { default: true, label: 'M3 boxes' },
    InpTF_M5_Enabled: { default: true, label: 'M5 boxes' },
    InpTF_M30_Enabled: { default: true, label: 'M30 boxes' },
    InpM1Color: { default: FRAMES[0].css, kind: 'color', label: 'M1 color' },
    InpM3Color: { default: FRAMES[1].css, kind: 'color', label: 'M3 color' },
    InpM5Color: { default: FRAMES[2].css, kind: 'color', label: 'M5 color' },
    InpM30Color: { default: FRAMES[3].css, kind: 'color', label: 'M30 color' },
    InpSmoother: { default: 5, kind: 'int', min: 1, max: 200, label: 'Smoother' },
    InpOB: { default: 200, kind: 'number', label: 'Overbought' },
    InpOS: { default: -200, kind: 'number', label: 'Oversold' },
    InpShowShapes: { default: true, label: 'Show the crosses' },
    InpColorCandles: { default: true, label: 'Color the candles' },
    InpShowBox: { default: true, label: 'Show the boxes' },
    InpBoxFillTransp: { default: 80, kind: 'int', min: 0, max: 100, label: 'Box fill transparency %' },
    InpUseDist: { default: true, label: 'Stop a box far from the price' },
    InpDistPips: { default: 500, kind: 'number', min: 0, label: 'Distance (pips)' },
    InpMaxBoxes: { default: 500, kind: 'int', min: 1, max: 500, label: 'Most boxes a timeframe' },
    InpMidShow: { default: true, label: 'Middle line' },
    InpFadeTransp: { default: 40, kind: 'int', min: 0, max: 100, label: 'Faded box transparency %' },
    // هشدار هر تایم‌فریم: وقتی باکس جدیدی از آن تایم‌فریم ساخته می‌شود. هشدار خودکار ساخته می‌شود و هر بار می‌زند.
    InpM1Alert: { default: false, label: 'هشدار باکس جدید M1' },
    InpM1AlertText: { default: 'باکس جدید', label: 'متن هشدار M1' },
    InpM3Alert: { default: false, label: 'هشدار باکس جدید M3' },
    InpM3AlertText: { default: 'باکس جدید', label: 'متن هشدار M3' },
    InpM5Alert: { default: false, label: 'هشدار باکس جدید M5' },
    InpM5AlertText: { default: 'باکس جدید', label: 'متن هشدار M5' },
    InpM30Alert: { default: false, label: 'هشدار باکس جدید M30' },
    InpM30AlertText: { default: 'باکس جدید', label: 'متن هشدار M30' },
  },
  plots: [
    // It has no values: with it, the shapes marked `behind` are drawn behind the candles.
    { key: 'boxes', title: 'Boxes', kind: 'background', color: '#1e90ff' },
    { key: 'rising', title: 'Up', kind: 'barColor', color: '#ffffff' },
    { key: 'falling', title: 'Down', kind: 'barColor', color: '#808080' },
    { key: 'over', title: 'Overbought', kind: 'markers', shape: 'xCross', position: 'aboveBar', color: '#00ffff', size: 7 },
    { key: 'under', title: 'Oversold', kind: 'markers', shape: 'xCross', position: 'belowBar', color: '#00ffff', size: 7 },
  ],
  // The moments an alert can be set on, beside the lines above (the flags are not drawn).
  alertConditions: [
    { key: 'risingFlag', title: 'کندل صعودی (هشدارباکس سفید)', message: 'کندل صعودی شد' },
    { key: 'fallingFlag', title: 'کندل نزولی (هشدارباکس خاکستری)', message: 'کندل نزولی شد' },
    { key: 'overFlag', title: 'اشباع خرید', message: 'اشباع خرید' },
    { key: 'underFlag', title: 'اشباع فروش', message: 'اشباع فروش' },
    { key: 'boxM1', title: 'باکس جدید M1', message: 'باکس جدید M1' },
    { key: 'boxM3', title: 'باکس جدید M3', message: 'باکس جدید M3' },
    { key: 'boxM5', title: 'باکس جدید M5', message: 'باکس جدید M5' },
    { key: 'boxM30', title: 'باکس جدید M30', message: 'باکس جدید M30' },
  ],
  // Small buttons at the chart's top right; each switches an on/off input.
  buttons: { show: 'InpShowPanel', items: FRAMES.map((frame) => ({ input: frame.on, label: frame.label, colorInput: frame.color })) },

  calculate({ bars, inputs, mtf, chart }) {
    const { up, down } = upDown(bars, inputs.InpSmoother);
    const n = bars.length;
    const lines = { rising: new Array(n).fill(null), falling: new Array(n).fill(null), over: new Array(n).fill(null), under: new Array(n).fill(null) };
    // 1 on the bars a moment holds, 0 on the others: what an alert is set on (`alertConditions`, not drawn).
    const flags = { risingFlag: new Array(n).fill(0), fallingFlag: new Array(n).fill(0), overFlag: new Array(n).fill(0), underFlag: new Array(n).fill(0) };
    for (const frame of FRAMES) flags[frame.flag] = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (inputs.InpColorCandles) {
        const rising = up[i] > down[i];
        lines[rising ? 'rising' : 'falling'][i] = bars.close[i];
        flags[rising ? 'risingFlag' : 'fallingFlag'][i] = 1;
      }
      if (!inputs.InpShowShapes) continue;
      if (up[i] > inputs.InpOB) { lines.over[i] = bars.high[i]; flags.overFlag[i] = 1; }
      if (down[i] < inputs.InpOS) { lines.under[i] = bars.low[i]; flags.underFlag[i] = 1; }
    }

    const drawings = [];
    const distance = inputs.InpDistPips * chart.point * 10;
    // A box made on a timeframe is a moment on the chart's bar that holds its time, whichever timeframe the chart is on.
    for (const frame of FRAMES) {
      if (!inputs[frame.alert] || !mtf[frame.tf]) continue;
      const made = [];
      findBoxes(mtf[frame.tf], inputs, distance, made);
      for (const time of made) {
        const i = indexAt(bars.time, time);
        if (i >= 0) flags[frame.flag][i] = 1;
      }
    }
    for (const frame of inputs.InpShowBox ? FRAMES : []) {
      if (!inputs[frame.on]) continue;
      const css = inputs[frame.color];
      for (const { from, to, top, bottom, live } of findBoxes(mtf[frame.tf], inputs, distance, [])) {
        const color = live ? css : see(css, inputs.InpFadeTransp);
        drawings.push({ kind: 'box', behind: true, from: { time: from, value: top }, to: { time: to, value: bottom }, color, fill: live ? see(css, inputs.InpBoxFillTransp) : undefined });
        const middle = (top + bottom) / 2;
        if (inputs.InpMidShow) drawings.push({ kind: 'line', behind: true, from: { time: from, value: middle }, to: { time: to, value: middle }, color, lineStyle: 'dotted' });
      }
    }
    return { ...lines, ...flags, drawings };
  },
});
