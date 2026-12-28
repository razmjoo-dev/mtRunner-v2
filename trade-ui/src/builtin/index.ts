/**
 * What the app ships: the indicators in `indicators/` and the shared libraries in `libraries/`, each one a
 * file. A new file in either folder is part of the app with nothing else to change; the indicators show up in
 * the list as "همراه اپ", and every indicator can read the libraries with `lib(name)` and the indicators with
 * `ta.custom(id)`.
 */
const indicatorFiles = import.meta.glob('./indicators/*.js', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const libraryFiles = import.meta.glob('./libraries/*.js', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** The file's name without its folder and `.js`. */
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.js$/, '');

/** A shipped indicator: its id on the chart (`builtin:` and its file name), and its code. */
export interface ShippedIndicator {
  id: string;
  code: string;
}

export const SHIPPED_INDICATORS: ShippedIndicator[] = Object.keys(indicatorFiles)
  .sort()
  .map((path) => ({ id: `builtin:${nameOf(path)}`, code: indicatorFiles[path] }));

/** The shared libraries by name, as `lib(name)` gives them. */
export const SHARED_LIBRARIES: Record<string, string> = Object.fromEntries(Object.keys(libraryFiles).map((path) => [nameOf(path), libraryFiles[path]]));
