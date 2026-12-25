import { useState, type ReactNode } from 'react';
import { categoryColor, categoryOf } from '../core/categories.ts';
import { currentTerm, isAutomatic, partsSum, type Occ } from '../core/bills.ts';
import { holidayName } from '../core/bankdays.ts';
import { diffDays, formatDate, formatDateShort, isISO, relative, weekday, type ISO } from '../core/dates.ts';
import { formatKr, shareOf, toInput, type Ore } from '../core/money.ts';
import { readGiro } from '../core/ocr.ts';
import { describeRule } from '../core/recurrence.ts';
import { occurrences } from '../core/bills.ts';
import { addPhoto, editOcc, pay, skip, unpay, payPart, removePart } from '../data/actions.ts';
import type { Bill } from '../core/types.ts';
import { getState, useApp } from '../data/store.ts';
import { Photos } from './photos.tsx';
import { closeAllSheets, closeSheet, go, openSheet } from './shell.ts';
import { LinkButton, AmountField, Button, CategoryIcon, copyText, cx, DateField, pickFile, Sheet, TextField, useAmount } from './parts.tsx';
import { swishLink, swishNumber } from '../core/swish.ts';
import { SwishButton } from './swish.tsx';
import { Icon } from './icons.tsx';
import { Gauge } from './rings.tsx';

export const METHOD_NAMES = { manual: 'Betalar själv', efaktura: 'E-faktura', autogiro: 'Autogiro', card: 'Dras på kort', swish: 'Swish' } as const;

export const otherName = (b: Bill) => b.shareWith || 'den andra';

/** Guessed amounts always say so. */
/** What is left to pay on an open bill, or what a paid one cost. */
export const dueOf = (o: Occ): Ore => (o.status === 'paid' || o.status === 'skipped' ? o.amount : o.left);
export const occKr = (o: Occ) => (o.estimated ? 'ca ' : '') + formatKr(dueOf(o));

/** One short line that answers "when, and do I have to do something?" */
export function whenText(o: Occ, today: ISO): string {
  if (o.status === 'paid') {
    const on = o.rec?.paidOn ?? o.due;
    const verb = o.bill.kind === 'income' ? 'Kom' : o.rec?.auto ? 'Drogs' : 'Betald';
    return `${verb} ${formatDate(on, today)}`;
  }
  if (o.status === 'skipped') return 'Överhoppad';
  if (o.status === 'overdue') return `Förföll ${formatDate(o.due, today)}, ${relative(o.due, today)}`;
  if (o.bill.kind === 'income') return `Kommer ${formatDate(o.payBy, today)}`;
  if (isAutomatic(o.bill)) return `Dras ${formatDate(o.payBy, today)}`;
  if (o.payBy <= today) return o.due === today ? 'Betala i dag' : `Betala i dag, förfaller ${formatDate(o.due, today)}`;
  return `Betala senast ${relative(o.payBy, today) === 'i morgon' ? 'i morgon' : formatDate(o.payBy, today)}`;
}

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** The same in as few words as a list row has room for. */
export function shortWhen(o: Occ, today: ISO): string {
  if (o.status === 'overdue') { const n = diffDays(o.due, today); return n === 1 ? 'Förföll i går' : `${n} dagar sen`; }
  if (o.status !== 'soon' && o.status !== 'upcoming') return whenText(o, today);
  if (o.bill.kind === 'income' || isAutomatic(o.bill)) return whenText(o, today);
  if (o.payBy <= today) return 'Betala i dag';
  return relative(o.payBy, today) === 'i morgon' ? 'Betala i morgon' : `Senast ${formatDateShort(o.payBy)}`;
}

