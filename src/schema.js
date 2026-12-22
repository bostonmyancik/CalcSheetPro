// Field definitions (spec section 2). Each list drives the database columns,
// the form, and server-side validation, so a field is defined once.
import { parsePaymentLines } from './calc.js';

export const FREQ_ALL = [[1, 'Annual'], [12, 'Monthly'], [52, 'Weekly'], [26, 'Bi-Weekly'], [24, 'Semi-Monthly'], [4, 'Quarterly']];
export const FREQ_PAY = [[12, 'Monthly'], [52, 'Weekly'], [26, 'Bi-Weekly'], [24, 'Semi-Monthly']];
export const FILE_ACTIONS = [[1, 'New Admission'], [2, 'Regular Recertification'], [3, 'Interim Recertification'], [4, 'Move']];
export const SUBSIDY_TYPES = ['Tenant Based', 'Project Based', 'Mod Rehab', 'Enhanced', 'VASH', 'SNO Mass', 'Exit Voucher'].map((s) => [s, s]);
export const INCOME_TYPES = [
  [1, 'B - Own Business'], [2, 'C - Child Support'], [3, 'E - Medical Reimbursement'], [4, 'F - Federal Wage'],
  [5, 'G - General Assistance'], [6, 'HA - PHA Wage'], [7, 'I - Indian Trust/Per Capita'], [8, 'M - Military Pay'],
  [9, 'N - Other NonWage Source'], [10, 'P - Pension'], [11, 'S - SSI'], [12, 'SS - Social Security'], [13, 'T - TANF'],
  [14, 'U - Unemployment Benefits'], [15, 'W - Other Wage'], [16, 'W - Zero Income'], [17, 'W - Student Wages'],
  [18, 'X - MTW Income'], [19, 'N - Safe Harbor'],
];
export const ASSET_TYPES = [
  [1, 'Interest Checking'], [2, 'Interest Savings'], [3, 'Stocks/Bonds'], [4, 'Property'], [5, 'Trusts'],
  [6, 'Credit Union'], [7, 'Whole Life Insurance'], [8, 'IRA/Keough'], [9, 'Other Assets'], [10, 'Asset Exclusion'],
];
export const DEDUCTION_TYPES = ['Disability Assistance Expense', 'Other Expense'].map((s) => [s, s]);
export const UNIT_TYPES = [
  [9, 'High Rise'], [15, 'Row House/Town House/Garden'], [21, 'Duplex/2-3 Family'], [26, 'Single Family'],
  [30, 'Mobile Home'], [51, 'Older Home Converted (Semi-Detached)'], [52, 'Older Multi Family (Low Rise)'],
];
export const BEDROOM_SIZES = [[-1, 'SRO'], ...[0, 1, 2, 3, 4, 5, 6, 7].map((b) => [b, String(b)])];
// Fuel 5 (Heat Pump) and utility 7 (Trash) are not in the source tool: they were added
// (2026-12-22) because the utility allowance schedule has lines for them. Their ids are ours.
export const FUELS = { 1: 'Natural Gas', 2: 'Oil', 3: 'Bottle Gas', 4: 'Electric', 5: 'Heat Pump' };
export const UTILITIES = [
  { id: 1, label: 'Heating', fuels: [1, 3, 4, 5, 2] },
  { id: 2, label: 'Cooking', fuels: [1, 3, 4] },
  { id: 3, label: 'Water Heating', fuels: [1, 3, 2, 4, 5] },
  { id: 4, label: 'Electric', fuels: [] },
  { id: 5, label: 'Water', fuels: [] },
  { id: 6, label: 'Sewer', fuels: [] },
  { id: 7, label: 'Trash', fuels: [] },
  { id: 8, label: 'Range', fuels: [] },
  { id: 10, label: 'Refrigerator', fuels: [] },
  { id: 12, label: 'Air Conditioning', fuels: [] },
];

export const optionLabel = (options, value) => options.find(([v]) => String(v) === String(value))?.[1] ?? '';
const range = (count) => Array.from({ length: count }, (_, i) => i + 1);

