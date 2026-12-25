import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { parseAmount, toInput, type Ore } from '../core/money.ts';
import { categoryColor, categoryOf } from '../core/categories.ts';
import { getState, toast } from '../data/store.ts';
import { back, closeSheet, openSheet } from './shell.ts';
import { Icon } from './icons.tsx';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({ children, onClick, kind = 'plain', icon, disabled, type = 'button', full }: { children: ReactNode; onClick?: () => void; kind?: 'main' | 'plain' | 'quiet' | 'bad' | 'paid'; icon?: string; disabled?: boolean; type?: 'button' | 'submit'; full?: boolean }) {
  return <button type={type} className={cx('btn', 'btn-' + kind, full && 'btn-full')} onClick={onClick} disabled={disabled}>{icon && <Icon name={icon} size={20} />}<span>{children}</span></button>;
}
/** Looks like a button but leaves the app, such as to Swish. */
export function LinkButton({ children, href, icon, full, onClick }: { children: ReactNode; href: string; icon?: string; full?: boolean; onClick?: () => void }) {
  return <a className={cx('btn', 'btn-main', full && 'btn-full')} href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>{icon && <Icon name={icon} size={20} />}<span>{children}</span></a>;
}
export function IconButton({ icon, label, onClick, className }: { icon: string; label: string; onClick: () => void; className?: string }) {
  return <button type="button" className={cx('iconbtn', className)} aria-label={label} onClick={onClick}><Icon name={icon} /></button>;
}

/** Bottom sheet on phones, centred dialog on wide screens. The native element traps focus. */
export function Sheet({ title, children, footer, dirty, className }: { title: string; children: ReactNode; footer?: ReactNode; dirty?: () => boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // Focusing a field would throw up the keyboard before the user has looked at the sheet.
    d.querySelector<HTMLElement>('.sheet-title')?.focus({ preventScroll: true });
    return () => { if (d.open) d.close(); };
  }, []);
  const tryClose = () => {
    if (dirty?.()) openSheet(<Confirm title="Kasta ändringarna?" text="Det du har skrivit sparas inte." yes="Kasta" bad onYes={() => { closeSheet(); }} />);
    else closeSheet();
  };
  return (
    <dialog ref={ref} className={cx('sheet', className)} aria-labelledby={id} onCancel={(e: Event) => { e.preventDefault(); tryClose(); }}
      onClick={(e: { target: unknown }) => { if (e.target === ref.current) tryClose(); }}>
      <div className="sheet-box">
        <i className="grab" aria-hidden="true" />
        <header className="sheet-head">
          <h2 id={id} className="sheet-title" tabIndex={-1}>{title}</h2>
          <IconButton icon="close" label="Stäng" onClick={tryClose} />
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}

