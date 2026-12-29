import { BridgeError } from './native';

const PROBLEMS: Record<string, string> = {
  stopped: 'متاتریدر در حال اجرا نیست.',
  timeout: 'متاتریدر پاسخ نداد.',
  late: 'درخواست دیر به متاتریدر رسید و برای احتیاط اجرا نشد. دوباره امتحان کنید.',
  disabled: 'معامله در این حساب ممکن نیست.',
  symbol: 'این نماد در متاتریدر پیدا نشد.',
  volume: 'حجم با محدودیت‌های این نماد نمی‌خواند.',
  price: 'قیمت معتبر نیست یا هنوز قیمتی از این نماد نرسیده است.',
  gone: 'این معامله یا سفارش دیگر وجود ندارد.',
  partial: 'فقط بخشی از حجم بسته شد؛ معاملهٔ معکوس باز نشد.',
  reverse: 'معامله بسته شد ولی معاملهٔ معکوس باز نشد.',
  history: 'تاریخچهٔ قیمت هنوز آماده نیست؛ چند لحظه بعد دوباره امتحان کنید.',
  timeframe: 'این تایم‌فریم پشتیبانی نمی‌شود.',
  // Trade server answers, by their MetaTrader numbers.
  10004: 'قیمت عوض شد؛ دوباره امتحان کنید.',
  10006: 'بروکر درخواست را رد کرد.',
  10007: 'درخواست لغو شد.',
  10012: 'بروکر در زمان مقرر پاسخ نداد. فهرست معامله‌ها را بررسی کنید.',
  10013: 'درخواست نامعتبر است.',
  10014: 'حجم نامعتبر است.',
  10015: 'قیمت نامعتبر است.',
  10016: 'حد ضرر یا حد سود نامعتبر است (سمت اشتباه یا خیلی نزدیک به قیمت).',
  10017: 'معاملهٔ این نماد یا حساب غیرفعال است.',
  10018: 'بازار بسته است.',
  10019: 'موجودی کافی نیست.',
  10020: 'قیمت عوض شد؛ دوباره امتحان کنید.',
  10021: 'فعلاً قیمتی برای این نماد وجود ندارد.',
  10024: 'تعداد درخواست‌ها زیاد است؛ کمی صبر کنید.',
  10026: 'بروکر معاملهٔ خودکار را غیرفعال کرده است.',
  10027: 'معاملهٔ خودکار در متاتریدر خاموش است.',
  10029: 'سفارش یا معامله قفل شده؛ قیمت به آن خیلی نزدیک است.',
  10031: 'ارتباط با سرور معاملات قطع است.',
  10033: 'تعداد سفارش‌های در انتظار به سقف رسیده است.',
  10034: 'حجم این نماد به سقف مجاز رسیده است.',
};

/** What went wrong, in Persian, with MetaTrader's own words after it when they say more. */
export function explain(error: unknown): string {
  if (!(error instanceof BridgeError)) return error instanceof Error ? error.message : String(error);
  const known = PROBLEMS[error.code];
  if (!known) return error.message;
  return ['stopped', 'timeout', 'late', 'gone'].includes(error.code) ? known : `${known}\n${error.message}`;
}

/** The same for a trade: with no answer it is not known whether it was done. */
export const explainTrade = (error: unknown): string =>
  error instanceof BridgeError && error.code === 'timeout' ? 'پاسخی از متاتریدر نرسید و معلوم نیست درخواست اجرا شده یا نه. پیش از تکرار، فهرست معامله‌ها را بررسی کنید.' : explain(error);

export const SIDES = { buy: 'خرید', sell: 'فروش' } as const;
export const KINDS = { market: 'بازار', limit: 'لیمیت', stop: 'استاپ', stopLimit: 'استاپ‌لیمیت' } as const;
