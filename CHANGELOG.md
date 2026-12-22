# Change log

Every release of `rent-calculator.html` gets an entry here, newest first. The
build reads this file: the top entry's version must match `version` in
`package.json`, and the entries are shown inside the tool on its Version page.

Format: a `## <version> - <YYYY-MM-DD>` heading, then one `- ` line per change.
Say plainly when schedule data changed (payment standards, utility allowances)
and what its effective date is.

## 2.0.0 - 2026-12-22

- The tool is now a single HTML file that runs in the browser. There is no server and no database.
- No login. The tool asks who is using it the first time it is opened; that name is recorded on clients and reports.
- Each client is kept in their own file (JSON). There is no client list: you start a new client or open a client's file.
- Changes are saved as you go. In Chrome and Edge every change is written straight to the client's file; in any browser a safety copy is kept and recovered if the window closes before the file is saved.
- New printable report of the whole calculation, which can be saved as a PDF.
- The tool shows its version number and this change log, and writes the version into client files and reports.
- Help link in the top bar for emailing support.
- Schedule data: payment standards are HUD FY27 Small Area FMRs at 100%, 635 Massachusetts zip codes, effective 10-01-2026 (unchanged from version 0.1.0).
- Schedule data: utility allowances are now loaded from the utility allowance breakdown workbook: all seven unit types, sizes 0 to 5 (0 to 4 for Mobile Home), SRO using the 0-bedroom figure, effective 10-01-2026.
- Trash, and Heat Pump as a fuel for heating and water heating, can now be chosen as tenant-paid utilities.
