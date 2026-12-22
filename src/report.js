// The printable report: the whole calculation for one client, laid out for
// paper. The browser's print window turns it into a PDF ("Save as PDF").
import { POLICY, DISABILITY_EXPENSE, round } from './calc.js';
import { FILE_ACTIONS, INCOME_TYPES, ASSET_TYPES, UNIT_TYPES, BEDROOM_SIZES, optionLabel } from './schema.js';
import { html, usd, usd2, mdY, freq, hours, rentRowsFor } from './views.js';

const pct = (rate) => `${Number((rate * 100).toFixed(4))}%`;
const times = (frequency) => `${frequency} (${freq(frequency)})`;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** How one income record's annual amount was reached, in words and numbers. */
function incomeWorking(row) {
  const r = row.record;
  const parts = [];
  if (row.method === 'fixed') {
    parts.push(`${usd2(r.fixedAmount)} × ${times(r.incomeFrequency)}${r.cola ? ` × ${Number((1 + r.cola / 100).toFixed(6))} (${r.cola}% COLA)` : ''}`);
  } else if (row.method === 'hourly') {
    parts.push(`${usd2(r.rate)} per hour × ${hours(r.hours)} hours × ${times(r.hourlyFrequency)}`);
  } else if (row.method === 'paystubs') {
    parts.push(`Average of ${count(row.paystubs.length, 'paystub', 'paystubs')} (${row.paystubs.map(usd2).join(', ')}) = ${usd2(row.average)} × ${times(r.paystubFrequency)}`);
  } else if (row.method === 'childSupport') {
    parts.push(`Payments of ${row.payments.map(usd2).join(', ')} ÷ ${count(r.childSupportMonths, 'month', 'months')} = ${usd2(row.monthlyAverage)} per month × 12`);
  } else parts.push('No amount entered');
  if (row.overtime) parts.push(`plus overtime ${usd2(r.overTimeRate)} per hour × ${hours(r.overTimeHours)} hours × ${times(r.overTimeFrequency)}`);
  return parts.join(', ');
}

function deductionWorking(line, client, grossAnnual) {
  if (line.kind === 'expense') {
    return [line.record.notes, line.payments.map((p) => `${usd2(p.amount)} × ${times(p.frequency ?? 1)}`).join(' + ')].filter(Boolean).join(': ');
  }
  if (line.kind === 'adjustment') {
    const three = Math.abs(line.amount);
    return `${pct(POLICY.medicalAdjustmentRate)} of gross annual income (${usd(grossAnnual)}), taken off the ${DISABILITY_EXPENSE.toLowerCase()}${three < round(grossAnnual * POLICY.medicalAdjustmentRate) ? '; limited to the expense' : ''}`;
  }
  const per = { 'Disabled Adult Deduction': client.numDisabledAdult, 'Adult Full-Time Student Deduction': client.numAdultFullTimeStudent, 'Dependent Deduction': client.numDependent }[line.label];
  return per ? `${per} × ${usd(POLICY.perPersonDeduction)}` : `${usd(POLICY.householdDeduction)} for the household`;
}

