/**
 * ACCOUNT  (new or edit)
 *
 * Opened as /account/new to add an account, or /account/<id> to change it
 * or close it.
 *
 * The starting balance IS the money your plan starts with. There is no
 * second "how much money do you have?" question anywhere in the app.
 */

import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Chip, ConfirmButton, Field, Label, Notice, Page, Scroll, TopBar } from '@/components/ui';
import { accountBalances, accountHasHistory } from '@/engine/budget';
import { todayLocal } from '@/engine/dates';
import { centsToInput, formatCents, parseCents } from '@/engine/money';
import { openingQuestion } from '@/engine/rules';
import type { AccountKind } from '@/engine/types';
import { newId, useStore } from '@/store/store';
import { space, type } from '@/theme/type';

const KINDS: { value: AccountKind; label: string; help: string }[] = [
  { value: 'bank', label: 'Bank', help: 'A savings or current account. Its money is part of your budget.' },
  { value: 'cash', label: 'Cash', help: 'Notes and coins in your wallet. Part of your budget.' },
  { value: 'card', label: 'Card', help: 'A credit card. What you owe on it lowers the money you have to assign.' },
  {
    value: 'investment',
    label: 'Investment',
    help: 'Shares, funds or crypto. It counts toward net worth, but it is not money to spend. Only what you move into it counts in your budget.',
  },
];

export default function AccountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ledger, saveAccount, removeAccount } = useStore();
  const existing = id === 'new' ? undefined : ledger.accounts.find((a) => a.id === id);

  const [accountId] = useState(() => existing?.id ?? newId());
  const [name, setName] = useState(existing?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(existing?.kind ?? 'bank');
  const [joint, setJoint] = useState(existing?.joint ?? false);
  // A card's debt is stored as a minus amount, but people type "I owe 200", so show it without the minus.
  const [openingText, setOpeningText] = useState(
    existing && existing.openingCents !== 0 ? centsToInput(Math.abs(existing.openingCents)) : ''
  );
  const [problem, setProblem] = useState<string | null>(null);

  const hasHistory = existing ? accountHasHistory(ledger, existing.id) : false;
  const balance = existing ? (accountBalances(ledger).get(existing.id) ?? 0) : 0;
  const canBeJoint = kind === 'bank' || kind === 'cash';

  async function save() {
    const typed = parseCents(openingText === '' ? '0' : openingText);
    if (typed === null) return setProblem('Enter the amount as a number, such as 1250 or 1250.50.');
    // An existing card that started in credit keeps its plus sign; otherwise a card balance is money owed.
    const startedInCredit = existing?.kind === 'card' && existing.openingCents > 0;
    const openingCents = kind === 'card' && !startedInCredit ? -typed : typed;

    const refusal = await saveAccount({
      id: accountId,
      name,
      kind,
      joint: canBeJoint && joint,
      openingCents,
      openingDate: existing?.openingDate ?? todayLocal(),
      sortOrder: existing?.sortOrder ?? 0, // the store gives a new account its place at the end
      archived: false,
    });
    if (refusal) return setProblem(refusal);
    router.back();
  }

  async function remove() {
    const refusal = await removeAccount(accountId);
    if (refusal) return setProblem(refusal);
    router.back();
  }

  if (id !== 'new' && !existing) {
    return (
      <Page bottomInset>
        <TopBar title="Account" onClose={() => router.back()} />
        <Scroll>
          <Notice>This account no longer exists.</Notice>
        </Scroll>
      </Page>
    );
  }

  return (
    <Page bottomInset>
      <TopBar title={existing ? 'Edit account' : 'New account'} onClose={() => router.back()} />
      <Scroll>
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="Such as: Savings account"
          maxLength={40}
          autoFocus={!existing}
          returnKeyType="done"
        />

        <View>
          <Label>Type</Label>
          {hasHistory ? (
            <Text style={type.body}>
              {KINDS.find((k) => k.value === kind)?.label}. The type can’t be changed once the account has entries.
            </Text>
          ) : (
            <View style={styles.wrap}>
              {KINDS.map((option) => (
                <Chip key={option.value} label={option.label} selected={kind === option.value} onPress={() => setKind(option.value)} />
              ))}
            </View>
          )}
          <Text style={[type.small, styles.help]}>{KINDS.find((k) => k.value === kind)?.help}</Text>
        </View>

        {canBeJoint ? (
          <View>
            <Label>Shared with someone?</Label>
            <View style={styles.wrap}>
              <Chip label="Mine alone" selected={!joint} onPress={() => setJoint(false)} />
              <Chip label="Joint account" selected={joint} onPress={() => setJoint(true)} />
            </View>
            {joint ? (
              <Text style={[type.small, styles.help]}>
                A joint account counts in full, so the app matches the real bank balance.
              </Text>
            ) : null}
          </View>
        ) : null}

        <Field
          label={existing ? `Starting balance · ${openingQuestion(kind).replace('today', 'when you added it')}` : openingQuestion(kind)}
          value={openingText}
          onChangeText={setOpeningText}
          placeholder="0.00"
          keyboardType="decimal-pad"
          returnKeyType="done"
        />
        {existing ? (
          <Text style={type.small}>
            Balance now, after all entries: {formatCents(balance)}
          </Text>
        ) : null}

        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <Button label="Save" onPress={save} />

        {existing ? (
          <View style={styles.remove}>
            <Text style={type.small}>
              {hasHistory
                ? 'Closing hides the account. It must be empty first. Its past entries stay in Activity.'
                : 'This account has no entries, so it can be deleted completely.'}
            </Text>
            <ConfirmButton
              label={hasHistory ? 'Close this account' : 'Delete this account'}
              confirmLabel={hasHistory ? 'Tap again to close' : 'Tap again to delete'}
              onConfirm={remove}
            />
          </View>
        ) : null}
      </Scroll>
    </Page>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  help: { paddingTop: space.sm },
  remove: { gap: space.sm, marginTop: space.xl },
});
