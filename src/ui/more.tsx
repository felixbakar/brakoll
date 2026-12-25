import { useMemo, useState } from 'react';
import { cashPart, currentTerm, nextOpen, occurrences, yearlyCost } from '../core/bills.ts';
import { allCategories, CATEGORIES, categoryColor, categoryOf, INCOME_IDS } from '../core/categories.ts';
import { addMonths, diffDays, formatDate, isISO, monthName, nextWithDay } from '../core/dates.ts';
import { billAccount, findUnlisted, goalSaved, loanLeft, mineOf, openDebts, type Debt, summarize } from '../core/economy.ts';
import { inCalendar, toIcs, toRepeatingIcs, type Lasting } from '../core/ics.ts';
import { describeMonths, payoffPlan, type Strategy } from '../core/loans.ts';
import { formatKr, formatKrRounded, toInput } from '../core/money.ts';
import { periodOf } from '../core/period.ts';
import { roundLimit, suggestBudgets } from '../core/plan.ts';
import { describeRule } from '../core/recurrence.ts';
import { readBill } from '../core/validate.ts';
import type { Bill, Entity, Goal, Loan } from '../core/types.ts';
import { patchBill, remove, restore, setBudget, setBudgets, settleDebts } from '../data/actions.ts';
import { commit, fresh, newId, toast, updateSettings, useApp } from '../data/store.ts';
import { BillLine } from './bills.tsx';
import { SearchSheet } from './search.tsx';
import { DebtChart } from './charts.tsx';
import { IconButton, AmountField, Button, CategoryIcon, copyText, cx, DateField, Empty, giveFile, LinkRow, Page, Section, Segments, SelectField, Sheet, TextField, useAmount, Tile } from './parts.tsx';
import { closeSheet, go, openSheet } from './shell.ts';
import { ImportSheet, RecurringList } from './import.tsx';
import { TxnForm } from './txn.tsx';
import { CancelSheet } from './cancel.tsx';
import { askForMoney, SwishButton } from './swish.tsx';
import { Gauge } from './rings.tsx';
import { sendBills } from './share.tsx';
import { inTrial, TrialDecide, trialLine, TrialSheet } from './trial.tsx';
import { Icon } from './icons.tsx';

export function MorePage() {
  const { data, recs, today } = useApp();
  const subs = data.bills.filter((b) => b.subscription && !b.deletedAt && !b.paused && nextOpen(b, recs, today));
  const owed = openDebts(data, recs, today).reduce((s, x) => s + x.amount, 0);
  const debt = data.loans.filter((l) => !l.deletedAt).reduce((s, l) => s + loanLeft(l, data, recs, today), 0);
  const saved = data.goals.filter((g) => !g.deletedAt).reduce((s, g) => s + goalSaved(g), 0);
  const trash = [...data.bills, ...data.txns, ...data.goals, ...data.loans].filter((x) => x.deletedAt && x.deletedAt > Date.now() - 60 * 864e5).length;
  const cal = Object.keys(data.settings.inCalendar).length ? inCalendar(data.bills, recs, today, data.settings.inCalendar) : null, toFix = cal ? cal.fresh.length + cal.wrong.length : 0;
  const share = owed > 0 ? `Få ${formatKrRounded(owed)}` : owed < 0 ? `Betala ${formatKrRounded(-owed)}` : 'Dela kostnader';
  return (
    <Page title="Mer" action={<IconButton icon="search" label="Sök" onClick={() => openSheet(<SearchSheet />)} />}>
      <Section title="Planera"><div className="menu">
        <MenuTile icon="coins" color="#5fd48f" title="Lönedagsplan" note="Vad lönen ska räcka till" to="mer/lonedag" />
        <MenuTile icon="target" color="#ffa552" title="Budget" note="Gräns per kategori" to="mer/budget" />
        <MenuTile icon="gift" color="#ff7eb6" title="Sparmål" note={saved ? `${formatKrRounded(saved)} sparat` : 'Spara till något'} to="mer/sparmal" />
        <MenuTile icon="bank" color="#a9b8d4" title="Räkningskonto" note="Lika mycket varje månad" to="mer/rakningskonto" />
      </div></Section>
      <Section title="Följ upp"><div className="menu">
        <MenuTile icon="wallet" color="#ffbe3d" title="Utgifter" note="Köp och inkomster" to="mer/utgifter" />
        <MenuTile icon="chart" color="#6ea8ff" title="Månadsrapport" note="Vart pengarna gick" to="mer/manadsrapport" />
        <MenuTile icon="repeat" color="#ff7eb6" title="Abonnemang" note={subs.length ? `${formatKrRounded(subs.reduce((x, y) => x + yearlyCost(y, today), 0))} per år` : 'Vad kan du vara utan?'} to="mer/abonnemang" />
        <MenuTile icon="calendar" color="#4fd1e8" title="Årskoll" note="Hela året på en sida" to="mer/arskoll" />
      </div></Section>
      <Section title="Håll reda på"><div className="menu">
        <MenuTile icon="people" color="#b49bff" title="Delat med andra" note={share} to="mer/delat" />
        <MenuTile icon="percent" color="#ff8a7a" title="Lån" note={debt ? `${formatKrRounded(debt)} kvar` : 'När är du skuldfri?'} to="mer/lan" />
        <MenuTile icon="slip" color="#7cc4ff" title="Kvitton" note="Öppet köp och garanti" to="mer/kvitton" />
        <MenuTile icon="bell" color="#ffd15c" title="Påminnelser" note={toFix ? `${toFix} att uppdatera` : 'I telefonens kalender'} to="mer/paminnelser" />
      </div></Section>
      <Section title="Verktyg">
        <div className="links">
          <LinkRow icon="upload" color="#b49bff" title="Läs in från banken" text="CSV, Excel eller PDF" onClick={() => openSheet(<ImportSheet />)} />
          <LinkRow icon="download" color="#3ddc97" title="Backup" onClick={() => go('mer/backup')} />
          <LinkRow icon="gear" color="#a9b8d4" title="Inställningar" text="Tema, kodlås, löneperiod" onClick={() => go('mer/installningar')} />
          <LinkRow icon="trash" color="#a5b8b1" title="Papperskorg" value={trash || undefined} onClick={() => go('mer/papperskorg')} />
        </div>
      </Section>
    </Page>
  );
}

