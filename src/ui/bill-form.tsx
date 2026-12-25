import { useRef, useState } from 'react';
import { editTerm, isAutomatic, lastHandled } from '../core/bills.ts';
import { allCategories, guessCategory, INCOME_IDS } from '../core/categories.ts';
import { addDays, formatDate, isISO, isLastOfMonth } from '../core/dates.ts';
import { formatKr } from '../core/money.ts';
import { checkOcr, readGiro } from '../core/ocr.ts';
import { parseBill, type ParsedBill } from '../core/parse-bill.ts';
import { findCode } from '../core/share.ts';
import { describeRule } from '../core/recurrence.ts';
import type { Bill, Method, Term, Unit } from '../core/types.ts';
import { formatSwish, swishNumber } from '../core/swish.ts';
import { saveBill } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { closeSheet, go, openSheet } from './shell.ts';
import { AmountField, AreaField, Button, DateField, SelectField, Sheet, TextField, Toggle, useAmount } from './parts.tsx';
import { Icon } from './icons.tsx';
import { openInvoice } from './invoice.tsx';

const RULES: [string, string][] = [['month:1', 'Varje månad'], ['month:2', 'Varannan månad'], ['month:3', 'Varje kvartal'], ['month:6', 'Varje halvår'], ['month:12', 'Varje år'], ['week:1', 'Varje vecka'], ['week:2', 'Varannan vecka'], ['week:4', 'Var fjärde vecka'], ['once:1', 'Bara en gång']];

