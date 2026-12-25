import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { formatDate, MONTHS_SHORT, monthName } from '../core/dates.ts';
import { formatKr, formatKrRounded, many } from '../core/money.ts';
import type { Occ } from '../core/bills.ts';
import { examples, find, fold } from '../core/search.ts';
import { useApp } from '../data/store.ts';
import { BillLine } from './bills.tsx';
import { Columns } from './charts.tsx';
import { Icon } from './icons.tsx';
import { OccList } from './occ.tsx';
import { Button, LinkRow, Section, Sheet } from './parts.tsx';
import { go } from './shell.ts';
import { TxnRow } from './txn.tsx';

/** Pages and tools, with the words people use for them. */
const PLACES: [title: string, to: string, icon: string, color: string, words: string][] = [
  ['Lönedagsplan', 'mer/lonedag', 'coins', '#5fd48f', 'lönedag planera räcka'], ['Budget', 'mer/budget', 'target', '#ffa552', 'budget gräns'], ['Sparmål', 'mer/sparmal', 'gift', '#ff7eb6', 'spara sparmål sparande buffert'],
  ['Räkningskonto', 'mer/rakningskonto', 'bank', '#a9b8d4', 'räkningskonto överföring överföra'], ['Månadsrapport', 'mer/manadsrapport', 'chart', '#6ea8ff', 'rapport månadsrapport'], ['Abonnemang', 'mer/abonnemang', 'repeat', '#ff7eb6', 'abonnemang prenumerationer säga uppsägning gratisperiod gratis provperiod prova'],
  ['Årskoll', 'mer/arskoll', 'calendar', '#4fd1e8', 'årskoll statistik'], ['Delat med andra', 'mer/delat', 'people', '#b49bff', 'delat dela skuld skyldig swish'], ['Lån', 'mer/lan', 'percent', '#ff8a7a', 'lån skuldfri ränta amortering'],
  ['Kvitton', 'mer/kvitton', 'slip', '#7cc4ff', 'kvitton kvitto garanti öppet'], ['Påminnelser', 'mer/paminnelser', 'bell', '#ffd15c', 'påminnelser påminn notiser kalender'], ['Backup', 'mer/backup', 'download', '#3ddc97', 'backup säkerhetskopia exportera återställa'],
  ['Inställningar', 'mer/installningar', 'gear', '#a9b8d4', 'inställningar tema mörkt ljust kodlås löneperiod kategorier swish-nummer'], ['Papperskorg', 'mer/papperskorg', 'trash', '#a5b8b1', 'papperskorg borttagna ångra återställa'], ['Framåt', 'analys', 'chart', '#6ea8ff', 'analys prognos framåt saldo'],
];

/** One bill over time is listed by date, several bills by name. */
const same = (l: Occ[]) => new Set(l.map((o) => o.bill.id)).size === 1;

