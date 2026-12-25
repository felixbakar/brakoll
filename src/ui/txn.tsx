import { useMemo, useRef, useState } from 'react';
import { allCategories, guessCategory, INCOME_IDS } from '../core/categories.ts';
import { formatDate, isISO, monthName, monthOf } from '../core/dates.ts';
import { formatKr } from '../core/money.ts';
import type { Txn } from '../core/types.ts';
import { remove, saveTxn } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { closeSheet, openSheet } from './shell.ts';
import { AmountField, Button, CategoryIcon, DateField, Empty, Page, Section, SelectField, Sheet, TextField, useAmount, cx } from './parts.tsx';
import { Icon } from './icons.tsx';

export function TxnForm({ txn, kind = 'expense' }: { txn?: Txn; kind?: 'expense' | 'income' }) {
  const { data, today } = useApp();
  const k = txn?.kind ?? kind;
  const a = useAmount(txn?.amount);
  const [text, setText] = useState(txn?.text ?? '');
  const [date, setDate] = useState<string>(txn?.date ?? today);
  const [picked, setPicked] = useState<string>(txn?.category ?? '');
  const [tried, setTried] = useState(false);
  const touched = useRef(false);
  const guess = useMemo(() => guessCategory(text, data.settings.rules)?.category, [text]);
  const usable = (id?: string) => (id && INCOME_IDS.has(id) === (k === 'income') ? id : undefined);
  const category = picked || usable(guess) || (k === 'income' ? 'annan-inkomst' : 'ovrigt');
  const err = a.value === null || a.value <= 0 ? 'Skriv ett belopp, till exempel 120' : null;
  const save = () => {
    setTried(true);
    if (err || !isISO(date)) return;
    closeSheet();
    void saveTxn({ date, amount: a.value!, kind: k, category, text: text.trim(), hash: txn?.hash ?? null }, txn ?? null);
  };
  const touch = <T,>(f: (v: T) => void) => (v: T) => { touched.current = true; f(v); };
  return (
    <Sheet title={txn ? 'Ändra' : k === 'income' ? 'Ny engångsinkomst' : 'Ny utgift'} dirty={() => touched.current} footer={<>
      {txn && <Button kind="bad" icon="trash" onClick={() => { closeSheet(); void remove('txns', txn, txn.text || 'Posten'); }}>Ta bort</Button>}
      <Button kind="main" full={!txn} onClick={save}>{txn ? 'Spara' : k === 'income' ? 'Lägg till inkomst' : 'Lägg till utgift'}</Button></>}>
      <AmountField label="Belopp" value={a.text} onChange={touch(a.setText)} big error={tried || (a.text && a.value === null) ? err : null} />
      <TextField label={k === 'income' ? 'Från' : 'Var eller vad?'} value={text} onChange={touch(setText)} placeholder={k === 'income' ? 'Sålde telefon' : 'Willys'} />
      <SelectField label="Kategori" value={category} onChange={touch(setPicked)} options={allCategories(data.settings.categories).filter((c) => INCOME_IDS.has(c.id) === (k === 'income')).map((c) => [c.id, c.name])} />
      <DateField label="Datum" value={date} onChange={touch(setDate)} />
    </Sheet>
  );
}

export function TxnRow({ t }: { t: Txn }) {
  const { today, data } = useApp();
  const name = allCategories(data.settings.categories).find((c) => c.id === t.category)?.name ?? 'Övrigt';
  return (
    <li><button type="button" className="txn" onClick={() => openSheet(<TxnForm txn={t} />)}>
      <CategoryIcon id={t.category} />
      <span className="occ-text"><b>{t.text || name}</b><small>{formatDate(t.date, today)}{t.text ? `, ${name.toLowerCase()}` : ''}</small></span>
      <b className={cx('num', t.kind === 'income' && 'plus')}>{t.kind === 'income' ? '+' : ''}{formatKr(t.amount)}</b>
    </button></li>
  );
}

export function TxnsPage() {
  const { data, today } = useApp();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const all = useMemo(() => data.txns.filter((t) => !t.deletedAt).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt), [data.txns]);
  const names = new Map(allCategories(data.settings.categories).map((c) => [c.id, c.name.toLowerCase()]));
  const hits = q.trim() ? all.filter((t) => (t.text + ' ' + (names.get(t.category) ?? '')).toLowerCase().includes(q.trim().toLowerCase())) : all;
  const months = new Map<string, Txn[]>();
  for (const t of hits.slice(0, limit)) months.set(monthOf(t.date), [...(months.get(monthOf(t.date)) ?? []), t]);
  const total = (l: Txn[]) => l.reduce((s, t) => s + (t.kind === 'expense' ? t.amount : 0), 0);
  return (
    <Page title="Utgifter och inkomster" backTo="mer">
      {!all.length
        ? <Empty icon="wallet" title="Inget inlagt än" text="Skriv in köp när de händer, eller läs in en fil från banken så kommer allt på en gång."><Button kind="main" icon="plus" onClick={() => openSheet(<TxnForm />)}>Lägg till utgift</Button></Empty>
        : <>
          <div className="toolbar"><div className="searchbox"><Icon name="search" size={20} /><input type="search" aria-label="Sök bland utgifter" placeholder="Sök" value={q} onChange={(e: { target: HTMLInputElement }) => setQ(e.target.value)} /></div><Button icon="plus" onClick={() => openSheet(<TxnForm />)}>Ny</Button></div>
          {q && <p className="aside-line">{hits.length} träffar, {formatKr(total(hits))}</p>}
          {[...months].map(([m, list]) => <Section key={m} title={monthName(m, today).replace(/^./, (c) => c.toUpperCase())} aside={q || hits.length > limit ? undefined : formatKr(total(list))}><ul className="occs">{list.map((t) => <TxnRow key={t.id} t={t} />)}</ul></Section>)}
          {hits.length > limit && <Button full onClick={() => setLimit(limit + 200)}>Visa fler</Button>}
        </>}
    </Page>
  );
}
