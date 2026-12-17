// Loads everything for one client and runs the calculation.
import { calcWorksheet } from './calc.js';
import { UTILITIES, FUELS } from './schema.js';

export function loadWorksheet(db, schedules, clientId) {
  const client = db.prepare(`
    SELECT c.*, u.displayName AS lastUpdatedByName, s.displayName AS staffName
    FROM clients c LEFT JOIN users u ON u.id = c.lastUpdatedBy LEFT JOIN users s ON s.id = c.staffId
    WHERE c.id = ?`).get(clientId);
  if (!client) return null;
  const incomes = db.prepare('SELECT * FROM incomes WHERE clientRef = ? ORDER BY id').all(clientId);
  const assets = db.prepare('SELECT * FROM assets WHERE clientRef = ? ORDER BY id').all(clientId);
  const expenses = db.prepare('SELECT * FROM expenses WHERE clientRef = ? ORDER BY id DESC').all(clientId);
  const unit = db.prepare('SELECT * FROM units WHERE clientRef = ?').get(clientId) ?? null;

  let utilityLines = [];
  let paymentStandard = null;
  if (unit) {
    const size = Math.min(unit.bedroomSize, unit.voucherSize); // 3.5 effectiveSize
    const date = client.effectiveDate;
    utilityLines = JSON.parse(unit.utilities).map(({ utility, fuel }) => {
      const def = UTILITIES.find((u) => u.id === utility);
      return {
        label: fuel ? `${def?.label} - ${FUELS[fuel]}` : def?.label,
        amount: schedules.utilityAllowance(unit.unitType, size, utility, fuel, date),
      };
    });
    paymentStandard = schedules.paymentStandard(unit.zipCode, size, date);
  }
  const calc = calcWorksheet({ client, incomes, assets, expenses, unit, utilityLines, paymentStandard });
  return { client, incomes, assets, expenses, unit, calc };
}