function MenuTile({ icon, color, title, note, to }: { icon: string; color: string; title: string; note: string; to: string }) {
  return <button type="button" onClick={() => go(to)}><Tile icon={icon} color={color} /><span><b>{title}</b><small>{note}</small></span></button>;
}

export function SubsPage() {
  const { data, recs, today } = useApp();
  const subs = data.bills.filter((b) => b.subscription && !b.deletedAt && !b.paused && nextOpen(b, recs, today)).sort((a, b) => yearlyCost(b, today) - yearlyCost(a, today));
  const others = data.bills.filter((b) => !b.subscription && b.kind === 'bill' && !b.deletedAt && ['streaming', 'internet'].includes(b.category) && nextOpen(b, recs, today));
  const total = subs.reduce((s, b) => s + yearlyCost(b, today), 0);
  const found = useMemo(() => findUnlisted(data, today), [data, today]);
  const [cut, setCut] = useState<Set<string>>(new Set());
  const picked = subs.filter((b) => cut.has(b.id)), saving = picked.reduce((s, b) => s + yearlyCost(b, today), 0), bound = picked.filter((b) => b.bindingUntil && b.bindingUntil > today);
  const free = subs.filter((b) => inTrial(b, today)).sort((a, b) => a.trial!.localeCompare(b.trial!));
  const binding = subs.filter((b) => b.bindingUntil && b.bindingUntil >= today).sort((a, b) => a.bindingUntil!.localeCompare(b.bindingUntil!));
  return (
    <Page title="Abonnemang" backTo="mer">
      {subs.length ? <>
        <div className="tiles"><div className="tile"><small>Per år</small><b className="num">{formatKrRounded(total)}</b></div><div className="tile"><small>Per månad</small><b className="num">{formatKrRounded(total / 12)}</b></div></div>
        {free.length > 0 && <Section title="Gratis just nu"><ul className="occs">{free.map((b) => <li key={b.id}><button type="button" className="txn" onClick={() => openSheet(<TrialDecide b={b} />)}><CategoryIcon id={b.category} /><span className="occ-text"><b>{b.name}</b><small>{trialLine(b, today)}</small></span><Icon name="right" size={18} /></button></li>)}</ul></Section>}
        <Section title="Vad kan du vara utan?"><p className="sheet-text">Bocka i det du funderar på att säga upp.</p>
          <ul className="occs">{subs.map((b) => { const on = cut.has(b.id), t = currentTerm(b, today); return <li key={b.id} className={cx('occ', on && 'occ-cut')}>
            <button type="button" className="occ-main" onClick={() => go('rakning/' + b.id)}><CategoryIcon id={b.category} /><span className="occ-text"><b>{b.name}</b><small>{formatKr(cashPart(b, t.amount))} {describeRule(t.unit, t.every).toLowerCase()}</small></span><span className="occ-sum"><b className="num">{formatKrRounded(yearlyCost(b, today))}</b><small>per år</small></span></button>
            <button type="button" className="punch" aria-pressed={on} aria-label={`Räkna på att säga upp ${b.name}`} onClick={() => { const n = new Set(cut); if (on) n.delete(b.id); else n.add(b.id); setCut(n); }}><Icon name="close" size={16} /></button></li>; })}</ul>
          <div aria-live="polite">{saving > 0 && <p className="note note-good"><Icon name="check" size={18} /><span>Säger du upp {cut.size === 1 ? 'det' : `de ${cut.size}`} sparar du <b className="num">{formatKrRounded(saving)}</b> om året, {formatKrRounded(saving / 12)} i månaden.{bound.length > 0 && ` Tänk på att ${bound.map((b) => b.name).join(' och ')} har bindningstid.`}</span></p>}</div>
          {picked.length > 0 && <div className="stack">{picked.map((b) => <Button key={b.id} full icon="edit" onClick={() => openSheet(<CancelSheet b={b} />)}>Skriv uppsägning till {b.name}</Button>)}</div>}
        </Section>
        {binding.length > 0 && <Section title="Bindningstid">{<ul className="occs">{binding.map((b) => { const last = addMonths(b.bindingUntil!, -(b.noticeMonths ?? 0)); return <li key={b.id} className="plainrow"><b>{b.name}</b><small>Bunden till {formatDate(b.bindingUntil!, today)}{b.noticeMonths ? (last >= today ? `. Säg upp senast ${formatDate(last, today)} om du vill byta då.` : `. Uppsägningstiden på ${b.noticeMonths} mån går förbi bindningstiden.`) : '.'}</small></li>; })}</ul>}</Section>}
      </> : <Empty icon="repeat" title="Inga abonnemang markerade" text="Slå på Abonnemang när du ändrar en räkning, så ser du här vad de kostar per år." />}
      <Button full icon="gift" onClick={() => openSheet(<TrialSheet />)}>Lägg till en gratisperiod</Button>
      <RecurringList list={found} />
      {others.length > 0 && <Section title="Är det här abonnemang?"><ul className="occs">{others.map((b) => <li key={b.id}><button type="button" className="txn" onClick={() => void patchBill(b, { subscription: true }, `${b.name} är markerad som abonnemang`)}><Icon name="plus" /><span className="occ-text"><b>{b.name}</b><small>Tryck för att lägga till</small></span></button></li>)}</ul></Section>}
    </Page>
  );
}

