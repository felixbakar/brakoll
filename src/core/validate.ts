import { swishNumber } from './swish.ts';
import { isISO, localToday, type ISO } from './dates.ts';
import type { Bill, Budget, Data, Goal, Loan, Method, Rec, Settings, Term, Txn } from './types.ts';

/**
 * Everything read from the database or a backup passes through here. Missing fields get
 * defaults, unknown fields are kept, and records that make no sense are dropped, so an old
 * backup or a newer app version can never crash the app.
 */
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const int = (v: unknown, d: number, min = -1e13, max = 1e13) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const bool = (v: unknown, d = false) => (typeof v === 'boolean' ? v : d);
const iso = (v: unknown): ISO | null => (isISO(v) ? v : null);
const idOk = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200;

function base(r: Raw) {
  const createdAt = int(r.createdAt, 0, 0, 1e14);
  return { id: r.id as string, createdAt, updatedAt: int(r.updatedAt, createdAt, 0, 1e14), deletedAt: typeof r.deletedAt === 'number' ? r.deletedAt : null };
}

export function readTerm(v: unknown): Term | null {
  const r = obj(v);
  if (!r || !isISO(r.start)) return null;
  const unit = r.unit === 'once' || r.unit === 'week' ? r.unit : 'month';
  return { start: r.start, until: iso(r.until), unit, every: int(r.every, 1, 1, 120), eom: bool(r.eom), day: typeof r.day === 'number' ? int(r.day, 1, 1, 31) : null, amount: int(r.amount, 0, 0) };
}

const METHODS: Method[] = ['manual', 'autogiro', 'efaktura', 'card', 'swish'];

export function readBill(v: unknown): Bill | null {
  const r = obj(v);
  if (!r || !idOk(r.id)) return null;
  const terms = (Array.isArray(r.terms) ? r.terms.map(readTerm).filter((t): t is Term => !!t) : []).sort((a, b) => a.start.localeCompare(b.start));
  if (!terms.length) return null;
  const kind = r.kind === 'income' ? 'income' : 'bill';
  return {
    ...(r as object), ...base(r), kind, name: str(r.name).trim() || 'Namnlös', category: str(r.category, kind === 'income' ? 'lon' : 'ovrigt'),
    method: METHODS.includes(r.method as Method) ? (r.method as Method) : 'manual', terms, end: iso(r.end), paused: bool(r.paused),
    giro: str(r.giro), ocr: str(r.ocr), autoMark: bool(r.autoMark), variable: bool(r.variable), share: int(r.share, 100, 0, 100), shareWith: str(r.shareWith), payer: r.payer === 'other' && int(r.share, 100, 0, 100) < 100 ? 'other' : 'me',
    subscription: bool(r.subscription), bindingUntil: iso(r.bindingUntil), noticeMonths: typeof r.noticeMonths === 'number' ? int(r.noticeMonths, 0, 0, 60) : null, trial: iso(r.trial), note: str(r.note),
  };
}

export function readRec(v: unknown): Rec | null {
  const r = obj(v);
  if (!r || !idOk(r.id) || !idOk(r.billId) || !isISO(r.nominal) || r.id !== `${r.billId}|${r.nominal}`) return null;
  return {
    ...(r as object), ...base(r), billId: r.billId, nominal: r.nominal, status: r.status === 'paid' || r.status === 'skipped' ? r.status : null,
    paidOn: iso(r.paidOn), amount: typeof r.amount === 'number' ? int(r.amount, 0, 0) : null, due: iso(r.due), note: str(r.note), auto: bool(r.auto), approx: bool(r.approx), held: bool(r.held), settledOn: iso(r.settledOn),
    files: Array.isArray(r.files) ? r.files.filter(idOk) : [], txHash: typeof r.txHash === 'string' ? r.txHash : null,
    parts: (Array.isArray(r.parts) ? r.parts : []).flatMap((x: unknown) => { const p = obj(x), amount = p ? int(p.amount, 0, 0) : 0; return p && isISO(p.date) && amount > 0 ? [{ ...(p as object), date: p.date, amount, hash: typeof p.hash === 'string' ? p.hash : null }] : []; }),
  };
}

export function readTxn(v: unknown): Txn | null {
  const r = obj(v);
  if (!r || !idOk(r.id) || !isISO(r.date)) return null;
  const amount = int(r.amount, 0, 0);
  if (!amount) return null;
  return { ...(r as object), ...base(r), date: r.date, amount, kind: r.kind === 'income' ? 'income' : 'expense', category: str(r.category, 'ovrigt'), text: str(r.text), hash: typeof r.hash === 'string' ? r.hash : null, files: Array.isArray(r.files) ? r.files.filter(idOk) : [], returnBy: iso(r.returnBy), warrantyUntil: iso(r.warrantyUntil),
    share: int(r.share, 100, 0, 100), shareWith: str(r.shareWith), payer: r.payer === 'other' && int(r.share, 100, 0, 100) < 100 ? 'other' : 'me', settledOn: iso(r.settledOn) };
}

export function readBudget(v: unknown): Budget | null {
  const r = obj(v);
  return r && idOk(r.id) ? { ...(r as object), ...base(r), amount: int(r.amount, 0, 0) } : null;
}

