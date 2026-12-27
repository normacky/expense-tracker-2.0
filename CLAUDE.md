# CLAUDE.md — Buckets (expense-tracker-2.0)

Notes for any AI session working in this repo. `README.md` explains the app,
the money rules and the folders. Read it first. `AGENTS.md` has Expo's own
notes on tooling.

## Who this is for

The owner is a **coding beginner** and uses this project to learn.

- Use plain words and short sentences, in chat and in code comments.
- Every file starts with a note saying what it does and why. Keep that up.
- Prefer boring, readable code. One new idea at a time.
- After a change, say how to run it and how to check it by hand.
- This repo may be public. Never commit keys, passwords or personal details.

## What was decided (do not change without asking the owner)

- A real app for **Android and iPhone**. No web version as a product. (The web
  build is only used as a test harness by AI sessions.)
- **Built from zero.** The older repo `expense-tracker` is for ideas only.
- Two-way carry-over, per bucket. Left to assign must not also drop.
- Joint accounts count in full.
- Investments: only the money moved in counts in the budget. The value shows
  under net worth. The app does NOT fetch prices. On 27 Dec 2026 the owner
  chose to open a broker's report himself whenever he has one: see "Broker
  reports" below.
- Data on the phone for now (SQLite). No server yet.
- The owner said "not yet" to a build that installs without Expo Go
  (26 Dec 2026). Do not add one unless he asks.
- Split bills: **the whole bill leaves the bucket at first. A payback goes
  back into the bucket it came from.** Left to assign does not move. The
  owner's words (27 Dec 2026): "include the full cost and then reinstate it
  only when someone has paid". An earlier build took the others' shares out
  of Left to assign instead. That was a misreading, so do not go back to it.
  Money the owner owes a person works like a card. He was not asked about
  that side.
- Labels are **Mine and Ours only**. The owner had Theirs removed (27 Dec
  2026). A bill that is all for someone else is a split with "They owe all".
  Old Theirs entries read Mine and are never turned into a debt.

## Other currencies (added 27 Dec 2026)

The owner's words: "Currency cannot be tweaked in ynab on a per-transaction
basis in order to accommodate overseas spending."

- `amountCents` is ALWAYS the home (S$) amount. Every sum uses it and nothing
  else. `foreignCurrency` and `foreignCents` are an optional pair kept beside
  it. `foreignCents` is in the currency's smallest unit (whole yen for JPY).
- **The S$ cost is never guessed in secret.** It comes from the first of
  these that is there: the S$ cost typed, a rate typed, the entry's own rate
  from before its amount was changed, that day's rate looked up online, the
  rate of the last entry in that currency. It is shown before Save, with
  where the rate came from. With none of these, Save is refused.
- **Convert with `convertToHome` only.** It uses BigInt, so large amounts stay
  exact. Never multiply by a decimal rate.
- **The rate is not stored.** It is the two amounts of an entry.
- **The app looks up the day's rate from Frankfurter** (frankfurter.dev).
  The owner said yes to this on 27 Dec 2026 ("Yes, add it"). He was told it
  needs no account and would not get his amounts. Keep to that:
  - `src/online/rates.ts` is the ONLY file that goes online. `rateRequestUrl`
    builds the address: two currency codes and a date. A test pins that.
    Never add the amount, the payee or anything about the user to it.
  - What comes back is checked by `readRateAnswer`: right currencies, a date
    not after the one asked for and not more than 10 days before, a plain
    number above zero. Anything else counts as no rate.
  - **What is typed always wins**, and the lookup is not even asked for once
    a cost or a rate is typed, or when a saved entry is opened.
  - **It must never get in the way.** No internet means no rate, quietly, and
    the screen works as before. Nothing may move under a finger when a slow
    answer arrives: the hint line under the boxes has a fixed height.
  - No other outside service has his yes. Ask before adding one.
- Only currencies with 0 or 2 digits after the dot are in `CURRENCIES`.
  Adding one with 3 needs the number pad, `parseMinor` and the tests changed.
- A transfer is always in S$. `tidyTxn` clears the pair on a transfer.
- No table change was needed. The two columns were in step 1 of `MIGRATIONS`.

## Net worth over time (added 27 Dec 2026)

The owner's words: "be able to reflect month-on-month, day-on-day changes to
the portfolio asset value". He holds US shares, Singapore shares, funds and
crypto.

- **The one new stored fact is a `Valuation`:** what an investment account
  was worth at the end of a day, in S$ cents. Table `valuations`, step 4 of
  `MIGRATIONS`. One per account per day. A second one for the same day
  replaces the first.
- **`src/engine/worth.ts` is the ONLY place net worth is worked out.**
  `moneySummary` in `budget.ts` no longer has it. Nothing about net worth is
  stored: `worthOn(ledger, date)` runs the same sums with only the facts up
  to that day. Do not add a snapshot table.
