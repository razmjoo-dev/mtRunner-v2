# نوشتن اندیکاتور برای میز معامله — راهنمای کامل

<div dir="rtl">

این فایل تنها مرجعی است که برای ساختن اندیکاتور جاوااسکریپتی در «میز معاملهٔ» این اپ لازم است.
کافی است همین فایل را به هر هوش مصنوعی بدهی و بگویی «با این قواعد برایم اندیکاتور بنویس»؛
همهٔ چیزهایی که برای نوشتن، اجرا و خطایابی یک اندیکاتور لازم است در همین‌جا آمده است
(فهرست کامل توابع، همهٔ انواع شکل‌ها، محدودیت‌ها، دام‌ها و نمونه‌های آماده).

نسخهٔ کد این راهنما با TradeCanvas 3.17 و ساختار `trade-ui` این مخزن هم‌خوان است.

---

## ۱. اندیکاتور کجا نوشته و چگونه اجرا می‌شود؟

۱. در نوار بالای نمودار روی **«اندیکاتورهای من»** بزن.
۲. **«+ اندیکاتور تازه»** → ادیتور کد باز می‌شود (CodeMirror با رنگ‌آمیزی جاوااسکریپت).
۳. کد را بنویس و **«ذخیره و اجرا»** را بزن. اگر کد سالم باشد، اندیکاتور روی نمودار می‌آید و
   از آن به بعد با کلید روشن/خاموش کنار نامش در همان صفحه می‌شود خاموش و روشن کرد.
۴. برای تغییر بعدی، روی نام اندیکاتور بزن؛ ادیتور با همان کد باز می‌شود.
۵. اندیکاتورهای آمادهٔ این مخزن در `trade-ui/docs/indicators/` هستند (فهرست و نحوهٔ وارد کردن در `trade-ui/docs/indicators/README.md`). کد آن‌ها داخل اپ نیست؛ خودت کپی و در ادیتور جایگذاری می‌کنی.

نکته‌های محیط:

- کد در حافظهٔ خود گوشی (`localStorage`) می‌ماند و با اپ به‌روزرسانی نمی‌شود.
- هر اندیکاتور در یک **Web Worker جدا** اجرا می‌شود: نه به صفحه دسترسی دارد، نه به شبکه، نه به
  متاتریدر و نه به سفارش‌ها. ورودی‌اش کندل‌هاست و خروجی‌اش خط و شکل.
- یک اجرا بیشتر از **۶ ثانیه** نباید طول بکشد؛ بعد از آن متوقف و از نو راه‌اندازی می‌شود.
- بین دو اجرا دست‌کم **۲۰۰ میلی‌ثانیه** فاصله است؛ با هر تیک قیمت دوباره حساب می‌شود.
- `console.log` / `info` / `warn` / `error` به **کنسول ادیتور** می‌رود (حداکثر ۴۰ پیام در هر اجرا،
  هر پیام تا ۴۰۰ کاراکتر). تنها راه دیباگ همین است.
- خطا با **شمارهٔ خط کد خودت** گزارش می‌شود؛ کد در حالت strict اجرا می‌شود.
- فقط **یک** `defineIndicator(...)` در هر فایل. تعریف دوباره خطاست.
- خروجی باید **دادهٔ ساده** باشد (عدد، رشته، آرایه، آبجکت ساده) چون بین Worker و صفحه کپی
  می‌شود: تابع، `Map`، `Set`، `Date` و کلاس در خروجی نگذار.

---

## ۲. ساختار فایل

```js
defineIndicator({
  id: 'myIndicator',        // شناسهٔ یکتا؛ بعد از ساخت عوضش نکن
  name: 'اندیکاتور من',      // نام در فهرست اندیکاتورها و در ادیتور
  shortName: 'Mine',        // نام کوتاه در راهنمای گوشهٔ نمودار (اگر نباشد، id با حروف بزرگ)
  placement: 'panel',       // 'panel' = پنجرهٔ جدا زیر قیمت، 'overlay' = روی خود قیمت
  timeframes: [],           // تایم‌فریم‌های دیگری که می‌خوانی: ['5m', '1h']
  inputs: {},               // ورودی‌های قابل تنظیم
  plots: [],                // خط‌هایی که رسم می‌شوند
  fills: [],                // سایهٔ بین دو خط
  levels: [],               // خطوط افقی مرجع
  levelLooks: [],           // رنگ و خط‌چین هر خط مرجع
  buttons: null,            // دکمه‌های کوچک روی نمودار
  calculate({ bars, inputs, ta, mtf, chart }) {
    return { myLine: [], drawings: [] };
  },
});
```

