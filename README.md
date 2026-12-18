# Local usage viewer

Open **index.html** in a modern browser or serve that single file on a static website. It includes the styles, scripts, icons and Excel support. No build step, database, account, or API key is required.

## Import and explore

1. Select **Account → Upload and manage files**, choose **Choose files** on the empty page, or drop your CSV or Excel exports onto the page. On a phone, tap your name to open Account. Select all files for one line together. The viewer recognizes T-Mobile’s leading “Usage for” and “Total use” rows.
2. The first imported line uses the project's default name, **Andre**, with the number from the file. Use **Account** to choose a line, edit the name or change the billing start day. Use **Pick a billing period** for a period, custom range or **All records**.
3. Select **Usage overview** for totals. Select **Data**, **Calls** or **Messages** for history.
4. Search by number or text. Select the sliders in the search field for filters or **Show all original columns**. Choose a heading to change the sort order. Select a record for its exact source fields, file and row number.
5. **Download** includes all matching records across all pages. Excel preserves the original field values as text. CSV preserves the fields but a spreadsheet program may interpret them as dates, numbers or formulas. For untrusted data, prefer Excel. The overview downloads totals as CSV and includes separate record sheets in Excel.

## How records are handled

- Files stay in this tab. Reload to reset the viewer. Edits to settings and new uploads do not persist. The site does not change the original files.
- The compact table displays timestamps as a short date and clock time, without a time zone conversion. Select a row or show original columns to see the exact timestamp. Downloads also keep the original fields. Sorting initially shows the newest date first. Identical records in the same file are retained. Reimporting a whole identical table is skipped. Overlapping files can count the same event twice.
- The compact table shows key fields. Original column mode and downloads include blank columns, including Charges. The CSV and Excel exports contain the table headers and rows, without the carrier’s introductory metadata.
- Call totals use the duration column. Message totals count records, including picture messages. A data table should have a date column and an amount such as Data Usage (MB), or a data amount with a unit in the value or a Unit column. The summary uses 1,024 MB per GB. Unreadable amounts are excluded from the numerical total and flagged.
- Billing runs from the 7th to the 6th by default. The newest period appears first and earlier periods are grouped by ending year. Monthly carrier exports can include sessions dated just before the 7th. The viewer keeps these rows with their statement when at least 90% of the rows fall in that cycle, the start day is present and no date is more than six days early. Custom dates and filters always use the actual row date. To review a calendar month, select **Pick a billing period** and enter the first and last day under **Custom dates**.
- For complete data exports the viewer uses the carrier’s reported total, since individual values may be rounded. A filtered subset uses the visible amounts across all pages. Some data exports label the date column “undefined”. The viewer recognizes that column without rewriting the header.
- When importing a file without a line number into a single-line session, the viewer uses the active line.
- The viewer is independent of T-Mobile. Links to carrier services and social networks open external sites. There is no sign-in or live account access.

## Source

The website is built from `src/page.html`, `src/styles.css`, `src/records.js`, and `src/app.js`. Run `node build.cjs` to rebuild the empty site after a change. Run `node test/records.cjs` for the local parser tests. The bundled SheetJS Community Edition 0.20.3 library is distributed under the Apache License 2.0 in `vendor/SheetJS-LICENSE.txt`.

Only distribute the empty viewer. Never publish a copy with personal records embedded.