export function BillForm({ bill, kind = 'bill', draft, file }: { bill?: Bill; kind?: 'bill' | 'income'; draft?: Partial<ParsedBill>; file?: File }) {
  const { data, recs, today } = useApp();
  const income = (bill?.kind ?? kind) === 'income';
  const [edit] = useState(() => (bill ? editTerm(bill, recs, today) : null)), term = edit?.term ?? null;
  // Changes always apply from the first date that is not already handled.
  const [startDue] = useState(() => edit?.next ?? draft?.due ?? '');
  const [name, setName] = useState(bill?.name ?? draft?.name ?? '');
  const amount = useAmount(term?.amount ?? draft?.amount ?? null);
  const [due, setDue] = useState<string>(startDue);
  const [rule, setRule] = useState(term ? `${term.unit}:${term.every}` : draft?.unit ? `${draft.unit}:${draft.every ?? 1}` : 'month:1');
  const [method, setMethod] = useState<Method>(bill?.method ?? (income ? 'autogiro' : 'manual'));
  const [autoMark, setAutoMark] = useState(bill?.autoMark ?? income);
  const [category, setCategory] = useState(bill?.category ?? draft?.category ?? (income ? 'lon' : ''));
  const [variable, setVariable] = useState(bill?.variable ?? false);
  const [eom, setEom] = useState(term?.eom ?? false);
  const [giro, setGiro] = useState(bill?.giro ?? draft?.giro ?? '');
  const [ocr, setOcr] = useState(bill?.ocr ?? draft?.ocr ?? '');
  const [shared, setShared] = useState((bill?.share ?? 100) < 100);
  const [share, setShare] = useState(String(bill && bill.share < 100 ? bill.share : 50));
  const [shareWith, setShareWith] = useState(bill?.shareWith || data.settings.partner);
  const [payer, setPayer] = useState<'me' | 'other'>(bill?.payer ?? 'me');
  const [subscription, setSubscription] = useState(bill?.subscription ?? false);
  const [binding, setBinding] = useState<string>(bill?.bindingUntil ?? '');
  const [notice, setNotice] = useState(bill?.noticeMonths ? String(bill.noticeMonths) : '');
  const [end, setEnd] = useState<string>(bill?.end ?? '');
  const [note, setNote] = useState(bill?.note ?? '');
  const [changes, setChanges] = useState(!!edit?.later), [from, setFrom] = useState<string>(edit?.later?.start ?? ''), then = useAmount(edit?.later?.amount ?? null);
  const [trial, setTrial] = useState<string>(bill?.trial ?? '');
  const [more, setMore] = useState(!!(bill && (bill.giro || bill.ocr || bill.share < 100 || bill.subscription || bill.end || bill.note || edit?.later)) || !!(draft?.giro || draft?.ocr));
  const [tried, setTried] = useState(false);
  const touched = useRef(false);
  const pickedCategory = useRef(!!bill || !!draft?.category);

  const rename = (v: string) => {
    setName(v);
    if (pickedCategory.current || income) return;
    const g = guessCategory(v);
    setCategory(g?.category ?? '');
    if (g?.category === 'streaming') setSubscription(true);
  };

  const [unit, every] = [rule.split(':')[0] as Unit, Number(rule.split(':')[1])];
  const rules = RULES.some(([v]) => v === rule) ? RULES : [...RULES, [rule, describeRule(unit, every)] as [string, string]];
  const errors = {
    name: !name.trim() ? 'Skriv vad räkningen heter' : null,
    amount: amount.value === null ? 'Skriv ett belopp, till exempel 749,50' : amount.value < 0 ? 'Beloppet kan inte vara negativt' : amount.value === 0 && !variable ? 'Skriv ett belopp' : null,
    due: !isISO(due) ? 'Välj ett datum' : null,
    share: shared && !(Number(share) >= 0 && Number(share) <= 100) ? 'Skriv 0 till 100' : null,
    from: changes && unit !== 'once' && (!isISO(from) || (isISO(due) && from <= due)) ? 'Välj ett datum efter nästa förfallodag' : null,
    then: changes && unit !== 'once' && (then.value === null || then.value <= 0) ? 'Skriv det nya beloppet' : null,
    end: end && isISO(due) && end < due ? 'Slutdagen är före nästa förfallodag' : null,
  };
  const bad = Object.values(errors).some(Boolean);
  const theirs = shared && payer === 'other';
  const show = (k: keyof typeof errors) => (tried ? errors[k] : null);
  const giroInfo = giro.trim() ? readGiro(giro) : null;
  const ocrState = checkOcr(ocr);
  const handled = bill ? lastHandled(bill, recs) : null;
  const priceChanged = !!bill && amount.value !== null && amount.value !== term!.amount;
  const track = <T,>(fn: (v: T) => void) => (v: T) => { touched.current = true; fn(v); };

  const submit = () => {
    setTried(true);
    if (bad) {
      if (errors.share || errors.end || errors.from || errors.then) setMore(true);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('dialog[open] .field-bad input')?.focus());
      return;
    }
    const sameDue = bill && due === startDue;
    const sameRhythm = sameDue && term!.unit === unit && term!.every === every && !!term!.eom === eom;
    const untouched = sameRhythm && amount.value === term!.amount;
    // An untouched date keeps its wanted day: 31 stays 31 even when the next date is 28 February.
    const day = sameRhythm && unit === 'month' ? term!.day ?? (due.slice(8) === term!.start.slice(8) ? null : Number(term!.start.slice(8))) : null;
    const next: Term = { start: untouched ? term!.start : due, unit, every, eom: unit === 'month' && eom, day: untouched ? term!.day ?? null : day, amount: amount.value! };
    closeSheet();
    void saveBill({
      kind: income ? 'income' : 'bill', name: name.trim(), category: category || (income ? 'lon' : 'ovrigt'), method: income ? 'autogiro' : method,
      autoMark: income || isAutomatic({ kind: 'bill', method }) || method === 'efaktura' ? autoMark : false, variable, giro: method === 'swish' ? (swishNumber(giro) ? formatSwish(swishNumber(giro)!) : giro.trim()) : giroInfo && giroInfo.kind !== 'other' ? giroInfo.formatted : giro.trim(), ocr: ocr.trim(),
      share: shared ? Math.round(Number(share)) : 100, shareWith: shared ? shareWith.trim() : '', payer: shared ? payer : 'me', subscription, bindingUntil: isISO(binding) ? binding : null, noticeMonths: notice && Number(notice) >= 0 ? Math.round(Number(notice)) : null, trial: subscription && isISO(trial) ? trial : null,
      end: isISO(end) ? end : null, note: note.trim(), paused: bill?.paused ?? false,
    }, next, bill ?? null, file, changes && unit !== 'once' ? { from, amount: then.value! } : null);
  };

  const cats = allCategories(data.settings.categories).filter((c) => INCOME_IDS.has(c.id) === income);
  return (
    <Sheet title={bill ? `Ändra ${bill.name}` : income ? 'Ny inkomst' : 'Ny räkning'} dirty={() => touched.current} footer={<Button kind="main" full onClick={submit}>{bill ? 'Spara' : income ? 'Lägg till inkomst' : 'Lägg till räkning'}</Button>}>
      {!bill && !income && !draft && <button type="button" className="tip" onClick={() => { closeSheet(); openSheet(<PasteSheet />); }}><Icon name="paste" /><span>Har du fakturan framför dig? <b>Klistra in den i stället</b></span></button>}
      <TextField label="Namn" value={name} onChange={track(rename)} error={show('name')} placeholder={income ? 'Lön' : 'Hyra, el, mobil …'} />
      <AmountField label={theirs ? 'Hela räkningen' : 'Belopp'} value={amount.text} onChange={track(amount.setText)} error={show('amount') ?? (amount.text && amount.value === null ? errors.amount : null)} hint={priceChanged && handled ? `Gäller från ${isISO(due) ? formatDate(due, today) : 'nästa förfallodag'}. Det du redan har betalat ändras inte.` : undefined} />
      <DateField label={bill || unit === 'once' ? (income ? 'Nästa betalningsdag' : 'Nästa förfallodag') : income ? 'Första betalningsdag' : 'Första förfallodag'} value={due} onChange={track(setDue)} error={show('due')} />
      <SelectField label="Upprepas" value={rule} onChange={track(setRule)} options={rules} />
      {unit === 'month' && isISO(due) && isLastOfMonth(due) && Number(due.slice(8)) < 31 && <Toggle label="Alltid sista dagen i månaden" value={eom} onChange={track(setEom)} />}
      {!income && !theirs && <SelectField label="Hur betalas den?" value={method} onChange={track((v: string) => { setMethod(v as Method); setAutoMark(v === 'autogiro' || v === 'card'); })} options={[['manual', 'Jag betalar själv i banken'], ['autogiro', 'Autogiro, dras av sig själv'], ['efaktura', 'E-faktura som jag godkänner'], ['card', 'Dras på mitt kort'], ['swish', 'Swish']]} />}
      {!theirs && (income || method === 'autogiro' || method === 'card' || method === 'efaktura') && <Toggle label={income ? 'Markera som mottagen automatiskt' : 'Markera som betald automatiskt'} hint={income ? 'Bockas av på bankdagen den kommer.' : 'Bockas av på bankdagen pengarna dras.'} value={autoMark} onChange={track(setAutoMark)} />}
      <SelectField label="Kategori" value={category} onChange={track((v: string) => { pickedCategory.current = true; setCategory(v); })} options={[...(category ? [] : [['', 'Välj kategori']] as [string, string][]), ...cats.map((c) => [c.id, c.name] as [string, string])]} />
      <button type="button" className="disclosure" aria-expanded={more} onClick={() => setMore(!more)}><Icon name={more ? 'down' : 'right'} size={18} />{income ? 'Fler val' : 'OCR, delning och fler val'}</button>
      {more && (
        <div className="more">
          <Toggle label="Beloppet varierar" hint={income ? 'Appen frågar vad det blev när du bockar av.' : 'Som el. Appen frågar vad det blev när du bockar av.'} value={variable} onChange={track(setVariable)} />
          {!income && <>
            {method === 'swish' ? <TextField label="Swish-nummer" value={giro} onChange={track(setGiro)} inputMode="tel" placeholder="070-123 45 67" hint={giro.trim() && !swishNumber(giro) ? 'Skriv ett mobilnummer eller ett nummer som börjar på 123' : 'Då kan du öppna Swish med allt ifyllt.'} />
              : <TextField label="Bankgiro eller plusgiro" value={giro} onChange={track(setGiro)} inputMode="text" hint={giroInfo?.kind === 'bankgiro' ? `Bankgiro ${giroInfo.formatted}${giroInfo.valid ? '' : '. Kontrollsiffran stämmer inte, jämför med fakturan'}` : giroInfo?.kind === 'plusgiro' ? `Plusgiro ${giroInfo.formatted}${giroInfo.valid ? '' : '. Kontrollsiffran stämmer inte, jämför med fakturan'}` : undefined} />}
            <TextField label="OCR eller referens" value={ocr} onChange={track(setOcr)} inputMode="text" hint={ocrState === 'ok' ? 'Kontrollsiffran stämmer.' : ocrState === 'suspicious' ? 'Kontrollsiffran stämmer inte. Jämför med fakturan, men en del företag har egna nummer.' : 'Byts OCR varje gång kan du lämna det tomt.'} />
            <Toggle label="Delas med någon" value={shared} onChange={track(setShared)} />
            {shared && <div className="pair"><TextField label="Med vem?" value={shareWith} onChange={track(setShareWith)} placeholder="Namn" /><TextField label="Din del i procent" value={share} onChange={track(setShare)} inputMode="numeric" error={errors.share} hint={amount.value ? `${formatKr(Math.round(amount.value * Number(share || 0) / 100))} av ${formatKr(amount.value)}` : undefined} /></div>}
            {shared && <SelectField label="Vem betalar räkningen?" value={payer} onChange={track((v: string) => setPayer(v as 'me' | 'other'))} options={[['me', 'Jag'], ['other', shareWith.trim() || 'Den andra']]} hint={payer === 'other' ? `Appen visar bara din del, som du ska betala till ${shareWith.trim() || 'den andra'}.` : `Appen håller reda på vad ${shareWith.trim() || 'den andra'} ska betala tillbaka.`} />}
            <Toggle label="Abonnemang" hint="Visas under Abonnemang med kostnad per år." value={subscription} onChange={track(setSubscription)} />
            {subscription && <div className="pair"><DateField label="Bindningstid till" value={binding} onChange={track(setBinding)} /><TextField label="Uppsägning, månader" value={notice} onChange={track(setNotice)} inputMode="numeric" /></div>}
            {subscription && <DateField label="Gratis till och med" value={trial} onChange={track((v: string) => { setTrial(v); if (isISO(v) && !due) setDue(addDays(v, 1)); })} hint="Prova på-tid. Appen säger till innan det börjar kosta." />}
          </>}
          {unit !== 'once' && <Toggle label={income ? 'Beloppet ändras längre fram' : 'Priset ändras längre fram'} hint={income ? 'Till exempel när lönen höjs.' : 'Till exempel när hyran höjs eller kampanjen tar slut.'} value={changes} onChange={track(setChanges)} />}
          {unit !== 'once' && changes && <div className="pair"><DateField label="Från och med" value={from} onChange={track(setFrom)} error={show('from')} /><AmountField label="Nytt belopp" value={then.text} onChange={track(then.setText)} error={show('then')} /></div>}
          <DateField label="Sista gången (om den tar slut)" value={end} onChange={track(setEnd)} error={errors.end} hint={!end && isISO(due) ? 'Lämna tomt om den fortsätter.' : undefined} />
          <AreaField label="Anteckning" value={note} onChange={track(setNote)} rows={2} />
        </div>
      )}
    </Sheet>
  );
}

