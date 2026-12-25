import { useMemo, useState } from 'react';
import { currentTerm, occurrences } from '../core/bills.ts';
import { timesPerYear } from '../core/recurrence.ts';
import { categoryColor, categoryOf } from '../core/categories.ts';
import { addMonthKey, formatDate, isISO, MONTHS_SHORT, monthName } from '../core/dates.ts';
import { balanceToday, byCategory, forecast, mineOf, monthTotals, usualSpend } from '../core/economy.ts';
import { formatKr, formatKrRounded, toInput } from '../core/money.ts';
import { periodOf, periodRange } from '../core/period.ts';
import { toCsv } from '../core/export-csv.ts';
import { updateSettings, useApp } from '../data/store.ts';
import { Bars, Columns, ForecastChart } from './charts.tsx';
import { OccList } from './occ.tsx';
import { Donut } from './rings.tsx';
import { AmountField, Button, cx, DateField, Empty, giveFile, Page, Section, Segments, SelectField, Sheet, useAmount } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';
import { TxnRow } from './txn.tsx';
import { Icon } from './icons.tsx';

type View = 'prognos' | 'manader' | 'kategorier';
let lastView: View = 'prognos';

export function AnalysisPage() {
  const [view, setView] = useState<View>(lastView);
  return (
    <Page title="Analys">
      <Segments label="Visa" value={view} onChange={(v) => { lastView = v; setView(v); }} options={[['prognos', 'Prognos'], ['manader', 'Månader'], ['kategorier', 'Kategorier']]} />
      {view === 'prognos' && <ForecastView />}
      {view === 'manader' && <MonthsView />}
      {view === 'kategorier' && <CategoriesView />}
    </Page>
  );
}

function BalanceSheet() {
  const { data, recs, today } = useApp();
  const a = useAmount(balanceToday(data, recs, today)), d = useAmount(data.settings.dailySpend > 0 ? data.settings.dailySpend : data.settings.dailySpend < 0 ? 0 : null), f = useAmount(data.settings.floor || null);
  const usual = usualSpend(data, today);
  return (
    <Sheet title="Vad har du på kontot?" footer={<Button kind="main" full disabled={a.value === null} onClick={() => { closeSheet(); void updateSettings({ balance: { amount: a.value!, date: today, at: Date.now() }, dailySpend: d.value === null ? 0 : d.value || -1, floor: Math.max(0, f.value ?? 0) }, 'Prognosen är uppdaterad'); }}>Spara</Button>}>
      <AmountField label="Saldo just nu" value={a.text} onChange={a.setText} big allowNegative hint="Titta i bankappen. Räkningar du bockar av och köp du lägger in räknas av efter det här." />
      <AmountField label="Vardagsköp per dag" value={d.text} onChange={d.setText} placeholder={usual ? toInput(usual) : undefined} hint={usual ? `Mat, kläder och annat. Lämna tomt, så räknar appen med ${formatKrRounded(usual)}, som är ditt snitt just nu.` : 'Mat, kläder och annat som inte är räkningar.'} />
      <AmountField label="Varna när kontot går under" value={f.text} onChange={f.setText} hint="Lämna tomt om du bara vill ha varning vid minus." />
    </Sheet>
  );
}

