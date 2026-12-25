import { useMemo, useState } from 'react';
import { isAutomatic, occurrences, overdue, type Occ } from '../core/bills.ts';
import { addDays, addMonthKey, diffDays, formatDate, monthName, relative, type MonthKey } from '../core/dates.ts';
import { forecast, insights, summarize, type Insight } from '../core/economy.ts';
import { formatKr, formatKrRounded } from '../core/money.ts';
import { periodOf } from '../core/period.ts';
import { demoData } from '../data/demo.ts';
import { enterDemo, useApp } from '../data/store.ts';
import { BillForm, PasteSheet } from './bill-form.tsx';
import { ScanSheet } from './scan.tsx';
import { ForecastChart } from './charts.tsx';
import { ImportSheet } from './import.tsx';
import { RestoreSheet, backupAge } from './backup.tsx';
import { OccList, OccSheet, PayRound, sumOf, whenText } from './occ.tsx';
import { Button, cx, IconButton, Page, Section } from './parts.tsx';
import { go, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** One stub per bill: the month at a glance, and the shortest way to any of them. */
export function Stubs({ list }: { list: Occ[] }) {
  const { today } = useApp();
  if (!list.length) return null;
  return (
    <ul className={cx('stubs', list.length > 14 && 'stubs-tight')} aria-label="Månadens räkningar">
      {list.map((o) => (
        <li key={o.id}><button type="button" className={cx('stub', 'stub-' + o.status)} aria-label={`${o.bill.name}, ${formatKr(o.amount)}, ${whenText(o, today)}`} onClick={() => openSheet(<OccSheet id={o.id} due={o.due} />)}>{o.status === 'paid' && <Icon name="check" size={14} />}</button></li>
      ))}
    </ul>
  );
}

export function MonthNav({ value, onChange }: { value: MonthKey; onChange: (k: MonthKey) => void }) {
  const { today, data } = useApp();
  const now = periodOf(today, data.settings.periodDay);
  return (
    <div className="monthnav">
      <IconButton icon="left" label="Förra månaden" onClick={() => onChange(addMonthKey(value, -1))} />
      <button type="button" className="monthnav-name" onClick={() => onChange(now)} aria-label={value === now ? cap(monthName(value, today)) : `${monthName(value, today)}. Gå till nuvarande månad`}><span aria-live="polite">{cap(monthName(value, today))}</span></button>
      <IconButton icon="right" label="Nästa månad" onClick={() => onChange(addMonthKey(value, 1))} />
    </div>
  );
}

export function HomePage() {
  const s = useApp();
  const { data, recs, today } = s;
  const now = periodOf(today, data.settings.periodDay);
  const [key, setKey] = useState<MonthKey>(now);
  const sum = useMemo(() => summarize(data, recs, key, today), [data, recs, key, today]);
  const late = useMemo(() => overdue(data.bills, recs, today), [data.bills, recs, today]);
  const next = useMemo(() => occurrences(data.bills, recs, addDays(today, -7), addDays(today, 45), today, data.settings.soonDays).filter((o) => o.bill.kind === 'bill' && (o.status === 'soon' || o.status === 'upcoming')), [data, recs, today]);
  const fc = useMemo(() => forecast(data, recs, today, 45), [data, recs, today]);
  const tips = useMemo(() => insights(data, recs, today, { kr: formatKr, date: (d) => formatDate(d, today) }), [data, recs, today]);

  if (!data.bills.some((b) => !b.deletedAt) && !data.txns.some((t) => !t.deletedAt)) return <Welcome />;

  const done = sum.activeCount > 0 && sum.paidCount === sum.activeCount;
  const hasEconomy = sum.income + sum.extraIncome > 0;
  const soon = next.filter((o) => o.status === 'soon');
  // What needs doing and what happens by itself are different questions.
  const act = soon.filter((o) => !isAutomatic(o.bill)), auto = soon.filter((o) => isAutomatic(o.bill));
  const later = act.length || late.length ? [] : next.filter((o) => !isAutomatic(o.bill) && o.status === 'upcoming').slice(0, 3);
  const age = backupAge(data.settings.lastBackup);
  return (
    <main className="page page-home">
      <h1 className="sr">Bra koll</h1>
      <div className="envelope">
        <MonthNav value={key} onChange={setKey} />
        <section className="slip hero" aria-label={monthName(key, today)}>
          {sum.activeCount === 0
            ? <><p className="hero-label">Inga räkningar i {monthName(key, today)}</p><p className="hero-sum num">0 kr</p></>
            : <>
              <p className="hero-label">{done ? 'Allt är betalt' : 'Kvar att betala'}</p>
              <p className="hero-sum num">{formatKr(done ? sum.billTotal : sum.billLeft)}</p>
              <p className="hero-sub">{sum.paidCount} av {sum.activeCount} betalda{done ? '' : `, totalt ${formatKr(sum.billTotal)}`}</p>
              {done && <div className="stamp stamp-hero" aria-hidden="true"><b>Betalt</b><span>{monthName(key, today)}</span></div>}
              <Stubs list={sum.bills.filter((o) => o.status !== 'skipped')} />
            </>}
          {hasEconomy && <div className="tear">
            <div><small>{sum.left < 0 ? 'Fattas efter allt' : 'Över efter allt'}</small><b className={cx('num', sum.left < 0 && 'minus')}>{formatKrRounded(Math.abs(sum.left))}</b></div>
            {sum.daysLeft > 0 && sum.left > 0 && key === now
              ? <div><small>Per dag i {sum.daysLeft} {sum.daysLeft === 1 ? 'dag' : 'dagar'}</small><b className="num">{formatKrRounded(sum.perDay)}</b></div>
              : <div><small>In denna månad</small><b className="num">{formatKrRounded(sum.income + sum.extraIncome)}</b></div>}
          </div>}
        </section>
      </div>

      {late.length > 0 && <Section title={late.length === 1 ? 'Försenad räkning' : `${late.length} försenade räkningar`} aside={formatKr(sumOf(late))} tone="bad"><OccList list={late} /></Section>}

      {act.length > 0 && <Section title="Betala nu" aside={formatKr(sumOf(act))}><OccList list={act} />{act.length + late.length > 1 && <Button full icon="right" onClick={() => openSheet(<PayRound list={[...late, ...act]} />)}>Betala {act.length + late.length} räkningar i tur och ordning</Button>}</Section>}
      {later.length > 0 && <Section title="Härnäst" aside={relative(later[0].payBy, today)}><OccList list={later} /></Section>}
      {auto.length > 0 && <Section title="Dras av sig själv" aside={formatKr(sumOf(auto))}><OccList list={auto} /></Section>}

      {fc ? <Section title="Så länge räcker pengarna" aside={<button type="button" className="textlink" onClick={() => go('analys')}>Hela prognosen</button>}>
        <p className="lead">{fc.low.balance < 0 ? <>Kontot går på minus <b>{formatDate(fc.points.find((p) => p.balance < 0)!.date, today)}</b>.</> : <>Som lägst har du <b className="num">{formatKrRounded(fc.low.balance)}</b>, {formatDate(fc.low.date, today)}.</>}</p>
        <ForecastChart f={fc} floor={data.settings.floor} compact />
      </Section>
        : <button type="button" className="tip" onClick={() => go('analys')}><Icon name="chart" /><span>Fyll i vad du har på kontot, så visar appen hur länge pengarna räcker. <b>Fyll i saldo</b></span></button>}

      {tips.length > 0 && <Section title="Värt att veta"><Tips list={tips} /></Section>}

      {!s.demo && age !== null && age > 14 && data.bills.length > 2 && <button type="button" className="tip" onClick={() => go('mer/backup')}><Icon name="download" /><span>{data.settings.lastBackup ? `Senaste backupen är ${age} dagar gammal.` : 'Du har ingen backup än. Allt finns bara i den här telefonen.'} <b>Spara en backup</b></span></button>}
    </main>
  );
}

function Tips({ list }: { list: Insight[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 3);
  return <>
    <ul className="tips">{shown.map((t) => <li key={t.id}><button type="button" className={'insight insight-' + t.tone} onClick={() => t.go && go(t.go.replace(/^bill\//, 'rakning/'))}><Icon name={t.tone === 'good' ? 'check' : t.tone === 'info' ? 'info' : 'warn'} /><span><b>{t.title}</b><small>{t.body}</small></span></button></li>)}</ul>
    {list.length > 3 && !all && <Button full onClick={() => setAll(true)}>Visa {list.length - 3} till</Button>}
  </>;
}

function Welcome() {
  const { today, demo } = useApp();
  return (
    <Page title="Hem">
      <div className="envelope envelope-welcome">
        <section className="slip hero">
          <h2 className="welcome-title">Lägg in din första räkning</h2>
          <p className="hero-sub">Sedan ser du varje månad vad som är betalt, vad som är kvar och när det ska betalas.</p>
          <div className="welcome-actions">
            <Button kind="main" full icon="plus" onClick={() => openSheet(<BillForm />)}>Lägg till räkning</Button>
            <Button full icon="qr" onClick={() => openSheet(<ScanSheet />)}>Skanna QR-koden på fakturan</Button>
            <Button full icon="paste" onClick={() => openSheet(<PasteSheet />)}>Klistra in en faktura</Button>
            <Button full icon="upload" onClick={() => openSheet(<ImportSheet />)}>Läs in från banken</Button>
          </div>
        </section>
      </div>
      <div className="welcome-more">
        {!demo && <button type="button" className="textlink" onClick={() => void enterDemo(demoData(today))}>Titta på ett exempel först</button>}
        <button type="button" className="textlink" onClick={() => openSheet(<RestoreSheet />)}>Läs in en backup</button>
      </div>
      <p className="privacy"><Icon name="lock" size={18} />Allt sparas bara i den här telefonen. Appen kan inte skicka dina uppgifter någonstans.</p>
    </Page>
  );
}

export function daysUntil(a: string, b: string) { return diffDays(a, b); }
