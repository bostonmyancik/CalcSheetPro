# Rent Calculator Rebuild: Specification

Source system: EOHLC Rent Calculator ("RentWorksheet"), a server-rendered Grails app with no client-side JavaScript. All calculation happens on the server.
Captured: 2026-12-17, by entering test data on two fake client records and recording what the server returned.

How to read this document:

- **CONFIRMED** means the behaviour was observed directly and is backed by a case in `rent-calculator-fixtures.json`.
- **ASSUMED** means it is inferred from HUD rules or from the screen, and was not tested.
- **UNKNOWN** means it was not determined. Do not guess; ask the program staff.

The visual design may change freely. Field names, option lists, calculations and rounding must match.

---

## 1. Screens and navigation

Top navigation on every page: Enter Client, Client List, Update User Info, Return to Main Client Page, Logout.
Page header format: `EOHLC Rent Calculator - RCAP - <page name>`.

| Screen | Purpose |
|---|---|
| Client view (main client page) | Read-only summary of everything plus the full calculation. Links to every edit form. Footer: "Last updated by: <user display name>". |
| Client add/edit ("File Details") | Client-level fields. |
| Income add/edit | One income record. |
| Asset add/edit | One asset record. |
| Global deductions | One set of household-level deduction inputs per client. |
| Deduction (expense) add/edit | One expense record. |
| Unit information ("Unit Information & Fees") | One unit record per client. |
| Client list | Paged table (25 per page) with filters. |
| User info | Display name, username, password. |

Client view also has a **Duplicate Client** button (clones the client; behaviour of the clone not tested).
Income, asset and expense rows each have Edit and Delete links. Global deduction rows have Edit only (it opens the global deductions form).

Client list columns: Client Id, Last Name, First Name, File Action, Date Entered, Effective Date of Action, Notes, Correction, Staff.
Client list filters: staff (dropdown), effective month, effective year, last name, first name, client ID.

---

## 2. Data model

### 2.1 Client

| Field | Type | Notes |
|---|---|---|
| clientId | text | Free text, agency's own identifier (e.g. "RCP TESTING 002"). |
| firstName, lastName | text | |
| fileAction | enum | 1 New Admission, 2 Regular Recertification, 3 Interim Recertification, 4 Move |
| dateEntered | date | Displayed MM-DD-YYYY. |
| effectiveDate | date | "Effective Date of Action". Displayed MM-DD-YYYY. |
| mtw | bool | |
| subsidyType | enum (stored as text) | Tenant Based, Project Based, Mod Rehab, Enhanced, VASH, SNO Mass, Exit Voucher |
| noEIE | bool | "Do Not Apply Earned Income Exclusion" |
| forceEIE | bool | "Force Earned Income Exclusion". Helper text: "*Only check if voucher was issued prior to 9/23/2024" |
| mixedFamily | bool | |
| numEligible, numIneligible | integer | "# Eligible Members", "# Ineligible Members" |
| not10percent | bool | "Do not apply 10% calculation - Use standard proration" |
| mix10percent | bool | "Apply 10% calculation - Do not use standard proration". Helper text: "Check only if cert processed prior to rule change" |
| correction | bool | |
| notes | text | |
| lastUpdatedBy | user | Shown on client view. |

### 2.2 Income (many per client)

| Field | Type | Notes |
|---|---|---|
| householdMember | integer | "HH Member Number" |
| incomeType | enum | See list below. |
| notes | text | |
| excluded | bool | "Excluded Income?" |
| fixedAmount | decimal | Fixed-amount method. |
| incomeFrequency | enum | 1 Annual, 12 Monthly, 52 Weekly, 26 Bi-Weekly, 24 Semi-Monthly, 4 Quarterly |
| cola | decimal (percent) | e.g. 2.5 |
| rate, hours | decimal | Hourly method: dollars/hour, hours per period. |
| hourlyFrequency | enum | 12 Monthly, 52 Weekly, 26 Bi-Weekly, 24 Semi-Monthly (no Annual or Quarterly) |
| paystubFrequency | enum | Same four options as hourlyFrequency. |
| paystubAmount1..6 | decimal | Up to six paystubs. |
| overTimeRate, overTimeHours | decimal | |
| overTimeFrequency | enum | Same four options as hourlyFrequency. |
| childSupportMonths | integer | "Number of Months" |
| childSupportPymt | text | One amount per line. |

Income types (id, label):

1 B - Own Business; 2 C - Child Support; 3 E - Medical Reimbursement; 4 F - Federal Wage; 5 G - General Assistance; 6 HA - PHA Wage; 7 I - Indian Trust/Per Capita; 8 M - Military Pay; 9 N - Other NonWage Source; 10 P - Pension; 11 S - SSI; 12 SS - Social Security; 13 T - TANF; 14 U - Unemployment Benefits; 15 W - Other Wage; 16 W - Zero Income; 17 W - Student Wages; 18 X - MTW Income; 19 N - Safe Harbor