### فیلدهای سرصفحه

| فیلد | نوع | توضیح |
|---|---|---|
| `id` | رشته | شناسهٔ اندیکاتور؛ روی نمودار هم با همین شناسایی می‌شود. یکتا باشد. |
| `name` | رشته | نام کامل. در فهرست اندیکاتورها دیده می‌شود. |
| `shortName` | رشته | نام کوتاه در راهنمای نمودار. |
| `placement` | `'panel'` \| `'overlay'` | پنجرهٔ جدا (نوسانگر) یا روی قیمت. |
| `timeframes` | رشته[] | فقط اگر تایم‌فریم دیگری می‌خوانی. |
| `inputs` | آبجکت | بخش ۳. |
| `plots` | آرایه | بخش ۶. |
| `fills` | آرایه | بخش ۷. |
| `levels` | عدد[] یا تابع | بخش ۵. |
| `levelLooks` | آرایه | بخش ۵. |
| `range` | `[min, max]` | بازهٔ نوسان یک اوسیلاتور، مثلاً `[0, 100]` برای RSI. مقیاس پنجره روی همین بازه ثابت می‌شود و اندیکاتورهایی که این را می‌خوانند هم آن را می‌گیرند. فقط وقتی بازه دارد بنویسش؛ بی‌کران را ننویس. |
| `buttons` | آبجکت | بخش ۹. |

> **نام در راهنمای نمودار:** این اپ نام اندیکاتور را **بدون** مقادیر ورودی‌ها نشان می‌دهد؛
> پس نگران طولانی‌شدن نام نباش و چیزی مثل «(۱۲، ۲۶)» به `name` اضافه نکن.

---

## ۳. ورودی‌ها (`inputs`)

هر ورودی یک آبجکت است که `default` آن نوعش را تعیین می‌کند:

```js
inputs: {
  period:   { default: 14,     kind: 'int',  min: 1, max: 500, label: 'دوره' },
  mult:     { default: 2,      kind: 'number', min: 0, step: 0.5, label: 'ضریب' },
  showMid:  { default: true,   label: 'خط میانی' },                  // کلید روشن/خاموش
  upColor:  { default: '#26a69a', kind: 'color', label: 'رنگ صعود' },
  mode:     { default: 'ema', options: [ { value: 'ema', label: 'میانگین نمایی' }, { value: 'sma', label: 'میانگین ساده' } ], label: 'نوع' },
  source:   { default: 'close', source: true, label: 'منبع قیمت' },
}
```

| فیلد | معنی |
|---|---|
| `default` | مقدار آغازین؛ **نوع ورودی از همین خوانده می‌شود**. |
| `kind` | `'int'` (صحیح؛ فقط این نوع هنگام تایپ گِرد می‌شود)، `'number'`، `'color'`، `'boolean'` (کلید). اگر ننویسی از نوع پیش‌فرض خوانده می‌شود. |
| `label` | برچسب در پنجرهٔ تنظیمات. اگر نباشد از نام فیلد ساخته می‌شود. |
| `min` / `max` / `step` | بازه و گام عدد. |
| `options` | فهرست گزینه‌ها: `['a','b']` یا `[{ value, label }]`. |
| `source` | کلیدِ «منبع قیمت» (close/open/hl2/… یا خط یک اندیکاتور دیگر). با آن، `bars.close` منبع انتخاب‌شده است. |

- تغییر هر ورودی، اندیکاتور را خودکار از نو حساب می‌کند؛ لازم نیست چیزی بنویسی.
- همیشه مقدار داشته باشد: `inputs.period` حتی اگر کاربر چیزی نگذاشته باشد، `default` است.
- کلیدهای ورودی با حرف بزرگ شروع نشوند بهتر است (فقط خوانایی).

---

## ۴. `calculate` چه چیزی می‌گیرد؟

```js
calculate({ bars, inputs, ta, mtf, chart }) { … }
```