- **What an investment is worth on a day:** the last value typed on or
  before that day, plus money moved in on LATER days, less money moved out.
  With no value typed, it is the starting amount plus the moves. Money moved
  on the same day as a value is taken to be inside it.
- **Today counts everything entered**, even an entry dated after today, so
  the net worth screen equals the Accounts screen. See `pointOn`.
- **A value never touches the budget.** `booksGapCents` does not read
  valuations. There is a test that typing a value leaves `moneySummary` alone.
- **An investment account closes when it is WORTH nothing**, not when its
  balance is zero (`checkCloseAccount`). A value cannot be removed from a
  closed account (`checkRemoveValuation`).
- **Prices are not fetched. No price service has the owner's yes.** A value
  is typed, or read from a report he opens (next section). What was found on
  27 Dec 2026: US shares and crypto have free sources, most needing a free
  account and a key. Singapore shares have no free source that is clearly
  allowed. Singapore funds have none with a public door at all. Do not add a
  price service, a key, or a broker link without asking him. Anything added
  should WRITE valuations as facts. `worth.ts` should not need to change.
- Not built: a list of holdings (how many shares of what), and values in
  another currency. A value is typed in S$.

## Broker reports (added 27 Dec 2026)

The owner was offered a daily report fetched from IBKR. His words: "instead
of daily report, how about just a report whenever the user can provide".

- **A file he opens, nothing fetched.** No IBKR code, token or sign-in is
  stored or asked for. Do not add one without asking him.
- **`src/engine/broker-report.ts` reads an IBKR Activity statement in CSV
  form.** It takes three things: the last day of `Statement / Period`, the
  `Account Information / Base Currency`, and the `Total` line of `Net Asset
  Value` under the column named `Current Total`. Columns are found by the
  names in the section's own Header line, never by position.
- **It only reads.** The value screen (`app/value/[accountId].tsx`) shows
  what was found and fills in the amount box. `saveValuation` does the
  writing after he taps Save. No table changed.
- **The value is for the report's own day.** While a report is in use the
  day arrows are off. The card says how old the report is, and warns past 7
  days. A report dated after today, or before the account's start day, is
  turned down. An old report must never pass as today's value.
- **The report must agree with itself.** `Change in NAV / Ending Value`
  must equal the total, to the cent. If the lines above the total do not add
  up to it (one cent a line allowed, as IBKR rounds each), the screen does
  not claim they do. With no ending value either, the file is turned down.
- **Numbers are kept exact** (`exactNumber`, BigInt), then rounded once to
  the cent. Never `parseFloat`.
- **Another currency:** the S$ value comes from that day's rate
  (`useDayRate`, the Frankfurter lookup he already agreed to, same two
  codes and a date) through `convertToHome`. It is shown with its source.
  What he types wins, and the lookup stops once he types. No rate means he
  types the S$ value. The hint line has a fixed height so Save never moves.
- **A new file clears the last report**, even when the new one fails.
- **The copy of the file the phone makes for the app is deleted after
  reading.** A statement holds his name, account number and holdings. None
  of that is used by the app or kept. (The delete was not run on a phone.)
- **IBKR does not publish this file's layout.** The reader follows the
  layout as commonly seen. **It was never run on a real IBKR file.** If a
  real one fails, ask him for the section names and header lines only,
  never the file, and add a made-up sample with that shape to the tests.
- Tests use made-up reports only ("Sample Person", account "U0000000").
- Not built: other brokers, the PDF form, statements not in English, a file
  holding several accounts, a list of holdings.

## PDF statements (added 27 Dec 2026)

The owner agreed to PDFs in the statement check on 27 Dec 2026.

- **Two kinds of file, one path for money.** `pdfToRows` in
  `engine/pdf-table.ts` turns a PDF's text into the same rows a CSV has. From
  there on it is `readStatement` and `matchStatement`, unchanged.
- **A PDF can be silently incomplete. A CSV cannot.** So every PDF goes
  through `linesAddUp`: the lines must equal the change in the balances the
  statement prints, with a tolerance of ZERO. No balances printed means
  `'no-balances'`, never `'adds-up'`. The screen always shows the verdict.
- **Never mix two accounts.** One PDF often holds several. A balance brought
  forward that differs from where the last lines left off starts a new
  account. `pdfToRows` returns one account at a time and says how many there
  are. The screen asks which.
- **Infer only what the file proves.** `provenPlusMeans` skips the "money in
  or out?" question only when the lines add up one way and not the other. The
  year of "05 DEC" comes from the period the statement prints (`periodEnd`),
  else from today. An amount in another currency ("JPY 3,200.00") is text.
