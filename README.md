# CalcSheetPro

Rebuild of the EOHLC Rent Calculator ("RentWorksheet"). See `rent-calculator-spec.md` for the specification and `rent-calculator-fixtures.json` for the observed input/output pairs the calculation is tested against.

Requires Node 24 or newer. There are no npm dependencies.

## Run it

```bash
npm test
```

```bash
npm run create-user -- jsmith "Jane Smith"
```

```bash
npm start
```

Then open http://127.0.0.1:3000. For local development only, `npm run seed` creates the test login and test client described in `seed/dev-seed.json`.

Settings (environment variables): `PORT` (3000), `HOST` (127.0.0.1), `DB_PATH` (`data/rent.db`), `SCHEDULE_DIR` (`data/`), `COOKIE_SECURE=1` when served over HTTPS.

## Layout

| Path | What it is |
|---|---|
| `src/calc.js` | The calculation module. Pure functions, no I/O. All policy figures are in `POLICY` at the top. |
| `src/schema.js` | Field definitions and option lists. Each drives the database columns, the form and the validation. |
| `src/worksheet.js` | Loads one client and runs the calculation, including the schedule lookups. |
| `src/schedules.js` | Reads the payment standard and utility allowance CSVs. |
| `src/server.js`, `src/views.js`, `src/app.css` | Screens, login, sessions. |
| `data/*.csv` | Payment standard and utility allowance schedules, with effective dates. |
| `test/fixtures.test.js` | Every fixture case as a regression test. |
| `test/app.test.js` | End-to-end test over HTTP. |

## Before this is used on real cases

1. **The schedules are provisional.**
   - **Payment standards** (`data/payment-standards.csv`) are generated from HUD's FY27 Small Area FMR workbook by `scripts/import-safmr.js`: 100% of SAFMR, 635 Massachusetts zips, sizes 0 to 4, with SRO using the 0-bedroom figure. Sizes 5 to 7 are not loaded and show "could not be retrieved" until verified.
   - **These do not reproduce the source tool.** For zip 01570 the source showed $1,650 (2BR) and $1,287 (1BR) on a 01-31-2027 worksheet; FY27 at 100% gives $1,860 and $1,440, and neither the 90% nor the 110% column matches either. Staff need to confirm which percentage EOHLC uses and whether the source was still on FY26 figures.
   - **The effective date is undecided.** The file is loaded as effective 2026-10-01 (the start of federal FY27) only so it can be used; worksheets dated earlier find no payment standard. To change it, re-run the importer with a different `--effective` date and restart.
   - **Utility allowances** (`data/utility-allowances.csv`) still hold only the four values observed in the source tool, under a placeholder date. Anything else shows "not in schedule" and counts as $0.
   - The values observed in the source are kept in `test/schedules/` so the tests still check the lookups against them.
2. **Unconfirmed rules.** Where the spec marks a rule ASSUMED or UNKNOWN and that rule affects a worksheet, the client page shows it in a "Check before relying on this worksheet" box. The choices made are:

   | Spec item | What the rebuild does |
   |---|---|
   | Asset imputation threshold (3.2) | $5,000 on total assets, greater of actual and 0.45%. |
   | MTW asset income (3.2) | Actual income only, never imputed. |
   | "Asset Exclusion" asset type (3.2) | Counted like any other asset. |
   | Totals from rounded or unrounded amounts (3.1) | Rounded per-record amounts, so the column adds up. |
   | 30% and 40% of rounded or unrounded monthly income (3.6) | Rounded. |
   | "Disabled Household" only (3.4) | $400, labelled "Disabled Household Deduction". |
   | 3% medical/disability adjustment (3.4) | Only when there is a disability expense, and capped at that expense. |
   | "Other Expense" (3.4) | Deducted in full, no cap. |
   | Adjusted income (3.4) | Floored at $0. |
   | TTP 10% of gross monthly income floor (3.6) | Applied. |
   | Schedule version (3.5) | Newest row effective on or before the Effective Date of Action. |
   | Mixed family default method (3.7) | Standard proration unless "Apply 10% calculation" is checked. |
   | `lookingForWork`, earned income exclusion, subsidy type, file action | Stored and shown; no effect on the numbers. |

3. **Differences from the source, on purpose.** Deletes are POST with a confirmation page. Numeric fields are validated on the server. Child support payments must be one number per line. An income record may use only one entry method. The two mixed-family method checkboxes cannot both be checked. Zip code is a validated text field (01001 to 02791) rather than a dropdown, because the list of valid zips comes with the payment standard schedule.
4. **Rent Burden note.** The rebuild always shows "Rent Burden = NN%" when income is above zero. The source left it blank in one observed case (gross rent below the payment standard).
5. Open items 1 to 9 in the spec still need answers from program staff, including a side-by-side run against the source on real recertifications.