| نام | توضیح |
|---|---|
| `bars.length` | تعداد کندل‌ها (۱۵۰۰ کندل آخر به‌طور معمول). |
| `bars.time[i]` | زمان کندل به **میلی‌ثانیه** (UTC، میلی‌ثانیه). |
| `bars.open/high/low/close/volume[i]` | قیمت‌ها؛ آرایه‌ای به طول `bars.length` (در عمل `Float64Array`). |
| `inputs` | مقادیر ورودی‌ها. |
| `ta` | توابع آمادهٔ محاسبه (جدول زیر). |
| `mtf['5m']` | کندل‌های تایم‌فریم ۵ دقیقه: همان ساختار `bars` (فقط تایم‌فریم‌هایی که در `timeframes` اعلام کرده‌ای). |
| `chart.timeframe` | تایم‌فریم نمودار: `'1m'`, `'5m'`, `'1h'` … |
| `chart.period` | طول یک کندل نمودار به **میلی‌ثانیه** (۵ دقیقه = ۳۰۰۰۰۰). |
| `chart.symbol` | نام نماد. |
| `chart.point` | کوچک‌ترین گام قیمت نماد (`_Point` در متاتریدر)؛ تا وقتی معلوم نشده `0`. |

تایم‌فریم‌های مجاز: `1m 3m 5m 15m 30m 1h 2h 3h 4h 6h 8h 12h 1d 1w 1M`

### توابع آماده (`ta`)

```js
ta.sma(values, period)          // میانگین ساده
ta.ema(values, period)          // میانگین نمایی (از میانگین سادهٔ period مقدار اول شروع می‌شود)
ta.wma(values, period)          // میانگین وزنی خطی
ta.rma(values, period)          // هموارسازی وایلدر
ta.stdev(values, period)        // انحراف معیار
ta.highest(values, period)      // بیشترین مقدار period کندل اخیر
ta.lowest(values, period)       // کمترین مقدار period کندل اخیر
ta.change(values, n)            // اختلاف با n کندل قبل
ta.rsi(values, period)          // آر‌اس‌آی ۰ تا ۱۰۰
ta.macd(values, fast, slow, signal)   // { macd, signal, histogram }
ta.atr(bars, period)            // میانگین دامنهٔ واقعی
ta.bollinger(values, period, mult)    // { upper, middle, lower }
ta.crossover(a, b)              // boolean[] : عبور a از b به بالا
ta.crossunder(a, b)             // boolean[] : عبور a از b به پایین
ta.indicator(id, input, params) // خط‌های یک اندیکاتور داخلی: ta.indicator('stochastic', bars, {kPeriod:14}).k
```

هر تابع آرایه‌ای هم‌طول ورودی برمی‌گرداند که تا قبل از آماده‌شدن مقدارش `null`/`undefined` است؛
برای رسم، `null` یعنی «خالی».

### بافر اندیکاتور دیگری از همین میز: `ta.custom(id, inputs)`

با همین تابع خط‌های اندیکاتور دیگری را که خودت یا قبلاً در همین میز نوشته‌ای می‌خوانی. `id` همان شناسهٔ آن اندیکاتور است و `inputs` هر ورودی‌ای که می‌خواهی عوض می‌کند (بقیه پیش‌فرض همان اندیکاتورند). نتیجه دو چیز دارد:

```js
const r = ta.custom('rsiPro', { period: 9 });
r.lines.k      // خط‌های آن اندیکاتور، با کلیدهایی که خودش در calculate داده
r.range        // [min, max] بازه‌اش، یا null اگر بازه‌ای اعلام نکرده
```

- آن اندیکاتور روی **همین کندل‌ها** و در **همین Worker** اجرا می‌شود؛ شکل‌هایش رسم نمی‌شوند.
- اگر آن اندیکاتور تایم‌فریم دیگری می‌خواند، همان تایم‌فریم باید در `timeframes` **خودِ تو** هم باشد.
- حلقه ممنوع است: اندیکاتوری که به خودش برگردد (مستقیم یا از چند اندیکاتور) خطا می‌دهد، و بیشتر از ۴ اندیکاتور در هم نمی‌توانند باشند.
- اندیکاتورهای داخلی اپ (RSI، مکدی و…) را با `ta.indicator` می‌خوانی؛ `ta.custom` فقط اندیکاتورهای خود میز است.
- `id` می‌تواند کلید کتابخانه (مثلاً `js:<uuid>`) یا همان `id` باشد که داخل کد آن اندیکاتور تعریف شده (مثلاً `hboxMTF`). اگر هیچ‌کدام نباشد، خطای `ta.custom: there is no indicator "<id>" in the library.` می‌گیری.
- اگر اندیکاتور مقصد `range` داشته باشد، مقیاس پنجرهٔ خودت (`scale`) روی همان `[min, max]` ثابت می‌شود، و `range` همان بازه را به اندیکاتورهایی که `ta.custom` می‌کنند هم می‌دهد.

