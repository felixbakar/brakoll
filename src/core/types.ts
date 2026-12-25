import type { ISO } from './dates.ts';
import type { Ore } from './money.ts';

export interface Entity {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Soft delete: the record stays so that undo, the trash and merging backups work. */
  deletedAt?: number | null;
}

export type Unit = 'once' | 'week' | 'month';

/**
 * One stretch of a bill's life with a fixed price and rhythm. A new price or a new
 * due day adds a term, so what was already paid keeps its own history.
 */
export interface Term {
  start: ISO;
  /** Last date (inclusive) this term may produce. Set when a later term replaces it. */
  until?: ISO | null;
  unit: Unit;
  every: number;
  /** Always the last day of the month. */
  eom?: boolean;
  /** Wanted day of month when `start` itself was clamped, such as 31 for a start on 28 Feb. */
  day?: number | null;
  amount: Ore;
}

export type Method = 'manual' | 'autogiro' | 'efaktura' | 'card' | 'swish';

export interface Bill extends Entity {
  kind: 'bill' | 'income';
  name: string;
  category: string;
  method: Method;
  terms: Term[];
  /** Last date (inclusive) the bill exists. */
  end?: ISO | null;
  paused?: boolean;
  giro: string;
  ocr: string;
  /** Mark as paid by itself on the day the money is drawn. */
  autoMark: boolean;
  /** The amount changes from time to time, such as electricity. */
  variable: boolean;
  /** My part in percent. 100 = not shared. */
  share: number;
  shareWith: string;
  /** Who pays the invoice. With `other`, only my part concerns me and it goes to that person. */
  payer: 'me' | 'other';
  subscription: boolean;
  bindingUntil?: ISO | null;
  noticeMonths?: number | null;
  /** Last free day of a trial. Cleared when the user decides to keep it. */
  trial?: ISO | null;
  note: string;
}

export interface Part { date: ISO; amount: Ore; hash?: string | null }

/** What the user did with one due date. The id is `${billId}|${nominal}`. */
export interface Rec extends Entity {
  billId: string;
  nominal: ISO;
  status?: 'paid' | 'skipped' | null;
  paidOn?: ISO | null;
  /** Frozen when paid, or a one-time amount for this due date. */
  amount?: Ore | null;
  due?: ISO | null;
  note?: string;
  auto?: boolean;
  /** Settled by itself with a guessed amount; the user has not said what it really was. */
  approx?: boolean;
  /** The user said this was not paid, so it must not settle by itself again. */
  held?: boolean;
  /** When the other person paid back their part. */
  settledOn?: ISO | null;
  files?: string[];
  /** Paid a bit at a time. When the bill is ticked off, the rest was paid on `paidOn`. */
  parts?: Part[];
  /** Fingerprint of the bank row that settled it. */
  txHash?: string | null;
}

export interface Txn extends Entity {
  date: ISO;
  /** Always positive; `kind` gives the direction. */
  amount: Ore;
  kind: 'expense' | 'income';
  category: string;
  text: string;
  hash?: string | null;
  /** Receipts. */
  files?: string[];
  returnBy?: ISO | null;
  warrantyUntil?: ISO | null;
  /** Shared purchases work like shared bills. `amount` is always the whole receipt. */
  share?: number;
  shareWith?: string;
  payer?: 'me' | 'other';
  settledOn?: ISO | null;
}

export interface Budget extends Entity { amount: Ore }

export interface Deposit { id: string; date: ISO; amount: Ore }
export interface Goal extends Entity {
  name: string;
  target: Ore;
  deadline?: ISO | null;
  deposits: Deposit[];
  /** Planned saving per month. */
  monthly: Ore;
}

export interface Loan extends Entity {
  name: string;
  balance: Ore;
  asOf: ISO;
  /** Yearly interest in percent. */
  rate: number;
  payment: Ore;
  fee: Ore;
  /** The bill that pays this loan. Its ticked payments then drive the balance. */
  billId?: string | null;
  /** When the balance was typed in, to tell what happened later the same day. */
  at?: number;
}

export interface CustomCategory { id: string; name: string; icon: string }

export interface Settings extends Entity {
  theme: 'auto' | 'light' | 'dark';
  /** False until the user has picked a theme; the app is dark until then. */
  themeChosen: boolean;
  /** Colours of the bills. */
  palette: 'klar' | 'pastell' | 'neon' | 'dov';
  /** First day of the money month: 1 = calendar month, 25 = from payday. */
  periodDay: number;
  soonDays: number;
  /** `at` separates what happened before and after the balance was typed in on the same day. */
  balance: { amount: Ore; date: ISO; at?: number } | null;
  /** What food and other everyday purchases cost per day. 0: worked out from what is logged. -1: leave it out. */
  dailySpend: Ore;
  floor: Ore;
  categories: CustomCategory[];
  rules: { match: string; category: string }[];
  remindDays: number;
  lastBackup: number | null;
  /** `face` is the id of a key in the phone, for unlocking with a face or a finger. */
  lock: { salt: string; hash: string; length: number; face?: string | null } | null;
  lockAfterMin: number;
  badge: boolean;
  partner: string;
  /** My own Swish number, to put in the links I send. */
  swish: string;
  /** Swish numbers of the people I share with, by name in lower case. */
  phones: Record<string, string>;
  /** Bills already handed to the phone's calendar, with the rhythm they had then. */
  inCalendar: Record<string, string>;
}

export interface Data {
  bills: Bill[];
  recs: Rec[];
  txns: Txn[];
  budgets: Budget[];
  goals: Goal[];
  loans: Loan[];
  settings: Settings;
}