/** Why the day to act differs from the date on the invoice. */
function shiftReason(o: Occ, today: ISO): string | null {
  if (o.payBy === o.due || o.status === 'overdue' || o.status === 'paid' || o.status === 'skipped') return null;
  const why = holidayName(o.due)?.toLowerCase() ?? (weekday(o.due) === 6 ? 'en lördag' : weekday(o.due) === 7 ? 'en söndag' : 'en bankfri dag');
  const Day = cap(formatDate(o.due, today));
  if (o.payBy < today) return `${Day} är ${why}, så betala helst i dag. Banken kan annars dra pengarna först nästa bankdag.`;
  return o.payBy < o.due
    ? `${Day} är ${why}. ${o.bill.kind === 'income' ? 'Pengarna brukar komma' : 'Betala'} ${formatDate(o.payBy, today)} så är du säker.`
    : `${Day} är ${why}, så pengarna dras ${formatDate(o.payBy, today)}.`;
}

export function togglePaid(o: Occ) {
  if (o.status === 'paid') { void unpay(o); return; }
  if (o.status === 'skipped') { void unpay(o); return; }
  if (o.bill.variable && o.rec?.amount == null) { openSheet(<PaySheet occ={o} />); return; }
  void pay(o);
}

/** `byDate` is for lists where every row is the same bill, so the date is what tells them apart. */
export function OccRow({ o, byDate }: { o: Occ; byDate?: boolean }) {
  const { today } = useApp();
  const paid = o.status === 'paid', income = o.bill.kind === 'income';
  const done = income ? 'mottagen' : 'betald';
  const [going, setGoing] = useState(false);
  // Colour means "still to pay". It drains out of the ticket before the bill moves on.
  const ticket = !byDate && !income && (o.status === 'overdue' || (o.status === 'soon' && !isAutomatic(o.bill)));
  const tap = () => {
    if (going) return;
    if (!ticket || (o.bill.variable && o.rec?.amount == null) || matchMedia('(prefers-reduced-motion: reduce)').matches) { togglePaid(o); return; }
    setGoing(true); setTimeout(() => { togglePaid(o); setGoing(false); }, 300);
  };
  return (
    <li className={cx('occ', 'occ-' + o.status, o.bill.name.length > 13 && 'occ-long', ticket && 'ticket', going && 'ticket-going')} style={{ '--c': categoryColor(o.bill.category) }}>
      <button type="button" className="occ-main" onClick={() => openSheet(<OccSheet id={o.id} due={o.due} />)}>
        {!byDate && <CategoryIcon id={o.bill.category} />}
        <span className="occ-text"><b>{byDate ? cap(formatDate(o.due, today)) : o.bill.name}</b><small>{shortWhen(o, today)}</small></span>
        <span className="occ-sum">
          <b className="num">{income ? '+' : ''}{occKr(o)}</b>
          {o.left > 0 && o.left < o.amount ? <small className="num">kvar av {formatKr(o.amount)}</small> : o.bill.payer === 'other' ? <small>till {otherName(o.bill)}</small> : o.bill.share < 100 && <small className="num">din del {formatKr(o.mine)}</small>}
        </span>
      </button>
      <button type="button" className="punch" aria-pressed={paid} aria-label={`${o.bill.name}${byDate ? ' ' + formatDate(o.due, today) : ''}, ${paid ? `${done}. Ångra` : `markera som ${done}`}`} onClick={tap}>
        {o.status === 'skipped' ? <Icon name="skip" size={16} /> : <Icon name="check" size={22} />}
      </button>
    </li>
  );
}

function Guess({ o, onUse }: { o: Occ; onUse: (v: string) => void }) {
  return <>Appen gissade på {formatKr(o.amount)}. <button type="button" className="textlink" onClick={() => onUse(toInput(o.amount))}>Använd det</button></>;
}

