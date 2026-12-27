/**
 * ACCOUNTS  ("where does the money sit?")
 *
 * Every account with its balance, and net worth on top. Everyday accounts
 * are part of the budget. Investment accounts are listed apart, because
 * their value is not money to spend. An investment shows what it is WORTH:
 * the value you last saved for it (see engine/worth.ts).
 *
 * People you split bills with are listed here too. Each has a tab: what
 * they owe you, or what you owe them.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Divider, Label, Page, Scroll, TabTitle } from '@/components/ui';
import { accountBalances, moneySummary } from '@/engine/budget';
import { dateLabel } from '@/engine/dates';
import { formatCents, formatSigned } from '@/engine/money';
import { isInBudget, isPerson, type Account, type AccountKind } from '@/engine/types';
import { accountWorthOn, valuationOn, worthByDay, worthByMonth, worthOn } from '@/engine/worth';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

const KIND: Record<AccountKind, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  bank: { label: 'Bank', icon: 'business-outline' },
  cash: { label: 'Cash', icon: 'cash-outline' },
  card: { label: 'Card', icon: 'card-outline' },
  investment: { label: 'Investment', icon: 'trending-up-outline' },
  person: { label: 'Person', icon: 'person-outline' },
};

/** The small line under a person's name: who owes whom. */
function tabWords(balance: number): string {
  if (balance > 0) return 'owes you';
  if (balance < 0) return 'you owe';
  return 'all settled';
}

