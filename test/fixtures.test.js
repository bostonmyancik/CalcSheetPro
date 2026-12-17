// Regression tests: every observed input/output pair from the source tool.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calcIncome, calcAssets, calcDeductions, calcRent, calcWorksheet } from '../src/calc.js';

const fx = JSON.parse(readFileSync(new URL('../rent-calculator-fixtures.json', import.meta.url), 'utf8'));

for (const c of fx.incomeCases) {
  test(`income: ${c.id}`, () => {
    const r = calcIncome(c.input);
    assert.equal(r.method, c.input.method);
    if ('expectedAnnual' in c) assert.equal(r.counted, c.expectedAnnual);
    if ('expectedAverage' in c) assert.equal(r.average, c.expectedAverage);
    if ('expectedMonthlyAverage' in c) assert.equal(r.monthlyAverage, c.expectedMonthlyAverage);
    if ('expectedDisplayedAnnual' in c) assert.equal(r.annual, c.expectedDisplayedAnnual);
    if ('expectedCountedAnnual' in c) assert.equal(r.counted, c.expectedCountedAnnual);
  });
}

for (const c of fx.assetCases) {
  test(`asset: ${c.id}`, () => {
    const r = calcAssets([c.input], { mtw: c.input.mtw });
    assert.equal(r.counted, c.expectedAssetIncome);
    assert.equal(r.imputed, c.imputed);
  });
}

for (const c of fx.deductionCases) {
  test(`deductions: ${c.id}`, () => {
    // Fixture lists expenses oldest first; the module takes them newest first.
    const input = { ...c.input, expenses: [...(c.input.expenses ?? [])].reverse() };
    const r = calcDeductions(input);
    const lines = Object.fromEntries(r.lines.map((l) => [l.label, l.amount]));
    assert.deepEqual(lines, c.expected.lines);
    assert.deepEqual(r.lines.map((l) => l.label), Object.keys(c.expected.lines), 'display order');
    assert.equal(r.subtotal, c.expected.subtotal);
    assert.equal(r.adjustedAnnual, c.expected.adjustedAnnual);
    assert.equal(r.adjustedMonthly, c.expected.adjustedMonthly);
  });
}

for (const c of fx.rentCases) {
  test(`rent: ${c.id}`, () => {
    const r = calcRent(c.input);
    for (const [key, want] of Object.entries(c.expected)) {
      assert.equal(r[key], want, key);
    }
  });
}

test('worksheet: hourly wage + $6,000 asset flows through to tenant rent', () => {
  const r = calcWorksheet({
    client: { numDependent: 0 },
    incomes: [{ rate: 20, hours: 40, hourlyFrequency: 52 }],
    assets: [{ assetValue: 6000, annualAmount: 0 }],
    expenses: [],
    unit: { ...fx.baseUnit },
    utilityLines: [{ label: 'Heating - Natural Gas', amount: 132 }, { label: 'Electric', amount: 129 }],
    paymentStandard: 1650,
  });
  assert.equal(r.grossAnnual, 41627);
  assert.equal(r.grossMonthly, 3469);
  assert.equal(r.rent.ttp, 1041);
  assert.equal(r.rent.tenantRentToOwner, 891);
});

test('worksheet: stored-record shapes (paystub columns, child support text, expense columns)', () => {
  const r = calcWorksheet({
    client: { numDependent: 2, elderlyHousehold: 1, disabledHousehold: 1, numDisabledAdult: 1, numAdultFullTimeStudent: 1 },
    incomes: [
      { paystubAmount1: 800, paystubAmount2: 900, paystubAmount3: 1000.5, paystubFrequency: 26 },
      { childSupportMonths: 6, childSupportPymt: '145.00\n175.50\n133.75\n' },
      { fixedAmount: 2000, incomeFrequency: 1, excluded: 1 },
    ],
    expenses: [{ deductionType: 'Other Expense', paymentAmount1: 100, paymentFrequency1: 52, paymentAmount2: 50, paymentFrequency2: 4 }],
  });
  assert.equal(r.incomeSubtotal, 23404 + 909);
  assert.equal(r.deductions.subtotal, 400 + 480 + 480 + 960 + 5400);
  assert.equal(r.rent.paymentStandardNote, 'Payment Standard could not be retrieved.');
});
