# Buckets

A budgeting app for Android and iPhone. You give every dollar a job by putting
it into a **bucket** (Groceries, Transport, Fun). Spending draws a bucket down.

It has buckets, accounts, adding entries, and a list of everything that
happened. On top of that it can split a bill with other people, label
spending as mine or ours, fill in an entry from a bank alert, and check your
entries against a bank or card statement. All data is saved on the phone.

## Try it on your phone

You need three things:

- A computer with **Node.js 22.13 or newer**. Type `node -v` in a terminal to see your version.
- The free **Expo Go** app on your phone, from Google Play or the App Store. Update it first if you already have it.
- The phone and the computer on the **same Wi-Fi**.

Then, in a terminal on the computer:

```
git clone https://github.com/normacky/expense-tracker-2.0.git
cd expense-tracker-2.0
npm install
npx expo start
```

A QR code appears in the terminal.

- **Android:** open Expo Go and tap **Scan QR code**. Do not use the phone's camera app.
- **iPhone:** scan the QR code with the Camera app.

The app opens inside Expo Go. On the first screen, tap **"Or look around first
with example data"** to fill it with a made-up household. You can erase it
later under **More**.

To stop, press `Ctrl + C` in the terminal.

### One thing to know about Expo Go

Expo Go only opens apps built with one version of Expo at a time. Today that
is **version 58**, which this app uses. Expo has said the store app moves to
version 59 in early January 2027. After that, this project needs a small
update before Expo Go will open it again.

### Treat what you enter in Expo Go as a test

Expo Go is a quick way to try the app. It is not a safe home for real records.
The data sits inside Expo Go, tied to this copy of the project on your
computer. It can be lost if Expo Go is cleared or reinstalled, if you run the
project from another computer, or if you log in to an Expo account later.
Keep real records for the version you can install by itself (not built yet).

## What it does

| Screen | What it is for |
| --- | --- |
| **Plan** | One month at a time. Shows the money that has no job yet (**Left to assign**) and every bucket with what it has left. Tap a bucket to set money aside for it. |
| **+** | Add an expense, income, or a transfer. An expense can be split with other people and labelled mine or ours. It can be in another currency, for spending abroad. It can be filled in from a photo of a receipt. Places you have typed before show as buttons under **Where?**, so you tap instead of typing. |
| **Activity** | Every entry, newest first. One search box covers every account. This month's own spending shows as Mine and Ours. Tap one to see only those. A green tick marks an entry seen on a statement. |
| **Accounts** | Each account with its balance, and your net worth on top. **See how it changed** shows net worth by day and by month. An investment account shows what it is worth. People you split bills with are listed with what they owe you or you owe them. **Check a statement** is here too. Closed accounts are at the bottom and can be reopened. |
| **More** | Three tools (**Read a bank alert**, **Read a receipt photo**, **Check a statement**), where the data lives, a self-check of the sums, example data, and a way to erase everything. |

## The newer features, one by one

### Split bills and paybacks

1. On **Accounts**, tap **Add a person** and give a name.
2. Tap **+**, enter the whole bill, pick the account and the bucket.
3. Under **Split with**, tap each person. The bill is split evenly. Type over a
   grey amount to set that person's share yourself.
4. If the whole bill is for them and none of it is yours, tap **They owe
   all**. Use this for something you paid for another person, such as your
   partner's medicine.
5. Save. The **whole bill** leaves the bucket for now. Each other share goes
   on that person's tab.

**When someone pays you back,** it is not income. Record it one of two ways:

- On **Accounts**, tap the person, then **[Name] paid me back**. What they
  owe is filled in. Pick the account the money went into and save.
- Or on the **+** screen, tap **Income**, then **Tap here to record a
  payback**.

The money goes back into the bucket the bill came from. If they owe you for
several bills, the oldest one is paid off first.

An example. You pay S$90 for dinner for three:

| What happens | Bank | Eating out bucket | Left to assign |
| --- | --- | --- | --- |
| You pay the bill | down S$90 | down S$90 | no change |
| One friend pays you S$30 | up S$30 | up S$30 | no change |
| The other pays you S$30 | up S$30 | up S$30 | no change |

At the end the bucket is down by S$30, your own share.

Good to know:

- Until they pay, the bucket carries the others' shares. Plan shows a line
  under the bucket: "S$60.00 of it is owed back to you". Accounts lists the
  total as "Owed to you". It still counts in your net worth.
