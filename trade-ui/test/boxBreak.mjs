// سقف‌شکن جعبه: سطوح، ورودها، حد ضرر و حد سود، حجم نسبی، کال مارجین و جدول آمار.
// node test/boxBreak.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let indicator;
new Function('defineIndicator', readFileSync(new URL('../src/indicators/boxBreak.js', import.meta.url), 'utf8'))((definition) => (indicator = definition));

const defaults = Object.fromEntries(Object.entries(indicator.inputs).map(([name, input]) => [name, input.default]));
const inputs = (patch = {}) => ({ ...defaults, ...patch });

/** کندل‌ها از [open, high, low, close]؛ هر کندل یک دقیقه. */
function bars(rows, start = 1_700_000_000_000) {
  const n = rows.length;
  return {
    length: n,
    time: Float64Array.from(rows, (_, i) => start + i * 60_000),
    open: Float64Array.from(rows, (row) => row[0]),
    high: Float64Array.from(rows, (row) => row[1]),
    low: Float64Array.from(rows, (row) => row[2]),
    close: Float64Array.from(rows, (row) => row[3]),
    volume: new Float64Array(n),
  };
}
const run = (rows, patch) => indicator.calculate({ bars: bars(rows), inputs: inputs(patch), chart: { timeframe: '1m', period: 60_000, symbol: 'EURUSD', point: 0.00001 } });
const lines = (out, color) => out.drawings.filter((d) => d.kind === 'line' && d.color === color);
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why}: ${a} ≠ ${b}`);
/** جدول آمار به صورت { نام: مقدار }. */
function table(out) {
  const drawn = out.drawings.find((d) => d.kind === 'table');
  assert.ok(drawn, 'the stats table is drawn');
  const at = new Map(drawn.cells.map((cell) => [cell.row * drawn.columns + cell.column, cell.text]));
  const rows = {};
  for (let row = 1; row < drawn.rows; row++) rows[at.get(row * 2)] = at.get(row * 2 + 1);
  return rows;
}

// ۱) یک سطح، عبور، حد سود؛ بعد سطح تازه، عبور، حد ضرر.
const market = [
  [1.1, 1.101, 1.099, 1.1], // 0: سطح 1.1010 / 1.0990
  [1.1, 1.1005, 1.0995, 1.1], // 1: بین دو سطح
  [1.1, 1.102, 1.1, 1.1015], // 2: بسته‌شدن بالای سقف → خرید
  [1.1015, 1.102, 1.101, 1.1015], // 3: نه حد ضرر نه حد سود
  [1.1015, 1.106, 1.1015, 1.105], // 4: حد سود 1.1055
  [1.105, 1.1055, 1.1, 1.1005], // 5: بسته‌شدن زیر کف 1.1015 → فروش
  [1.1005, 1.11, 1.1, 1.105], // 6: حد ضرر 1.1050
];
const out = run(market);
near(out.buy[2], 1.1015, 'خرید روی بستهٔ کندل شکست');
assert.equal(out.buy[1], null, 'بین دو سطح معامله‌ای نیست');
assert.equal(out.sell[3], null, 'تا معامله باز است معاملهٔ تازه‌ای نیست');
assert.equal(out.sell[4], null, 'همان کندل خروج، معاملهٔ تازه نمی‌سازد');
near(out.sell[5], 1.1005, 'فروش روی بستهٔ کندل شکست');

// حجم: ۱۰۰۰ دلار و ۰٫۰۱ لات به ازای هر ۱۰۰ دلار → ۰٫۱ لات.
const stats = table(out);
assert.equal(stats['سرمایه'], '1,000.00');
assert.equal(stats['معامله‌ها'], '2');
assert.equal(stats['سودده'], '1');
assert.equal(stats['ضررده'], '1');
// سود: ۴۰ پیپ × ۰٫۰۱ لات ... (۱٫۱۰۱۵ → ۱٫۱۰۵۵ روی ۰٫۱ لات = ۴۰ دلار)؛ زیان: ۴۵ دلار.
assert.equal(stats['سود'], '40.00');
assert.equal(stats['زیان'], '45.00');
assert.equal(stats['موجودی'], '995.00');
assert.equal(stats['خالص'], '−5.00');

// خط چین معامله‌ها: از نقطهٔ ورود تا نقطهٔ خروج، سبز و قرمز.
const won = lines(out, '#26a69a');
const lost = lines(out, '#ef5350');
assert.equal(won.length, 1, 'یک خط چین سبز');
assert.equal(lost.length, 1, 'یک خط چین قرمز');
near(won[0].from.value, 1.1015, 'ورود معاملهٔ سودده');
near(won[0].to.value, 1.1055, 'خروج معاملهٔ سودده');
assert.equal(won[0].from.time, bars(market).time[2]);
assert.equal(won[0].to.time, bars(market).time[4]);
near(lost[0].from.value, 1.1005, 'ورود معاملهٔ ضررده');
near(lost[0].to.value, 1.105, 'خروج معاملهٔ ضررده');
assert.ok(won[0].lineStyle === 'dashed' && lost[0].lineStyle === 'dashed', 'خط‌ها چین‌دارند');

// خطوط سقف و کف: سطح اول از کندل ۰ تا کندل شکست (۲)، سطح دوم از ۴ تا ۵.
const levels = lines(out, '#7d9bff');
assert.equal(levels.length, 4, 'دو سطح، هر کدام دو خط');
const times = bars(market).time;
assert.deepEqual(
  levels.map((line) => [line.from.time, line.to.time, line.from.value]).sort(),
  [
    [times[0], times[2], 1.099],
    [times[0], times[2], 1.101],
    [times[4], times[5], 1.1015],
    [times[4], times[5], 1.106],
  ].sort(),
);

// ۲) حد ضرر دستی: ۲۰۰ پوینت یعنی ۰٫۰۰۲۰، حد سود دستی ۴۰۰ پوینت.
const manual = run(market, { InpStop: 'manual', InpTarget: 'manual', InpSlPoints: 200, InpTpPoints: 400 });
near(manual.drawings.find((d) => d.kind === 'line' && d.color === '#26a69a').from.value, 1.1015, 'ورود دستی');
// حد سود ۱٫۱۰۱۵ + ۰٫۰۰۴۰ = ۱٫۱۰۵۵ → کندل ۴ می‌زند.
near(manual.drawings.find((d) => d.kind === 'line' && d.color === '#26a69a').to.value, 1.1055, 'حد سود دستی');

// ۳) کال مارجین: بدون حد ضرر و حد سود، با ۰٫۹ لات که مارجینش به موجودی می‌خورد.
const crash = [
  [1.1, 1.101, 1.099, 1.1],
  [1.1, 1.1011, 1.099, 1.1011], // خرید روی ۱٫۱۰۱۱
  [1.1011, 1.1011, 1.095, 1.095], // افت ۶۱ پیپ → سطح مارجین زیر ۵۰٪
];
const called = run(crash, { InpStop: 'off', InpTarget: 'off', InpLotPer100: 0.1 });
const callStats = table(called);
assert.equal(callStats['کال مارجین'], '1', 'یک کال مارجین');
assert.equal(callStats['معامله‌ها'], '1');
assert.ok(lines(called, '#ffb300').length === 1, 'خط چین کال مارجین نارنجی است');

// ۴) شکست با لمس سطح، و سطحی که عمرش سر می‌آید.
const touch = run(
  [
    [1.1, 1.101, 1.099, 1.1],
    [1.1, 1.1012, 1.1, 1.1005], // سقف را لمس می‌کند، بسته نمی‌شود بالای آن
  ],
  { InpConfirm: 'touch', InpStop: 'off', InpTarget: 'off' },
);
near(touch.buy[1], 1.101, 'لمس سطح، ورود روی خود سطح');

const expired = run(
  [
    [1.1, 1.101, 1.099, 1.1],
    [1.1, 1.1005, 1.0995, 1.1],
    [1.1, 1.1005, 1.0995, 1.1],
    [1.1, 1.1005, 1.0995, 1.1],
  ],
  { InpMaxBars: 2, InpStop: 'off', InpTarget: 'off' },
);
// سطح بار ۰ در بار ۲ (دو کندل) کنار گذاشته می‌شود و سطح تازه از بار ۲ ساخته می‌شود.
assert.equal(expired.buy.filter((v) => v !== null).length, 0, 'سطح کهنه معامله نمی‌سازد');
assert.ok(lines(expired, '#7d9bff').length >= 4, 'سطح کهنه هم کشیده می‌شود');

console.log('boxBreak: ۴ سناریو درست است (سطوح، ورود، حد ضرر/سود، حجم، کال مارجین، جدول)');