function BudgetSheet({ id }: { id: string }) {
  const { data } = useApp();
  const c = categoryOf(id, data.settings.categories), old = data.budgets.find((b) => b.id === id)?.amount;
  const a = useAmount(old || null);
  return <Sheet title={c.name} className="sheet-small" footer={<>{old ? <Button kind="bad" onClick={() => { closeSheet(); void setBudget(id, 0); }}>Ta bort</Button> : null}<Button kind="main" full={!old} disabled={a.value === null || a.value <= 0} onClick={() => { closeSheet(); void setBudget(id, a.value!); }}>Spara</Button></>}><AmountField label="Högst per månad" value={a.text} onChange={a.setText} big /></Sheet>;
}

/** Limits from what the user usually spends, with a bit less if they want to save. */
function SuggestSheet({ list }: { list: { id: string; usual: number }[] }) {
  const { data } = useApp();
  const [less, setLess] = useState<'0' | '10' | '20'>('10'), [off, setOff] = useState<Set<string>>(new Set());
  const at = (usual: number) => roundLimit(usual * (1 - Number(less) / 100)), picked = list.filter((x) => !off.has(x.id));
  const save = picked.reduce((a, x) => a + Math.max(0, x.usual - at(x.usual)), 0);
  return (
    <Sheet title="Förslag på budget" footer={<Button kind="main" full disabled={!picked.length} onClick={() => { closeSheet(); void setBudgets(picked.map((x) => ({ id: x.id, amount: at(x.usual) }))); }}>Använd {picked.length} {picked.length === 1 ? 'gräns' : 'gränser'}</Button>}>
      <Segments label="Hur mycket" value={less} onChange={setLess} options={[['0', 'Som vanligt'], ['10', '10 % mindre'], ['20', '20 % mindre']]} />
      <p className="sheet-text">Räknat på vad du har handlat för de senaste månaderna.{save >= 10000 ? <> Håller du det här sparar du ungefär <b>{formatKrRounded(save)} i månaden</b>.</> : ''}</p>
      <ul className="occs">{list.map((x) => { const on = !off.has(x.id), c = categoryOf(x.id, data.settings.categories); return <li key={x.id} className={cx('occ', on ? 'occ-paid' : 'occ-upcoming')}><span className="occ-main"><CategoryIcon id={x.id} /><span className="occ-text"><b>{c.name}</b><small>Brukar bli {formatKrRounded(x.usual)}</small></span><b className="num">{formatKr(at(x.usual))}</b></span><button type="button" className="punch" aria-pressed={on} aria-label={`${c.name}, ta med`} onClick={() => { const n = new Set(off); if (on) n.add(x.id); else n.delete(x.id); setOff(n); }}><Icon name="check" size={18} /></button></li>; })}</ul>
    </Sheet>
  );
}

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