export const CLIENT_FIELDS = [
  { name: 'clientId', label: 'Client Id', type: 'text', required: true },
  { name: 'firstName', label: 'First Name', type: 'text' },
  { name: 'lastName', label: 'Last Name', type: 'text' },
  { name: 'fileAction', label: 'File Action', type: 'enum', options: FILE_ACTIONS },
  { name: 'dateEntered', label: 'Date Entered', type: 'date' },
  { name: 'effectiveDate', label: 'Effective Date of Action', type: 'date' },
  { name: 'subsidyType', label: 'Subsidy Type', type: 'enum', options: SUBSIDY_TYPES },
  { name: 'mtw', label: 'MTW', type: 'bool', group: 'Program flags' },
  { name: 'correction', label: 'Correction', type: 'bool', group: 'Program flags' },
  { name: 'noEIE', label: 'Do Not Apply Earned Income Exclusion', type: 'bool', group: 'Program flags' },
  { name: 'forceEIE', label: 'Force Earned Income Exclusion', type: 'bool', group: 'Program flags', help: '*Only check if voucher was issued prior to 9/23/2024' },
  { name: 'mixedFamily', label: 'Mixed Family', type: 'bool', group: 'Mixed family' },
  { name: 'numEligible', label: '# Eligible Members', type: 'int', group: 'Mixed family' },
  { name: 'numIneligible', label: '# Ineligible Members', type: 'int', group: 'Mixed family' },
  { name: 'not10percent', label: 'Do not apply 10% calculation - Use standard proration', type: 'bool', group: 'Mixed family' },
  { name: 'mix10percent', label: 'Apply 10% calculation - Do not use standard proration', type: 'bool', group: 'Mixed family', help: 'Check only if cert processed prior to rule change' },
  { name: 'notes', label: 'Notes', type: 'textarea', group: 'Notes' },
];

export const DEDUCTION_FIELDS = [
  { name: 'disabledHousehold', label: 'Disabled Household', type: 'bool' },
  { name: 'elderlyHousehold', label: 'Elderly Household', type: 'bool' },
  { name: 'numDisabledAdult', label: 'Number of Disabled Adults (other than HOH, spouse or co-head)', type: 'int', default: 0 },
  { name: 'numAdultFullTimeStudent', label: 'Number of Adult Full-Time Students (other than HOH, spouse or co-head)', type: 'int', default: 0 },
  { name: 'numDependent', label: 'Number of Minor Dependents', type: 'int', default: 0 },
  { name: 'lookingForWork', label: 'Looking for work or enrolled in school/job training', type: 'bool' },
];

export const INCOME_FIELDS = [
  { name: 'householdMember', label: 'HH Member Number', type: 'int' },
  { name: 'incomeType', label: 'Income Type', type: 'enum', options: INCOME_TYPES, required: true },
  { name: 'excluded', label: 'Excluded Income?', type: 'bool' },
  { name: 'notes', label: 'Notes', type: 'text' },
  { name: 'fixedAmount', label: 'Amount', type: 'money', group: 'Fixed amount' },
  { name: 'incomeFrequency', label: 'Frequency', type: 'enum', options: FREQ_ALL, group: 'Fixed amount' },
  { name: 'cola', label: 'COLA (%)', type: 'decimal', group: 'Fixed amount' },
  { name: 'rate', label: 'Rate ($ per hour)', type: 'money', group: 'Hourly' },
  { name: 'hours', label: 'Hours per period', type: 'decimal', group: 'Hourly' },
  { name: 'hourlyFrequency', label: 'Frequency', type: 'enum', options: FREQ_PAY, group: 'Hourly' },
  { name: 'overTimeRate', label: 'Overtime rate ($ per hour)', type: 'money', group: 'Overtime (adds to this record)' },
  { name: 'overTimeHours', label: 'Overtime hours per period', type: 'decimal', group: 'Overtime (adds to this record)' },
  { name: 'overTimeFrequency', label: 'Frequency', type: 'enum', options: FREQ_PAY, group: 'Overtime (adds to this record)' },
  { name: 'paystubFrequency', label: 'Frequency', type: 'enum', options: FREQ_PAY, group: 'Paystubs' },
  ...range(6).map((i) => ({ name: `paystubAmount${i}`, label: `Paystub ${i}`, type: 'money', group: 'Paystubs' })),
  { name: 'childSupportMonths', label: 'Number of Months', type: 'int', group: 'Child support' },
  { name: 'childSupportPymt', label: 'Payments', type: 'textarea', group: 'Child support', help: 'One amount per line.' },
];

