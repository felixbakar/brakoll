import { useEffect, useState } from 'react';
import { occurrences, type Occ } from '../core/bills.ts';
import { billFromRecurring, decodeText, findTwins, isDone, matchRows, tidyName, parseCsv, readTable, type Balance, type BankFile, type BankRow, type Match, type Recurring } from '../core/bankfile.ts';
import { allCategories, guessCategory, guessIncome, INCOME_IDS } from '../core/categories.ts';
import { addDays, nthDay, formatDate } from '../core/dates.ts';
import { findUnlisted } from '../core/economy.ts';
import { formatKr } from '../core/money.ts';
import { parseBill } from '../core/parse-bill.ts';
import { readStatement } from '../core/pdf-statement.ts';
import { invoiceText, PdfError, readPdf } from '../core/pdf.ts';
import { readXlsx } from '../core/xlsx.ts';
import { addRecurring, importBank, knownHashes, type Same } from '../data/actions.ts';
import { getState, useApp } from '../data/store.ts';
import { Button, CategoryIcon, cx, Section, Sheet, Toggle, pickFile } from './parts.tsx';
import { closeSheet } from './shell.ts';
import { openInvoice } from './invoice.tsx';
import { Icon } from './icons.tsx';

interface Plan { matches: Match[]; rest: BankRow[]; same: Same[]; known: number; skipped: number; recurring: Recurring[]; balance: Balance | null }