The frequency option value is the number of periods per year and is used directly as the multiplier.

### 2.3 Asset (many per client)

| Field | Type | Notes |
|---|---|---|
| householdMember | integer | |
| assetType | enum | 1 Interest Checking, 2 Interest Savings, 3 Stocks/Bonds, 4 Property, 5 Trusts, 6 Credit Union, 7 Whole Life Insurance, 8 IRA/Keough, 9 Other Assets, 10 Asset Exclusion |
| assetValue | decimal | "Asset Value after Disposition Cost" |
| annualAmount | decimal | "Actual Asset Income (Annual)" |
| notes | text | |

### 2.4 Global deductions (one per client)

| Field | Type | Label |
|---|---|---|
| disabledHousehold | bool | Disabled Household |
| elderlyHousehold | bool | Elderly Household |
| numDisabledAdult | integer, default 0 | Number of Disabled Adults (other than HOH, spouse or co-head) |
| numAdultFullTimeStudent | integer, default 0 | Number of Adult Full-Time Students (other than HOH, spouse or co-head) |
| numDependent | integer, default 0 | Number of Minor Dependents |
| lookingForWork | bool | Looking for work or enrolled in school/job training |

### 2.5 Expense deduction (many per client)

| Field | Type | Notes |
|---|---|---|
| householdMember | integer | |
| deductionType | enum (stored as text) | "Disability Assistance Expense", "Other Expense" |
| paymentAmount1..10 | decimal | Up to ten payments. |
| paymentFrequency1..10 | enum | 1 Annual (default), 12 Monthly, 52 Weekly, 26 Bi-Weekly, 24 Semi-Monthly, 4 Quarterly |
| notes | text | |

### 2.6 Unit (one per client)

| Field | Type | Notes |
|---|---|---|
| zipCode | enum | About 635 Massachusetts zip codes, 01001 through 02791. (The source dropdown lists each zip twice; that is a bug, do not copy it.) |
| unitType | enum | 9 High Rise, 15 Row House/Town House/Garden, 21 Duplex/2-3 Family, 26 Single Family, 30 Mobile Home, 51 Older Home Converted (Semi-Detached), 52 Older Multi Family (Low Rise) |
| bedroomSize | enum | -1 SRO, 0, 1, 2, 3, 4, 5, 6, 7 |
| voucherSize | enum | Same values as bedroomSize. |
| contractRent | decimal | Monthly. |
| paymentStandardOverride | decimal | Optional. |
| psOverrideNote | text | |
| utilityOverride | decimal | Optional. Form note: "This will override all utilities listed below." |
| uaOverrideNote | text | |
| utilities | set | See below. |

Utilities (id, label, fuel choice):

| id | Utility | Fuel options |
|---|---|---|
| 1 | Heating | Natural Gas, Bottle Gas, Electric, Oil |
| 2 | Cooking | Natural Gas, Bottle Gas, Electric |
| 3 | Water Heating | Natural Gas, Bottle Gas, Oil, Electric |
| 4 | Electric | none |
| 5 | Water | none |
| 6 | Sewer | none |
| 8 | Range | none |
| 10 | Refrigerator | none |
| 12 | Air Conditioning | none |

Fuel ids: 1 Natural Gas, 2 Oil, 3 Bottle Gas, 4 Electric.

### 2.7 User

displayName, userName, password. Clients are attributed to staff (list filter and "Last updated by").

---

## 3. Calculations

All displayed dollar amounts are whole dollars. Rounding is to the nearest dollar, half up (CONFIRMED: 30% of 1,025 = 307.5 displayed as $308).

### 3.1 Annual income per record (CONFIRMED)

A record uses whichever entry method is filled in.

| Method | Formula |
|---|---|
| Fixed amount | `fixedAmount × incomeFrequency × (1 + cola/100)` |
| Hourly | `rate × hours × hourlyFrequency` |
| Overtime (adds to the same record) | `overTimeRate × overTimeHours × overTimeFrequency` |
| Paystubs | `average(non-empty paystubs) × paystubFrequency` |
| Child support | `sum(payments) ÷ childSupportMonths × 12` |

Each record's annual amount is rounded to whole dollars for display (23,404.42 shows as $23,404; 908.50 shows as $909).

Excluded records (`excluded = true`) are listed with the prefix "Excluded income;" and their amount, but contribute $0 to the subtotal.

UNKNOWN: whether income type changes the calculation for any type (Zero Income, Student Wages, MTW Income, Safe Harbor, Medical Reimbursement were not tested). The types tested (Other Wage, Federal Wage, Social Security, Child Support, TANF, Other NonWage) behaved identically apart from the label.

