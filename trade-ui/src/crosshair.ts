import type { ChartWidget, ChartWidgetGrid } from '@tradecanvas/chart/widget';

/** لایهٔ انگشت‌گیرِ یک نمودار، و خطِ تمام‌قدی که روی اسیلاتورها هم دیده می‌شود. */
interface Host {
  layer: HTMLElement;
  line: HTMLElement;
  /** A press on the layer (or the long press that began it). */
  press(event: PointerEvent, fromHold: boolean): void;
}

/** Long press before the crosshair comes on, in ms. */
const HOLD_MS = 500;
/** Two taps this close in time (ms) and place (px) turn it on too. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 30;
/** A finger that moves more than this (px) is not a press: it pans the chart. */
const SLOP = 10;
/** A press shorter than this, that did not move, is a tap: it turns the crosshair off. */
const TAP_MS = 400;

/**
 * نشانگر آزاد (کرسر): با روشن‌شدن دکمه‌اش نمودار و اسیلاتورها سر جایشان می‌مانند — کندل تازه
 * تصویر را نمی‌کشد — و کشیدن انگشت روی هر نمودار یک نشانگر را جابه‌جا می‌کند؛ همان نشانگر روی
 * بقیهٔ نمودارها و روی اسیلاتورها هم دیده می‌شود. با خاموش‌شدن دکمه، نشانگر پاک می‌شود و نمودار
 * به حالت اول (دنبال‌کردن کندل زنده) برمی‌گردد.
 */
export class FreeCrosshair {
  private on = false;
  /** لایه و خطِ هر نمودار؛ فقط وقتی نشانگر روشن است دیده می‌شوند. */
  private readonly hosts = new Map<ChartWidget, Host>();
  /** شنوندهٔ هر نمودار برای رساندن زمانِ نشانگر به بقیه. */
  private readonly relays = new Map<ChartWidget, () => void>();
  /** The long-press listeners of each chart, taken off when the chart goes. */
  private readonly holds = new Map<ChartWidget, () => void>();
  /** When the last long press began: the device's own long-press menu is kept off then. */
  private heldAt = 0;

  constructor(private readonly charts: () => Iterable<ChartWidget>, private readonly changed: (on: boolean) => void = () => {}) {}

  get enabled(): boolean {
    return this.on;
  }

  /** نموداری تازه آمد: لایه‌اش ساخته می‌شود و نشانگر همان‌جا که هست، سر جایش می‌نشیند. */
  attach(widget: ChartWidget): void {
    this.host(widget);
    this.apply(widget, this.on);
    this.arm(widget);
  }

  /** نموداری برداشته شد. */
  detach(widget: ChartWidget): void {
    this.relays.get(widget)?.();
    this.relays.delete(widget);
    this.holds.get(widget)?.();
    this.holds.delete(widget);
    this.hosts.get(widget)?.layer.remove();
    this.hosts.delete(widget);
  }

  toggle(on = !this.on): boolean {
    if (on === this.on) return this.on;
    this.on = on;
    for (const widget of this.charts()) this.apply(widget, on);
    this.changed(on);
    return this.on;
  }

  /**
   * A long press on a chart turns the crosshair on, and the same press goes on to move it: the
   * finger's drag moves the line, and a short tap (no move) turns it off again.
   */
  private begin(widget: ChartWidget, event: PointerEvent): void {
    this.heldAt = Date.now();
    this.toggle(true);
    this.host(widget).press(event, true);
  }

  /** The long press on a chart: a finger held still for HOLD_MS, that does not move. */
  private arm(widget: ChartWidget): void {
    if (this.holds.has(widget)) return;
    const slot = widget.getSlot('chart');
    // The slot takes no touch of its own (pointer-events: none): the chart's container under it does, and the press
    // comes to it first (capture), so the chart's own handlers cannot keep the long press from it.
    const target = slot?.parentElement ?? null;
    if (!slot || !target) return;
    let held: { id: number; x: number; y: number; timer: number; event: PointerEvent } | null = null;
    /** The last short, still press: a second one soon after, on the same place, turns the crosshair on. */
    let lastTap: { time: number; x: number; y: number } | null = null;
    const cancel = () => {
      if (held) window.clearTimeout(held.timer);
      held = null;
    };
    const down = (event: PointerEvent) => {
      // With the crosshair on, the layer takes the press; this is only for when it is off.
      if (this.on || event.button !== 0) return;
      cancel();
      if (lastTap && Date.now() - lastTap.time < DOUBLE_MS && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= DOUBLE_PX) {
        lastTap = null;
        this.begin(widget, event);
        return;
      }
      const timer = window.setTimeout(() => {
        const start = held;
        held = null;
        if (start) this.begin(widget, start.event);
      }, HOLD_MS);
      held = { id: event.pointerId, x: event.clientX, y: event.clientY, timer, event };
    };
    const move = (event: PointerEvent) => {
      if (held && event.pointerId === held.id && Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLOP) cancel();
    };
    const up = (event: PointerEvent) => {
      if (!held || event.pointerId !== held.id) return;
      // Still and short of the hold: a tap, which may be the first of a double tap.
      if (event.type === 'pointerup') lastTap = { time: Date.now(), x: held.x, y: held.y };
      cancel();
    };
    // The device's own long-press menu would open over the crosshair: kept off for that press.
    const menu = (event: Event) => {
      if (this.on || Date.now() - this.heldAt < 1000) event.preventDefault();
    };
    target.addEventListener('pointerdown', down, true);
    target.addEventListener('pointermove', move, true);
    target.addEventListener('pointerup', up, true);
    target.addEventListener('pointercancel', up, true);
    target.addEventListener('contextmenu', menu, true);
    this.holds.set(widget, () => {
      cancel();
      target.removeEventListener('pointerdown', down, true);
      target.removeEventListener('pointermove', move, true);
      target.removeEventListener('pointerup', up, true);
      target.removeEventListener('pointercancel', up, true);
      target.removeEventListener('contextmenu', menu, true);
    });
  }

