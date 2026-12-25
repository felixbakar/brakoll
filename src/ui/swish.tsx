import { useMemo, useState } from 'react';
import { formatKr, type Ore } from '../core/money.ts';
import { makeQr, qrPath } from '../core/qr-make.ts';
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

/** Shows a code the other person can scan, and can send the same thing as a message. Asks for my number the first time. */
export function askForMoney(text: string, amount: Ore, message: string): void {
  const show = () => openSheet(<AskSheet text={text} amount={amount} message={message} />);
  if (getState().data.settings.swish) show(); else openSheet(<NumberSheet who="" onDone={show} />);
}

function AskSheet({ text, amount, message }: { text: string; amount: Ore; message: string }) {
  const mine = useApp().data.settings.swish, link = swishLink(mine, amount, message);
  const send = async () => {
    const full = `${text}\n\nBetala här: ${link}`;
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ text: full }); closeSheet(); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    await copyText(full, 'Meddelandet är');
  };
  return (
    <Sheet title={`Be om ${formatKr(amount)}`} footer={<Button kind="main" full icon="share" onClick={() => void send()}>Skicka som meddelande</Button>}>
      <QrCode text={link} label={`Swish-kod på ${formatKr(amount)}`} />
      <p className="sheet-text qr-text">Låt den andra skanna koden i Swish. Pengarna kommer till {formatSwish(mine)}.</p>
    </Sheet>
  );
}

/** Always dark on white, in both themes: many readers cannot see it the other way around. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const qr = useMemo(() => makeQr(text), [text]);
  if (!qr) return null;
  return <svg className="qr" viewBox={`-4 -4 ${qr.dim + 8} ${qr.dim + 8}`} role="img" aria-label={label} shapeRendering="crispEdges"><rect x={-4} y={-4} width={qr.dim + 8} height={qr.dim + 8} fill="#fff" /><path d={qrPath(qr)} fill="#000" /></svg>;
}
