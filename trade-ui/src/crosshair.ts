import type { ChartWidget, ChartWidgetGrid } from '@tradecanvas/chart/widget';

/** لایهٔ انگشت‌گیرِ یک نمودار، و خطِ تمام‌قدی که روی اسیلاتورها هم دیده می‌شود. */
interface Host {
  layer: HTMLElement;
  line: HTMLElement;
}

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

  constructor(private readonly charts: () => Iterable<ChartWidget>) {}

  get enabled(): boolean {
    return this.on;
  }

  /** نموداری تازه آمد: لایه‌اش ساخته می‌شود و نشانگر همان‌جا که هست، سر جایش می‌نشیند. */
  attach(widget: ChartWidget): void {
    this.host(widget);
    this.apply(widget, this.on);
  }

  /** نموداری برداشته شد. */
  detach(widget: ChartWidget): void {
    this.relays.get(widget)?.();
    this.relays.delete(widget);
    this.hosts.get(widget)?.layer.remove();
    this.hosts.delete(widget);
  }

  toggle(on = !this.on): boolean {
    if (on === this.on) return this.on;
    this.on = on;
    for (const widget of this.charts()) this.apply(widget, on);
    return this.on;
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
    layer.addEventListener('pointerdown', (event) => {
      dragging = true;
      layer.setPointerCapture(event.pointerId);
      put(event);
      event.preventDefault();
    });
    layer.addEventListener('pointermove', (event) => {
      if (dragging) put(event);
    });
    const end = (event: PointerEvent) => {
      dragging = false;
      if (layer.hasPointerCapture(event.pointerId)) layer.releasePointerCapture(event.pointerId);
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
    widget.getSlot('chart')?.append(layer);
    const host = { layer, line };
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