export function BudgetPage() {
  const { data, recs, today } = useApp();
  const key = periodOf(today, data.settings.periodDay), sum = summarize(data, recs, key, today);
  const used = new Map<string, number>(), before = new Map<string, number>();
  for (const t of data.txns) if (!t.deletedAt && t.kind === 'expense') {
    if (t.date >= sum.from && t.date <= sum.to) used.set(t.category, (used.get(t.category) ?? 0) + mineOf(t));
    else if (t.date < sum.from && t.date >= addMonths(sum.from, -3)) before.set(t.category, (before.get(t.category) ?? 0) + mineOf(t));
  }
  const cats = allCategories(data.settings.categories).filter((c) => !INCOME_IDS.has(c.id));
  const limit = (id: string) => data.budgets.find((b) => b.id === id && !b.deletedAt)?.amount ?? 0;
  const withB = cats.filter((c) => limit(c.id));
  // What people buy day to day comes first. Rent and electricity are bills, and seldom need a limit.
  const DAILY = ['mat', 'noje', 'transport', 'klader', 'halsa', 'hem', 'husdjur', 'teknik'], place = (id: string) => (DAILY.includes(id) ? DAILY.indexOf(id) : CATEGORY_IDS.has(id) ? 20 : 10);
  const without = cats.filter((c) => !limit(c.id)).sort((x, y) => (used.get(y.id) ?? 0) + (before.get(y.id) ?? 0) - (used.get(x.id) ?? 0) - (before.get(x.id) ?? 0) || place(x.id) - place(y.id));
  const tips = suggestBudgets(data, today).filter((x) => !limit(x.id) && x.id !== 'ovrigt');
  const total = withB.reduce((s, c) => s + limit(c.id), 0), spent = withB.reduce((s, c) => s + (used.get(c.id) ?? 0), 0);
  const day = diffDays(sum.from, today) + 1, days = diffDays(sum.from, sum.to) + 1;
  return (
    <Page title="Budget" backTo="mer">
      <p className="lead">Gränser för utgifter i {monthName(key, today)}. Räkningar räknas inte in, de har du redan koll på.</p>
      {withB.length > 0 && <Section title="Dina gränser" aside={`${formatKrRounded(spent)} av ${formatKrRounded(total)}`}><ul className="gauges">{withB.map((c) => {
        const u = used.get(c.id) ?? 0, l = limit(c.id), fast = u > (l * day) / days && u <= l && day > 3;
        return <li key={c.id}><button type="button" className="gaugecard" onClick={() => openSheet(<BudgetSheet id={c.id} />)}>
          <Gauge value={u} max={l} size={92} stroke={10} tone={u > l ? 'bad' : fast ? 'warn' : 'good'} label={`${Math.round((u / l) * 100)} procent använt`}><CategoryIcon id={c.id} /></Gauge>
          <b>{c.name}</b><span className="num">{formatKrRounded(u)} av {formatKrRounded(l)}</span><small className={cx(u > l && 'minus')}>{u > l ? `${formatKrRounded(u - l)} över` : `${formatKrRounded(l - u)} kvar${fast ? ', går fort' : ''}`}</small></button></li>;
      })}</ul></Section>}
      {tips.length > 0 && <Button full kind={withB.length ? 'plain' : 'main'} icon="target" onClick={() => openSheet(<SuggestSheet list={tips} />)}>Föreslå gränser åt mig</Button>}
      <Section title={withB.length ? 'Utan gräns' : 'Välj kategori'}><div className="links">{without.map((c) => <LinkRow key={c.id} icon={c.icon} color={categoryColor(c.id)} title={c.name} text={before.get(c.id) ? `Du brukar lägga ${formatKrRounded(before.get(c.id)! / 3)}` : undefined} value={used.get(c.id) ? formatKrRounded(used.get(c.id)!) : undefined} onClick={() => openSheet(<BudgetSheet id={c.id} />)} />)}</div></Section>
    </Page>
  );
}

function GoalForm({ goal }: { goal?: Goal }) {
  const [name, setName] = useState(goal?.name ?? '');
  const t = useAmount(goal?.target ?? null), m = useAmount(goal?.monthly || null);
  const [deadline, setDeadline] = useState<string>(goal?.deadline ?? '');
  const { today } = useApp();
  const left = (t.value ?? 0) - (goal ? goalSaved(goal) : 0), months = isISO(deadline) && deadline > today ? Math.max(1, Math.ceil(diffDays(today, deadline) / 30.44)) : 0;
  const need = months && left > 0 ? Math.ceil(left / months / 1000) * 1000 : 0;
  const ok = name.trim() && t.value && t.value > 0;
  return (
    <Sheet title={goal ? 'Ändra sparmål' : 'Nytt sparmål'} footer={<>{goal && <Button kind="bad" icon="trash" onClick={() => { closeSheet(); void remove('goals', goal, goal.name); }}>Ta bort</Button>}<Button kind="main" full={!goal} disabled={!ok} onClick={() => {
      closeSheet();
      const v = { name: name.trim(), target: t.value!, monthly: Math.max(0, m.value ?? 0), deadline: isISO(deadline) ? deadline : null };
      void commit([{ table: 'goals', value: goal ? { ...goal, ...v } : (fresh({ ...v, deposits: [] }) as Goal) }], goal ? 'Sparmålet är ändrat' : `${v.name} tillagt`);
    }}>{goal ? 'Spara' : 'Lägg till'}</Button></>}>
      <TextField label="Vad sparar du till?" value={name} onChange={setName} placeholder="Buffert, resa, ny skärm" />
      <AmountField label="Mål" value={t.text} onChange={t.setText} />
      <DateField label="Klart till (om du vill)" value={deadline} onChange={setDeadline} />
      <AmountField label="Sparar per månad" value={m.text} onChange={m.setText} hint={need ? <>Du behöver spara {formatKr(need)} i månaden för att hinna. <button type="button" className="textlink" onClick={() => m.setText(toInput(need))}>Använd det</button></> : 'Dras av från det du har över varje månad.'} />
    </Sheet>
  );
}

function DepositSheet({ goal }: { goal: Goal }) {
  const { today } = useApp();
  const a = useAmount(goal.monthly || null);
  const [dir, setDir] = useState<'in' | 'out'>('in');
  return <Sheet title={goal.name} className="sheet-small" footer={<Button kind="main" full disabled={!a.value || a.value <= 0} onClick={() => { closeSheet(); void commit([{ table: 'goals', value: { ...goal, deposits: [...goal.deposits, { id: newId(), date: today, amount: dir === 'in' ? a.value! : -a.value! }] } }], dir === 'in' ? `${formatKr(a.value!)} sparat` : `${formatKr(a.value!)} uttaget`); }}>{dir === 'in' ? 'Sätt in' : 'Ta ut'}</Button>}>
    <Segments label="Åt vilket håll" value={dir} onChange={setDir} options={[['in', 'Sätta in'], ['out', 'Ta ut']]} /><AmountField label="Belopp" value={a.text} onChange={a.setText} big />
  </Sheet>;
}

