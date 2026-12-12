import assert from 'node:assert/strict';
import { test } from 'node:test';

import finance from '../demo/finance.cjs';

const { buildReports, categorizeTransactions } = finance;

function transaction(id, bookedOn, amountMinor, direction, description) {
  return { id, bookedOn, amountMinor, direction, currency: 'USD', description };
}

function reportFor(transactions) {
  return buildReports(categorizeTransactions(transactions));
}

function amounts(summary) {
  const {
    transactionCount, incomeMinor, expenseMinor, netMinor,
    savingsAllocationMinor, remainingAfterSavingsMinor,
  } = summary;
  return {
    transactionCount, incomeMinor, expenseMinor, netMinor,
    savingsAllocationMinor, remainingAfterSavingsMinor,
  };
}

test('categorization uses direction, rule priority and normalized whole words', () => {
  const date = '2026-01-30';
  const results = categorizeTransactions([
    transaction('a', date, 1, 'inflow', 'Contractor payroll adjustment'),
    transaction('b', date, 1, 'inflow', 'Freelance work'),
    transaction('c', date, 1, 'inflow', 'Coffee shop'),
    transaction('d', date, 1, 'outflow', 'Coffee and supermarket'),
    transaction('e', date, 1, 'outflow', 'Café visit'),
    transaction('f', date, 1, 'outflow', 'Train and BUS'),
    transaction('g', date, 1, 'outflow', 'CURRENT BUSINESS SERVICES αbusβ'),
  ]);

  assert.deepEqual(results.map(({ category, matchedRule }) => [category, matchedRule]), [
    ['salary', 'payroll'],
    ['freelance', 'freelance'],
    ['other-income', null],
    ['groceries', 'supermarket'],
    ['dining', 'cafe'],
    ['transport', 'train'],
    ['other-expense', null],
  ]);
});

test('weekly and monthly reports reconcile income, expenses and allocated savings', () => {
  const report = reportFor([
    transaction('a', '2026-02-02', 7000, 'outflow', 'Rent'),
    transaction('b', '2026-01-30', 10001, 'inflow', 'Salary'),
    transaction('c', '2026-02-03', 4, 'inflow', 'Interest'),
    transaction('d', '2026-02-01', 10003, 'inflow', 'Freelance project'),
    transaction('e', '2026-02-02', 399, 'outflow', 'Supermarket'),
    transaction('f', '2026-01-31', 101, 'outflow', 'Groceries'),
  ]);

  assert.equal(report.currency, 'USD');
  assert.equal(report.savingsRatePercent, 20);
  assert.deepEqual(amounts(report.totals), {
    transactionCount: 6, incomeMinor: 20008, expenseMinor: 7500, netMinor: 12508,
    savingsAllocationMinor: 4002, remainingAfterSavingsMinor: 8506,
  });
  assert.deepEqual({ ...report.totals.incomeByCategoryMinor }, {
    salary: 10001, freelance: 10003, 'other-income': 4,
  });
  assert.deepEqual({ ...report.totals.expenseByCategoryMinor }, { housing: 7000, groceries: 500 });
  assert.deepEqual(report.weeklyReports.map((week) => ({ weekStarting: week.weekStarting, ...amounts(week) })), [
    {
      weekStarting: '2026-01-26', transactionCount: 3, incomeMinor: 20004, expenseMinor: 101,
      netMinor: 19903, savingsAllocationMinor: 4001, remainingAfterSavingsMinor: 15902,
    },
    {
      weekStarting: '2026-02-02', transactionCount: 3, incomeMinor: 4, expenseMinor: 7399,
      netMinor: -7395, savingsAllocationMinor: 1, remainingAfterSavingsMinor: -7396,
    },
  ]);
  assert.deepEqual(report.monthlyReports.map((month) => ({ month: month.month, ...amounts(month) })), [
    {
      month: '2026-01', transactionCount: 2, incomeMinor: 10001, expenseMinor: 101,
      netMinor: 9900, savingsAllocationMinor: 2000, remainingAfterSavingsMinor: 7900,
    },
    {
      month: '2026-02', transactionCount: 4, incomeMinor: 10007, expenseMinor: 7399,
      netMinor: 2608, savingsAllocationMinor: 2002, remainingAfterSavingsMinor: 606,
    },
  ]);
  assert.deepEqual(Object.fromEntries(report.transactions.map(({ id, savingsAllocationMinor }) => [
    id, savingsAllocationMinor,
  ])), { a: 0, b: 2000, c: 1, d: 2001, e: 0, f: 0 });
});

