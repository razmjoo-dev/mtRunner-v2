<div dir="rtl">

# کلید امضای عمومی

`public-release.p12` کلید امضای **عمومیِ** این پروژه است: رمزش پنهان نیست و در همین فایل نوشته شده،
پس هر کسی که مخزن را کلون کند می‌تواند نسخهٔ release امضاشده و نصب‌شدنی بسازد — همان‌طور که
گیت‌هاب اکشن می‌سازد.

| چیست | مقدار |
| --- | --- |
| فایل | `signing/public-release.p12` |
| نوع | PKCS12 |
| نام کلید (alias) | `release` |
| رمز مخزن و رمز کلید | `mtrunner-public` |
| گواهی | `signing/public-release.crt` |
| اثر انگشت SHA-256 | `36:C5:F3:AB:9C:88:66:79:9C:5F:FB:F8:E6:57:CD:38:F6:B4:5E:3A:96:06:9E:2E:1C:2D:B6:55:9B:AA:8A:2C` |
| اعتبار گواهی | تا ۲۱۲۶ (۱۰۰ سال) |
| الگوریتم | RSA 2048، SHA-256 |

> چون رمز و کلید عمومی است، هر کسی می‌تواند با همین هویت APK امضا کند. این برای «نصب و آپدیت
> راحت» خوب است، برای «اثبات اینکه این APK از این مخزن آمده» نه. برای امضای خصوصی، پایین را ببینید.

## امضا با کلید خودتان

اگر کلید خصوصی خودتان را دارید، فقط کافی است این‌ها را ست کنید و کلید عمومی کنار می‌رود:

```bash
export MT5RUNNER_KEYSTORE_PATH=/path/to/my-release.p12
export MT5RUNNER_STORE_PASSWORD='…'
export MT5RUNNER_KEY_ALIAS=my-alias        # اگر ست نشود: release
```

روی گیت‌هاب هم همین کار با Secret ها انجام می‌شود (بخش «Build release APK» در
`.github/workflows/build.yml`):

| Secret | مقدار |
| --- | --- |
| `RELEASE_KEYSTORE_BASE64` | خروجی `base64 -w0 my-release.p12` |
| `RELEASE_KEYSTORE_PASSWORD` | رمز مخزن و کلید |
| `RELEASE_KEY_ALIAS` | نام کلید (اختیاری) |

اگر `RELEASE_KEYSTORE_BASE64` خالی باشد، همان کلید عمومی `signing/public-release.p12` امضا می‌کند.

## ساختن کلید عمومی از نو

اگر روزی این کلید را عوض کردید، نسخه‌هایی که با کلید قبلی امضا شده‌اند روی نسخه‌های تازه **نصب
نمی‌شوند** (خطای `INSTALL_FAILED_UPDATE_INCOMPATIBLE`) و کاربر باید یک‌بار اپ را حذف کند. برای
ساختن کلید تازه:

```bash
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 36500 \
  -subj "/O=mtRunner/CN=mtRunner public release" \
  -keyout key.pem -out signing/public-release.crt
openssl pkcs12 -export -name release -inkey key.pem \
  -in signing/public-release.crt -out signing/public-release.p12 \
  -passout pass:mtrunner-public
rm key.pem
```

## دیدن امضای یک APK

```bash
apksigner verify --print-certs app-release.apk
keytool -list -v -keystore signing/public-release.p12 -storetype PKCS12 \
  -storepass mtrunner-public -alias release
```

</div>
