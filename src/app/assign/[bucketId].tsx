/**
 * ASSIGN
 *
 * Opened by tapping a bucket on the Plan screen. Here you say how much to
 * set aside for that bucket in the month you were looking at. The amount
 * you type REPLACES this month's amount; it is not added on top.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NumberPad } from '@/components/number-pad';
import { Button, Card, Chip, ChipRow, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { computeBudget, lastAssignedCents } from '@/engine/budget';
import { addMonths, monthLabel, monthOf, monthShort } from '@/engine/dates';
import { pressKey } from '@/engine/keypad';
import { centsToInput, formatCents, formatSigned, HOME_CURRENCY, parseCents } from '@/engine/money';
import { useMonthBudget, useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, space, type } from '@/theme/type';

export default function AssignScreen() {
  const { bucketId } = useLocalSearchParams<{ bucketId: string }>();
  const { ledger, month, today, assign, removeBucket } = useStore();
  const plan = useMonthBudget();
  const row = plan.buckets.find((r) => r.bucket.id === bucketId);
  const { busy, run } = useBusy();

  const [text, setText] = useState(() => (row && row.assignedCents > 0 ? centsToInput(row.assignedCents) : ''));
  const [problem, setProblem] = useState<string | null>(null);
  const lastTime = useMemo(() => lastAssignedCents(ledger, bucketId, month), [ledger, bucketId, month]);

  if (!row) {
    return (
      <Page bottomInset>
        <TopBar title="Bucket" onClose={() => router.back()} />
        <Scroll>
          <Notice>This bucket no longer exists.</Notice>
        </Scroll>
      </Page>
    );
  }

  if (row.bucket.archived) {
    // A removed bucket is history. The one thing that can still need doing:
    // an old entry was changed afterwards and left the bucket holding money.
    const now = computeBudget(ledger, monthOf(today), true).buckets.find((r) => r.bucket.id === bucketId);
    const stuck = now?.availableCents ?? 0;
    return (
      <Page bottomInset>
        <TopBar title={`${row.bucket.emoji} ${row.bucket.name}`} onClose={() => router.back()} />
        <Scroll>
          <Notice>This bucket was removed. Its past entries stay in Activity.</Notice>
          {stuck !== 0 ? (
            <>
              <Text style={type.body}>
                {stuck > 0
                  ? `It holds ${formatCents(stuck)} again, because one of its old entries was changed.`
                  : `It is ${formatCents(-stuck)} short again, because one of its old entries was changed.`}
              </Text>
              {problem ? <Notice tone="bad">{problem}</Notice> : null}
              <Button
                label={stuck > 0 ? 'Send it back to Left to assign' : 'Cover it from Left to assign'}
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    const refusal = await removeBucket(bucketId);
                    if (refusal) return setProblem(refusal);
                    router.back();
                  })
                }
              />
            </>
          ) : null}
        </Scroll>
      </Page>
    );
  }

  const typedCents = parseCents(text === '' ? '0' : text) ?? 0;
  // What the screen would show if you saved right now.
  const availableAfter = row.carriedCents + typedCents - row.spentCents + row.paidBackCents;
  const leftAfter = plan.leftToAssignCents + row.assignedCents - typedCents;
  // The amount that brings the bucket back to exactly zero.
  const toCover = row.spentCents - row.paidBackCents - row.carriedCents;

  async function save() {
    const refusal = await assign(bucketId, month, typedCents);
    if (refusal) return setProblem(refusal);
    router.back();
  }

  return (
    <Page bottomInset>
      <TopBar
        title={`${row.bucket.emoji} ${row.bucket.name}`}
        onClose={() => router.back()}
        right={
          <Pressable
            onPress={() => router.push({ pathname: '/bucket/[id]', params: { id: row.bucket.id } })}
            hitSlop={12}
            accessibilityLabel="Edit bucket">
            <Ionicons name="create-outline" size={22} color={colors.ink} />
          </Pressable>
        }
      />

      <Scroll>
        <Text style={[type.label, styles.center]}>Set aside in {monthLabel(month)}</Text>
        <Text style={styles.amount} adjustsFontSizeToFit numberOfLines={1}>
          <Text style={styles.amountSymbol}>{HOME_CURRENCY.symbol}</Text>
          {text === '' ? '0' : text}
        </Text>

        <ChipRow>
          {lastTime !== null ? (
            <Chip label={`Last time: ${formatCents(lastTime)}`} selected={false} onPress={() => setText(centsToInput(lastTime))} />
          ) : null}
          {toCover > 0 && availableAfter < 0 ? (
            <Chip label={`Cover it: ${formatCents(toCover)}`} selected={false} onPress={() => setText(centsToInput(toCover))} />
          ) : null}
          {text !== '' ? <Chip label="Clear" selected={false} onPress={() => setText('')} /> : null}
        </ChipRow>

        <Card style={styles.sums}>
          <Line
            label={`Carried from ${monthShort(addMonths(month, -1))}`}
            value={formatSigned(row.carriedCents)}
            color={row.carriedCents < 0 ? colors.red : row.carriedCents > 0 ? colors.green : colors.ink}
          />
          <Line label="Set aside this month" value={formatSigned(typedCents)} />
          <Line label="Spent this month" value={formatCents(-row.spentCents)} />
          {/* A split bill counts in full above. These two lines show the others' part of it. */}
          {row.paidBackCents > 0 ? (
            <Line label="Paid back by others" value={formatSigned(row.paidBackCents)} color={colors.green} />
          ) : null}
          {row.owedBackCents > 0 ? (
            <Text style={type.small}>{formatCents(row.owedBackCents)} of the spending is still owed back to you.</Text>
          ) : null}
          <View style={styles.rule} />
          <Line
            label="Left to spend"
            value={formatCents(availableAfter)}
            color={availableAfter < 0 ? colors.red : colors.ink}
            strong
          />
        </Card>

        <Text style={[type.small, styles.center, leftAfter < 0 && { color: colors.red }]}>
          {leftAfter < 0
            ? `That is ${formatCents(-leftAfter)} more than you have left to assign.`
            : `Left to assign after this: ${formatCents(leftAfter)}`}
        </Text>

        {problem ? <Notice tone="bad">{problem}</Notice> : null}
      </Scroll>

      <View style={styles.bottom}>
        <NumberPad onKey={(key) => setText((current) => pressKey(current, key))} />
        <Button label="Save" onPress={() => run(save)} disabled={busy} />
      </View>
    </Page>
  );
}

function Line({ label, value, color, strong }: { label: string; value: string; color?: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={strong ? type.bodyStrong : type.body}>{label}</Text>
      <Text style={[type.amount, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  amount: {
    fontFamily: font.bold, fontSize: 48, color: colors.ink, textAlign: 'center',
    fontVariant: ['tabular-nums'], paddingBottom: space.sm,
  },
  amountSymbol: { fontFamily: font.semibold, fontSize: 24, color: colors.muted },
  sums: { gap: space.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rule: { height: 1, backgroundColor: colors.line },
  bottom: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm },
});