function plan({ rows, skipped, balance }: BankFile): Plan {
  const { data, recs, today } = getState();
  const seen = knownHashes(), inFile = new Set(rows.map((r) => r.hash));
  const news = rows.filter((r) => !seen.has(r.hash));
  const dates = rows.map((r) => r.date).sort();
  const open: Occ[] = occurrences(data.bills, recs, addDays(dates[0], -30), addDays(dates[dates.length - 1], 30), today).filter((o) => o.status !== 'skipped' && !(o.rec?.txHash && inFile.has(o.rec.txHash)));
  const pairs = matchRows(news, open), used = new Set(pairs.map((m) => m.row.hash));
  // Parts of a bill are purchases as far as the bank knows, so they are looked for the same way.
  const parts = occurrences(data.bills, recs, addDays(dates[0], -120), addDays(dates[dates.length - 1], 120), today).flatMap((occ) => (occ.rec?.parts ?? []).map((part, i) => ({ occ, part, txn: { id: `${occ.id}#${i}`, createdAt: 0, updatedAt: 0, date: part.date, amount: part.amount, kind: 'expense' as const, category: '', text: occ.bill.name, hash: part.hash } })));
  const twins = findTwins(news.filter((r) => !used.has(r.hash)), rows, [...parts.map((p) => p.txn), ...data.txns]).map(({ row, txn }): Same => { const p = parts.find((x) => x.txn === txn); return p ? { row, occ: p.occ, part: p.part } : { row, txn }; });
  for (const t of twins) used.add(t.row.hash);
  return { matches: pairs.filter((m) => !isDone(m.occ)), same: [...pairs.filter((m) => isDone(m.occ)), ...twins], rest: news.filter((r) => !used.has(r.hash)), known: rows.length - news.length, skipped, recurring: findUnlisted(data, today, rows), balance: balance && balance.date <= today && balance.date >= (data.settings.balance?.date ?? '') ? balance : null };
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Payments that come back every month but are not among the bills. One tap each, or all at once. */
export function RecurringList({ list, onDone }: { list: Recurring[]; onDone?: (done: Recurring[]) => void }) {
  const { data, today } = useApp();
  const add = (picked: Recurring[]) => { void addRecurring(picked); onDone?.(picked); };
  if (!list.length) return null;
  return (
    <Section title={list.some((r) => r.income) ? 'Återkommer varje månad' : 'Ser ut som räkningar'}><p className="sheet-text">De här kommer varje månad men finns inte i appen. Lägg till dem, så blir det du redan har betalat deras historik.</p>
      <ul className="occs">{list.map((r) => { const b = billFromRecurring(r, data.settings.rules, today); return <li key={r.text}><button type="button" className="txn" onClick={() => add([r])}><CategoryIcon id={b.category} /><span className="occ-text"><b>{b.name}</b><small>Den {nthDay(r.day)}, {r.count} mån i rad</small></span><b className={cx('num', r.income && 'plus')}>{r.varies && 'ca '}{r.income && '+'}{formatKr(r.amount)}</b><Icon name="plus" size={20} /></button></li>; })}</ul>
      {list.length > 1 && <Button full icon="plus" onClick={() => add(list)}>Lägg till alla {list.length}</Button>}
    </Section>
  );
}

/** Reads a transaction list exported from the bank. Everything happens in the phone. */
export function ImportSheet({ file }: { file?: File } = {}) {
  const { today, data } = useApp();
  const [p, setP] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offPay, setOffPay] = useState<Set<string>>(new Set());
  const [offTx, setOffTx] = useState<Set<string>>(new Set());
  const [cats, setCats] = useState<Map<string, string>>(new Map());
  const [limit, setLimit] = useState(60), [useBalance, setUseBalance] = useState(true);

  const read = async (f: File) => {
    setBusy(true); setError('');
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) { setError('Det är en gammal Excel-fil (.xls). Välj CSV eller nyare Excel när du laddar ner från banken.'); return; }
      const pdf = isPdf(f) ? await readPdf(bytes) : null;
      const table = pdf ? readStatement(pdf) : readTable(bytes[0] === 0x50 && bytes[1] === 0x4b ? await readXlsx(bytes) : parseCsv(decodeText(bytes)));
      if (!table.rows.length) {
        // An invoice was chosen here by mistake. It is clear what it is, so take it where it belongs.
        const bill = pdf && parseBill(invoiceText(pdf), today);
        if (bill && bill.amount !== null && bill.found.length > 1) { closeSheet(); openInvoice(bill, f); return; }
        setError('Hittade inga rader med datum och belopp i filen. Välj en lista med transaktioner, som CSV, Excel eller PDF.'); return;
      }
      setP(plan(table));
    } catch (e) {
      const code = e instanceof PdfError ? e.code : '';
      if (!code) console.error('import failed', e);
      setError(code === 'locked' ? 'Filen är låst med lösenord. Ladda ner den utan lösenord, eller välj CSV eller Excel.' : code === 'no-text' ? 'Filen är en inskannad bild utan text. Ladda ner transaktionerna från banken i stället.' : 'Filen gick inte att läsa. Ladda ner den från banken igen.');
    }
    finally { setBusy(false); }
  };

  useEffect(() => { if (file) void read(file); }, [file]);

  if (!p) return (
    <Sheet title="Läs in från banken" footer={<Button kind="main" full icon="upload" disabled={busy} onClick={() => pickFile('.csv,.txt,.tsv,.xlsx,.pdf,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (f) => void read(f))}>{busy ? 'Läser …' : 'Välj fil'}</Button>}>
      <p className="sheet-text">Öppna kontot hos banken och ladda ner transaktionerna som CSV, Excel eller PDF. Välj filen här.</p>
      <ul className="plainlist"><li>Räkningar som är betalda bockas av.</li><li>Köp läggs in som utgifter med rätt kategori.</li><li>Läser du in samma dagar igen blir det inga dubbletter.</li></ul>
      <p className="note"><Icon name="lock" size={18} />Filen läses i telefonen och skickas ingenstans.</p>
      {error && <p className="note note-bad" role="alert"><Icon name="warn" size={18} />{error}</p>}
    </Sheet>
  );

  const all = allCategories(data.settings.categories);
  const cat = (r: BankRow) => {
    const picked = cats.get(r.hash); if (picked) return picked;
    if (r.amount > 0) return guessIncome(r.text, data.settings.rules);
    const g = guessCategory(r.text, data.settings.rules)?.category;
    return g && !INCOME_IDS.has(g) ? g : 'ovrigt';
  };
  const flip = (set: Set<string>, save: (s: Set<string>) => void, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); save(n); };
  const pays = p.matches.filter((m) => !offPay.has(m.row.hash)), txns = p.rest.filter((r) => !offTx.has(r.hash));
  const save = () => { closeSheet(); void importBank({ pays, same: p.same, balance: useBalance ? p.balance : null, txns: txns.map((row) => ({ row, category: cat(row), learned: cats.has(row.hash) })) }); };
  return (
    <Sheet title="Stämmer det här?" dirty={() => true} footer={<Button kind="main" full disabled={!pays.length && !txns.length && !p.same.length && !(p.balance && useBalance)} onClick={save}>{pays.length + txns.length ? `Läs in ${pays.length + txns.length} ${pays.length + txns.length === 1 ? 'rad' : 'rader'}` : 'Klar'}</Button>}>
      {p.balance && <Toggle label="Uppdatera saldot" hint={`${formatKr(p.balance.amount)} ${formatDate(p.balance.date, today)}, enligt filen. Då stämmer prognosen.`} value={useBalance} onChange={setUseBalance} />}
      {p.matches.length > 0 && <Section title={`${p.matches.length} ${p.matches.length === 1 ? 'räkning' : 'räkningar'} hittades`}>
        <ul className="occs">{p.matches.map((m) => { const on = !offPay.has(m.row.hash); return <li key={m.row.hash} className={cx('occ', on ? 'occ-paid' : 'occ-upcoming')}><span className="occ-main"><CategoryIcon id={m.occ.bill.category} /><span className="occ-text"><b>{m.occ.bill.name}</b><small>{tidyName(m.row.text)}, {formatDate(m.row.date, today)}</small></span><b className="num">{formatKr(Math.abs(m.row.amount))}</b></span><button type="button" className="punch" aria-pressed={on} aria-label={`${m.occ.bill.name}, bocka av`} onClick={() => flip(offPay, setOffPay, m.row.hash)}><Icon name="check" size={18} /></button></li>; })}</ul>
      </Section>}
      <RecurringList list={p.recurring} onDone={(done) => { const gone = new Set(done.flatMap((x) => x.rows.map((r) => r.hash))); setP({ ...p, recurring: p.recurring.filter((x) => !done.includes(x)), rest: p.rest.filter((r) => !gone.has(r.hash)), same: p.same.filter((x) => !gone.has(x.row.hash)) }); }} />
      {p.rest.length > 0 && <Section title={`${p.rest.length} övriga rader`} aside={<button type="button" className="textlink" onClick={() => setOffTx(offTx.size ? new Set() : new Set(p.rest.map((r) => r.hash)))}>{offTx.size ? 'Välj alla' : 'Välj inga'}</button>}>
        <ul className="occs">{p.rest.slice(0, limit).map((r) => { const on = !offTx.has(r.hash); return (
          <li key={r.hash} className={cx('occ', 'imp', on ? 'occ-paid' : 'occ-upcoming')}><span className="occ-main"><CategoryIcon id={cat(r)} /><span className="occ-text"><b>{tidyName(r.text)}</b><small>{formatDate(r.date, today)}</small>
              <span className="catpick"><select aria-label={`Kategori för ${r.text}`} value={cat(r)} onChange={(e: { target: HTMLSelectElement }) => setCats(new Map(cats).set(r.hash, e.target.value))}>{all.filter((c) => INCOME_IDS.has(c.id) === r.amount > 0).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><Icon name="down" size={16} /></span></span>
              <b className={cx('num', r.amount > 0 && 'plus')}>{r.amount > 0 ? '+' : ''}{formatKr(Math.abs(r.amount))}</b></span><button type="button" className="punch" aria-pressed={on} aria-label={`${r.text}, ta med`} onClick={() => flip(offTx, setOffTx, r.hash)}><Icon name="check" size={18} /></button></li>); })}</ul>
        {p.rest.length > limit && <Button full onClick={() => setLimit(limit + 200)}>Visa fler</Button>}
      </Section>}
      {p.same.length > 0 && <Section title="Har du redan"><p className="sheet-text">Du har bockat av eller skrivit in de här själv. De läggs inte in en gång till.</p>
        <ul className="occs">{p.same.map((x) => <li key={x.row.hash} className="occ occ-same"><span className="occ-main"><CategoryIcon id={x.occ?.bill.category ?? x.txn!.category} /><span className="occ-text"><b>{x.occ?.bill.name ?? (x.txn!.text || x.row.text)}</b><small>{formatDate(x.row.date, today)}</small></span><b className="num">{formatKr(Math.abs(x.row.amount))}</b></span>
          <button type="button" className="iconbtn" aria-label={`Lägg in ${x.row.text} ändå`} onClick={() => setP({ ...p, same: p.same.filter((y) => y !== x), rest: [...p.rest, x.row] })}><Icon name="plus" size={20} /></button></li>)}</ul>
      </Section>}
      {!p.matches.length && !p.rest.length && !p.same.length && <p className="lead">Allt i filen finns redan i appen.</p>}
      {(p.known > 0 || p.skipped > 0) && <p className="aside-line">{[p.known > 0 && `${p.known} rader fanns redan`, p.skipped > 0 && `${p.skipped} rader utan datum eller belopp hoppades över`].filter(Boolean).join(', ')}.</p>}
    </Sheet>
  );
}