export function readGoal(v: unknown): Goal | null {
  const r = obj(v);
  if (!r || !idOk(r.id)) return null;
  const deposits = (Array.isArray(r.deposits) ? r.deposits : []).map(obj)
    .filter((x): x is Raw => !!x && idOk(x.id) && isISO(x.date)).map((x) => ({ id: x.id as string, date: x.date as ISO, amount: int(x.amount, 0) }));
  return { ...(r as object), ...base(r), name: str(r.name).trim() || 'Sparmål', target: int(r.target, 0, 0), deadline: iso(r.deadline), deposits, monthly: int(r.monthly, 0, 0) };
}

export function readLoan(v: unknown): Loan | null {
  const r = obj(v);
  if (!r || !idOk(r.id)) return null;
  return { ...(r as object), ...base(r), name: str(r.name).trim() || 'Lån', balance: int(r.balance, 0, 0), asOf: iso(r.asOf) ?? localToday(), rate: num(r.rate, 0, 0, 1000), payment: int(r.payment, 0, 0), fee: int(r.fee, 0, 0), billId: idOk(r.billId) ? r.billId : null, at: int(r.at, 0, 0, 1e14) };
}

export function readSettings(v: unknown): Settings {
  const r = obj(v) ?? {};
  const bal = obj(r.balance), lock = obj(r.lock);
  return {
    ...(r as object), ...base({ ...r, id: 'settings' }), id: 'settings',
    theme: !r.themeChosen ? 'dark' : r.theme === 'light' || r.theme === 'dark' ? r.theme : 'auto', themeChosen: bool(r.themeChosen), palette: r.palette === 'pastell' || r.palette === 'neon' || r.palette === 'dov' ? r.palette : 'klar', periodDay: int(r.periodDay, 1, 1, 28), soonDays: int(r.soonDays, 5, 0, 30),
    balance: bal && isISO(bal.date) && typeof bal.amount === 'number' ? { amount: int(bal.amount, 0), date: bal.date, at: int(bal.at, 0, 0, 1e14) } : null,
    dailySpend: int(r.dailySpend, 0, -1), floor: int(r.floor, 0, 0),
    categories: (Array.isArray(r.categories) ? r.categories : []).map(obj).filter((c): c is Raw => !!c && idOk(c.id)).map((c) => ({ id: c.id as string, name: str(c.name, 'Kategori'), icon: str(c.icon, 'dots') })),
    rules: (Array.isArray(r.rules) ? r.rules : []).map(obj).filter((c): c is Raw => !!c && idOk(c.match)).map((c) => ({ match: c.match as string, category: str(c.category, 'ovrigt') })).slice(-500),
    remindDays: int(r.remindDays, 1, 0, 14), lastBackup: typeof r.lastBackup === 'number' ? r.lastBackup : null,
    lock: lock && idOk(lock.salt) && idOk(lock.hash) ? { salt: lock.salt, hash: lock.hash, length: int(lock.length, 4, 4, 8), face: typeof lock.face === 'string' && /^[A-Za-z0-9+/=]{8,2000}$/.test(lock.face) ? lock.face : null } : null,
    lockAfterMin: int(r.lockAfterMin, 2, 0, 60), badge: bool(r.badge), partner: str(r.partner), swish: swishNumber(str(r.swish)) ?? '',
    phones: Object.fromEntries(Object.entries(obj(r.phones) ?? {}).flatMap(([k, n]) => { const ok = typeof n === 'string' ? swishNumber(n) : null; return ok ? [[k, ok]] : []; })),
    inCalendar: Object.fromEntries(Object.entries(obj(r.inCalendar) ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')),
  };
}

export const READERS = { bills: readBill, recs: readRec, txns: readTxn, budgets: readBudget, goals: readGoal, loans: readLoan } as const;
export type Table = keyof typeof READERS;
export const TABLES = Object.keys(READERS) as Table[];

export function readData(v: unknown): { data: Data; dropped: number } {
  const r = obj(v) ?? {};
  let dropped = 0;
  const read = <T>(key: Table, fn: (x: unknown) => T | null): T[] => {
    const list = Array.isArray(r[key]) ? (r[key] as unknown[]) : [];
    const ok = list.map(fn).filter((x) => x !== null) as T[];
    dropped += list.length - ok.length;
    return ok;
  };
  return {
    data: { bills: read('bills', readBill), recs: read('recs', readRec), txns: read('txns', readTxn), budgets: read('budgets', readBudget), goals: read('goals', readGoal), loans: read('loans', readLoan), settings: readSettings(r.settings) },
    dropped,
  };
}

/** Joins two copies of the data. The latest change of each record wins, deletions included. */
export function mergeData(mine: Data, theirs: Data): { data: Data; added: number; updated: number } {
  let added = 0, updated = 0;
  const join = <T extends { id: string; updatedAt: number }>(a: T[], b: T[]): T[] => {
    const map = new Map(a.map((x) => [x.id, x]));
    for (const x of b) {
      const old = map.get(x.id);
      if (!old) { added++; map.set(x.id, x); }
      else if (x.updatedAt > old.updatedAt) { updated++; map.set(x.id, x); }
    }
    return [...map.values()];
  };
  return {
    data: {
      bills: join(mine.bills, theirs.bills), recs: join(mine.recs, theirs.recs), txns: join(mine.txns, theirs.txns), budgets: join(mine.budgets, theirs.budgets),
      goals: join(mine.goals, theirs.goals), loans: join(mine.loans, theirs.loans), settings: mine.settings,
    }, added, updated,
  };
}
