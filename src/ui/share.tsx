import { useEffect, useState } from 'react';
import { nextOpen } from '../core/bills.ts';
import { categoryOf } from '../core/categories.ts';
import { formatDate } from '../core/dates.ts';
import { formatKr, shareOf } from '../core/money.ts';
import { describeRule } from '../core/recurrence.ts';
import { packBills, shareLink, unpackBills, type Incoming } from '../core/share.ts';
import type { Bill } from '../core/types.ts';
import { commit, fresh, getState, useApp } from '../data/store.ts';
import { Button, CategoryIcon, copyText, cx, Empty, Page, Section, Sheet } from './parts.tsx';
import { Icon } from './icons.tsx';
import { installed } from './pwa.ts';
import { closeSheet, go, openSheet } from './shell.ts';
import { QrCode } from './swish.tsx';

export async function sendBills(bills: Bill[]) {
  const { recs, today } = getState();
  const list = bills.flatMap((bill) => { const next = nextOpen(bill, recs, today); return next ? [{ bill, next: next.nominal }] : []; });
  if (!list.length) return;
  const url = shareLink(location.href, await packBills(list));
  const text = list.length === 1 ? `${list[0].bill.name} till Bra koll` : `${list.length} räkningar till Bra koll`;
  openSheet(<SendSheet url={url} text={text} count={list.length} />);
}

/** Side by side the other phone scans the code. Otherwise the same thing goes as a link. */
function SendSheet({ url, text, count }: { url: string; text: string; count: number }) {
  const send = async () => {
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: 'Bra koll', text, url }); closeSheet(); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    await copyText(url, 'Länken är');
  };
  return (
    <Sheet title={count === 1 ? 'Skicka räkningen' : `Skicka ${count} räkningar`} footer={<Button kind="main" full icon="share" onClick={() => void send()}>Skicka länken</Button>}>
      {url.length <= 700 && <><QrCode text={url} label="Kod med räkningarna" /><p className="sheet-text qr-text">Sitter ni bredvid varandra? Öppna Bra koll på den andra telefonen, tryck på Skanna och rikta kameran hit.</p></>}
      <p className="sheet-text qr-text">Beloppen vänds automatiskt, så den andra ser sin del.</p>
    </Sheet>
  );
}

/** Where a shared link lands. Nothing is added until the person says so. */
export function ReceivePage({ code }: { code: string }) {
  const { data, today, demo } = useApp();
  const [list, setList] = useState<Incoming[] | null | 'reading'>('reading');
  const [off, setOff] = useState<Set<number>>(new Set());
  useEffect(() => { void unpackBills(code).then(setList); }, [code]);
  if (list === 'reading') return <Page title="Räkningar till dig"><p className="lead">Läser …</p></Page>;
  if (!list) return <Page title="Räkningar till dig"><Empty icon="warn" title="Länken gick inte att läsa" text="Den kan ha klippts av på vägen. Be om en ny."><Button kind="main" onClick={() => go('hem')}>Till startsidan</Button></Empty></Page>;
  const have = new Set(data.bills.filter((b) => !b.deletedAt).map((b) => b.name.toLowerCase()));
  const chosen = list.filter((_, i) => !off.has(i));
  const save = () => {
    void commit(chosen.map((b) => ({ table: 'bills', value: fresh({ ...b, shareWith: b.share < 100 ? getState().data.settings.partner : '' }) as Bill })), chosen.length === 1 ? `${chosen[0].name} tillagd` : `${chosen.length} räkningar tillagda`);
    go('rakningar');
  };
  return (
    <Page title="Räkningar till dig">
      {demo && <p className="note note-bad"><Icon name="warn" size={18} />Du tittar på exemplet just nu. Avsluta det först, så kan du lägga till räkningarna.</p>}
      {!installed() && !demo && <div className="note"><Icon name="info" size={18} /><span>Har du Bra koll på hemskärmen? Kopiera länken, öppna appen därifrån och välj Lägg till, Klistra in. Här hamnar räkningarna bara i webbläsaren.<br /><button type="button" className="textlink" onClick={() => void copyText(location.href, 'Länken är')}>Kopiera länken</button></span></div>}
      <Section title={list.length === 1 ? 'En räkning' : `${list.length} räkningar`}>
        <ul className="occs">{list.map((b, i) => { const on = !off.has(i), t = b.terms[0]; return (
          <li key={i} className={cx('occ', on ? 'occ-paid' : 'occ-upcoming')}>
            <span className="occ-main"><CategoryIcon id={b.category} /><span className="occ-text"><b>{b.name}</b><small>{describeRule(t.unit, t.every)}, nästa {formatDate(t.start, today)}, {categoryOf(b.category, []).name.toLowerCase()}{have.has(b.name.toLowerCase()) ? '. Du har redan en med det namnet' : ''}</small></span>
              <span className="occ-sum"><b className="num">{formatKr(t.amount)}</b>{b.share < 100 && <small className="num">{b.payer === 'other' ? 'din del ' + formatKr(shareOf(t.amount, b.share)) : `din del ${b.share} %`}</small>}</span></span>
            <button type="button" className="punch" aria-pressed={on} aria-label={`${b.name}, ta med`} onClick={() => { const n = new Set(off); if (on) n.add(i); else n.delete(i); setOff(n); }}><Icon name="check" size={18} /></button>
          </li>); })}</ul>
      </Section>
      <div className="stack"><Button kind="main" full icon="plus" disabled={!chosen.length || demo} onClick={save}>{chosen.length === 1 ? 'Lägg till räkningen' : `Lägg till ${chosen.length} räkningar`}</Button><Button full onClick={() => go('hem')}>Inte nu</Button></div>
    </Page>
  );
}
