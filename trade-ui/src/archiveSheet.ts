import * as archive from './archive';
import { SAVED_TIMEFRAMES } from './archive';
import { confirmSheet, h, openSheet, put, toast } from './dom';
import { type Market } from './market';

const DAY_TEXT = (time: number): string => new Date(time).toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * The data kept on the phone: save N trading days of a symbol's timeframe, update it, delete it.
 * Saving and updating read MetaTrader, so they need it connected; the rest works with none.
 */
export function openArchive(market: Market): void {
  const sheet = openSheet('داده‌های ذخیره‌شده');
  const online = () => market.running && market.live?.connected === true;

  const symbol = h('select', { 'aria-label': 'نماد' });
  const days = h('input', { type: 'number', min: '1', max: '400', inputmode: 'numeric', value: '30', 'aria-label': 'تعداد روز معاملاتی' });
  const note = h('p', { class: 'note' });
  const saveButton = h('button', { class: 'wide main', type: 'button' }, 'ذخیرهٔ داده');
  const list = h('div', { class: 'list' });
  const usage = h('p', { class: 'note', dir: 'ltr' });

  const fillSymbols = async () => {
    const rows = online() ? market.symbols : await archive.symbols();
    const names = rows.map((row) => row.name);
    put(symbol, ...names.map((name) => h('option', { value: name }, name)));
  };

  const say = (text: string, bad = false) => {
    note.className = bad ? 'note bad' : 'note';
    note.textContent = text;
  };

  const draw = async () => {
    const [infos, storage] = await Promise.all([archive.list(), archive.storage()]);
    usage.textContent = storage.quota > 0 ? `فضای استفاده‌شده: ${(storage.used / 1048576).toFixed(1)} مگابایت از ${Math.round(storage.quota / 1048576)} مگابایت` : '';
    const isOnline = online();
    put(
      list,
      ...(infos.length === 0 ? [h('p', { class: 'note' }, 'هنوز داده‌ای ذخیره نشده است.')] : []),
      ...infos.map((info) =>
        h(
          'div',
          { class: 'item' },
          h(
            'div',
            { class: 'grow' },
            h('bdi', { class: 'strong', dir: 'ltr' }, `${info.symbol} · ${info.timeframe}`),
            h('small', {}, `${info.days} روز معاملاتی از ${info.wanted} خواسته‌شده · ${info.bars.toLocaleString('en-US')} کندل`),
            h('small', { dir: 'ltr' }, `${DAY_TEXT(info.from)} تا ${DAY_TEXT(info.to)} · ذخیره: ${DAY_TEXT(info.savedAt)}`),
          ),
          h('button', { onclick: () => void update(info.key), disabled: !isOnline, title: isOnline ? '' : 'برای به‌روزرسانی، متاتریدر باید وصل باشد' }, 'به‌روزرسانی'),
          h(
            'button',
            { class: 'danger', onclick: () => void remove(info.key, info.symbol, info.timeframe) },
            'حذف',
          ),
        ),
      ),
    );
  };

  const update = async (key: string) => {
    if (!online()) return say('برای به‌روزرسانی، متاتریدر باید وصل باشد.', true);
    try {
      say('در حال به‌روزرسانی…');
      const added = await archive.update(market, key, (text) => say(text));
      say(`${added} کندل تازه اضافه شد.`);
      await draw();
    } catch (error) {
      say(error instanceof Error ? error.message : String(error), true);
    }
  };

  const remove = async (key: string, name: string, frame: string) => {
    const yes = await confirmSheet('حذف داده', `داده‌های ${name} · ${frame} از روی این دستگاه پاک شود؟ این کار برنمی‌گردد.`, 'حذف');
    if (!yes) return;
    await archive.remove(key);
    toast('حذف شد.');
    await draw();
  };

  saveButton.onclick = async () => {
    if (!online()) return say('برای ذخیرهٔ داده، متاتریدر باید وصل باشد. در حالت آفلاین فقط خواندن ممکن است.', true);
    const wanted = Math.floor(Number(days.value));
    if (!symbol.value) return say('نماد را انتخاب کنید.', true);
    if (!(wanted >= 1 && wanted <= 400)) return say('تعداد روز باید بین ۱ و ۴۰۰ باشد.', true);
    saveButton.disabled = true;
    // Every timeframe kept on the phone is saved, each for the same number of trading days. One that fails does not stop the others.
    const done: string[] = [];
    const failed: string[] = [];
    try {
      for (const frame of SAVED_TIMEFRAMES) {
        try {
          say(`${frame}: در حال خواندن از متاتریدر…`);
          const count = await archive.save(market, symbol.value, frame, wanted, (text) => say(`${frame} · ${text}`));
          done.push(`${frame} (${count.toLocaleString('en-US')} کندل)`);
        } catch (error) {
          failed.push(`${frame}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      say(failed.length === 0 ? `ذخیره شد: ${done.join('، ')}.` : `ذخیره شد: ${done.join('، ') || '—'}. ناموفق: ${failed.join(' | ')}`, failed.length > 0);
      toast(failed.length === 0 ? 'داده ذخیره شد.' : 'بعضی تایم‌فریم‌ها ذخیره نشدند.', failed.length > 0);
      await draw();
    } finally {
      saveButton.disabled = false;
    }
  };

  put(
    sheet.body,
    usage,
    h('h3', {}, 'ذخیرهٔ داده جدید'),
    h('p', { class: 'note' }, `تعداد روز معاملاتی را بنویسید؛ برای همهٔ تایم‌فریم‌های ${SAVED_TIMEFRAMES.join('، ')} همان تعداد روز از آخرین کندل به عقب خوانده و ذخیره می‌شود.`),
    h('label', { class: 'field' }, h('span', {}, 'نماد'), symbol),
    h('label', { class: 'field' }, h('span', {}, 'تعداد روز معاملاتی'), days),
    note,
    saveButton,
    h('h3', {}, 'داده‌های ذخیره‌شده'),
    list,
  );
  void fillSymbols();
  void draw();
}