export function SearchSheet({ start = '' }: { start?: string }) {
  const { data, recs, today } = useApp();
  const [q, setQ] = useState(start), [all, setAll] = useState(false), [more, setMore] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const ask = (v: string) => { setQ(v); setAll(false); setMore(false); };
  const late = useDeferredValue(q);
  const f = useMemo(() => find(late, data, recs, today, all), [late, data, recs, today, all]);
  const tries = useMemo(() => examples(data, recs, today), [data, recs, today]);
  const w = fold(late).trim(), places = w.length < 3 ? [] : PLACES.filter((p) => fold(p[4]).split(' ').some((x) => w.split(' ').some((y) => y.length > 2 && x.startsWith(y))));
  const goals = w.length < 2 ? [] : [...data.goals.map((g) => [g, 'mer/sparmal', 'gift', '#ff7eb6', 'Sparmål'] as const), ...data.loans.map((l) => [l, 'mer/lan', 'percent', '#ff8a7a', 'Lån'] as const)].filter(([x]) => !x.deletedAt && fold(x.name).includes(w));
  const hits = f ? f.occs.length + f.buys.length + f.incomes.length + f.got.length : 0, max = more ? 400 : 20;
  const counts = f && [f.occs.length && many(f.occs.length, 'räkning', 'räkningar'), f.buys.length && `${f.buys.length} köp`, f.incomes.length + f.got.length && many(f.incomes.length + f.got.length, 'inkomst', 'inkomster')].filter(Boolean).join(', ');
  const plain = f && f.ask.min === null && f.ask.max === null && !f.ask.status && f.base;
  return (
    <Sheet title="Sök">
      <div className="searchbox"><Icon name="search" size={20} /><input ref={input} type="search" enterKeyHint="search" autoComplete="off" aria-label="Sök eller fråga" placeholder="Mat i november" value={q} onChange={(e: { target: HTMLInputElement }) => ask(e.target.value)} onKeyDown={(e: { key: string }) => { if (e.key === 'Enter') input.current?.blur(); }} /></div>
      {!f && <><p className="aside-line">Sök på namn, butik, belopp eller OCR, eller fråga:</p><div className="chips chips-try">{tries.map((t) => <button key={t} type="button" className="chip" onClick={() => { ask(t); input.current?.blur(); }}>{t.replace(/^./, (c) => c.toUpperCase())}</button>)}</div></>}
      {f && <>
        {hits > 0 && <div className="answer" role="status">
          <small>{f.title}</small>
          <p className="hero-sum num">{f.cost ? formatKr(f.cost) : f.income ? formatKr(f.income) : formatKr(0)}</p>
          <p>{counts}{f.perMonth ? `, i snitt ${formatKrRounded(f.perMonth)} per månad` : ''}</p>
          {f.cost > 0 && f.income > 0 && <p>In kom {formatKr(f.income)}</p>}
          {f.lastPaid && <p>Senast betald {formatDate(f.lastPaid, today)}</p>}
          {f.yearly && <p>{formatKrRounded(f.yearly)} per år med dagens pris</p>}
          {f.unpaid > 0 && <p>{formatKr(f.unpaid)} är inte betalt än</p>}
          {f.shared && <p>Bara din del av det ni delar är med.</p>}
        </div>}
        {f.note && <p className="aside-line">{f.note}</p>}
        {f.months.length > 0 && <Columns label="Per månad" data={f.months.map((m) => ({ key: m.key, label: MONTHS_SHORT[Number(m.key.slice(5)) - 1].slice(0, 3), full: monthName(m.key), value: m.value }))} onPick={plain ? (k) => ask(`${f.base} ${monthName(k)}`) : undefined} />}
        {f.bills.length > 0 && <ul className="occs">{f.bills.slice(0, max).map((b) => <BillLine key={b.id} b={b} />)}</ul>}
        {f.occs.length > 0 && <Section title={f.ask.status || !f.bills.length ? 'Räkningar' : 'Betalningar'}><OccList list={f.occs.slice(0, max)} byDate={same(f.occs)} /></Section>}
        {f.buys.length > 0 && <Section title="Köp"><ul className="occs">{f.buys.slice(0, max).map((t) => <TxnRow key={t.id} t={t} />)}</ul></Section>}
        {f.incomes.length > 0 && <Section title="Inkomster"><OccList list={f.incomes.slice(0, max)} byDate={same(f.incomes)} /></Section>}
        {f.got.length > 0 && <Section title={f.incomes.length ? 'Andra inkomster' : 'Inkomster'}><ul className="occs">{f.got.slice(0, max).map((t) => <TxnRow key={t.id} t={t} />)}</ul></Section>}
        {!more && Math.max(f.occs.length, f.buys.length, f.incomes.length, f.got.length) > max && <Button full onClick={() => setMore(true)}>Visa fler</Button>}
        {f.older && <Button full onClick={() => setAll(true)}>Ta med äldre</Button>}
        {!hits && !f.bills.length && !places.length && !goals.length && <p className="lead">Inget hittades för ”{late.trim()}”.</p>}
        {!hits && f.ask.when && f.base && <Button full onClick={() => ask(f.base)}>Sök på ”{f.base}” utan tid</Button>}
        {(places.length > 0 || goals.length > 0) && <Section title="Gå till"><div className="links">{goals.map(([x, to, icon, color, kind]) => <LinkRow key={x.id} icon={icon} color={color} title={x.name} text={kind} onClick={() => go(to)} />)}{places.map(([title, to, icon, color]) => <LinkRow key={to} icon={icon} color={color} title={title} onClick={() => go(to)} />)}</div></Section>}
      </>}
    </Sheet>
  );
}