export function PaySheet({ occ }: { occ: Occ }) {
  const { today } = useApp();
  // A guess is never filled in: tapping straight through would turn it into history.
  const a = useAmount(occ.estimated ? null : occ.amount), settled = occ.status === 'paid';
  const [on, setOn] = useState<string>(occ.rec?.paidOn ?? today);
  const ok = a.value !== null && a.value >= 0 && isISO(on);
  const income = occ.bill.kind === 'income';
  return (
    <Sheet title={income ? 'Hur mycket kom in?' : occ.bill.payer === 'other' ? 'Vad blev din del?' : 'Vad blev beloppet?'} className="sheet-small" footer={<Button kind="paid" full icon="check" disabled={!ok} onClick={() => { closeSheet(); if (settled) void editOcc(occ, { amount: a.value!, paidOn: on }, `${occ.bill.name}: ${formatKr(a.value!)}`); else void pay(occ, { amount: a.value!, on }); }}>{settled ? 'Spara' : income ? 'Markera som mottagen' : 'Markera som betald'}</Button>}>
      <AmountField label={occ.bill.name} value={a.text} onChange={a.setText} big error={a.text && a.value === null ? 'Skriv ett belopp, till exempel 749,50' : null} hint={occ.estimated ? <Guess o={occ} onUse={a.setText} /> : undefined} />
      <DateField label={income ? 'Kom den' : 'Betald den'} value={on} onChange={setOn} />
    </Sheet>
  );
}

function PartSheet({ occ }: { occ: Occ }) {
  const { today } = useApp();
  const a = useAmount(null), [on, setOn] = useState<string>(today);
  const ok = a.value !== null && a.value > 0 && isISO(on), rest = occ.left - (a.value ?? 0);
  return (
    <Sheet title="Betala en del" className="sheet-small" footer={<Button kind="paid" full icon="check" disabled={!ok} onClick={() => { closeSheet(); void payPart(occ, a.value!, on); }}>{rest <= 0 && ok ? 'Betald helt' : 'Spara'}</Button>}>
      <AmountField label="Hur mycket betalade du?" value={a.text} onChange={a.setText} big error={a.text && a.value === null ? 'Skriv ett belopp, till exempel 500' : null} hint={!ok ? `${formatKr(occ.left)} kvar att betala` : rest > 0 ? `Sedan är ${formatKr(rest)} kvar` : 'Då är hela räkningen betald'} />
      <DateField label="Betalade den" value={on} onChange={setOn} />
    </Sheet>
  );
}

function EditOccSheet({ occ }: { occ: Occ }) {
  const a = useAmount(occ.amount);
  const [due, setDue] = useState<string>(occ.due);
  const [paidOn, setPaidOn] = useState<string>(occ.rec?.paidOn ?? '');
  const [note, setNote] = useState(occ.rec?.note ?? '');
  const paid = occ.status === 'paid';
  const ok = a.value !== null && a.value >= 0 && isISO(due) && (!paid || isISO(paidOn));
  const save = () => {
    closeSheet();
    void editOcc(occ, { amount: a.value!, due, note: note.trim(), ...(paid ? { paidOn } : {}) }, 'Ändringen är sparad');
  };
  return (
    <Sheet title="Ändra bara den här" dirty={() => a.value !== occ.amount || due !== occ.due || note !== (occ.rec?.note ?? '')} footer={<Button kind="main" full disabled={!ok} onClick={save}>Spara</Button>}>
      <p className="sheet-text">Gäller bara {formatDate(occ.due, getState().today)}. Kommande räkningar påverkas inte.</p>
      <AmountField label={occ.bill.payer === 'other' ? 'Din del' : 'Belopp'} value={a.text} onChange={a.setText} />
      <DateField label="Förfallodag" value={due} onChange={setDue} />
      {paid && <DateField label="Betald den" value={paidOn} onChange={setPaidOn} />}
      <TextField label="Anteckning" value={note} onChange={setNote} maxLength={300} />
    </Sheet>
  );
}