export const ASSET_FIELDS = [
  { name: 'householdMember', label: 'HH Member Number', type: 'int' },
  { name: 'assetType', label: 'Asset Type', type: 'enum', options: ASSET_TYPES, required: true },
  { name: 'assetValue', label: 'Asset Value after Disposition Cost', type: 'money', required: true },
  { name: 'annualAmount', label: 'Actual Asset Income (Annual)', type: 'money' },
  { name: 'notes', label: 'Notes', type: 'text' },
];

export const EXPENSE_FIELDS = [
  { name: 'householdMember', label: 'HH Member Number', type: 'int' },
  { name: 'deductionType', label: 'Deduction Type', type: 'enum', options: DEDUCTION_TYPES, required: true },
  { name: 'notes', label: 'Notes', type: 'text' },
  ...range(10).flatMap((i) => [
    { name: `paymentAmount${i}`, label: `Payment ${i}`, type: 'money', group: 'Payments' },
    { name: `paymentFrequency${i}`, label: `Frequency ${i}`, type: 'enum', options: FREQ_ALL, default: 1, required: true, group: 'Payments' },
  ]),
];

export const UNIT_FIELDS = [
  { name: 'zipCode', label: 'Zip Code', type: 'text', required: true, help: 'Massachusetts zip, 01001 through 02791.' },
  { name: 'unitType', label: 'Unit Type', type: 'enum', options: UNIT_TYPES, required: true },
  { name: 'bedroomSize', label: 'Bedroom Size', type: 'enum', options: BEDROOM_SIZES, required: true },
  { name: 'voucherSize', label: 'Voucher Size', type: 'enum', options: BEDROOM_SIZES, required: true },
  { name: 'contractRent', label: 'Contract Rent (monthly)', type: 'money', required: true },
  { name: 'paymentStandardOverride', label: 'Payment Standard Override', type: 'money', group: 'Overrides' },
  { name: 'psOverrideNote', label: 'PS Override Note', type: 'text', group: 'Overrides' },
  { name: 'utilityOverride', label: 'Utility Allowance Override', type: 'money', group: 'Overrides', help: 'This will override all utilities listed below.' },
  { name: 'uaOverrideNote', label: 'UA Override Note', type: 'text', group: 'Overrides' },
];

export const sqlType = (f) => ({ int: 'INTEGER', bool: 'INTEGER', money: 'REAL', decimal: 'REAL' }[f.type] ?? (f.type === 'enum' && typeof f.options[0][0] === 'number' ? 'INTEGER' : 'TEXT'));

export function defaults(fields) {
  const out = {};
  for (const f of fields) if (f.default !== undefined) out[f.name] = f.default;
  return out;
}