/** The rent calculation as numbered steps, each with its working. */
function rentSteps(ws) {
  const { calc, unit, client: c } = ws;
  const r = calc.rent;
  const rows = rentRowsFor(r, unit);
  const label = (i) => rows[i][0];
  const size = optionLabel(BEDROOM_SIZES, ws.effectiveSize);
  const sizeText = size === 'SRO' ? 'SRO' : `${size} bedroom`;
  const thirty = round(POLICY.ttpRate * r.adjustedMonthly);

  let ua = calc.utilityLines.length ? `${calc.utilityLines.map((u) => `${u.label} ${u.amount === null ? '(not in schedule, $0)' : usd(u.amount)}`).join(' + ')}; ${sizeText}, ${optionLabel(UNIT_TYPES, unit.unitType)}` : 'No tenant-paid utilities';
  if (r.utilityNote.startsWith('UA Override')) ua = r.utilityNote;

  let ps = `Zip ${unit.zipCode}, ${sizeText}. ${r.paymentStandardNote}`;
  if (r.paymentStandardNote.startsWith('PS Override')) ps = r.paymentStandardNote;
  else if (ws.paymentStandard === null) ps = `${r.paymentStandardNote} Zip ${unit.zipCode}, ${sizeText}; counted as $0.`;

  let ttp = `${pct(POLICY.ttpRate)} of adjusted monthly income: ${pct(POLICY.ttpRate)} × ${usd(r.adjustedMonthly)} = ${usd(thirty)}`;
  if (r.ttpNote.startsWith('10% of Gross Inc')) ttp += `. ${pct(POLICY.grossIncomeFloorRate)} of gross monthly income (${usd(calc.grossMonthly)}) is higher, so it is used`;
  if (r.ttpNote.startsWith('Minimum Rent')) ttp += `. Below the minimum rent, so the minimum of ${usd(POLICY.minimumRent)} is used`;
  if (r.tenPercentMethod) ttp += `. Mixed family 10% calculation: ${r.ttpNote}`;

  const lesser = Math.min(r.grossRent, r.paymentStandard);
  let hap = `Lesser of gross rent (${usd(r.grossRent)}) and payment standard (${usd(r.paymentStandard)}) = ${usd(lesser)}, less TTP ${usd(r.ttp)} = ${usd(r.unproratedHAP)}`;
  if (r.prorationPct !== null) hap += `. Prorated: ${c.numEligible} eligible of ${c.numEligible + c.numIneligible} household members (${r.prorationPct}%) = ${usd(r.totalHAP)}`;
  else if (r.hapNote) hap += `. ${r.hapNote}`;

  return [
    [label(0), 'Monthly rent to owner under the lease', r.contractRent],
    [label(1), ua, r.utilityAllowance],
    [label(2), `Contract rent ${usd(r.contractRent)} + utility allowance ${usd(r.utilityAllowance)}`, r.grossRent],
    [label(3), ps, r.paymentStandard],
    [label(4), ttp, r.ttp],
    [label(7), hap, r.totalHAP],
    [label(5), `Gross rent ${usd(r.grossRent)} − total HAP ${usd(r.totalHAP)}${r.rentBurdenPct !== null ? `. Rent burden: ${r.rentBurdenPct}% of adjusted monthly income` : ''}`, r.familyShare],
    [label(6), `${pct(POLICY.maxInitialBurdenRate)} × adjusted monthly income ${usd(r.adjustedMonthly)}`, r.maxInitialRentBurden],
    [label(8), `Lesser of total HAP (${usd(r.totalHAP)}) and contract rent (${usd(r.contractRent)})`, r.hapToOwner],
    [`${label(9)} (utility allowance payment)`, `Total HAP ${usd(r.totalHAP)} − HAP to owner ${usd(r.hapToOwner)}`, r.uap],
    [label(10), `Contract rent ${usd(r.contractRent)} − HAP to owner ${usd(r.hapToOwner)}`, r.tenantRentToOwner, true],
  ];
}