function SlipCell({ label, value, copy, raw, hero }: { label: string; value: ReactNode; copy?: boolean; raw?: string; hero?: boolean }) {
  const inner = <><small>{label}</small><b className="num">{value}</b>{copy && <Icon name="copy" size={18} />}</>;
  const cls = cx('cell', hero && 'cell-hero', hero && (String(value).length > 12 ? 'cell-longer' : String(value).length > 8 && 'cell-long'), copy && 'cell-copy');
  return copy ? <button type="button" className={cls} aria-label={`Kopiera ${label.toLowerCase()}`} onClick={() => void copyText(raw ?? String(value), label)}>{inner}</button> : <div className={cls}>{inner}</div>;
}

/** The state in words and colour, right under the amount. */
function Pill({ o }: { o: Occ }) {
  const { today } = useApp();
  const tone = o.status === 'paid' ? 'good' : o.status === 'overdue' ? 'bad' : o.status === 'soon' && !isAutomatic(o.bill) ? 'warn' : 'plain';
  return <span key={o.status} className={'pill pill-' + tone}><Icon name={tone === 'good' ? 'check' : tone === 'plain' ? 'calendar' : 'warn'} size={18} />{whenText(o, today)}</span>;
}

function SlipFields({ o: given, amount, children }: { o: Occ; amount?: Ore; children?: ReactNode }) {
  const o = amount === undefined ? given : { ...given, amount, left: Math.max(0, amount - partsSum(given.rec)), estimated: false, mine: given.bill.payer === 'other' ? amount : shareOf(amount, given.bill.share) };
  const { today } = useApp();
  const b = o.bill, paid = o.status === 'paid', income = b.kind === 'income', inParts = o.left > 0 && o.left < o.amount;
  const giro = b.giro ? readGiro(b.giro) : null;
  const term = currentTerm(b, o.nominal), other = b.payer === 'other';
  return (
    <div className="slip">
      <div className={cx('stubcard', 'stubcard-' + o.status)} style={{ '--c': categoryColor(b.category) }}>
      <span className="stubcard-top"><CategoryIcon id={b.category} /><span>{categoryOf(b.category, getState().data.settings.categories).name}</span></span>
      <SlipCell hero label={`${inParts ? 'Kvar att betala' : other ? 'Din del' : 'Belopp'}${o.estimated ? ', ungefär' : ''}`} value={occKr(o)} raw={(dueOf(o) / 100).toFixed(dueOf(o) % 100 ? 2 : 0).replace('.', ',')} copy={!paid && !income && !o.estimated} />
      {children}
      </div>
      <div className="slip-rows">
      {inParts && <SlipCell label="Betalt hittills" value={`${formatKr(o.amount - o.left)} av ${formatKr(o.amount)}`} />}
      <SlipCell label={income ? 'Betalningsdag' : 'Förfallodag'} value={formatDate(o.due, today)} />
      <SlipCell label={income ? 'Sort' : other ? 'Betalas till' : 'Sätt'} value={income ? describeRule(term.unit, term.every) : other ? otherName(b) : METHOD_NAMES[b.method]} />
      {!other && b.giro && <SlipCell label={b.method === 'swish' && swishNumber(b.giro) ? 'Swish-nummer' : giro?.kind === 'plusgiro' ? 'Plusgiro' : giro?.kind === 'bankgiro' ? 'Bankgiro' : 'Till konto'} value={giro?.formatted ?? b.giro} raw={giro?.formatted ?? b.giro} copy />}
      {!other && b.ocr && <SlipCell label="OCR eller referens" value={b.ocr} raw={b.ocr.replace(/\s/g, '')} copy />}
      {b.share < 100 && !other && <SlipCell label="Din del" value={`${formatKr(o.mine)} (${b.share} %)`} />}
      {other && <SlipCell label="Hela räkningen" value={o.estimated ? `Din del är ${b.share} %` : b.share > 0 ? `${formatKr(Math.round(o.amount * 100 / b.share))}, din del är ${b.share} %` : formatKr(term.amount)} />}
      </div>
    </div>
  );
}