- **PDF.js is a copy in `vendor/pdfjs`, version 3.11.174.** Do not swap it
  for the npm package: newer versions do not bundle, and the package pulls in
  a native add-on. `vendor/pdfjs/README.md` has the reasons and the file
  fingerprints. **`isEvalSupported: false` in `src/pdf/extract-text.ts` must
  stay.** It closes a known hole in that version.
- **PDF.js only runs inside `components/pdf-reader.tsx`**, an Expo DOM
  component (`'use dom'`): a hidden web view. Only plain data crosses in and
  out. What comes back is checked by `checkPages` before use. The reader
  never draws a page and never fetches anything.
- `metro.config.js` tells the bundler that six computer-only tools PDF.js
  names are empty. Without that the app does not build at all.
- The tests open real PDF files (`src/pdf/__tests__/fixtures`), made by
  three different programs. **All made up.** A new layout that fails needs a
  new made-up sample that copies its shape, never the real file.
- **Not checked on a real phone** when this was written. The web view page
  was run by itself in a desktop browser, in its built form and in the form
  Expo Go loads. If PDFs fail on a phone, look at the hidden web view first:
  its size (`styles.hidden` in `statement.tsx`) and the 90 second wait.
- Not built: PDFs locked with a password, and scanned PDFs (those need OCR).

## Receipt photos (added 27 Dec 2026)

The owner's words: "Ability to extract details from photos of receipts or
invoices taken".

- **Read on the phone, for free, in Expo Go.** The reader is Tesseract.js
  7.0.0, a copy in `vendor/tesseract`. The owner was NOT asked to pick a paid
  service, and none is built in. No photo leaves the phone.
- **What was checked on 27 Dec 2026, so nobody has to check again:** Expo Go
  has nothing that returns the text of a picture. The phone's own readers
  (Google ML Kit on Android, Apple Vision on iPhone) are free and better,
  but need the installed app, and the owner said "not yet" to that. Paid
  services (Google, Amazon, Microsoft, or an AI model) cost well under a
  cent a receipt, but need an account, a key, a small server to keep the key
  off the phone, and the photo sent away. **Ask him before adding any.**
- **The reader must never go online.** By default Tesseract.js downloads its
  worker, its core and its language file from a public server. Here all
  three are in `vendor/tesseract/embedded` as JSON and handed over from
  memory. `workerPrelude` in `src/ocr/read-photo.ts` replaces the worker's
  two ways of loading things, so only the two made-up names are served and
  everything else is refused. **Those lines must stay.** Tests pin them.
- **The reader only runs inside `components/receipt-reader.tsx`**, an Expo
  DOM component (`'use dom'`), like the PDF reader. Only plain data crosses.
  What comes back is checked by `checkPhotoText` before use.
- **`src/engine/receipt.ts` picks out the shop, the date and the total.** It
  only reads. Its rules:
  - Money is a number with exactly two digits after the dot. A misread like
    "12.560" is not money.
  - **A total is only taken from a line that names it.** Never the biggest
    number: on a cash receipt that is the note handed over.
  - Two named totals that differ, or none, means the screen asks (`choices`).
  - A date that reads two ways (03/04/2026) means the screen asks
    (`otherDate`). A date after today is dropped.
  - Another currency only counts when it is written next to the amount.
- **Reading never saves.** The screen (`app/receipt.tsx`) hands what was read
  to the Add screen through the address, like a bank alert does. Add checks
  every value again. The photo is not stored anywhere.
- **A new photo clears the last reading**, even when the new one fails. An
  old receipt's numbers must never sit under a new photo's message.
- **Three quirks of Tesseract.js 7.0.0**, each handled in `readPhoto`:
  handing it the language file as data fails, so the file is served through
  the replaced `fetch`; a failed start never finishes, so `errorHandler`
  ends the wait; and the core's name must end in "js".
- The vendor files have fingerprints in `vendor/tesseract/README.md`, and
  `src/ocr/__tests__/vendor.test.ts` checks them on every run. To update the
  reader, run `vendor/tesseract/make-embedded.mjs` and change both.
- **`expo-image-picker` was added for this** (camera and photo library). It
  is part of Expo Go. It is the only new package. Anyone updating a copy of
  the app must run `npm install` once.
- Tests use the reader's real output for **made-up** receipt photos, typed
  into the tests as text. No real receipt goes in the repo.
- **Not checked on a real phone** when this was written, and not on a real
  receipt. The reader's page was run by itself in a desktop browser, in its
  built form and in the form Expo Go loads. **The camera path was never
  run.** If reading fails on a phone, look at the hidden web view first: its
  size (`styles.hidden` in `receipt.tsx`), the 120 second wait, and how much
  memory the 8 MB reader page needs on an older phone.