- A big bill can put a bucket **below zero** until the others pay.
- Money **you** owe a person works like a card. It counts against your plan
  straight away, so paying them back changes nothing in the plan.
- Money you hand someone with no bill (a transfer to them) has no bucket. It
  comes out of Left to assign until they pay it back.
- If a bucket was removed before a payback arrives, the money still goes to
  it. It shows again on Plan with a button to send it to Left to assign.
- A tab always starts at zero. There is no way yet to enter an old debt.

### Mine or ours

Each spending entry has a label: **Mine** is just for you, **Ours** is
shared, like the household. If you do not pick one, a joint account means
ours and any other account means mine. The label never changes a bucket or a
balance. On a split bill, only your own share is counted.

There used to be a third label, Theirs. It was removed. For something you
paid for another person, split the bill and tap **They owe all**. A gift you
do not want paid back is simply Mine.

### Entries from bank alerts

On the **+** screen, tap **Fill in from a bank alert**. (It is also under
**More**.) Paste the text of a payment alert. The
app reads the amount, the shop, the date and the card, and opens the Add
screen with them filled in. **You** check it and save it. Nothing is saved
before that. The text is not sent anywhere and not kept.

What works where:

- **Pasting an alert works on Android and iPhone, in Expo Go, today.**
- **The app reading alerts by itself is not built.** On Android it is
  possible, but only in an app installed by itself, not in Expo Go. On iPhone
  it is not possible: Apple gives an app no way to read your texts or another
  app's alerts.
- The app can be opened by a link with the details in it, such as
  `buckets://add?amount=12.50&payee=Kopi%20Place`. Apple's Shortcuts app (when
  you tap a card in Apple Wallet) or an Android automation app could use that.
  This also needs the app installed by itself, so it is **not tested yet**.
- An alert in another currency opens **+** on that currency. You type the S$
  cost or a rate there, or the app offers the rate of your last entry in it.
- A shop you have entered before starts on the bucket you used last time.
- Name an account with the last four digits of its card, such as "Visa 1234",
  and an alert for that card picks the account for you.

### Check a statement

Tap **Check a statement** on **Accounts** or on **More**. Or open an
account and tap **Check a statement for this account**, which picks the
account for you.

1. Pick the account the statement is for.
2. Choose the statement file: a **CSV** file or a **PDF**. Most banks offer
   both under "Download", "Export" or "e-Statements".
3. If the file does not settle it, the app asks one or two short questions:
   which way a date such as 03/04/2026 reads, and whether a plus amount is
   money out or money in.
4. You get three lists: lines **matched** to an entry, lines **not in the
   app** (tap one to add it), and entries **only in the app** (tap one to
   look).
5. Type the statement's closing balance to compare it with the app's. With a
   PDF the app reads that balance itself, so there is nothing to type.
6. Tap **Tick the matched entries** to mark them. A ticked entry can never
   stand in for a different line on a later statement.

Good to know:

- A line matches an entry with the same amount, to the cent, dated within 8
  days. Every match is one to one.
- Missing lines are added one at a time, because each needs a bucket.
- The file is read on the phone. It is not sent anywhere and not kept.

#### PDF statements

A CSV file is a plain list, so every line in it is read. A PDF is a picture
of a page made of loose pieces of text. The app has to rebuild the table
from where each piece sits, and a line could be missed without any sign. So
a PDF gets one more check:

- **The lines are added up and compared with the balances printed on the
  statement.** If they match to the cent, the app says **No line is
  missing**. If not, it says how far off they are and tells you to check
  with care. If the PDF prints no balances, it says it could not check.
- **One PDF with several accounts.** Banks often put all your accounts in one
  PDF. The app says how many it found and asks which one this is. It never
  mixes the lines of two accounts.
- **Dates with no year.** Most statements write "05 DEC". The app takes the
  year from the period the statement says it covers. If none is printed, it
  takes the most recent 5 December.
- **Money in or money out.** On a card statement the balances often prove
  which way a plain amount runs. Then the app does not ask.

What a PDF cannot be:

- **Locked with a password.** The app says so and stops.
- **A scan.** A scanned statement is a photo of the pages, with no text in
  it. The app says so and stops.