export function reportPage({ ws, user, build, today }) {
  const { client: c, unit, calc } = ws;
  const r = calc.rent;
  const a = calc.assets;
  const name = [c.firstName, c.lastName].filter(Boolean).join(' ');
  const rows = unit ? rentRowsFor(r, unit) : [];
  const household = [
    c.elderlyHousehold && 'Elderly household', c.disabledHousehold && 'Disabled household',
    c.numDisabledAdult > 0 && count(c.numDisabledAdult, 'disabled adult', 'disabled adults'),
    c.numAdultFullTimeStudent > 0 && count(c.numAdultFullTimeStudent, 'adult full-time student', 'adult full-time students'),
    c.numDependent > 0 && count(c.numDependent, 'minor dependent', 'minor dependents'),
    c.lookingForWork && 'Looking for work or in school/job training',
  ].filter(Boolean);
  const flags = [
    c.mtw && 'MTW', c.correction && 'Correction',
    c.mixedFamily && `Mixed family (${c.numEligible ?? '?'} eligible, ${c.numIneligible ?? '?'} ineligible; ${r.tenPercentMethod ? '10% calculation' : 'standard proration'})`,
    ...calc.incomeNotes,
  ].filter(Boolean);
  const fact = (label, value) => html`<div><dt>${label}</dt><dd>${value || '—'}</dd></div>`;
  const section = (number, title, body) => html`<section class="rsec"><h2><span class="rnum">${number}</span>${title}</h2>${body}</section>`;

  let assetWorking = `Total asset value ${usd(a.totalValue)}; actual income ${usd(a.actual)}. `;
  if (a.imputed) assetWorking += `The total is over ${usd(POLICY.imputedAssetThreshold)} and imputed income (${pct(POLICY.imputedAssetRate)} × ${usd(a.totalValue)} = ${usd(a.imputedAmount)}) is higher than actual income, so imputed income is counted.`;
  else if (c.mtw) assetWorking += 'MTW: actual income is counted; no income is imputed.';
  else if (a.totalValue > POLICY.imputedAssetThreshold) assetWorking += `Actual income is at least the imputed amount (${pct(POLICY.imputedAssetRate)} × ${usd(a.totalValue)} = ${usd(a.imputedAmount)}), so actual income is counted.`;
  else assetWorking += `The total is not over ${usd(POLICY.imputedAssetThreshold)}, so actual income is counted.`;

  return {
    title: 'Report', clientId: c.id, report: true,
    docTitle: ['Rent Calculation', c.clientId, c.lastName, c.effectiveDate && mdY(c.effectiveDate)].filter(Boolean).join(' - '),
    footer: [c.clientId, name].filter(Boolean).join(' · '),
    body: html`
    <div class="toolbar">
      <div><strong>Report preview.</strong> <span class="muted">In the print window, choose <em>Save as PDF</em> as the printer to keep a PDF.</span></div>
      <a class="button plain" href="#/clients/${c.id}">Back to client</a>
      <button type="button" class="primary big" data-action="print">Print / Save as PDF</button>
    </div>
    <article class="sheet">
      <header class="rhead">
        <div>
          <p class="eyebrow">EOHLC Rent Calculator · RCAP</p>
          <h1>Rent Calculation Report</h1>
          <p class="rclient">${name || c.clientId}${name && html` <span>Client ID ${c.clientId}</span>`}</p>
        </div>
        <dl class="rmeta">
          ${fact('File action', optionLabel(FILE_ACTIONS, c.fileAction))}
          ${fact('Effective date of action', mdY(c.effectiveDate))}
          ${fact('Date entered', mdY(c.dateEntered))}
          ${fact('Subsidy type', c.subsidyType)}
          ${fact('Prepared by', user)}
          ${fact('Printed', mdY(today))}
        </dl>
      </header>

      ${unit ? html`<section class="hero">
        <div class="tile main"><span>${rows[10][0]}</span><strong>${usd(r.tenantRentToOwner)}</strong><em>per month</em></div>
        <div class="tile"><span>${rows[8][0]}</span><strong>${usd(r.hapToOwner)}</strong><em>per month</em></div>
        <div class="tile"><span>${rows[9][0]}</span><strong>${usd(r.uap)}</strong><em>utility allowance payment</em></div>
        <div class="tile"><span>${rows[5][0]}</span><strong>${usd(r.familyShare)}</strong><em>${r.rentBurdenPct !== null ? `${r.rentBurdenPct}% of adjusted income` : 'per month'}</em></div>
      </section>` : html`<p class="rnote">No unit has been entered for this client, so the rent has not been calculated.</p>`}

      ${calc.warnings.length > 0 && html`<section class="rwarn"><h2>Check before relying on this worksheet</h2>
        <ul>${calc.warnings.map((w) => html`<li>${w}</li>`)}</ul></section>`}

      ${section(1, 'Household', html`<dl class="rfacts">
        ${fact('Household', household.join('; ') || 'No household deductions apply')}
        ${fact('Program', flags.join('; ') || 'No special program flags')}
        ${fact('Staff', c.staffName)}
        ${c.notes && html`<div class="wide"><dt>Notes</dt><dd class="pre">${c.notes}</dd></div>`}
      </dl>`)}

      ${section(2, 'Income', calc.incomes.length === 0 ? html`<p class="rnote">No income entered.</p>` : html`<table>
        <thead><tr><th>HH #</th><th>Type</th><th>How it was worked out</th><th class="num">Annual</th></tr></thead><tbody>
        ${calc.incomes.map((row) => html`<tr><td>${row.record.householdMember}</td>
          <td>${optionLabel(INCOME_TYPES, row.record.incomeType)}${row.record.notes && html`<br><span class="muted">${row.record.notes}</span>`}</td>
          <td>${incomeWorking(row)}</td>
          <td class="num">${row.excluded ? html`<s>${usd(row.annual)}</s><br><span class="muted">excluded</span>` : usd(row.annual)}</td></tr>`)}
        <tr class="total"><td colspan="3">Income subtotal${calc.incomeNotes.map((n) => html` <span class="muted">· ${n}</span>`)}</td><td class="num">${usd(calc.incomeSubtotal)}</td></tr>
        </tbody></table>`)}

      ${section(3, 'Assets', ws.assets.length === 0 ? html`<p class="rnote">No assets entered.</p>` : html`<table>
        <thead><tr><th>HH #</th><th>Type</th><th class="num">Value</th><th class="num">Actual income</th></tr></thead><tbody>
        ${ws.assets.map((x) => html`<tr><td>${x.householdMember}</td>
          <td>${optionLabel(ASSET_TYPES, x.assetType)}${x.notes && html`<br><span class="muted">${x.notes}</span>`}</td>
          <td class="num">${usd2(x.assetValue)}</td><td class="num">${usd2(x.annualAmount)}</td></tr>`)}
        <tr class="total"><td colspan="3">Asset income counted${a.imputed && html` <span class="muted">· imputed</span>`}</td><td class="num">${usd(a.counted)}</td></tr>
        </tbody></table>
        <p class="working">${assetWorking}</p>`)}

      <div class="rsum">
        <div><span>Total gross income</span><em>Income ${usd(calc.incomeSubtotal)} + asset income ${usd(a.counted)}</em></div>
        <div class="amt"><strong>${usd(calc.grossAnnual)}</strong> a year</div><div class="amt"><strong>${usd(calc.grossMonthly)}</strong> a month</div>
      </div>

      ${section(4, 'Deductions', calc.deductions.lines.length === 0 ? html`<p class="rnote">No deductions.</p>` : html`<table>
        <thead><tr><th>Deduction</th><th>How it was worked out</th><th class="num">Annual</th></tr></thead><tbody>
        ${calc.deductions.lines.map((l) => html`<tr><td>${l.label}</td><td>${deductionWorking(l, c, calc.grossAnnual)}</td><td class="num">${usd(l.amount)}</td></tr>`)}
        <tr class="total"><td colspan="2">Deduction subtotal</td><td class="num">${usd(calc.deductions.subtotal)}</td></tr>
        </tbody></table>`)}

      <div class="rsum">
        <div><span>Total adjusted income</span><em>Gross income ${usd(calc.grossAnnual)} − deductions ${usd(calc.deductions.subtotal)}${calc.grossAnnual - calc.deductions.subtotal < 0 ? ' (not less than $0)' : ''}</em></div>
        <div class="amt"><strong>${usd(calc.deductions.adjustedAnnual)}</strong> a year</div><div class="amt"><strong>${usd(calc.deductions.adjustedMonthly)}</strong> a month</div>
      </div>

      ${unit && html`
      ${section(5, 'Unit', html`<dl class="rfacts four">
        ${fact('Zip code', unit.zipCode)}
        ${fact('Unit type', optionLabel(UNIT_TYPES, unit.unitType))}
        ${fact('Bedroom size', optionLabel(BEDROOM_SIZES, unit.bedroomSize))}
        ${fact('Voucher size', optionLabel(BEDROOM_SIZES, unit.voucherSize))}
      </dl>
      <p class="working">Payment standard and utility allowances use the smaller of the bedroom size and the voucher size (${r.basis.toLowerCase()}: ${optionLabel(BEDROOM_SIZES, ws.effectiveSize)}).</p>`)}

      ${section(6, 'Rent calculation', html`<table class="steps">
        <thead><tr><th>Step</th><th>How it was worked out</th><th class="num">Monthly</th></tr></thead><tbody>
        ${rentSteps(ws).map(([label, working, amount, key]) => html`<tr class="${key && 'key'}"><td>${label}</td><td>${working}</td><td class="num">${usd(amount)}</td></tr>`)}
        </tbody></table>`)}`}

      <div class="rend">
      <section class="sign">
        <div><span></span>Prepared by: ${user}</div><div><span></span>Date</div>
        <div><span></span>Reviewed by</div><div><span></span>Date</div>
      </section>
      <footer class="rfoot">Amounts are rounded to the nearest dollar at each step. Produced with the EOHLC Rent Calculator, version ${build.version}${c.lastUpdatedByName && html`; record last updated by ${c.lastUpdatedByName}${c.updatedAt && html` on ${mdY(c.updatedAt.slice(0, 10))}`}`}.</footer>
      </div>
    </article>`,
  };
}
