<div dir="rtl">

# MT5 Runner

اجرای نسخهٔ ویندوزی متاتریدر ۵ روی اندروید با Proton 11 (arm64ec) و FEXCore.
فورکی از [Winlator-Ludashi](https://github.com/StevenMXZ/Winlator-Ludashi) (مجوز GPLv3)؛ بخش‌های بازی و فروشگاه حذف شده و صفحهٔ «برنامه‌های نصب‌شده» اضافه شده است.

## کد اضافه‌شده

همه در `app/src/main/java/com/winlator/cmod/mt5/`:

| فایل | کار |
|---|---|
| `Mt5HomeActivity.kt` و `Mt5HomeScreen.kt` | صفحهٔ اصلی: آیکون‌ها، مسیرها، انتخاب فایل نصب |
| `InstalledPrograms.kt` و `ShellLink.kt` | پیدا کردن برنامه‌های نصب‌شده از میان‌برهای ویندوز و Program Files |
| `InstallerFile.kt` | بررسی و کپی فایل نصب |
| `LaunchEntry.kt` | فایل اجرای هر برنامه |
| `Mt5Runtime.kt` | ساخت محیط ویندوز و تنظیمات مخصوص متاتریدر |
| `TradeActivity.kt` | میز معامله: WebView با صفحهٔ `assets/trade` |
| `HiddenTerminal.kt` | اجرای متاتریدر بدون پنجره (درایور نمایش `null` در Wine) و وصل کردن آن به صفحه |
| `BridgeFiles.kt` | فایل‌های بین برنامه و اکسپرت، تنظیم شروع و گزارش متاتریدر |

## میز معامله

- `trade-ui/`: رابط معامله (TypeScript) روی [TradeCanvas](https://github.com/bonguynvan/tradecanvas) (مجوز MIT). ساخت: `npm ci && npm run build`، بعد محتوای `dist` در `app/src/main/assets/trade` کپی شود.
- `trade-ui/src/indicators/`: اندیکاتورهای `msMTF.js` و `hboxMTF.js`، بازنویسی اندیکاتورهای متاتریدر. `npm test` هر دو را با خروجی خود متاتریدر مقایسه می‌کند.
- `trade-ui/src/bar.ts` نوار بالا، `panel.ts` پنل معامله، `clock.ts` تبدیل ساعت بروکر به زمان واقعی (نمایش به وقت ایران).
- `trade-ui/vite.config.ts` هنگام ساخت، برچسب معامله‌ها را در TradeCanvas به سمت چپ خط می‌برد؛ با عوض شدن نسخهٔ TradeCanvas، ساخت با پیام روشن متوقف می‌شود تا دوباره بررسی شود.
- `trade-ui/test/`: اجرای صفحه روی یک متاتریدر پنهان واقعی، بدون گوشی (`bridge-server.mjs` و `e2e.mjs`). `DumpBox.mq5` و `HboxProbe.mq5` خروجی مرجع HboxMTF را از متاتریدر می‌گیرند.

### نوشتن اندیکاتور

`calculate` علاوه بر خط‌ها می‌تواند `drawings` برگرداند: شکل‌های `box`، `line`، `label` و `polyline` که جایشان با `{ time, value }` مشخص می‌شود. شکل با `behind: true` پشت کندل‌ها کشیده می‌شود، به شرطی که اندیکاتور یک plot از نوع `background` داشته باشد. `buttons: { show, items: [{ input, label, colorInput }] }` دکمه‌های کوچکی بالای نمودار می‌گذارد که ورودی‌های روشن/خاموش اندیکاتور را عوض می‌کنند. `chart.point` کوچک‌ترین گام قیمت نماد است. نمونه: `hboxMTF.js`.

- `app/src/main/assets/mt5bridge/`: اکسپرت `PhoneBridge` (سورس و نسخهٔ کامپایل‌شده) و نماد `BRIDGE` که نمودار اکسپرت روی آن باز می‌شود. بعد از تغییر `.mq5` باید در MetaEditor دوباره کامپایل شود.

## ساخت

JDK 17 و Android SDK 35 لازم است. فایل‌های بزرگ Proton و imagefs هنگام ساخت خودکار دانلود می‌شوند.

</div>

```
./gradlew :app:assembleDebug
```

<div dir="rtl">

برای نسخهٔ release متغیرهای `LUDASHI_KEYSTORE_PATH` و `LUDASHI_STORE_PASSWORD` را تنظیم کنید.
کتابخانه‌های native آماده در `app/src/main/jniLibs` از انتشار رسمی v5-0-h آمده‌اند؛ برای ساخت دوباره از سورس، `-PbuildNative=true` را اضافه کنید.

</div>
