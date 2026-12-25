import { useSyncExternalStore } from 'react';

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();
const setWaiting = (w: ServiceWorker | null) => { waiting = w; listeners.forEach((f) => f()); };
export const useUpdate = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => waiting);

export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Android and desktop browsers hand over an install button; Safari never does. */
interface InstallEvent extends Event { prompt(): Promise<void> }
let offer: InstallEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as InstallEvent; listeners.forEach((f) => f()); });
window.addEventListener('appinstalled', () => { offer = null; listeners.forEach((f) => f()); });
export const useInstallPrompt = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => offer);
export async function promptInstall() { const o = offer; offer = null; listeners.forEach((f) => f()); await o?.prompt(); }

let reg: ServiceWorkerRegistration | null = null;

export async function startPwa() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  // First install also fires controllerchange; only a real update should reload the page.
  let updating = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  try {
    reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) setWaiting(w); });
    if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg!.installing));
  } catch (e) { console.warn('service worker failed', e); }
  activate = () => { updating = true; waiting?.postMessage('activate'); };
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > 30 * 60_000) { last = Date.now(); void reg?.update().catch(() => undefined); }
  });
}
export let activate: () => void = () => undefined;

export async function checkForUpdate(): Promise<'found' | 'none' | 'offline'> {
  if (!reg) return 'offline';
  try { await reg.update(); } catch { return 'offline'; }
  await new Promise((r) => setTimeout(r, 1500));
  return reg.waiting || reg.installing ? 'found' : 'none';
}