export function GoalsPage() {
  const { data, today } = useApp();
  const goals = data.goals.filter((g) => !g.deletedAt);
  return (
    <Page title="Sparmål" backTo="mer">
      {!goals.length && <Empty icon="coins" title="Inget sparmål än" text="En buffert på en månads räkningar är en bra början." />}
      <ul className="goals">{goals.map((g) => {
        const s = goalSaved(g), left = g.target - s, months = g.monthly > 0 && left > 0 ? Math.ceil(left / g.monthly) : 0;
        return <li key={g.id} className="goal"><div className="goal-top"><Gauge value={s} max={g.target} size={104} stroke={11} label={`${Math.round((s / Math.max(1, g.target)) * 100)} procent sparat`}><b className="num">{Math.min(100, Math.floor((s / Math.max(1, g.target)) * 100))} %</b></Gauge><div><h2>{g.name}</h2><p className="num"><b>{formatKrRounded(s)}</b> av {formatKrRounded(g.target)}</p>
          <small>{left <= 0 ? 'Klart!' : months ? `Klart ${monthName(addMonths(today, months).slice(0, 7), today)} med ${formatKr(g.monthly)} i månaden` : 'Fyll i hur mycket du sparar per månad så räknar appen ut när du är klar.'}</small></div></div>
          <div className="row"><Button icon="plus" onClick={() => openSheet(<DepositSheet goal={g} />)}>Sätt in eller ta ut</Button><Button icon="edit" onClick={() => openSheet(<GoalForm goal={g} />)}>Ändra</Button></div></li>;
      })}</ul>
      <Button kind={goals.length ? 'plain' : 'main'} full icon="plus" onClick={() => openSheet(<GoalForm />)}>Nytt sparmål</Button>
    </Page>
  );
}

function LoanForm({ loan }: { loan?: Loan }) {
  const { data, recs, today } = useApp();
  const [name, setName] = useState(loan?.name ?? '');
  const b = useAmount(loan ? loanLeft(loan, data, recs, today) : null), p = useAmount(loan?.payment ?? null), f = useAmount(loan?.fee || null);
  const [rate, setRate] = useState(loan ? String(loan.rate).replace('.', ',') : '');
  const bills = data.bills.filter((x) => x.kind === 'bill' && !x.deletedAt && x.payer !== 'other').sort((x, y) => Number(y.category === 'lan') - Number(x.category === 'lan') || x.name.localeCompare(y.name, 'sv'));
  const [link, setLink] = useState(loan?.billId && bills.some((x) => x.id === loan.billId) ? loan.billId : '');
  const [next, setNext] = useState<string>(nextWithDay(28, today));
  const r = Number(rate.replace(',', '.') || 0), okRate = Number.isFinite(r) && r >= 0 && r < 1000;
  const ok = name.trim() && b.value !== null && b.value >= 0 && p.value !== null && p.value >= 0 && okRate && (link !== 'ny' || (isISO(next) && p.value > 0));
  const save = () => {
    closeSheet();
    const bill = link === 'ny' ? readBill(fresh({ kind: 'bill', name: name.trim(), category: 'lan', terms: [{ start: next, unit: 'month', every: 1, amount: p.value! }] })) : null;
    const v = { name: name.trim(), balance: b.value!, payment: p.value!, fee: Math.max(0, f.value ?? 0), rate: r, asOf: today, at: Date.now(), billId: bill?.id ?? (link || null) };
    void commit([...(bill ? [{ table: 'bills' as const, value: bill }] : []), { table: 'loans', value: loan ? { ...loan, ...v } : (fresh(v) as Loan) }], loan ? 'Lånet är ändrat' : `${v.name} tillagt`);
  };
  return (
    <Sheet title={loan ? 'Ändra lån' : 'Nytt lån'} footer={<>{loan && <Button kind="bad" icon="trash" onClick={() => { closeSheet(); void remove('loans', loan, loan.name); }}>Ta bort</Button>}<Button kind="main" full={!loan} disabled={!ok} onClick={save}>{loan ? 'Spara' : 'Lägg till'}</Button></>}>
      <TextField label="Namn" value={name} onChange={setName} placeholder="CSN, kreditkort, avbetalning" />
      <AmountField label="Kvar att betala i dag" value={b.text} onChange={b.setText} />
      <div className="pair"><TextField label="Ränta per år, %" value={rate} onChange={setRate} inputMode="decimal" error={okRate ? null : 'Skriv till exempel 7,5'} /><AmountField label="Avgift per månad" value={f.text} onChange={f.setText} /></div>
      <AmountField label="Betalar per månad" value={p.text} onChange={p.setText} hint="Hela beloppet, med ränta och avgift." />
      <SelectField label="Vilken räkning betalar lånet?" value={link} onChange={setLink} options={[['', 'Ingen, räkna ner varje månad'], ['ny', 'Skapa en ny räkning åt lånet'], ...bills.map((x) => [x.id, x.name] as [string, string])]} hint={link ? 'Skulden minskar när du bockar av räkningen.' : undefined} />
      {link === 'ny' && <DateField label="Nästa betalning" value={next} onChange={setNext} />}
    </Sheet>
  );
}

