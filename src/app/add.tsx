/**
 * ADD  (and edit)
 *
 * One screen for the three things that can happen to money:
 * - Expense: money out, from an account, charged to a bucket.
 * - Income: money in, to an account. It lands in Left to assign.
 * - Transfer: money moved between two of your own accounts.
 *
 * Opened with no id, it adds a new entry. Opened with an id (by tapping an
 * entry in Activity), it edits or deletes that entry.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { NumberPad } from '@/components/number-pad';
import { Button, Chip, ChipRow, ConfirmButton, Label, Notice, Page, Scroll, TopBar } from '@/components/ui';
import { addDays, dayLabel, todayLocal } from '@/engine/dates';
import { pressKey } from '@/engine/keypad';
import { centsToInput, HOME_CURRENCY, parseCents } from '@/engine/money';
import { transferNeedsBucket } from '@/engine/rules';
import { isInBudget, type Ledger, type Txn, type TxnType } from '@/engine/types';
import { newId, useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

const TYPES: { value: TxnType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];

/**
 * The account a new entry starts on: the everyday account used most recently,
 * because it is usually the same one again.
 */
function usualAccountId(ledger: Ledger): string | null {
  const open = ledger.accounts.filter((a) => !a.archived);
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
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { ledger, saveTxn, removeTxn } = useStore();
  const existing = id ? ledger.txns.find((t) => t.id === id) : undefined;
  const today = todayLocal();

  // A new entry gets its id once, here. If Save is tapped twice, both taps
  // carry the same id, so the second tap updates the row instead of adding one.
  const [txnId] = useState(() => existing?.id ?? newId());
  const [kind, setKind] = useState<TxnType>(existing?.type ?? 'expense');
  const [amountText, setAmountText] = useState(existing ? centsToInput(existing.amountCents) : '');
  const [bucketId, setBucketId] = useState<string | null>(existing?.bucketId ?? null);
  const [pickedAccountId, setAccountId] = useState<string | null>(existing?.accountId ?? usualAccountId(ledger));
  const [startAccountId] = useState(pickedAccountId);
  const [toAccountId, setToAccountId] = useState<string | null>(existing?.toAccountId ?? null);
  const [payee, setPayee] = useState(existing?.payee ?? '');
  const [date, setDate] = useState(existing?.date ?? today);
  const [typing, setTyping] = useState(false); // true while the phone keyboard is up
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // An entry being edited keeps showing an account or bucket it already uses, even one closed since.
  const accounts = ledger.accounts.filter(
    (a) => !a.archived || a.id === existing?.accountId || a.id === existing?.toAccountId
  );
  const buckets = ledger.buckets.filter((b) => !b.archived || b.id === existing?.bucketId);

  // Spending can only come from an everyday account. Whatever was selected
  // when the screen opened is listed first.
  const fromChoices = firstOf(kind === 'expense' ? accounts.filter(isInBudget) : accounts, startAccountId);
  // If the picked account is not on offer for this kind of entry, nothing is selected.
  // (Example: an investment account was picked, then the entry was switched to Expense.)
  const accountId = fromChoices.some((a) => a.id === pickedAccountId) ? pickedAccountId : null;
  const toChoices = firstOf(accounts.filter((a) => a.id !== accountId), existing?.toAccountId);

  const from = accounts.find((a) => a.id === accountId);
  const to = accounts.find((a) => a.id === toAccountId);
  const needsBucket = kind === 'expense' || (kind === 'transfer' && transferNeedsBucket(from, to));
  // For money going into investments, a bucket named like "Investing" is the likely one, so it leads.
  const likelyBucketId =
    existing?.bucketId ??
    (kind === 'transfer' ? buckets.find((b) => b.name.toLowerCase().includes('invest'))?.id : undefined);
  const bucketChoices = firstOf(buckets, likelyBucketId);

  async function save() {
    const amountCents = parseCents(amountText);
    if (amountCents === null || amountCents === 0) return setProblem('Enter an amount above zero.');
    if (!accountId) return setProblem('Choose an account.');

    const txn: Txn = {
      id: txnId,
      type: kind,
      date,
      amountCents,
      accountId,
      toAccountId,
      bucketId,
      payee,
      note: existing?.note ?? '',
      foreignCurrency: existing?.foreignCurrency ?? null,
      foreignCents: existing?.foreignCents ?? null,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };

    setSaving(true);
    const refusal = await saveTxn(txn);
    setSaving(false);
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

  if (id && !existing) {
    return (
      <Page bottomInset>
        <TopBar title="Entry" onClose={() => router.back()} />
        <Scroll>
          <Notice>This entry no longer exists.</Notice>
        </Scroll>
      </Page>
    );
  }

  return (
    <Page bottomInset>
      <TopBar title={existing ? 'Edit entry' : 'Add'} onClose={() => router.back()} />

      <Scroll style={styles.content}>
        {/* Expense / Income / Transfer */}
        <View style={styles.segments}>
          {TYPES.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => {
                setKind(option.value);
                setProblem(null);
              }}
              style={[styles.segment, kind === option.value && styles.segmentOn]}>
              <Text style={[styles.segmentText, kind === option.value && { color: colors.ink }]}>{option.label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.amount} adjustsFontSizeToFit numberOfLines={1}>
          <Text style={styles.amountSymbol}>{HOME_CURRENCY.symbol}</Text>
          {amountText === '' ? '0' : amountText}
        </Text>

        {accounts.length === 0 ? (
          <Notice>
            Add an account first, on the Accounts tab. An entry needs to know which account the money moved in.
          </Notice>
        ) : null}

        <View>
          <Label>{kind === 'income' ? 'Into' : kind === 'transfer' ? 'From' : 'Paid from'}</Label>
          <ChipRow>
            {fromChoices.map((account) => (
              <Chip
                key={account.id}
                label={account.name}
                selected={account.id === accountId}
                onPress={() => {
                  setAccountId(account.id);
                  if (account.id === toAccountId) setToAccountId(null);
                }}
              />
            ))}
          </ChipRow>
        </View>

        {kind === 'transfer' ? (
          <View>
            <Label>To</Label>
            <ChipRow>
              {toChoices.map((account) => (
                <Chip
                  key={account.id}
                  label={account.name}
                  selected={account.id === toAccountId}
                  onPress={() => setToAccountId(account.id)}
                />
              ))}
            </ChipRow>
          </View>
        ) : null}

        {needsBucket ? (
          <View>
            <Label>{kind === 'transfer' ? 'Paid from bucket' : 'Bucket'}</Label>
            <ChipRow>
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
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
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

        {problem ? <Notice tone="bad">{problem}</Notice> : null}

        {existing ? (
          <ConfirmButton label="Delete this entry" confirmLabel="Tap again to delete" onConfirm={remove} />
        ) : null}
      </Scroll>

      {/* The pad steps aside while the phone keyboard is up, so the two never fight for space. */}
      <View style={styles.bottom}>
        {typing ? null : <NumberPad onKey={(key) => setAmountText((text) => pressKey(text, key))} />}
        <Button label={existing ? 'Save changes' : 'Save'} onPress={save} disabled={saving} />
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
    fontVariant: ['tabular-nums'], paddingVertical: space.sm,
  },
  amountSymbol: { fontFamily: font.semibold, fontSize: 24, color: colors.muted },
  hint: { paddingTop: space.sm },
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
});
