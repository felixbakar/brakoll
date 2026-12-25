import { useState } from 'react';
import { categoryColor, categoryOf } from '../core/categories.ts';
import { formatDate, nextWithDay, nthDay } from '../core/dates.ts';
import { formatKrRounded, parseAmount } from '../core/money.ts';
import type { Bill, Method } from '../core/types.ts';
import { commit, fresh, useApp } from '../data/store.ts';
import { Button, CategoryIcon, cx, Page, Section } from './parts.tsx';
import { Icon } from './icons.tsx';
import { go } from './shell.ts';

interface Preset { name: string; category: string; method?: Method; variable?: boolean; sub?: boolean; income?: boolean; day?: number }

const PRESETS: [string, Preset[]][] = [
  ['Hemma', [{ name: 'Hyra', category: 'boende', day: 31 }, { name: 'Bolån', category: 'lan', method: 'autogiro' }, { name: 'Månadsavgift', category: 'boende', day: 31 }, { name: 'El', category: 'el', variable: true }, { name: 'Elnät', category: 'el', variable: true }, { name: 'Bredband', category: 'internet', sub: true }, { name: 'Mobil', category: 'internet', sub: true }, { name: 'Hemförsäkring', category: 'forsakring' }, { name: 'Djurförsäkring', category: 'husdjur' }]],
  ['Abonnemang', [{ name: 'Netflix', category: 'streaming', method: 'card', sub: true }, { name: 'Spotify', category: 'streaming', method: 'card', sub: true }, { name: 'HBO Max', category: 'streaming', method: 'card', sub: true }, { name: 'Disney+', category: 'streaming', method: 'card', sub: true }, { name: 'Viaplay', category: 'streaming', method: 'card', sub: true }, { name: 'YouTube Premium', category: 'streaming', method: 'card', sub: true }, { name: 'PlayStation Plus', category: 'streaming', method: 'card', sub: true }, { name: 'iCloud', category: 'streaming', method: 'card', sub: true }, { name: 'Gym', category: 'halsa', method: 'autogiro', sub: true }]],
  ['Annat', [{ name: 'Busskort', category: 'transport' }, { name: 'A-kassa', category: 'myndighet', method: 'autogiro' }, { name: 'Studielån', category: 'lan' }, { name: 'Billån', category: 'lan', method: 'autogiro' }, { name: 'Avbetalning', category: 'lan' }, { name: 'Sparande', category: 'ovrigt', method: 'autogiro' }]],
  ['Pengar in', [{ name: 'Lön', category: 'lon', income: true, day: 25 }, { name: 'Bostadsbidrag', category: 'bidrag', income: true, day: 27 }, { name: 'Aktivitetsstöd', category: 'bidrag', income: true, day: 25 }]],
];

interface Row { preset: Preset; amount: string; day: string; method: Method }

