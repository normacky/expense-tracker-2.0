# Sample PDFs for the tests

Every file here is **made up**. The banks, names, account numbers and
amounts are invented. No real statement is, or may be, in this repo.

| File | What it is | Made with |
| --- | --- | --- |
| `bank-statement.pdf` | A bank account, two pages. Column names on two lines. Balance brought forward and carried forward. Descriptions that run over several lines. | ReportLab |
| `bank-statement-2.pdf` | A second bank layout. Debit and Credit columns, a running balance, dates such as 01/12/2026. | LibreOffice |
| `card-statement.pdf` | A credit card. One Amount column, "CR" for money in, a summary box above the table, a line in another currency. | A web browser's "save as PDF" |
| `two-accounts.pdf` | One PDF that holds two accounts under the same column names, each with its own balances. | ReportLab |
| `scan-no-text.pdf` | A page with a drawing and no text, like a scanned statement. | ReportLab |
| `locked.pdf` | A PDF that needs a password to open. | ReportLab |

Three different programs made them on purpose. Each one writes a PDF in its
own way, so the reader is tested against more than one.