function ForecastView() {
  const { data, recs, today } = useApp();
  const [days, setDays] = useState<'30' | '60' | '90' | '180'>('60');
  const [test, setTest] = useState<{ amount: number; date: string } | null>(null);
  const f = useMemo(() => forecast(data, recs, today, Number(days), test && isISO(test.date) ? [{ name: 'Köpet du testar', amount: -test.amount, date: test.date }] : []), [data, recs, today, days, test]);
  if (!f) return <Empty icon="chart" title="Se hur länge pengarna räcker" text="Fyll i vad du har på kontot. Appen räknar sedan med lön, räkningar och vardagsköp dag för dag."><Button kind="main" onClick={() => openSheet(<BalanceSheet />)}>Fyll i saldo</Button></Empty>;
  const events = f.points.filter((p) => p.events.length);
  const firstMinus = f.points.find((p) => p.balance < 0);
  const under = !firstMinus && f.low.balance < data.settings.floor;
  return <>
    <div className="tiles">
      <button type="button" className="tile tile-btn" onClick={() => openSheet(<BalanceSheet />)}><small>På kontot nu</small><b className="num">{formatKrRounded(f.start)}</b><span className="textlink">Ändra</span></button>
      <div className="tile"><small>Som lägst</small><b className={cx('num', f.low.balance < 0 && 'minus')}>{formatKrRounded(f.low.balance)}</b><span>{formatDate(f.low.date, today)}</span></div>
    </div>
    {firstMinus ? <p className="note note-bad"><Icon name="warn" size={18} />Kontot går på minus {formatDate(firstMinus.date, today)}.</p> : under ? <p className="note note-bad"><Icon name="warn" size={18} />Kontot går under din gräns på {formatKr(data.settings.floor)}.</p> : null}
    <Segments label="Hur långt fram" value={days} onChange={setDays} options={[['30', '30 dagar'], ['60', '60'], ['90', '90'], ['180', '180']]} />
    <ForecastChart f={f} floor={data.settings.floor} />
    <p className="aside-line">{f.daily ? <>Räknat med {formatKrRounded(f.daily)} om dagen för vardagsköp. </> : <>Vardagsköp är inte medräknade. </>}<button type="button" className="textlink" onClick={() => openSheet(<BalanceSheet />)}>Ändra</button></p>
    <Afford test={test} onTest={setTest} />
    <Section title="Dag för dag">
      {events.length ? <ul className="ledger">{events.map((p) => <li key={p.date}><span className="ledger-day">{formatDate(p.date, today)}</span><span className="ledger-what">{p.events.map((e, i) => <span key={i}><span>{e.name}</span><b className={cx('num', e.amount > 0 && 'plus')}>{e.amount > 0 ? '+' : ''}{formatKr(e.amount)}</b></span>)}</span><span className={cx('ledger-left num', p.balance < 0 && 'minus')}>{formatKrRounded(p.balance)}</span></li>)}</ul> : <p className="lead">Inga räkningar eller inkomster under perioden.</p>}
    </Section>
  </>;
}

function Afford({ test, onTest }: { test: { amount: number; date: string } | null; onTest: (t: { amount: number; date: string } | null) => void }) {
  const { today, data, recs } = useApp();
  const a = useAmount(test?.amount ?? null);
  const [date, setDate] = useState<string>(test?.date ?? today);
  const run = (amount: number | null, d: string) => onTest(amount && amount > 0 && isISO(d) && d >= today ? { amount, date: d } : null);
  const base = forecast(data, recs, today, 60), after = test && isISO(test.date) ? forecast(data, recs, today, 60, [{ name: '', amount: -test.amount, date: test.date }]) : null;
  const floor = data.settings.floor;
  return (
    <Section title="Har jag råd?">
      <div className="pair">
        <AmountField label="Det kostar" value={a.text} onChange={(v) => { a.setText(v); const n = Number(v.replace(/\s/g, '').replace(',', '.')); run(Number.isFinite(n) ? Math.round(n * 100) : null, date); }} />
        <DateField label="Köper den" value={date} onChange={(v) => { setDate(v); run(a.value, v); }} />
      </div>
      <div aria-live="polite">{after && base && (after.low.balance >= floor
        ? <p className="note note-good"><Icon name="check" size={18} /><span>Ja. Som lägst har du {formatKrRounded(after.low.balance)} kvar, {formatDate(after.low.date, today)}.</span></p>
        : base.low.balance < floor ? <p className="note note-bad"><Icon name="warn" size={18} /><span>Nej. Kontot går redan under {floor ? 'din gräns' : 'noll'}, och med köpet blir det {formatKrRounded(after.low.balance)} som lägst.</span></p>
          : <p className="note note-bad"><Icon name="warn" size={18} /><span>Inte då. Kontot skulle vara nere på {formatKrRounded(after.low.balance)} {formatDate(after.low.date, today)}.</span></p>)}</div>
    </Section>
  );
}