If your bank offers both, **CSV is the safer file**. A PDF is for when CSV
is not on offer.

PDFs are read by PDF.js, the reader Mozilla makes for Firefox. A copy of it
is kept in `vendor/pdfjs`. It runs on the phone, inside a small hidden web
view. `vendor/pdfjs/README.md` says where it comes from and how it is kept
safe.

### Paying in another currency

For spending abroad. Each expense or income can be in its own currency.

1. On **+**, tap the small **S$** button beside the amount and pick a
   currency, such as **JPY**. The ones you used last come first.
2. Type what you paid there, such as 3200.
3. The app looks up that day's exchange rate and works the S$ cost out for
   you. The number shows in grey, and a line under it says which day's rate
   it used.
4. To use your own number, type in either box. What you type always wins:
   - **Cost in S$**: what your bank or card charged. This is the exact one.
   - **S$1 = how many JPY**: a rate, such as 112.4. Handy for cash you
     changed at a known rate.
5. With no internet, the app uses the rate of your last entry in that
   currency. If you have none, it asks you to type the S$ cost or a rate.

What to know:

- **Only the S$ amount counts in your budget.** The other amount is kept
  beside it, so you can see "JPY 3,200" in Activity and search for "jpy" or
  "yen".
- **The app never guesses in secret.** With no S$ cost and no rate, Save is
  refused and says why.
- **When the card statement arrives, fix the S$ cost.** Open the entry and
  type what the bank really charged. If you change the amount paid instead,
  the S$ cost follows at the same rate.
- **The looked-up rate is the day's market rate.** Your card's own rate
  will differ a little. For the exact cost, type the S$ amount from your
  statement.
- **What the lookup sends.** It asks a free service called Frankfurter
  (frankfurter.dev) for one rate. The request holds the currency's
  three-letter code and the date, and nothing else. Not the amount, not the
  shop, nothing about you. The service needs no account. It covers all 29
  currencies in the app. This is the only thing the app goes online for, and
  it is all in one file: `src/online/rates.ts`.
- Markets are closed at weekends. For a Saturday or Sunday the rate is
  Friday's, and the screen says so.
- A split of a bill abroad is shared out in S$.
- A transfer is always in S$. Accounts are all kept in S$.
- Yen, won and dong have no cents, so the dot key does nothing for them.
- A bank alert in another currency opens **+** on that currency.

### Net worth over time

Net worth is everything you own minus everything you owe.

1. On **Accounts**, the card on top shows net worth, and how it moved since
   yesterday and this month.
2. Tap **See how it changed**. **By day** lists the last 30 days. **By
   month** lists the last 12 months. Each row shows net worth at the end of
   that day or month, and the change from the row before. The bar shows how
   big that change is.
3. For an investment account, tap it and then **Update what it is worth**.
   Look up the total in your broker's or fund's app, type it in S$, and
   save. To fill in the past, pick an earlier day first. Or open a report
   from your broker, and the app reads the total for you (see below).

What to know:

- **The app does not fetch prices by itself.** You give it what each
  investment account is worth, as often as you like: type it, or open a
  report. Its value changes on the days you update it and stays level in
  between.
- **One value per account per day.** A second value for the same day
  replaces the first. A value is the worth at the end of that day.
- **Money you move in after a value is added on top**, until you type the
  next value. So a top-up never looks like a gain or a loss.
- **A value never touches your budget.** Only money you move into the
  account counts there. The value screen shows both: what you put in, and
  how far up or down it is.
- **The history is never stored.** Each day's number is worked out from
  your entries and the values you saved. Fix an old entry, and every day
  after it is right again by itself.
- **Today counts everything you have entered**, even an entry dated
  tomorrow. That keeps it equal to the number on Accounts.
- **To close an investment account**, move the money out, then update its
  value to 0.

#### Open a report from IBKR

Instead of typing the value, you can open a report from Interactive Brokers
(IBKR) whenever you have one. The app reads the account's total out of it.

Getting the file, on IBKR's website (Client Portal):

1. Sign in, then open **Performance & Reports**, then **Statements**.
2. Next to **Activity**, tap the **Run** arrow.
3. Choose a period. **Daily** with a date gives the value at the end of
   that day. A month or a year gives the value at the end of its last day.
4. Choose **CSV** as the format and save the file.

Then in the app:

