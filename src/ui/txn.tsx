import { useMemo, useRef, useState } from 'react';
import { allCategories, categoryColor, categoryOf, guessCategory, INCOME_IDS } from '../core/categories.ts';
import { addDays, addMonths, diffDays, formatDate, isISO, monthName, monthOf } from '../core/dates.ts';
import { findDuplicates } from '../core/duplicates.ts';
import { frequentBuys, mineOf } from '../core/economy.ts';
import { formatKr, shareOf, many } from '../core/money.ts';
import type { Txn } from '../core/types.ts';
import { remove, removeDuplicates, sameShop, saveTxn, saveTxnForAll, storePhoto } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { closeSheet, openSheet } from './shell.ts';
import { AmountField, Button, CategoryIcon, DateField, Empty, Page, pickFile, Section, SelectField, Sheet, TextField, Toggle, useAmount, cx } from './parts.tsx';
import { Icon } from './icons.tsx';
import { Photos } from './photos.tsx';
import { QuickSheet } from './quick.tsx';

export function TxnForm({ txn, kind = 'expense', shared: startShared = false }: { txn?: Txn; kind?: 'expense' | 'income'; shared?: boolean }) {
  const { data, today } = useApp();
  const k = txn?.kind ?? kind;
  const a = useAmount(txn?.amount);
  const [text, setText] = useState(txn?.text ?? '');
  const [date, setDate] = useState<string>(txn?.date ?? today);
  const [picked, setPicked] = useState<string>(txn?.category ?? '');
  const [files, setFiles] = useState<string[]>(txn?.files ?? []);
  const [returnBy, setReturnBy] = useState<string>(txn?.returnBy ?? '');
  const [warranty, setWarranty] = useState<string>(txn?.warrantyUntil ?? '');
  const [more, setMore] = useState(!!(files.length || returnBy || warranty));
  const [shared, setShared] = useState((txn?.share ?? 100) < 100 || startShared);
  const [share, setShare] = useState(String(txn && (txn.share ?? 100) < 100 ? txn.share : 50));
  const [who, setWho] = useState(txn?.shareWith || data.settings.partner);
  const [payer, setPayer] = useState<'me' | 'other'>(txn?.payer ?? 'me');
  const [tried, setTried] = useState(false);
  const touched = useRef(false);
  const guess = useMemo(() => guessCategory(text, data.settings.rules)?.category, [text]);
  const usable = (id?: string) => (id && INCOME_IDS.has(id) === (k === 'income') ? id : undefined);
  const category = picked || usable(guess) || (k === 'income' ? 'annan-inkomst' : 'ovrigt');
  const others = txn && picked && picked !== txn.category ? sameShop({ text, kind: k }, txn.id).filter((x) => x.category !== picked) : [];
  const [all, setAll] = useState(true);
  const often = useMemo(() => (txn || k === 'income' ? [] : frequentBuys(data, today)), []);
  const err = a.value === null || a.value <= 0 ? 'Skriv ett belopp, till exempel 120' : null;
  const badShare = shared && !(share.trim() && Number(share) >= 0 && Number(share) < 100);
  const other = who.trim() || 'Den andra';
  const save = () => {
    setTried(true);
    if (err || badShare || !isISO(date)) return;
    closeSheet();
    const v = { date, amount: a.value!, kind: k, category, text: text.trim(), hash: txn?.hash ?? null, files, returnBy: isISO(returnBy) ? returnBy : null, warrantyUntil: isISO(warranty) ? warranty : null,
      share: shared ? Math.round(Number(share)) : 100, shareWith: shared ? who.trim() : '', payer: shared ? payer : 'me' as const, settledOn: shared ? txn?.settledOn ?? null : null };
    void (txn && all && others.length ? saveTxnForAll(v, txn) : saveTxn(v, txn ?? null));
  };
  const touch = <T,>(f: (v: T) => void) => (v: T) => { touched.current = true; f(v); };
  return (
    <Sheet title={txn ? 'Ändra' : k === 'income' ? 'Ny engångsinkomst' : 'Ny utgift'} dirty={() => touched.current} footer={<>
      {txn && <Button kind="bad" icon="trash" onClick={() => { closeSheet(); void remove('txns', txn, txn.text || 'Posten'); }}>Ta bort</Button>}
      <Button kind="main" full={!txn} onClick={save}>{txn ? 'Spara' : k === 'income' ? 'Lägg till inkomst' : 'Lägg till utgift'}</Button></>}>
      {!txn && k === 'expense' && !startShared && <button type="button" className="tip" onClick={() => { closeSheet(); openSheet(<QuickSheet />); }}><Icon name="edit" /><span>Flera köp? <b>Skriv eller prata in alla på en gång</b></span></button>}
      <AmountField label="Belopp" value={a.text} onChange={touch(a.setText)} big error={tried || (a.text && a.value === null) ? err : null} />
      {often.length > 0 && !text && <div className="chips chips-gap" role="group" aria-label="Köper ofta">{often.map((o) => <button key={o.text} type="button" className="chip chip-cat" style={{ '--c': categoryColor(o.category) }} onClick={() => { touch(setText)(o.text); setPicked(o.category); }}><Icon name={categoryOf(o.category, data.settings.categories).icon} size={18} />{o.text}</button>)}</div>}
      <TextField label={k === 'income' ? 'Från' : 'Var eller vad?'} value={text} onChange={touch(setText)} placeholder={k === 'income' ? 'Sålde telefon' : 'Willys'} />
      <SelectField label="Kategori" value={category} onChange={touch(setPicked)} options={allCategories(data.settings.categories).filter((c) => INCOME_IDS.has(c.id) === (k === 'income')).map((c) => [c.id, c.name])} />
      {others.length > 0 && <Toggle label={`Ändra även ${others.length} ${others.length === 1 ? 'annat köp' : 'andra köp'} härifrån`} hint="Appen minns det till nästa gång du läser in från banken." value={all} onChange={setAll} />}
      <DateField label="Datum" value={date} onChange={touch(setDate)} />
      {k === 'expense' && <Toggle label={data.settings.partner ? `Delas med ${data.settings.partner}` : 'Delas med någon'} value={shared} onChange={touch(setShared)} />}
      {k === 'expense' && shared && <>
        <SelectField label="Vem betalade?" value={payer} onChange={touch((v: string) => setPayer(v as 'me' | 'other'))} options={[['me', 'Jag'], ['other', other]]} />
        <div className="pair"><TextField label="Med vem?" value={who} onChange={touch(setWho)} placeholder="Namn" /><TextField label="Din del i procent" value={share} onChange={touch(setShare)} inputMode="numeric" error={badShare && (tried || share.trim() !== '') ? 'Skriv 0 till 99' : null} hint={a.value && !badShare ? `${formatKr(shareOf(a.value, Number(share)))} av ${formatKr(a.value)}` : undefined} /></div>
        {txn?.settledOn && <p className="note note-good"><Icon name="check" size={18} />Uppgjort {formatDate(txn.settledOn, today)}.</p>}
      </>}
      {k === 'expense' && <>
        <button type="button" className="disclosure" aria-expanded={more} onClick={() => setMore(!more)}><Icon name={more ? 'down' : 'right'} size={18} />Kvitto, öppet köp och garanti</button>
        {more && <div className="more">
          <Photos ids={files} title={text || 'Kvitto'} onRemove={(id) => touch(setFiles)(files.filter((x) => x !== id))} />
          <Button icon="camera" onClick={() => pickFile('image/*,application/pdf', (f) => void storePhoto(f).then((id) => { if (id) touch(setFiles)([...files, id]); }))}>{files.length ? 'Lägg till en bild till' : 'Lägg till kvitto'}</Button>
          <div className="pair pair-top"><DateField label="Öppet köp till" value={returnBy} onChange={touch(setReturnBy)} /><DateField label="Garanti till" value={warranty} onChange={touch(setWarranty)} /></div>
          <div className="row row-tight"><button type="button" className="textlink" onClick={() => isISO(date) && touch(setReturnBy)(addDays(date, 30))}>30 dagars öppet köp</button><button type="button" className="textlink" onClick={() => isISO(date) && touch(setWarranty)(addMonths(date, 36))}>3 års reklamationsrätt</button></div>
          <p className="aside-line">Appen säger till innan tiden går ut.</p>
        </div>}
      </>}
    </Sheet>
  );
}

