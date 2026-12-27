/**
 * CHECK A STATEMENT
 *
 * You download a statement from your bank or card as a CSV file and open it
 * here. The app matches each line to an entry and shows three lists:
 * - on the statement but not in the app (tap one to add it),
 * - in the app but not on the statement (tap one to look at it),
 * - matched.
 *
 * It can also compare the statement's closing balance with the app's.
 *
 * The file is read on the phone. It is not sent anywhere and not kept: close
 * this screen and it is gone. Only entries you add yourself are saved.
 *
 * This version reads CSV files. PDF, Excel and photos are not read yet.
 */

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Chip, ChipRow, Divider, Field, Label, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { parseCsv } from '@/engine/csv';
import { dateLabel } from '@/engine/dates';
import { centsToInput, formatCents, formatSigned, parseCents } from '@/engine/money';
import { findDate, type DateOrder } from '@/engine/read-date';
import { activityRows } from '@/engine/activity';
import {
  appBalanceForStatement, effectOnAccount, matchStatement, MATCH_DAYS, readStatement,
  type PlusMeans, type StatementLine,
} from '@/engine/statement';
import { isPerson } from '@/engine/types';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

const NOT_CSV =
  'This version reads CSV files only. In your bank’s website or app, look for “Download” or “Export” and choose CSV.';

