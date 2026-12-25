import { useState } from 'react';
import { categoryOf } from '../core/categories.ts';
import { formatDate } from '../core/dates.ts';
import { formatKr } from '../core/money.ts';
import { parseBuys } from '../core/parse-buy.ts';
import { saveBuys } from '../data/actions.ts';
import { useApp } from '../data/store.ts';
import { AreaField, Button, CategoryIcon, Sheet } from './parts.tsx';
import { closeSheet } from './shell.ts';

/** One field for any number of purchases, typed or dictated. What the app understood is shown while typing. */
export function QuickSheet() {
  const { data, today } = useApp();
  const [text, setText] = useState('');
  const buys = parseBuys(text, today, data.settings.rules), sum = buys.reduce((a, b) => a + b.amount, 0);
  return (
    <Sheet title="Skriv in köp" dirty={() => buys.length > 0} footer={<Button kind="main" full disabled={!buys.length} onClick={() => { closeSheet(); void saveBuys(buys); }}>{buys.length > 1 ? `Lägg till ${buys.length} köp, ${formatKr(sum)}` : 'Lägg till'}</Button>}>
      <AreaField label="Vad har du köpt?" value={text} onChange={setText} rows={3} />
      {buys.length ? <ul className="occs" aria-live="polite">{buys.map((b, i) => <li key={i} className="occ"><span className="occ-main occ-flat"><CategoryIcon id={b.category} /><span className="occ-text"><b>{b.text || categoryOf(b.category, data.settings.categories).name}</b><small>{formatDate(b.date, today)}, {categoryOf(b.category, data.settings.categories).name.toLowerCase()}</small></span><b className="num">{formatKr(b.amount)}</b></span></li>)}</ul>
        : <p className="sheet-text">Till exempel <b>willys 245, kaffe 45 i går</b>. Tryck på mikrofonen på tangentbordet om du hellre vill prata in det.</p>}
    </Sheet>
  );
}
