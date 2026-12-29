type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

/** An element: `on…` props are listeners, `class` and the like are attributes. Text is always text. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'value') (el as HTMLInputElement).value = String(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  put(el, ...children);
  return el;
}

export function put(el: Element, ...children: Child[]): void {
  el.replaceChildren(...children.filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
}

/** Figures and Latin names inside Persian text keep their own direction. */
export const ltr = (text: string | number, cls = ''): HTMLElement => h('bdi', { dir: 'ltr', class: `n ${cls}` }, text);

/** A number as typed, with Persian or Arabic digits too; NaN when it is not one, null when empty. */
export function readNumber(text: string): number | null {
  // "1,234" is a thousand to some and one and a bit to others: a price is not guessed.
  if (/,\d{3}$/.test(text.trim())) return NaN;
  const plain = text
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٫,]/g, '.')
    .replace(/[\s٬]/g, '');
  if (!plain) return null;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN;
}

export const money = (value: number, digits = 2): string => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const tone = (value: number): string => (value > 0 ? 'up' : value < 0 ? 'down' : '');

/** Decimals of a volume step: 0.01 has two. */
export function decimals(step: number): number {
  for (let d = 0; d < 8; d++) if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-7) return d;
  return 8;
}

let toastTimer = 0;
export function toast(message: string, bad = false): void {
  const el = document.getElementById('toast')!;
  el.textContent = message;
  el.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.className = ''), bad ? 6000 : 3000);
}

export interface Sheet {
  body: HTMLElement;
  close(): void;
  readonly open: boolean;
}

const sheets: Pick<Sheet, 'close'>[] = [];

/** Something else the phone's back button closes, in its turn; gives what takes it off again. */
export function closing(close: () => void): () => void {
  const item = { close };
  sheets.push(item);
  return () => {
    const at = sheets.indexOf(item);
    if (at >= 0) sheets.splice(at, 1);
  };
}

/** A page that comes up from the bottom. `onClose` runs once, however it is closed. */
export function openSheet(title: string, onClose: () => void = () => {}, full = false): Sheet {
  const body = h('div', { class: 'sheet-body' });
  let open = true;
  const sheet: Sheet = {
    body,
    get open() {
      return open;
    },
    close() {
      if (!open) return;
      open = false;
      sheets.splice(sheets.indexOf(sheet), 1);
      back.remove();
      onClose();
    },
  };
  const back = h(
    'div',
    { class: `sheet-back${full ? ' full' : ''}`, onclick: (e: Event) => e.target === back && !full && sheet.close() },
    h('section', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('header', {}, h('h2', {}, title), h('button', { class: 'icon', 'aria-label': 'بستن', onclick: () => sheet.close() }, '✕')), body),
  );
  document.body.append(back);
  sheets.push(sheet);
  return sheet;
}

/** The phone's back button: closes the top sheet; false when there is none. */
export function closeTopSheet(): boolean {
  const top = sheets[sheets.length - 1];
  top?.close();
  return top !== undefined;
}

/** Asks before something that cannot be taken back. */
export function confirmSheet(title: string, text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    let yes = false;
    const sheet = openSheet(title, () => resolve(yes));
    put(sheet.body, h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'wide danger', onclick: () => ((yes = true), sheet.close()) }, action), h('button', { class: 'wide', onclick: () => sheet.close() }, 'انصراف')));
  });
}

/** Runs `job` once at a time from a button, and shows on the button that it runs. */
export async function busy(button: HTMLButtonElement, job: () => Promise<void>): Promise<void> {
  if (button.disabled) return;
  button.disabled = true;
  button.classList.add('busy');
  try {
    await job();
  } finally {
    button.disabled = false;
    button.classList.remove('busy');
  }
}
