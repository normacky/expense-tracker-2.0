/**
 * ACTIVITY  ("what happened?")
 *
 * Every entry, newest first, grouped by day. The search box covers every
 * account, investment accounts included. Tap an entry to change or delete it.
 *
 * Under the search box: this month's spending as Mine, Ours and Theirs.
 * Tap one to see only those entries. Tap it again to see everything.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { EmojiTile, Page, TabTitle } from '@/components/ui';
import { activityRows, groupByDay, type ActivityRow } from '@/engine/activity';
import { dayLabel, monthLabel, monthOf } from '@/engine/dates';
import { formatCents, formatSigned } from '@/engine/money';
import type { Whose } from '@/engine/types';
import { spendingByWhose, WHOSE_CHOICES } from '@/engine/whose';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

export default function ActivityScreen() {
  const { ledger, today } = useStore();
  const [search, setSearch] = useState('');
  const [whose, setWhose] = useState<Whose | null>(null);

  const sections = useMemo(
    () => groupByDay(activityRows(ledger, search, whose)).map((group) => ({ title: group.date, data: group.rows })),
    [ledger, search, whose]
  );
  const thisMonth = monthOf(today);
  const spent = useMemo(() => spendingByWhose(ledger, thisMonth), [ledger, thisMonth]);

  return (
    <Page>
      <TabTitle title="Activity" />
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search all accounts"
          placeholderTextColor={colors.muted}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={styles.searchInput}
        />
        {search ? (
          <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {ledger.txns.length > 0 ? (
        <View style={styles.whose}>
          <Text style={type.label}>Spent in {monthLabel(thisMonth).split(' ')[0]} · tap one to see only those</Text>
          <View style={styles.whoseRow}>
            {WHOSE_CHOICES.map((choice) => {
              const selected = whose === choice.value;
              const amount = formatCents(spent[choice.value]);
              return (
                <Pressable
                  key={choice.value}
                  onPress={() => setWhose(selected ? null : choice.value)}
                  accessibilityRole="button"
                  accessibilityLabel={`${choice.label} ${amount}`}
                  style={[styles.whoseTile, selected && styles.whoseTileOn]}>
                  <Text style={[type.small, selected && { color: colors.onGreen }]}>{choice.label}</Text>
                  <Text
                    style={[styles.whoseAmount, selected && { color: colors.onGreen }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit>
                    {amount}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <SectionList
        sections={sections}
        keyExtractor={(row) => row.txn.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        renderSectionHeader={({ section }) => <Text style={[type.label, styles.day]}>{dayLabel(section.title, today)}</Text>}
        renderItem={({ item }) => <Row row={item} />}
        ListEmptyComponent={
          <Text style={[type.body, styles.empty]}>
            {ledger.txns.length === 0
              ? 'Nothing here yet. Tap the green + to add your first entry.'
              : whose && !search
                ? 'No entries under that label.'
                : 'No entries match that search.'}
          </Text>
        }
      />
    </Page>
  );
}

function Row({ row }: { row: ActivityRow }) {
  const { txn, signedCents } = row;
  // Money in is green with a plus. Money out is plain. A transfer has no sign: nothing was gained or lost.
  const amount = txn.type === 'transfer' ? formatCents(txn.amountCents) : formatSigned(signedCents);
  const color = txn.type === 'income' ? colors.green : txn.type === 'transfer' ? colors.muted : colors.ink;

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/add', params: { id: txn.id } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <EmojiTile emoji={row.emoji} />
      <View style={styles.rowMiddle}>
        <Text style={type.bodyStrong} numberOfLines={1}>
          {row.title}
        </Text>
        <Text style={type.small} numberOfLines={1}>
          {row.detail}
        </Text>
      </View>
      {/* A tick means this entry was matched to a line on a bank or card statement. */}
      {txn.statementDate ? (
        <Ionicons name="checkmark-circle" size={16} color={colors.green} accessibilityLabel="Seen on a statement" />
      ) : null}
      <Text style={[type.amount, { color }]}>{amount}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 44,
    marginHorizontal: space.lg, paddingHorizontal: space.md,
    backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
  },
  searchInput: { flex: 1, fontFamily: font.regular, fontSize: 15, color: colors.ink, height: 44 },
  whose: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm },
  whoseRow: { flexDirection: 'row', gap: space.sm },
  whoseTile: {
    flex: 1, gap: 2, paddingVertical: space.sm, paddingHorizontal: space.md,
    backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
  },
  whoseTileOn: { backgroundColor: colors.green, borderColor: colors.green },
  whoseAmount: { fontFamily: font.semibold, fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] },
  listContent: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
  day: { paddingTop: space.lg, paddingBottom: space.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md,
    paddingHorizontal: space.md, marginBottom: space.sm,
    backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
  },
  rowMiddle: { flex: 1, gap: 2 },
  empty: { color: colors.muted, textAlign: 'center', paddingTop: space.xxl, paddingHorizontal: space.xl },
});
