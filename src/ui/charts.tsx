import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Forecast } from '../core/economy.ts';
import { diffDays, formatDate, formatDateShort } from '../core/dates.ts';
import { formatKr, formatKrRounded, formatNumber, type Ore } from '../core/money.ts';
import { categoryColor } from '../core/categories.ts';
import { useApp } from '../data/store.ts';
import { CategoryIcon } from './parts.tsx';

function useWidth(): [{ current: HTMLDivElement | null }, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el); setW(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Clean ticks that always include zero when the data crosses it. */
export function ticks(min: number, max: number, count = 4): number[] {
  if (min === max) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

const short = (kr: number) => (Math.abs(kr) >= 1_000_000 ? formatNumber(Math.round(kr / 100_000) * 10) + ' mn' : formatNumber(kr * 100));

function Tip({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  const side = x > w / 2 ? { right: Math.max(0, w - x + 10) } : { left: x + 10 };
  return <div className="charttip" style={side} role="status">{children}</div>;
}

export function ForecastChart({ f, floor, compact }: { f: Forecast; floor: Ore; compact?: boolean }) {
  const { today } = useApp();
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const H = compact ? 132 : 220, top = 14, bottom = 24;
  const kr = f.points.map((p) => p.balance / 100);
  const lo = Math.min(0, ...kr), hi = Math.max(...kr, floor / 100, 1);
  const T = ticks(lo, hi, compact ? 2 : 4);
  const y0 = T[0], y1 = T[T.length - 1];
  const labelW = Math.max(...T.map((t) => short(t).length)) * 7.2 + 8;
  const n = f.points.length - 1;
  const X = (i: number) => labelW + (i / Math.max(1, n)) * (w - labelW - 8);
  const Y = (v: number) => top + (1 - (v - y0) / (y1 - y0)) * (H - top - bottom);
  // Money moves in steps, so the line is drawn in steps too.
  let line = '';
  kr.forEach((v, i) => { line += i ? `H${X(i).toFixed(1)}V${Y(v).toFixed(1)}` : `M${X(0).toFixed(1)} ${Y(v).toFixed(1)}`; });
  const lowI = f.points.indexOf(f.low), gid = useId().replace(/[^a-z0-9]/gi, ''), zero = (Y(Math.max(y0, 0)) - top) / (H - top - bottom);
  const move = (e: { clientX: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left - labelW) / (w - labelW - 8)) * n))));
  };
  const p = at === null ? null : f.points[at];
  const labels = [0, Math.round(n / 2), n];
  return (
    <div className="chart" ref={ref} style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`Prognos för kontot. Lägst ${formatKrRounded(f.low.balance)} ${formatDate(f.low.date, today)}.`} tabIndex={0}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e: KeyboardEvent) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); setAt(Math.max(0, Math.min(n, (at ?? lowI) + (e.key === 'ArrowRight' ? 1 : -1)))); } }}>
        {T.map((t) => <g key={t}><line className={t === 0 ? 'axis' : 'grid'} x1={labelW} x2={w} y1={Y(t)} y2={Y(t)} /><text className="tick" x={labelW - 6} y={Y(t) + 4} textAnchor="end">{short(t)}</text></g>)}
        {floor > 0 && <line className="ref" x1={labelW} x2={w} y1={Y(floor / 100)} y2={Y(floor / 100)} />}
        <defs>
          <linearGradient id={gid + 'a'} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={H - bottom}><stop offset="0" stopColor="var(--chart)" stopOpacity=".42" /><stop offset={zero} stopColor="var(--chart)" stopOpacity=".03" /><stop offset={zero} stopColor="var(--red)" stopOpacity=".05" /><stop offset="1" stopColor="var(--red)" stopOpacity=".4" /></linearGradient>
          <linearGradient id={gid + 'l'} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={H - bottom}><stop offset={zero} stopColor="var(--chart)" /><stop offset={zero} stopColor="var(--red)" /></linearGradient>
        </defs>
        <path d={`${line}V${Y(Math.max(y0, 0))}H${X(0)}Z`} fill={`url(#${gid}a)`} />
        <path className="line" d={line} style={{ stroke: `url(#${gid}l)` }} />
        {labels.map((i, k) => <text key={i} className="tick" x={X(i)} y={H - 6} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}>{i === 0 ? 'i dag' : formatDateShort(f.points[i].date)}</text>)}
        <circle className={f.low.balance < 0 ? 'dot dot-bad' : 'dot'} cx={X(lowI)} cy={Y(f.low.balance / 100)} r="5" />
        {p && <><line className="cross" x1={X(at!)} x2={X(at!)} y1={top} y2={H - bottom} /><circle className="dot" cx={X(at!)} cy={Y(p.balance / 100)} r="5" /></>}
      </svg>}
      {p && <Tip x={X(at!)} w={w}><b className="num">{formatKrRounded(p.balance)}</b><span>{formatDate(p.date, today)}</span>{p.events.slice(0, 4).map((e, i) => <span key={i} className="num">{e.name} {formatKr(e.amount)}</span>)}{p.events.length > 4 && <span>och {p.events.length - 4} till</span>}</Tip>}
    </div>
  );
}

