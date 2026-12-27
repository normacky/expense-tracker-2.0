/**
 * ADD  (and edit)
 *
 * One screen for the three things that can happen to money:
 * - Expense: money out, from an account, charged to a bucket.
 * - Income: money in, to an account. It lands in Left to assign.
 * - Transfer: money moved between two of your own accounts, or between you
 *   and a person (a payback).
 *
 * An expense can also be SPLIT with other people. You pay the whole bill,
 * the whole bill is charged to the bucket at first, and each other person's
 * share goes on their tab. A share goes back into the bucket when it is paid.
 *
 * Opened with no id, it adds a new entry. Opened with an id (by tapping an
 * entry in Activity), it edits or deletes that entry.
 *
 * A new entry can arrive partly filled in: from a bank alert, from a line on
 * a statement, or from a person's page. Nothing is saved until Save is tapped.
 *
 * HOW IT FITS ON ONE SCREEN. The number pad is open while you type the
 * amount. It covers the lower half of the form, so it steps aside as soon as
 * you tap Done or touch any other part of the form. Then account, bucket,
 * place, Split with and the label are all in view with no scrolling. Tap the
 * amount to bring the pad back.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { NumberPad } from '@/components/number-pad';
import {
  Button, Chip, ChipRow, ConfirmButton, Label, Notice, Page, Scroll, TopBar, useBusy, useKeyboardOpen,
} from '@/components/ui';
import { usualBucketId } from '@/engine/alerts';
import { accountBalances } from '@/engine/budget';
import {
  convertToHome, currencyChoices, currencyOf, lastRate, minorToInput, parseMinor, rateFromText, rateLabel, rateNumber,
  type Rate,
} from '@/engine/currency';
import { addDays, dateLabel, dayLabel, isValidDate } from '@/engine/dates';
import { pressKey, type PadKey } from '@/engine/keypad';
import { centsToInput, formatCents, HOME_CURRENCY, parseCents } from '@/engine/money';
import { pastPayees, type PastPayee } from '@/engine/payees';
import { transferNeedsBucket } from '@/engine/rules';
import { splitBill } from '@/engine/split';
import { isInBudget, isPerson, type Ledger, type Txn, type TxnType, type Whose } from '@/engine/types';
import { WHOSE_CHOICES, whoseOf } from '@/engine/whose';
import { RATE_SOURCE } from '@/online/rates';
import { useDayRate } from '@/online/use-day-rate';
import { newId, useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

const TYPES: { value: TxnType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];

/**
 * What the screen can be opened with. A link from outside the app can put
 * anything here, so each value is checked before use. (A link that repeats a
 * name, "?amount=1&amount=2", arrives as a list. A list is ignored.)
 */
type Params = Partial<
  Record<
    'id' | 'type' | 'amount' | 'payee' | 'date' | 'accountId' | 'toAccountId' | 'from' | 'currency' | 'foreignAmount',
    unknown
  >
>;

/** Keeps a value only if it is plain text. */
const asText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * The account a new entry starts on: the everyday account used most recently,
 * because it is usually the same one again.
 */
function usualAccountId(ledger: Ledger): string | null {
  const open = ledger.accounts.filter((a) => !a.archived && !isPerson(a));
  const everyday = open.filter(isInBudget);
  // ledger.txns is already sorted newest first.
  const recent = ledger.txns.find((t) => everyday.some((a) => a.id === t.accountId));
  return recent?.accountId ?? everyday[0]?.id ?? open[0]?.id ?? null;
}

/** Puts the item with this id at the front, so a pre-selected chip is never hidden off-screen. */
function firstOf<T extends { id: string }>(items: T[], id: string | null | undefined): T[] {
  return id ? [...items].sort((a, b) => Number(b.id === id) - Number(a.id === id)) : items;
}