export function TxnRow({ t }: { t: Txn }) {
  const { today, data } = useApp();
  const name = allCategories(data.settings.categories).find((c) => c.id === t.category)?.name ?? 'Övrigt', shared = (t.share ?? 100) < 100, theirs = t.payer === 'other';
  return (
    <li><button type="button" className="txn" onClick={() => openSheet(<TxnForm txn={t} />)}>
      <CategoryIcon id={t.category} />
      <span className="occ-text"><b>{t.text || name}</b><small>{formatDate(t.date, today)}{t.text ? `, ${name.toLowerCase()}` : ''}</small></span>
      {!!t.files?.length && <Icon name="slip" size={18} />}
      <span className="occ-sum"><b className={cx('num', t.kind === 'income' && 'plus')}>{t.kind === 'income' ? '+' : ''}{formatKr(theirs ? mineOf(t) : t.amount)}</b>{shared && <small className="num">{theirs ? `${t.shareWith || 'den andra'} betalade` : `din del ${formatKr(mineOf(t))}`}</small>}</span>
    </button></li>
  );
}

/** Lets the user look through purchases that are counted twice before the copies go to the trash. */
function DuplicatesSheet() {
  const { data, recs, today } = useApp();
  const [list] = useState(() => findDuplicates(data, recs, today));
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const picked = list.filter((x) => !keep.has(x.extra.id));
  return (
    <Sheet title="Finns två gånger?" footer={<Button kind="main" full disabled={!picked.length} onClick={() => { closeSheet(); void removeDuplicates(picked); }}>Ta bort {picked.length} {picked.length === 1 ? 'dubblett' : 'dubbletter'}</Button>}>
      <p className="sheet-text">De här raderna från banken finns redan som betald räkning eller som köp du skrivit in själv. Raden från banken tas bort, det andra ligger kvar.</p>
      <ul className="occs">{list.map(({ extra, occ, txn }) => { const on = !keep.has(extra.id); return (
        <li key={extra.id} className={cx('occ', on ? 'occ-paid' : 'occ-upcoming')}><span className="occ-main"><CategoryIcon id={extra.category} /><span className="occ-text"><b>{extra.text}</b><small>{formatDate(extra.date, today)}, samma som {occ ? `räkningen ${occ.bill.name}` : txn!.text || 'ditt eget köp'}</small></span><b className="num">{formatKr(extra.amount)}</b></span>
          <button type="button" className="punch" aria-pressed={on} aria-label={`Ta bort ${extra.text}`} onClick={() => { const n = new Set(keep); if (on) n.add(extra.id); else n.delete(extra.id); setKeep(n); }}><Icon name="check" size={18} /></button></li>); })}</ul>
    </Sheet>
  );
}