---

### اشتراک بافر: بافرهای خودت را برای دیگران بگذار

هر کلیدی که `calculate` در خروجی‌اش برمی‌گرداند (به‌جز `drawings`) یک **بافر** است و هر اندیکاتور دیگری می‌تواند با `ta.custom('<id>')` آن را بخواند. این کار جداست از رسم‌شدن:

- کلیدی که در `plots` بیاید رسم هم می‌شود. کلیدی که در `plots` **نباشد** رسم نمی‌شود، ولی خواندنی است. برای بافر پنهان (مثلاً مقدار میانی) همین کافی است: آن را در خروجی بگذار و در `plots` نیاور.
- هر بافر آرایه‌ای به طول `bars.length` است، با `null` برای کندل‌های بی‌مقدار، و از اولین کندل هم‌تراز است (بخش ۹ را ببین).
- **کلید بافر یک قرارداد است:** اندیکاتورهایی که آن را می‌خوانند با همان نام صدایش می‌زنند. بعد از انتشار، اسم کلیدها را عوض نکن؛ اگر لازم شد، کلید تازه بساز و قدیمی را نگه دار.
- **ورودی‌هایی که روی بافر اثر دارند** (مثلاً `InpSmoother`) را خواننده با `ta.custom(id, { InpSmoother: 9 })` عوض می‌کند. پس ورودی‌هایی را که بافر را تغییر می‌دهند واضح نام بگذار و در سرِ فایل بنویس.
- **بازهٔ نوسان:** اگر بافرهایت یک اوسیلاتور با بازهٔ معلوم‌اند، `range: [min, max]` بگذار. خواننده همان بازه را می‌گیرد و می‌داند ۷۰ یعنی بالا. بازهٔ بی‌کران را ننویس.
- **id پایدار:** `id` همان نامی است که دیگران با آن صدایت می‌زنند؛ یکتا و ثابت نگهش دار.
- **سرِ فایل را بنویس:** یک بلوک کامنت که بگوید کدام کلید چیست، معنی‌اش چیست، و کدام ورودی‌ها روی آن اثر دارند. این بلوک همان «مستند اشتراک» اندیکاتور توست.

جزئیات خواندن بافر دیگران در `trade-ui/docs/CALLING-BUFFERS.md` است.

---

## ۵. خروجی `calculate`

```js
return {
  lineA: values,          // هر کلید = یک خط (آرایه‌ای به طول bars.length)
  lineB: values,
  drawings: [ … ],        // شکل‌ها (بخش ۸)
};
```

- هر مقدار: عدد، یا `null` / `undefined` / `NaN` برای «این کندل مقدار ندارد».
- برای `plots` از نوع `markers`، مقدار `true` یعنی «علامت بگذار» و `false`/`null` یعنی نگذار.
- `levels`: خطوط افقی مرجع. یا آرایهٔ عدد (`[30, 70]`) یا تابع:

```js
levels: ({ inputs }) => (inputs.showRange ? [inputs.ob, 0, inputs.os] : []),
```

- `levelLooks`: ظاهر هر خط مرجع:

```js
levelLooks: [ { price: 70, color: '#ef5350', lineStyle: 'dashed' }, { price: 30, color: '#26a69a' } ],
```
`lineStyle`: `'solid'` | `'dashed'` | `'dotted'` — `width` بین ۱ تا ۱۰.

---

## ۶-ب. هشدار (`alertConditions`)

هشدار روی نمودار فقط از دو راه ساخته می‌شود، و هر دو در کد اندیکاتور است (اپ تغییر نمی‌کند):

- **خط عددی**: هر `plot` که کلید داشته باشد، در فرم هشدار به‌عنوان یک خط دیده می‌شود (قیمت یا مقدار خط). پس بافری که باید هشدار داشته باشد، باید در `plots` باشد.
- **لحظه**: یک فیلد خروجی که `1` روی کندل‌های آن لحظه و `0` روی بقیه است، با `alertConditions` معرفی می‌شود. این فیلد رسم نمی‌شود و در فرم هشدار با عنوان خودش دیده می‌شود.

