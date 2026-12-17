// Rent calculation module. Pure functions, no I/O.
// Section numbers refer to rent-calculator-spec.md. Every rule that the spec
// marks ASSUMED or UNKNOWN pushes a warning when it affects a result, so the
// worksheet can show staff which numbers rest on unconfirmed rules.

export const POLICY = {
  minimumRent: 50,
  ttpRate: 0.3,
  grossIncomeFloorRate: 0.1, // ASSUMED (3.6)
  maxInitialBurdenRate: 0.4,
  householdDeduction: 400,
  perPersonDeduction: 480,
  medicalAdjustmentRate: 0.03,
  imputedAssetRate: 0.0045,
  imputedAssetThreshold: 5000, // ASSUMED (3.2)
  mixedFamilyTenPercentRate: 0.1,
};

export const DISABILITY_EXPENSE = 'Disability Assistance Expense';
export const OTHER_EXPENSE = 'Other Expense';
export const ASSET_EXCLUSION_TYPE = 10;

const has = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const n = (v) => (has(v) ? Number(v) : 0);

/** Nearest whole dollar, half up (3). The epsilon absorbs float error such as 307.49999999. */
export function round(x) {
  return x < 0 ? -Math.floor(-x + 0.5 + 1e-9) : Math.floor(x + 0.5 + 1e-9);
}
export const roundCents = (x) => round(x * 100) / 100;

/** Child support text: one amount per line. Returns null if any line is not a number. */
export function parsePaymentLines(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const t = line.trim().replace(/^\$/, '').replace(/,/g, '');
    if (t === '') continue;
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    out.push(Number(t));
  }
  return out;
}

function listFrom(rec, arrayKey, prefix, count) {
  if (Array.isArray(rec[arrayKey])) return rec[arrayKey].filter(has).map(Number);
  const out = [];
  for (let i = 1; i <= count; i++) if (has(rec[prefix + i])) out.push(Number(rec[prefix + i]));
  return out;
}

/** 3.1 Annual income for one record. Accepts fixture shape or a stored record. */
export function calcIncome(rec) {
  const r = { method: null, average: null, monthlyAverage: null, overtime: 0 };
  let base = 0;
  const paystubs = listFrom(rec, 'paystubs', 'paystubAmount', 6);
  const payments = Array.isArray(rec.payments) ? rec.payments.map(Number) : parsePaymentLines(rec.childSupportPymt) ?? [];

  if (has(rec.fixedAmount)) {
    r.method = 'fixed';
    base = n(rec.fixedAmount) * n(rec.incomeFrequency) * (1 + n(rec.cola) / 100);
  } else if (has(rec.rate) || has(rec.hours)) {
    r.method = 'hourly';
    base = n(rec.rate) * n(rec.hours) * n(rec.hourlyFrequency);
  } else if (paystubs.length) {
    r.method = 'paystubs';
    const avg = paystubs.reduce((a, b) => a + b, 0) / paystubs.length;
    r.average = roundCents(avg);
    r.paystubs = paystubs;
    base = avg * n(rec.paystubFrequency);
  } else if (payments.length && n(rec.childSupportMonths) > 0) {
    r.method = 'childSupport';
    const monthly = payments.reduce((a, b) => a + b, 0) / n(rec.childSupportMonths);
    r.monthlyAverage = roundCents(monthly);
    r.payments = payments;
    base = monthly * 12;
  }
  if (has(rec.overTimeRate) || has(rec.overTimeHours)) {
    r.overtime = n(rec.overTimeRate) * n(rec.overTimeHours) * n(rec.overTimeFrequency);
  }
  r.annual = round(base + r.overtime);
  r.excluded = Boolean(rec.excluded);
  r.counted = r.excluded ? 0 : r.annual;
  return r;
}

