/**
 * WHAT AN INVESTMENT IS WORTH  (opened as /value/<account id>)
 *
 * You look up the total in your broker's or fund's app and type it here.
 * The app keeps it as "on this day it was worth this much". Net worth and
 * its history are then worked out from these values (see engine/worth.ts).
 *
 * WHY YOU TYPE IT: the app does not fetch prices yet. Typing works for every
 * kind of investment, and nothing about your holdings leaves the phone.
 *
 * A value never touches the budget. Only money you MOVE into the account
 * counts there.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Divider, Field, Label, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { addDays, dateLabel, dayLabel } from '@/engine/dates';
import { formatCents, parseCents } from '@/engine/money';
import { isInBudget, isPerson } from '@/engine/types';
import { accountWorthOn, putInOn, valuationOn } from '@/engine/worth';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

export default function ValueScreen() {
  const { accountId } = useLocalSearchParams<{ accountId: string }>();
  const { ledger, today, saveValuation, removeValuation } = useStore();
  const account = ledger.accounts.find((a) => a.id === accountId);

  const [text, setText] = useState('');
  const [date, setDate] = useState(today);
  const [problem, setProblem] = useState<string | null>(null);
  // Removing takes two taps. This holds the value whose first tap has happened.
  const [armedId, setArmedId] = useState<string | null>(null);
  const { busy, run } = useBusy();

  if (!account || isPerson(account) || isInBudget(account)) {
    return (
      <Page bottomInset>
        <TopBar title="What it is worth" onClose={() => router.back()} />
        <Scroll>
          <Notice>Only an investment account has a value to update.</Notice>
        </Scroll>
      </Page>
    );
  }

  const worth = accountWorthOn(ledger, account);
  const putIn = putInOn(ledger, account);
  const gain = worth - putIn;
  const newest = valuationOn(ledger, account.id);
  const typed = ledger.valuations
    .filter((v) => v.accountId === account.id)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const sameDay = typed.find((v) => v.date === date);

  // The id is read here, after the check above, so the code below knows the account exists.
  const investmentId = account.id;
  async function save() {
    const cents = text.trim() === '' ? null : parseCents(text);
    if (cents === null) return setProblem('Enter what it is worth as a number, such as 15400 or 15400.50.');
    const refusal = await saveValuation(investmentId, date, cents);
    if (refusal) return setProblem(refusal);
    setProblem(null);
    setText('');
  }

  return (
    <Page bottomInset>
      <TopBar title="What it is worth" onClose={() => router.back()} />
      <Scroll>
        <Card>
          <Text style={type.label}>{account.name} is worth</Text>
          <Text style={type.hero} adjustsFontSizeToFit numberOfLines={1}>
            {formatCents(worth)}
          </Text>
          <Text style={type.small}>
            {newest
              ? `From the value you typed for ${dateLabel(newest.date)}${worth !== newest.valueCents ? ', and money moved since' : ''}.`
              : 'No value typed yet, so this is what you have put in.'}
          </Text>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={type.label}>You put in</Text>
              <Text style={type.amount}>{formatCents(putIn)}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={type.label}>{gain < 0 ? 'Down by' : 'Up by'}</Text>
              <Text style={[type.amount, { color: gain < 0 ? colors.red : gain > 0 ? colors.green : colors.ink }]}>
                {formatCents(Math.abs(gain))}
              </Text>
            </View>
          </View>
        </Card>

        {account.archived ? (
          <Notice>This account is closed. Reopen it to update what it is worth.</Notice>
        ) : (
          <>
            <Field
              label="What is it worth, in S$?"
              value={text}
              onChangeText={(value) => {
                setText(value);
                setProblem(null);
              }}
              placeholder="0.00"
              keyboardType="decimal-pad"
              returnKeyType="done"
            />

            <View>
              <Label>On which day?</Label>
              <View style={styles.dateBox}>
                <Pressable
                  onPress={() => setDate(addDays(date, -1))}
                  disabled={date <= account.openingDate}
                  hitSlop={8}
                  accessibilityLabel="Earlier day">
                  <Ionicons
                    name="chevron-back"
                    size={18}
                    color={date <= account.openingDate ? colors.line : colors.ink}
                  />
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
              {/* One line, always there, so the Save button never moves when the day changes. */}
              <Text style={[type.small, styles.help]} numberOfLines={1}>
                {sameDay
                  ? `You typed ${formatCents(sameDay.valueCents)} for this day. Saving replaces it.`
                  : 'The value at the end of this day.'}
              </Text>
            </View>

            {problem ? <Notice tone="bad">{problem}</Notice> : null}
            <Button label="Save this value" onPress={() => run(save)} disabled={busy} />
            <Text style={type.small}>
              Look up the total in your broker’s or fund’s app and type it here in S$. To fill in the past, pick an
              earlier day. This never changes your budget.
            </Text>
          </>
        )}

        {typed.length > 0 ? (
          <View>
            <Label>Values you typed</Label>
            <Card style={styles.list}>
              {typed.map((valuation, index) => (
                <View key={valuation.id}>
                  {index > 0 ? <Divider /> : null}
                  <View style={styles.row}>
                    <Text style={[type.body, styles.rowDate]}>{dateLabel(valuation.date)}</Text>
                    <Text style={type.amount}>{formatCents(valuation.valueCents)}</Text>
                    {account.archived ? null : (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        disabled={busy}
                        onPress={() => {
                          // First tap arms it. Second tap removes it.
                          if (armedId !== valuation.id) return setArmedId(valuation.id);
                          setArmedId(null);
                          run(async () => {
                            const refusal = await removeValuation(valuation.id);
                            if (refusal) setProblem(refusal);
                          });
                        }}
                        style={styles.removeButton}>
                        <Text style={styles.removeText}>{armedId === valuation.id ? 'Tap again' : 'Remove'}</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}
      </Scroll>
    </Page>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', marginTop: space.lg, gap: space.md },
  stat: { flex: 1, gap: 2 },
  // The same look as the day picker on the Add screen.
  dateBox: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, height: 46,
    paddingHorizontal: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.card,
  },
  dateText: { fontFamily: font.medium, fontSize: 14, color: colors.ink, minWidth: 96, textAlign: 'center' },
  help: { paddingTop: space.sm },
  list: { paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  rowDate: { flex: 1 },
  // A fixed width, so the amounts stay lined up when the words change to "Tap again".
  removeButton: { width: 76, alignItems: 'flex-end' },
  removeText: { fontFamily: font.medium, fontSize: 13, color: colors.red },
});