/** Paste an invoice, the text copied from a photo of one, or write a short note. */
export function PasteSheet() {
  const { today } = useApp();
  const [text, setText] = useState('');
  const code = findCode(text);
  const p = text.trim() && !code ? parseBill(text, today) : null;
  const next = () => {
    closeSheet();
    if (code) { go('ta-emot/' + code); return; }
    openInvoice({ ...p!, due: p!.due ?? addDays(today, 0) });
  };
  const fromClipboard = async () => { try { setText(await navigator.clipboard.readText()); } catch { /* the user said no; the field is still there */ } };
  return (
    <Sheet title="Klistra in en faktura" dirty={() => text.trim().length > 20} footer={<Button kind="main" full disabled={!code && !p?.found.length} onClick={next}>Fortsätt</Button>}>
      <p className="sheet-text">Tryck i rutan och välj Skanna text, eller kopiera texten från ett foto av fakturan. Det går också att skriva kort, till exempel <b>hyra 6 450 kr 31 dec varje månad</b>.</p>
      <Button icon="paste" onClick={() => void fromClipboard()}>Klistra in</Button>
      <AreaField label="Text från fakturan" value={text} onChange={setText} rows={5} />
      {code && <p className="note note-good"><Icon name="check" size={18} />Det är en länk med räkningar från någon annan.</p>}
      {p && (p.found.length
        ? <dl className="found" aria-live="polite">
          {p.name && <><dt>Namn</dt><dd>{p.name}</dd></>}
          {p.amount !== null && <><dt>Belopp</dt><dd className="num">{formatKr(p.amount)}</dd></>}
          {p.due && <><dt>Förfallodag</dt><dd className="num">{formatDate(p.due, today)}</dd></>}
          {p.giro && <><dt>Giro</dt><dd className="num">{p.giro}</dd></>}
          {p.ocr && <><dt>OCR</dt><dd className="num">{p.ocr}</dd></>}
          {p.unit !== 'once' && <><dt>Upprepas</dt><dd>{describeRule(p.unit, p.every)}</dd></>}
        </dl>
        : <p className="note"><Icon name="info" size={18} />Hittade varken belopp, datum eller OCR i texten.</p>)}
    </Sheet>
  );
}
