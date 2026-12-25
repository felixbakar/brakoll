import { useMemo } from 'react';
import { diffDays, formatDate } from '../core/dates.ts';
import { formatKr, formatKrRounded, toInput, many } from '../core/money.ts';
import { paydayPlan } from '../core/plan.ts';
import { commit, newId, useApp } from '../data/store.ts';
import { BillForm } from './bill-form.tsx';
import { OccList } from './occ.tsx';
import { Button, copyText, cx, Empty, Page, Section, Tile } from './parts.tsx';
import { openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

/** What to do with the next salary, in the order it is done. */
export function PlanPage() {
  const { data, recs, today } = useApp();
  const p = useMemo(() => paydayPlan(data, recs, today), [data, recs, today]);
  if (!p) return <Page title="Lönedagsplan" backTo="mer"><Empty icon="coins" title="När får du lön?" text="Lägg in din lön, så räknar appen ut vad som ska till räkningar, vad du kan spara och vad du har kvar per dag."><Button kind="main" icon="plus" onClick={() => openSheet(<BillForm kind="income" />)}>Lägg till lön</Button></Empty></Page>;
  const here = p.from <= today, wait = diffDays(today, p.from), save = p.goals.reduce((a, g) => a + g.amount, 0);
  const deposit = (g: (typeof p.goals)[number]) => void commit([{ table: 'goals', value: { ...g.goal, deposits: [...g.goal.deposits, { id: newId(), date: today, amount: g.amount }] } }], `${formatKr(g.amount)} till ${g.goal.name}`);
  return (
    <Page title="Lönedagsplan" backTo="mer">
      <div className="verdict">
        <span className="hero-label">{here ? 'Att leva på' : 'Då har du att leva på'}</span>
        <b className={cx('hero-sum num', p.free < 0 && 'minus')}>{formatKrRounded(p.free)}</b>
        <span className="hero-sub">{here ? `Lönen kom ${formatDate(p.from, today)}` : `Lönen kommer ${formatDate(p.from, today)}, om ${wait} ${wait === 1 ? 'dag' : 'dagar'}`} och ska räcka till {formatDate(p.to, today)}</span>
      </div>
      <ol className="steps">
        <li><Tile icon="coins" color="#5fd48f" /><span><b>{formatKrRounded(p.income)} kommer in</b></span></li>
        <li><Tile icon="slip" color="#6ea8ff" /><span><b>{formatKr(p.billSum)} till räkningar</b><small>{p.bills.length ? `${p.bills.length} ${p.bills.length === 1 ? 'räkning' : 'räkningar'} före nästa lön. Lägg undan dem först.` : 'Inga räkningar före nästa lön.'}</small></span>{p.billSum > 0 && <button type="button" className="iconbtn" aria-label="Kopiera beloppet" onClick={() => void copyText(toInput(p.billSum), 'Beloppet är')}><Icon name="copy" size={20} /></button>}</li>
        {p.goals.map((g) => <li key={g.goal.id} className={cx(g.done && 'step-done')}><Tile icon="target" color="#b49bff" /><span><b>{formatKr(g.amount)} till {g.goal.name}</b><small>{g.done ? 'Klart!' : here ? 'Tryck när du har fört över.' : 'Enligt ditt sparmål.'}</small></span>{here && <button type="button" className="punch" aria-pressed={g.done} disabled={g.done} aria-label={`${g.goal.name}, överfört`} onClick={() => deposit(g)}><Icon name="check" size={18} /></button>}</li>)}
        <li><Tile icon="basket" color="#ffbe3d" /><span><b className={cx(p.perDay < 0 && 'minus')}>{formatKrRounded(Math.max(0, p.perDay))} per dag i {many(p.days, 'dag', 'dagar')}</b><small>{!p.usual ? 'Till mat och allt annat.' : p.perDay >= p.usual ? `Du brukar handla för ${formatKrRounded(p.usual)} per dag, så det räcker.` : `Du brukar handla för ${formatKrRounded(p.usual)} per dag. Då fattas ${formatKrRounded((p.usual - p.perDay) * p.days)}.`}</small></span></li>
      </ol>
      {p.free < 0 && <p className="note note-bad"><Icon name="warn" size={18} /><span>Räkningar{save ? ' och sparande' : ''} är mer än lönen.{save ? ` Hoppar du över sparandet den här gången blir det ${formatKrRounded(p.free + save)}.` : ''}</span></p>}
      {p.bills.length > 0 && <Section title="Räkningarna" aside={formatKr(p.billSum)}><OccList list={p.bills} /></Section>}
    </Page>
  );
}