test('UTC Monday week labels cross year boundaries and accept Gregorian leap days', () => {
  const report = reportFor([
    transaction('a', '2024-02-29', 1, 'outflow', 'Coffee'),
    transaction('b', '2024-12-29', 1, 'outflow', 'Coffee'),
    transaction('c', '2024-12-30', 1, 'outflow', 'Coffee'),
    transaction('d', '2025-01-05', 1, 'outflow', 'Coffee'),
    transaction('e', '2025-01-06', 1, 'outflow', 'Coffee'),
  ]);

  assert.deepEqual(report.weeklyReports.map(({ weekStarting, transactionCount }) => [
    weekStarting, transactionCount,
  ]), [['2024-02-26', 1], ['2024-12-23', 1], ['2024-12-30', 2], ['2025-01-06', 1]]);
  assert.deepEqual(report.monthlyReports.map(({ month, expenseMinor }) => [month, expenseMinor]), [
    ['2024-02', 1], ['2024-12', 2], ['2025-01', 2],
  ]);
});

test('each inflow is rounded once, so allocations add across periods', () => {
  const report = reportFor([
    transaction('a', '2026-01-31', 3, 'inflow', 'Other'),
    transaction('b', '2026-02-01', 3, 'inflow', 'Other'),
  ]);

  assert.equal(report.totals.incomeMinor, 6);
  assert.equal(report.totals.savingsAllocationMinor, 2);
  assert.equal(report.weeklyReports[0].savingsAllocationMinor, 2);
  assert.deepEqual(report.monthlyReports.map(({ savingsAllocationMinor }) => savingsAllocationMinor), [1, 1]);
});

test('penny rounding remains exact near the safe integer limit', () => {
  const report = reportFor([
    transaction('a', '2026-01-30', 9_007_199_254_740_987, 'inflow', 'Other'),
  ]);

  assert.equal(report.totals.savingsAllocationMinor, 1_801_439_850_948_197);
  assert.equal(report.totals.remainingAfterSavingsMinor, 7_205_759_403_792_790);
});

test('an empty ledger returns zero totals and no report periods', () => {
  const report = reportFor([]);

  assert.deepEqual(amounts(report.totals), {
    transactionCount: 0, incomeMinor: 0, expenseMinor: 0, netMinor: 0,
    savingsAllocationMinor: 0, remainingAfterSavingsMinor: 0,
  });
  assert.deepEqual({ ...report.totals.incomeByCategoryMinor }, {});
  assert.deepEqual({ ...report.totals.expenseByCategoryMinor }, {});
  assert.deepEqual(report.weeklyReports, []);
  assert.deepEqual(report.monthlyReports, []);
  assert.deepEqual(report.transactions, []);
});

const valid = transaction('a', '2026-01-30', 100, 'inflow', 'Payroll');

for (const [field, invalidValue] of [
  ['bookedOn', '2026-02-29'],
  ['bookedOn', '2026-01-30T12:00:00Z'],
  ['amountMinor', 0],
  ['amountMinor', -1],
  ['amountMinor', 10.5],
  ['amountMinor', Number.MAX_SAFE_INTEGER + 1],
  ['currency', 'EUR'],
  ['direction', 'transfer'],
]) {
  test(`invalid ${field} (${invalidValue}) is rejected before reporting`, () => {
    assert.throws(() => reportFor([{ ...valid, [field]: invalidValue }]), {
      name: 'TypeError', message: new RegExp(field),
    });
  });
}

test('duplicate transaction IDs are rejected before they can inflate the totals', () => {
  assert.throws(() => reportFor([valid, { ...valid }]), {
    name: 'TypeError', message: /duplicate/i,
  });
});

for (const direction of ['inflow', 'outflow']) {
  test(`${direction} totals exceeding the safe integer range are rejected`, () => {
    assert.throws(() => reportFor([
      transaction('a', '2026-01-30', Number.MAX_SAFE_INTEGER, direction, 'Other'),
      transaction('b', '2026-02-02', 1, direction, 'Other'),
    ]), { name: 'RangeError', message: /safe integer/i });
  });
}