/** Finds the same due date again after every change, so the open slip is always current. */
export function useOcc(id: string, due: ISO): Occ | null {
  const s = useApp();
  const [billId, nominal] = id.split('|');
  const bills = s.data.bills.filter((b) => b.id === billId);
  const now = s.recs.get(id)?.due ?? nominal;
  const lo = [now, due, nominal].sort()[0], hi = [now, due, nominal].sort()[2];
  return occurrences(bills.map((b) => ({ ...b, paused: false })), s.recs, lo, hi, s.today, s.data.settings.soonDays).find((o) => o.id === id) ?? null;
}

/** The due date shown as the payment slip it is, with every field one tap from the clipboard. */
export function OccSheet({ id, due }: { id: string; due: ISO }) {
  const { today } = useApp();
  const o = useOcc(id, due);
  if (!o) return <Sheet title="Räkning"><p className="sheet-text">Räkningen finns inte längre.</p></Sheet>;
  const b = o.bill, paid = o.status === 'paid', income = b.kind === 'income';
  const reason = shiftReason(o, today);
  return (
    <Sheet title={b.name} className="sheet-slip" footer={
      paid ? <><Button icon="edit" kind={o.estimated ? 'main' : 'plain'} onClick={() => openSheet(<EditOccSheet occ={o} />)}>{o.estimated ? 'Skriv rätt belopp' : 'Ändra'}</Button><Button onClick={() => void unpay(o)}>{income ? 'Inte mottagen' : 'Inte betald'}</Button></>
        : o.status === 'skipped' ? <Button kind="main" full onClick={() => void unpay(o)}>Ta tillbaka</Button>
          : <Button kind="paid" full icon="check" onClick={() => togglePaid(o)}>{income ? 'Markera som mottagen' : 'Markera som betald'}</Button>}>
      <SlipFields o={o}><Pill o={o} /></SlipFields>
      {paid && o.estimated && <p className="note"><Icon name="info" size={18} />Beloppet är en gissning, eftersom räkningen varierar.</p>}
      {reason && <p className="note"><Icon name="info" size={18} />{reason}</p>}
      {(o.rec?.note || b.note) && <p className="note"><Icon name="note" size={18} />{o.rec?.note || b.note}</p>}
      {!!o.rec?.parts?.length && <ul className="occs parts">{o.rec.parts.map((p, i) => <li key={i} className="occ"><span className="occ-main"><span className="occ-text"><b className="num">{formatKr(p.amount)}</b><small>Betalt {formatDate(p.date, today)}</small></span></span><button type="button" className="iconbtn" aria-label={`Ta bort delbetalningen på ${formatKr(p.amount)}`} onClick={() => void removePart(o, i)}><Icon name="close" size={18} /></button></li>)}</ul>}
      <Photos ids={o.rec?.files ?? []} title={b.name} onRemove={(id) => void editOcc(o, { files: (getState().recs.get(o.id)?.files ?? []).filter((x) => x !== id) }, 'Bilden är borttagen')} />
      {!paid && o.status !== 'skipped' && o.left > 0 && !o.estimated && (b.payer === 'other' ? <SwishButton who={b.shareWith} amount={o.left} message={b.name} /> : b.method === 'swish' && swishNumber(b.giro) && <LinkButton full icon="wallet" href={swishLink(swishNumber(b.giro)!, o.left, b.ocr || b.name)}>Öppna Swish</LinkButton>)}
      <div className="actions">
        {!income && <button type="button" onClick={() => pickFile('image/*,application/pdf', (f) => void addPhoto(o, f))}><Icon name="camera" />Lägg till bild</button>}
        {!income && !paid && o.status !== 'skipped' && o.left > 0 && <button type="button" onClick={() => openSheet(<PartSheet occ={o} />)}><Icon name="wallet" />Betala en del</button>}
        {!paid && o.status !== 'skipped' && <button type="button" onClick={() => openSheet(<EditOccSheet occ={o} />)}><Icon name="edit" />Ändra bara den här</button>}
        {!paid && o.status !== 'skipped' && <button type="button" onClick={() => { closeSheet(); void skip(o); }}><Icon name="skip" />Hoppa över</button>}
        <button type="button" onClick={() => { closeAllSheets(); go('rakning/' + b.id); }}><Icon name="chart" />Priser och historik</button>
      </div>
    </Sheet>
  );
}

