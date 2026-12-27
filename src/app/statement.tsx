/**
 * CHECK A STATEMENT
 *
 * You download a statement from your bank or card, as a CSV file or a PDF,
 * and open it here. The app matches each line to an entry and shows three
 * lists:
 * - on the statement but not in the app (tap one to add it),
 * - in the app but not on the statement (tap one to look at it),
 * - matched.
 *
 * It can also compare the statement's closing balance with the app's.
 *
 * The file is read on the phone. It is not sent anywhere and not kept: close
 * this screen and it is gone. Only entries you add yourself are saved.
 *
 * TWO KINDS OF FILE, ONE PATH FOR MONEY. A PDF is first turned into the same
 * rows a CSV file has (`engine/pdf-table.ts`). From there on, both go through
 * `readStatement` and `matchStatement`, the same tested code.
 *
 * A PDF gets one extra check a CSV does not need. A CSV has every line by
 * construction. A PDF is rebuilt from text scattered over a page, so a line
 * could be missed without any sign. So the lines are added up and compared
 * with the balances the statement itself prints (`linesAddUp`).
 *
 * Not read yet: PDFs locked with a password, scanned PDFs (pictures of
 * pages), Excel files and photos.
 */

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import PdfReader from '@/components/pdf-reader';
import { Button, Card, Chip, ChipRow, Divider, Field, Label, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { parseCsv } from '@/engine/csv';
import { dateLabel } from '@/engine/dates';
import { centsToInput, formatCents, formatSigned, parseCents } from '@/engine/money';
import { closingBalance, linesAddUp, pdfToRows, provenPlusMeans, type PdfReading, type PdfText } from '@/engine/pdf-table';
import { findDate, type DateOrder } from '@/engine/read-date';
import { activityRows } from '@/engine/activity';
import {
  appBalanceForStatement, effectOnAccount, matchStatement, MATCH_DAYS, readStatement,
  type PlusMeans, type StatementLine,
} from '@/engine/statement';
import { isPerson } from '@/engine/types';
import { bytesToBase64 } from '@/pdf/base64';
import type { PdfProblem } from '@/pdf/extract-text';
import { checkPages } from '@/pdf/from-web-view';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

const NOT_READABLE =
  'The app reads CSV and PDF statements. In your bank’s website or app, look for “Download” or “Export” and choose one of those.';
const PDF_LOCKED =
  'This PDF is locked with a password. The app can’t open locked PDFs yet. Download the statement as CSV instead, if your bank offers it.';
const PDF_BROKEN = 'That file could not be read as a PDF. Try downloading it again, or use a CSV file.';
const PDF_SILENT =
  'The PDF reader did not answer. Try once more. If it happens again, use a CSV file and tell whoever looks after the app.';
/** A statement is well under this. A bigger file is something else, and would be slow to hand to the reader. */
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const PDF_TOO_BIG = 'That PDF is larger than 15 MB, which is too big for a statement. Use a CSV file instead.';
/**
 * How long the hidden reader gets before the screen gives up on it. Reading
 * takes a second or two. The first time after the app starts, the reader
 * itself has to be loaded, which can take much longer in Expo Go.
 */
const PDF_WAIT_MS = 90_000;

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
  // A PDF that is being read right now. While this is set, the hidden reader is on the screen.
  const [pdfJob, setPdfJob] = useState<{ id: number; name: string; base64: string } | null>(null);
  const nextJob = useRef(1);
  // The text of a PDF that has been read, page by page. Null for a CSV file or pasted text.
  const [pdfPages, setPdfPages] = useState<PdfText[][] | null>(null);
  // Banks often put several accounts in one PDF. This is the one being looked at: 0 is the first.
  const [pdfAccount, setPdfAccount] = useState(0);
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

  // A PDF's table, rebuilt as the same rows a CSV file has.
  const pdf: PdfReading | null = useMemo(
    () => (pdfPages ? pdfToRows(pdfPages, today, pdfAccount) : null),
    [pdfPages, today, pdfAccount]
  );
  const rows = useMemo(
    () => (pdf ? (pdf.problem ? null : pdf.rows) : rawText.trim() === '' ? null : parseCsv(rawText)),
    [pdf, rawText]
  );
  // Statement lines are often written with no year: "05 DEC". They are read
  // as the most recent such day before `readAsOf`. That is the last day of
  // the period the PDF says it covers, when it prints one. Otherwise today.
  const readAsOf = pdf?.periodEnd ?? today;
  // Does a plain amount mean money in or money out? A PDF's own balances can
  // prove it: the lines add up one way and not the other. Then nobody is asked.
  const provenByBalances: PlusMeans | null = useMemo(() => {
    if (!pdf || !rows) return null;
    const asOut = readStatement(rows, { dateOrder, plusMeans: 'out', today: readAsOf });
    const asIn = readStatement(rows, { dateOrder, plusMeans: 'in', today: readAsOf });
    if (asOut.problem || asIn.problem) return null;
    return provenPlusMeans(pdf, asOut.lines, asIn.lines);
  }, [pdf, rows, dateOrder, readAsOf]);
  // The user's own answer always wins over what the balances show.
  const plusMeansUsed = plusMeans ?? provenByBalances;
  const reading = useMemo(
    () => (rows ? readStatement(rows, { dateOrder, plusMeans: plusMeansUsed, today: readAsOf }) : null),
    [rows, dateOrder, plusMeansUsed, readAsOf]
  );
  const answered = !!reading && !reading.problem && !reading.dateOrderUnclear && !reading.plusMeansUnclear;
  const match = useMemo(
    () => (answered && reading && accountId ? matchStatement(reading.lines, ledger, accountId) : null),
    [answered, reading, ledger, accountId]
  );

  function startOver(text: string, name: string | null, pages: PdfText[][] | null = null) {
    setRawText(text);
    setFileName(name);
    setPdfPages(pages);
    setPdfAccount(0);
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
      if (/\.(xlsx?|numbers|png|jpe?g|heic|zip)$/i.test(asset.name)) {
        return setMessage({ text: NOT_READABLE, tone: 'bad' });
      }
      if (/\.pdf$/i.test(asset.name) || asset.mimeType === 'application/pdf') {
        if ((asset.size ?? 0) > MAX_PDF_BYTES) return setMessage({ text: PDF_TOO_BIG, tone: 'bad' });
        // In a web browser the picker hands over the file itself. On a phone it gives the file's location.
        const base64 = asset.file
          ? bytesToBase64(new Uint8Array(await asset.file.arrayBuffer()))
          : await new File(asset.uri).base64();
        // Base64 text is a third longer than the file. This catches a big file whose size the picker did not give.
        if (base64.length > (MAX_PDF_BYTES * 4) / 3 + 4) return setMessage({ text: PDF_TOO_BIG, tone: 'bad' });
        // Clear the last statement, then hand the file to the hidden reader. Its answer arrives in `pdfAnswer`.
        startOver('', null);
        setPdfJob({ id: nextJob.current++, name: asset.name, base64 });
        return;
      }
      const text = asset.file ? await asset.file.text() : await new File(asset.uri).text();
      // A file that is not plain text is full of unreadable characters.
      if (text.includes('\u0000')) return setMessage({ text: NOT_READABLE, tone: 'bad' });
      setPdfJob(null);
      startOver(text, asset.name);
    } catch {
      setMessage({ text: 'That file could not be opened. Try again, or paste its text instead.', tone: 'bad' });
    }
  }

  /**
   * The hidden reader's answer. `id` says which file it is about, so a late
   * answer about an earlier file is ignored.
   */
  function pdfAnswer(id: number, answer: { pages: unknown } | { problem: PdfProblem | 'silent' }) {
    if (!pdfJob || pdfJob.id !== id) return;
    const name = pdfJob.name;
    setPdfJob(null);
    if ('problem' in answer) {
      const text = answer.problem === 'password' ? PDF_LOCKED : answer.problem === 'silent' ? PDF_SILENT : PDF_BROKEN;
      return setMessage({ text, tone: 'bad' });
    }
    // What comes back from the web view is checked like anything else from outside.
    const pages = checkPages(answer.pages);
    if (!pages) return setMessage({ text: PDF_BROKEN, tone: 'bad' });
    startOver('', name, pages);
  }

  // If the hidden reader never answers, say so. Without this the screen would wait for ever.
  const waitingFor = pdfJob?.id ?? null;
  const giveUp = useRef(pdfAnswer);
  giveUp.current = pdfAnswer;
  useEffect(() => {
    if (waitingFor === null) return;
    const timer = setTimeout(() => giveUp.current(waitingFor, { problem: 'silent' }), PDF_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waitingFor]);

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
  // A PDF prints its own closing balance. It is used unless a number is typed in the box.
  const pdfClosing = pdf && answered && reading ? closingBalance(pdf, reading.lines, owes) : null;
  const statementClosing =
    typedClosing !== null
      ? owes !== closingFlipped
        ? -typedClosing
        : typedClosing
      : closingText.trim() === ''
        ? pdfClosing
        : null;
  // THE COMPLETENESS CHECK for a PDF: do the lines add up to the statement's own balances?
  const addUp = pdf && answered && reading ? linesAddUp(pdf, reading.lines, owes) : null;
  const appClosing = match && accountId ? appBalanceForStatement(ledger, accountId, match) : null;

  // The example shown with the "money in or money out?" question: a line as the file wrote it.
  const example = reading?.exampleAmount ?? null;

  return (
    <Page bottomInset>
      <TopBar title="Check a statement" onClose={() => router.back()} />
      <Scroll>
        <Text style={type.body}>
          Open a statement you downloaded from your bank or card, as a CSV file or a PDF. The app shows which lines
          match your entries and which don’t. The file is read on this phone and is not sent anywhere.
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

        <Button
          kind="quiet"
          label={fileName ? 'Choose another file' : 'Choose a CSV or PDF file'}
          onPress={() => run(pickFile)}
          disabled={busy || pdfJob !== null}
        />
        {pdfJob ? <Notice>Reading {pdfJob.name}… The first PDF after opening the app can take a minute.</Notice> : null}
        {/* The hidden PDF reader. It is one point wide and shows nothing. See components/pdf-reader.tsx. */}
        {pdfJob ? (
          <View style={styles.hidden} pointerEvents="none">
            <PdfReader
              key={pdfJob.id}
              base64={pdfJob.base64}
              onPages={async (pages) => pdfAnswer(pdfJob.id, { pages })}
              onProblem={async (problem) => pdfAnswer(pdfJob.id, { problem })}
              dom={{ scrollEnabled: false }}
            />
          </View>
        ) : null}
        {pasting ? (
          <View>
            <Label>Or paste the statement’s text</Label>
            <TextInput
              value={fileName ? '' : rawText}
              onChangeText={(text) => {
                setPdfJob(null);
                startOver(text, null);
              }}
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
        {pdf?.problem ? <Notice tone="bad">{pdf.problem}</Notice> : null}
        {reading?.problem ? <Notice tone="bad">{reading.problem}</Notice> : null}

        {/* One PDF can hold several accounts. Mixing them would offer another account's lines to add here. */}
        {pdf && !pdf.problem && pdf.accounts > 1 ? (
          <Card style={styles.card}>
            <Text style={type.bodyStrong}>This PDF holds {pdf.accounts} accounts. Which one is {account?.name ?? 'this account'}?</Text>
            <Text style={type.small}>
              {pdf.openingCents !== null && pdf.closingCents !== null
                ? `The one shown starts at ${formatCents(pdf.openingCents)} and ends at ${formatCents(pdf.closingCents)}.`
                : 'They are in the order the PDF prints them.'}
            </Text>
            <View style={styles.wrap}>
              {Array.from({ length: pdf.accounts }, (_, index) => (
                <Chip
                  key={index}
                  label={`Account ${index + 1}`}
                  selected={pdfAccount === index}
                  onPress={() => {
                    setPdfAccount(index);
                    setDateOrder(null);
                    setPlusMeans(null);
                    setClosingText('');
                    setClosingFlipped(false);
                    setMessage(null);
                  }}
                />
              ))}
            </View>
          </Card>
        ) : null}

        {/* Question 1: only asked when the file's own dates do not settle it. */}
        {reading && !reading.problem && reading.exampleDate && (reading.dateOrderUnclear || dateOrder) ? (
          <Card style={styles.card}>
            <Text style={type.bodyStrong}>How should the date “{reading.exampleDate}” be read?</Text>
            <Text style={type.small}>The file doesn’t say whether the day or the month comes first.</Text>
            <View style={styles.wrap}>
              {(['dmy', 'mdy'] as const).map((order) => {
                const read = findDate(reading.exampleDate ?? '', { order, today: readAsOf, wholeText: true });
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
              {pdf && plusMeans === null && provenByBalances ? (
                <Text style={type.small}>
                  The statement’s balances show that a plain amount here is money {provenByBalances === 'out' ? 'out' : 'in'}.
                </Text>
              ) : null}
            </Card>

            {/* Only a PDF gets this check. A CSV file has every line by construction. */}
            {addUp?.verdict === 'adds-up' ? (
              <Notice tone="good">
                No line is missing. The {reading.lines.length} {reading.lines.length === 1 ? 'line adds' : 'lines add'} up, to the
                cent, to the balances printed on the statement.
              </Notice>
            ) : null}
            {addUp?.verdict === 'gap' ? (
              <Notice tone="bad">
                These lines do not add up to the balances printed on the statement. They are off by{' '}
                {formatCents(addUp.gapCents)}. A line was probably missed or misread in the PDF, so check the lists below
                with care. A CSV file, if your bank offers one, is the safer choice.
              </Notice>
            ) : null}
            {addUp?.verdict === 'no-balances' ? (
              <Notice>
                This PDF prints no balances to check the lines against, so the app can’t tell whether a line was missed.
                Count the lines against the statement.
              </Notice>
            ) : null}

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
              placeholder={pdfClosing !== null ? centsToInput(Math.abs(pdfClosing)) : '0.00'}
              keyboardType="decimal-pad"
              returnKeyType="done"
            />
            {pdfClosing !== null && closingText.trim() === '' ? (
              <Text style={type.small}>
                Read from the PDF: {formatCents(Math.abs(pdfClosing))}
                {owes ? (pdfClosing > 0 ? ' in credit' : ' owed') : pdfClosing < 0 ? ' overdrawn' : ''}. Type a number
                above to use yours instead.
              </Text>
            ) : null}
            {/* This switch is about a typed number. The PDF's own balance already says which way it runs. */}
            {pdfClosing !== null && closingText.trim() === '' ? null : (
              <View style={styles.wrap}>
                <Chip
                  label={owes ? 'The card is in credit instead' : 'The account is overdrawn'}
                  selected={closingFlipped}
                  onPress={() => setClosingFlipped((flipped) => !flipped)}
                />
              </View>
            )}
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
  // The hidden PDF reader: one point of space, off to the side, so its web view exists but shows nothing.
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'hidden' },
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