/** Parse and validate a submitted form. Returns typed values plus per-field errors. */
export function parseFields(fields, body) {
  const values = {};
  const errors = {};
  for (const f of fields) {
    const rawValue = String(body[f.name] ?? '').trim();
    const empty = rawValue === '';
    if (f.type === 'bool') { values[f.name] = empty ? 0 : 1; continue; }
    if (empty) {
      values[f.name] = f.type === 'int' && f.default !== undefined ? f.default : null;
      if (f.required) errors[f.name] = 'Required.';
      continue;
    }
    if (f.type === 'int' || f.type === 'money' || f.type === 'decimal') {
      const cleaned = rawValue.replace(/[$,\s]/g, '');
      const ok = f.type === 'int' ? /^\d{1,9}$/.test(cleaned) : /^\d{0,9}(\.\d+)?$/.test(cleaned) && /\d/.test(cleaned);
      if (!ok) errors[f.name] = f.type === 'int' ? 'Enter a whole number, zero or more.' : 'Enter a number, zero or more.';
      else values[f.name] = Number(cleaned);
    } else if (f.type === 'enum') {
      const opt = f.options.find(([v]) => String(v) === rawValue);
      if (!opt) errors[f.name] = 'Choose one of the listed options.';
      else values[f.name] = opt[0];
    } else if (f.type === 'date') {
      const d = new Date(rawValue + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawValue) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== rawValue) errors[f.name] = 'Enter a valid date.';
      else values[f.name] = rawValue;
    } else if (rawValue.length > 4000) {
      errors[f.name] = 'Too long.';
    } else {
      values[f.name] = String(body[f.name]).replace(/\r\n/g, '\n').trim();
    }
  }
  return { values, errors };
}

const filled = (v) => v !== null && v !== undefined && v !== '';

export function validateClient(v, errors) {
  if (v.not10percent && v.mix10percent) errors.mix10percent = 'Choose either standard proration or the 10% calculation, not both.';
  if (v.noEIE && v.forceEIE) errors.forceEIE = 'Cannot both force and suppress the Earned Income Exclusion.';
}

export function validateIncome(v, errors) {
  const methods = {
    fixedAmount: filled(v.fixedAmount),
    rate: filled(v.rate) || filled(v.hours),
    paystubAmount1: range(6).some((i) => filled(v[`paystubAmount${i}`])),
    childSupportPymt: filled(v.childSupportPymt) || filled(v.childSupportMonths),
  };
  const used = Object.keys(methods).filter((k) => methods[k]);
  if (used.length > 1) {
    for (const k of used.slice(1)) errors[k] ??= 'Fill in only one entry method per income record (fixed, hourly, paystubs or child support).';
  }
  if (methods.fixedAmount && !filled(v.incomeFrequency)) errors.incomeFrequency ??= 'Required with a fixed amount.';
  if (methods.rate) {
    for (const k of ['rate', 'hours', 'hourlyFrequency']) if (!filled(v[k])) errors[k] ??= 'Required for hourly income.';
  }
  if (methods.paystubAmount1 && !filled(v.paystubFrequency)) errors.paystubFrequency ??= 'Required with paystubs.';
  const ot = ['overTimeRate', 'overTimeHours', 'overTimeFrequency'];
  if (ot.some((k) => filled(v[k]))) for (const k of ot) if (!filled(v[k])) errors[k] ??= 'Required for overtime.';
  if (methods.childSupportPymt) {
    if (!(v.childSupportMonths > 0)) errors.childSupportMonths ??= 'Enter the number of months (1 or more).';
    const lines = parsePaymentLines(v.childSupportPymt);
    if (lines === null || lines.length === 0) errors.childSupportPymt ??= 'Enter one amount per line, numbers only (for example 145.00).';
  }
}

export function validateExpense(v, errors) {
  if (!range(10).some((i) => filled(v[`paymentAmount${i}`]))) errors.paymentAmount1 ??= 'Enter at least one payment.';
}

export function validateUnit(v, errors) {
  if (filled(v.zipCode) && !(/^\d{5}$/.test(v.zipCode) && v.zipCode >= '01001' && v.zipCode <= '02791')) {
    errors.zipCode ??= 'Enter a 5-digit Massachusetts zip code between 01001 and 02791.';
  }
}

/** Utilities come in as util_<id>=1 and fuel_<id>=<fuelId>. */
export function parseUtilities(body, errors) {
  const out = [];
  for (const u of UTILITIES) {
    if (!body[`util_${u.id}`]) continue;
    let fuel = null;
    if (u.fuels.length) {
      fuel = Number(body[`fuel_${u.id}`]);
      if (!u.fuels.includes(fuel)) { errors[`fuel_${u.id}`] = `Choose a fuel for ${u.label}.`; fuel = null; }
    }
    out.push({ utility: u.id, fuel });
  }
  return out;
}
