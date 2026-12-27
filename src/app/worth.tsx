/**
 * NET WORTH OVER TIME  ("is it going up or down?")
 *
 * Net worth today, and how it changed day by day and month by month.
 *
 * Nothing on this screen is stored. Each row is worked out from your entries
 * and from the values you saved for your investments (see engine/worth.ts).
 * So if you fix an old entry, every day after it is right again by itself.
 *
 * The app does not fetch share prices by itself. An investment changes on the days
 * you update its value, and stays level in between.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Chip, Divider, Label, Notice, Page, Scroll, TopBar } from '@/components/ui';
import { dateLabel, dayLabel, monthLabel, monthOf } from '@/engine/dates';
import { formatCents, formatSigned } from '@/engine/money';
import { isInBudget, isPerson } from '@/engine/types';
import { accountWorthOn, valuationOn, worthByDay, worthByMonth, type WorthPoint } from '@/engine/worth';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { space, type } from '@/theme/type';

/** How far back each list goes. */
const DAYS = 30;
const MONTHS = 12;

/** Green for up, red for down, grey for no change. */
function changeColor(cents: number | null): string {
  if (cents === null || cents === 0) return colors.muted;
  return cents > 0 ? colors.green : colors.red;
}

/** "+S$50.00", "−S$50.00", "No change", or "Start" for the first day the app knows. */
function changeWords(cents: number | null): string {
  if (cents === null) return 'Start';
  return cents === 0 ? 'No change' : formatSigned(cents);
}

