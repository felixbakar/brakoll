import { useEffect, useRef, useState, type ReactNode } from 'react';
import { hashPin, toBase64 } from '../core/backup.ts';
import { getState, toast, updateSettings, useApp } from '../data/store.ts';
import { checkFace, isAsking, justAsked } from './face.ts';
import { closeSheet } from './shell.ts';
import { Button, cx, Sheet } from './parts.tsx';
import { Icon } from './icons.tsx';

/**
 * Keeps curious people out of an unlocked phone. The data itself is not encrypted with the
 * code, and the settings page says so.
 */
const FAILS = 'brakoll.lock.fails', FORGOT = 'brakoll.lock.forgot', LEFT = 'brakoll.lock.left';
const mem = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const WAIT = 60 * 60_000;

function Pad({ length, onDone, busy, error, onFace }: { length: number; onDone: (pin: string) => void; busy?: boolean; error?: string; onFace?: () => void }) {
  const [pin, setPin] = useState('');
  const add = (d: string) => { if (busy || pin.length >= length) return; const n = pin + d; setPin(n); if (n.length === length) { onDone(n); setTimeout(() => setPin(''), 250); } };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) add(e.key); else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1)); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <div className="pad">
      <div className={cx('pad-dots', error && 'pad-bad')} role="status" aria-label={`${pin.length} av ${length} siffror`}>{Array.from({ length }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      <p className="pad-error" role="alert">{error}</p>
      <div className="pad-keys">{['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" onClick={() => add(d)}>{d}</button>)}{onFace ? <button type="button" className="pad-face" aria-label="Lås upp med ansikte eller finger" onClick={onFace}><Icon name="face" size={34} /></button> : <span />}<button type="button" onClick={() => add('0')}>0</button><button type="button" aria-label="Radera" onClick={() => setPin(pin.slice(0, -1))}><Icon name="left" /></button></div>
    </div>
  );
}

export function LockGate({ children }: { children: ReactNode }) {
  const { data, demo } = useApp();
  const lock = demo ? null : data.settings.lock;
  const [open, setOpen] = useState(!lock);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState<number | null>(() => Number(mem.get(FORGOT)) || null);
  const [, tick] = useState(0);
  const had = useRef(!!lock);

  // Turning the lock on must not lock out the person who just did it.
  useEffect(() => { if (!lock) setOpen(true); had.current = !!lock; }, [lock]);
  useEffect(() => {
    const onHide = () => {
      if (justAsked()) return;
      if (document.visibilityState === 'hidden') { mem.set(LEFT, String(Date.now())); return; }
      const s = getState();
      const away = Date.now() - Number(mem.get(LEFT) || 0);
      if (s.data.settings.lock && !s.demo && away > s.data.settings.lockAfterMin * 60_000) { setError(''); setOpen(false); }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);
  useEffect(() => { if (open || !forgot) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [open, forgot]);

  const face = lock?.face ?? null;
  const unlock = () => { mem.set(FAILS, null); mem.set(FORGOT, null); setForgot(null); setError(''); setOpen(true); };
  const look = async () => { if (face && !isAsking() && await checkFace(face)) unlock(); };
  // Some phones allow the question right away, others want a tap on the button first.
  useEffect(() => { if (!open && face && document.visibilityState === 'visible') void look(); }, [open, face]);

  if (open || !lock) return <>{children}</>;

  const attempt = async (pin: string) => {
    const [n, until] = (mem.get(FAILS) ?? '0,0').split(',').map(Number);
    if (until > Date.now()) { setError(`För många försök. Vänta ${Math.ceil((until - Date.now()) / 1000)} sekunder.`); return; }
    setBusy(true);
    const ok = (await hashPin(pin, lock.salt)) === lock.hash;
    setBusy(false);
    if (ok) { unlock(); return; }
    const fails = n + 1;
    mem.set(FAILS, `${fails},${fails >= 5 ? Date.now() + Math.min(600, 15 * 2 ** (fails - 5)) * 1000 : 0}`);
    setError(fails >= 5 ? 'Fel kod. Vänta en stund innan du försöker igen.' : 'Fel kod');
  };
  const left = forgot ? forgot + WAIT - Date.now() : 0;
  return (
    <main className="lock">
      <Icon name="lock" size={32} />
      <h1>Skriv din kod</h1>
      <Pad length={lock.length} onDone={(p) => void attempt(p)} busy={busy} error={error} onFace={face ? () => void look() : undefined} />
      {!forgot ? <button type="button" className="textlink" onClick={() => { const t = Date.now(); mem.set(FORGOT, String(t)); setForgot(t); }}>Glömt koden</button>
        : left > 0 ? <p className="lock-text">Låset kan tas bort om {Math.ceil(left / 60_000)} minuter. Dina räkningar påverkas inte.</p>
          : <Button onClick={() => { mem.set(FORGOT, null); setForgot(null); void updateSettings({ lock: null }).then(() => toast('Låset är borttaget')); }}>Ta bort låset</Button>}
    </main>
  );
}

export function SetPinSheet() {
  const [first, setFirst] = useState('');
  const [error, setError] = useState('');
  const done = async (pin: string) => {
    if (!first) { setFirst(pin); setError(''); return; }
    if (pin !== first) { setFirst(''); setError('Koderna var olika. Börja om.'); return; }
    const salt = toBase64(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await hashPin(pin, salt);
    closeSheet();
    void updateSettings({ lock: { salt, hash, length: 4 } }, undefined).then((ok) => { if (ok) toast('Kodlåset är på'); });
  };
  return <Sheet title={first ? 'Skriv koden igen' : 'Välj en kod'} className="sheet-small"><Pad key={first ? 'b' : 'a'} length={4} onDone={(p) => void done(p)} error={error} /></Sheet>;
}