1. Open the investment account, tap **Update what it is worth**, then
   **Open a report from IBKR**, and choose the file.
2. The app shows the report's day, its total, and what backs the total up.
3. Check it and tap **Save this value**. Nothing is saved before that.

What to know:

- **The value is saved for the report's own day, never for today.** The
  screen says how old the report is, and the day cannot be changed while
  the report is in use. An old report cannot pass as today's value.
- **The app checks the report against itself.** IBKR states the total
  twice. If the two differ, the app takes no value from the file.
- **A total in another currency** (say US dollars) is turned into S$ with
  that day's exchange rate, looked up the same way as for an expense. Only
  the currency code and the date are sent. You see the rate and where it
  came from, and you can type over the S$ value. What you type wins. Your
  broker's own rate will differ a little.
- **The report stays on the phone.** The app takes the day, the currency
  and the total from it. Your name, account number and holdings in the file
  are not used or kept. No IBKR password or code is stored anywhere.
- **One account per file.** A file with several accounts is turned down.
- **It reads the English CSV file only.** Not the PDF, and not a statement
  in another language.
- **It has not been tried on a real IBKR file yet.** IBKR does not publish
  the layout of this file, so the reader follows the layout as it is
  commonly seen, and the tests use made-up files. If the app says it cannot
  find the total in a real report, the reader needs a small fix.

### Read a receipt photo

1. On the **+** screen, under the amount, tap **or a receipt**. (It is also
   under **More**, as **Read a receipt photo**.)
2. Tap **Take a photo**, or **Choose a photo** for one you already have. An
   invoice works the same way.
3. The app shows what it read: the **shop**, the **date** and the **total**.
4. Tap **Continue**. The Add screen opens with those filled in. **You** check
   them against the receipt, pick a bucket and save. Nothing is saved before
   that.

What to know:

- **The photo stays on the phone.** It is read by a text reader that comes
  with the app. It is not sent anywhere, and it is not kept. This is free
  and needs no account. It works with no internet.
- **A photo is read with mistakes.** A 0 can come out as an 8, or a letter
  can go missing. So the app never fills in a number it is unsure of
  without saying so:
  - It takes a total only from a line that **names** it, such as "Total",
    "Grand Total" or "Amount Due". It never picks the biggest number: on a
    cash receipt that is often the note you paid with.
  - Under the total it says what backs it up: the lines add up to it, or it
    shows twice, or nothing else confirms it.
  - With no named total, it shows the amounts it found and asks which.
  - A date such as 03/04/2026 can be 3 April or 4 March. It asks.
- **A flat receipt in good light, filling the picture, reads best.** A
  crumpled, faded or angled one may not read at all. The app then says so,
  and you add the entry by hand.
- **A receipt in another currency** opens **+** on that currency, when the
  receipt prints the currency next to the total ("USD 12.50").
- **A shop you have entered before** starts on the bucket you used last time.
- **Tap "Show the text I read"** to see every line the reader made out.

What it does not do: read handwriting, read other alphabets than English's,
list each item on the receipt, or keep the photo with the entry.

The reader is Tesseract, an open-source text reader. A copy is kept in
`vendor/tesseract`. Like the PDF reader, it runs inside a small hidden web
view. It normally downloads parts of itself from the internet. Here it
cannot: the app hands it those parts from memory and refuses anything else
(`src/ocr/read-photo.ts`). `vendor/tesseract/README.md` has the details.

**It has not been run on a real phone yet**, and only on made-up receipt
photos. The camera could not be tried at all: that needs a phone.

Phones have a better text reader of their own, and it is free. Expo Go
cannot reach it. It needs the app installed by itself, which is not built.

## The money rules, in plain words

1. **Money that reaches an everyday account lands in "Left to assign".**
   Everyday accounts are cash, bank and card. A card that already owes money
   lowers Left to assign.
2. **Assigning moves money from Left to assign into a bucket.**
   Money that a later month has already used is not shown as free in an
   earlier month. One dollar can never get two jobs.
3. **Spending draws a bucket down.**
4. **Carry-over goes both ways.** Whatever a bucket has at month end, above
   or below zero, is what it starts next month with. Overspend Groceries by
   S$100 and it starts next month at −S$100. Left to assign does **not** also
   drop. The S$100 is counted once.
5. **Moving money between two everyday accounts changes nothing in the plan.**
   Paying a card bill from the bank is one of these.
