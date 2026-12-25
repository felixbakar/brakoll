import { useState } from 'react';
import { cancelText, lastDay } from '../core/cancel.ts';
import { formatDate } from '../core/dates.ts';
import type { Bill } from '../core/types.ts';
import { patchBill } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { Button, copyText, Sheet, TextField } from './parts.tsx';
import { closeSheet } from './shell.ts';

/** Writes the notice for one subscription. Name and customer number are not kept. */
export function CancelSheet({ b }: { b: Bill }) {
  const { today } = useApp();
  const [who, setWho] = useState(''), [customer, setCustomer] = useState(''), [sent, setSent] = useState(false);
  const text = cancelText(b, today, who, customer), end = lastDay(b, today);
  const send = async () => {
    setSent(true);
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: `Uppsägning ${b.name}`, text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    await copyText(text, 'Uppsägningen är');
  };
  return (
    <Sheet title={`Säg upp ${b.name}`} footer={<>{sent && <Button onClick={() => { closeSheet(); void patchBill(b, { end: end ?? today }, `${b.name} avslutas ${formatDate(end ?? today, today)}`); }}>Avsluta i appen</Button>}<Button kind="main" icon="share" full={!sent} onClick={() => void send()}>Skicka</Button></>}>
      <div className="pair"><TextField label="Ditt namn" value={who} onChange={setWho} autoComplete="name" /><TextField label="Kundnummer" value={customer} onChange={setCustomer} placeholder="Om du har det" /></div>
      <div className="paper letter">{text}</div>
      <p className="aside-line">Skicka den med företagets kundtjänst eller mejl. Spara bekräftelsen du får tillbaka.</p>
    </Sheet>
  );
}