export default function AccountsScreen() {
  const { ledger, today } = useStore();
  const summary = useMemo(() => moneySummary(ledger), [ledger]);
  const worth = useMemo(() => worthOn(ledger), [ledger]);
  // How net worth moved since yesterday and since the end of last month. Null on the very first day or month.
  const sinceYesterday = useMemo(() => worthByDay(ledger, today, 1)[0]?.changeCents ?? null, [ledger, today]);
  const thisMonth = useMemo(() => worthByMonth(ledger, today, 1)[0]?.changeCents ?? null, [ledger, today]);

  // What each row shows. An everyday account shows its balance. An investment
  // shows what it is worth, with a few words on where that number comes from.
  const { balances, notes } = useMemo(() => {
    const amounts = new Map(accountBalances(ledger));
    const words = new Map<string, string>();
    for (const account of ledger.accounts) {
      if (isPerson(account) || isInBudget(account)) continue;
      amounts.set(account.id, accountWorthOn(ledger, account));
      const typed = valuationOn(ledger, account.id);
      words.set(account.id, typed ? `Value saved for ${dateLabel(typed.date)}` : 'What you put in');
    }
    return { balances: amounts, notes: words };
  }, [ledger]);

  const open = ledger.accounts.filter((a) => !a.archived);
  const people = open.filter(isPerson);
  const everyday = open.filter((a) => isInBudget(a) && !isPerson(a));
  const investments = open.filter((a) => !isInBudget(a));
  // Closed accounts stay listed, so nothing is ever counted without being shown.
  const closed = ledger.accounts.filter((a) => a.archived);

  return (
    <Page>
      <TabTitle title="Accounts" />
      <Scroll>
        <Card>
          <Text style={type.label}>Net worth</Text>
          <Text
            style={[type.hero, worth.netWorthCents < 0 && { color: colors.red }]}
            adjustsFontSizeToFit
            numberOfLines={1}>
            {formatCents(worth.netWorthCents)}
          </Text>
          <Text style={type.small}>Everything you own minus everything you owe.</Text>
          {sinceYesterday !== null || thisMonth !== null ? (
            <Text style={[type.small, styles.moved]}>
              {[
                sinceYesterday !== null ? `${changeWords(sinceYesterday)} since yesterday` : null,
                thisMonth !== null ? `${changeWords(thisMonth)} this month` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {/* One total to a line. Side by side, a large amount broke in two on a small phone. */}
          <View style={styles.totals}>
            <View style={styles.total}>
              <Text style={type.label}>In budget</Text>
              <Text style={type.amount}>{formatCents(summary.inBudgetCents)}</Text>
            </View>
            {/* Money others owe you is yours, but it is not in the budget until they pay. */}
            {summary.owedToYouCents > 0 ? (
              <View style={styles.total}>
                <Text style={type.label}>Owed to you</Text>
                <Text style={type.amount}>{formatCents(summary.owedToYouCents)}</Text>
              </View>
            ) : null}
            <View style={styles.total}>
              <Text style={type.label}>Invested</Text>
              <Text style={type.amount}>{formatCents(worth.investedCents)}</Text>
            </View>
          </View>
          {summary.owedToYouCents > 0 ? (
            <Text style={[type.small, styles.owed]}>
              Money owed to you goes back into its bucket when it is paid.
            </Text>
          ) : null}
          {summary.youOweCents > 0 ? (
            <Text style={[type.small, styles.owed]}>
              “In budget” already takes off {formatCents(summary.youOweCents)} that you owe others.
            </Text>
          ) : null}
          {open.length > 0 ? (
            <Button
              kind="quiet"
              label="See how it changed"
              onPress={() => router.push('/worth')}
              style={styles.changes}
            />
          ) : null}
        </Card>

        {open.length === 0 ? (
          <Text style={[type.body, styles.empty]}>
            No accounts yet. Add the places your money sits: a bank account, cash, a card.
          </Text>
        ) : null}

        <Group title="Everyday · in your budget" accounts={everyday} balances={balances} />
        <Group title="Investments · not in your budget" accounts={investments} balances={balances} notes={notes} />
        {investments.length > 0 ? (
          <Text style={type.small}>
            An investment shows the value you last saved for it. Open one to update it: type the value, or open a
            report from IBKR. The app does not fetch prices by itself.
          </Text>
        ) : null}

        <Button kind="quiet" label="Add an account" onPress={() => router.push('/account/new')} />
        {/* The statement check compares an account with the bank's own list. It used to be under More only. */}
        {everyday.length + investments.length > 0 ? (
          <Button kind="quiet" label="Check a statement" onPress={() => router.push('/statement')} />
        ) : null}

        <Group title="People · split bills and paybacks" accounts={people} balances={balances} />
        <Button
          kind="quiet"
          label="Add a person"
          onPress={() => router.push({ pathname: '/account/[id]', params: { id: 'new', kind: 'person' } })}
        />

        <Group title="Closed" accounts={closed} balances={balances} notes={notes} />
      </Scroll>
    </Page>
  );
}

/** "+S$50.00", "−S$50.00" or "No change". */
function changeWords(cents: number): string {
  return cents === 0 ? 'No change' : formatSigned(cents);
}

function Group({
  title, accounts, balances, notes,
}: {
  title: string;
  accounts: Account[];
  balances: Map<string, number>;
  /** Words under an account's name, in place of its type. Used for investments. */
  notes?: Map<string, string>;
}) {
  if (accounts.length === 0) return null;
  return (
    <View>
      <Label>{title}</Label>
      <Card style={styles.list}>
        {accounts.map((account, index) => {
          const balance = balances.get(account.id) ?? 0;
          return (
            <View key={account.id}>
              {index > 0 ? <Divider /> : null}
              <Pressable
                onPress={() => router.push({ pathname: '/account/[id]', params: { id: account.id } })}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
                <View style={styles.icon}>
                  <Ionicons name={KIND[account.kind].icon} size={20} color={colors.ink} />
                </View>
                <View style={styles.rowMiddle}>
                  <View style={styles.nameLine}>
                    <Text style={[type.bodyStrong, styles.name]} numberOfLines={1}>
                      {account.name}
                    </Text>
                    {account.joint ? <Text style={styles.pill}>Joint</Text> : null}
                  </View>
                  <Text style={type.small}>
                    {isPerson(account) ? tabWords(balance) : (notes?.get(account.id) ?? KIND[account.kind].label)}
                    {account.kind === 'card' && balance < 0 ? ' · you owe' : ''}
                  </Text>
                </View>
                {/* A person's tab shows the amount without a minus: the words say which way it runs. */}
                <Text style={[type.amount, balance < 0 && { color: colors.red }]}>
                  {formatCents(isPerson(account) ? Math.abs(balance) : balance)}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  totals: { marginTop: space.lg, gap: space.sm },
  total: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  owed: { marginTop: space.md },
  moved: { marginTop: space.xs },
  changes: { marginTop: space.lg },
  empty: { color: colors.muted, textAlign: 'center', paddingVertical: space.lg },
  list: { paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  icon: {
    width: 40, height: 40, borderRadius: 12, backgroundColor: colors.tile,
    alignItems: 'center', justifyContent: 'center',
  },
  rowMiddle: { flex: 1, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1 },
  pill: {
    fontFamily: font.semibold, fontSize: 11, color: colors.green, backgroundColor: colors.greenSoft,
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, overflow: 'hidden',
  },
});