/** Pick what you have, fill in amount and day, done: the fastest way from empty to useful. */
export function StartPage() {
  const { data, today } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [step, setStep] = useState<1 | 2>(1);
  const [own, setOwn] = useState('');
  const have = new Set(data.bills.filter((b) => !b.deletedAt).map((b) => b.name.toLowerCase()));
  const chosen = (n: string) => rows.some((r) => r.preset.name === n);
  const flip = (p: Preset) => setRows(chosen(p.name) ? rows.filter((r) => r.preset.name !== p.name) : [...rows, { preset: p, amount: '', day: String(p.day ?? 28), method: p.method ?? 'manual' }]);
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const addOwn = () => { const name = own.trim(); if (name && !chosen(name)) setRows([...rows, { preset: { name, category: 'ovrigt' }, amount: '', day: '28', method: 'manual' }]); setOwn(''); };
  const good = rows.filter((r) => (parseAmount(r.amount) ?? 0) > 0), missing = rows.length - good.length;
  const total = good.filter((r) => !r.preset.income).reduce((s, r) => s + parseAmount(r.amount)!, 0);

  const save = () => {
    void commit(good.map(({ preset: p, amount, day, method }) => {
      const d = Number(day), start = nextWithDay(d, today);
      const auto = p.income || method === 'autogiro' || method === 'card';
      return { table: 'bills', value: fresh({ kind: p.income ? 'income' : 'bill', name: p.name, category: p.category, method: p.income ? 'autogiro' : method, terms: [{ start, unit: 'month', every: 1, eom: d === 31, day: d < 31 && d > Number(start.slice(8)) ? d : null, amount: parseAmount(amount)! }], giro: '', ocr: '', autoMark: !!auto, variable: !!p.variable, share: 100, shareWith: '', payer: 'me', subscription: !!p.sub, note: '', paused: false }) as Bill };
    }), `${good.length} tillagda`);
    go('hem');
  };

  if (step === 1) return (
    <Page title="Vilka har du?" backTo="hem">
      <p className="lead">Tryck på allt du betalar varje månad. Belopp och datum fyller du i sedan.</p>
      {PRESETS.map(([title, list]) => (
        <Section key={title} title={title}>
          <div className="chips">
            {list.map((p) => { const on = chosen(p.name), old = have.has(p.name.toLowerCase()); return <button key={p.name} type="button" className={cx('chip chip-cat', on && 'chip-on')} style={{ '--c': categoryColor(p.category) }} aria-pressed={on} disabled={old} onClick={() => flip(p)}><Icon name={on || old ? 'check' : categoryOf(p.category, []).icon} size={20} />{p.name}</button>; })}
            {title === 'Annat' && rows.filter((r) => !PRESETS.some(([, l]) => l.some((p) => p.name === r.preset.name))).map((r) => <button key={r.preset.name} type="button" className="chip chip-on" aria-pressed onClick={() => flip(r.preset)}><Icon name="check" size={18} />{r.preset.name}</button>)}
          </div>
          {title === 'Annat' && <form className="ownrow" onSubmit={(e: Event) => { e.preventDefault(); addOwn(); }}><input aria-label="Egen räkning" placeholder="Något annat" value={own} maxLength={60} onChange={(e: { target: HTMLInputElement }) => setOwn(e.target.value)} /><Button type="submit" icon="plus" disabled={!own.trim()}>Lägg till</Button></form>}
        </Section>
      ))}
      <div className="sticky"><Button kind="main" full disabled={!rows.length} onClick={() => { setStep(2); window.scrollTo(0, 0); }}>{rows.length ? `Fortsätt med ${rows.length}` : 'Välj minst en'}</Button></div>
    </Page>
  );
  return (
    <Page title="Belopp och dag" backTo="hem" onBack={() => { setStep(1); window.scrollTo(0, 0); }}>
      <p className="lead">Vet du inte exakt? Skriv ungefär. Allt går att ändra sedan.</p>
      <ul className="quick">{rows.map((r, i) => (
        <li key={r.preset.name}>
          <div className="quick-head"><CategoryIcon id={r.preset.category} /><b>{r.preset.name}</b><small>{r.preset.income ? 'Kommer' : 'Nästa'} {formatDate(nextWithDay(Number(r.day), today), today)}</small></div>
          <div className="quick-fields">
            <span className="amount"><input type="text" inputMode="decimal" autoComplete="off" aria-label={`Belopp för ${r.preset.name}`} placeholder="Belopp" value={r.amount} maxLength={14} onChange={(e: { target: HTMLInputElement }) => set(i, { amount: e.target.value })} /><span aria-hidden="true">kr</span></span>
            <span className="select"><select aria-label={`Dag för ${r.preset.name}`} value={r.day} onChange={(e: { target: HTMLSelectElement }) => set(i, { day: e.target.value })}>{Array.from({ length: 31 }, (_, d) => <option key={d} value={d + 1}>{d === 30 ? 'Sista dagen' : `Den ${nthDay(d + 1)}`}</option>)}</select><Icon name="down" size={18} /></span>
            {!r.preset.income && <span className="select quick-wide"><select aria-label={`Hur betalas ${r.preset.name}?`} value={r.method} onChange={(e: { target: HTMLSelectElement }) => set(i, { method: e.target.value as Method })}><option value="manual">Betalar själv</option><option value="autogiro">Autogiro</option><option value="efaktura">E-faktura</option><option value="card">Dras på kort</option><option value="swish">Swish</option></select><Icon name="down" size={18} /></span>}
          </div>
        </li>))}
      </ul>
      <p className="aside-line" aria-live="polite">{missing > 0 && `${missing} saknar belopp och läggs inte till. `}{total > 0 && `Räkningarna blir ${formatKrRounded(total)} i månaden.`}</p>
      <div className="sticky sticky-two"><Button onClick={() => { setStep(1); window.scrollTo(0, 0); }}>Tillbaka</Button><Button kind="main" disabled={!good.length} onClick={save}>{good.length ? `Lägg till ${good.length}` : 'Lägg till'}</Button></div>
    </Page>
  );
}
