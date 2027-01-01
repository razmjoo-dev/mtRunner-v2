/** The bar's own icons, 20 by 20, drawn in the text's colour. */
const PATHS = {
  crosshair: 'M10 2v16M2 10h16',
  layout: 'M3 3h6v14H3zM11 3h6v6h-6zM11 11h6v6h-6z',
  indicators: 'M2 14l4-6 4 4 4-8 4 5',
  code: 'M7 6l-4 4 4 4M13 6l4 4-4 4',
  candles: 'M6 2v3M6 13v4M4 5h4v8H4zM14 4v3M14 14v3M12 7h4v7h-4z',
  compare: 'M3 13l4-5 4 3 6-7M3 17l5-2 4 1 5-4',
  draw: 'M3 17l1-4 9-9 3 3-9 9zM11 6l3 3',
  undo: 'M7 4L3 8l4 4M3 8h9a4 4 0 0 1 0 8H8',
  redo: 'M13 4l4 4-4 4M17 8H8a4 4 0 0 0 0 8h4',
  bell: 'M5 13V9a5 5 0 0 1 10 0v4l1.500 2h-13zM8.500 17.500h3',
  layers: 'M10 3l7 4-7 4-7-4zM3 11l7 4 7-4',
  replay: 'M6 4l10 6-10 6z',
  camera: 'M3 6h3l1.500-2h5L14 6h3v10H3zM10 13.500a2.700 2.700 0 1 0 0-5.400 2.700 2.700 0 0 0 0 5.400z',
  settings: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4',
  trade: 'M6 16V4M3 7l3-3 3 3M14 4v12M11 13l3 3 3-3',
  live: 'M5 4.500l6 5.500-6 5.500M14 4v12',
  wallet: 'M3 6h14v10H3zM3 6l10-3 4 3M13 11h2',
  down: 'M5 8l5 5 5-5',
  up: 'M5 12l5-5 5 5',
  // A pending order: a level with an arrow into it (the chart's order line).
  pending: 'M3 10h9M9 6l4 4-4 4M15 4v12',
  check: 'M4 10.5l4 4 8-9',
  cross: 'M5 5l10 10M15 5L5 15',
  flip: 'M4 7h11l-3-3M16 13H5l3 3',
} as const;
export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icn');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
