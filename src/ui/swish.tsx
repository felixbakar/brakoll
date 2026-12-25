import { useState } from 'react';
import { formatKr, type Ore } from '../core/money.ts';
import { formatSwish, swishLink, swishNumber } from '../core/swish.ts';
import { getState, updateSettings, useApp } from '../data/store.ts';
import { Button, copyText, LinkButton, Sheet, TextField } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';

/** Asks for a number once and remembers it. `who` is empty for the user's own number. */
export function NumberSheet({ who, onDone }: { who: string; onDone?: (n: string) => void }) {
  const { data } = useApp();
  const [v, setV] = useState(() => { const n = who ? data.settings.phones[who.toLowerCase()] : data.settings.swish; return n ? formatSwish(n) : ''; });
  const n = swishNumber(v);
  const save = () => { closeSheet(); void updateSettings(who ? { phones: { ...data.settings.phones, [who.trim().toLowerCase()]: n! } } : { swish: n! }, 'Numret är sparat').then(() => onDone?.(n!)); };
  return (
    <Sheet title={who ? `Vilket nummer har ${who}?` : 'Ditt Swish-nummer'} className="sheet-small" footer={<Button kind="main" full disabled={!n} onClick={save}>Spara</Button>}>
      <TextField label="Swish-nummer" value={v} onChange={setV} type="tel" inputMode="tel" placeholder="070-123 45 67" error={v.replace(/\D/g, '').length > 9 && !n ? 'Skriv ett mobilnummer, till exempel 070-123 45 67' : null} hint="Sparas bara i den här telefonen." />
    </Sheet>
  );
}

/** Opens Swish with receiver, amount and message in place. Without a number it asks for one first. */
export function SwishButton({ who, amount, message }: { who: string; amount: Ore; message: string }) {
  const { data } = useApp();
  const name = who.trim() || 'den andra', n = data.settings.phones[name.toLowerCase()];
  return n ? <LinkButton icon="wallet" full href={swishLink(n, amount, message)}>Swisha {formatKr(amount)}</LinkButton>
    : <Button kind="main" icon="wallet" full onClick={() => openSheet(<NumberSheet who={name} />)}>Swisha {formatKr(amount)}</Button>;
}

/** Sends a message with a link that pays me back. */
export async function askForMoney(text: string, amount: Ore, message: string): Promise<void> {
  const mine = getState().data.settings.swish;
  if (!mine) { openSheet(<NumberSheet who="" onDone={() => openSheet(<Ready text={text} amount={amount} message={message} />)} />); return; }
  const full = `${text}\n\nBetala här: ${swishLink(mine, amount, message)}`;
  if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ text: full }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  await copyText(full, 'Meddelandet är');
}

/** Phones only open the share menu straight after a tap, so there has to be one after the number is saved. */
function Ready({ text, amount, message }: { text: string; amount: Ore; message: string }) {
  return <Sheet title="Klart att skicka" className="sheet-small" footer={<Button kind="main" full icon="share" onClick={() => { closeSheet(); void askForMoney(text, amount, message); }}>Skicka</Button>}><p className="sheet-text">Meddelandet får en länk som öppnar Swish med ditt nummer och {formatKr(amount)} ifyllt.</p></Sheet>;
}