export function TxnsPage() {
  const { data, recs, today } = useApp();
  const twice = useMemo(() => findDuplicates(data, recs, today), [data, recs, today]);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const all = useMemo(() => data.txns.filter((t) => !t.deletedAt).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt), [data.txns]);
  const names = new Map(allCategories(data.settings.categories).map((c) => [c.id, c.name.toLowerCase()]));
  const hits = q.trim() ? all.filter((t) => (t.text + ' ' + (names.get(t.category) ?? '')).toLowerCase().includes(q.trim().toLowerCase())) : all;
  const months = new Map<string, Txn[]>();
  for (const t of hits.slice(0, limit)) months.set(monthOf(t.date), [...(months.get(monthOf(t.date)) ?? []), t]);
  const total = (l: Txn[]) => l.reduce((s, t) => s + (t.kind === 'expense' ? mineOf(t) : 0), 0);
  return (
    <Page title="Utgifter och inkomster" backTo="mer">
      {!all.length
        ? <Empty icon="wallet" title="Inget inlagt än" text="Skriv in köp när de händer, eller läs in en fil från banken så kommer allt på en gång."><Button kind="main" icon="plus" onClick={() => openSheet(<TxnForm />)}>Lägg till utgift</Button></Empty>
        : <>
          <div className="toolbar"><div className="searchbox"><Icon name="search" size={20} /><input type="search" aria-label="Sök bland utgifter" placeholder="Sök" value={q} onChange={(e: { target: HTMLInputElement }) => setQ(e.target.value)} /></div><Button icon="plus" onClick={() => openSheet(<TxnForm />)}>Ny</Button></div>
          {!q && twice.length > 0 && <button type="button" className="tip tip-first" onClick={() => openSheet(<DuplicatesSheet />)}><Icon name="copy" /><span>{twice.length === 1 ? 'Ett köp ser ut att finnas två gånger' : `${twice.length} köp ser ut att finnas två gånger`}. <b>Visa</b></span></button>}
          {q && <p className="aside-line">{hits.length} träffar, {formatKr(total(hits))}</p>}
          {[...months].map(([m, list]) => <Section key={m} title={monthName(m, today).replace(/^./, (c) => c.toUpperCase())} aside={q || hits.length > limit ? undefined : formatKr(total(list))}><ul className="occs">{list.map((t) => <TxnRow key={t.id} t={t} />)}</ul></Section>)}
          {hits.length > limit && <Button full onClick={() => setLimit(limit + 200)}>Visa fler</Button>}
        </>}
    </Page>
  );
}