export default function WorthScreen() {
  const { ledger, today } = useStore();
  const [view, setView] = useState<'days' | 'months'>('days');

  const days = useMemo(() => worthByDay(ledger, today, DAYS), [ledger, today]);
  const months = useMemo(() => worthByMonth(ledger, today, MONTHS), [ledger, today]);
  const now = days.length > 0 ? days[days.length - 1] : null;
  const thisMonth = months.length > 0 ? months[months.length - 1] : null;

  const investments = ledger.accounts.filter((a) => !a.archived && !isPerson(a) && !isInBudget(a));
  const hasInvestments = investments.length > 0;

  // Newest first: the row you care about most is at the top.
  const rows = [...(view === 'days' ? days : months)].reverse();
  // The longest bar belongs to the biggest change in the list.
  const biggest = Math.max(1, ...rows.map((row) => Math.abs(row.changeCents ?? 0)));

  const rowTitle = (row: WorthPoint): string => {
    if (view === 'days') return dayLabel(row.date, today);
    const name = monthLabel(monthOf(row.date));
    return row.date === today ? `${name} so far` : name;
  };

  if (!now) {
    return (
      <Page bottomInset>
        <TopBar title="Net worth" onClose={() => router.back()} />
        <Scroll>
          <Notice>Net worth is worked out from your accounts. Add an account first.</Notice>
          <Button label="Add an account" onPress={() => router.push('/account/new')} />
        </Scroll>
      </Page>
    );
  }

  return (
    <Page bottomInset>
      <TopBar title="Net worth" onClose={() => router.back()} />
      <Scroll>
        <Card>
          <Text style={type.label}>Net worth today</Text>
          <Text
            style={[type.hero, now.netWorthCents < 0 && { color: colors.red }]}
            adjustsFontSizeToFit
            numberOfLines={1}>
            {formatCents(now.netWorthCents)}
          </Text>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={type.label}>Since yesterday</Text>
              <Text style={[type.amount, { color: changeColor(now.changeCents) }]}>
                {changeWords(now.changeCents)}
              </Text>
            </View>
            <View style={styles.stat}>
              <Text style={type.label}>This month</Text>
              <Text style={[type.amount, { color: changeColor(thisMonth?.changeCents ?? null) }]}>
                {changeWords(thisMonth?.changeCents ?? null)}
              </Text>
            </View>
          </View>
        </Card>

        <View>
          <Label>What it is made of</Label>
          <Card style={styles.list}>
            <Part label="Everyday accounts" hint="Cash and bank, less what you owe on cards" cents={now.everydayCents} />
            {now.owedToYouCents > 0 ? (
              <Part label="People owe you" cents={now.owedToYouCents} divider />
            ) : null}
            {now.youOweCents > 0 ? <Part label="You owe people" cents={-now.youOweCents} divider /> : null}
            {hasInvestments || now.investedCents !== 0 ? (
              <Part label="Investments" hint="What you last saved for each one" cents={now.investedCents} divider />
            ) : null}
          </Card>
        </View>

        <View>
          <Label>How it changed</Label>
          <View style={styles.chips}>
            <Chip label="By day" selected={view === 'days'} onPress={() => setView('days')} />
            <Chip label="By month" selected={view === 'months'} onPress={() => setView('months')} />
          </View>
        </View>

        <Card style={styles.list}>
          {rows.map((row, index) => (
            <View key={row.date}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.row}>
                <View style={styles.rowLine}>
                  <Text style={[type.bodyStrong, styles.rowTitle]} numberOfLines={1}>
                    {rowTitle(row)}
                  </Text>
                  <Text style={type.amount}>{formatCents(row.netWorthCents)}</Text>
                </View>
                <View style={styles.rowLine}>
                  <Text style={[type.small, styles.rowTitle]} numberOfLines={1}>
                    {hasInvestments ? `Investments ${formatCents(row.investedCents)}` : ' '}
                  </Text>
                  <Text style={[type.small, styles.change, { color: changeColor(row.changeCents) }]}>
                    {changeWords(row.changeCents)}
                  </Text>
                </View>
                {/* The bar shows how big this change is next to the biggest one in the list. */}
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${(Math.abs(row.changeCents ?? 0) / biggest) * 100}%`,
                        backgroundColor: (row.changeCents ?? 0) < 0 ? colors.red : colors.green,
                      },
                    ]}
                  />
                </View>
              </View>
            </View>
          ))}
        </Card>
        <Text style={type.small}>
          {view === 'days'
            ? `The last ${rows.length === 1 ? 'day' : `${rows.length} days`}. Each row is the end of that day, set against the day before.`
            : `The last ${rows.length === 1 ? 'month' : `${rows.length} months`}. Each row is the end of that month, set against the month before.`}
        </Text>

        {hasInvestments ? (
          <View>
            <Label>Your investments</Label>
            <Card style={styles.list}>
              {investments.map((account, index) => {
                const typed = valuationOn(ledger, account.id);
                return (
                  <View key={account.id}>
                    {index > 0 ? <Divider /> : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Update what ${account.name} is worth`}
                      onPress={() => router.push({ pathname: '/value/[accountId]', params: { accountId: account.id } })}
                      style={({ pressed }) => [styles.investment, pressed && { opacity: 0.6 }]}>
                      <View style={styles.investmentText}>
                        <Text style={type.bodyStrong} numberOfLines={1}>
                          {account.name}
                        </Text>
                        <Text style={type.small}>
                          {typed ? `Value saved for ${dateLabel(typed.date)}` : 'No value saved yet. Showing what you put in.'}
                        </Text>
                      </View>
                      <Text style={type.amount}>{formatCents(accountWorthOn(ledger, account))}</Text>
                      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                    </Pressable>
                  </View>
                );
              })}
            </Card>
            <Text style={[type.small, styles.note]}>
              Tap one to update what it is worth. An investment changes on the days you update it, and stays level
              in between. The app does not fetch prices by itself.
            </Text>
          </View>
        ) : null}
      </Scroll>
    </Page>
  );
}

/** One line of "What it is made of". */
function Part({ label, hint, cents, divider = false }: { label: string; hint?: string; cents: number; divider?: boolean }) {
  return (
    <View>
      {divider ? <Divider /> : null}
      <View style={styles.part}>
        <View style={styles.investmentText}>
          <Text style={type.body}>{label}</Text>
          {hint ? <Text style={type.small}>{hint}</Text> : null}
        </View>
        <Text style={[type.amount, cents < 0 && { color: colors.red }]}>{formatCents(cents)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', marginTop: space.lg, gap: space.md },
  stat: { flex: 1, gap: 2 },
  list: { paddingVertical: space.xs },
  chips: { flexDirection: 'row', gap: space.sm },
  row: { paddingVertical: space.md, gap: 2 },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowTitle: { flex: 1 },
  change: { fontVariant: ['tabular-nums'] },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.track, marginTop: space.xs, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  part: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  investment: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  investmentText: { flex: 1, gap: 2 },
  note: { paddingTop: space.sm },
});
