import type { Chart } from '@tradecanvas/chart';
import type { ChartWidgetGrid } from '@tradecanvas/chart/widget';
import { native } from './native';

/** What the picture shows of the indicators: the lines and the names in the legend. */
export interface PictureOptions {
  indicators: boolean;
  names: boolean;
}

/**
 * The charts on the screen as one picture, saved in the phone's pictures. The indicators are left out while
 * the picture is made when asked, and the names with the legend: both come back as they were right after.
 * Returns where the file went, or '' when it could not be saved.
 */
export function savePicture(grid: ChartWidgetGrid, options: PictureOptions): string {
  const charts = grid.getWidgets().map((widget) => widget.getChart());
  const hidden: { chart: Chart; ids: string[] }[] = [];
  let data: string | null = null;
  try {
    for (const chart of charts) {
      if (!options.indicators) {
        const ids = chart.getActiveIndicators().map((active) => active.instanceId);
        if (ids.length > 0) {
          chart.setIndicatorsVisible(ids, false);
          hidden.push({ chart, ids });
        }
      }
      if (!options.names) chart.setLegend({ visible: false });
    }
    data = grid.screenshotDataURL({ type: 'png' });
  } finally {
    for (const { chart, ids } of hidden) chart.setIndicatorsVisible(ids, true);
    if (!options.names) for (const chart of charts) chart.setLegend({ visible: true });
  }
  if (!data) return '';
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  return native.saveImage(`mt5-chart-${stamp}.png`, data);
}
