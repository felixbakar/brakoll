import type { ReactNode } from 'react';
import type { Occ } from '../core/bills.ts';
import { categoryColor } from '../core/categories.ts';
import { formatKr } from '../core/money.ts';
import { useApp } from '../data/store.ts';
import { Icon } from './icons.tsx';
import { dueOf, whenText } from './occ.tsx';

const TAU = Math.PI * 2;

/** An arc on a circle of radius r around 0,0, from a to b as shares of a full turn, starting at the top. */
function arc(r: number, a: number, b: number): string {
  const p = (t: number) => `${(Math.sin(t * TAU) * r).toFixed(2)} ${(-Math.cos(t * TAU) * r).toFixed(2)}`;
  if (b - a >= 0.9999) return `M${p(0)}A${r} ${r} 0 1 1 ${p(0.5)}A${r} ${r} 0 1 1 ${p(0)}`;
  return `M${p(a)}A${r} ${r} 0 ${b - a > 0.5 ? 1 : 0} 1 ${p(b)}`;
}

/**
 * The month in one line: a piece per bill, as wide as the bill is big. A piece has colour until
 * the bill is paid. Every piece opens its bill.
 */
export function MonthStrip({ list, onOpen }: { list: Occ[]; onOpen: (o: Occ) => void }) {
  const { today } = useApp();
  // The square root keeps the rent from squeezing everything else into threads.
  return (
    <div className={list.length > 16 ? 'strip strip-many' : 'strip'} role="group" aria-label="Månadens räkningar">
      {list.map((o) => <button key={o.id} type="button" className={'stub stub-' + o.status} style={{ '--c': o.status === 'overdue' ? 'var(--red-fill)' : categoryColor(o.bill.category), '--w': Math.max(6, Math.sqrt(Math.max(0, o.amount) / 100)), ...(o.left > 0 && o.left < o.amount ? { '--part': `${Math.round((1 - o.left / o.amount) * 100)}%` } : {}) }}
        aria-label={`${o.bill.name}, ${formatKr(dueOf(o))}, ${whenText(o, today)}`} onClick={() => onOpen(o)}>{o.status === 'paid' && <Icon name="check" size={14} />}</button>)}
    </div>
  );
}

/** A single round meter. Over the limit it is full and red. */
export function Gauge({ value, max, size = 84, stroke = 9, tone = 'good', color, label, children }: { value: number; max: number; size?: number; stroke?: number; tone?: 'good' | 'warn' | 'bad'; color?: string; label: string; children?: ReactNode }) {
  const r = (size - stroke) / 2, share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={'gauge gauge-' + tone} style={{ width: size, height: size, ...(color ? { '--g': color } : {}) }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}>
        <circle className="gauge-track" r={r} strokeWidth={stroke} />
        {share > 0.004 && <path className="gauge-fill" d={arc(r, 0, share)} strokeWidth={stroke} strokeLinecap="round" />}
      </svg>
      <div className="gauge-in">{children}</div>
    </div>
  );
}

export interface Slice { id: string; name: string; value: number; color: string }

/** Share of the whole. The list next to it names every slice, so colour is never alone. */
export function Donut({ data, children }: { data: Slice[]; children: ReactNode }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1, r = 88;
  let at = 0;
  return (
    <div className="ring ring-donut">
      <svg viewBox="-106 -106 212 212" role="img" aria-label={data.map((d) => `${d.name} ${Math.round((d.value / total) * 100)} procent`).join(', ')}>
        {data.map((d) => { const a = at / total, b = (at += d.value) / total, g = data.length > 1 ? 0.0035 : 0; return b - a > 2 * g ? <path key={d.id} className="slice" style={{ '--c': d.color }} d={arc(r, a + g, b - g)} strokeWidth={26} /> : null; })}
      </svg>
      <div className="ring-in">{children}</div>
    </div>
  );
}