export default function AddScreen() {
  const params = useLocalSearchParams() as Params;
  const { ledger, today, saveTxn, removeTxn } = useStore();
  const givenId = asText(params.id);
  const existing = givenId ? ledger.txns.find((t) => t.id === givenId) : undefined;
  const cameFrom = asText(params.from);

  // What a new entry was opened with, checked. Anything that is not valid is ignored.
  const openAccount = (id: string | undefined) => ledger.accounts.find((a) => a.id === id && !a.archived)?.id ?? null;
  const givenType = TYPES.find((t) => t.value === asText(params.type))?.value;
  const givenCents = parseCents(asText(params.amount) ?? '');
  const givenPayee = (asText(params.payee) ?? '').slice(0, 60);
  const askedDate = asText(params.date);
  // A date in the future is ignored: no entry has happened yet.
  const givenDate = askedDate && isValidDate(askedDate) && askedDate <= today ? askedDate : null;
  const givenAccountId = openAccount(asText(params.accountId));
  const givenToAccountId = openAccount(asText(params.toAccountId));
  // Another currency only counts if the app knows it AND its amount reads as a number.
  const askedCurrency = currencyOf(asText(params.currency));
  const givenForeignMinor = askedCurrency ? parseMinor(asText(params.foreignAmount) ?? '', askedCurrency.decimals) : null;
  const givenCurrency = askedCurrency && givenForeignMinor ? askedCurrency : undefined;

  // A new entry gets its id once, here. If Save is tapped twice, both taps
  // carry the same id, so the second tap updates the row instead of adding one.
  const [txnId] = useState(() => existing?.id ?? newId());
  const [kind, setKind] = useState<TxnType>(existing?.type ?? givenType ?? 'expense');
  // PAID IN ANOTHER CURRENCY. Null means the home currency (S$).
  // An entry abroad has two amounts: what was paid there (the big number on
  // this screen) and what it cost in S$ (a box under it). Only the S$ amount
  // counts in the budget.
  const startCurrency = existing ? currencyOf(existing.foreignCurrency) : givenCurrency;
  const [currencyCode, setCurrencyCode] = useState<string | null>(startCurrency?.code ?? null);
  // The row of currencies to pick from. It only shows after a tap on the currency button.
  const [choosingCurrency, setChoosingCurrency] = useState(false);
  // The big amount, in the entry's own currency.
  const [amountText, setAmountText] = useState(() => {
    if (existing) {
      return startCurrency && existing.foreignCents
        ? minorToInput(existing.foreignCents, startCurrency.decimals)
        : centsToInput(existing.amountCents);
    }
    if (givenCurrency && givenForeignMinor) return minorToInput(givenForeignMinor, givenCurrency.decimals);
    return givenCents ? centsToInput(givenCents) : '';
  });
  // What it cost in S$, as typed. And a rate, as typed. Typing in one empties the other.
  const [homeText, setHomeText] = useState(() => {
    if (existing) return startCurrency ? centsToInput(existing.amountCents) : '';
    return givenCurrency && givenCents ? centsToInput(givenCents) : '';
  });
  const [rateText, setRateText] = useState('');
  // The rate to keep using when the big amount is changed after an S$ cost was
  // typed. Without it, the old S$ cost would stay beside a new amount.
  const [keptRate, setKeptRate] = useState<Rate | null>(null);
  // For a shop you have been to before, start on the bucket you used last time.
  const [bucketId, setBucketId] = useState<string | null>(
    () => existing?.bucketId ?? (givenPayee ? usualBucketId(ledger, givenPayee) : null)
  );
  const [startBucketId] = useState(bucketId);
  const [pickedAccountId, setAccountId] = useState<string | null>(
    existing?.accountId ?? givenAccountId ?? usualAccountId(ledger)
  );
  // The account listed first in each row of chips, so a selected one is never hidden off-screen.
  const [leadAccountId, setLeadAccountId] = useState(pickedAccountId);
  const [toAccountId, setToAccountId] = useState<string | null>(existing?.toAccountId ?? givenToAccountId);
  const [leadToAccountId, setLeadToAccountId] = useState(toAccountId);
  const [payee, setPayee] = useState(existing?.payee ?? givenPayee);
  const [date, setDate] = useState(existing?.date ?? givenDate ?? today);
  // The "whose" label. Null means not chosen: the account then decides.
  const [whosePicked, setWhosePicked] = useState<Whose | null>(existing?.whose ?? null);
  // The people this bill is split with, and any amount typed for each.
  const [splitIds, setSplitIds] = useState<string[]>(existing?.shares.map((s) => s.personId) ?? []);
  // How a saved split is shown again. If it was an even split, or "they owe
  // all", the boxes stay empty. Then changing the bill's amount keeps the
  // split the same kind, as it was when it was made.
  const [savedSplit] = useState(() => {
    const typed = (texts: Record<string, string>, oweAll: boolean) => ({ texts, oweAll });
    if (!existing || existing.shares.length === 0) return typed({}, false);
    const nobodyTyped = existing.shares.map((s) => ({ personId: s.personId, customCents: null }));
    const sameAsSaved = (result: ReturnType<typeof splitBill>) =>
      result !== null &&
      result.shares.length === existing.shares.length &&
      result.shares.every((s, i) => s.personId === existing.shares[i].personId && s.cents === existing.shares[i].cents);
    if (sameAsSaved(splitBill(existing.amountCents, nobodyTyped))) return typed({}, false);
    if (sameAsSaved(splitBill(existing.amountCents, nobodyTyped, true))) return typed({}, true);
    return typed(Object.fromEntries(existing.shares.map((s) => [s.personId, centsToInput(s.cents)])), false);
  });
  const [shareTexts, setShareTexts] = useState<Record<string, string>>(savedSplit.texts);
  // "They owe all": the others owe the whole bill, and none of it is your own spending.
  const [theyOweAll, setTheyOweAll] = useState(savedSplit.oweAll);
  const [problem, setProblem] = useState<string | null>(null);
  // The number pad. It is open while you type the amount, and steps aside once
  // you move on to the rest, so the whole form fits on the screen. Tap the
  // amount to bring it back. An entry that opens with an amount starts closed.
  const [padOpen, setPadOpen] = useState(!existing && !givenCents && !givenCurrency);
  const keyboardOpen = useKeyboardOpen();
  const { busy, run } = useBusy();

  // An entry being edited keeps showing an account, person or bucket it already uses, even one closed since.
  const accounts = ledger.accounts.filter(
    (a) =>
      !a.archived ||
      a.id === existing?.accountId ||
      a.id === existing?.toAccountId ||
      existing?.shares.some((s) => s.personId === a.id)
  );
  const buckets = ledger.buckets.filter((b) => !b.archived || b.id === existing?.bucketId);
  const people = accounts.filter(isPerson);

  // Spending comes from an everyday account, or a friend paid. Income never goes to a person.
  const fromPool =
    kind === 'expense' ? accounts.filter(isInBudget) : kind === 'income' ? accounts.filter((a) => !isPerson(a)) : accounts;
  // Whatever was selected when the screen opened is listed first.
  const fromChoices = firstOf(fromPool, leadAccountId);
  // If the picked account is not on offer for this kind of entry, nothing is selected.
  // (Example: an investment account was picked, then the entry was switched to Expense.)
  const accountId = fromChoices.some((a) => a.id === pickedAccountId) ? pickedAccountId : null;
  const toChoices = firstOf(accounts.filter((a) => a.id !== accountId), leadToAccountId);

  const from = accounts.find((a) => a.id === accountId);
  const to = accounts.find((a) => a.id === toAccountId);
  const needsBucket = kind === 'expense' || (kind === 'transfer' && transferNeedsBucket(from, to));
  // For money going into investments, a bucket named like "Investing" is the likely one, so it leads.
  // (The bucket chosen when the screen opened leads otherwise, so it is never hidden off-screen.)
  const likelyBucketId =
    startBucketId ??
    (kind === 'transfer' ? buckets.find((b) => b.name.toLowerCase().includes('invest'))?.id : undefined);
  const bucketChoices = firstOf(buckets, likelyBucketId);

  // Only a bill you paid yourself can be split.
  const canSplit = kind === 'expense' && !!from && !isPerson(from);
  const splitPeople = canSplit ? people.filter((p) => splitIds.includes(p.id)) : [];

  // ---- The amount, and what it comes to in S$ ----
  // A transfer only moves home money between accounts, so it has no other currency.
  const currency = kind === 'transfer' ? undefined : currencyOf(currencyCode);
  const decimals = currency?.decimals ?? 2;
  // The big number, in whole units of its own currency (cents for S$, whole yen for yen).
  const typedMinor = parseMinor(amountText, decimals);
  // For another currency, the S$ cost comes from the first of these that is there:
  // 1. the S$ cost you typed, 2. a rate you typed, 3. the rate this entry had
  // before you changed its amount, 4. that day's rate, looked up online,
  // 5. the rate of your last entry in that currency.
  // The lookup is only a help. With no internet it gives nothing and 5 is used.
  // It is not asked for at all once you have typed a cost or a rate yourself.
  const rateDay = date > today ? today : date;
  const dayRate = useDayRate(
    currency?.code ?? null,
    rateDay,
    currency?.decimals ?? 2,
    homeText === '' && rateText === '' && !keptRate
  );
  const rememberedRate = currency
    ? (keptRate ?? dayRate.found?.rate ?? lastRate(ledger, currency.code, existing?.id))
    : null;
  // Where the rate in use came from, to say so under the boxes.
  const rateFrom: 'before' | 'online' | 'last' | null = !rememberedRate
    ? null
    : keptRate
      ? 'before'
      : dayRate.found
        ? 'online'
        : 'last';
  const typedRate = currency && rateText !== '' ? rateFromText(rateText, currency.decimals) : null;
  const typedHome = homeText !== '' ? parseCents(homeText) : null;
  const rateInUse = rateText !== '' ? typedRate : rememberedRate;
  const workedOutHome = currency && typedMinor && homeText === '' ? convertToHome(typedMinor, rateInUse) : null;
  const homeCents = currency ? (homeText !== '' ? typedHome : workedOutHome) : typedMinor;
  // The rate that follows from a typed S$ cost, for showing only.
  const impliedRate =
    currency && typedMinor && typedHome ? { homeCents: typedHome, foreignMinor: typedMinor } : null;
  const currencyList = currencyChoices(ledger);

  /** A key on the number pad. */
  function typeAmount(key: PadKey) {
    // An S$ cost was typed for the old amount. Keep its rate, not its total,
    // so the S$ cost follows the new amount.
    if (impliedRate) {
      setKeptRate(impliedRate);
      setHomeText('');
    }
    setAmountText((text) => pressKey(text, key, decimals));
  }

  /** A transfer has no other currency. Going to one starts the amount again in S$. */
  function leaveCurrency() {
    if (!currencyCode) return;
    setCurrencyCode(null);
    setChoosingCurrency(false);
    setHomeText('');
    setRateText('');
    setKeptRate(null);
    setAmountText('');
  }

  function pickCurrency(code: string | null) {
    const next = currencyOf(code);
    setCurrencyCode(next?.code ?? null);
    setChoosingCurrency(false);
    // A rate or an S$ cost belongs to one currency. Start clean for the new one.
    setHomeText('');
    setRateText('');
    setKeptRate(null);
    // Yen, won and dong have no cents: "12.50" becomes "12".
    if ((next?.decimals ?? 2) === 0) setAmountText((text) => text.split('.')[0]);
    setProblem(null);
  }

  // The S$ amount of the entry. Splits and labels below work on this one.
  const amountCents = homeCents ?? 0;
  const typedShares = splitPeople.map((p) => ({
    personId: p.id,
    // An empty box means "split evenly". Text that is not an amount is caught on Save.
    customCents: (shareTexts[p.id] ?? '') === '' ? null : parseCents(shareTexts[p.id]),
  }));
  const sharesAreNumbers = typedShares.every((p) => (shareTexts[p.personId] ?? '') === '' || p.customCents !== null);
  const split = splitPeople.length > 0 && sharesAreNumbers ? splitBill(amountCents, typedShares, theyOweAll) : null;

  const whoseShown = whosePicked ?? whoseOf({ whose: null, accountId: accountId ?? '' }, ledger.accounts);

  // Places typed on earlier entries, offered as buttons so they need not be typed again.
  const places = kind === 'transfer' ? [] : pastPayees(ledger, kind, payee, 8);

  function pickPlace(place: PastPayee) {
    setPayee(place.name);
    // The bucket used there last time, but only if no bucket is chosen yet.
    if (kind === 'expense' && bucketId === null && place.bucketId) setBucketId(place.bucketId);
    setProblem(null);
  }

  function togglePerson(personId: string) {
    setSplitIds((ids) => (ids.includes(personId) ? ids.filter((id) => id !== personId) : [...ids, personId]));
    setProblem(null);
  }

  /**
   * Someone paying you back is not income. It is a transfer from that person.
   * This sets one up: from the person who owes you the most, into the account
   * already picked, with what they owe filled in.
   */
  function startPayback() {
    const balances = accountBalances(ledger);
    const owesMost = [...people].sort((a, b) => (balances.get(b.id) ?? 0) - (balances.get(a.id) ?? 0))[0];
    if (!owesMost) return;
    // A payback lands in a bank account or in cash, not on a card. If the
    // account picked is one of those, keep it. Otherwise offer the first one.
    const holdsMoney = (a: { kind: string }) => a.kind === 'bank' || a.kind === 'cash';
    const into = from && holdsMoney(from) ? from.id : (accounts.find((a) => !a.archived && holdsMoney(a))?.id ?? null);
    const owed = balances.get(owesMost.id) ?? 0;
    leaveCurrency();
    setKind('transfer');
    setAccountId(owesMost.id);
    setLeadAccountId(owesMost.id);
    setToAccountId(into);
    setLeadToAccountId(into);
    if ((amountText === '' || currencyCode) && owed > 0) setAmountText(centsToInput(owed));
    setProblem(null);
  }

  async function save() {
    if (typedMinor === null || typedMinor === 0) {
      setPadOpen(true); // bring the number pad back, since the amount is what is missing
      return setProblem('Enter an amount above zero.');
    }
    if (currency) {
      // Another currency: the S$ cost must be clear before anything is saved. The app never guesses it.
      if (homeText !== '' && !typedHome) return setProblem('Enter the S$ cost as a number above zero, such as 28 or 28.50.');
      if (rateText !== '' && !typedRate) return setProblem('Enter the rate as a number above zero, such as 112.4.');
      if (!homeCents) {
        return setProblem(`Type what this cost in S$, or a rate. Only the S$ amount counts in your budget.`);
      }
    }
    const cents = homeCents ?? 0;
    if (!accountId) return setProblem('Choose an account.');

    let shares: Txn['shares'] = [];
    if (splitPeople.length > 0) {
      if (!sharesAreNumbers) return setProblem('Enter each person’s share as a number, such as 12 or 12.50.');
      const result = splitBill(cents, typedShares, theyOweAll);
      if (!result) return setProblem('The shares add up to more than the bill.');
      shares = result.shares;
    }

    const txn: Txn = {
      id: txnId,
      type: kind,
      date,
      amountCents: cents,
      accountId,
      toAccountId,
      bucketId,
      payee,
      note: existing?.note ?? '',
      foreignCurrency: currency ? currency.code : null,
      foreignCents: currency ? typedMinor : null,
      whose: whosePicked,
      shares,
      // The store decides whether a statement tick is kept. See store.tsx.
      statementDate: existing?.statementDate ?? null,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };

    const refusal = await saveTxn(txn);
    if (refusal) return setProblem(refusal);

    // A small buzz to confirm the save. Phones only.
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.back();
  }

  async function remove() {
    const refusal = await removeTxn(txnId);
    if (refusal) return setProblem(refusal);
    router.back();
  }

  if (givenId && !existing) {
    return (
      <Page bottomInset>
        <TopBar title="Entry" onClose={() => router.back()} />
        <Scroll>
          <Notice>This entry no longer exists.</Notice>
        </Scroll>
      </Page>
    );
  }

  // A plain-words line for what a transfer with a person means.
  const paybackHint =
    kind !== 'transfer' || !from || !to
      ? null
      : isPerson(from) && !isPerson(to)
        ? `${from.name} is paying you back. It goes into ${to.name}, and back into the bucket the bill came from.`
        : !isPerson(from) && isPerson(to)
          ? `You are paying ${to.name}. It comes out of ${from.name}.`
          : null;

  return (
    <Page bottomInset>
      <TopBar title={existing ? 'Edit entry' : 'Add'} onClose={() => router.back()} />

      <Scroll style={styles.content}>
        {cameFrom === 'alert' || cameFrom === 'statement' || cameFrom === 'receipt' ? (
          <Notice>
            Filled in from{' '}
            {cameFrom === 'alert' ? 'a bank alert' : cameFrom === 'receipt' ? 'a photo of a receipt' : 'your statement'}.
            Check it, then save. Nothing is saved until you do.
          </Notice>
        ) : null}

        {/* Expense / Income / Transfer */}
        <View style={styles.segments}>
          {TYPES.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => {
                if (option.value === 'transfer') leaveCurrency();
                setKind(option.value);
                setProblem(null);
              }}
              style={[styles.segment, kind === option.value && styles.segmentOn]}>
              <Text style={[styles.segmentText, kind === option.value && { color: colors.ink }]}>{option.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* The currency button, then the amount. Tapping the amount brings the number pad back. */}
        <View style={styles.amountRow}>
          {kind === 'transfer' ? null : (
            <Pressable
              onPress={() => setChoosingCurrency((showing) => !showing)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Change the currency"
              style={({ pressed }) => [styles.currencyButton, pressed && { opacity: 0.6 }]}>
              <Text style={styles.currencyButtonText}>{currency?.code ?? HOME_CURRENCY.symbol}</Text>
              <Ionicons name={choosingCurrency ? 'chevron-up' : 'chevron-down'} size={14} color={colors.muted} />
            </Pressable>
          )}
          <Pressable
            onPress={() => setPadOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Change the amount"
            style={styles.amountPress}>
            <Text style={styles.amount} adjustsFontSizeToFit numberOfLines={1}>
              {kind === 'transfer' ? <Text style={styles.amountSymbol}>{HOME_CURRENCY.symbol}</Text> : null}
              {amountText === '' ? '0' : amountText}
            </Text>
          </Pressable>
        </View>

        {/* One line under the amount. The line is always there, even when it is
            empty, so nothing below it jumps under your finger when it changes.
            - Before anything is typed: the links to fill the entry in from a bank
              alert or from a photo of a receipt. (The first used to be an icon in
              the top corner, where Expo Go's own round tools button covers it.)
            - With the number pad put away: how to get it back. */}
        <View style={styles.underAmount}>
          {!existing && cameFrom !== 'alert' && cameFrom !== 'receipt' && amountText === '' ? (
            <View style={styles.fillLinks}>
              <Pressable
                onPress={() => router.replace('/alert')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Read a bank alert"
                style={({ pressed }) => [styles.alertLink, pressed && { opacity: 0.6 }]}>
                <Ionicons name="clipboard-outline" size={16} color={colors.green} />
                <Text style={styles.alertLinkText}>Fill in from a bank alert</Text>
              </Pressable>
              <Pressable
                onPress={() => router.replace('/receipt')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Read a receipt photo"
                style={({ pressed }) => [styles.alertLink, pressed && { opacity: 0.6 }]}>
                <Ionicons name="camera-outline" size={16} color={colors.green} />
                <Text style={styles.alertLinkText}>or a receipt</Text>
              </Pressable>
            </View>
          ) : padOpen ? null : (
            <Text style={styles.amountHint}>Tap the amount to change it</Text>
          )}
        </View>

        {/* The currencies to pick from. Shown only after a tap on the currency button. */}
        {choosingCurrency && kind !== 'transfer' ? (
          <ChipRow selectedIndex={currency ? currencyList.findIndex((c) => c.code === currency.code) + 1 : 0}>
            <Chip label={`${HOME_CURRENCY.symbol} · home`} selected={!currency} onPress={() => pickCurrency(null)} />
            {currencyList.map((c) => (
              <Chip
                key={c.code}
                label={`${c.code} · ${c.name}`}
                selected={c.code === currency?.code}
                onPress={() => pickCurrency(c.code)}
              />
            ))}
          </ChipRow>
        ) : null}

        {/* Paid in another currency: what it cost in S$. Either box will do.
            A grey number is worked out for you. Type over it to change it. */}
        {currency ? (
          <View style={styles.fxBox}>
            <View style={styles.fxRow}>
              <View style={styles.fxField}>
                <Text style={type.label}>Cost in {HOME_CURRENCY.symbol}</Text>
                <TextInput
                  value={homeText}
                  onChangeText={(text) => {
                    setHomeText(text);
                    setRateText('');
                    setKeptRate(null);
                    setProblem(null);
                  }}
                  placeholder={workedOutHome ? centsToInput(workedOutHome) : '0.00'}
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={14}
                  accessibilityLabel="Cost in home currency"
                  style={styles.fxInput}
                />
              </View>
              <View style={styles.fxField}>
                <Text style={type.label}>
                  {HOME_CURRENCY.symbol}1 = how many {currency.code}
                </Text>
                <TextInput
                  value={rateText}
                  onChangeText={(text) => {
                    setRateText(text);
                    setHomeText('');
                    setKeptRate(null);
                    setProblem(null);
                  }}
                  placeholder={
                    impliedRate
                      ? rateNumber(impliedRate, currency.code)
                      : rememberedRate
                        ? rateNumber(rememberedRate, currency.code)
                        : 'Rate'
                  }
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={14}
                  accessibilityLabel="Exchange rate"
                  style={styles.fxInput}
                />
              </View>
            </View>
            {/* This line has room for three lines of text whatever it says. The
                day's rate arrives a moment after the currency is picked, and
                nothing below may move under a finger when it does. */}
            <Text style={[type.small, styles.fxHint]}>
              {homeCents
                ? `Counts as ${formatCents(homeCents)} in your budget.${
                    homeText === '' && rateText === '' && rememberedRate
                      ? ` That uses ${
                          rateFrom === 'before'
                            ? 'the same rate as before'
                            : rateFrom === 'online' && dayRate.found
                              ? `the rate for ${dateLabel(dayRate.found.date)} from ${RATE_SOURCE}`
                              : `the rate of your last ${currency.code} entry`
                        } (${rateLabel(rememberedRate, currency.code)}). Type in either box to change it.`
                      : impliedRate
                        ? ` That is ${rateLabel(impliedRate, currency.code)}.`
                        : ''
                  }`
                : rememberedRate && rateFrom === 'online' && dayRate.found
                  ? `${rateLabel(rememberedRate, currency.code)} on ${dateLabel(dayRate.found.date)}, from ${RATE_SOURCE}. Enter the amount, or type what it cost in ${HOME_CURRENCY.symbol}.`
                  : `Type what it cost in ${HOME_CURRENCY.symbol}, or a rate. Only the ${HOME_CURRENCY.symbol} amount counts in your budget.${
                      dayRate.failed && !rememberedRate ? ' The day’s rate could not be looked up.' : ''
                    }`}
            </Text>
          </View>
        ) : null}

        {/* Everything below the amount. A touch anywhere in here means you have
            moved on from typing the amount, so the number pad steps aside.
            (Returning false lets the touch carry on to whatever was touched.) */}
        <View
          style={styles.form}
          onStartShouldSetResponderCapture={() => {
            if (amountText !== '') setPadOpen(false);
            return false;
          }}>
        {accounts.length === 0 ? (
          <Notice>
            Add an account first, on the Accounts tab. An entry needs to know which account the money moved in.
          </Notice>
        ) : null}

        <View>
          <Label>{kind === 'income' ? 'Into' : kind === 'transfer' ? 'From' : 'Paid from'}</Label>
          <ChipRow selectedIndex={fromChoices.findIndex((a) => a.id === accountId)}>
            {fromChoices.map((account) => (
              <Chip
                key={account.id}
                emoji={isPerson(account) ? '🧑' : undefined}
                label={isPerson(account) && kind === 'expense' ? `${account.name} paid` : account.name}
                selected={account.id === accountId}
                onPress={() => {
                  setAccountId(account.id);
                  if (account.id === toAccountId) setToAccountId(null);
                }}
              />
            ))}
          </ChipRow>
          {kind === 'expense' && isPerson(from) ? (
            <Text style={[type.small, styles.hint]}>
              {from?.name} paid for this, so you owe {from?.name} this amount. Enter only your own share.
            </Text>
          ) : null}
          {kind === 'income' && people.length > 0 ? (
            <Pressable onPress={startPayback} accessibilityRole="button" style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <Text style={[type.small, styles.hint]}>
                Is someone paying you back? That is not income.{' '}
                <Text style={styles.linkText}>Tap here to record a payback.</Text>
              </Text>
            </Pressable>
          ) : null}
        </View>

        {kind === 'transfer' ? (
          <View>
            <Label>To</Label>
            <ChipRow selectedIndex={toChoices.findIndex((a) => a.id === toAccountId)}>
              {toChoices.map((account) => (
                <Chip
                  key={account.id}
                  emoji={isPerson(account) ? '🧑' : undefined}
                  label={account.name}
                  selected={account.id === toAccountId}
                  onPress={() => setToAccountId(account.id)}
                />
              ))}
            </ChipRow>
            {paybackHint ? <Text style={[type.small, styles.hint]}>{paybackHint}</Text> : null}
          </View>
        ) : null}

        {needsBucket ? (
          <View>
            <Label>{kind === 'transfer' ? 'Paid from bucket' : 'Bucket'}</Label>
            <ChipRow selectedIndex={bucketChoices.findIndex((b) => b.id === bucketId)}>
              {bucketChoices.map((bucket) => (
                <Chip
                  key={bucket.id}
                  emoji={bucket.emoji}
                  label={bucket.name}
                  selected={bucket.id === bucketId}
                  onPress={() => setBucketId(bucket.id)}
                />
              ))}
            </ChipRow>
            {buckets.length === 0 ? <Text style={type.small}>Add a bucket first, on the Plan tab.</Text> : null}
            {kind === 'transfer' ? (
              <Text style={[type.small, styles.hint]}>
                Money you move into investments counts in your budget, so a bucket pays for it.
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.detailRow}>
          <TextInput
            value={payee}
            onChangeText={setPayee}
            placeholder={kind === 'income' ? 'From whom? (optional)' : kind === 'transfer' ? 'Note (optional)' : 'Where? (optional)'}
            placeholderTextColor={colors.muted}
            maxLength={60}
            returnKeyType="done"
            style={styles.payee}
          />
          <View style={styles.dateBox}>
            <Pressable onPress={() => setDate(addDays(date, -1))} hitSlop={8} accessibilityLabel="Earlier day">
              <Ionicons name="chevron-back" size={18} color={colors.ink} />
            </Pressable>
            <Text style={styles.dateText}>{dayLabel(date, today)}</Text>
            <Pressable
              onPress={() => setDate(addDays(date, 1))}
              disabled={date >= today}
              hitSlop={8}
              accessibilityLabel="Later day">
              <Ionicons name="chevron-forward" size={18} color={date >= today ? colors.line : colors.ink} />
            </Pressable>
          </View>
        </View>

        {/* Places typed before. Tap one and it is filled in, with the bucket used there last time. */}
        {places.length > 0 ? (
          <ChipRow>
            {places.map((place) => (
              <Chip key={place.name} label={place.name} selected={false} onPress={() => pickPlace(place)} />
            ))}
          </ChipRow>
        ) : null}

        {canSplit ? (
          <View>
            <Label>Split with</Label>
            <ChipRow>
              {people.map((person) => (
                <Chip
                  key={person.id}
                  emoji="🧑"
                  label={person.name}
                  selected={splitIds.includes(person.id)}
                  onPress={() => togglePerson(person.id)}
                />
              ))}
              <Chip
                label="+ Person"
                selected={false}
                onPress={() => router.push({ pathname: '/account/[id]', params: { id: 'new', kind: 'person' } })}
              />
            </ChipRow>

            {splitPeople.length > 0 ? (
              <View style={styles.splitBox}>
                {splitPeople.map((person) => {
                  const even = split?.shares.find((s) => s.personId === person.id)?.cents ?? 0;
                  return (
                    <View key={person.id} style={styles.splitRow}>
                      <Text style={[type.body, styles.splitName]} numberOfLines={1}>
                        {person.name} owes you
                      </Text>
                      <TextInput
                        value={shareTexts[person.id] ?? ''}
                        onChangeText={(text) => {
                          setShareTexts((all) => ({ ...all, [person.id]: text }));
                          setProblem(null);
                        }}
                        // With nothing typed, the box shows the even share in grey.
                        placeholder={centsToInput(even)}
                        placeholderTextColor={colors.muted}
                        keyboardType="decimal-pad"
                        returnKeyType="done"
                        accessibilityLabel={`${person.name}'s share`}
                        style={styles.splitInput}
                      />
                    </View>
                  );
                })}
                <View style={styles.oweAll}>
                  <Chip
                    label="They owe all"
                    selected={theyOweAll}
                    onPress={() => {
                      setTheyOweAll((on) => !on);
                      setProblem(null);
                    }}
                  />
                </View>
                {split ? (
                  <Text style={type.small}>
                    {split.mineCents === 0
                      ? 'None of this is your own spending.'
                      : `Your own share is ${formatCents(split.mineCents)}.`}{' '}
                    The whole bill leaves the bucket for now. Each share goes back into it when that person pays
                    you. A grey amount is worked out for you. Type over it to set that share yourself.
                    {currency ? ` Shares are in ${HOME_CURRENCY.symbol}.` : ''}
                  </Text>
                ) : (
                  <Text style={[type.small, { color: colors.red }]}>
                    {sharesAreNumbers
                      ? 'The shares add up to more than the bill.'
                      : 'Enter each share as a number, such as 12 or 12.50.'}
                  </Text>
                )}
              </View>
            ) : null}
          </View>
        ) : null}

        {needsBucket ? (
          <View>
            <Label>Whose spending</Label>
            <ChipRow>
              {WHOSE_CHOICES.map((choice) => (
                <Chip
                  key={choice.value}
                  label={choice.label}
                  selected={whoseShown === choice.value}
                  onPress={() => setWhosePicked(choice.value)}
                />
              ))}
            </ChipRow>
            <Text style={[type.small, styles.hint]}>
              Mine is just for you. Ours is shared. It is only a label.
            </Text>
          </View>
        ) : null}

        {existing?.statementDate ? (
          <Text style={type.small}>
            ✓ Seen on a statement. Changing the amount, the date or the account takes the tick off.
          </Text>
        ) : null}

        {problem ? <Notice tone="bad">{problem}</Notice> : null}

        {existing ? (
          <ConfirmButton label="Delete this entry" confirmLabel="Tap again to delete" onConfirm={() => run(remove)} />
        ) : null}
        </View>
      </Scroll>

      {/* The pad steps aside while the phone keyboard is up, so the two never fight for space. */}
      <View style={styles.bottom}>
        {padOpen && !keyboardOpen ? (
          <>
            {/* The number pad covers the lower half of the form. "Done" puts it away. */}
            <Pressable
              onPress={() => setPadOpen(false)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Hide the number pad"
              style={({ pressed }) => [styles.padDone, pressed && { opacity: 0.6 }]}>
              <Text style={styles.padDoneText}>Done</Text>
              <Ionicons name="chevron-down" size={16} color={colors.green} />
            </Pressable>
            <NumberPad onKey={typeAmount} />
          </>
        ) : null}
        <Button label={existing ? 'Save changes' : 'Save'} onPress={() => run(save)} disabled={busy} />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: space.lg },
  segments: { flexDirection: 'row', backgroundColor: colors.tile, borderRadius: radius.md, padding: 4 },
  segment: { flex: 1, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.card },
  segmentText: { fontFamily: font.semibold, fontSize: 14, color: colors.muted },
  amount: {
    fontFamily: font.bold, fontSize: 48, color: colors.ink, textAlign: 'center',
    fontVariant: ['tabular-nums'], paddingVertical: space.xs,
  },
  amountSymbol: { fontFamily: font.semibold, fontSize: 24, color: colors.muted },
  // The currency button sits left of the amount. Both are centred as one group.
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  amountPress: { flexShrink: 1 },
  currencyButton: {
    flexDirection: 'row', alignItems: 'center', gap: 2, height: 32, paddingHorizontal: 10,
    borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card,
  },
  currencyButtonText: { fontFamily: font.semibold, fontSize: 15, color: colors.ink },
  fxBox: { gap: space.sm },
  // Three lines of small text (18 each), always. See the note where it is used.
  fxHint: { minHeight: 54 },
  fxRow: { flexDirection: 'row', gap: space.sm },
  fxField: { flex: 1, gap: 4 },
  fxInput: {
    height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card,
    paddingHorizontal: space.md, fontFamily: font.medium, fontSize: 16, color: colors.ink,
  },
  amountHint: { fontFamily: font.regular, fontSize: 12, color: colors.muted, textAlign: 'center' },
  // A fixed height, and pulled up a little so it sits close under the amount.
  underAmount: { height: 22, alignItems: 'center', justifyContent: 'center', marginTop: -space.md },
  // The form keeps the same spacing between its parts as the rest of the screen.
  form: { gap: space.lg },
  hint: { paddingTop: space.sm },
  linkText: { fontFamily: font.semibold, color: colors.green },
  // The two links sit side by side on the one line under the amount.
  fillLinks: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg },
  alertLink: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    alignSelf: 'center',
  },
  alertLinkText: { fontFamily: font.semibold, fontSize: 14, color: colors.green },
  oweAll: { flexDirection: 'row' },
  splitBox: {
    marginTop: space.sm, padding: space.md, gap: space.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card,
  },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  splitName: { flex: 1 },
  splitInput: {
    width: 110, height: 40, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.bg, paddingHorizontal: space.sm, textAlign: 'right',
    fontFamily: font.medium, fontSize: 15, color: colors.ink,
  },
  detailRow: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  payee: {
    flex: 1, minWidth: 0, height: 46, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.card, paddingHorizontal: space.md,
    fontFamily: font.regular, fontSize: 15, color: colors.ink,
  },
  dateBox: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 46, paddingHorizontal: space.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card,
  },
  dateText: { fontFamily: font.medium, fontSize: 14, color: colors.ink, minWidth: 72, textAlign: 'center' },
  bottom: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm },
  padDone: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
  padDoneText: { fontFamily: font.semibold, fontSize: 14, color: colors.green },
});