export function Confirm({ title, text, yes, no = 'Avbryt', bad, onYes }: { title: string; text: ReactNode; yes: string; no?: string; bad?: boolean; onYes: () => void }) {
  return (
    <Sheet title={title} className="sheet-small" footer={<><Button kind="plain" onClick={closeSheet}>{no}</Button><Button kind={bad ? 'bad' : 'main'} onClick={() => { closeSheet(); onYes(); }}>{yes}</Button></>}>
      <p className="sheet-text">{text}</p>
    </Sheet>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const d = id + 'd';
  return (
    <div className={cx('field', error && 'field-bad')}>
      <label htmlFor={id}>{label}</label>
      {children(id, hint || error ? d : undefined)}
      {(error || hint) && <p id={d} className="hint" role={error ? 'alert' : undefined}>{error || hint}</p>}
    </div>
  );
}

type FieldProps = { label: string; hint?: ReactNode; error?: string | null };

export function TextField({ label, hint, error, value, onChange, placeholder, inputMode, autoComplete = 'off', type = 'text', maxLength = 120 }: FieldProps & { value: string; onChange: (v: string) => void; placeholder?: string; inputMode?: string; autoComplete?: string; type?: string; maxLength?: number }) {
  return <Field label={label} hint={hint} error={error}>{(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!error} type={type} value={value} placeholder={placeholder} inputMode={inputMode} autoComplete={autoComplete} maxLength={maxLength} onChange={(e: { target: HTMLInputElement }) => onChange(e.target.value)} />}</Field>;
}
export function AmountField({ label, hint, error, value, onChange, big, allowNegative, placeholder = '0' }: FieldProps & { value: string; onChange: (v: string) => void; big?: boolean; allowNegative?: boolean; placeholder?: string }) {
  return (
    <Field label={label} hint={hint} error={error}>{(id, d) => (
      <div className={cx('amount', big && 'amount-big')}>
        <input id={id} aria-describedby={d} aria-invalid={!!error} type="text" inputMode={allowNegative ? 'text' : 'decimal'} autoComplete="off" value={value} placeholder={placeholder} maxLength={16} onChange={(e: { target: HTMLInputElement }) => onChange(e.target.value)} />
        <span aria-hidden="true">kr</span>
      </div>)}
    </Field>
  );
}
export function DateField({ label, hint, error, value, onChange }: FieldProps & { value: string; onChange: (v: string) => void }) {
  return <Field label={label} hint={hint} error={error}>{(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!error} type="date" value={value} min="2000-01-01" max="2150-12-31" onChange={(e: { target: HTMLInputElement }) => onChange(e.target.value)} />}</Field>;
}
export function SelectField({ label, hint, error, value, onChange, options }: FieldProps & { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <Field label={label} hint={hint} error={error}>{(id, d) => (
      <div className="select"><select id={id} aria-describedby={d} value={value} onChange={(e: { target: HTMLSelectElement }) => onChange(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select><Icon name="down" size={18} /></div>)}
    </Field>
  );
}
export function AreaField({ label, hint, error, value, onChange, rows = 3, placeholder }: FieldProps & { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  return <Field label={label} hint={hint} error={error}>{(id, d) => <textarea id={id} aria-describedby={d} rows={rows} value={value} placeholder={placeholder} maxLength={20000} onChange={(e: { target: HTMLTextAreaElement }) => onChange(e.target.value)} />}</Field>;
}
export function Toggle({ label, hint, value, onChange }: { label: string; hint?: ReactNode; value: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="toggle">
      <label htmlFor={id}><span>{label}</span>{hint && <small>{hint}</small>}</label>
      <input id={id} type="checkbox" role="switch" checked={value} onChange={(e: { target: HTMLInputElement }) => onChange(e.target.checked)} />
    </div>
  );
}
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}

/** Text state for an amount field that also gives the parsed value. */
export function useAmount(initial: Ore | null | undefined) {
  const [text, setText] = useState(toInput(initial));
  return { text, setText, value: parseAmount(text) };
}

/** Icon on a tinted tile. Colour is a second cue; the name always stands next to it. */
export function Tile({ icon, color, big }: { icon: string; color: string; big?: boolean }) {
  return <span className={cx('ictile', big && 'ictile-big')} style={{ '--c': color }}><Icon name={icon} size={big ? 32 : 22} /></span>;
}
export function CategoryIcon({ id, big }: { id: string; big?: boolean }) {
  return <Tile icon={categoryOf(id, getState().data.settings.categories).icon} color={categoryColor(id)} big={big} />;
}

export function Page({ title, children, backTo, onBack, action }: { title: string; children: ReactNode; backTo?: string; onBack?: () => void; action?: ReactNode }) {
  useEffect(() => { document.title = title === 'Bra koll' ? title : `${title} – Bra koll`; }, [title]);
  return (
    <main className="page">
      <header className={cx('page-head', backTo && 'page-sub')}>
        {backTo && <IconButton icon="left" label="Tillbaka" onClick={onBack ?? (() => back(backTo))} />}
        <h1>{title}</h1>
        {action}
      </header>
      {children}
    </main>
  );
}

export function Section({ title, aside, children, tone }: { title: string; aside?: ReactNode; children: ReactNode; tone?: 'bad' }) {
  return (
    <section className={cx('section', tone && 'section-' + tone)}>
      <div className="section-head"><h2>{title}</h2>{aside && <span className="aside">{aside}</span>}</div>
      {children}
    </section>
  );
}

export function Empty({ icon, title, text, children }: { icon: string; title: string; text: ReactNode; children?: ReactNode }) {
  return <div className="empty"><Icon name={icon} size={32} /><h2>{title}</h2><p>{text}</p>{children && <div className="empty-actions">{children}</div>}</div>;
}

export function LinkRow({ icon, title, text, value, onClick, tone, color }: { icon: string; title: string; text?: ReactNode; value?: ReactNode; onClick: () => void; tone?: 'bad'; color?: string }) {
  return (
    <button type="button" className={cx('linkrow', tone && 'linkrow-' + tone)} onClick={onClick}>
      <Tile icon={icon} color={tone === 'bad' ? '#ff8a7a' : color ?? '#3ddc97'} />
      <span className="linkrow-main"><b>{title}</b>{text && <small>{text}</small>}</span>
      {value !== undefined && <span className="linkrow-value">{value}</span>}
      <Icon name="right" size={18} />
    </button>
  );
}

export function Meter({ value, max, label, tone }: { value: number; max: number; label: string; tone?: 'bad' | 'warn' | 'good' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return <div className={cx('meter', tone && 'meter-' + tone)} role="img" aria-label={label}><i style={{ width: pct + '%' }} /></div>;
}

export async function copyText(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(`${what} kopierat`); }
  catch { toast(`Kunde inte kopiera. Håll fingret på texten i stället: ${text}`, { tone: 'bad' }); }
}

/** Shares a file where the phone supports it, otherwise downloads it. Returns false when cancelled. */
export async function giveFile(name: string, type: string, content: string | ArrayBuffer): Promise<boolean> {
  const file = new File([content], name, { type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if ((e as Error).name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export function pickFile(accept: string, onFile: (f: File) => void) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = accept; input.hidden = true;
  input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) onFile(f); });
  input.addEventListener('cancel', () => input.remove());
  document.body.append(input);
  input.click();
}
