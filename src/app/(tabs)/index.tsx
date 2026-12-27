/**
 * PLAN  ("what is this money for?")
 *
 * The home screen. It shows one month: how much money has no job yet
 * (Left to assign), and every bucket with what it has left.
 * Tap a bucket to set aside money for it.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Bar, Button, Card, Divider, EmojiTile, Notice, Page, Scroll } from '@/components/ui';
import type { BucketMonth, MonthBudget } from '@/engine/budget';
import { addMonths, monthLabel, monthOf, monthShort } from '@/engine/dates';
import { formatCents, formatSigned } from '@/engine/money';
import { useMonthBudget, useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, space, type } from '@/theme/type';

export default function PlanScreen() {
  const { ledger, month } = useStore();
  const plan = useMonthBudget();

  const hasAccount = ledger.accounts.some((a) => !a.archived);
  const hasBucket = ledger.buckets.some((b) => !b.archived);

  return (
    <Page>
      <MonthSwitcher />
      <Scroll>
        {hasAccount && hasBucket ? null : <Welcome hasAccount={hasAccount} hasBucket={hasBucket} />}

        <LeftToAssign plan={plan} />

        {plan.shortfallCents > 0 ? (
          <Notice tone="bad">
            {plan.overspentCount === 1 ? '1 bucket is' : `${plan.overspentCount} buckets are`} over by{' '}
            {formatCents(plan.shortfallCents)} in total. It carries into next month until you cover it.
          </Notice>
        ) : null}

        {plan.buckets.length > 0 ? (
          <Card style={styles.list}>
            {plan.buckets.map((row, index) => (
              <View key={row.bucket.id}>
                {index > 0 ? <Divider /> : null}
                <BucketRow row={row} previousMonth={monthShort(addMonths(month, -1))} />
              </View>
            ))}
          </Card>
        ) : null}

        {hasBucket ? (
          <Button kind="quiet" label="Add a bucket" onPress={() => router.push('/bucket/new')} />
        ) : null}
      </Scroll>
    </Page>
  );
}

/** "‹ December 2026 ›" at the top. */
function MonthSwitcher() {
  const { month, setMonth, today } = useStore();
  const thisMonth = monthOf(today);

  return (
    <View style={styles.switcher}>
      <Pressable onPress={() => setMonth(addMonths(month, -1))} hitSlop={12} accessibilityLabel="Previous month">
        <Ionicons name="chevron-back" size={24} color={colors.ink} />
      </Pressable>
      <Pressable onPress={() => setMonth(thisMonth)} style={styles.switcherLabel}>
        <Text style={type.title}>{monthLabel(month)}</Text>
        {month === thisMonth ? null : <Text style={[type.small, { color: colors.green }]}>Back to this month</Text>}
      </Pressable>
      <Pressable onPress={() => setMonth(addMonths(month, 1))} hitSlop={12} accessibilityLabel="Next month">
        <Ionicons name="chevron-forward" size={24} color={colors.ink} />
      </Pressable>
    </View>
  );
}

/** The big number: money in your accounts that has no job yet. */
function LeftToAssign({ plan }: { plan: MonthBudget }) {
  // Money others owe you. A split bill's share sits in its bucket as spending until it is paid.
  const owedToYou = plan.owedToYouCents;
  // What was spent, less what people paid back into buckets this month.
  const netSpent = plan.spentCents - plan.paidBackCents;
  const left = plan.leftToAssignCents;
  const color = left < 0 ? colors.red : left > 0 ? colors.green : colors.ink;
  const message =
    left < 0
      ? `You have set aside ${formatCents(-left)} more than you have. Lower a bucket to fix this.`
      : left > 0
        ? 'This money has no job yet. Tap a bucket to set some aside.'
        : plan.assignedCents > 0
          ? 'Every dollar has a job.'
          : 'Money in your accounts shows up here.';

  return (
    <Card>
      <Text style={type.label}>Left to assign</Text>
      <Text style={[type.hero, { color }]} adjustsFontSizeToFit numberOfLines={1}>
        {formatCents(left)}
      </Text>
      <Text style={type.small}>{message}</Text>
      {plan.heldForLaterCents > 0 ? (
        <Text style={type.small}>
          {formatCents(plan.heldForLaterCents)} more is here this month, but a later month has already set it aside.
        </Text>
      ) : null}
      {owedToYou > 0 ? (
        <Text style={type.small}>
          Others owe you {formatCents(owedToYou)}. It goes back into its bucket as each one pays you.
        </Text>
      ) : null}
      <View style={styles.totals}>
        <View style={styles.total}>
          {/* Below zero means more came back from removed buckets than was set aside. */}
          <Text style={type.label}>{plan.assignedCents < 0 ? 'Taken back' : 'Set aside'}</Text>
          <Text style={type.amount}>{formatCents(Math.abs(plan.assignedCents))}</Text>
        </View>
        <View style={styles.total}>
          {/* Below zero means more was paid back this month than was spent. */}
          <Text style={type.label}>{netSpent < 0 ? 'Paid back' : 'Spent'}</Text>
          <Text style={type.amount}>{formatCents(Math.abs(netSpent))}</Text>
        </View>
        <View style={styles.total}>
          <Text style={type.label}>Money in</Text>
          <Text style={type.amount}>{formatCents(plan.incomeCents)}</Text>
        </View>
      </View>
    </Card>
  );
}

