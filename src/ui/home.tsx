import { useEffect, useMemo, useState } from 'react';
import { isAutomatic, occurrences, overdue } from '../core/bills.ts';
import { categoryColor } from '../core/categories.ts';
import { addDays, addMonthKey, diffDays, formatDate, monthName, relative, type MonthKey } from '../core/dates.ts';
import { forecast, insights, summarize, type Insight } from '../core/economy.ts';
import { formatKr, formatKrRounded } from '../core/money.ts';
import { periodOf } from '../core/period.ts';
import { paydayPlan } from '../core/plan.ts';
import { freshReport } from '../core/report.ts';
import { demoData } from '../data/demo.ts';
import { enterDemo, useApp } from '../data/store.ts';
import { ScanSheet } from './scan.tsx';
import { ForecastChart } from './charts.tsx';
import { ImportSheet } from './import.tsx';
import { InstallTip } from './install.tsx';
import { RestoreSheet, backupAge } from './backup.tsx';
import { OccList, OccSheet, PaySheet, PayRound, sumOf } from './occ.tsx';
import { SearchSheet } from './search.tsx';
import { inTrial, TrialNote } from './trial.tsx';
import { Button, cx, IconButton, Page, Section, Sheet, Tile } from './parts.tsx';
import { MonthStrip } from './rings.tsx';
import { TxnForm } from './txn.tsx';
import { go, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';
import { openReport } from './report.tsx';

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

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

/** Sideways swipes only: anything that looks like scrolling is left alone. */
let touch = { x: 0, y: 0, t: 0 };
export function swipeX(move: (dir: 1 | -1) => void) {
  return {
    start: (e: TouchEvent) => { const p = e.changedTouches[0]; touch = { x: p.clientX, y: p.clientY, t: Date.now() }; },
    end: (e: TouchEvent) => {
      const p = e.changedTouches[0], dx = p.clientX - touch.x, dy = p.clientY - touch.y;
      // The outer edge belongs to the phone's own back gesture.
      if (touch.x > 24 && touch.x < innerWidth - 24 && Math.abs(dx) > 60 && Math.abs(dx) > 2.5 * Math.abs(dy) && Date.now() - touch.t < 700) move(dx < 0 ? 1 : -1);
    },
  };
}

/** Where the month's money goes, line by line, so the figure on the slip can be trusted. */
function MonthSheet({ period }: { period: MonthKey }) {
  const { data, recs, today } = useApp();
  const s = summarize(data, recs, period, today);
  const money = s.income + s.extraIncome, parts = [{ id: 'a', name: 'Räkningar, din del', v: s.myBills }, { id: 'b', name: 'Utgifter', v: s.spent }, { id: 'c', name: 'Sparande', v: s.saving }].filter((p) => p.v > 0);
  const scale = Math.max(money, parts.reduce((t, p) => t + p.v, 0), 1);
  return (
    <Sheet title={cap(monthName(period, today))}>
      <div className="split" role="img" aria-label={parts.map((p) => `${p.name} ${Math.round((p.v / scale) * 100)} procent`).join(', ')}>{parts.map((p) => <i key={p.id} className={'split-' + p.id} style={{ width: `${(p.v / scale) * 100}%` }} />)}</div>
      <dl className="sumup">
        <div><dt>Lön och återkommande</dt><dd className="num">{formatKr(s.income)}</dd></div>
        {s.extraIncome > 0 && <div><dt>Andra inkomster</dt><dd className="num">{formatKr(s.extraIncome)}</dd></div>}
        {parts.map((p) => <div key={p.id}><dt><em className={'split-' + p.id} />{p.name}</dt><dd className="num">{formatKr(-p.v)}</dd></div>)}
        <div className="sumup-total"><dt>{s.left < 0 ? 'Fattas' : 'Över'}</dt><dd className={cx('num', s.left < 0 && 'minus')}>{formatKr(Math.abs(s.left))}</dd></div>
      </dl>
      <p className="sheet-text">{s.daysLeft > 0 && s.left > 0 ? <>Det räcker till <b className="num">{formatKr(Math.floor(s.perDay / 100) * 100)}</b> om dagen i {s.daysLeft} {s.daysLeft === 1 ? 'dag' : 'dagar'}. </> : null}Obetalda räkningar är också med.{s.saving > 0 && ' Sparandet är det du har planerat för dina sparmål.'}</p>
    </Sheet>
  );
}

export function HomePage() {
  const s = useApp();
  const { data, recs, today } = s;
  useEffect(() => { document.title = 'Bra koll'; }, []);
  const now = periodOf(today, data.settings.periodDay);
  const [key, setKey] = useState<MonthKey>(now), [allPaid, setAllPaid] = useState(false);
  const sum = useMemo(() => summarize(data, recs, key, today), [data, recs, key, today]);
  const late = useMemo(() => overdue(data.bills, recs, today), [data.bills, recs, today]);
  const next = useMemo(() => occurrences(data.bills, recs, addDays(today, -7), addDays(today, 45), today, data.settings.soonDays).filter((o) => o.bill.kind === 'bill' && (o.status === 'soon' || o.status === 'upcoming')), [data, recs, today]);
  const ready = useMemo(() => freshReport(data, recs, now, today), [data, recs, now, today]);
  const payday = useMemo(() => { const p = paydayPlan(data, recs, today); return !!p && p.from <= today; }, [data, recs, today]);
  // Money that varies was ticked off with a guess. The plan is only as good as the real amount.
  const guessed = useMemo(() => occurrences(data.bills.filter((b) => b.kind === 'income' && b.variable), recs, addDays(today, -14), addDays(today, 7), today).filter((o) => o.status === 'paid' && o.rec?.approx), [data.bills, recs, today]);
  const fc = useMemo(() => forecast(data, recs, today, 45), [data, recs, today]);
  const tips = useMemo(() => insights(data, recs, today, { kr: formatKr, date: (d) => formatDate(d, today) }), [data, recs, today]);

  if (!data.bills.some((b) => !b.deletedAt) && !data.txns.some((t) => !t.deletedAt)) return <Welcome />;

  const swipe = swipeX((dir) => setKey(addMonthKey(key, dir)));
  const done = sum.activeCount > 0 && sum.paidCount === sum.activeCount;
  const hasEconomy = sum.income + sum.extraIncome > 0;
  const soon = next.filter((o) => o.status === 'soon');
  // What needs doing and what happens by itself are different questions.
  const act = soon.filter((o) => !isAutomatic(o.bill)), auto = soon.filter((o) => isAutomatic(o.bill));
  const later = act.length || late.length ? [] : next.filter((o) => !isAutomatic(o.bill) && o.status === 'upcoming').slice(0, 3);
  const age = backupAge(data.settings.lastBackup);
  const pay = [...late, ...act], big = formatKr(done ? sum.billTotal : sum.billLeft);
  const paid = sum.bills.filter((o) => o.status === 'paid');
  return (
    <main className="page page-home">
      <header className="home-head"><h1 className="sr">Bra koll</h1><MonthNav value={key} onChange={setKey} /><IconButton icon="search" label="Sök" onClick={() => openSheet(<SearchSheet />)} /></header>
      <section className={cx('hero', done && 'hero-done')} aria-label={monthName(key, today)} onTouchStart={swipe.start} onTouchEnd={swipe.end}>
        {sum.activeCount === 0
          ? <><span className="hero-label">Inga räkningar</span><b className="hero-sum num">0 kr</b><span className="hero-sub">i {monthName(key, today)}</span></>
          : <>
            <span className="hero-label">{done ? 'Allt är betalt' : 'Kvar att betala'}</span>
            <b className={cx('hero-sum num', big.length > 11 ? 'hero-longer' : big.length > 8 && 'hero-long')}>{big}</b>
            <MonthStrip list={sum.bills.filter((o) => o.status !== 'skipped')} onOpen={(o) => openSheet(<OccSheet id={o.id} due={o.due} />)} />
            <span className="hero-sub">{sum.paidCount} av {sum.activeCount} betalda</span>
          </>}
        {hasEconomy && <button type="button" className="tear" aria-label="Visa hur det räknas" onClick={() => openSheet(<MonthSheet period={key} />)}>
          <span><small>{sum.left < 0 ? 'Fattas efter allt' : 'Över efter allt'}</small><b className={cx('num', sum.left < 0 && 'minus')}>{formatKrRounded(Math.abs(sum.left))}</b></span>
          {sum.daysLeft > 0 && sum.left > 0 && key === now
            ? <span><small>Per dag i {sum.daysLeft} {sum.daysLeft === 1 ? 'dag' : 'dagar'}</small><b className="num">{formatKrRounded(sum.perDay)}</b></span>
            : <span><small>In denna månad</small><b className="num">{formatKrRounded(sum.income + sum.extraIncome)}</b></span>}
          <Icon name="right" size={18} />
        </button>}
      </section>

      <nav className="quickbar" aria-label="Snabbval">
        <button type="button" className="quick-pay" disabled={!pay.length} onClick={() => openSheet(<PayRound list={pay} />)}><Icon name="check" size={20} /><span>Betala{pay.length ? ` ${pay.length}` : ''}</span></button>
        <button type="button" onClick={() => openSheet(<ScanSheet />)}><Icon name="qr" size={24} /><span>Skanna</span></button>
        <button type="button" onClick={() => openSheet(<TxnForm />)}><Icon name="basket" size={24} /><span>Nytt köp</span></button>
        <button type="button" onClick={() => openSheet(<ImportSheet />)}><Icon name="bank" size={24} /><span>Bankfil</span></button>
      </nav>

      <InstallTip />
      {key === now && guessed.map((o) => <button key={o.id} type="button" className="tip" onClick={() => openSheet(<PaySheet occ={o} />)}><Icon name="coins" /><span>{o.bill.name} har kommit. <b>Skriv vad det blev</b></span></button>)}
      {payday && !guessed.length && key === now && <button type="button" className="tip" onClick={() => go('mer/lonedag')}><Icon name="coins" /><span>Lönen har kommit. <b>Se planen</b></span></button>}
      {key === now && data.bills.filter((b) => inTrial(b, today) && diffDays(today, b.trial!) <= 7).map((b) => <TrialNote key={b.id} b={b} />)}
      {ready && key === now && <button type="button" className="tip" onClick={() => openReport(ready)}><Icon name="chart" /><span>Så gick {monthName(ready, today)}. <b>Se rapporten</b></span></button>}

      {late.length > 0 && <Section title={late.length === 1 ? 'Försenad räkning' : `${late.length} försenade räkningar`} aside={formatKr(sumOf(late))} tone="bad"><OccList list={late} /></Section>}

      {act.length > 0 && <Section title="Betala nu" aside={formatKr(sumOf(act))}><OccList list={act} /></Section>}
      {later.length > 0 && <Section title="Härnäst" aside={relative(later[0].payBy, today)}><OccList list={later} /></Section>}
      {auto.length > 0 && <Section title="Dras av sig själv" aside={formatKr(sumOf(auto))}><OccList list={auto} /></Section>}

      {paid.length > 0 && <Section title="Betalda" aside={formatKr(sumOf(paid))}><OccList list={allPaid ? paid : paid.slice(0, 4)} />{paid.length > 4 && !allPaid && <Button full onClick={() => setAllPaid(true)}>Visa alla {paid.length}</Button>}</Section>}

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

const TONE = { bad: '#ff8a7a', warn: '#ffbe3d', info: '#6ea8ff', good: '#3ddc97' };

function Tips({ list }: { list: Insight[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 3);
  return <>
    <ul className="tips">{shown.map((t) => <li key={t.id}><button type="button" className={'insight insight-' + t.tone} onClick={() => t.go && go(t.go.replace(/^bill\//, 'rakning/'))}><Tile icon={t.tone === 'good' ? 'check' : t.tone === 'info' ? 'info' : 'warn'} color={TONE[t.tone]} /><span><b>{t.title}</b><small>{t.body}</small></span></button></li>)}</ul>
    {list.length > 3 && !all && <Button full onClick={() => setAll(true)}>Visa {list.length - 3} till</Button>}
  </>;
}

/** What the app is about, in one picture: colour is left to pay, no colour is done. */
function WelcomeTickets() {
  const rows: [string, string, string, string, boolean][] = [['boende', 'home', 'Hyra', '6 450 kr', false], ['el', 'bolt', 'El', '612 kr', false], ['streaming', 'play', 'Netflix', '149 kr', true]];
  return <div className="welcome-art" aria-hidden="true">{rows.map(([c, icon, name, sum, paid]) => <div key={c} className={paid ? 'occ occ-paid' : 'occ ticket'} style={{ '--c': categoryColor(c) }}><span className="occ-main"><Tile icon={icon} color={categoryColor(c)} /><span className="occ-text"><b>{name}</b></span><span className="occ-sum"><b className="num">{sum}</b></span></span><i className="punch">{paid && <Icon name="check" size={22} />}</i></div>)}</div>;
}

function Welcome() {
  const { today, demo } = useApp();
  return (
    <Page title="Bra koll">
      <section className="hero hero-welcome">
        <WelcomeTickets />
        <h2 className="welcome-title">Lägg in dina räkningar</h2>
        <p className="hero-sub">Sedan ser du varje månad vad som är betalt, vad som är kvar och när det ska betalas.</p>
        <div className="welcome-actions">
          <Button kind="main" full icon="list" onClick={() => go('kom-igang')}>Välj dina räkningar i en lista</Button>
          <Button full icon="qr" onClick={() => openSheet(<ScanSheet />)}>Skanna faktura eller välj PDF</Button>
          <Button full icon="upload" onClick={() => openSheet(<ImportSheet />)}>Läs in från banken</Button>
        </div>
      </section>
      <InstallTip />
      <div className="welcome-more">
        {!demo && <button type="button" className="textlink" onClick={() => void enterDemo(demoData(today)).then(() => scrollTo(0, 0))}>Titta på ett exempel först</button>}
        <button type="button" className="textlink" onClick={() => openSheet(<RestoreSheet />)}>Läs in en backup</button>
      </div>
      <p className="privacy"><Icon name="lock" size={18} />Allt sparas bara i den här telefonen. Appen kan inte skicka dina uppgifter någonstans.</p>
    </Page>
  );
}