UNKNOWN: whether totals are summed from rounded or unrounded record amounts.

### 3.2 Asset income (CONFIRMED, threshold partly)

- Total asset value $1,000 with actual income $10: counted $10 (actual).
- Total asset value $6,000 with actual income $0: counted $27, labelled "Used Imputed Asset Income".
- Total asset value $60,000 with actual income $100: counted $270, labelled "Used Imputed Asset Income".

So the imputed rate is **0.45%** of asset value, and imputed income is used above a threshold that lies between $1,000 and $6,000.

ASSUMED: the threshold is $5,000 on total assets, and the rule is "if total assets exceed $5,000, use the greater of total actual income and 0.45% of total value". This matches the pre-HOTMA HUD rule and all three observations, but the exact threshold and the greater-of comparison were not isolated.

UNKNOWN: effect of the "Asset Exclusion" asset type.

When MTW is checked on the client, asset income was $0 for a $6,000 asset (CONFIRMED). UNKNOWN: MTW threshold, if any.

### 3.3 Gross income (CONFIRMED)

```
totalGrossAnnual  = income subtotal + asset income subtotal
totalGrossMonthly = round(totalGrossAnnual / 12)
```

### 3.4 Deductions (CONFIRMED)

| Deduction | Annual amount | Display label |
|---|---|---|
| Elderly household, disabled household, or both | $400, once | "Elderly Household Deduction" (elderly only) or "Elderly/Disabled Household Deduction" (both checked) |
| Each disabled adult | $480 | "Disabled Adult Deduction" |
| Each adult full-time student | $480 | "Adult Full-Time Student Deduction" |
| Each minor dependent | $480 | "Dependent Deduction" |
| Disability Assistance Expense | annualized total of its payments | "Disability Assistance Expense" |
| Medical/Disability Adjustment | minus 3% of total gross annual income | "Medical/Disability Adjustment" (shown as a negative line) |
| Other Expense | annualized total of its payments, in full | "Other Expense" |

Expense annual amount = `sum(paymentAmountN × paymentFrequencyN)`.

The $400 and $480 amounts are the pre-HOTMA HUD figures. Match the source tool, not the current regulation text, unless program staff say otherwise.

UNKNOWN:
- Label when only "Disabled Household" is checked.
- Whether the 3% adjustment is capped at the disability expense total (expected: the net cannot go below zero) and whether it applies when there is no disability expense.
- Whether "Other Expense" is ever reduced or capped (for example a childcare cap tied to earned income).
- What `lookingForWork` does. It had no visible effect with the data tested.

```
totalAdjustedAnnual  = totalGrossAnnual − deduction subtotal
totalAdjustedMonthly = round(totalAdjustedAnnual / 12)
```

ASSUMED: adjusted income cannot go below zero.

Display order of deduction rows on the client view: household deduction, disabled adult, full-time student, dependent, medical/disability adjustment, then expense records (newest first).

### 3.5 Utility allowance and payment standard (CONFIRMED behaviour, tables not captured)

```
effectiveSize = min(bedroomSize, voucherSize)
```

Both lookups use `effectiveSize`. The result page says "Based on Bedroom Size" when the bedroom size is used and "Based on Voucher Size" when the voucher size is smaller. For the payment standard the note has the suffix " (SAFMR)".

- **Utility allowance** = sum of the allowance for each checked utility, looked up by unit type, effective size and fuel. Each line is shown, e.g. "Heating - Natural Gas $132".
- **Payment standard** = lookup by zip code and effective size (Small Area FMR based).
- If `utilityOverride` is set, the total utility allowance is the override and the note reads "UA Override: <note>". The individual utility lines still display.
- If `paymentStandardOverride` is set, it replaces the lookup and the note reads "PS Override: <note>".
- With no unit entered: utility allowance $0, payment standard $0 with the note "Payment Standard could not be retrieved."

**The lookup tables are not in this document.** They must be loaded from EOHLC's published payment standard and utility allowance schedules, and they change at least yearly, so store them with effective dates. UNKNOWN: which date (effective date of action or date entered) selects the table version.

Known data points for validating the loaded tables (effective dates 01-31-2027 and 02-28-2027):

| Lookup | Key | Value |
|---|---|---|
| Payment standard | zip 01570, 2 bedroom | $1,650 |
| Payment standard | zip 01570, 1 bedroom | $1,287 |
| Utility allowance | Older Multi Family (Low Rise), 2 bedroom, Heating, Natural Gas | $132 |
| Utility allowance | Older Multi Family (Low Rise), 2 bedroom, Electric | $129 |
| Utility allowance | Older Multi Family (Low Rise), 1 bedroom, Heating, Natural Gas | $99 |
| Utility allowance | Older Multi Family (Low Rise), 1 bedroom, Electric | $96 |