6. **Investment accounts sit outside the budget.** Their value counts toward
   net worth, but it is not money to spend. Money you move **into** one is
   paid from a bucket, like spending. Money you move back **out** lands in
   Left to assign. What the account is **worth** is a number you type. It
   changes net worth and nothing else.
7. **A split bill leaves the bucket in full at first.** Each other person's
   share goes on their tab. When a person pays you back, that money goes back
   into the bucket it came from, oldest bill first. Left to assign does not
   move.
8. **Other money with a person.** Money you simply hand someone, with no
   bill, comes out of Left to assign until they pay it back. Money you owe a
   person works like a card: it already counts against the plan.

9. **An entry in another currency counts by its S$ cost.** The amount in
   the other currency is only kept for you to read. No sum uses it.

A **joint account** counts in full, so the app matches the real bank balance.

Three smaller rules keep the numbers honest:

- **An account starts on a day you choose.** You give its balance "as of"
  today or the 1st of this month. Entries before that day are refused, because
  that balance already includes them.
- **Removing a bucket sends its money back to Left to assign first.** The
  bucket then stays in the history as "(removed)". It cannot be brought back.
  Make a new one instead.
- **An account must be empty before you close it.** A closed account can be
  reopened. An investment account must be **worth** nothing instead, because
  what you took out rarely equals what you put in.

## Where things are

Everything that matters is in `src/`.

| Folder | What is in it |
| --- | --- |
| `src/engine` | **The rules.** Plain maths with no screens and no database. `budget.ts` is the heart. `money.ts` handles amounts. `currency.ts` handles other currencies. `split.ts` splits a bill. `whose.ts` is the labels. `payees.ts` remembers places. `alerts.ts` reads a bank alert. `receipt.ts` picks the shop, the date and the total out of a receipt's text. `csv.ts` and `statement.ts` read and match a statement. `pdf-table.ts` rebuilds a PDF statement's table and checks that it adds up. `worth.ts` works out net worth for today and for any past day. `broker-report.ts` reads an account's total out of an IBKR report. |
| `src/online` | **The only code that goes online.** `rates.ts` looks up a day's exchange rate. It sends a currency code and a date, and nothing else. |
| `src/pdf` | The small pieces around the PDF reader: `extract-text.ts` asks it for a PDF's text, `from-web-view.ts` checks what comes back, and the made-up sample PDFs for the tests. |
| `src/ocr` | The small pieces around the photo reader: `read-photo.ts` asks it for a photo's text and keeps it offline, `from-web-view.ts` checks what comes back. |
| `src/db` | **The storage.** `schema.ts` lists the tables. `repo.ts` reads and writes them. |
| `src/store` | **The link** between screens and storage. Screens read data from here and send changes here. |
| `src/app` | **The screens.** Each file is one screen. The folder layout is the app's navigation. |
| `src/components` | Pieces shared by many screens: buttons, cards, the number pad. `pdf-reader.tsx` is the hidden PDF reader. `receipt-reader.tsx` is the hidden photo reader. |
| `src/theme` | Colours, text styles and spacing, each defined once. |

One folder sits outside `src/`: `vendor`. `vendor/pdfjs` holds PDF.js, the
PDF reader, copied in unchanged. `vendor/tesseract` holds Tesseract, the
photo reader. Each has a README that says where the files come from.

Every file starts with a short note saying what it does and why.

## Choices made, and why

- **One codebase for Android and iPhone** (Expo and React Native). Write it once, run it on both.
- **Money is stored as whole cents.** S$12.50 is saved as `1250`. Computers
  cannot store 0.1 exactly, so decimals drift. Whole numbers do not.
- **Only facts are saved.** Accounts, buckets, what you set aside, and what
  happened. Every other number is worked out from those each time, so it can
  never fall out of step.
- **No month-end "roll-over" step.** A bucket's balance is everything ever set
  aside for it minus everything ever spent from it. There is nothing that
  could be skipped, run twice, or go stale when you fix an old entry.
- **Data lives in SQLite on the phone.** SQLite is the small database built
  into every phone. The database has its own safety checks: it refuses an
  expense with no bucket, a half-cent amount, or a transfer to nowhere.
- **Saving the same entry twice leaves one entry.** Each entry gets its id
  before it is saved, so a double tap cannot create a duplicate.
