function categorizeTransactions(transactions) {
  if (!Array.isArray(transactions)) {
    throw new TypeError('Expected an array of transactions');
  }

  const incomeRules = [
    ['salary', ['payroll', 'salary']],
    ['freelance', ['freelance', 'contractor']],
  ];
  const expenseRules = [
    ['housing', ['rent', 'mortgage']],
    ['groceries', ['grocery', 'groceries', 'supermarket']],
    ['transport', ['bus', 'train', 'metro', 'fuel']],
    ['utilities', ['electricity', 'water', 'internet']],
    ['dining', ['cafe', 'coffee', 'restaurant']],
  ];
  const seenIds = new Set();

  function isCalendarDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
      return false;
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function classify(description, direction) {
    const normalized = description.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    const words = normalized.match(/[\p{L}\p{N}_]+/gu) ?? [];
    const rules = direction === 'inflow' ? incomeRules : expenseRules;
    for (const [category, keywords] of rules) {
      const matchedRule = words.find((word) => keywords.includes(word));
      if (matchedRule) {
        return { category, matchedRule };
      }
    }
    return { category: direction === 'inflow' ? 'other-income' : 'other-expense', matchedRule: null };
  }

  return Array.from(transactions, (transaction, index) => {
    const row = `transactions[${index}]`;
    if (!transaction || typeof transaction !== 'object' || Array.isArray(transaction)) {
      throw new TypeError(`${row} must be an object`);
    }
    const { id, bookedOn, amountMinor, direction, currency, description } = transaction;
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError(`${row}.id must be a non-empty string`);
    }
    const normalizedId = id.trim();
    if (seenIds.has(normalizedId)) {
      throw new TypeError(`${row}.id is duplicated`);
    }
    if (!isCalendarDate(bookedOn)) {
      throw new TypeError(`${row}.bookedOn must be a valid YYYY-MM-DD date`);
    }
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new TypeError(`${row}.amountMinor must be a positive safe integer`);
    }
    if (direction !== 'inflow' && direction !== 'outflow') {
      throw new TypeError(`${row}.direction must be inflow or outflow`);
    }
    if (currency !== 'USD') {
      throw new TypeError(`${row}.currency must be USD`);
    }
    if (typeof description !== 'string' || !description.trim()) {
      throw new TypeError(`${row}.description must be a non-empty string`);
    }

    seenIds.add(normalizedId);
    return {
      id: normalizedId,
      bookedOn,
      amountMinor,
      direction,
      currency,
      description: description.trim(),
      ...classify(description, direction),
    };
  });
}

function buildReports(categorizedTransactions) {
  function newSummary() {
    return {
      transactionCount: 0,
      incomeMinor: 0,
      expenseMinor: 0,
      savingsAllocationMinor: 0,
      incomeByCategoryMinor: new Map(),
      expenseByCategoryMinor: new Map(),
    };
  }

  function getPeriod(periods, key) {
    if (!periods.has(key)) {
      periods.set(key, newSummary());
    }
    return periods.get(key);
  }

  function addMinor(current, amount) {
    const total = current + amount;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('Report totals exceed the safe integer range');
    }
    return total;
  }

  function addTransaction(summary, transaction) {
    const { amountMinor, direction, category, savingsAllocationMinor } = transaction;
    summary.transactionCount += 1;

    let categoryTotals;
    if (direction === 'inflow') {
      summary.incomeMinor = addMinor(summary.incomeMinor, amountMinor);
      summary.savingsAllocationMinor = addMinor(summary.savingsAllocationMinor, savingsAllocationMinor);
      categoryTotals = summary.incomeByCategoryMinor;
    } else {
      summary.expenseMinor = addMinor(summary.expenseMinor, amountMinor);
      categoryTotals = summary.expenseByCategoryMinor;
    }
    categoryTotals.set(category, addMinor(categoryTotals.get(category) ?? 0, amountMinor));
  }

  function formatSummary(summary) {
    const { incomeMinor, expenseMinor, savingsAllocationMinor } = summary;
    const netMinor = incomeMinor - expenseMinor;
    return {
      transactionCount: summary.transactionCount,
      incomeMinor,
      expenseMinor,
      netMinor,
      savingsAllocationMinor,
      remainingAfterSavingsMinor: netMinor - savingsAllocationMinor,
      incomeByCategoryMinor: Object.fromEntries(summary.incomeByCategoryMinor),
      expenseByCategoryMinor: Object.fromEntries(summary.expenseByCategoryMinor),
    };
  }

  function weekStartingOn(bookedOn) {
    const date = new Date(`${bookedOn}T00:00:00.000Z`);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - daysSinceMonday);
    return date.toISOString().slice(0, 10);
  }

  function savingsForIncome(amountMinor) {
    // One fifth, rounded to the nearest cent without dividing a fractional amount.
    const remainder = amountMinor % 5;
    return (amountMinor - remainder) / 5 + Number(remainder >= 3);
  }

  const totals = newSummary();
  const weeks = new Map();
  const months = new Map();
  const transactions = categorizedTransactions.map((transaction) => {
    const { bookedOn, direction, amountMinor } = transaction;
    const savingsAllocationMinor = direction === 'inflow' ? savingsForIncome(amountMinor) : 0;
    const allocated = { ...transaction, savingsAllocationMinor };
    addTransaction(totals, allocated);
    addTransaction(getPeriod(weeks, weekStartingOn(bookedOn)), allocated);
    addTransaction(getPeriod(months, bookedOn.slice(0, 7)), allocated);
    return allocated;
  });

  return {
    currency: 'USD',
    savingsRatePercent: 20,
    transactions,
    totals: formatSummary(totals),
    weeklyReports: [...weeks.keys()].sort().map((weekStarting) => ({
      weekStarting,
      ...formatSummary(weeks.get(weekStarting)),
    })),
    monthlyReports: [...months.keys()].sort().map((month) => ({
      month,
      ...formatSummary(months.get(month)),
    })),
  };
}

module.exports = { categorizeTransactions, buildReports };
