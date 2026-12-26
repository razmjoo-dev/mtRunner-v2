// Compares the JavaScript port with what the original msMTF.mq5 drew in MetaTrader 5 on the same bars.
import { readFileSync } from 'node:fs';
const dir = process.argv[2];
const rows = (f) => readFileSync(`${dir}/${f}.csv`, 'utf8').trim().split(/\r?\n/).map((l) => l.split(',').map(Number));
const cols = (f) => { const r = rows(f); return { length: r.length, time: r.map((x) => x[0] * 1000), open: r.map((x) => x[1]), high: r.map((x) => x[2]), low: r.map((x) => x[3]), close: r.map((x) => x[4]) }; };
let def; new Function('defineIndicator', readFileSync(new URL('../src/indicators/msMTF.js', import.meta.url), 'utf8'))((d) => { def = d; });
const mtf = { '1m': cols('PERIOD_M1'), '3m': cols('PERIOD_M3'), '5m': cols('PERIOD_M5'), '30m': cols('PERIOD_M30') };
let bad = 0;
const MINUTES = { m1: 1, m3: 3, m5: 5, m30: 30 };
// Two edges are not the port's: the original reads only as many 1m bars as the chart has bars (+620), whatever
// the chart's timeframe, so there its 1m line starts late and settles over some 50 of them; and the dump starts later than MT5's own history.
const SETTLING = 50 * 60;
for (const [tf, period] of [['M1', 1], ['M5', 5], ['M15', 15]]) {
  const mt = rows(`ind_PERIOD_${tf}`);
  const bars = cols(`PERIOD_${tf}`);
  const lines = def.calculate({ bars, mtf, inputs: { InpSmoother: 5, InpOB: 200, InpOS: -200, InpShowRangeLines: true }, chart: { period: period * 60000 } });
  const at = new Map(bars.time.map((t, i) => [t, i]));
  Object.keys(lines).forEach((key, k) => {
    const starts = mt.find((row) => row[k + 1] < 1e300)[0], late = mt[0][k + 1] > 1e300;
    const known = mtf[`${MINUTES[key]}m`].time[0] / 1000 + 6 * MINUTES[key] * 60;
    let n = 0, worst = 0, missing = 0, extra = 0, tail = 0;
    for (const row of mt) {
      const v = row[k + 1], js = lines[key][at.get(row[0] * 1000)];
      if (v > 1e300) { if (js != null) extra++; continue; }
      if (late && row[0] < starts + SETTLING) continue;
      n++; if (js == null) { if (row[0] >= known) missing++; continue; }
      worst = Math.max(worst, Math.abs(js - v));
      if (Math.abs(js - v) > 0.001) tail++;
    }
    if (missing || tail > 0) bad++;
    console.log(`${tf.padEnd(4)}${key.padEnd(4)} compared ${n}, largest difference ${worst.toExponential(2)}, over 0.001: ${tail}, missing here ${missing}, empty in MT5 but drawn here ${extra}`);
  });
}
process.exit(bad ? 1 : 0);