### 3.6 Rent calculation, standard household (CONFIRMED)

```
grossRent      = contractRent + utilityAllowance
minimumRent    = 50
ttp            = max(round(0.30 × adjustedMonthly), minimumRent)
maxInitialRentBurden = round(0.40 × adjustedMonthly)
totalHAP       = max(0, min(grossRent, paymentStandard) − ttp)
familyShare    = grossRent − totalHAP
hapToOwner     = min(totalHAP, contractRent)
uap            = totalHAP − hapToOwner
tenantRentToOwner = contractRent − hapToOwner
rentBurdenPct  = round(familyShare ÷ adjustedMonthly × 100)
```

TTP note text: "30% of Adj Inc" or "Minimum Rent applied".
Family share note text: "Rent Burden = NN%". In one case where gross rent was below the payment standard the note was blank; with zero income the note read "Rent Burden" with no number.

ASSUMED: TTP also has the HUD floor of 10% of gross monthly income. Not tested, because no test had deductions large enough to make it bind.

UNKNOWN: whether 30% and 40% are taken from the rounded or unrounded monthly figure. Every case observed gives the same answer either way.

UNKNOWN: any differences by subsidy type (only Tenant Based was tested) or by file action.

### 3.7 Mixed family (CONFIRMED)

When `mixedFamily` is true the result labels change to "Mixed Family Total Family Share", "Prorated Total HAP", "Prorated HAP to Owner", "Mixed Family UAP", "Mixed Family Tenant Rent to Owner".

**Standard proration** (default, and when `not10percent` is checked):

```
proration      = numEligible ÷ (numEligible + numIneligible)
proratedHAP    = round(totalHAP × proration)
familyShare    = grossRent − proratedHAP
hapToOwner, uap, tenantRentToOwner as in 3.6 using proratedHAP
```

Note text beside prorated HAP: "Proration = NN%". If `numIneligible` is blank: "Proration couldn't be calculated. Please enter # of ineligible hh members." and HAP is not prorated.

**10% calculation** (when `mix10percent` is checked):

```
ttp      = ttpStandard + round(0.10 × ttpStandard)
totalHAP = min(grossRent, paymentStandard) − ttp      (no proration)
```

TTP note text: "30% of Adj Inc ($1041) + Mixed Family 10% ($104)".

UNKNOWN: whether the default switches between the two methods by effective date ("rule change"). With an effective date of 01-31-2027 the default was standard proration.

### 3.8 Earned income exclusion flags

`forceEIE` adds the note "Earned Income Exclusion Forced" under the income subtotal; `noEIE` adds "No Earned Income Exclusion Applied". Neither changed any number for a single "W - Other Wage" record (CONFIRMED). UNKNOWN: what the exclusion is and when it applies.

---

## 4. Display formats on the client view

Income detail line: `<notes>; <method detail>`

- Fixed: `$1,000.00, Monthly; COLA=2.5%`
- Hourly: `$20.00 per 40.0 hours, Weekly`
- Overtime suffix: `; $30.00 per 5.0 hours, Bi-Weekly Overtime`
- Paystubs: `$900.00,$1,000.50,$800.00, Bi-Weekly paystubs (avg:$900.17)`
- Child support: `$145.00, $175.50, $133.75 over 6 Months (avg:$75.71/month)`
- Excluded: prefix `Excluded income; `

Asset detail line: `<notes>; Value:$6,000.00;Inc:$10.00` (the Inc part is omitted when actual income is 0).
Expense detail line: `<notes>; $100.0, Weekly; $50.0, Quarterly;`

Totals blocks show Annual and Monthly columns for "Total Gross Income" and "Total Adjusted Income".

---

## 5. Known defects in the source (do not reproduce)

1. Entering child support payments on one line separated by spaces (instead of one per line) appears to save a record that makes the client view return "An error has occurred" permanently. Likely cause, not retested. Validate this field and reject anything that is not one number per line.
2. Zip code dropdown lists every zip twice.
3. No server-side validation was seen on numeric fields in general. Add it.
4. Delete links are plain GET links.

---

## 6. Open items for program staff

1. Payment standard and utility allowance schedules, and which date selects the version.
2. Asset imputation threshold and whether the $400 / $480 / 0.45% figures are still current policy.
3. MTW rules beyond asset income.
4. Earned income exclusion rules.
5. Meaning of "Looking for work or enrolled in school/job training".
6. Subsidy type differences (Project Based, Mod Rehab, Enhanced, VASH, SNO Mass, Exit Voucher).
7. Mixed family rule change date.
8. Whether existing client records need to be migrated.
9. Sign-off: run the rebuilt calculator side by side with the source on real recertifications before the source goes away.