/** One bucket: its name, what is left, and a bar showing how much is used. */
function BucketRow({ row, previousMonth }: { row: BucketMonth; previousMonth: string }) {
  const { bucket, carriedCents, assignedCents, availableCents, owedBackCents } = row;
  // A split bill counts in full until the others pay. What they paid back this month comes off again.
  const spentCents = row.spentCents - row.paidBackCents;
  const hadToSpend = carriedCents + assignedCents; // what the bucket had before this month's spending
  const over = availableCents < 0;
  const untouched = carriedCents === 0 && assignedCents === 0 && row.spentCents === 0 && row.paidBackCents === 0;

  const used = Math.max(spentCents, 0);
  const fraction = hadToSpend > 0 ? used / hadToSpend : used > 0 || over ? 1 : 0;
  const amountColor = over ? colors.red : availableCents > 0 ? colors.ink : colors.muted;

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/assign/[bucketId]', params: { bucketId: bucket.id } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <EmojiTile emoji={bucket.emoji} />
      <View style={styles.rowMiddle}>
        <View style={styles.rowTop}>
          <Text style={[type.bodyStrong, styles.rowName]} numberOfLines={1}>
            {bucket.name}
            {bucket.archived ? ' (removed)' : ''}
          </Text>
          <Text style={[type.amount, { color: amountColor }]}>{formatCents(availableCents)}</Text>
        </View>
        <Bar fraction={fraction} over={over} />
        <Text style={type.small} numberOfLines={1}>
          {untouched
            ? 'Nothing set aside yet'
            : spentCents < 0
              ? `${formatCents(-spentCents)} paid back into this bucket`
              : `${formatCents(spentCents)} spent of ${formatCents(Math.max(hadToSpend, 0))}`}
        </Text>
        {owedBackCents > 0 ? (
          <Text style={type.small} numberOfLines={1}>
            {formatCents(owedBackCents)} of it is owed back to you
          </Text>
        ) : null}
        {carriedCents !== 0 ? (
          <Text style={[type.small, { color: carriedCents < 0 ? colors.red : colors.green }]} numberOfLines={1}>
            {formatSigned(carriedCents)} carried from {previousMonth}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Shown until there is at least one account and one bucket. */
function Welcome({ hasAccount, hasBucket }: { hasAccount: boolean; hasBucket: boolean }) {
  const { addStarterBuckets, loadExample } = useStore();
  const [problem, setProblem] = useState<string | null>(null);
  const isEmpty = !hasAccount && !hasBucket;

  return (
    <Card style={styles.welcome}>
      <Text style={type.heading}>Welcome to Buckets</Text>
      <Text style={type.body}>Two steps and your plan is ready.</Text>

      <Step done={hasAccount} title="1. Add an account" text="Where your money is: bank, cash or card." />
      {hasAccount ? null : <Button label="Add an account" onPress={() => router.push('/account/new')} />}

      <Step done={hasBucket} title="2. Add buckets" text="What your money is for: groceries, transport, fun." />
      {hasBucket ? null : (
        <View style={styles.welcomeButtons}>
          <Button
            style={styles.flex}
            label="Use a starter set"
            onPress={async () => setProblem(await addStarterBuckets())}
          />
          <Button style={styles.flex} kind="quiet" label="Make my own" onPress={() => router.push('/bucket/new')} />
        </View>
      )}

      {isEmpty ? (
        <Pressable onPress={async () => setProblem(await loadExample())} hitSlop={8}>
          <Text style={styles.link}>Or look around first with example data</Text>
        </Pressable>
      ) : null}
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
    </Card>
  );
}

function Step({ done, title, text }: { done: boolean; title: string; text: string }) {
  return (
    <View style={styles.step}>
      <Ionicons
        name={done ? 'checkmark-circle' : 'ellipse-outline'}
        size={22}
        color={done ? colors.green : colors.muted}
      />
      <View style={styles.flex}>
        <Text style={type.bodyStrong}>{title}</Text>
        <Text style={type.small}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  switcher: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md,
  },
  switcherLabel: { alignItems: 'center' },
  totals: { flexDirection: 'row', marginTop: space.lg, gap: space.md },
  total: { flex: 1, gap: 2 },
  list: { paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  rowMiddle: { flex: 1, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  rowName: { flex: 1 },
  welcome: { gap: space.md },
  welcomeButtons: { flexDirection: 'row', gap: space.sm },
  step: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  link: { fontFamily: font.medium, fontSize: 14, color: colors.green, textAlign: 'center', paddingVertical: space.xs },
});
