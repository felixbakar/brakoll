import test from 'node:test';
import assert from 'node:assert/strict';
import { freshReport, monthReport } from '../../src/core/report.ts';
import { bill, data, rec, recMap } from './helpers.ts';

const T = '2026-12-25', kr = (n: number) => n * 100;
const buy = (id: string, date: string, amount: number, category = 'mat') => ({ id, createdAt: 0, updatedAt: 0, date, amount: kr(amount), kind: 'expense' as const, category, text: id });

test('the month report adds up', () => {
  const bills = [bill({ id: 'h', name: 'Hyra', category: 'boende', start: '2026-09-28', amount: kr(6000) }), bill({ id: 'n', name: 'Netflix', category: 'streaming', start: '2026-09-12', amount: kr(129) }), bill({ id: 'l', kind: 'income', name: 'Lön', category: 'lon', start: '2026-09-25', amount: kr(20000) })];
  const paid = ['09', '10', '11'].flatMap((m) => [rec('h', `2026-${m}-28`, { amount: kr(6000), paidOn: m === '11' ? '2026-12-09' : `2026-${m}-28` }), rec('n', `2026-${m}-12`, { amount: kr(m === '11' ? 129 : 109), paidOn: `2026-${m}-12` })]);
  const txns = [buy('a', '2026-10-05', 1000), buy('b', '2026-11-03', 1500), buy('c', '2026-11-03', 200, 'noje'), buy('d', '2026-11-20', 90), buy('e', '2026-12-01', 50)];
  const goals = [{ id: 'g', createdAt: 0, updatedAt: 0, name: 'Resa', target: kr(9000), monthly: kr(500), deposits: [{ id: 'x', date: '2026-11-26', amount: kr(400) }] }];
  const d = data({ bills, txns, goals } as never), r = monthReport(d, recMap(...paid), '2026-11', T);
  assert.deepEqual([r.income, r.cost, r.saved, r.over], [kr(20000), kr(6129 + 1790), kr(400), kr(20000 - 7919 - 400)]);
  assert.deepEqual(r.changes, [{ id: 'mat', now: kr(1590), diff: kr(590) }, { id: 'noje', now: kr(200), diff: kr(200) }], 'small changes are left out');
  assert.deepEqual(r.top.map((t) => t.id), ['b', 'c', 'd']); assert.deepEqual(r.quiet, { free: 28, of: 30 });
  assert.deepEqual(r.late.map((o) => o.id), ['h|2026-11-28']); assert.deepEqual(r.raises, [{ id: 'n', name: 'Netflix', from: kr(109), to: kr(129) }]);
  assert.equal(monthReport(d, recMap(...paid), '2026-12', T).saved, kr(500), 'an ongoing month counts the planned saving'); assert.equal(monthReport(d, recMap(...paid), '2026-09', T).before, null);
  assert.equal(freshReport(d, recMap(...paid), '2026-12', '2026-12-03'), '2026-11'); assert.equal(freshReport(d, recMap(...paid), '2026-12', '2026-12-10'), null); assert.equal(freshReport(data(), recMap(), '2026-12', '2026-12-03'), null);
});
