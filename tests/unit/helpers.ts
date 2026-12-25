import { readBill, readData } from '../../src/core/validate.ts';
import type { Bill, Data, Rec } from '../../src/core/types.ts';
import type { RecMap } from '../../src/core/bills.ts';

export function bill(p: Partial<Bill> & { start?: string; amount?: number; every?: number; unit?: 'once' | 'week' | 'month' } = {}): Bill {
  const { start = '2026-01-28', amount = 100_00, every = 1, unit = 'month', ...rest } = p;
  return readBill({ id: 'b1', name: 'Hyra', category: 'boende', terms: [{ start, unit, every, amount }], ...rest })!;
}
export function data(p: Record<string, unknown> = {}): Data { return readData(p).data; }
export function rec(billId: string, nominal: string, p: Partial<Rec> = {}): Rec {
  return { id: `${billId}|${nominal}`, billId, nominal, createdAt: 1, updatedAt: 1, status: 'paid', paidOn: nominal, ...p };
}
export const recMap = (...r: Rec[]): RecMap => new Map(r.map((x) => [x.id, x]));
