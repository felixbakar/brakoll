import { useState } from 'react';
import { cashPart, currentTerm, yearlyCost } from '../core/bills.ts';
import { guessCategory } from '../core/categories.ts';
import { addDays, addMonths, diffDays, formatDate, isISO, relative, type ISO } from '../core/dates.ts';
import { trialIcs } from '../core/ics.ts';
import { formatKr, formatKrRounded } from '../core/money.ts';
import { describeRule } from '../core/recurrence.ts';
import type { Bill, Unit } from '../core/types.ts';
import { patchBill, remove, saveBill } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { CancelSheet } from './cancel.tsx';
import { Icon } from './icons.tsx';
import { AmountField, Button, DateField, giveFile, SelectField, Sheet, TextField, Toggle, useAmount } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';

const priceOf = (b: Bill, day: ISO) => { const t = currentTerm(b, addDays(day, 1)); return `${formatKr(cashPart(b, t.amount))} ${describeRule(t.unit, t.every).toLowerCase()}`; };
export const inTrial = (b: Bill, today: ISO) => !!b.trial && b.trial >= today && !b.deletedAt && !b.paused && !(b.end && b.end <= b.trial);
const left = (day: ISO, today: ISO) => { const n = diffDays(today, day); return n === 0 ? 'Sista dagen är i dag' : n === 1 ? 'Sista dagen är i morgon' : `${n} dagar kvar`; };

/** Four questions are enough for something that is free now and costs later. */
export function TrialSheet() {
  const { today } = useApp();
  const [name, setName] = useState(''), [day, setDay] = useState<string>(addMonths(today, 1)), [rule, setRule] = useState('month:1'), [remind, setRemind] = useState(true), [tried, setTried] = useState(false);
  const amount = useAmount(null);
  const bad = { name: name.trim() ? null : 'Skriv vad det är', day: isISO(day) && day >= today ? null : 'Välj en dag framåt', amount: amount.value ? null : 'Skriv vad det kostar sedan' };
  const [unit, every] = [rule.split(':')[0] as Unit, Number(rule.split(':')[1])];
  const save = async () => {
    setTried(true);
    if (Object.values(bad).some(Boolean)) return;
    const n = name.trim(), g = guessCategory(n);
    // The phone only opens its share sheet as a direct answer to a tap, so that comes first.
    if (remind) await giveFile('sag-upp.ics', 'text/calendar', trialIcs({ id: `${n.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${day}`, name: n }, day, `${formatKr(amount.value!)} ${describeRule(unit, every).toLowerCase()}`, Date.now()));
    closeSheet();
    void saveBill({ kind: 'bill', name: n, category: g?.category ?? 'streaming', method: 'card', autoMark: true, variable: false, giro: '', ocr: '', share: 100, shareWith: '', payer: 'me', subscription: true, trial: day, note: '' }, { start: addDays(day, 1), unit, every, amount: amount.value! }, null);
  };
  return (
    <Sheet title="Ny gratisperiod" dirty={() => !!name || !!amount.text} footer={<Button kind="main" full onClick={() => void save()}>Lägg till</Button>}>
      <TextField label="Vad provar du?" value={name} onChange={setName} placeholder="Netflix, gym, app …" error={tried ? bad.name : null} />
      <DateField label="Gratis till och med" value={day} onChange={setDay} error={tried ? bad.day : null} hint={isISO(day) ? `Börjar kosta ${formatDate(addDays(day, 1), today)}.` : undefined} />
      <div className="pair"><AmountField label="Kostar sedan" value={amount.text} onChange={amount.setText} error={tried ? bad.amount : null} /><SelectField label="Hur ofta" value={rule} onChange={setRule} options={[['month:1', 'Varje månad'], ['month:12', 'Varje år'], ['month:3', 'Varje kvartal'], ['week:1', 'Varje vecka']]} /></div>
      <Toggle label="Påminn mig i kalendern" hint="Dagen före sista gratisdagen, klockan nio." value={remind} onChange={setRemind} />
    </Sheet>
  );
}

/** Keep it or not, asked while there is still time. */
export function TrialDecide({ b }: { b: Bill }) {
  const { today } = useApp();
  const day = b.trial!;
  return (
    <Sheet title={`Behålla ${b.name}?`} className="sheet-small">
      <p className="sheet-text">Gratis till och med <b>{formatDate(day, today)}</b>. Sedan kostar det <b>{priceOf(b, day)}</b>, alltså {formatKrRounded(yearlyCost(b, addDays(day, 1)))} om året.</p>
      <div className="stack">
        <Button kind="main" full icon="edit" onClick={() => { closeSheet(); openSheet(<CancelSheet b={b} />); }}>Skriv uppsägning</Button>
        <Button full icon="check" onClick={() => { closeSheet(); void remove('bills', b, b.name); }}>Jag har sagt upp den</Button>
        <Button full onClick={() => { closeSheet(); void patchBill(b, { trial: null }, `Du behåller ${b.name}`); }}>Behåll den</Button>
        <Button full icon="bell" onClick={() => void giveFile('sag-upp.ics', 'text/calendar', trialIcs(b, day, priceOf(b, day), Date.now()))}>Påminn mig i kalendern</Button>
      </div>
      <p className="aside-line">Många abonnemang, till exempel i App Store, sägs upp i telefonens inställningar.</p>
    </Sheet>
  );
}

export function TrialNote({ b }: { b: Bill }) {
  const { today } = useApp();
  if (!inTrial(b, today)) return null;
  return <button type="button" className="tip" onClick={() => openSheet(<TrialDecide b={b} />)}><Icon name="gift" /><span>{b.name} börjar kosta {relative(addDays(b.trial!, 1), today)}. <b>Behåll eller säg upp</b></span></button>;
}

export const trialLine = (b: Bill, today: ISO) => `${left(b.trial!, today)}, sedan ${priceOf(b, b.trial!)}`;