/** 3.2 Asset income for the whole household. */
export function calcAssets(assets, { mtw = false } = {}) {
  const warnings = [];
  const totalValue = assets.reduce((a, x) => a + n(x.assetValue), 0);
  const actual = round(assets.reduce((a, x) => a + n(x.annualAmount), 0));
  const imputedAmount = round(totalValue * POLICY.imputedAssetRate);
  let counted = actual;
  let imputed = false;

  if (assets.some((x) => Number(x.assetType) === ASSET_EXCLUSION_TYPE)) {
    warnings.push('An "Asset Exclusion" asset is entered. Its effect in the source tool is unknown; it is counted here like any other asset.');
  }
  if (mtw) {
    if (totalValue > POLICY.imputedAssetThreshold) {
      warnings.push('MTW: imputed asset income is not applied. Only one MTW case was observed ($6,000 asset, $0 counted); any MTW threshold is unknown.');
    }
  } else if (totalValue > POLICY.imputedAssetThreshold && imputedAmount > actual) {
    counted = imputedAmount;
    imputed = true;
  }
  if (!mtw && totalValue > 1000 && totalValue < 6000) {
    warnings.push(`Total assets are $${totalValue.toLocaleString('en-US')}. The imputation threshold is assumed to be $5,000; the source was only observed at $1,000 (actual) and $6,000 (imputed).`);
  }
  return { totalValue, actual, imputedAmount, counted, imputed, warnings };
}

/** Annualized total for one expense record (3.4). */
export function calcExpense(rec) {
  let payments = rec.payments;
  if (!Array.isArray(payments)) {
    payments = [];
    for (let i = 1; i <= 10; i++) {
      if (has(rec['paymentAmount' + i])) payments.push({ amount: rec['paymentAmount' + i], frequency: rec['paymentFrequency' + i] ?? 1 });
    }
  }
  const annual = round(payments.reduce((a, p) => a + n(p.amount) * n(p.frequency ?? 1), 0));
  return { type: rec.type ?? rec.deductionType, payments, annual };
}

/** 3.4 Deductions and adjusted income. `expenses` should be newest first (display order). */
export function calcDeductions(input) {
  const warnings = [];
  const lines = [];
  const gross = n(input.grossAnnual);
  const elderly = Boolean(input.elderlyHousehold);
  const disabled = Boolean(input.disabledHousehold);

  if (elderly || disabled) {
    let label = 'Elderly/Disabled Household Deduction';
    if (elderly && !disabled) label = 'Elderly Household Deduction';
    if (disabled && !elderly) {
      label = 'Disabled Household Deduction';
      warnings.push('Only "Disabled Household" is checked. The $400 deduction is applied, but the source tool\'s label for this case was not observed.');
    }
    lines.push({ kind: 'global', label, amount: POLICY.householdDeduction });
  }
  const perPerson = [
    ['numDisabledAdult', 'Disabled Adult Deduction'],
    ['numAdultFullTimeStudent', 'Adult Full-Time Student Deduction'],
    ['numDependent', 'Dependent Deduction'],
  ];
  for (const [key, label] of perPerson) {
    if (n(input[key]) > 0) lines.push({ kind: 'global', label, amount: n(input[key]) * POLICY.perPersonDeduction });
  }

  const expenses = (input.expenses ?? []).map((e) => ({ ...calcExpense(e), id: e.id, record: e }));
  const disabilityTotal = expenses.filter((e) => e.type === DISABILITY_EXPENSE).reduce((a, e) => a + e.annual, 0);
  if (disabilityTotal > 0) {
    let adjustment = round(gross * POLICY.medicalAdjustmentRate);
    if (adjustment > disabilityTotal) {
      adjustment = disabilityTotal;
      warnings.push('3% of gross income exceeds the disability assistance expense, so the net disability deduction is held at $0. This cap is assumed, not observed in the source tool.');
    }
    lines.push({ kind: 'adjustment', label: 'Medical/Disability Adjustment', amount: -adjustment });
  }
  for (const e of expenses) lines.push({ kind: 'expense', label: e.type, amount: e.annual, id: e.id, record: e.record, payments: e.payments });
  if (expenses.some((e) => e.type === OTHER_EXPENSE)) {
    warnings.push('"Other Expense" is deducted in full. Whether the source tool ever caps it (for example childcare against earned income) is unknown.');
  }

  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  let adjustedAnnual = gross - subtotal;
  if (adjustedAnnual < 0) {
    adjustedAnnual = 0;
    warnings.push('Deductions exceed gross income. Adjusted income is floored at $0 (assumed).');
  }
  return { lines, subtotal, adjustedAnnual, adjustedMonthly: round(adjustedAnnual / 12), warnings };
}