export function LoansPage() {
  const { data, recs, today } = useApp();
  // Everything below counts from today, whatever day each balance was typed in.
  const loans = useMemo(() => data.loans.filter((l) => !l.deletedAt).map((l) => ({ ...l, balance: loanLeft(l, data, recs, today), asOf: today })), [data, recs, today]);
  const extra = useAmount(null);
  const [how, setHow] = useState<Strategy>('avalanche');
  const x = Math.max(0, extra.value ?? 0);
  const base = useMemo(() => payoffPlan(loans, 0, 'avalanche', today), [loans, today]);
  const plan = useMemo(() => payoffPlan(loans, x, how, today), [loans, today, x, how]);
  const debt = loans.reduce((s, l) => s + l.balance, 0);
  return (
    <Page title="Lån" backTo="mer">
      {!loans.length ? <Empty icon="percent" title="Inga lån inlagda" text="Lägg in lån, krediter och avbetalningar så ser du när du är skuldfri och vad de kostar."><Button kind="main" icon="plus" onClick={() => openSheet(<LoanForm />)}>Lägg till lån</Button></Empty> : <>
        <div className="tiles"><div className="tile"><small>Kvar totalt</small><b className="num">{formatKrRounded(debt)}</b></div><div className="tile"><small>Skuldfri om</small><b>{plan.possible ? describeMonths(plan.months) : 'Aldrig'}</b></div></div>
        {!plan.possible && <p className="note note-bad"><Icon name="warn" size={18} />Med de här beloppen växer skulden, eftersom räntan och avgiften är högre än det du betalar.</p>}
        {plan.possible && <DebtChart curve={plan.curve} other={x > 0 && base.possible ? base.curve : undefined} />}
        {x > 0 && base.possible && <ul className="legend"><li><em className="key" />Med {formatKr(x)} extra</li><li><em className="key key-other" />Som nu</li></ul>}
        <Section title="Om du betalar extra">
          <AmountField label="Extra per månad" value={extra.text} onChange={extra.setText} />
          {x > 0 && loans.length > 1 && <Segments label="Ordning" value={how} onChange={setHow} options={[['avalanche', 'Högst ränta först'], ['snowball', 'Minst lån först']]} />}
          {x > 0 && plan.possible && <p className="note note-good" aria-live="polite"><Icon name="check" size={18} /><span>{base.possible ? <>Klar {describeMonths(Math.max(0, base.months - plan.months))} tidigare och {formatKrRounded(base.interest - plan.interest)} billigare.</> : <>Då blir du skuldfri om {describeMonths(plan.months)}.</>}</span></p>}
        </Section>
        <Section title="Dina lån"><ul className="occs">{loans.map((l) => { const pl = plan.loans.find((q) => q.id === l.id); return <li key={l.id}><button type="button" className="txn" onClick={() => openSheet(<LoanForm loan={data.loans.find((q) => q.id === l.id)!} />)}><CategoryIcon id="lan" /><span className="occ-text"><b>{l.name}</b><small>{String(l.rate).replace('.', ',')} % ränta, {formatKr(l.payment)} i månaden{pl && plan.possible ? `. Klart ${monthName(pl.doneKey, today)}, kostar ${formatKrRounded(pl.interest)}` : ''}</small></span><b className="num">{formatKrRounded(l.balance)}</b></button></li>; })}</ul></Section>
        <Button full icon="plus" onClick={() => openSheet(<LoanForm />)}>Lägg till lån</Button>
        <p className="aside-line">Lån som hör ihop med en räkning minskar när du bockar av den. Andra räknas ner varje månad av sig själva. Ändra lånet om banken säger något annat.</p>
      </>}
    </Page>
  );
}

export function SharedPage() {
  const { data, recs, today } = useApp();
  const debts = openDebts(data, recs, today);
  const get = debts.reduce((s, x) => s + Math.max(0, x.amount), 0), give = debts.reduce((s, x) => s + Math.max(0, -x.amount), 0);
  const shared = data.bills.filter((b) => !b.deletedAt && b.share < 100 && b.kind === 'bill');
  const any = shared.length > 0 || data.txns.some((t) => !t.deletedAt && (t.share ?? 100) < 100);
  const names = [...new Set(debts.map((x) => x.who))];
  return (
    <Page title="Delat med andra" backTo="mer">
      {!any ? <Empty icon="people" title="Inget delat än" text="Slå på Delas med någon på en räkning eller ett köp, så håller appen reda på vem som ska betala vad."><Button icon="plus" onClick={() => openSheet(<TxnForm shared />)}>Dela ett köp</Button></Empty> : <>
        <div className="tiles"><div className="tile"><small>Att få tillbaka</small><b className="num">{formatKr(get)}</b></div>{give > 0 && <div className="tile"><small>Att betala</small><b className="num">{formatKr(give)}</b></div>}</div>
        <Button full icon="plus" onClick={() => openSheet(<TxnForm shared />)}>Dela ett köp</Button>
        {names.map((n) => <Person key={n} name={n} debts={debts.filter((x) => x.who === n)} />)}
        {!names.length && <p className="note note-good"><Icon name="check" size={18} />Allt är uppgjort.</p>}
        {shared.length > 0 && <Section title="Räkningar ni delar"><ul className="occs">{shared.map((b) => <BillLine key={b.id} b={b} />)}</ul><Button full icon="share" onClick={() => void sendBills(shared)}>Skicka dem till den andras app</Button></Section>}
      </>}
    </Page>
  );
}