export default function StatementScreen() {
  const { ledger, today, tickOnStatement } = useStore();
  const accounts = ledger.accounts.filter((a) => !a.archived && !isPerson(a));

  // An account's own page opens this screen with that account already chosen.
  // Anything in a link is untrusted, so it is only used if it names an open account.
  const asked = useLocalSearchParams<{ accountId?: string | string[] }>().accountId;
  const askedAccount = typeof asked === 'string' ? accounts.find((a) => a.id === asked) : undefined;
  const [accountId, setAccountId] = useState<string | null>(askedAccount?.id ?? accounts[0]?.id ?? null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [pasting, setPasting] = useState(false);
  // The user's answers to the two questions a file cannot always settle. Null means not asked yet.
  const [dateOrder, setDateOrder] = useState<DateOrder | null>(null);
  const [plusMeans, setPlusMeans] = useState<PlusMeans | null>(null);
  const [closingText, setClosingText] = useState('');
  // Phone number pads have no minus key, so "overdrawn" or "in credit" is a switch.
  const [closingFlipped, setClosingFlipped] = useState(false);
  const [showMatched, setShowMatched] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);
  const { busy, run } = useBusy();

  const account = accounts.find((a) => a.id === accountId);

  const rows = useMemo(() => (rawText.trim() === '' ? null : parseCsv(rawText)), [rawText]);
  const reading = useMemo(
    () => (rows ? readStatement(rows, { dateOrder, plusMeans, today }) : null),
    [rows, dateOrder, plusMeans, today]
  );
  const answered = !!reading && !reading.problem && !reading.dateOrderUnclear && !reading.plusMeansUnclear;
  const match = useMemo(
    () => (answered && reading && accountId ? matchStatement(reading.lines, ledger, accountId) : null),
    [answered, reading, ledger, accountId]
  );

  function startOver(text: string, name: string | null) {
    setRawText(text);
    setFileName(name);
    setDateOrder(null);
    setPlusMeans(null);
    setClosingText('');
    setClosingFlipped(false);
    setShowMatched(false);
    setMessage(null);
  }

  async function pickFile() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (/\.(pdf|xlsx?|numbers|png|jpe?g|heic|zip)$/i.test(asset.name)) {
        return setMessage({ text: NOT_CSV, tone: 'bad' });
      }
      // In a web browser the picker hands over the file itself. On a phone it gives the file's location.
      const text = asset.file ? await asset.file.text() : await new File(asset.uri).text();
      // A file that is not plain text (a PDF renamed, for example) is full of unreadable characters.
      if (text.includes('\u0000')) return setMessage({ text: NOT_CSV, tone: 'bad' });
      startOver(text, asset.name);
    } catch {
      setMessage({ text: 'That file could not be opened. Try again, or paste its text instead.', tone: 'bad' });
    }
  }

  /** Opens the Add screen with one statement line filled in. */
  function addLine(line: StatementLine) {
    if (!account) return;
    const amount = centsToInput(Math.abs(line.cents));
    const shared = { from: 'statement', amount, payee: line.description.slice(0, 60), date: line.date };
    // Money arriving on a card is nearly always you paying the card's bill: a transfer into the card.
    const params =
      line.cents > 0 && account.kind === 'card'
        ? { ...shared, type: 'transfer', toAccountId: account.id }
        : { ...shared, type: line.cents > 0 ? 'income' : 'expense', accountId: account.id };
    router.push({ pathname: '/add', params });
  }

  // The same titles the Activity list uses, so an entry reads the same in both places.
  const titles = useMemo(() => new Map(activityRows(ledger).map((row) => [row.txn.id, row.title])), [ledger]);

  // The closing balance check. On a card, people type what they owe, so it
  // counts as a minus. The switch flips it: a bank account that is overdrawn,
  // or a card that is in credit.
  const typedClosing = closingText.trim() === '' ? null : parseCents(closingText);
  const owes = account?.kind === 'card';
  const statementClosing = typedClosing === null ? null : owes !== closingFlipped ? -typedClosing : typedClosing;
  const appClosing = match && accountId ? appBalanceForStatement(ledger, accountId, match) : null;

  // The example shown with the "money in or money out?" question: a line as the file wrote it.
  const example = reading?.exampleAmount ?? null;

  return (
    <Page bottomInset>
      <TopBar title="Check a statement" onClose={() => router.back()} />
      <Scroll>
        <Text style={type.body}>
          Open a statement you downloaded from your bank or card as a CSV file. The app shows which lines match your
          entries and which don’t.
        </Text>

        {accounts.length === 0 ? (
          <Notice>Add an account first, on the Accounts tab.</Notice>
        ) : (
          <View>
            <Label>Which account is the statement for?</Label>
            <ChipRow selectedIndex={accounts.findIndex((a) => a.id === accountId)}>
              {accounts.map((a) => (
                <Chip key={a.id} label={a.name} selected={a.id === accountId} onPress={() => setAccountId(a.id)} />
              ))}
            </ChipRow>
          </View>
        )}

        <Button kind="quiet" label={fileName ? 'Choose another file' : 'Choose a CSV file'} onPress={() => run(pickFile)} disabled={busy} />
        {pasting ? (
          <View>
            <Label>Or paste the statement’s text</Label>
            <TextInput
              value={fileName ? '' : rawText}
              onChangeText={(text) => startOver(text, null)}
              placeholder={'Date,Description,Amount\n13/12/2026,KOPI PLACE,4.20'}
              placeholderTextColor={colors.muted}
              multiline
              autoCorrect={false}
              autoCapitalize="none"
              textAlignVertical="top"
              accessibilityLabel="The statement's text"
              style={styles.box}
            />
          </View>
        ) : (
          <Pressable onPress={() => setPasting(true)} hitSlop={8}>
            <Text style={[type.small, styles.link]}>Or paste the statement’s text instead</Text>
          </Pressable>
        )}

        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        {reading?.problem ? <Notice tone="bad">{reading.problem}</Notice> : null}

        {/* Question 1: only asked when the file's own dates do not settle it. */}
        {reading && !reading.problem && reading.exampleDate && (reading.dateOrderUnclear || dateOrder) ? (
          <Card style={styles.card}>
            <Text style={type.bodyStrong}>How should the date “{reading.exampleDate}” be read?</Text>
            <Text style={type.small}>The file doesn’t say whether the day or the month comes first.</Text>
            <View style={styles.wrap}>
              {(['dmy', 'mdy'] as const).map((order) => {
                const read = findDate(reading.exampleDate ?? '', { order, today, wholeText: true });
                return read ? (
                  <Chip key={order} label={dateLabel(read.date)} selected={dateOrder === order} onPress={() => setDateOrder(order)} />
                ) : null;
              })}
            </View>
          </Card>
        ) : null}

        {/* Question 2: only asked when the file has one amount column and no in/out marks. */}
        {reading && !reading.problem && example && (reading.plusMeansUnclear || plusMeans) ? (
          <Card style={styles.card}>
            <Text style={type.bodyStrong}>
              The file shows “{example.description || 'one line'}” as {centsToInput(Math.abs(example.writtenCents))}
              {example.writtenCents < 0 ? ' with a minus' : ''}. Which was it?
            </Text>
            <Text style={type.small}>Some statements show spending as a plus, others as a minus.</Text>
            <View style={styles.wrap}>
              {(['out', 'in'] as const).map((way) => {
                // If the example is written as a plus, "money out" means plus is out. If as a minus, the other way round.
                const meaning: PlusMeans = example.writtenCents > 0 ? way : way === 'out' ? 'in' : 'out';
                return (
                  <Chip
                    key={way}
                    label={way === 'out' ? 'Money out (I paid)' : 'Money in (I received)'}
                    selected={plusMeans === meaning}
                    onPress={() => setPlusMeans(meaning)}
                  />
                );
              })}
            </View>
          </Card>
        ) : null}

        {match && reading ? (
          <>
            <Card style={styles.card}>
              <Text style={type.heading}>{fileName ?? 'Pasted statement'}</Text>
              <Text style={type.body}>
                {reading.lines.length} {reading.lines.length === 1 ? 'line' : 'lines'}, {dateLabel(match.from)} to{' '}
                {dateLabel(match.to)}.
              </Text>
              <View style={styles.counts}>
                <Count number={match.matched.length} label="matched" tone="good" />
                <Count number={match.missing.length} label="not in the app" tone={match.missing.length ? 'bad' : 'good'} />
                <Count number={match.extra.length} label="only in the app" tone={match.extra.length ? 'bad' : 'good'} />
              </View>
              {reading.skippedRows > 0 ? (
                <Text style={type.small}>
                  {reading.skippedRows} {reading.skippedRows === 1 ? 'row' : 'rows'} in the file could not be read and{' '}
                  {reading.skippedRows === 1 ? 'was' : 'were'} left out. A total line at the bottom is the usual cause.
                </Text>
              ) : null}
              <Text style={type.small}>
                A line matches an entry with the same amount, to the cent, dated within {MATCH_DAYS} days of it.
              </Text>
            </Card>

            {match.missing.length === 0 && match.extra.length === 0 ? (
              <Notice tone="good">Every line on this statement has an entry, and no entry is left over.</Notice>
            ) : null}

            <Field
              label={
                account?.kind === 'card'
                  ? 'What the statement says you owe at the end (optional)'
                  : 'Closing balance on the statement (optional)'
              }
              value={closingText}
              onChangeText={setClosingText}
              placeholder="0.00"
              keyboardType="decimal-pad"
              returnKeyType="done"
            />
            <View style={styles.wrap}>
              <Chip
                label={owes ? 'The card is in credit instead' : 'The account is overdrawn'}
                selected={closingFlipped}
                onPress={() => setClosingFlipped((flipped) => !flipped)}
              />
            </View>
            {closingText.trim() !== '' && typedClosing === null ? (
              <Notice tone="bad">Enter the balance as a number, such as 1250 or 1250.50.</Notice>
            ) : null}
            {statementClosing !== null && appClosing !== null ? (
              statementClosing === appClosing ? (
                <Notice tone="good">
                  The balances agree. The app also has {formatCents(appClosing)} at the end of {dateLabel(match.to)}.
                </Notice>
              ) : (
                <Notice tone="bad">
                  The balances differ by {formatCents(Math.abs(statementClosing - appClosing))}. The statement says{' '}
                  {formatCents(statementClosing)}. The app has {formatCents(appClosing)} at the end of{' '}
                  {dateLabel(match.to)}. The lists below usually explain the gap.
                </Notice>
              )
            ) : null}

            {match.missing.length > 0 ? (
              <View>
                <Label>On the statement, not in the app · tap to add</Label>
                <Card style={styles.list}>
                  {match.missing.map((line, index) => (
                    <View key={line.row}>
                      {index > 0 ? <Divider /> : null}
                      <LineRow
                        title={line.description || 'No description'}
                        detail={dateLabel(line.date)}
                        cents={line.cents}
                        onPress={() => addLine(line)}
                      />
                    </View>
                  ))}
                </Card>
              </View>
            ) : null}

            {match.extra.length > 0 ? (
              <View>
                <Label>In the app, not on the statement · tap to look</Label>
                <Card style={styles.list}>
                  {match.extra.map((txn, index) => (
                    <View key={txn.id}>
                      {index > 0 ? <Divider /> : null}
                      <LineRow
                        title={titles.get(txn.id) ?? 'Entry'}
                        detail={dateLabel(txn.date)}
                        cents={effectOnAccount(txn, accountId ?? '') ?? 0}
                        onPress={() => router.push({ pathname: '/add', params: { id: txn.id } })}
                      />
                    </View>
                  ))}
                </Card>
                <Text style={[type.small, styles.below]}>
                  Check each one: wrong amount, wrong account, entered twice, or simply not on this statement yet.
                </Text>
              </View>
            ) : null}

            {match.beforeStart.length > 0 ? (
              <Notice>
                {match.beforeStart.length} {match.beforeStart.length === 1 ? 'line is' : 'lines are'} from before{' '}
                {account ? dateLabel(account.openingDate) : 'the start'}, the day this account starts in the app. Its
                starting balance already includes {match.beforeStart.length === 1 ? 'it' : 'them'}, so nothing needs
                adding.
              </Notice>
            ) : null}

            {match.matched.length > 0 ? (
              <View style={styles.card}>
                <Button
                  kind="quiet"
                  label={`Tick the ${match.matched.length} matched ${match.matched.length === 1 ? 'entry' : 'entries'}`}
                  disabled={busy}
                  onPress={() =>
                    run(async () => {
                      const refusal = await tickOnStatement(
                        match.matched.map((m) => ({ txnId: m.txn.id, statementDate: m.line.date }))
                      );
                      setMessage(
                        refusal
                          ? { text: refusal, tone: 'bad' }
                          : { text: 'Ticked. Those entries now show ✓ in Activity.', tone: 'good' }
                      );
                    })
                  }
                />
                <Pressable onPress={() => setShowMatched((shown) => !shown)} hitSlop={8}>
                  <Text style={[type.small, styles.link]}>{showMatched ? 'Hide the matched lines' : 'Show the matched lines'}</Text>
                </Pressable>
                {showMatched ? (
                  <Card style={styles.list}>
                    {match.matched.map((pair, index) => (
                      <View key={pair.line.row}>
                        {index > 0 ? <Divider /> : null}
                        <LineRow
                          title={pair.line.description || pair.txn.payee || 'No description'}
                          detail={
                            pair.daysApart === 0
                              ? dateLabel(pair.line.date)
                              : `${dateLabel(pair.line.date)} · entry dated ${dateLabel(pair.txn.date)}`
                          }
                          cents={pair.line.cents}
                          onPress={() => router.push({ pathname: '/add', params: { id: pair.txn.id } })}
                        />
                      </View>
                    ))}
                  </Card>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
      </Scroll>
    </Page>
  );
}

function Count({ number, label, tone }: { number: number; label: string; tone: 'good' | 'bad' }) {
  return (
    <View style={styles.count}>
      <Text style={[styles.countNumber, { color: tone === 'bad' ? colors.red : colors.green }]}>{number}</Text>
      <Text style={type.small}>{label}</Text>
    </View>
  );
}

function LineRow({ title, detail, cents, onPress }: { title: string; detail: string; cents: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={styles.rowMiddle}>
        <Text style={type.bodyStrong} numberOfLines={1}>
          {title}
        </Text>
        <Text style={type.small} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      <Text style={[type.amount, cents > 0 && { color: colors.green }]}>{formatSigned(cents)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 140, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.card, padding: space.md,
    fontFamily: font.regular, fontSize: 14, lineHeight: 20, color: colors.ink,
  },
  link: { color: colors.green, textAlign: 'center', paddingVertical: space.xs },
  card: { gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  counts: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm },
  count: { flex: 1, gap: 2 },
  countNumber: { fontFamily: font.bold, fontSize: 24 },
  list: { paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  rowMiddle: { flex: 1, gap: 2 },
  below: { paddingTop: space.sm },
});