function MonthsView() {
  const { data, recs, today } = useApp();
  const now = periodOf(today, data.settings.periodDay);
  const [what, setWhat] = useState<'bills' | 'spent' | 'left' | 'ahead'>('bills');
  const [cat, setCat] = useState('');
  const [picked, setPicked] = useState(now);
  const rows = useMemo(() => monthTotals(data, recs, now, 12, today, cat || undefined), [data, recs, now, cat, today]);
  const val = (m: (typeof rows)[number]) => (what === 'bills' ? m.bills : what === 'spent' ? m.spent : m.income - m.bills - m.spent);
  const cur = rows.find((r) => r.key === picked) ?? rows[rows.length - 1];
  const withData = rows.filter((r) => r.bills || r.spent || r.income), done = withData.filter((r) => r.key !== now);
  const avg = done.length ? done.reduce((s, r) => s + val(r), 0) / done.length : 0;
  const year = today.slice(0, 4);
  const cats = [...new Set([...data.bills.filter((b) => !b.deletedAt && b.kind === 'bill').map((b) => b.category), ...data.txns.filter((t) => !t.deletedAt && t.kind === 'expense').map((t) => t.category)])].map((id) => categoryOf(id, data.settings.categories)).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  const exportYear = () => void giveFile(`brakoll-${year}.csv`, 'text/csv', toCsv({ ...data, txns: data.txns.filter((t) => t.date.startsWith(year)) }, occurrences(data.bills, recs, `${year}-01-01`, `${year}-12-31`, today)));
  return <>
    <Segments label="Visa" value={what} onChange={setWhat} options={[['bills', 'Räkningar'], ['spent', 'Utgifter'], ['left', 'Över'], ['ahead', 'Framåt']]} />
    {what === 'ahead' ? <AheadView now={now} /> : <>
    {what !== 'left' && <SelectField label="Kategori" value={cat} onChange={setCat} options={[['', 'Alla kategorier'], ...cats.map((c) => [c.id, c.name] as [string, string])]} />}
    <Columns label="Tolv månader" picked={picked} onPick={setPicked} data={rows.map((r) => ({ key: r.key, label: MONTHS_SHORT[Number(r.key.slice(5)) - 1].slice(0, 3), full: monthName(r.key, today), value: val(r) }))} />
    <p className="aside-line">Snitt per månad {formatKrRounded(avg)}{done.length < 11 && done.length > 0 ? `, räknat på ${done.length} mån` : ''}</p>
    <Section title={monthName(cur.key, today).replace(/^./, (c) => c.toUpperCase())}>
      <dl className="facts facts-num">
        <div><dt>In</dt><dd className="num">{formatKr(cur.income)}</dd></div><div><dt>Räkningar, din del</dt><dd className="num">{formatKr(cur.bills)}</dd></div>
        <div><dt>Utgifter</dt><dd className="num">{formatKr(cur.spent)}</dd></div><div><dt>Över</dt><dd className={cx('num', cur.income - cur.bills - cur.spent < 0 && 'minus')}>{formatKr(cur.income - cur.bills - cur.spent)}</dd></div>
      </dl>
    </Section>
    <Button icon="download" onClick={exportYear}>Spara {year} som Excel-fil (CSV)</Button>
    </>}
  </>;
}