function Person({ name, debts }: { name: string; debts: Debt[] }) {
  const { today } = useApp();
  const net = debts.reduce((s, x) => s + x.amount, 0), both = debts.some((x) => x.amount < 0), who = name || 'Den andra';
  const verdict = net === 0 ? 'Det går jämnt ut.' : net > 0 ? `${who} ska betala dig ${formatKr(net)}.` : `Du ska betala ${who} ${formatKr(-net)}.`;
  const lines = debts.map((x) => `${x.name} ${formatDate(x.date, today)}, ${x.amount > 0 ? 'din' : 'min'} del: ${formatKr(x.amount)}`);
  const message = `Hej! ${net >= 0 ? `Din del blir ${formatKr(net)}` : `Jag är skyldig dig ${formatKr(-net)}`}:\n${lines.join('\n')}`;
  const names = [...new Set(debts.map((x) => x.name))], note = names.slice(0, 3).join(', ') + (names.length > 3 ? ' m.m.' : '');
  return (
    <Section title={who} aside={both ? undefined : formatKr(net)}>
      {both && <p className="lead"><b>{verdict}</b> {debts.some((x) => x.amount > 0) && 'Då är allt kvittat.'}</p>}
      <ul className="occs">{debts.map((x) => <li key={x.key}><button type="button" className="txn" onClick={() => void settleDebts([x])}>{x.occ ? <CategoryIcon id={x.occ.bill.category} /> : <CategoryIcon id={x.txn!.category} />}<span className="occ-text"><b>{x.name}</b><small>{formatDate(x.date, today)}, tryck när {x.amount > 0 ? 'du fått pengarna' : 'du har betalat'}</small></span><b className={cx('num', x.amount > 0 && 'plus')}>{x.amount > 0 ? '+' : ''}{formatKr(x.amount)}</b><span className="punch punch-in" aria-hidden="true"><Icon name="check" size={18} /></span></button></li>)}</ul>
      {net < 0 && <div className="row row-main"><SwishButton who={name} amount={-net} message={note} /></div>}
      {net > 0 && <div className="row row-main"><Button kind="main" full icon="qr" onClick={() => askForMoney(message, net, note)}>Be om {formatKr(net)} med Swish</Button></div>}
      <div className="row row-even"><Button icon="copy" onClick={() => void copyText(message, 'Meddelandet är')}>Kopiera text</Button><Button icon="check" onClick={() => void settleDebts(debts)}>{both ? 'Allt uppgjort' : 'Allt återbetalt'}</Button></div>
    </Section>
  );
}

export function BillAccountPage() {
  const { data, recs, today } = useApp();
  const a = billAccount(data, recs, today);
  return (
    <Page title="Räkningskonto" backTo="mer">
      {!a.count ? <Empty icon="bank" title="Lägg in dina räkningar först" text="Då räknar appen ut hur mycket du ska föra över varje månad för att alltid ha pengar till dem." /> : <>
        <p className="lead">Med ett eget konto för räkningar betalar du lika mycket varje månad, även när den stora årsräkningen kommer.</p>
        <div className="tiles"><div className="tile"><small>För över varje månad</small><b className="num">{formatKr(a.monthly)}</b></div><div className="tile"><small>Ha på kontot från start</small><b className="num">{formatKr(a.buffer)}</b></div></div>
        <p className="aside-line">Räknat på {a.count} återkommande räkningar det kommande året, med hela beloppen.</p>
        <Button icon="copy" onClick={() => void copyText(toInput(a.monthly), 'Beloppet är')}>Kopiera beloppet</Button>
      </>}
    </Page>
  );
}