/** 3.5 to 3.7 Rent calculation. */
export function calcRent(i) {
  const warnings = [];
  const adjustedMonthly = round(n(i.adjustedAnnual) / 12);
  const contractRent = n(i.contractRent);
  const mixed = Boolean(i.mixedFamily);
  const basis = has(i.voucherSize) && has(i.bedroomSize) && Number(i.voucherSize) < Number(i.bedroomSize) ? 'Voucher Size' : 'Bedroom Size';

  let utilityAllowance = n(i.utilityAllowance);
  let utilityNote = `Based on ${basis}`;
  if (has(i.utilityOverride)) {
    utilityAllowance = n(i.utilityOverride);
    utilityNote = `UA Override: ${i.uaOverrideNote ?? ''}`.trim();
  }

  let paymentStandard = n(i.paymentStandard);
  let paymentStandardNote = `Based on ${basis} (SAFMR)`;
  if (has(i.paymentStandardOverride)) {
    paymentStandard = n(i.paymentStandardOverride);
    paymentStandardNote = `PS Override: ${i.psOverrideNote ?? ''}`.trim();
  } else if (!has(i.paymentStandard)) {
    paymentStandardNote = 'Payment Standard could not be retrieved.';
  }

  const grossRent = contractRent + utilityAllowance;

  let ttp = round(POLICY.ttpRate * adjustedMonthly);
  let ttpNote = '30% of Adj Inc';
  if (has(i.grossAnnual)) {
    const tenPct = round(POLICY.grossIncomeFloorRate * round(n(i.grossAnnual) / 12));
    if (tenPct > ttp && tenPct > POLICY.minimumRent) {
      ttp = tenPct;
      ttpNote = '10% of Gross Inc';
      warnings.push('TTP is set by 10% of gross monthly income. This HUD floor is assumed; it was never observed binding in the source tool.');
    }
  }
  if (ttp < POLICY.minimumRent) {
    ttp = POLICY.minimumRent;
    ttpNote = 'Minimum Rent applied';
  }

  const tenPercentMethod = mixed && Boolean(i.mix10percent) && !i.not10percent;
  if (tenPercentMethod) {
    const add = round(POLICY.mixedFamilyTenPercentRate * ttp);
    ttpNote = `${ttpNote} ($${ttp}) + Mixed Family 10% ($${add})`;
    ttp += add;
  }

  const unproratedHAP = Math.max(0, Math.min(grossRent, paymentStandard) - ttp);
  let totalHAP = unproratedHAP;
  let prorationPct = null;
  let hapNote = '';
  if (mixed && !tenPercentMethod) {
    const e = n(i.numEligible);
    if (!has(i.numIneligible)) {
      hapNote = "Proration couldn't be calculated. Please enter # of ineligible hh members.";
    } else if (!has(i.numEligible) || e + n(i.numIneligible) <= 0) {
      hapNote = "Proration couldn't be calculated. Please enter # of eligible hh members.";
    } else {
      const proration = e / (e + n(i.numIneligible));
      totalHAP = round(unproratedHAP * proration);
      prorationPct = round(proration * 100);
      hapNote = `Proration = ${prorationPct}%`;
    }
  }

  const familyShare = grossRent - totalHAP;
  const hapToOwner = Math.min(totalHAP, contractRent);
  const rentBurdenPct = adjustedMonthly > 0 ? round((familyShare / adjustedMonthly) * 100) : null;

  return {
    adjustedMonthly, basis, contractRent,
    utilityAllowance, utilityNote, grossRent,
    paymentStandard, paymentStandardNote,
    ttp, ttpNote,
    familyShare, rentBurdenPct,
    familyShareNote: rentBurdenPct === null ? 'Rent Burden' : `Rent Burden = ${rentBurdenPct}%`,
    maxInitialRentBurden: round(POLICY.maxInitialBurdenRate * adjustedMonthly),
    unproratedHAP, totalHAP, prorationPct, hapNote,
    hapToOwner, uap: totalHAP - hapToOwner, tenantRentToOwner: contractRent - hapToOwner,
    mixed, tenPercentMethod, warnings,
  };
}

