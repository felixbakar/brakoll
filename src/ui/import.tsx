import { useState } from 'react';
import { occurrences, type Occ } from '../core/bills.ts';
import { billFromRecurring, decodeText, matchRows, parseCsv, readTable, type BankRow, type Match, type Recurring } from '../core/bankfile.ts';
import { allCategories, guessCategory, INCOME_IDS } from '../core/categories.ts';
import { addDays, nthDay, formatDate } from '../core/dates.ts';
import { findUnlisted } from '../core/economy.ts';
import { formatKr } from '../core/money.ts';
import { readXlsx } from '../core/xlsx.ts';
import { addRecurring, importBank, knownHashes } from '../data/actions.ts';
import { getState, useApp } from '../data/store.ts';
import { Button, CategoryIcon, cx, Section, Sheet, pickFile } from './parts.tsx';
import { closeSheet } from './shell.ts';
import { Icon } from './icons.tsx';

interface Plan { matches: Match[]; rest: BankRow[]; known: number; skipped: number; recurring: Recurring[] }

function plan(rows: BankRow[], skipped: number): Plan {
  const { data, recs, today } = getState();
  const seen = knownHashes();
  const news = rows.filter((r) => !seen.has(r.hash));
  const dates = rows.map((r) => r.date).sort();
  const open: Occ[] = occurrences(data.bills, recs, addDays(dates[0], -30), addDays(dates[dates.length - 1], 30), today).filter((o) => (o.status !== 'paid' && o.status !== 'skipped') || o.rec?.approx);
  const matches = matchRows(news, open);
  const used = new Set(matches.map((m) => m.row.hash));
  return { matches, rest: news.filter((r) => !used.has(r.hash)), known: rows.length - news.length, skipped, recurring: findUnlisted(data, today, rows) };
}

/** Payments that come back every month but are not among the bills. One tap each, or all at once. */
export function RecurringList({ list, onDone }: { list: Recurring[]; onDone?: (done: Recurring[]) => void }) {
  const { data, today } = useApp();
  const add = (picked: Recurring[]) => { void addRecurring(picked); onDone?.(picked); };
  if (!list.length) return null;
  return (
    <Section title="Ser ut som räkningar"><p className="sheet-text">De här dras varje månad men finns inte bland dina räkningar. Tryck för att lägga till.</p>
      <ul className="occs">{list.map((r) => { const b = billFromRecurring(r, data.settings.rules, today); return <li key={r.text}><button type="button" className="txn" onClick={() => add([r])}><CategoryIcon id={b.category} /><span className="occ-text"><b>{b.name}</b><small>Den {nthDay(r.day)}, {r.count} mån i rad</small></span><b className="num">{r.varies && 'ca '}{formatKr(r.amount)}</b><Icon name="plus" size={20} /></button></li>; })}</ul>
      {list.length > 1 && <Button full icon="plus" onClick={() => add(list)}>Lägg till alla {list.length}</Button>}
    </Section>
  );
}

