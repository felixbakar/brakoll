import { choosePalette } from '../core/categories.ts';
import { useSyncExternalStore } from 'react';
import { localToday, type ISO } from '../core/dates.ts';
import { makeBackup } from '../core/backup.ts';
import { readData, readSettings, type Table } from '../core/validate.ts';
import type { Data, Entity, Rec, Settings } from '../core/types.ts';
import type { RecMap } from '../core/bills.ts';
import * as db from './db.ts';

export interface State {
  phase: 'loading' | 'ready' | 'failed';
  error: string;
  data: Data;
  recs: RecMap;
  today: ISO;
  demo: boolean;
}

export interface Toast { id: number; text: string; undo?: () => void; tone?: 'bad' }

const empty = readData({}).data;
let state: State = { phase: 'loading', error: '', data: empty, recs: new Map(), today: localToday(), demo: false };
let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export const getState = () => state;
export const useApp = (): State => useSyncExternalStore(subscribe, getState);
export const useToasts = (): Toast[] => useSyncExternalStore(subscribe, () => toasts);

function set(patch: Partial<State>) { state = { ...state, ...patch }; choosePalette(state.data.settings.palette); emit(); }
const index = (recs: Rec[]): RecMap => new Map(recs.map((r) => [r.id, r]));

let toastId = 0;
export function toast(text: string, opts: { undo?: () => void; tone?: 'bad' } = {}) {
  const t: Toast = { id: ++toastId, text, ...opts };
  // One message at a time; only errors stay until they have been seen.
  toasts = [...toasts.filter((x) => x.tone), t];
  emit();
  setTimeout(() => dismiss(t.id), opts.undo ? 7000 : opts.tone ? 8000 : 3500);
}
export function dismiss(id: number) { toasts = toasts.filter((t) => t.id !== id); emit(); }

/** An undo button must never outlive the data it belongs to. */
function clearToasts() { toasts = []; }
/** Something new was opened, so what was said before is old news and would only cover it. Errors stay. */
export function clearOldToasts() {
  const left = toasts.filter((t) => t.tone);
  if (left.length !== toasts.length) { toasts = left; emit(); }
}

export const newId = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Always later than the previous stamp, so "latest change wins" stays true within a millisecond. */
let lastStamp = 0;
export function stamp(): number { lastStamp = Math.max(Date.now(), lastStamp + 1); return lastStamp; }
export function fresh<T extends object>(v: T, id = newId()): T & Entity { const t = stamp(); return { ...v, id, createdAt: t, updatedAt: t, deletedAt: null }; }

export type Change = { [K in Table]: { table: K; value: Data[K][number] } }[Table] | { table: 'settings'; value: Settings };

function applyTo(data: Data, changes: { table: Table | 'settings'; id: string; value: Entity | null }[]): Data {
  const next = { ...data };
  const touched = new Map<Table, Map<string, Entity>>();
  for (const c of changes) {
    if (c.table === 'settings') { next.settings = c.value as Settings; continue; }
    let m = touched.get(c.table);
    if (!m) { m = new Map((data[c.table] as Entity[]).map((x) => [x.id, x])); touched.set(c.table, m); }
    if (c.value) m.set(c.id, c.value); else m.delete(c.id);
  }
  for (const [t, m] of touched) (next as unknown as Record<string, Entity[]>)[t] = [...m.values()];
  return next;
}

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('brakoll');
channel?.addEventListener('message', (e) => { if (e.data === (state.demo ? 'demo' : 'real')) void reload(); });
const announce = () => channel?.postMessage(state.demo ? 'demo' : 'real');

let queue: Promise<unknown> = Promise.resolve();
/** Writes go one at a time, in the order the user made them. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
}

/**
 * The only way to change data. Shows the change at once, saves it as one transaction and
 * rolls back if the phone refuses. With `label` the user gets an undo button.
 */
export function commit(changes: Change[], label?: string, opts: { undoable?: boolean } = {}): Promise<boolean> {
  if (!changes.length) return Promise.resolve(true);
  const before = changes.map((c) => ({
    table: c.table, id: c.value.id,
    value: c.table === 'settings' ? state.data.settings : ((state.data[c.table] as Entity[]).find((x) => x.id === c.value.id) ?? null),
  }));
  const after = changes.map((c) => ({ table: c.table, id: c.value.id, value: { ...c.value, updatedAt: stamp() } as Entity }));
  const put = (list: { table: Table | 'settings'; id: string; value: Entity | null }[]) => {
    const data = applyTo(state.data, list);
    set({ data, recs: list.some((c) => c.table === 'recs') ? index(data.recs) : state.recs });
    return enqueue(() => db.write(list.map((c) => ({ store: c.table === 'settings' ? 'meta' as const : c.table, ...(c.value ? { value: c.value } : { remove: c.id }) }))));
  };
  const undo = () => {
    // A restored record counts as a new change, otherwise merging could bring the mistake back.
    void put(before.map((b) => ({ ...b, value: b.value ? { ...b.value, updatedAt: stamp() } : null }))).then(announce, failed);
  };
  if (label) toast(label, opts.undoable === false ? {} : { undo });
  return put(after).then(() => { announce(); askToKeep(); return true; }, (e) => {
    const data = applyTo(state.data, before);
    set({ data, recs: index(data.recs) });
    failed(e);
    return false;
  });
}

