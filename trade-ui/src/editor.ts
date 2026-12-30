import { basicSetup, EditorView } from 'codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { busy, confirmSheet, h, openSheet, put, toast } from './dom';
import { TEMPLATE, type Library } from './library';
import type { IndicatorProblem } from './indicators/plugin';

const problemText = (p: IndicatorProblem): string => (p.line ? `خط ${p.line}: ${p.message}` : p.message);

export function openIndicatorsSheet(library: Library): void {
  const list = h('div', { class: 'list' });
  const before = library.onChange;
  const sheet = openSheet('اندیکاتورهای جاوااسکریپت', () => (library.onChange = before));
  const draw = () =>
    put(
      list,
      ...library.scripts.map((script) => {
        const problem = library.problems.get(script.id);
        const on = library.onChart(script.id).length > 0;
        return h(
          'div',
          { class: 'item' },
          h('button', { class: 'item-main', onclick: () => openEditor(library, script.id) }, h('span', { class: 'grow' }, h('bdi', { class: 'strong' }, script.name), problem ? h('small', { class: 'bad' }, h('bdi', {}, problemText(problem))) : h('small', {}, script.builtIn ? 'همراه اپ' : 'ساختهٔ شما'))),
          h('button', { class: `switch${on ? ' on' : ''}`, role: 'switch', 'aria-checked': String(on), 'aria-label': `نمایش ${script.name}`, onclick: () => library.toggle(script.id) }),
        );
      }),
    );
  library.onChange = () => {
    before();
    draw();
  };
  put(sheet.body, list, h('button', { class: 'wide main', onclick: () => openEditor(library, `js:${crypto.randomUUID()}`) }, '+ اندیکاتور تازه'), h('p', { class: 'note' }, 'برای ویرایش کد، روی نام اندیکاتور بزنید. ورودی‌ها و رنگ‌ها از نام اندیکاتور روی نمودار تنظیم می‌شوند.'));
  draw();
}

/** A draft from the assistant: opens the editor with its code. Nothing runs until the user taps «ذخیره و اجرا». */
export function openDraftEditor(library: Library, code: string): void {
  openEditor(library, `js:${crypto.randomUUID()}`, code);
}

function openEditor(library: Library, id: string, initial?: string): void {
  const script = library.get(id);
  const output = h('div', { class: 'console', dir: 'ltr' });
  const host = h('div', { class: 'code', dir: 'ltr' });
  const log = (text: string, cls = '') => {
    output.append(h('div', { class: cls }, text));
    while (output.childElementCount > 200) output.firstElementChild!.remove();
    output.scrollTop = output.scrollHeight;
  };
  let saved = script?.code ?? TEMPLATE;
  const sheet = openSheet(script?.name ?? 'اندیکاتور تازه', () => {
    library.watch(id, null);
    // Closed with changes that were not run: they are kept, and run the next time.
    const code = view.state.doc.toString();
    if (code !== saved) {
      library.keep(id, code);
      toast('کد ذخیره شد؛ با «ذخیره و اجرا» روی نمودار می‌آید.');
    }
    view.destroy();
  }, true);
  const view = new EditorView({ doc: initial ?? saved, extensions: [basicSetup, javascript(), oneDark], parent: host });
  let ran = false;
  library.watch(id, {
    onLog: (level, text) => log(text, level === 'info' ? '' : level),
    onProblem: (problem) => log(problemText(problem), 'error'),
    onRun: (ms) => {
      if (!ran) log(`OK · ${ms.toFixed(0)} ms`, 'ok');
      ran = true;
    },
  });
  const show = (problem: IndicatorProblem) => {
    log(problemText(problem), 'error');
    if (!problem.line || problem.line > view.state.doc.lines) return;
    const line = view.state.doc.line(problem.line);
    view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
  };
  const run = h('button', {
    class: 'main',
    onclick: () => busy(run, async () => {
      put(output);
      ran = false;
      const code = view.state.doc.toString();
      try {
        await library.apply(id, code, true);
        saved = code;
        toast('اندیکاتور روی نمودار است.');
      } catch (problem) {
        show(problem as IndicatorProblem);
      }
    }),
  }, 'ذخیره و اجرا');
  const original = library.original(id);
  const other = original !== undefined
    ? h('button', { onclick: () => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: original } }) }, 'بازگشت به نسخهٔ اصلی')
    : script && h('button', {
        class: 'danger',
        onclick: async () => {
          if (!(await confirmSheet('حذف اندیکاتور', `کد «${script.name}» پاک می‌شود و برنمی‌گردد.`, 'حذف'))) return;
          saved = view.state.doc.toString();
          sheet.close();
          library.remove(id);
        },
      }, 'حذف');
  sheet.body.classList.add('editor');
  put(sheet.body, h('div', { class: 'row' }, run, other), host, output);
  const problem = library.problems.get(id);
  if (problem) show(problem);
}