export function RemindersPage() {
  const { data, recs, today } = useApp();
  const [days, setDays] = useState(String(data.settings.remindDays));
  const [months, setMonths] = useState('0');
  const forever = months === '0';
  const own = data.bills.filter((b) => b.kind === 'bill' && !b.deletedAt && !b.paused && !b.autoMark);
  const cal = useMemo(() => inCalendar(data.bills, recs, today, data.settings.inCalendar), [data, recs, today]);
  const list = forever ? [] : occurrences(own, recs, today, addMonths(today, Number(months)), today).filter((o) => o.status !== 'paid' && o.status !== 'skipped');
  const autos = data.bills.some((b) => b.kind === 'bill' && !b.deletedAt && b.autoMark), some = cal.fresh.length < cal.all.length, count = forever ? cal.fresh.length : list.length;
  const give = async (rows: Lasting[] | null) => {
    const text = rows ? toRepeatingIcs(rows, Number(days), Date.now()) : toIcs(list, Number(days), Date.now());
    if (!(await giveFile('brakoll-rakningar.ics', 'text/calendar', text))) return;
    void updateSettings({ remindDays: Number(days), ...(rows && { inCalendar: { ...data.settings.inCalendar, ...Object.fromEntries(rows.map((r) => [r.bill.id, r.key])) } }) });
    toast('Kalenderfilen är klar');
  };
  const cleared = () => {
    const left = { ...data.settings.inCalendar };
    for (const w of cal.wrong) delete left[w.id];
    void updateSettings({ inCalendar: left });
  };
  const badge = async () => {
    if (data.settings.badge) { void updateSettings({ badge: false }); return; }
    const can = 'setAppBadge' in navigator;
    const ok = can && ('Notification' in window ? (await Notification.requestPermission()) === 'granted' : true);
    if (ok) void updateSettings({ badge: true }, 'Siffran visas på appens ikon');
    else toast('Telefonen tillåter inte siffror på ikonen. Lägg först appen på hemskärmen.', { tone: 'bad' });
  };
  return (
    <Page title="Påminnelser" backTo="mer">
      <p className="lead">Lägg räkningarna i telefonens kalender, så påminner den dig klockan nio.</p>
      <SelectField label="Påminn mig" value={days} onChange={setDays} options={[['0', 'Samma dag'], ['1', 'Dagen före'], ['2', 'Två dagar före'], ['3', 'Tre dagar före'], ['7', 'En vecka före']]} />
      <SelectField label="Hur långt fram" value={months} onChange={setMonths} options={[['0', 'Tills vidare, lägg in en gång'], ['3', 'Tre månader, dag för dag'], ['12', 'Ett år, dag för dag']]} />
      {forever && count > 0 && Number(days) < 3 && <p className="tip tip-first"><Icon name="info" /><span>Kalendern vet inte när banken har stängt. <button type="button" className="textlink" onClick={() => setDays('3')}>Välj tre dagar före</button> så hinner du även vid en helg.</span></p>}
      {forever && cal.wrong.length > 0 && <div className="note"><Icon name="info" /><div><p><b>Stämmer inte längre i kalendern</b></p><p>{cal.wrong.map((w) => `${w.name} (${w.why})`).join(', ')}. Ta bort {cal.wrong.length === 1 ? 'den' : 'dem'} i kalendern först.</p><button type="button" className="textlink" onClick={cleared}>Jag har tagit bort {cal.wrong.length === 1 ? 'den' : 'dem'}</button></div></div>}
      {forever && !count && some
        ? <><p className="done-line"><Icon name="check" />{cal.all.length === 1 ? 'Räkningen har lagts' : `Alla ${cal.all.length} räkningar har lagts`} i kalendern</p><Button full icon="calendar" onClick={() => void give(cal.all)}>Lägg in alla igen</Button></>
        : <Button kind="main" full icon="calendar" disabled={!count} onClick={() => void give(forever ? cal.fresh : null)}>{count ? `Lägg ${count} ${forever && some ? (count === 1 ? 'ny räkning' : 'nya räkningar') : count === 1 ? 'räkning' : 'räkningar'} i kalendern` : 'Inga räkningar att påminna om'}</Button>}
      {forever && count > 0 && some && <p className="aside-line">{cal.fresh.map((r) => r.bill.name).join(', ')}. De andra har du redan lagt in. <button type="button" className="textlink" onClick={() => void give(cal.all)}>Lägg in alla igen</button></p>}
      <p className="aside-line">{forever ? 'Varje räkning upprepas av sig själv. Påminnelsen kommer även om du redan har betalat.' : 'Varje förfallodag blir en egen händelse med belopp och OCR. Gör om det när tiden har gått ut.'}{autos && ' Räkningar som bockas av automatiskt är inte med.'}</p>
      {forever && count > 0 && !some && <p className="aside-line">Välj gärna en egen kalender för dem, till exempel Räkningar. Då kan du ta bort alla på en gång.</p>}
      <Section title="Siffra på ikonen"><Button onClick={() => void badge()}>{data.settings.badge ? 'Stäng av siffran' : 'Visa antal räkningar att betala'}</Button><p className="aside-line">Siffran uppdateras när du öppnar appen.</p></Section>
    </Page>
  );
}

export function TrashPage() {
  const { data, today } = useApp();
  const since = Date.now() - 60 * 864e5;
  const pick = <T extends Entity>(l: T[]) => l.filter((x) => x.deletedAt && x.deletedAt > since);
  const rows = [
    ...pick(data.bills).map((x) => ({ x, name: (x as Bill).name, kind: x.kind === 'income' ? 'Inkomst' : 'Räkning', back: () => restore('bills', x, x.name) })),
    ...pick(data.txns).map((x) => ({ x, name: `${x.text || 'Utgift'}, ${formatKr(x.amount)}`, kind: x.kind === 'income' ? 'Inkomst' : 'Utgift', back: () => restore('txns', x, x.text || 'Posten') })),
    ...pick(data.goals).map((x) => ({ x, name: x.name, kind: 'Sparmål', back: () => restore('goals', x, x.name) })),
    ...pick(data.loans).map((x) => ({ x, name: x.name, kind: 'Lån', back: () => restore('loans', x, x.name) })),
  ].sort((a, b) => b.x.deletedAt! - a.x.deletedAt!);
  return (
    <Page title="Papperskorg" backTo="mer">
      {rows.length ? <><p className="lead">Tryck för att ta tillbaka. Det här rensas efter 60 dagar.</p><ul className="occs">{rows.map((r) => <li key={r.x.id}><button type="button" className="txn" onClick={() => void r.back()}><Icon name="repeat" /><span className="occ-text"><b>{r.name}</b><small>{r.kind}, borttagen {formatDate(new Date(r.x.deletedAt!).toISOString().slice(0, 10), today)}</small></span></button></li>)}</ul></>
        : <Empty icon="trash" title="Tomt" text="Det du tar bort hamnar här i 60 dagar." />}
    </Page>
  );
}