```js
alertConditions: [
  { key: 'buyFlag', title: 'خرید', message: 'سیگنال خرید' },
  { key: 'overFlag', title: 'اشباع خرید' },
],
// در calculate: buyFlag[i] = 1 روی کندل سیگنال، 0 روی بقیه
```

بافری که مقدارش قیمت یا رنگ است (مثلاً `over` یا `rising`) برای هشدار مستقیم کافی نیست؛ یک فلگ ۰/۱ کنارش بساز و آن را در `alertConditions` بیاور.

## ۶. نمودارها (`plots`)

```js
plots: [
  { key: 'fast', title: 'سریع', color: '#3b82f6', width: 2 },
  { key: 'hist', title: 'هیستوگرام', kind: 'histogram', color: '#22c55e' },
  { key: 'sig', title: 'سیگنال', kind: 'markers', shape: 'triangleUp', position: 'belowBar', color: '#f59e0b' },
]
```

| فیلد | توضیح |
|---|---|
| `key` | کلید خروجی `calculate` که این خط از آن کشیده می‌شود. |
| `title` | نام کوتاه خط در راهنما. |
| `color` | رنگ CSS (`'#3b82f6'`, `'rgba(…)'`, `'red'`…) یا شمارهٔ جای رنگ در پالت. |
| `width` | ضخامت خط (پیکسل). |
| `kind` | `'line'` (پیش‌فرض)، `'histogram'`, `'dots'`, `'step'`, `'markers'`, `'background'`, `'area'`, `'barColor'`, `'candles'`. |
| `shape` | برای `markers`: `dot` `triangleUp` `triangleDown` `arrowUp` `arrowDown` `square` `diamond` `cross` `xCross` `labelUp` `labelDown` |
| `position` | برای `markers`: `'value'` (روی مقدار)، `'aboveBar'`، `'belowBar'`، `'top'`، `'bottom'` |
| `size` | اندازهٔ علامت (۲ تا ۴۰ پیکسل). |
| `char` | برای `markers`: یک نویسه به‌جای شکل (مثلاً `'B'`). |
| `text` | برای `markers`: نوشتهٔ کنار علامت. |

نوع‌های ویژه:

- `background`: خطی رسم نمی‌کند؛ با آن، شکل‌های `behind: true` **پشت کندل‌ها** کشیده می‌شوند
  (برای جعبه‌ها و سایه‌ها لازم است). نمونه:
  `{ key: 'boxes', title: 'Boxes', kind: 'background', color: '#1e90ff' }`
- `barColor`: رنگ کندل‌ها؛ مقدار خط = رنگ‌گرفتن یا نه (عدد/بولین). دو خط `rising`/`falling` بساز.
- `candles`: کندل سفارشی (کلیدهای `open`/`high`/`low` با `candle: { open, high, low }`).
- `area`: پر کردن زیر خط.

`fills` سایهٔ بین دو خط است:

```js
fills: [ { between: ['upper', 'lower'], color: '#3b82f6', opacity: 0.08 } ],
```

---

## ۷. شکل‌ها (`drawings`)

هر شکل با زمان و قیمت جای‌گذاری می‌شود، پس با بارگذاری کندل‌های بیشتر جابه‌جا نمی‌شود:

```js
{ time: bars.time[i], value: 1.2345 }   // جای دقیق
{ bar: i, value: 1.2345 }               // یا با شمارهٔ کندل
```

### ۷.۱ خط (`line`)

```js
{
  kind: 'line',
  from: { time, value },
  to:   { time, value },
  color: '#ef5350',        // پیش‌فرض: اولین رنگ اندیکاتور
  width: 2,
  lineStyle: 'dashed',     // 'solid' | 'dashed' | 'dotted'
  extend: 'none',          // 'left' | 'right' | 'both' : ادامه تا لبهٔ پنجره
  behind: true,            // پشت کندل‌ها (نیاز به یک plot با kind: 'background')
}
```

### ۷.۲ جعبه (`box`)

