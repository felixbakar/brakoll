import type { Data } from './types.ts';
import type { Occ } from './bills.ts';
import { mineOf } from './economy.ts';
import { categoryOf } from './categories.ts';
import { toInput } from './money.ts';

const cell = (s: string) => {
  // A leading = + - @ would run as a formula in Excel.
  const safe = /^[=+@\t]/.test(s) || /^-(?!\d)/.test(s) ? "'" + s : s;
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Semicolons, decimal comma and a BOM: what Swedish Excel opens correctly. */
export function toCsv(d: Data, occ: Occ[]): string {
  const rows = [['Datum', 'Typ', 'Namn', 'Kategori', 'Belopp', 'Min del', 'Status', 'Betald']];
  const cat = (id: string) => categoryOf(id, d.settings.categories).name;
  const label = { paid: 'Betald', skipped: 'Överhoppad', overdue: 'Försenad', soon: 'Obetald', upcoming: 'Obetald' };
  for (const o of occ) rows.push([o.due, o.bill.kind === 'income' ? 'Inkomst' : 'Räkning', o.bill.name, cat(o.bill.category), toInput(o.bill.kind === 'income' ? o.amount : -o.amount), toInput(o.bill.kind === 'income' ? o.mine : -o.mine), label[o.status], o.rec?.paidOn ?? '']);
  for (const t of d.txns) if (!t.deletedAt) { const v = toInput(t.kind === 'income' ? t.amount : -t.amount); const mine = toInput(t.kind === 'income' ? t.amount : -mineOf(t)); rows.push([t.date, t.kind === 'income' ? 'Inkomst' : 'Utgift', t.text, cat(t.category), v, mine, '', '']); }
  const [head, ...body] = rows;
  body.sort((a, b) => a[0].localeCompare(b[0]));
  return '\ufeff' + [head, ...body].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}