/**
 * One bill at a time: copy to the bank app, come back, tick off, next. The list is fixed when
 * the round starts, so nothing jumps around while paying.
 */
export function PayRound({ list }: { list: Occ[] }) {
  const [at, setAt] = useState(0);
  const [paid, setPaid] = useState<Ore[]>([]);
  if (at >= list.length) return (
    <Sheet title="Rundan är klar" className="sheet-small" footer={<Button kind="main" full onClick={closeSheet}>Stäng</Button>}>
      <div className="round-done"><Gauge value={paid.length} max={list.length} size={132} stroke={13} label={`${paid.length} av ${list.length} betalda`}><Icon name="check" size={52} /></Gauge></div>
      <p className="sheet-text">{paid.length ? <>Du betalade {paid.length} {paid.length === 1 ? 'räkning' : 'räkningar'} på <b className="num">{formatKr(paid.reduce((a, b) => a + b, 0))}</b>.</> : 'Inget bockades av den här gången.'}{paid.length < list.length && ' Resten ligger kvar under Räkningar.'}</p>
    </Sheet>
  );
  return <RoundStep key={list[at].id} id={list[at].id} due={list[at].due} at={at} count={list.length} onNext={(sum) => { if (sum !== null) setPaid([...paid, sum]); setAt(at + 1); }} />;
}

function RoundStep({ id, due, at, count, onNext }: { id: string; due: ISO; at: number; count: number; onNext: (sum: Ore | null) => void }) {
  const o = useOcc(id, due);
  const { today } = useApp();
  const a = useAmount(o?.estimated ? null : o?.amount);
  if (!o) return <Sheet title="Räkningen finns inte längre" footer={<Button kind="main" full onClick={() => onNext(null)}>Nästa</Button>}><p className="sheet-text">Den har tagits bort.</p></Sheet>;
  const ask = o.bill.variable && o.rec?.amount == null, reason = shiftReason(o, today);
  const amount = ask ? a.value : o.amount;
  return (
    <Sheet title={o.bill.name} className="sheet-slip" footer={<><Button onClick={() => onNext(null)}>Hoppa till nästa</Button><Button kind="paid" icon="check" disabled={amount === null || amount < 0} onClick={() => { void pay(o, { amount: amount! }); onNext(Math.max(0, amount! - partsSum(o.rec))); }}>Betald</Button></>}>
      <p className="round-count" aria-live="polite">Räkning {at + 1} av {count}</p>
      <div className="round-bar" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} className={i < at ? 'on' : i === at ? 'now' : ''} />)}</div>
      {ask && <AmountField label={o.bill.payer === 'other' ? 'Vad blev din del?' : 'Vad står det på fakturan?'} value={a.text} onChange={a.setText} hint={o.estimated ? <Guess o={o} onUse={a.setText} /> : undefined} />}
      <SlipFields o={o} amount={amount ?? undefined} />
      {!o.bill.giro && !o.bill.ocr && o.bill.method === 'manual' && o.bill.payer === 'me' && <p className="aside-line">Lägg in bankgiro och OCR på räkningen, så kan du kopiera dem härifrån nästa gång.</p>}
      {reason && <p className="note"><Icon name="info" size={18} />{reason}</p>}
    </Sheet>
  );
}

export function OccList({ list, byDate }: { list: Occ[]; byDate?: boolean }) {
  return <ul className="occs">{list.map((o) => <OccRow key={o.id} o={o} byDate={byDate} />)}</ul>;
}

export const sumOf = (list: Occ[]): Ore => list.reduce((a, o) => a + dueOf(o), 0);
