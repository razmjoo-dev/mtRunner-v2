import type { Market } from './market';
import { native } from './native';
import { h, ltr, put } from './dom';
import { openArchive } from './archiveSheet';

/** MetaTrader says nothing when it does not know a server; after this long the page does. */
const LOGIN_LIMIT_MS = 120_000;

const START_PROBLEMS: Record<string, string> = {
  no_terminal: 'متاتریدر ۵ نصب نیست. اول آن را از صفحهٔ برنامه‌ها نصب کنید.',
  start_failed: 'متاتریدر در پس‌زمینه اجرا نشد.',
  no_answer: 'متاتریدر اجرا شد ولی اکسپرت پل پاسخ نداد.',
  busy: 'پوشهٔ ویندوز الان در اختیار برنامهٔ دیگری است. آن را ببندید و دوباره امتحان کنید.',
  exited: 'متاتریدر بسته شد.',
};

/** The screen before the chart: which MetaTrader, which account, and how the connection goes. */
export class ConnectScreen {
  readonly el = h('main', { class: 'connect' });
  private readonly progress = h('div', { class: 'progress' });
  private readonly form: HTMLFormElement;
  private readonly terminal = h('select', {});
  private readonly login = h('input', { type: 'text', inputmode: 'numeric', dir: 'ltr', autocomplete: 'off' });
  private readonly password = h('input', { type: 'password', dir: 'ltr', autocomplete: 'off', placeholder: '••••••' });
  private readonly server = h('input', { type: 'text', dir: 'ltr', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Broker-Server' });
  private readonly wrong = h('p', { class: 'note bad' });
  private readonly extra: HTMLElement;
  private since = 0;
  private filled = false;

  /** Opens the chart with the data kept on the phone: no MetaTrader, no native bridge. */
  constructor(private readonly market: Market, private readonly onOffline: () => void) {
    const field = (label: string, input: HTMLElement) => h('label', { class: 'field' }, h('span', {}, label), input);
    this.form = h(
      'form',
      { onsubmit: (e: Event) => (e.preventDefault(), this.submit()) },
      field('متاتریدر', this.terminal),
      field('شمارهٔ حساب', this.login),
      field('رمز عبور', this.password),
      field('سرور', this.server),
      h('p', { class: 'note' }, 'نام سرور را دقیقاً همان‌طور که بروکر داده بنویسید. اگر قبلاً از همین صفحه با این حساب وارد شده‌اید، رمز را می‌توانید خالی بگذارید.'),
      this.wrong,
      h('button', { class: 'wide main', type: 'submit' }, 'اتصال'),
    );
    this.extra = h(
      'div',
      {},
      h('button', { class: 'wide main', type: 'button', onclick: () => this.onOffline() }, 'ورود آفلاین (بدون متاتریدر)'),
      h('p', { class: 'note' }, 'با داده‌های ذخیره‌شده روی دستگاه کار می‌کند؛ متاتریدر و پل آن لازم نیست.'),
      h('button', { class: 'wide', type: 'button', onclick: () => openArchive(market) }, 'داده‌های ذخیره‌شده (ذخیره، به‌روزرسانی، حذف)'),
    );
    put(this.el, h('h1', {}, 'معامله با متاتریدر ۵'), h('p', { class: 'note' }, 'متاتریدر در پس‌زمینه اجرا می‌شود و دیده نمی‌شود.'), this.form, this.extra, this.progress, h('button', { class: 'wide', onclick: () => native.openPrograms() }, 'برنامه‌ها و نصب متاتریدر'));
    market.subscribe(() => this.draw());
    setInterval(() => this.draw(), 1000);
    this.draw();
  }

  private submit(): void {
    const digits = this.login.value.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).trim();
    const server = this.server.value.trim();
    if (!this.terminal.value) return this.say(START_PROBLEMS.no_terminal);
    if (!/^\d{1,18}$/.test(digits)) return this.say('شمارهٔ حساب فقط از رقم تشکیل می‌شود.');
    if (!server) return this.say('نام سرور را بنویسید.');
    this.say('');
    this.since = Date.now();
    native.connect({ terminal: this.terminal.value, login: digits, password: this.password.value, server });
    this.password.value = '';
  }

  private say(text: string): void {
    this.wrong.textContent = text;
  }

  private draw(): void {
    const { state, live } = this.market;
    if (!this.filled && state.terminals.length > 0) {
      this.filled = true;
      put(this.terminal, ...state.terminals.map((t) => h('option', { value: t.key }, t.name)));
      this.terminal.value = state.terminal || state.terminals[0].key;
      this.login.value = state.login;
      this.server.value = state.server;
    }
    const idle = state.phase === 'stopped';
    this.form.hidden = !idle;
    this.extra.hidden = !idle;
    this.progress.hidden = idle;
    if (idle) {
      this.since = 0;
      if (state.problem) this.say(START_PROBLEMS[state.problem] ?? state.problem);
      else if (state.terminals.length === 0) this.say(START_PROBLEMS.no_terminal);
      return;
    }
    if (!this.since) this.since = Date.now();
    const seconds = Math.round((Date.now() - this.since) / 1000);
    const refused = state.journal.find((line) => /authorization .*failed|invalid account/i.test(line));
    const step = state.phase === 'starting' || !live ? 'متاتریدر در پس‌زمینه بالا می‌آید…' : live.connected ? 'نمادها خوانده می‌شوند…' : 'ورود به حساب…';
    put(
      this.progress,
      h('div', { class: 'spinner' }),
      h('p', {}, step, ' ', ltr(`${seconds}s`)),
      refused && h('p', { class: 'note bad' }, 'سرور ورود را نپذیرفت. شمارهٔ حساب، رمز و سرور را بررسی کنید.'),
      !refused && seconds * 1000 > LOGIN_LIMIT_MS && h('p', { class: 'note bad' }, 'هنوز وصل نشده است. اینترنت و نام سرور را بررسی کنید؛ متاتریدر سروری را که نمی‌شناسد بی‌صدا رها می‌کند. در این حالت یا نسخهٔ متاتریدرِ خود بروکر را نصب کنید، یا یک بار متاتریدر را از صفحهٔ برنامه‌ها باز کنید و بروکر را در «Open an Account» جست‌وجو کنید.'),
      state.journal.length > 0 && h('div', { class: 'console', dir: 'ltr' }, ...state.journal.slice(-6).map((line) => h('div', {}, line))),
      h('button', { class: 'wide', onclick: () => native.stop() }, 'توقف و ویرایش'),
    );
  }
}