```js
{
  kind: 'box',
  from: { time, value },   // یک گوشه (بالا-چپ)
  to:   { time, value },   // گوشهٔ روبه‌رو
  color: '#ffd700',        // خط دور؛ 'transparent' = بی‌خط
  fill: 'rgba(255,215,0,0.15)',
  width: 1, lineStyle: 'solid',
  extend: 'none',
  text: 'متن داخل جعبه',
  textColor: '#ffffff', textSize: 11,
  align: 'center',         // 'left' | 'center' | 'right'
  verticalAlign: 'middle', // 'top' | 'middle' | 'bottom'
  textWrap: true,
  behind: true,
}
```

### ۷.۳ برچسب (`label`)

```js
{
  kind: 'label',
  at: { time, value },
  text: 'خرید',
  position: 'above',   // 'above' | 'below' | 'left' | 'right' | 'center'
  style: 'bubble',     // 'bubble' (حباب) | 'text' (فقط نوشته)
  color: '#26a69a',    // رنگ حباب
  textColor: '#ffffff',
  size: 11, align: 'center',
  bold: false, italic: false,
}
```

### ۷.۴ چندضلعی (`polyline`)

```js
{ kind: 'polyline', points: [{ time, value }, …], color: '#a855f7', width: 1, fill: 'rgba(168,85,247,0.1)', curved: false, closed: false }
```

### ۷.۵ جدول (`table`)

جدولی که در گوشهٔ پنجره می‌نشیند و از راهنمای نمودار و جدول‌های دیگر کنار می‌رود.
برای «آمار» و «داشبورد» بهترین گزینه است.

```js
{
  kind: 'table',
  position: 'top-right',   // top|middle|bottom + left|center|right
  columns: 2,
  rows: 13,
  cells: [
    { column: 0, row: 0, text: 'آمار', columnSpan: 2, align: 'center', bold: true },
    { column: 0, row: 1, text: 'معامله‌ها', align: 'right' },
    { column: 1, row: 1, text: '42', align: 'left', textColor: '#26a69a', bold: true },
  ],
  background: '#0f1217e6',  // پس‌زمینهٔ کل جدول
  frameColor: '#2a303a', frameWidth: 1,
  borderColor: '#2a303a', borderWidth: 1,
}
```

هر خانه: `{ column, row, text, color (پس‌زمینهٔ خانه), textColor, size, align, verticalAlign, font: 'default'|'monospace', bold, italic, width (٪), height (٪), columnSpan, rowSpan }`.

**محدودیت‌ها:** حداکثر ۶۰۰۰ شکل در هر اجرا (شکل‌های اضافه دور ریخته می‌شوند)؛ شکلی که
زمانش پیش از اولین کندلِ بارگذاری‌شده باشد کشیده نمی‌شود.

---

## ۸. دکمه‌های کوچک روی نمودار (`buttons`)

```js
buttons: {
  show: 'showPanel',                       // کلید ورودی که همهٔ دکمه‌ها را نشان/پنهان می‌کند
  items: [
    { input: 'showM1', label: 'M1', colorInput: 'm1Color' },  // هر دکمه یک ورودی boolean را عوض می‌کند
    { input: 'showM5', label: 'M5', colorInput: 'm5Color' },
  ],
}
```

- `input` باید ورودی **boolean** باشد، وگرنه اندیکاتور بار نمی‌شود.
- `colorInput` نام ورودی رنگ است تا رنگ دکمه با آن هم‌رنگ شود.
- دکمه‌ها گوشهٔ بالا-چپ نمودار، زیر راهنما، می‌نشینند.

---

## ۹. قواعد، دام‌ها و کارایی

1. **هم‌ترازی:** مقدار هر خط باید به طول `bars.length` باشد و از اولین کندل شروع شود.
2. **بدون حالت بین اجراها:** هر بار `calculate` از صفر و روی همهٔ کندل‌ها صدا زده می‌شود. متغیر
   بیرونی نگه ندار (Worker ممکن است از نو راه‌اندازی شود).
3. **بدون نگاه به آینده:** هر تصمیم روی کندل `i` فقط از داده‌های `0..i` استفاده کند.
4. **زمان‌ها میلی‌ثانیه‌اند** (`bars.time`)، ولی پیام‌های متاتریدر ثانیه‌اند؛ اگر جایی ثانیه
   دیدی، ضرب در ۱۰۰۰ کن.