- Not built: handwriting, other alphabets, the items on a receipt, keeping
  the photo, a photo turned on its side.

## Rules that protect the money (non-negotiable)

- **Whole cents everywhere.** Read typed amounts with `parseCents` (it works
  on the text). Never `parseFloat(x) * 100`.
- **Dates come from the phone's clock**, as local `YYYY-MM-DD` text. See `dates.ts`.
- **Derived numbers are never stored.** Balances, carry-over and Left to
  assign are worked out in `src/engine/budget.ts` from the stored facts.
- **Every money rule has a test.** Change a rule, change its test in the same
  commit. `booksGapCents` must stay 0.
- **What people owe is worked out by `tabMoves` in `budget.ts`.** It walks
  every bill and payback in date order, per person. A payback pays off the
  oldest bill first and returns to that bill's bucket. One person's tab is
  never set against another's. Nothing about it is stored.
- **All writes go through `src/store/store.tsx`**, which checks them with
  `src/engine/rules.ts` first. Screens never touch the database.
- **Changing tables:** add a new step to `MIGRATIONS` in `src/db/schema.ts`.
  Never edit a step that has shipped.
- **Removing is an operation, not a flag.** A bucket's money goes back to
  Left to assign before it is hidden. An account must be empty before it is closed.
- **A removed bucket stays removed.** The store refuses to save or assign to
  one. Removing twice must change nothing (there is a test for it).
- **No entry before an account's start day.** The opening balance already
  includes those days. `checkTxn` refuses it and says why.
- **Reading never saves.** `alerts.ts`, `statement.ts` and `receipt.ts` only read. What
  they find goes to the Add screen as a suggestion. The tested save path does
  the writing, after the owner taps Save.
- **A file cannot always say what it means.** A date such as 03/04/2026 and
  a single Amount column can each be read two ways. The statement code says
  "unclear" and the screen asks. Never guess.
- **Statement matches are one to one**, and a ticked entry keeps the date of
  the line it matched (`statementDate`), so it can never match another line.
- **No real statements, bank messages or account details in the repo.** Tests
  use made-up samples only.

## Two traps already hit once

- **"Today" comes from the store, never from `todayLocal()` inside a screen.**
  The store refreshes `today` when the app comes back to the front and once a
  minute. A screen that works it out itself can show yesterday after midnight.
- **The React Compiler is off** (`app.json`). It cached "today" inside screens
  that stayed open. Do not turn it back on without re-testing that.

## The Add screen must fit on one phone screen

A tall Android phone (1080 x 2520 pixels) shows about 411 x 872 points of app.
On 27 Dec 2026 he thought split bills had been removed, because **Split with**
sat hidden behind the number pad with nothing to show the screen scrolled.

- The number pad closes once an amount is in and the form is touched, or on
  **Done**. With it closed, everything down to **Whose spending** and **Save**
  must be in view with no scrolling. Check at 411 x 872 and at 360 x 760 after
  any change to `add.tsx`.
- **Nothing may move under a finger.** The line under the amount has a fixed
  height for that reason. Closing the pad must not shift the buttons.
- **Split with comes before Whose spending.** Splitting changes money. The
  label does not.
- A row of buttons (`ChipRow`) takes `selectedIndex` and slides the selected
  one into view. Pass it wherever one button in the row is selected.
- Past places (`pastPayees` in `payees.ts`) are read from the entries, never
  stored. A tapped place only sets the bucket if none is picked yet.

## Smaller things worth knowing

- **No regex lookbehind** (`(?<=` or `(?<!`). Phones run the code on an engine
  called Hermes, and no session has been able to test it there. Capture the
  character in front instead.
- **Anything in a link is untrusted.** The Add screen can be opened with
  values in the address. Each is checked, and a repeated name arrives as a
  list, which is ignored.
- A person is saved in the `accounts` table as kind `cash` with `person = 1`.
  `repo.ts` turns that into kind `person`. See step 2 in `schema.ts` for why.
- The `whose` column still allows the old word `theirs`. Step 3 rewrote the
  rows and `repo.ts` reads any stray one as `mine`. The app never writes it.
- The round grey gear floating over the top right corner in Expo Go is Expo
  Go's own tools button, not part of this app. Keep buttons out from under it.

## Before saying a change works

```
npm test
npm run typecheck
npx expo export --platform android --output-dir /tmp/export-android
```

The last line builds the code a phone runs. It catches things the type check
and a browser both miss, such as a web-only style in a shared component.
Never quiet a type error with `as any`.

## Expo version

The project is on **Expo SDK 58**, because that is what Expo Go from the app
stores opens today. Store Expo Go supports one SDK at a time and is due to
move to SDK 59 in early January 2027. Check before upgrading. In SDK 58,
`Tabs` comes from `expo-router/js-tabs`.
