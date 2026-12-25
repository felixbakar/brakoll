import { useMemo, useState } from 'react';
import { categoryOf } from '../core/categories.ts';
import { addMonthKey, formatDate, monthName } from '../core/dates.ts';
import { formatKr, formatKrRounded, type Ore } from '../core/money.ts';
import { periodOf } from '../core/period.ts';
import { monthReport } from '../core/report.ts';
import { useApp } from '../data/store.ts';
import { CategoryIcon, cx, Empty, Page, Section } from './parts.tsx';
import { MonthNav } from './home.tsx';
import { OccSheet } from './occ.tsx';
import { go, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';
import { TxnRow } from './txn.tsx';

let next: string | null = null;
/** Opens the report on a certain month. */
export function openReport(key: string): void { next = key; go('mer/manadsrapport'); }

export function ReportPage() {
  const { data, recs, today } = useApp();
  const now = periodOf(today, data.settings.periodDay);
  const [key, setKey] = useState(() => { const k = next ?? now; next = null; return k; });
  const r = useMemo(() => monthReport(data, recs, key, today), [data, recs, key, today]);
  const going = key === now, name = monthName(key, today), was = r.before, diff = was ? r.cost - (was.myBills + was.spent) : 0;
  const empty = !r.income && !r.cost;
  return (
    <Page title="Månadsrapport" backTo="mer">
      <MonthNav value={key} onChange={setKey} />
      {empty ? <Empty icon="chart" title={`Inget från ${name}`} text="Här står vad som kom in, vart det gick och vad som ändrades sedan månaden innan." /> : <>
        <div className="verdict">
          <span className="hero-label">{!r.income ? (going ? 'Kostat hittills' : 'Månaden kostade') : r.over < 0 ? (going ? 'Fattas så här långt' : 'Det fattades') : going ? 'Över så här långt' : 'Det blev över'}</span>
          <b className={cx('hero-sum num', r.income > 0 && r.over < 0 && 'minus')}>{formatKrRounded(Math.abs(r.income ? r.over : r.cost))}</b>
          {was && <span className="hero-sub">{Math.abs(diff) < 5000 ? 'Kostade lika mycket som månaden innan' : `${formatKrRounded(Math.abs(diff))} ${diff > 0 ? 'dyrare' : 'billigare'} än ${monthName(addMonthKey(key, -1), today)}`}</span>}
        </div>
        <Flow income={r.income} steps={[['Räkningar', r.sum.myBills, 'var(--chart-1)'], ['Köp', r.sum.spent, 'var(--amber-fill)'], [going ? 'Sparande' : 'Sparat', r.saved, '#b49bff']]} over={r.over} />
        {r.changes.length > 0 && <Section title={`Jämfört med ${monthName(addMonthKey(key, -1), today)}`}><ul className="occs">{r.changes.map((x) => (
          <li key={x.id} className="occ"><span className="occ-main occ-flat"><CategoryIcon id={x.id} /><span className="occ-text"><b>{categoryOf(x.id, data.settings.categories).name}</b><small className="num">{x.now ? formatKrRounded(x.now) : 'Inget den här gången'}</small></span><b className={cx('num', x.diff > 0 ? 'minus' : 'plus')}>{x.diff > 0 ? '+' : '−'}{formatKrRounded(Math.abs(x.diff))}</b></span></li>))}</ul></Section>}
        {r.top.length > 0 && <Section title="Största köpen"><ul className="occs">{r.top.map((t) => <TxnRow key={t.id} t={t} />)}</ul></Section>}
        {(r.quiet || r.raises.length > 0 || r.late.length > 0) && <Section title="Värt att veta"><ul className="tips">
          {r.quiet && <li><div className="insight"><span className="insight-n num">{r.quiet.free}</span><span><b>{r.quiet.free === 1 ? 'dag' : 'dagar'} utan köp</b><small>Av {r.quiet.of} {going ? 'hittills' : 'dagar'}</small></span></div></li>}
          {r.raises.map((x) => <li key={x.id}><button type="button" className="insight" onClick={() => go('rakning/' + x.id)}><CategoryIcon id={data.bills.find((b) => b.id === x.id)?.category ?? 'ovrigt'} /><span><b>{x.name} höjdes</b><small className="num">Från {formatKr(x.from)} till {formatKr(x.to)}</small></span></button></li>)}
          {r.late.map((o) => <li key={o.id}><button type="button" className="insight" onClick={() => openSheet(<OccSheet id={o.id} due={o.due} />)}><CategoryIcon id={o.bill.category} /><span><b>{o.bill.name} betalades sent</b><small>{formatDate(o.rec!.paidOn!, today)}, förföll {formatDate(o.due, today)}</small></span></button></li>)}
        </ul></Section>}
        {going && <p className="aside-line"><Icon name="info" size={16} /> Månaden pågår. Räkningar som inte är betalda än är medräknade.</p>}
      </>}
    </Page>
  );
}

/** The salary as a full bar, and what takes a bite out of it, one step at a time. */
function Flow({ income, steps, over }: { income: Ore; steps: [string, Ore, string][]; over: Ore }) {
  const used = steps.reduce((a, s) => a + s[1], 0), max = Math.max(income, used, 1), pct = (v: number) => `${(Math.max(0, v) / max) * 100}%`;
  let left = Math.max(income, used);
  const row = (name: string, v: Ore, from: Ore, color: string, sign = '') => <li key={name}><span>{name}</span><b className="num">{sign}{formatKrRounded(Math.abs(v))}</b><i><em style={{ marginLeft: pct(from), width: pct(Math.abs(v)), '--c': color }} /></i></li>;
  return (
    <ul className="flow">
      {income > 0 && row('Kom in', income, 0, 'var(--good-2)')}
      {steps.filter((s) => s[1] > 0).map(([name, v, color]) => { left -= v; return row(name, v, left, color, income ? '−' : ''); })}
      {income > 0 && row(over < 0 ? 'Fattas' : 'Över', over, 0, over < 0 ? 'var(--red-fill)' : 'var(--good-2)')}
    </ul>
  );
}
