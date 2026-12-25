import { useMemo, useState } from 'react';
import { cashPart, currentTerm, isAutomatic, nextOpen, occurrences, yearlyCost, type Occ } from '../core/bills.ts';
import { holidayName } from '../core/bankdays.ts';
import { categoryOf } from '../core/categories.ts';
import { addDays, addMonths, diffDays, formatDate, formatDateShort, monthName, weekday, WEEKDAYS_SHORT, type ISO, type MonthKey } from '../core/dates.ts';
import { loanLeft, mineOf, priceHistory, sameMonthLastYear, summarize } from '../core/economy.ts';
import { formatKr, formatKrRounded, formatNumber } from '../core/money.ts';
import { periodOf } from '../core/period.ts';
import { describeRule, timesPerYear } from '../core/recurrence.ts';
import type { Bill } from '../core/types.ts';
import { patchBill, payMany, remove } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { BillForm, PasteSheet } from './bill-form.tsx';
import { PriceChart } from './charts.tsx';
import { MonthNav } from './home.tsx';
import { METHOD_NAMES, occKr, OccList, OccSheet, PayRound, sumOf } from './occ.tsx';
import { Button, CategoryIcon, Confirm, cx, Empty, IconButton, Page, Section, Segments, Sheet } from './parts.tsx';
import { sendBills } from './share.tsx';
import { back, closeSheet, go, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';
import { TxnRow } from './txn.tsx';
import { CancelSheet } from './cancel.tsx';

type View = 'lista' | 'kalender' | 'alla';
let lastView: View = 'lista';

export function BillsPage() {
  const { data, recs, today } = useApp();
  const [view, setViewState] = useState<View>(lastView);
  const [key, setKey] = useState<MonthKey>(periodOf(today, data.settings.periodDay));
  const setView = (v: View) => { lastView = v; setViewState(v); };
  const sum = useMemo(() => summarize(data, recs, key, today), [data, recs, key, today]);
  const any = data.bills.some((b) => !b.deletedAt);
  return (
    <Page title="Räkningar" action={any ? <IconButton icon="search" label="Sök" onClick={() => openSheet(<SearchSheet />)} /> : undefined}>
      {!any ? <Empty icon="slip" title="Inga räkningar än" text="Lägg till hyran, elen och mobilen så är du i gång."><Button kind="main" icon="plus" onClick={() => openSheet(<BillForm />)}>Lägg till räkning</Button><Button icon="paste" onClick={() => openSheet(<PasteSheet />)}>Klistra in en faktura</Button></Empty> : <>
        <Segments label="Visa" value={view} onChange={setView} options={[['lista', 'Månad'], ['kalender', 'Kalender'], ['alla', 'Alla']]} />
        {view !== 'alla' && <MonthNav value={key} onChange={setKey} />}
        {view === 'lista' && <MonthList bills={sum.bills} incomes={sum.incomes} total={sum.billTotal} left={sum.billLeft} />}
        {view === 'kalender' && <Calendar from={sum.from} to={sum.to} list={[...sum.bills, ...sum.incomes]} />}
        {view === 'alla' && <AllBills />}
      </>}
    </Page>
  );
}

function MonthList({ bills, incomes, total, left }: { bills: Occ[]; incomes: Occ[]; total: number; left: number }) {
  const by = (...s: string[]) => bills.filter((o) => s.includes(o.status));
  const late = by('overdue'), paid = by('paid'), skipped = by('skipped');
  const soon = by('soon').filter((o) => !isAutomatic(o.bill)), up = by('upcoming').filter((o) => !isAutomatic(o.bill)), auto = by('soon', 'upcoming').filter((o) => isAutomatic(o.bill));
  const open = [...late, ...soon, ...up].filter((o) => !o.bill.variable || o.rec?.amount != null);
  if (!bills.length && !incomes.length) return <Empty icon="calendar" title="Inget den här månaden" text="Räkningar som har förfallodag i månaden hamnar här." />;
  return <>
    <p className="monthsum"><span>Kvar <b className="num">{formatKr(left)}</b></span><span>Totalt <b className="num">{formatKr(total)}</b></span></p>
    {late.length > 0 && <Section title="Försenade" aside={formatKr(sumOf(late))} tone="bad"><OccList list={late} /></Section>}
    {soon.length > 0 && <Section title="Betala nu" aside={formatKr(sumOf(soon))}><OccList list={soon} /></Section>}
    {up.length > 0 && <Section title="Senare" aside={formatKr(sumOf(up))}><OccList list={up} /></Section>}
    {auto.length > 0 && <Section title="Dras av sig själv" aside={formatKr(sumOf(auto))}><OccList list={auto} /></Section>}
    {late.length + soon.length > 1 && <Button full icon="right" onClick={() => openSheet(<PayRound list={[...late, ...soon]} />)}>Betala {late.length + soon.length} i tur och ordning</Button>}
    {open.length > 1 && <Button full icon="check" onClick={() => openSheet(<Confirm title={`Markera ${open.length} räkningar som betalda?`} text={<>Totalt {formatKr(sumOf(open))}. Räkningar där beloppet varierar bockar du av en och en.</>} yes="Markera alla" onYes={() => void payMany(open)} />)}>Markera alla som betalda</Button>}
    {paid.length > 0 && <Section title="Betalda" aside={formatKr(sumOf(paid))}><OccList list={paid} /></Section>}
    {skipped.length > 0 && <Section title="Överhoppade"><OccList list={skipped} /></Section>}
    {incomes.length > 0 && <Section title="Inkomster" aside={formatKr(sumOf(incomes))}><OccList list={incomes} /></Section>}
  </>;
}

function Calendar({ from, to, list }: { from: ISO; to: ISO; list: Occ[] }) {
  const { today } = useApp();
  const [day, setDay] = useState<ISO | null>(null);
  const start = addDays(from, 1 - weekday(from)), end = addDays(to, 7 - weekday(to));
  const days: ISO[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<ISO, Occ[]>();
  for (const o of list) byDay.set(o.due, [...(byDay.get(o.due) ?? []), o]);
  const picked = day && day >= from && day <= to ? day : null;
  return <>
    <div className="cal" role="grid" aria-label="Kalender">
      <div className="cal-row" role="row">{WEEKDAYS_SHORT.map((w) => <span key={w} role="columnheader" className="cal-head">{w}</span>)}</div>
      {Array.from({ length: days.length / 7 }, (_, w) => (
        <div className="cal-row" role="row" key={w}>{days.slice(w * 7, w * 7 + 7).map((d) => {
          const items = byDay.get(d) ?? [];
          const out = d < from || d > to, red = weekday(d) === 7 || !!holidayName(d);
          const bills = items.filter((o) => o.bill.kind === 'bill');
          return (
            <div role="gridcell" key={d} className={cx('cal-cell', out && 'cal-out')}>
              {!out && <button type="button" className={cx(d === today && 'cal-today', d === picked && 'cal-on', red && 'cal-red')} aria-label={`${formatDate(d, today)}${items.length ? `, ${items.map((o) => o.bill.name).join(', ')}` : ''}`} aria-pressed={d === picked} onClick={() => setDay(d)}>
                <span>{Number(d.slice(8))}</span>
                {bills.length > 0 && <small className="num">{formatNumber(Math.round(sumOf(bills) / 100) * 100)}</small>}
                <i>{items.slice(0, 4).map((o) => <em key={o.id} className={o.bill.kind === 'income' ? 'pip pip-in' : 'pip pip-' + o.status} />)}</i>
              </button>}
            </div>);
        })}</div>
      ))}
    </div>
    <ul className="legend"><li><em className="pip pip-paid" />Betald</li><li><em className="pip pip-upcoming" />Obetald</li><li><em className="pip pip-overdue" />Försenad</li><li><em className="pip pip-in" />Inkomst</li></ul>
    {picked && <Section title={formatDate(picked, today)} aside={holidayName(picked) ?? undefined}>{byDay.get(picked)?.length ? <OccList list={byDay.get(picked)!} /> : <p className="lead">Inget den här dagen.</p>}</Section>}
  </>;
}

export function BillLine({ b }: { b: Bill }) {
  const { recs, today } = useApp();
  const next = nextOpen(b, recs, today);
  const t = currentTerm(b, today);
  const ended = !!b.end && b.end < today;
  return (
    <li><button type="button" className="txn" onClick={() => go('rakning/' + b.id)}>
      <CategoryIcon id={b.category} />
      <span className="occ-text"><b>{b.name}</b><small>{b.paused ? 'Pausad' : ended || !next ? 'Avslutad' : `${describeRule(t.unit, t.every)}, nästa ${formatDateShort(next.due)}`}</small></span>
      <b className="num">{next ? occKr(next) : formatKr(cashPart(b, t.amount))}</b>
    </button></li>
  );
}

function AllBills() {
  const { data, recs, today } = useApp();
  const live = data.bills.filter((b) => !b.deletedAt);
  const active = (b: Bill) => !b.paused && !!nextOpen(b, recs, today);
  const bills = live.filter((b) => b.kind === 'bill' && active(b));
  const cats = new Map<string, Bill[]>();
  for (const b of bills) cats.set(b.category, [...(cats.get(b.category) ?? []), b]);
  const year = (l: Bill[]) => l.reduce((a, b) => a + yearlyCost(b, today), 0);
  const groups = [...cats].sort((a, b) => year(b[1]) - year(a[1]));
  const incomes = live.filter((b) => b.kind === 'income' && active(b)), old = live.filter((b) => !active(b));
  return <>
    <p className="monthsum"><span>I snitt per månad <b className="num">{formatKrRounded(year(bills) / 12)}</b></span><span>Per år <b className="num">{formatKrRounded(year(bills))}</b></span></p>
    {groups.map(([c, l]) => <Section key={c} title={categoryOf(c, data.settings.categories).name} aside={`${formatKrRounded(year(l) / 12)} per mån`}><ul className="occs">{l.map((b) => <BillLine key={b.id} b={b} />)}</ul></Section>)}
    {incomes.length > 0 && <Section title="Inkomster"><ul className="occs">{incomes.map((b) => <BillLine key={b.id} b={b} />)}</ul></Section>}
    {old.length > 0 && <Section title="Pausade och avslutade"><ul className="occs">{old.map((b) => <BillLine key={b.id} b={b} />)}</ul></Section>}
  </>;
}

export function BillPage({ id }: { id: string }) {
  const { data, recs, today } = useApp();
  const b = data.bills.find((x) => x.id === id && !x.deletedAt);
  if (!b) return <Page title="Räkning" backTo="rakningar"><Empty icon="slip" title="Räkningen finns inte" text="Den kan ha tagits bort. Titta i papperskorgen."><Button onClick={() => go('mer/papperskorg')}>Öppna papperskorgen</Button></Empty></Page>;
  const income = b.kind === 'income', yoy = sameMonthLastYear(b, recs);
  const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
  const t = currentTerm(b, today), next = nextOpen(b, recs, today), hist = priceHistory(b, recs);
  const past = occurrences([b], recs, b.terms[0].start < addMonths(today, -36) ? addMonths(today, -36) : addDays(b.terms[0].start, -100), addDays(today, 60), today).filter((o) => o.status === 'paid' || o.status === 'skipped' || o.status === 'overdue').reverse();
  const paidYear = past.filter((o) => o.status === 'paid' && o.due > addMonths(today, -12));
  const times = timesPerYear(t.unit, t.every);
  const loan = data.loans.find((l) => l.billId === b.id && !l.deletedAt);
  const facts: [string, string][] = [
    ...(loan ? [['Kvar på lånet', formatKrRounded(loanLeft(loan, data, recs, today))] as [string, string]] : []),
    ['Upprepas', describeRule(t.unit, t.every)],
    ...(income || b.payer === 'other' ? [] : [['Betalas', METHOD_NAMES[b.method] + (b.autoMark && isAutomatic(b) ? ', bockas av automatiskt' : '')] as [string, string]]),
    ['Kategori', categoryOf(b.category, data.settings.categories).name],
    ...(b.share < 100 ? [['Delas', b.payer === 'other' ? `${b.shareWith || 'Den andra'} betalar, din del är ${b.share} %` : `Du betalar, din del är ${b.share} %`] as [string, string]] : []),
    ...(b.bindingUntil ? [['Bindningstid', `Till ${formatDate(b.bindingUntil, today)}${b.noticeMonths ? `, uppsägning ${b.noticeMonths} mån` : ''}`] as [string, string]] : []),
    ...(b.giro ? [['Giro', b.giro] as [string, string]] : []), ...(b.ocr ? [['OCR', b.ocr] as [string, string]] : []),
    ...(b.end ? [['Slutar', formatDate(b.end, today)] as [string, string]] : []), ...(b.note ? [['Anteckning', b.note] as [string, string]] : []),
  ];
  const first = hist[0], last = hist[hist.length - 1];
  return (
    <Page title={b.name} backTo="rakningar" action={<IconButton icon="edit" label="Ändra" onClick={() => openSheet(<BillForm bill={b} />)} />}>
      <div className="tiles">
        <div className="tile"><small>{b.variable ? 'Senast' : b.payer === 'other' ? 'Din del' : 'Pris'}</small><b className="num">{formatKr(b.variable && last ? last.amount : cashPart(b, t.amount))}</b></div>
        {times > 0 && <div className="tile"><small>{b.variable && paidYear.length ? 'Senaste 12 mån' : 'Per år'}</small><b className="num">{formatKrRounded(b.variable && paidYear.length ? sumOf(paidYear) : yearlyCost(b, today))}</b></div>}
      </div>
      {b.paused && <p className="note"><Icon name="pause" size={18} />Pausad. Räkningen syns inte i månaderna förrän du startar den igen.</p>}
      {next && !b.paused && <Section title={income ? 'Nästa gång' : next.status === 'overdue' ? 'Försenad' : 'Nästa räkning'} tone={next.status === 'overdue' ? 'bad' : undefined}><OccList list={[next]} /></Section>}
      {hist.length >= 2 && <Section title="Pris över tid" aside={last.amount !== first.amount ? `${last.amount > first.amount ? '+' : ''}${formatKr(last.amount - first.amount)} sedan ${formatDate(first.date, today)}` : 'Oförändrat'}><PriceChart data={hist} />{yoy && <p className="aside-line">{cap(monthName(yoy.now.date.slice(0, 7)))}: <span className="num">{formatKr(yoy.now.amount)}</span>. Samma månad året innan: <span className="num">{formatKr(yoy.then.amount)}</span>{yoy.then.amount !== yoy.now.amount && `, ${Math.abs(Math.round((yoy.now.amount / yoy.then.amount - 1) * 100))} % ${yoy.now.amount > yoy.then.amount ? 'mer' : 'mindre'} nu`}.</p>}</Section>}
      <Section title="Uppgifter"><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Section>
      {past.length > 0 && <Section title="Historik"><OccList list={past.slice(0, 36)} byDate /></Section>}
      <div className="actions">
        <button type="button" onClick={() => openSheet(<BillForm bill={b} />)}><Icon name="edit" />Ändra pris, datum eller uppgifter</button>
        <button type="button" onClick={() => void patchBill(b, { paused: !b.paused }, b.paused ? `${b.name} är i gång igen` : `${b.name} pausad`)}><Icon name={b.paused ? 'repeat' : 'pause'} />{b.paused ? 'Starta igen' : 'Pausa'}</button>
        {next && <button type="button" onClick={() => void sendBills([b])}><Icon name="share" />Skicka till någon annans app</button>}
        {b.subscription && !b.end && <button type="button" onClick={() => openSheet(<CancelSheet b={b} />)}><Icon name="note" />Skriv uppsägning</button>}
        {times > 0 && !b.end && <button type="button" onClick={() => openSheet(<Confirm title={`Avsluta ${b.name}?`} text={next && diffDays(today, next.due) < 31 ? `Den sista blir ${formatDate(next.due, today)}. Historiken finns kvar.` : 'Inga fler räkningar läggs till. Historiken finns kvar.'} yes="Avsluta" onYes={() => void patchBill(b, { end: next && diffDays(today, next.due) < 31 ? next.nominal : today }, `${b.name} avslutad`)} />)}><Icon name="skip" />Avsluta, den är uppsagd</button>}
        <button type="button" className="bad" onClick={() => openSheet(<Confirm title={`Ta bort ${b.name}?`} text="Räkningen och dess historik flyttas till papperskorgen. Vill du behålla historiken kan du avsluta den i stället." yes="Ta bort" bad onYes={() => { back('rakningar'); void remove('bills', b, b.name); }} />)}><Icon name="trash" />Ta bort</button>
      </div>
    </Page>
  );
}

export function SearchSheet() {
  const { data, recs, today } = useApp();
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase(), digits = s.replace(/[^\d]/g, '');
  const hits = s.length < 2 ? [] : data.bills.filter((b) => !b.deletedAt && (`${b.name} ${b.note} ${b.shareWith} ${categoryOf(b.category, data.settings.categories).name}`.toLowerCase().includes(s) || (digits.length > 2 && `${b.ocr}|${b.giro}`.replace(/[^\d|]/g, '').includes(digits))));
  const amount = /^\d+([.,]\d{1,2})?$/.test(s) ? Math.round(Number(s.replace(',', '.')) * 100) : null;
  const byAmount = amount ? occurrences(data.bills, recs, addMonths(today, -24), addMonths(today, 2), today).filter((o) => o.amount === amount && !hits.includes(o.bill)).reverse().slice(0, 20) : [];
  const buys = s.length < 2 ? [] : data.txns.filter((t) => !t.deletedAt && (`${t.text} ${t.shareWith ?? ''} ${categoryOf(t.category, data.settings.categories).name}`.toLowerCase().includes(s) || t.amount === amount)).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Sheet title="Sök">
      <div className="searchbox"><Icon name="search" size={20} /><input type="search" aria-label="Sök räkning eller köp" placeholder="Namn, butik, belopp eller OCR" value={q} onChange={(e: { target: HTMLInputElement }) => setQ(e.target.value)} /></div>
      {hits.length > 0 && <ul className="occs">{hits.map((b) => <BillLine key={b.id} b={b} />)}</ul>}
      {byAmount.length > 0 && <Section title="Med det beloppet"><ul className="occs">{byAmount.map((o) => <li key={o.id}><button type="button" className="txn" onClick={() => { closeSheet(); openSheet(<OccSheet id={o.id} due={o.due} />); }}><CategoryIcon id={o.bill.category} /><span className="occ-text"><b>{o.bill.name}</b><small>{formatDate(o.due, today)}</small></span><b className="num">{formatKr(o.amount)}</b></button></li>)}</ul></Section>}
      {buys.length > 0 && <Section title="Köp och inkomster" aside={buys.length > 1 ? formatKr(buys.reduce((a, t) => a + (t.kind === 'expense' ? mineOf(t) : 0), 0)) : undefined}><ul className="occs">{buys.slice(0, 30).map((t) => <TxnRow key={t.id} t={t} />)}</ul>{buys.length > 30 && <p className="aside-line">Visar de 30 senaste av {buys.length}.</p>}</Section>}
      {s.length >= 2 && !hits.length && !byAmount.length && !buys.length && <p className="lead">Inget hittades för ”{q.trim()}”.</p>}
      {s.length < 2 && <p className="aside-line">Söker bland räkningar, köp och inkomster.</p>}
    </Sheet>
  );
}

export const monthLabel = monthName;