/** What the bills will cost month by month for a year, so that the expensive ones are no surprise. */
function AheadView({ now }: { now: string }) {
  const { data, recs, today } = useApp();
  const [picked, setPicked] = useState('');
  const rows = useMemo(() => monthTotals(data, recs, addMonthKey(now, 11), 12, today), [data, recs, now, today]);
  const costs = rows.map((r) => r.bills), top = rows.reduce((a, r) => (r.bills > a.bills ? r : a)), usual = [...costs].sort((a, b) => a - b)[5];
  const key = picked || top.key, { from, to } = periodRange(key, data.settings.periodDay), cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
  const list = occurrences(data.bills.filter((b) => b.kind === 'bill'), recs, from, to, today, data.settings.soonDays).filter((o) => o.status !== 'skipped').sort((a, b) => b.mine - a.mine);
  const rare = list.filter((o) => { const t = currentTerm(o.bill, o.nominal), n = timesPerYear(t.unit, t.every); return n < 12; });
  if (!costs.some(Boolean)) return <Empty icon="calendar" title="Inget planerat än" text="Lägg in dina räkningar, så ser du vad varje månad det kommande året kostar." />;
  return <>
    <Columns label="Kommande tolv månader" picked={key} onPick={setPicked} data={rows.map((r) => ({ key: r.key, label: MONTHS_SHORT[Number(r.key.slice(5)) - 1].slice(0, 3), full: monthName(r.key, today), value: r.bills }))} />
    {top.bills > usual * 1.05 && top.bills - usual >= 10000 ? <p className="lead"><b>{cap(monthName(top.key, today))} blir dyrast</b> med {formatKrRounded(top.bills)}, {formatKrRounded(top.bills - usual)} mer än en vanlig månad.</p> : <p className="lead">Månaderna kostar ungefär lika mycket, runt {formatKrRounded(usual)}.</p>}
    {rare.length > 0 && <Section title={`Extra i ${monthName(key, today)}`} aside={formatKr(rare.reduce((a, o) => a + o.mine, 0))}><OccList list={rare} /></Section>}
    <Section title={rare.length ? 'Som varje månad' : cap(monthName(key, today))} aside={formatKr(list.filter((o) => !rare.includes(o)).reduce((a, o) => a + o.mine, 0))}><OccList list={list.filter((o) => !rare.includes(o))} /></Section>
  </>;
}

function CategoriesView() {
  const { data, recs, today } = useApp();
  const now = periodOf(today, data.settings.periodDay);
  const [span, setSpan] = useState<'nu' | 'forra' | 'ar'>('nu');
  const r = span === 'ar' ? { from: periodRange(addMonthKey(now, -11), data.settings.periodDay).from, to: periodRange(now, data.settings.periodDay).to } : periodRange(span === 'nu' ? now : addMonthKey(now, -1), data.settings.periodDay);
  const rows = byCategory(data, recs, r.from, r.to, today);
  const total = rows.reduce((s, x) => s + x.amount, 0);
  const open = (id: string) => openSheet(<CategorySheet id={id} from={r.from} to={r.to} />);
  return <>
    <Segments label="Period" value={span} onChange={setSpan} options={[['nu', 'Nu'], ['forra', 'Förra'], ['ar', '12 månader']]} />
    {rows.length ? <><Donut data={rows.map((x) => ({ id: x.id, name: categoryOf(x.id, data.settings.categories).name, value: x.amount, color: categoryColor(x.id) }))}><span className="hero-label">Din del</span><b className="hero-sum num">{formatKrRounded(total)}</b></Donut>
      <Bars onPick={open} data={rows.map((x) => ({ id: x.id, name: categoryOf(x.id, data.settings.categories).name, value: x.amount, note: `${Math.round((x.amount / total) * 100)} %` }))} /></>
      : <Empty icon="chart" title="Inget att visa än" text="Räkningar och utgifter i perioden delas upp här." />}
  </>;
}

function CategorySheet({ id, from, to }: { id: string; from: string; to: string }) {
  const { data, recs, today } = useApp();
  const occ = occurrences(data.bills.filter((b) => b.category === id && b.kind === 'bill'), recs, from, to, today).filter((o) => o.status !== 'skipped').reverse();
  const tx = data.txns.filter((t) => !t.deletedAt && t.kind === 'expense' && t.category === id && t.date >= from && t.date <= to).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Sheet title={categoryOf(id, data.settings.categories).name}>
      {occ.length > 0 && <Section title="Räkningar" aside={formatKr(occ.reduce((s, o) => s + o.mine, 0))}><OccList list={occ} /></Section>}
      {tx.length > 0 && <Section title="Utgifter" aside={formatKr(tx.reduce((s, t) => s + mineOf(t), 0))}><ul className="occs">{tx.slice(0, 200).map((t) => <TxnRow key={t.id} t={t} />)}</ul></Section>}
    </Sheet>
  );
}