let asked = false;
/** Asks the browser not to clear the data when space runs low. Most answer without a dialog. */
function askToKeep() {
  if (asked || state.demo) return;
  asked = true;
  void navigator.storage?.persisted?.().then((ok) => (ok ? undefined : navigator.storage.persist())).catch(() => undefined);
}

function failed(e: unknown) {
  console.error('save failed', e);
  const full = (e as Error)?.name === 'QuotaExceededError';
  toast(full ? 'Telefonens lagring är full. Ändringen sparades inte.' : 'Ändringen kunde inte sparas. Stäng appen, öppna den igen och försök på nytt.', { tone: 'bad' });
}

export function updateSettings(patch: Partial<Settings>, label?: string) {
  return commit([{ table: 'settings', value: { ...state.data.settings, ...patch } }], label);
}

export async function reload(): Promise<void> {
  await queue;
  const { data } = await db.loadAll();
  set({ data, recs: index(data.recs), today: localToday() });
}

const DEMO_KEY = 'brakoll.exempel';
const flag = { get: () => { try { return sessionStorage.getItem(DEMO_KEY) === '1'; } catch { return false; } }, set: (v: boolean) => { try { if (v) sessionStorage.setItem(DEMO_KEY, '1'); else sessionStorage.removeItem(DEMO_KEY); } catch { /* private mode */ } } };

export async function boot(): Promise<void> {
  const demo = flag.get();
  try {
    await db.open(demo ? db.DEMO_DB : db.REAL_DB);
    const { data, dropped } = await db.loadAll();
    if (dropped) console.warn(`${dropped} unreadable records were left untouched in the database`);
    set({ phase: 'ready', data, recs: index(data.recs), demo, today: localToday() });
    if (!demo) void dailySnapshot().then(emptyTrash).catch((e) => console.warn('trash failed', e));
  } catch (e) {
    console.error('boot failed', e);
    set({ phase: 'failed', error: String((e as Error)?.message ?? e) });
  }
}

export async function enterDemo(demo: Data): Promise<void> {
  const { theme, themeChosen } = state.data.settings;
  const data = { ...demo, settings: { ...demo.settings, theme, themeChosen } };
  await queue;
  await db.dropDatabase(db.DEMO_DB);
  await db.open(db.DEMO_DB);
  await db.replaceAll(data, []);
  flag.set(true);
  clearToasts();
  set({ data, recs: index(data.recs), demo: true });
}
export async function leaveDemo(): Promise<void> {
  await queue;
  flag.set(false);
  await db.open(db.REAL_DB);
  const { data } = await db.loadAll();
  clearToasts();
  set({ data, recs: index(data.recs), demo: false });
  await db.dropDatabase(db.DEMO_DB);
}

/** Replaces everything. The caller takes a snapshot first. */
export async function replaceData(data: Data, files: db.StoredFile[] | null): Promise<void> {
  await enqueue(() => db.replaceAll(data, files));
  clearToasts();
  set({ data, recs: index(data.recs) });
  announce();
}

const KEEP = 14;
export async function takeSnapshot(reason: string, id = `${localToday()}-${Date.now()}`): Promise<void> {
  const d = state.data;
  if (!d.bills.length && !d.txns.length && !d.goals.length && !d.loans.length) return;
  const json = await makeBackup(d, [], '', new Date());
  await db.write([{ store: 'snapshots', value: { id, at: Date.now(), reason, json } as db.Snapshot }]);
  const all = (await db.getAll<db.Snapshot>('snapshots')).sort((a, b) => b.at - a.at);
  await db.write(all.slice(KEEP).map((s) => ({ store: 'snapshots', remove: s.id })));
}
async function dailySnapshot() {
  try {
    const id = localToday();
    if (!(await db.getOne('snapshots', id))) await takeSnapshot('Varje dag', id);
  } catch (e) { console.warn('snapshot failed', e); }
}

const TRASH_DAYS = 90;
/** Empties the trash for real, a month after it stopped being shown. */
async function emptyTrash() {
  const old = (x: Entity) => !!x.deletedAt && x.deletedAt < Date.now() - TRASH_DAYS * 864e5;
  const d = state.data, bills = new Set(d.bills.filter(old).map((b) => b.id));
  const gone: { table: Table; id: string }[] = [
    ...[...bills].map((id) => ({ table: 'bills' as const, id })), ...d.recs.filter((r) => bills.has(r.billId)).map((r) => ({ table: 'recs' as const, id: r.id })),
    ...(['txns', 'goals', 'loans'] as const).flatMap((table) => (d[table] as Entity[]).filter(old).map((x) => ({ table, id: x.id }))),
  ];
  if (!gone.length) return;
  const files = d.recs.filter((r) => bills.has(r.billId)).flatMap((r) => r.files ?? []).concat(d.txns.filter(old).flatMap((t) => t.files ?? []));
  await enqueue(() => db.write([...gone.map((g) => ({ store: g.table, remove: g.id })), ...files.map((id) => ({ store: 'files' as const, remove: id }))]));
  const data = applyTo(state.data, gone.map((g) => ({ ...g, value: null })));
  set({ data, recs: index(data.recs) });
}

export function refreshToday(): boolean {
  const t = localToday();
  if (t === state.today) return false;
  set({ today: t });
  if (!state.demo) void dailySnapshot();
  return true;
}

export const defaults = () => readSettings({});
