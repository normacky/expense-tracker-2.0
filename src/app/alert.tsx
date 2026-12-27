/**
 * READ A BANK ALERT
 *
 * Banks send a short message when money moves. Copy that message, paste it
 * here, and the app reads the amount, the shop and the date out of it.
 *
 * Nothing is saved on this screen. "Continue" opens the Add screen with what
 * was read already filled in, for you to check, pick a bucket and save.
 *
 * The text stays on the phone. It is not sent anywhere and not kept.
 *
 * WHY PASTING, AND NOT READING ALERTS BY ITSELF
 * - iPhone does not let any app read your texts or another app's alerts.
 * - Android can allow it, but only for an app installed by itself. It cannot
 *   work inside Expo Go. That part is not built yet.
 */

import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Divider, Label, Notice, Page, Scroll, TopBar } from '@/components/ui';
import { accountIdForLast4, readAlert } from '@/engine/alerts';
import { currencyOf } from '@/engine/currency';
import { dateLabel } from '@/engine/dates';
import { centsToInput, formatCents } from '@/engine/money';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

export default function AlertScreen() {
  const { ledger, today } = useStore();
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const reading = useMemo(() => readAlert(text, today), [text, today]);
  const accountId = reading ? accountIdForLast4(ledger, reading.last4) : null;
  const account = ledger.accounts.find((a) => a.id === accountId);

  async function paste() {
    try {
      const copied = await Clipboard.getStringAsync();
      if (copied.trim() === '') {
        setNote('Nothing is copied on this phone yet. Copy the alert’s text first, then come back.');
        return;
      }
      setText(copied);
      setNote(null);
    } catch {
      setNote('The app could not read what you copied. Press and hold in the box and choose Paste instead.');
    }
  }

  function carryOn() {
    if (!reading) return;
    // "replace" swaps this screen for Add, so closing Add goes straight back to where you were.
    router.replace({
      pathname: '/add',
      params: {
        from: 'alert',
        type: reading.direction === 'in' ? 'income' : 'expense',
        ...(reading.cents ? { amount: centsToInput(reading.cents) } : {}),
        // Another currency: Add opens on that currency with its amount. The S$ cost is checked there.
        ...(reading.foreignCode && reading.foreignNumber && currencyOf(reading.foreignCode)
          ? { currency: reading.foreignCode, foreignAmount: reading.foreignNumber }
          : {}),
        ...(reading.payee ? { payee: reading.payee } : {}),
        ...(reading.date ? { date: reading.date } : {}),
        ...(accountId ? { accountId } : {}),
      },
    });
  }

  return (
    <Page bottomInset>
      <TopBar title="Read a bank alert" onClose={() => router.back()} />
      <Scroll>
        <Text style={type.body}>
          Copy the text of a payment alert from your bank, then paste it here. The app fills in the entry for you to
          check.
        </Text>

        <View>
          <Label>The alert</Label>
          <TextInput
            value={text}
            onChangeText={(value) => {
              setText(value);
              setNote(null);
            }}
            placeholder="Such as: SGD 12.50 was charged to your card ending 1234 at KOPI PLACE on 24 Dec."
            placeholderTextColor={colors.muted}
            multiline
            textAlignVertical="top"
            accessibilityLabel="The alert's text"
            style={styles.box}
          />
        </View>
        <Button kind="quiet" label="Paste what I copied" onPress={paste} />
        {note ? <Notice>{note}</Notice> : null}

        {text.trim() !== '' && !reading ? (
          <Notice tone="bad">
            I couldn’t find an amount in that text. Check that it is a payment alert, or add the entry by hand.
          </Notice>
        ) : null}

        {reading ? (
          <Card style={styles.card}>
            <Text style={type.heading}>What I read</Text>
            <Line label="Kind" value={reading.direction === 'in' ? 'Money in' : 'Money out'} />
            <Divider />
            <Line
              label="Amount"
              value={
                reading.cents !== null
                  ? `${formatCents(reading.cents)}${reading.foreignText ? ` (${reading.foreignText})` : ''}`
                  : `${reading.foreignText} (not S$)`
              }
            />
            <Divider />
            <Line label={reading.direction === 'in' ? 'From' : 'Where'} value={reading.payee || 'Not named'} />
            <Divider />
            <Line label="Date" value={reading.date ? dateLabel(reading.date) : 'Not named, so today'} />
            <Divider />
            <Line
              label="Account"
              value={
                account
                  ? account.name
                  : reading.last4
                    ? `Ends ${reading.last4}. Pick it on the next screen`
                    : 'Not named. Pick it on the next screen'
              }
            />
          </Card>
        ) : null}

        {reading && reading.cents === null ? (
          <Notice>
            {currencyOf(reading.foreignCode)
              ? 'This alert is in another currency. On the next screen, type what it cost in S$ or a rate. If you have an earlier entry in that currency, its rate is offered.'
              : 'This alert is in a currency the app does not know. Type the S$ amount on the next screen.'}
          </Notice>
        ) : null}

        {reading ? (
          <>
            <Button label="Continue" onPress={carryOn} />
            <Text style={[type.small, styles.center]}>Nothing is saved yet. You check it on the next screen.</Text>
          </>
        ) : null}

        <Text style={type.small}>
          Tip: an account named with the last four digits of its card, such as “Visa 1234”, is picked for you.
        </Text>
      </Scroll>
    </Page>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={type.small}>{label}</Text>
      <Text style={[type.bodyStrong, styles.value]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 120, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.card, padding: space.md,
    fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: colors.ink,
  },
  card: { gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  value: { flex: 1, textAlign: 'right' },
  center: { textAlign: 'center' },
});