  /** لایهٔ انگشت‌گیر و خود نمودار را با حالت نشانگر هم‌سو می‌کند. */
  private apply(widget: ChartWidget, on: boolean): void {
    this.hold(widget, on);
    const { layer, line } = this.host(widget);
    layer.hidden = !on;
    layer.classList.toggle('on', on);
    if (!on) line.hidden = true;
  }

  /** یک نمودار را نگه می‌دارد (یا رهایش می‌کند) و نشانگرش را روشن (یا خاموش) می‌کند. */
  private hold(widget: ChartWidget, on: boolean): void {
    const chart = widget.getChart();
    // «+» کنار قیمت‌ها همراه نشانگر می‌آید.
    chart.setPriceAxisAddButton(on);
    chart.setCrosshairMode(on ? 'normal' : 'hidden');
    // با نشانگر روشن، کندل تازه تصویر را جابه‌جا نمی‌کند.
    chart.setAutoScroll(!on);
    // نشانگر پیش از اولین لمس جایی ندارد.
    chart.setCrosshairPosition(null);
    if (on) {
      if (!this.relays.has(widget)) this.relay(widget);
      return;
    }
    chart.setCrosshairTime(null);
    this.relays.get(widget)?.();
    this.relays.delete(widget);
  }

  /** زمان نشانگرِ این نمودار به بقیه رسانده می‌شود: خط عمودی همان‌جا روی همه دیده می‌شود. */
  private relay(widget: ChartWidget): void {
    const handler = ({ payload }: { payload: { time?: number; bar?: { time: number } } }) => {
      // کندلی که نشانگر روی آن است؛ از مرزهای داده بیرون، خط برداشته می‌شود.
      const time = payload.time ?? payload.bar?.time;
      for (const other of this.charts()) {
        if (other === widget) continue;
        other.getChart().setCrosshairTime(time ?? null);
      }
    };
    widget.getChart().on('crosshairMove', handler);
    this.relays.set(widget, () => widget.getChart().off('crosshairMove', handler));
  }

  /** لایهٔ انگشت‌گیر و خطِ تمام‌قدِ روی نمودار. */
  private host(widget: ChartWidget): Host {
    const kept = this.hosts.get(widget);
    if (kept) return kept;
    const chart = widget.getChart();
    const layer = document.createElement('div');
    layer.className = 'crosshair-layer';
    layer.hidden = true;
    const line = document.createElement('div');
    line.className = 'crosshair-line';
    line.hidden = true;
    layer.append(line);
    let dragging = false;

    /**
     * خودِ نمودار خط عمودی را فقط روی پنل قیمت می‌کشد؛ این خط از بالای پنل قیمت تا پایین
     * آخرین اسیلاتور می‌رود، تا نشانگر روی همهٔ پنل‌ها یک خط باشد.
     */
    const paint = (x: number, y: number) => {
      const plot = chart.getPlotRect();
      let bottom = plot.y + plot.height;
      for (const pane of chart.getIndicatorPanes()) bottom = Math.max(bottom, pane.rect.y + pane.rect.height);
      const at = Math.max(plot.x, Math.min(plot.x + plot.width, x));
      line.style.transform = `translateX(${Math.round(at)}px)`;
      line.style.top = `${Math.max(0, plot.y)}px`;
      line.style.height = `${Math.max(0, bottom - Math.max(0, plot.y))}px`;
      line.hidden = false;
      chart.setCrosshairPosition({ x, y });
    };
    const put = (event: PointerEvent) => {
      const box = layer.getBoundingClientRect();
      paint(event.clientX - box.left, event.clientY - box.top);
    };
    /** The press that is under way: a tap, if it is short and still, turns the crosshair off. */
    let tap: { x: number; y: number; time: number; fromHold: boolean; moved: boolean } | null = null;
    const press = (event: PointerEvent, fromHold: boolean) => {
      dragging = true;
      tap = { x: event.clientX, y: event.clientY, time: Date.now(), fromHold, moved: false };
      layer.setPointerCapture(event.pointerId);
      put(event);
      event.preventDefault();
    };
    layer.addEventListener('pointerdown', (event) => press(event, false));
    layer.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > SLOP) tap.moved = true;
      put(event);
    });
    const end = (event: PointerEvent) => {
      const quick = event.type === 'pointerup' && tap !== null && !tap.fromHold && !tap.moved && Date.now() - tap.time < TAP_MS;
      tap = null;
      dragging = false;
      if (layer.hasPointerCapture(event.pointerId)) layer.releasePointerCapture(event.pointerId);
      if (quick) this.toggle(false);
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
    widget.getSlot('chart')?.append(layer);
    const host = { layer, line, press };
    this.hosts.set(widget, host);
    return host;
  }
}

/**
 * همهٔ نمودارها را دقیقاً به کندل زنده (آخرین کندل) می‌برد. اگر نشانگر روشن باشد نمودار همان‌جا
 * می‌ماند (`freeze`)، وگرنه مثل اول دنبال کندل تازه راه می‌افتد.
 */
export function scrollToLive(grid: ChartWidgetGrid | null, freeze = false): void {
  for (const widget of grid?.getWidgets() ?? []) {
    const chart = widget.getChart();
    chart.scrollToEnd();
    chart.setAutoScroll(!freeze);
  }
}