5. **پوینت:** برای تبدیل «پوینت» به قیمت از `chart.point` استفاده کن (`chart.point * 10` = ۱۰ پوینت).
   اگر `0` بود، یعنی هنوز معلوم نیست؛ همان ۰ را دست بگیر.
6. **رنگ‌ها رشتهٔ CSS‌اند**؛ `color: '#ff0000'`.
7. **کارایی:** `O(n)` یا `O(n·k)` بنویس، نه `O(n²)`. با ۱۵۰۰ کندل و یک تیک در ثانیه، حلقهٔ
   درونی سنگین بی‌درنگ دیده می‌شود. حلقه‌های تودرتو را با «پنجرهٔ لغزان» یا متغیر انباشته جایگزین کن.
8. **`console.log` گران است**؛ در حلقهٔ هزارتایی لاگ نگذار.
9. **برای رسم پشت کندل‌ها** (`behind: true`) باید یک `plot` با `kind: 'background'` داشته باشی.
10. **متن فارسی** در جدول/برچسب روی کانواس کشیده می‌شود؛ کوتاه بنویس و از ایموجی پرهیز کن.
11. **یک اندیکاتور، یک مسئولیت.** برای هر چیز جدا، اندیکاتور جدا بساز؛ کاربر می‌تواند چند تا را
    هم‌زمان روشن کند.
12. **خطاها:** خروجی `calculate` اگر شکل ناشناخته داشته باشد (`kind` نادرست) اجرا را با خطا
    متوقف می‌کند؛ `kind` را دقیقاً از فهرست بردار.

---

## ۱۰. نمونه‌های کامل

### الف) نوسانگر ساده در پنجرهٔ جدا

```js
defineIndicator({
  id: 'myRsiDev',
  name: 'انحراف آر‌اس‌آی',
  shortName: 'RSI Dev',
  placement: 'panel',
  inputs: {
    period: { default: 14, kind: 'int', min: 2, max: 200, label: 'دوره' },
    smooth: { default: 3, kind: 'int', min: 1, max: 50, label: 'هموارسازی' },
  },
  plots: [{ key: 'dev', title: 'انحراف', color: '#a855f7', width: 2 }],
  levels: [0],
  levelLooks: [{ price: 0, color: '#808080', lineStyle: 'dotted' }],
  calculate({ bars, inputs, ta }) {
    const rsi = ta.rsi(bars.close, inputs.period);
    const smooth = ta.ema(rsi, inputs.smooth);
    return { dev: rsi.map((v, i) => (v == null || smooth[i] == null ? null : v - smooth[i])) };
  },
});
```

### ب) روی قیمت: خطوط حمایت/مقاومت با برچسب

```js
defineIndicator({
  id: 'myRange',
  name: 'سقف و کف n کندل',
  shortName: 'Range',
  placement: 'overlay',
  inputs: { look: { default: 50, kind: 'int', min: 2, max: 500, label: 'تعداد کندل' } },
  plots: [{ key: 'top', title: 'سقف', color: '#ef5350' }, { key: 'bottom', title: 'کف', color: '#26a69a' }],
  calculate({ bars, inputs, ta }) {
    const top = ta.highest(bars.high, inputs.look);
    const bottom = ta.lowest(bars.low, inputs.look);
    return { top, bottom };
  },
});
```

### ج) چند تایم‌فریم (MTF)

```js
defineIndicator({
  id: 'myMtfTrend',
  name: 'روند تایم بالاتر',
  shortName: 'HTF',
  placement: 'overlay',
  timeframes: ['1h'],
  inputs: { period: { default: 50, kind: 'int', min: 1, max: 500, label: 'دوره' } },
  plots: [{ key: 'line', title: 'میانگین', color: '#f59e0b', width: 2 }],
  calculate({ bars, inputs, ta, mtf, chart }) {
    const hour = mtf['1h'];
    const ema = ta.ema(hour.close, inputs.period);
    // آخرین کندلِ یک‌ساعته‌ای که تا پایان هر کندلِ نمودار بسته شده است.
    const out = new Array(bars.length).fill(null);
    let at = -1;
    for (let i = 0; i < bars.length; i++) {
      while (at + 1 < hour.length && hour.time[at + 1] + chart.period < bars.time[i]) at++;
      if (at >= 0 && ema[at] != null) out[i] = ema[at];
    }
    return { line: out };
  },
});
```

