/**
 * ACCOUNT or PERSON  (new or edit)
 *
 * Opened as /account/new to add an account, or /account/<id> to change it
 * or close it.
 *
 * The starting balance IS the money your plan starts with. There is no
 * second "how much money do you have?" question anywhere in the app.
 *
 * The same screen adds and edits a PERSON you split bills with (opened as
 * /account/new?kind=person). A person only has a name. Their tab always
 * starts at zero and is worked out from the entries.
 */

import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Chip, ConfirmButton, Field, Label, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { accountBalances, accountHasHistory } from '@/engine/budget';
import { dateLabel, monthOf } from '@/engine/dates';
import { centsToInput, formatCents, parseCents } from '@/engine/money';
import { openingQuestion } from '@/engine/rules';
import { PERSON_START, type AccountKind } from '@/engine/types';
import { accountWorthOn, valuationOn } from '@/engine/worth';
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
  const { id, kind: askedKind } = useLocalSearchParams<{ id: string; kind?: string }>();
  const { ledger, today, saveAccount, removeAccount, reopenAccount } = useStore();
  const existing = id === 'new' ? undefined : ledger.accounts.find((a) => a.id === id);

  const [accountId] = useState(() => existing?.id ?? newId());
  const [name, setName] = useState(existing?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(existing?.kind ?? (askedKind === 'person' ? 'person' : 'bank'));
  const isPersonForm = kind === 'person';
  const [joint, setJoint] = useState(existing?.joint ?? false);
  // A card's debt is stored as a minus amount, but people type "I owe 200", so show it without the minus.
  const [openingText, setOpeningText] = useState(
    existing && existing.openingCents !== 0 ? centsToInput(Math.abs(existing.openingCents)) : ''
  );
  // A new account's balance is as of a day: today, or the 1st of this month
  // for someone who wants to enter this month's spending from the start.
  const [fromMonthStart, setFromMonthStart] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, run } = useBusy();

  const monthStart = `${monthOf(today)}-01`;
  const openingDate = existing?.openingDate ?? (fromMonthStart ? monthStart : today);
  const hasHistory = existing ? accountHasHistory(ledger, existing.id) : false;
  const balance = existing ? (accountBalances(ledger).get(existing.id) ?? 0) : 0;
  const canBeJoint = kind === 'bank' || kind === 'cash';
  // An investment account that is already saved has a value as well as a balance.
  // The balance is what you put in. The value is what you last typed for it.
  const investment = existing && existing.kind === 'investment' ? existing : null;
  const worth = investment ? accountWorthOn(ledger, investment) : 0;
  const typedValue = investment ? valuationOn(ledger, investment.id) : null;

  async function save() {
    const typed = parseCents(openingText === '' ? '0' : openingText);
    if (typed === null) return setProblem('Enter the amount as a number, such as 1250 or 1250.50.');
    // What is owed on a card is stored as a minus amount.
    const openingCents = kind === 'card' ? -typed : typed;

    const refusal = await saveAccount({
      id: accountId,
      name,
      kind,
      joint: canBeJoint && joint,
      // A person's tab always starts at zero, with no "as of" day.
      openingCents: isPersonForm ? 0 : openingCents,
      openingDate: isPersonForm ? PERSON_START : openingDate,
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

  if (isPersonForm) {
    // Words for the tab: above zero they owe you, below zero you owe them.
    const tabLine =
      balance > 0
        ? `${name || 'They'} owes you ${formatCents(balance)}. It goes back into its bucket when you are paid back.`
        : balance < 0
          ? `You owe ${name || 'them'} ${formatCents(-balance)}.`
          : 'All settled. Nobody owes anything.';
    const openAdd = (params: Record<string, string>) => router.push({ pathname: '/add', params });

    return (
      <Page bottomInset>
        <TopBar title={existing ? 'Person' : 'New person'} onClose={() => router.back()} />
        <Scroll>
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="Such as: Sam"
            maxLength={30}
            autoFocus={!existing}
            returnKeyType="done"
          />
          <Text style={type.small}>
            A person you split bills with. The app keeps a tab for them: what they owe you, or what you owe them.
            To split a bill, add an expense and pick them under “Split with”.
          </Text>

          {problem ? <Notice tone="bad">{problem}</Notice> : null}
          <Button label="Save" onPress={() => run(save)} disabled={busy} />

          {existing && !existing.archived ? (
            <View style={styles.remove}>
              <Notice tone={balance === 0 ? 'good' : 'info'}>{tabLine}</Notice>
              <Button
                kind="quiet"
                label={`${existing.name} paid me back`}
                onPress={() =>
                  openAdd({
                    type: 'transfer',
                    accountId: existing.id,
                    ...(balance > 0 ? { amount: centsToInput(balance) } : {}),
                  })
                }
              />
              <Button
                kind="quiet"
                label={`I paid ${existing.name} back`}
                onPress={() =>
                  openAdd({
                    type: 'transfer',
                    toAccountId: existing.id,
                    ...(balance < 0 ? { amount: centsToInput(-balance) } : {}),
                  })
                }
              />
              <Button
                kind="quiet"
                label={`${existing.name} paid for something of mine`}
                onPress={() => openAdd({ type: 'expense', accountId: existing.id })}
              />
            </View>
          ) : null}

          {existing?.archived ? (
            <View style={styles.remove}>
              <Notice>
                This person was removed. They are hidden from the lists
                {balance === 0 ? '.' : `, but their tab is at ${formatCents(Math.abs(balance))} because an old entry was changed.`}
              </Notice>
              <Button
                kind="quiet"
                label="Bring this person back"
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    const refusal = await reopenAccount(accountId);
                    if (refusal) return setProblem(refusal);
                    router.back();
                  })
                }
              />
            </View>
          ) : existing ? (
            <View style={styles.remove}>
              <Text style={type.small}>
                {hasHistory
                  ? 'Removing hides the person. Their tab must be at zero first. Past entries stay in Activity.'
                  : 'This person has no entries, so they can be deleted completely.'}
              </Text>
              <ConfirmButton
                label={hasHistory ? 'Remove this person' : 'Delete this person'}
                confirmLabel={hasHistory ? 'Tap again to remove' : 'Tap again to delete'}
                onConfirm={() => run(remove)}
              />
            </View>
          ) : null}
        </Scroll>
      </Page>
    );
  }

  return (
    <Page bottomInset>
      <TopBar title={existing ? 'Edit account' : 'New account'} onClose={() => router.back()} />
      <Scroll>
        {/* Updating the value is what you come here for most often, so it sits on top. */}
        {investment && !investment.archived ? (
          <Card>
            <Text style={type.label}>Worth now</Text>
            <Text style={type.heading}>{formatCents(worth)}</Text>
            <Text style={type.small}>
              {typedValue
                ? `From the value you typed for ${dateLabel(typedValue.date)}.`
                : 'No value typed yet, so this is what you have put in.'}
            </Text>
            <Button
              label="Update what it is worth"
              onPress={() => router.push({ pathname: '/value/[accountId]', params: { accountId: investment.id } })}
              style={styles.update}
            />
          </Card>
        ) : null}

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

        {existing ? null : (
          <View>
            <Label>Balance as of</Label>
            <View style={styles.wrap}>
              <Chip label="Today" selected={!fromMonthStart} onPress={() => setFromMonthStart(false)} />
              {monthStart === today ? null : (
                <Chip label={dateLabel(monthStart)} selected={fromMonthStart} onPress={() => setFromMonthStart(true)} />
              )}
            </View>
            <Text style={[type.small, styles.help]}>
              Entries for this account can be dated from this day onward.
            </Text>
          </View>
        )}

        <Field
          label={
            investment
              ? `Starting amount: what it was worth on ${dateLabel(openingDate)}`
              : openingQuestion(kind).replace('today', `on ${dateLabel(openingDate)}`)
          }
          value={openingText}
          onChangeText={setOpeningText}
          placeholder="0.00"
          keyboardType="decimal-pad"
          returnKeyType="done"
        />
        {existing ? (
          <Text style={type.small}>
            {investment
              ? `What you have put in, after all entries: ${formatCents(balance)}`
              : `Balance now, after all entries: ${formatCents(balance)}`}
          </Text>
        ) : null}

        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <Button label="Save" onPress={() => run(save)} disabled={busy} />

        {/* Compare this account with the bank's own list. It also sits under More and on Accounts. */}
        {existing && !existing.archived ? (
          <Button
            kind="quiet"
            label="Check a statement for this account"
            onPress={() => router.push({ pathname: '/statement', params: { accountId: existing.id } })}
          />
        ) : null}

        {existing?.archived ? (
          <View style={styles.remove}>
            <Notice>
              This account is closed. It is hidden from the lists
              {(investment ? worth : balance) === 0
                ? '.'
                : `, but it holds ${formatCents(investment ? worth : balance)} because one of its old entries was changed.`}
            </Notice>
            <Button
              kind="quiet"
              label="Reopen this account"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  const refusal = await reopenAccount(accountId);
                  if (refusal) return setProblem(refusal);
                  router.back();
                })
              }
            />
          </View>
        ) : existing ? (
          <View style={styles.remove}>
            <Text style={type.small}>
              {!hasHistory
                ? 'This account has no entries, so it can be deleted completely.'
                : investment
                  ? 'Closing hides the account. It must be worth nothing first: move the money out, then update its value to 0. Its past entries stay in Activity.'
                  : 'Closing hides the account. It must be empty first. Its past entries stay in Activity.'}
            </Text>
            <ConfirmButton
              label={hasHistory ? 'Close this account' : 'Delete this account'}
              confirmLabel={hasHistory ? 'Tap again to close' : 'Tap again to delete'}
              onConfirm={() => run(remove)}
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
  update: { marginTop: space.md },
});
