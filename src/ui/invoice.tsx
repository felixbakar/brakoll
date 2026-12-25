import type { Occ } from '../core/bills.ts';
import { formatDate } from '../core/dates.ts';
import { matchInvoice } from '../core/match-invoice.ts';
import { formatKr } from '../core/money.ts';
import type { ParsedBill } from '../core/parse-bill.ts';
import { fillFromInvoice } from '../data/actions.ts';
import { getState, useApp } from '../data/store.ts';
import { BillForm } from './bill-form.tsx';
import { Button, Sheet } from './parts.tsx';
import { closeSheet, openSheet } from './shell.ts';

/** Where every read invoice ends up, however it was read: on the bill it belongs to, or as a new one. */
export function openInvoice(p: ParsedBill, file?: File): void {
  const { data, recs, today } = getState(), o = matchInvoice(p, data, recs, today);
  openSheet(o ? <BelongsSheet p={p} o={o} file={file} /> : <BillForm draft={p} file={file} />);
}

function BelongsSheet({ p, o, file }: { p: ParsedBill; o: Occ; file?: File }) {
  const { today } = useApp();
  return (
    <Sheet title={`Hör den till ${o.bill.name}?`} footer={<><Button onClick={() => { closeSheet(); openSheet(<BillForm draft={p} file={file} />); }}>Nej, ny räkning</Button><Button kind="main" icon="check" onClick={() => { closeSheet(); void fillFromInvoice(o, p, file); }}>Ja, fyll i</Button></>}>
      <p className="sheet-text">Du har redan {o.bill.name} med förfallodag {formatDate(o.due, today)}. Då fylls det här i på den{file ? ', och fakturan sparas där' : ''}.</p>
      <dl className="found">
        {p.name && <><dt>Från</dt><dd>{p.name}</dd></>}
        {p.amount !== null && <><dt>Belopp</dt><dd className="num">{formatKr(p.amount)}</dd></>}
        {p.due && <><dt>Förfallodag</dt><dd className="num">{formatDate(p.due, today)}</dd></>}
        {p.giro && <><dt>Giro</dt><dd className="num">{p.giro}</dd></>}
        {p.ocr && <><dt>OCR</dt><dd className="num">{p.ocr}</dd></>}
      </dl>
    </Sheet>
  );
}
