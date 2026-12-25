import { useSyncExternalStore, type ReactNode } from 'react';

/** Page routing lives in the hash, so a reload never asks GitHub Pages for a missing file. */
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

const readRoute = () => decodeURIComponent(location.hash.replace(/^#\/?/, '')) || 'hem';
let route = readRoute();
const scrolls = new Map<string, number>();

window.addEventListener('hashchange', () => {
  const next = readRoute();
  if (next === route) return;
  scrolls.set(route, window.scrollY);
  route = next;
  sheets = [];
  emit();
  requestAnimationFrame(() => window.scrollTo(0, cameBack ? scrolls.get(route) ?? 0 : 0));
  cameBack = false;
});
let cameBack = false;
window.addEventListener('popstate', () => { cameBack = !pushed; pushed = false; });
let pushed = false;

let depth = 0;
export function go(to: string) {
  if (to === route) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  pushed = true; depth++;
  location.hash = '/' + to;
}
export function back(fallback: string) {
  if (depth > 0) { depth--; cameBack = true; history.back(); }
  else { pushed = true; location.replace('#/' + fallback); }
}
export const useRoute = () => useSyncExternalStore(subscribe, () => route);

export interface SheetEntry { id: number; node: ReactNode }
let sheets: SheetEntry[] = [];
let n = 0;
export function openSheet(node: ReactNode) { sheets = [...sheets, { id: ++n, node }]; emit(); }
export function closeSheet() { sheets = sheets.slice(0, -1); emit(); }
export function closeAllSheets() { sheets = []; emit(); }
export const useSheets = () => useSyncExternalStore(subscribe, () => sheets);