- **The app has its own number pad.** It is the same on every phone and makes
  adding an expense fast. It steps aside once the amount is in: tap **Done**,
  or touch any other part of the form. That way account, bucket, place, split
  and label all fit on one screen. Tap the amount to bring the pad back.
- **Places are remembered without being stored twice.** The buttons under
  **Where?** are read from your past entries each time (`payees.ts`). The ones
  used most come first, the list narrows as you type, and tapping one also
  picks the bucket you used there last time, unless you already picked one.
- **A selected button is never cut off.** A row of buttons slides by itself so
  the selected one is fully in view.
- **Deleting asks twice, in place.** The button changes to "Tap again to
  delete". No pop-up.
- **Another currency is two extra facts on an entry, not a second set of
  books.** The entry keeps the currency code and the amount paid in it. The
  S$ amount stays the one every sum uses, so nothing about the budget rules
  had to change. The rate is never stored. It is worked out from the two
  amounts when it is shown.
- **Turning one currency into another uses whole numbers only.** A rate is
  kept as "this many S$ cents for this many units", never as a decimal, and
  the sum is done with numbers that cannot overflow (`currency.ts`).
- **A person's tab is stored like an account.** So paybacks reuse the
  transfer rules that were already tested, and the books check covers tabs.
- **Which bucket a payback goes to is worked out, never stored.** Each time,
  the app walks through every bill and payback in date order. So editing an
  old split bill fixes everything after it, with no step to re-run.
- **A removed label gets a safe home.** The Theirs label was taken out. An
  old entry that had it now reads Mine. Nothing else about it changes, and it
  is never turned into a debt.
- **Net worth has no history table.** The only new thing stored is what an
  investment account was worth on a day, because that is a fact you typed.
  Net worth for any past day is worked out again from the facts
  (`worth.ts`). There is no nightly snapshot that could be missed on a day
  the app stayed closed.
- **Reading never saves.** An alert, a statement line or a receipt photo
  only fills in the Add screen. A broker's report only fills in the value
  screen. A guess about money becomes a fact only when you tap Save.
- **A broker's report is opened by hand, not fetched.** Fetching would mean
  keeping a code from the broker inside the app. Opening a file needs no
  code, no account link and no extra service.
- **Receipts are read on the phone, for free, rather than by a paid
  service.** A paid service reads better. But it needs an account, a secret
  key, a small server to keep that key off the phone, and it means sending
  each photo away. Those are the owner's choices to make, not the app's.
- **A statement tick remembers the line's date.** That is how one entry can
  never vouch for two different lines.
- **New storage only adds, never rebuilds.** The second storage step adds
  columns and one table. The fourth adds the table of investment values.
  Data saved by an earlier version is kept, and a check proves it.

## Checks

```
npm test            # 495 automatic checks of the rules and the storage
npm run typecheck   # looks for mistakes in the code without running it
```

One check deserves a mention. The **books check** proves that the money in
your everyday accounts, minus what you owe other people, always equals Left
to assign plus what the buckets hold, to the cent. Money others owe you is on
neither side. It runs in the tests on 200 random sets of data, split bills
and paybacks included, at the end of several months each. The app also shows
it live under **More**.

The sample bank alerts, statements, receipts and broker reports in the
tests are made up, the sample PDFs too. No real statement, account number or bank message is in this repo.

## Not built yet

- Accounts held in another currency, and transfers in one
- Currencies with three digits after the dot, such as the Kuwaiti dinar
- Investment prices the app fetches by itself. The owner chose to open a
  report whenever he has one instead (27 Dec 2026)
- Reports from brokers other than IBKR, and IBKR reports as PDF
- A list of holdings: how many shares or coins of what
- Reading receipts with the phone's own text reader (better, and free, but
  it needs the installed app)
- Reading handwriting, or receipts in other alphabets than English's
- Keeping a receipt's photo with its entry, or listing its items
- Backup, or using the same data on two devices
- Moving money straight from one bucket to another
- Changing the order of buckets
- Dark mode
- An app you can install without Expo Go
- A card that starts in credit, or a bank account that starts overdrawn
- The app reading bank alerts by itself (Android only, needs the installed app)
- Statements as Excel or a photo
- PDF statements that are locked with a password, or scanned
- A starting amount on a person's tab, for a debt from before you used the app