### د) جدول آمار + شکل‌ها (خلاصهٔ اندیکاتور «سقف‌شکن جعبه»، در `trade-ui/docs/indicators/boxBreak.js`)

```js
calculate({ bars, inputs, chart }) {
  const n = bars.length;
  const drawings = [];
  let trades = 0, wins = 0, losses = 0;
  // … محاسبه …
  if (inputs.showStats) {
    drawings.push({
      kind: 'table', position: 'top-right', columns: 2, rows: 4,
      background: '#0f1217e6', frameColor: '#2a303a',
      cells: [
        { column: 0, row: 0, text: 'آمار', columnSpan: 2, align: 'center', bold: true },
        { column: 0, row: 1, text: 'معامله‌ها', align: 'right' },
        { column: 1, row: 1, text: String(trades), align: 'left', bold: true },
        { column: 0, row: 2, text: 'سودده', align: 'right' },
        { column: 1, row: 2, text: String(wins), align: 'left', textColor: '#26a69a' },
        { column: 0, row: 3, text: 'ضررده', align: 'right' },
        { column: 1, row: 3, text: String(losses), align: 'left', textColor: '#ef5350' },
      ],
    });
  }
  return { drawings };
}
```

### ه) خط چین از نقطهٔ ورود تا خروج

```js
drawings.push({
  kind: 'line',
  from: { time: bars.time[entryBar], value: entryPrice },
  to:   { time: bars.time[exitBar],  value: exitPrice },
  color: won ? '#26a69a' : '#ef5350',
  width: 2,
  lineStyle: 'dashed',
});
```

> نمونهٔ کامل: کد اندیکاتور **«سقف‌شکن جعبه (بک‌تست)»** در
> `trade-ui/docs/indicators/boxBreak.js` — سطوح، ورود، حد ضرر/سود، حجم نسبی، کال مارجین و جدول. (از اپ حذف شده؛ فقط برای مطالعه.)
> `msMTF.js` و `hboxMTF.js` در `trade-ui/docs/indicators/` دو نمونهٔ دیگرند (بازنویسی اندیکاتورهای متاتریدر).

---

## ۱۱. چک‌لیست پیش از تحویل کد

- [ ] `id` یکتاست و `name`/`shortName` دارد.
- [ ] بافرهای قابل اشتراک (کلیدهای خروجی) در سرِ فایل معنی شده‌اند و نام‌هایشان ثابت است.
- [ ] اگر اوسیلاتور با بازهٔ معلوم است، `range` تعریف شده است.
- [ ] `placement` درست است (`panel` برای نوسانگر، `overlay` برای چیزهایی که روی قیمت‌اند).
- [ ] هر ورودی `default` دارد و نوعش درست است.
- [ ] هر `plot.key` دقیقاً کلیدی است که `calculate` برمی‌گرداند.
- [ ] طول هر آرایهٔ خروجی `bars.length` است.
- [ ] تایم‌فریم اضافه در `timeframes` اعلام شده و از فهرست مجاز است.
- [ ] هیچ `fetch`/`document`/`window`/`localStorage` در کد نیست.
- [ ] هر `drawing.kind` از فهرست است و `from`/`to`/`at`/`points` زمان و قیمت معتبر دارند.
- [ ] کار سنگین نیست (بدون حلقهٔ تودرتوی اضافه).
- [ ] یک بار در ادیتور «ذخیره و اجرا» زده و بدون خطا روی نمودار آمده است.

---

## ۱۲. پرامپت آماده برای هوش مصنوعی

> تو یک برنامه‌نویس اندیکاتور برای «میز معاملهٔ MT5 Runner» هستی. با قواعد فایل
> `WRITING-INDICATORS.md` یک اندیکاتور جاوااسکریپتی بنویس که فقط `defineIndicator({...})`
> باشد و در Web Worker اجرا شود. خروجی را کامل و آمادهٔ چسباندن بده، بدون توضیح اضافه، با
> کامنت‌های فارسی کوتاه. ورودی‌های قابل تنظیم بگذار، خطاها را در نظر بگیر (آرایه‌های خالی،
> مقدارهای `null`، `chart.point === 0`) و از توابع `ta` استفاده کن. اگر شکل می‌کشی، `kind` را
> از فهرست مجاز بردار. در پایان یک بخش «چگونه تست کنم» بنویس.

</div>