/** Purchases with a receipt or a date worth remembering. */
export function ReceiptsPage() {
  const { data, today } = useApp();
  const all = data.txns.filter((t) => !t.deletedAt && (t.files?.length || t.returnBy || t.warrantyUntil));
  const soon = all.filter((t) => t.returnBy && t.returnBy >= today).sort((a, b) => a.returnBy!.localeCompare(b.returnBy!));
  const rest = all.filter((t) => !soon.includes(t)).sort((a, b) => b.date.localeCompare(a.date));
  const line = (t: Txn) => {
    const w = t.warrantyUntil;
    return [t.returnBy && t.returnBy >= today ? `Öppet köp till ${formatDate(t.returnBy, today)}, ${t.returnBy === today ? 'sista dagen' : `${many(diffDays(today, t.returnBy), 'dag', 'dagar')} kvar`}` : null, w ? (w >= today ? `Garanti till ${formatDate(w, today)}` : 'Garantin har gått ut') : null].filter(Boolean).join('. ') || `Köpt ${formatDate(t.date, today)}`;
  };
  const list = (l: Txn[]) => <ul className="occs">{l.map((t) => <li key={t.id}><button type="button" className="txn" onClick={() => openSheet(<TxnForm txn={t} />)}><CategoryIcon id={t.category} /><span className="occ-text"><b>{t.text || 'Köp'}</b><small>{line(t)}</small></span>{!!t.files?.length && <Icon name="slip" size={18} />}<b className="num">{formatKr(t.amount)}</b></button></li>)}</ul>;
  return (
    <Page title="Kvitton och garantier" backTo="mer">
      {!all.length ? <Empty icon="slip" title="Inga kvitton sparade" text="Lägg till en utgift och öppna Kvitto, öppet köp och garanti. Ta en bild av kvittot, så hittar du det här när något går sönder."><Button kind="main" icon="plus" onClick={() => openSheet(<TxnForm />)}>Lägg till utgift</Button></Empty> : <>
        {soon.length > 0 && <Section title="Går att lämna tillbaka">{list(soon)}</Section>}
        {rest.length > 0 && <Section title="Sparade kvitton">{list(rest)}</Section>}
      </>}
    </Page>
  );
}
