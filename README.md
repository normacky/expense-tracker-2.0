# Buckets

A budgeting app for Android and iPhone. You give every dollar a job by putting
it into a **bucket** (Groceries, Transport, Fun). Spending draws a bucket down.

This is the **first version**. It has buckets, accounts, adding entries, and a
list of everything that happened. All data is saved on the phone.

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

## What the first version does

| Screen | What it is for |
| --- | --- |
| **Plan** | One month at a time. Shows the money that has no job yet (**Left to assign**) and every bucket with what it has left. Tap a bucket to set money aside for it. |
| **+** | Add an expense, income, or a transfer between two of your accounts. |
| **Activity** | Every entry, newest first. One search box covers every account. Tap an entry to change or delete it. |
| **Accounts** | Each account with its balance, and your net worth on top. Closed accounts are listed at the bottom and can be reopened. |
| **More** | Where the data lives, a self-check of the sums, example data, and a way to erase everything. |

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
   Left to assign.

A **joint account** counts in full, so the app matches the real bank balance.

Three smaller rules keep the numbers honest:

- **An account starts on a day you choose.** You give its balance "as of"
  today or the 1st of this month. Entries before that day are refused, because
  that balance already includes them.
- **Removing a bucket sends its money back to Left to assign first.** The
  bucket then stays in the history as "(removed)". It cannot be brought back.
  Make a new one instead.
- **An account must be empty before you close it.** A closed account can be
  reopened.

## Where things are

Everything that matters is in `src/`.

| Folder | What is in it |
| --- | --- |
| `src/engine` | **The rules.** Plain maths with no screens and no database. `budget.ts` is the heart. `money.ts` handles amounts. |
| `src/db` | **The storage.** `schema.ts` lists the tables. `repo.ts` reads and writes them. |
| `src/store` | **The link** between screens and storage. Screens read data from here and send changes here. |
| `src/app` | **The screens.** Each file is one screen. The folder layout is the app's navigation. |
| `src/components` | Pieces shared by many screens: buttons, cards, the number pad. |
| `src/theme` | Colours, text styles and spacing, each defined once. |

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
  adding an expense fast.
- **Deleting asks twice, in place.** The button changes to "Tap again to
  delete". No pop-up.
- **Room for another currency is already in the storage.** Each entry has two
  empty columns for "paid in another currency". No screen uses them yet.

## Checks

```
npm test            # 107 automatic checks of the rules and the storage
npm run typecheck   # looks for mistakes in the code without running it
```

One check deserves a mention. The **books check** proves that the money in
your everyday accounts always equals Left to assign plus what the buckets
hold, to the cent. It runs in the tests on 200 random sets of data. The app
also shows it live under **More**.

## Not built yet

- Paying in another currency
- Live prices for investments, and net worth over time
- Reading receipt photos
- Backup, or using the same data on two devices
- Moving money straight from one bucket to another
- Changing the order of buckets
- Dark mode
- An app you can install without Expo Go
- A card that starts in credit, or a bank account that starts overdrawn

## Ideas noted for later

These are on the list. None is built.

- **Split bills and paybacks.** Pay for a group, mark each person's share, and
  see who still owes you. Your own share is the only part that counts as your
  spending.
- **Entries from bank alerts.** The app reads a bank's payment alert and
  prepares the entry for you to confirm.
  - *Android:* possible. The app can read alerts once you give it permission.
    It needs the app installed by itself. It cannot work inside Expo Go.
  - *iPhone:* Apple gives an app no way to read your texts or another app's
    alerts. The route that exists is Apple's own Shortcuts app. It can start
    the app's "add entry" step when you tap a card in Apple Wallet. You set
    that up once yourself. Not tested on a device yet.
- **Mine, yours, ours labels.** Mark each entry as yours, your partner's, or
  shared, and see totals for each.
- **Upload a statement and check it.** Give the app a bank or card statement.
  It matches each line to your entries and shows what is missing, what is
  extra, and what differs.