export interface Col { key: string; label: string; full: string; value: Ore; muted?: boolean }

export function Columns({ data, label, onPick, picked }: { data: Col[]; label: string; onPick?: (key: string) => void; picked?: string }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const H = 200, top = 22, bottom = 24;
  const kr = data.map((d) => d.value / 100);
  const T = ticks(Math.min(0, ...kr), Math.max(1, ...kr), 3);
  const y0 = T[0], y1 = T[T.length - 1];
  const labelW = Math.max(...T.map((t) => short(t).length)) * 7.2 + 8;
  const band = (w - labelW) / data.length;
  const bw = Math.min(24, band - 4);
  const Y = (v: number) => top + (1 - (v - y0) / (y1 - y0)) * (H - top - bottom);
  const i = at ?? (picked ? data.findIndex((d) => d.key === picked) : -1);
  const every = band < 26 ? 2 : 1;
  return (
    <div className="chart" ref={ref} style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="group" aria-label={label}>
        {T.map((t) => <g key={t}><line className={t === 0 ? 'axis' : 'grid'} x1={labelW} x2={w} y1={Y(t)} y2={Y(t)} /><text className="tick" x={labelW - 6} y={Y(t) + 4} textAnchor="end">{short(t)}</text></g>)}
        {data.map((d, k) => {
          const x = labelW + band * k + (band - bw) / 2, v = kr[k], yv = Y(v), yz = Y(0), h = Math.abs(yv - yz), r = Math.min(4, h);
          const path = v >= 0 ? `M${x} ${yz}V${yv + r}q0-${r} ${r}-${r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${yz}Z` : `M${x} ${yz}V${yv - r}q0 ${r} ${r} ${r}h${bw - 2 * r}q${r} 0 ${r}-${r}V${yz}Z`;
          return (
            <g key={d.key} className={k === i ? 'col col-on' : 'col'} role="button" tabIndex={0} aria-label={`${d.full}: ${formatKrRounded(d.value)}`} aria-pressed={picked === d.key}
              onPointerEnter={() => setAt(k)} onPointerLeave={() => setAt(null)} onClick={() => onPick?.(d.key)} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick?.(d.key); } }}>
              <rect x={labelW + band * k} y={0} width={band} height={H} fill="transparent" />
              {h > 0.5 && <path className={d.muted ? 'bar bar-muted' : 'bar'} d={path} />}
              {(data.length - 1 - k) % every === 0 && <text className="tick" x={x + bw / 2} y={H - 6} textAnchor="middle">{d.label}</text>}
            </g>);
        })}
      </svg>}
      {i >= 0 && w > 0 && <Tip x={labelW + band * i + band / 2} w={w}><b className="num">{formatKrRounded(data[i].value)}</b><span>{data[i].full}</span></Tip>}
    </div>
  );
}