/**
 * Whole worksheet. `ws` = { client, incomes, assets, expenses (newest first), unit,
 * utilityLines: [{label, amount|null}], paymentStandard: number|null }.
 */
export function calcWorksheet(ws) {
  const client = ws.client ?? {};
  const warnings = [];

  const incomes = (ws.incomes ?? []).map((rec) => ({ record: rec, ...calcIncome(rec) }));
  // UNKNOWN (3.1): rounded or unrounded sum. Rounded is used so the column adds up on screen.
  const incomeSubtotal = incomes.reduce((a, r) => a + r.counted, 0);
  const incomeNotes = [];
  if (client.forceEIE) incomeNotes.push('Earned Income Exclusion Forced');
  if (client.noEIE) incomeNotes.push('No Earned Income Exclusion Applied');
  if (client.forceEIE) warnings.push('"Force Earned Income Exclusion" is checked, but the exclusion rules are unknown and no exclusion is calculated.');

  const assets = calcAssets(ws.assets ?? [], { mtw: Boolean(client.mtw) });
  const grossAnnual = incomeSubtotal + assets.counted;
  const grossMonthly = round(grossAnnual / 12);

  const deductions = calcDeductions({ ...client, grossAnnual, expenses: ws.expenses ?? [] });

  const unit = ws.unit ?? null;
  const utilityLines = ws.utilityLines ?? [];
  const missingUtilities = utilityLines.filter((u) => u.amount === null || u.amount === undefined);
  if (unit && missingUtilities.length && !has(unit.utilityOverride)) {
    warnings.push(`No utility allowance found in the loaded schedule for: ${missingUtilities.map((u) => u.label).join(', ')}. These are counted as $0.`);
  }
  const rent = calcRent({
    adjustedAnnual: deductions.adjustedAnnual,
    grossAnnual,
    contractRent: unit?.contractRent,
    bedroomSize: unit?.bedroomSize,
    voucherSize: unit?.voucherSize,
    utilityAllowance: utilityLines.reduce((a, u) => a + n(u.amount), 0),
    utilityOverride: unit?.utilityOverride,
    uaOverrideNote: unit?.uaOverrideNote,
    paymentStandard: ws.paymentStandard,
    paymentStandardOverride: unit?.paymentStandardOverride,
    psOverrideNote: unit?.psOverrideNote,
    mixedFamily: client.mixedFamily,
    numEligible: client.numEligible,
    numIneligible: client.numIneligible,
    not10percent: client.not10percent,
    mix10percent: client.mix10percent,
  });

  if (client.subsidyType && client.subsidyType !== 'Tenant Based') {
    warnings.push(`Subsidy type is "${client.subsidyType}". Only Tenant Based was observed in the source tool; any differences are unknown and not applied.`);
  }
  if (client.mtw) warnings.push('MTW is checked. Only the asset income effect was observed; other MTW rules are unknown and not applied.');

  warnings.push(...assets.warnings, ...deductions.warnings, ...rent.warnings);
  return { incomes, incomeSubtotal, incomeNotes, assets, grossAnnual, grossMonthly, deductions, utilityLines, rent, warnings };
}
