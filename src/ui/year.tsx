import { useMemo, useState } from 'react';
import { categoryOf } from '../core/categories.ts';
import { monthName } from '../core/dates.ts';
import { yearReview } from '../core/economy.ts';
import { formatKr, formatKrRounded } from '../core/money.ts';
import { useApp } from '../data/store.ts';
import { Bars } from './charts.tsx';
import { cx, Empty, Page, Section, Segments } from './parts.tsx';
import { go } from './shell.ts';
import { Icon } from './icons.tsx';

export function YearPage() {
  const { data, recs, today } = useApp();
  const now = Number(today.slice(0, 4));
  const [year, setYear] = useState(String(now));
  const r = useMemo(() => yearReview(data, recs, year, today), [data, recs, year, today]);
  const before = useMemo(() => yearReview(data, recs, String(Number(year) - 1), today), [data, recs, year, today]);
  const cost = r.billTotal + r.spent, was = before.billTotal + before.spent;
  const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
  const facts: [string, string, string?][] = [
    ...(r.dearest ? [['Dyraste månaden', cap(monthName(r.dearest.key, `${year}-01-01`)), formatKrRounded(r.dearest.amount)] as [string, string, string]] : []),
    ...(r.cheapest ? [['Billigaste månaden', cap(monthName(r.cheapest.key, `${year}-01-01`)), formatKrRounded(r.cheapest.amount)] as [string, string, string]] : []),
    ...(r.biggest ? [['Största räkningen', r.biggest.name, formatKrRounded(r.biggest.amount)] as [string, string, string]] : []),
    ...(r.saved ? [['Sparat', formatKrRounded(r.saved)] as [string, string]] : []),
  ];
  return (
    <Page title="Årskoll" backTo="mer">
      <Segments label="År" value={year} onChange={setYear} options={[now - 2, now - 1, now].map((y) => [String(y), String(y)])} />
      {!r.count && !r.spent ? <Empty icon="calendar" title={`Inget från ${year}`} text="Här samlas året när du har betalat räkningar eller lagt in utgifter." /> : <>
        <div className="tiles">
          <div className="tile"><small>Kostat totalt</small><b className="num">{formatKrRounded(cost)}</b>{was > 0 && before.count > 0 && <span className={cx(cost > was && 'minus')}>{formatKrRounded(Math.abs(cost - was))} {cost > was ? 'mer' : 'mindre'} än {Number(year) - 1}</span>}</div>
          <div className="tile"><small>Betalda räkningar</small><b className="num">{r.count}</b><span>{formatKrRounded(r.billTotal)}</span></div>
        </div>
        {r.onTime !== null && <p className={cx('note', r.onTime >= 0.9 ? 'note-good' : '')}><Icon name={r.onTime >= 0.9 ? 'check' : 'info'} size={18} /><span>{r.onTime === 1 ? 'Alla räkningar du betalade själv var i tid.' : `${Math.round(r.onTime * 100)} % av räkningarna du betalade själv var i tid.`}</span></p>}
        {facts.length > 0 && <Section title="Året i siffror"><dl className="facts">{facts.map(([k, v, x]) => <div key={k}><dt>{k}</dt><dd>{v}{x && <span className="fact-sub num">{x}</span>}</dd></div>)}</dl></Section>}
        {r.raises.length > 0 && <Section title="Höjda priser"><ul className="occs">{r.raises.map((x) => <li key={x.id}><button type="button" className="txn" onClick={() => go('rakning/' + x.id)}><span className="occ-text"><b>{x.name}</b><small className="num">Från {formatKr(x.from)} till {formatKr(x.to)}</small></span><b className="num">+{formatKr(x.to - x.from)}</b></button></li>)}</ul></Section>}
        {r.categories.length > 0 && <Section title="Dit pengarna gick"><Bars data={r.categories.slice(0, 10).map((c) => ({ id: c.id, name: categoryOf(c.id, data.settings.categories).name, value: c.amount, note: `${Math.round((c.amount / cost) * 100)} %` }))} /></Section>}
      </>}
    </Page>
  );
}
