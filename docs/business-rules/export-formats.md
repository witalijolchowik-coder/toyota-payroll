# Export formats — Block 12

This document defines the first export foundation for `Rozliczenie miesięczne`.
The application still does not calculate ZUS, PIT, taxes, net salary or full
accounting payroll.

## Source examples analysed

The June 2026 reference files were treated as target-format examples:

- Toyota Excel report: one worksheet named `Arkusz1`.
- SOZ CSV for foreign workers.
- SOZ CSV for Polish workers.

Observed format details:

- Toyota Excel uses a single combined worker list.
- Toyota Excel starts with employee identity columns, days `1`–`31`,
  `Suma godzin`, and `RNS`.
- SOZ CSV uses UTF-8 with BOM.
- SOZ CSV uses semicolon (`;`) as delimiter.
- SOZ CSV has 138 columns and PL/foreign files share the same column order.
- SOZ CSV decimal values use Polish decimal comma where needed.

## Products

### Toyota Excel

Toyota receives one combined Excel-compatible file for all Toyota workers.
Toyota does not need the internal SOZ split between Polish and foreign workers.

The export maps available monthly-settlement draft values:

- employee name;
- department;
- employment dates;
- day-by-day visible hours;
- total worked hours;
- niedoczas;
- paid overtime;
- overtime used as `odróbka za niedoczas`;
- L4, vacation and other absence hours;
- currently supported additions and deductions.

Unsupported Toyota-specific columns are left blank or omitted until their
business meaning is specified.

The current implementation generates an Excel-compatible XML spreadsheet with
`.xls` extension. This avoids introducing a heavy spreadsheet dependency before
the final Toyota template is locked. A future block may switch to `.xlsx`
template-based generation if Toyota requires exact workbook styling.

### SOZ CSV

SOZ requires two separate CSV files:

- PL workers;
- foreign workers.

Both files preserve the same 138-column structure. Unsupported fields are left
blank or `0` where the example template uses `0`.

Worker split rule:

- passport / foreign document present → foreign SOZ CSV;
- PESEL present and no passport / foreign document → Polish SOZ CSV;
- insufficient identity data → warning, do not silently assign the worker.

Block 12 adds optional Employee identity fields needed for honest SOZ split:

- `pesel`;
- `passport_number`;
- `foreign_document_number`.

They are optional and backward-compatible for older employee documents. If they
are missing, the SOZ export shows readiness warnings and does not silently
assign the employee to PL or foreign CSV.

## SOZ accompanying note

SOZ CSV has no separate column for `odróbka za niedoczas`.

Worked overtime hours allocated to cover private time are credited once in
`Godziny zwykłe` in the combined Toyota workbook and both SOZ CSV files. Only
the remaining payable overtime is shown in `Godziny 50` and `Godziny 100`.
Night allowance is counted independently from actual night work; the
allocation does not add ordinary hours for NI or compensatory time off.

For November 2026 only, the approved SOZ control reference for Bartłomiej
Zborowski and Illia Troian is 160 h in `Czas nominalny`. Their
`Harmonogram - nominał pracownika` remains calculated from the applicable
calendar (92 h and 152 h in the verified November schedules, respectively).

When overtime is used to cover `niedoczas` / `czas prywatny`, the system must
generate an accompanying note. The coordinator must not be expected to write it
manually.

The note lists affected employees and shows:

- TETA;
- total overtime hours placed in SOZ CSV;
- overtime hours to be paid;
- overtime hours used to cover `niedoczas` / `czas prywatny`;
- split by 50% and 100%.

If there are no such cases, the note says:

`Brak odróbek za niedoczas.`

## Review readiness

Exports respect the monthly review workflow:

- unchecked employee-month records produce warnings;
- unresolved issues produce warnings;
- missing identity data produces warnings;
- unsupported template columns/components produce warnings;
- warnings are visible but do not hard-block export in this block.

The export foundation does not close payroll months and does not create
immutable snapshots.

## Mapping summary

### Toyota

| Export field                           | Source                           |
| -------------------------------------- | -------------------------------- |
| `Nazwisko`, `Imię`                     | Employee register                |
| `dział`                                | Department dictionary            |
| `Data zatrudnienia`, `Data zwolnienia` | Employee employment dates        |
| Daily columns `1`–`31`                 | Visible settlement grid values   |
| `Suma godzin`                          | Monthly draft worked hours       |
| `RNS` / `Niedoczas`                    | Monthly draft niedoczas          |
| Overtime paid / odróbka                | Monthly draft work-time balance  |
| L4 / Urlop / Inne nieobecności         | Monthly draft absence groups     |
| Additions and deductions               | Current monthly draft components |

### SOZ

| SOZ field                           | Source                                     |
| ----------------------------------- | ------------------------------------------ |
| `Nazwisko`, `Imię`                  | Employee register                          |
| `Paszport / PESEL`                  | Employee PESEL/passport identity data      |
| `Rok`, `Miesiąc`                    | Selected payroll month                     |
| `Godziny zwykłe`                    | Monthly draft normal work hours            |
| `Godziny 50`, `Godziny 100`         | Monthly draft total overtime buckets       |
| `Harmonogram - nominał pracownika`  | Individual employee nominal hours          |
| `Czas nominalny`                    | Common month nominal hours                 |
| NN / NI / UW / L4 columns           | Current absence and work-time draft values |
| Transport, frequency bonus, laundry | Current monthly draft components           |
| `Kaucja` / `Kaucja - Zwrot`         | Deposit withholding / proven return        |
| `Dodatek za mieszkanie`             | Full-month own-housing allowance           |
| `Premia za UDT`                     | Full-month UDT entitlement                 |
| `Premia świąteczna (...)`           | Confirmed holiday-work bonus               |

The SOZ contract remains exactly 138 columns. Transport maps as `Netto`, while
laundry, own housing, UDT and holiday work map as `Brutto`. Deposit withholding
and return map as `Netto`. UDT, holiday work and manual increases preserve
their separate origin; when more components exist than the two available
additional client-premium slots, export readiness reports
`unsupported-columns` instead of silently merging or dropping a component.

## Known limitations

- Toyota `.xlsx` exact styling is not implemented; current output is
  Excel-compatible `.xls` XML.
- SOZ imports can contain many project-wide columns not yet supported by Toyota
  Payroll; unsupported columns remain blank or `0`.
- Existing employees may not yet have PESEL/passport values filled in.
- No ZUS, PIT, tax, net salary, payslip, closing or automatic sending is
  implemented in this block.

## Future import note: NA0

Employee import is not part of Block 12.

For future import work:

- `NA0` is a temporary/code name for new Toyota projects;
- actual departments are `PU / pianki` and `Headliner / podsufitki`;
- `NA0` must not be automatically mapped to PU or Headliner.
