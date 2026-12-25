import type { ReactNode } from 'react';
import { isAutomatic, type Occ } from '../core/bills.ts';
import { formatKr } from '../core/money.ts';
import { useApp } from '../data/store.ts';
import { dueOf, whenText } from './occ.tsx';

const TAU = Math.PI * 2;

/** An arc on a circle of radius r around 0,0, from a to b as shares of a full turn, starting at the top. */
function arc(r: number, a: number, b: number): string {
  const p = (t: number) => `${(Math.sin(t * TAU) * r).toFixed(2)} ${(-Math.cos(t * TAU) * r).toFixed(2)}`;
  if (b - a >= 0.9999) return `M${p(0)}A${r} ${r} 0 1 1 ${p(0.5)}A${r} ${r} 0 1 1 ${p(0)}`;
  return `M${p(a)}A${r} ${r} 0 ${b - a > 0.5 ? 1 : 0} 1 ${p(b)}`;
}

const R = 104, W = 17;

/**
 * The month as a gauge with one segment per bill: green when paid, red when late, amber when
 * it is time to act. Every segment opens its bill.
 */
export function BillRing({ list, onOpen, children }: { list: Occ[]; onOpen: (o: Occ) => void; children: ReactNode }) {
  const { today } = useApp();
  const n = list.length, many = n > 26;
  const paid = list.filter((o) => o.status === 'paid').length;
  // Round ends stick out by half the stroke, so the gap has to make room for them.
  const cap = n > 14 ? 0 : W / 2 / (TAU * R), gap = n > 1 ? cap + (n > 14 ? 0.006 : 0.007) : 0;
  return (
    <div className="ring">
      <svg viewBox="-122 -122 244 244" role="group" aria-label="Månadens räkningar">
        <defs>
          <linearGradient id="ring-paid" gradientUnits="userSpaceOnUse" x1="60" y1="-110" x2="-20" y2="112"><stop offset="0" stopColor="var(--good-1)" /><stop offset="1" stopColor="var(--good-2)" /></linearGradient>
        </defs>
        {(n === 0 || many) && <path className="ring-track" d={arc(R, 0, 1)} strokeWidth={W} />}
        {many && paid > 0 && <path className="ring-paid" d={arc(R, 0, paid / n)} strokeWidth={W} strokeLinecap="round" />}
        {!many && list.map((o, i) => {
          const from = i / n + (n > 1 ? gap : 0), to = (i + 1) / n - (n > 1 ? gap : 0), d = arc(R, from, to);
          return (
            <g key={o.id} className={'stub stub-' + (o.status === 'soon' && isAutomatic(o.bill) ? 'upcoming' : o.status)} role="button" tabIndex={0} aria-label={`${o.bill.name}, ${formatKr(dueOf(o))}, ${whenText(o, today)}`} onClick={() => onOpen(o)}
              onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(o); } }}>
              <path className="ring-hit" d={d} strokeWidth={46} /><path className="ring-track" d={d} strokeWidth={W} strokeLinecap={n > 14 ? 'butt' : 'round'} /><path className="ring-seg" pathLength={1} style={{ '--i': i }} d={d} strokeWidth={W} strokeLinecap={n > 14 ? 'butt' : 'round'} />
              {o.left > 0 && o.left < o.amount && <path className="ring-paid" d={arc(R, from, from + (to - from) * (1 - o.left / o.amount))} strokeWidth={W} strokeLinecap={n > 14 ? 'butt' : 'round'} />}
            </g>);
        })}
      </svg>
      <div className="ring-in">{children}</div>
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