/** Reads a transaction list exported from the bank. Everything happens in the phone. */
export function ImportSheet() {
  const { today, data } = useApp();
  const [p, setP] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offPay, setOffPay] = useState<Set<string>>(new Set());
  const [offTx, setOffTx] = useState<Set<string>>(new Set());
  const [cats, setCats] = useState<Map<string, string>>(new Map());
  const [limit, setLimit] = useState(60);

  const read = async (f: File) => {
    setBusy(true); setError('');
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) { setError('Det är en gammal Excel-fil (.xls). Välj CSV eller nyare Excel när du laddar ner från banken.'); return; }
      const table = bytes[0] === 0x50 && bytes[1] === 0x4b ? await readXlsx(bytes) : parseCsv(decodeText(bytes));
      const { rows, skipped } = readTable(table);
      if (!rows.length) { setError('Hittade inga rader med datum och belopp i filen. Välj en lista med transaktioner, som CSV eller Excel.'); return; }
      setP(plan(rows, skipped));
    } catch (e) { console.error('import failed', e); setError('Filen gick inte att läsa. Ladda ner den från banken igen, som CSV eller Excel.'); }
    finally { setBusy(false); }
  };

  if (!p) return (
    <Sheet title="Läs in från banken" footer={<Button kind="main" full icon="upload" disabled={busy} onClick={() => pickFile('.csv,.txt,.tsv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (f) => void read(f))}>{busy ? 'Läser …' : 'Välj fil'}</Button>}>
      <p className="sheet-text">Logga in på bankens webbsida, öppna kontot och ladda ner transaktionerna som CSV eller Excel. Välj filen här.</p>
      <ul className="plainlist"><li>Räkningar som är betalda bockas av.</li><li>Köp läggs in som utgifter med rätt kategori.</li><li>Läser du in samma dagar igen blir det inga dubbletter.</li></ul>
      <p className="note"><Icon name="lock" size={18} />Filen läses i telefonen och skickas ingenstans.</p>
      {error && <p className="note note-bad" role="alert"><Icon name="warn" size={18} />{error}</p>}
    </Sheet>
  );

  const all = allCategories(data.settings.categories);
  const cat = (r: BankRow) => {
    const picked = cats.get(r.hash); if (picked) return picked;
    const g = guessCategory(r.text, data.settings.rules)?.category, income = r.amount > 0;
    return g && INCOME_IDS.has(g) === income ? g : income ? 'annan-inkomst' : 'ovrigt';
  };
  const flip = (set: Set<string>, save: (s: Set<string>) => void, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); save(n); };
  const pays = p.matches.filter((m) => !offPay.has(m.row.hash)), txns = p.rest.filter((r) => !offTx.has(r.hash));
  const save = () => { closeSheet(); void importBank({ pays, txns: txns.map((row) => ({ row, category: cat(row), learned: cats.has(row.hash) })) }); };
  return (
    <Sheet title="Stämmer det här?" dirty={() => true} footer={<Button kind="main" full disabled={!pays.length && !txns.length} onClick={save}>Läs in {pays.length + txns.length} rader</Button>}>
      {p.matches.length > 0 && <Section title={`${p.matches.length} ${p.matches.length === 1 ? 'räkning' : 'räkningar'} hittades`}>
        <ul className="occs">{p.matches.map((m) => { const on = !offPay.has(m.row.hash); return <li key={m.row.hash} className={cx('occ', on ? 'occ-paid' : 'occ-upcoming')}><span className="occ-main"><CategoryIcon id={m.occ.bill.category} /><span className="occ-text"><b>{m.occ.bill.name}</b><small>{m.row.text}, {formatDate(m.row.date, today)}</small></span><b className="num">{formatKr(Math.abs(m.row.amount))}</b></span><button type="button" className="punch" aria-pressed={on} aria-label={`${m.occ.bill.name}, bocka av`} onClick={() => flip(offPay, setOffPay, m.row.hash)}><Icon name="check" size={18} /></button></li>; })}</ul>
      </Section>}
      <RecurringList list={p.recurring} onDone={(done) => setP({ ...p, recurring: p.recurring.filter((x) => !done.includes(x)) })} />
      {p.rest.length > 0 && <Section title={`${p.rest.length} övriga rader`} aside={<button type="button" className="textlink" onClick={() => setOffTx(offTx.size ? new Set() : new Set(p.rest.map((r) => r.hash)))}>{offTx.size ? 'Välj alla' : 'Välj inga'}</button>}>
        <ul className="occs">{p.rest.slice(0, limit).map((r) => { const on = !offTx.has(r.hash); return (
          <li key={r.hash} className={cx('occ', 'imp', on ? 'occ-paid' : 'occ-upcoming')}><span className="occ-main"><CategoryIcon id={cat(r)} /><span className="occ-text"><b>{r.text}</b><small>{formatDate(r.date, today)}</small>
              <select aria-label={`Kategori för ${r.text}`} value={cat(r)} onChange={(e: { target: HTMLSelectElement }) => setCats(new Map(cats).set(r.hash, e.target.value))}>{all.filter((c) => INCOME_IDS.has(c.id) === r.amount > 0).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></span>
              <b className={cx('num', r.amount > 0 && 'plus')}>{r.amount > 0 ? '+' : ''}{formatKr(Math.abs(r.amount))}</b></span><button type="button" className="punch" aria-pressed={on} aria-label={`${r.text}, ta med`} onClick={() => flip(offTx, setOffTx, r.hash)}><Icon name="check" size={18} /></button></li>); })}</ul>
        {p.rest.length > limit && <Button full onClick={() => setLimit(limit + 200)}>Visa fler</Button>}
      </Section>}
      {!p.matches.length && !p.rest.length && <p className="lead">Allt i filen finns redan i appen.</p>}
      {(p.known > 0 || p.skipped > 0) && <p className="aside-line">{[p.known > 0 && `${p.known} rader fanns redan`, p.skipped > 0 && `${p.skipped} rader utan datum eller belopp hoppades över`].filter(Boolean).join(', ')}.</p>}
    </Sheet>
  );
}
