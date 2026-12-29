// MS MTF Osc Panel
// The MetaTrader indicator msMTF.mq5 rewritten for this chart: one oscillator worked out on the
// 1, 3, 5 and 30 minute bars and drawn together, whatever timeframe the chart shows.

const FRAMES = [
  { key: 'm1', tf: '1m', title: '1m', color: '#3b6cff' },
  { key: 'm3', tf: '3m', title: '3m', color: '#22e06a' },
  { key: 'm5', tf: '5m', title: '5m', color: '#ffe14a' },
  { key: 'm30', tf: '30m', title: '30m', color: '#ff4d4d' },
];

const MINUTE = 60_000;
const MINUTES = { '1m': 1, '3m': 3, '5m': 5, '30m': 30 };

/** The oscillator over the bars of one timeframe: the original's CalcTF(), its "up" line. */
function oscillator(bars, length) {
  const n = bars.length;
  const up = new Array(n).fill(null);
  if (n === 0) return up;
  length = Math.max(1, length);
  const alpha = 2 / (length + 1);
  const first = length - 1;

  const ys = new Array(n);
  for (let i = 0; i < n; i++) ys[i] = (bars.high[i] + bars.low[i] + bars.close[i] * 2) / 4;

  let ema = ys[0];
  let smooth = 0;
  let line = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) ema = alpha * ys[i] + (1 - alpha) * ema;
    if (i < first) continue;

    let sum = 0;
    for (let j = i - length + 1; j <= i; j++) sum += ys[j];
    const mean = sum / length;
    let squares = 0;
    for (let j = i - length + 1; j <= i; j++) squares += (ys[j] - mean) ** 2;
    const deviation = Math.sqrt(squares / length);

    const raw = ((ys[i] - ema) * 200) / Math.max(deviation, 1e-10);
    smooth = i === first ? raw : alpha * raw + (1 - alpha) * smooth;
    line = i === first ? smooth : alpha * smooth + (1 - alpha) * line;
    up[i] = line;
  }
  return up;
}

/** Each chart bar's value: the last bar of the other timeframe that had closed by the chart bar's end. */
function mapToChart(chartTimes, chartPeriod, times, values, period) {
  const out = new Array(chartTimes.length).fill(null);
  let at = -1;
  for (let i = 0; i < chartTimes.length; i++) {
    while (at + 1 < times.length && times[at + 1] <= chartTimes[i]) at++;
    if (at < 0) continue;
    const index = times[at] + period > chartTimes[i] + chartPeriod ? at - 1 : at;
    if (index >= 0) out[i] = values[index];
  }
  return out;
}

defineIndicator({
  id: 'msMTF',
  name: 'MS MTF Osc Panel',
  shortName: 'MS MTF',
  placement: 'panel',
  timeframes: FRAMES.map((frame) => frame.tf),
  inputs: {
    InpSmoother: { default: 5, kind: 'int', min: 1, max: 200, label: 'Smoother' },
    InpOB: { default: 200, kind: 'number', label: 'Overbought' },
    InpOS: { default: -200, kind: 'number', label: 'Oversold' },
    InpShowRangeLines: { default: true, label: 'Show range lines' },
  },
  plots: FRAMES.map((frame) => ({ key: frame.key, title: frame.title, color: frame.color, width: 1 })),
  levels: ({ inputs }) => (inputs.InpShowRangeLines ? [inputs.InpOB, 100, 0, -100, inputs.InpOS] : []),
  levelLooks: [
    { price: 200, color: '#808080', lineStyle: 'dashed' },
    { price: 100, color: '#808080', lineStyle: 'dotted' },
    { price: 0, color: '#808080', lineStyle: 'solid' },
    { price: -100, color: '#808080', lineStyle: 'dotted' },
    { price: -200, color: '#808080', lineStyle: 'dashed' },
  ],
  calculate({ bars, inputs, mtf, chart }) {
    const lines = {};
    for (const frame of FRAMES) {
      const own = mtf[frame.tf];
      lines[frame.key] = mapToChart(bars.time, chart.period, own.time, oscillator(own, inputs.InpSmoother), MINUTES[frame.tf] * MINUTE);
    }
    return lines;
  },
});