/** Price over time as a stepped line: a price holds until the next one. */
export function PriceChart({ data }: { data: { date: string; amount: Ore }[] }) {
  const { today } = useApp();
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const H = 150, top = 14, bottom = 24;
  const kr = data.map((d) => d.amount / 100);
  const T = ticks(0, Math.max(...kr, 1), 3);
  const y1 = T[T.length - 1];
  const labelW = Math.max(...T.map((t) => short(t).length)) * 7.2 + 8;
  const n = data.length - 1;
  const last = data[n].date > today ? data[n].date : today;
  const span = Math.max(1, diffDays(data[0].date, last));
  const X = (i: number) => labelW + 6 + (diffDays(data[0].date, data[i].date) / span) * (w - labelW - 16);
  const end = w - 10;
  const Y = (v: number) => top + (1 - v / y1) * (H - top - bottom);
  const line = kr.map((v, i) => (i ? `H${X(i).toFixed(1)}V${Y(v).toFixed(1)}` : `M${X(0).toFixed(1)} ${Y(v).toFixed(1)}`)).join('') + `H${end}`;
  const move = (e: { clientX: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    // The price in force at the touched day, not the nearest payment.
    const x = e.clientX - r.left;
    let k = 0;
    data.forEach((_, i) => { if (X(i) <= x) k = i; });
    setAt(k);
  };
  return (
    <div className="chart" ref={ref} style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`Pris över tid, från ${formatKr(data[0].amount)} till ${formatKr(data[n].amount)}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {T.map((t) => <g key={t}><line className={t === 0 ? 'axis' : 'grid'} x1={labelW} x2={w} y1={Y(t)} y2={Y(t)} /><text className="tick" x={labelW - 6} y={Y(t) + 4} textAnchor="end">{short(t)}</text></g>)}
        <path className="line" d={line} />
        <circle className="dot" cx={at === null ? end : X(at)} cy={Y(kr[at ?? n])} r="5" />
        <text className="tick" x={X(0)} y={H - 6}>{formatDateShort(data[0].date)}</text>
        <text className="tick" x={end} y={H - 6} textAnchor="end">{last === today ? 'i dag' : formatDateShort(last)}</text>
      </svg>}
      {at !== null && <Tip x={X(at)} w={w}><b className="num">{formatKr(data[at].amount)}</b><span>{formatDate(data[at].date, today)}</span></Tip>}
    </div>
  );
}

/** Balance of all loans going down month by month. */
export function DebtChart({ curve, other }: { curve: Ore[]; other?: Ore[] }) {
  const [ref, w] = useWidth();
  const H = 160, top = 12, bottom = 24;
  const n = Math.max(curve.length, other?.length ?? 0) - 1;
  const T = ticks(0, Math.max(1, curve[0] / 100), 3), y1 = T[T.length - 1];
  const labelW = Math.max(...T.map((t) => short(t).length)) * 7.2 + 8;
  const X = (i: number) => labelW + (i / Math.max(1, n)) * (w - labelW - 6), Y = (v: number) => top + (1 - v / y1) * (H - top - bottom);
  const path = (c: Ore[]) => c.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v / 100).toFixed(1)}`).join('');
  return (
    <div className="chart" ref={ref} style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`Skulden går från ${formatKrRounded(curve[0])} till noll på ${curve.length - 1} månader`}>
        {T.map((t) => <g key={t}><line className={t === 0 ? 'axis' : 'grid'} x1={labelW} x2={w} y1={Y(t)} y2={Y(t)} /><text className="tick" x={labelW - 6} y={Y(t) + 4} textAnchor="end">{short(t)}</text></g>)}
        {other && <path className="line line-other" d={path(other)} />}
        <path className="line" d={path(curve)} />
        <text className="tick" x={labelW} y={H - 6}>nu</text>
        <text className="tick" x={w - 4} y={H - 6} textAnchor="end">{n} mån</text>
      </svg>}
    </div>
  );
}

export interface BarItem { id: string; name: string; value: Ore; note?: string }
export function Bars({ data, onPick }: { data: BarItem[]; onPick?: (id: string) => void }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <ul className="bars">
      {data.map((d) => (
        <li key={d.id}><button type="button" onClick={() => onPick?.(d.id)} disabled={!onPick}>
          <CategoryIcon id={d.id} />
          <span className="bars-main"><span className="bars-top"><span className="bars-name">{d.name}{d.note && <small>{d.note}</small>}</span><b className="num">{formatKrRounded(d.value)}</b></span>
            <i style={{ width: `${Math.max(2, (d.value / max) * 100)}%`, '--c': categoryColor(d.id) }} /></span>
        </button></li>
      ))}
    </ul>
  );
}
