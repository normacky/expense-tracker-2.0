/**
 * READ A RECEIPT  (a photo of a receipt or an invoice)
 *
 * Take a photo, or choose one, and the app reads the shop, the date and the
 * total out of it.
 *
 * Nothing is saved on this screen. "Continue" opens the Add screen with what
 * was read already filled in, for you to check, pick a bucket and save.
 *
 * THE PHOTO STAYS ON THE PHONE. It is read here, by a text reader that comes
 * with the app (see components/receipt-reader.tsx). It is not sent anywhere
 * and it is not kept.
 *
 * A PHOTO IS READ WITH MISTAKES, so this screen shows what it read and where
 * it is unsure. It asks rather than guesses: which amount is the total when
 * the receipt does not say, and which day when a date reads two ways.
 */

import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import ReceiptReader from '@/components/receipt-reader';
import { Button, Card, Chip, Divider, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { formatForeign } from '@/engine/currency';
import { dateLabel } from '@/engine/dates';
import { centsToInput, formatCents } from '@/engine/money';
import { readReceipt, type ReceiptAmount } from '@/engine/receipt';
import { checkPhotoProblem, checkPhotoText } from '@/ocr/from-web-view';
import type { PhotoProblem } from '@/ocr/read-photo';
import { useStore } from '@/store/store';
import { space, type } from '@/theme/type';

/**
 * How long the hidden reader gets before the screen gives up on it. A phone
 * reads a receipt in seconds, but the first read after opening the app also
 * has to load the reader.
 */
const PHOTO_WAIT_MS = 120_000;
/** The largest photo taken on, written as base64 text: about 12 MB of picture. */
const MAX_PHOTO_BASE64 = 16_000_000;

const WORDS: Record<PhotoProblem | 'silent' | 'not-opened' | 'too-big' | 'no-camera', string> = {
  unreadable: 'That file could not be opened as a picture. Choose a photo instead.',
  'too-old': 'This phone’s built-in browser is too old to read photos. Add the entry by hand instead.',
  failed: 'The photo could not be read this time. Try again, or add the entry by hand.',
  silent:
    'The photo reader did not answer. Close this screen, open it again and try once more. If it keeps happening, add the entry by hand.',
  'not-opened': 'That photo could not be opened. Try again, or add the entry by hand.',
  'too-big': 'That photo is too large to read here. Take it again from a little further away.',
  'no-camera':
    'The app is not allowed to use the camera. Choose a photo instead, or allow the camera for Expo Go in the phone’s settings.',
};

/** "S$30.41", or "USD 12.50" when the receipt named another currency. */
function amountLabel(amount: ReceiptAmount): string {
  return amount.currency ? formatForeign(amount.cents, amount.currency) : formatCents(amount.cents);
}

export default function ReceiptScreen() {
  const { today } = useStore();
  // A photo that is being read right now. While this is set, the hidden reader is on the screen.
  const [job, setJob] = useState<{ id: number; base64: string; mime: string } | null>(null);
  const nextJob = useRef(1);
  // What the reader returned for the last photo. Null before any photo was read.
  const [text, setText] = useState<{ lines: string[]; confidence: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Your answers to the two questions this screen can ask.
  const [pickedTotal, setPickedTotal] = useState<number | null>(null);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const { busy, run } = useBusy();

  const reading = useMemo(() => (text ? readReceipt(text.lines, today) : null), [text, today]);

  /** Forgets the last receipt, so an old reading never sits under a new photo or a new message. */
  function clearReading() {
    setText(null);
    setPickedTotal(null);
    setPickedDate(null);
    setShowText(false);
  }

  async function pick(from: 'camera' | 'library') {
    setProblem(null);
    try {
      if (from === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) return setProblem(WORDS['no-camera']);
      }
      // A smaller file reads just as well and crosses into the reader faster.
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, base64: true, exif: false };
      const result =
        from === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return; // you backed out, so nothing changes
      // In a web browser the picture arrives inside the address itself ("data:image/jpeg;base64,....").
      const inAddress = /^data:([^;,]+);base64,(.*)$/.exec(asset.uri);
      const base64 = asset.base64 ?? inAddress?.[2] ?? null;
      // A new photo was chosen, so the last receipt goes, whether or not this one can be read.
      clearReading();
      if (!base64) return setProblem(WORDS['not-opened']);
      if (base64.length > MAX_PHOTO_BASE64) return setProblem(WORDS['too-big']);
      // Hand the photo to the hidden reader. Its answer arrives in `answer`.
      setJob({ id: nextJob.current++, base64, mime: asset.mimeType ?? inAddress?.[1] ?? 'image/jpeg' });
    } catch {
      // The phone could not hand the photo over. The last receipt goes too: it is not this photo.
      setJob(null);
      clearReading();
      setProblem(WORDS['not-opened']);
    }
  }

  /**
   * The hidden reader's answer. `id` says which photo it is about, so a late
   * answer about an earlier photo is ignored.
   */
  function answer(id: number, outcome: { lines: unknown; confidence: unknown } | { problem: unknown }) {
    if (!job || job.id !== id) return;
    setJob(null);
    if ('problem' in outcome) {
      return setProblem(outcome.problem === 'silent' ? WORDS.silent : WORDS[checkPhotoProblem(outcome.problem)]);
    }
    // What comes back from the web view is checked like anything else from outside.
    const checked = checkPhotoText(outcome.lines, outcome.confidence);
    if (!checked) return setProblem(WORDS.failed);
    setText(checked);
  }

  // If the hidden reader never answers, say so. Without this the screen would wait for ever.
  const waitingFor = job?.id ?? null;
  const giveUp = useRef(answer);
  giveUp.current = answer;
  useEffect(() => {
    if (waitingFor === null) return;
    const timer = setTimeout(() => giveUp.current(waitingFor, { problem: 'silent' }), PHOTO_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waitingFor]);

  const total = reading ? (reading.total ?? (pickedTotal !== null ? reading.choices[pickedTotal] : null)) : null;
  // A date that reads two ways is only used once you have said which.
  const date = reading ? (reading.otherDate ? pickedDate : reading.date) : null;

  function carryOn() {
    if (!reading) return;
    // "replace" swaps this screen for Add, so closing Add goes straight back to where you were.
    router.replace({
      pathname: '/add',
      params: {
        from: 'receipt',
        type: 'expense',
        ...(total
          ? total.currency
            ? // Another currency: Add opens on that currency with its amount. The S$ cost is worked out there.
              { currency: total.currency, foreignAmount: centsToInput(total.cents) }
            : { amount: centsToInput(total.cents) }
          : {}),
        ...(reading.payee ? { payee: reading.payee } : {}),
        ...(date ? { date } : {}),
      },
    });
  }

  return (
    <Page bottomInset>
      <TopBar title="Read a receipt" onClose={() => router.back()} />
      <Scroll>
        <Text style={type.body}>
          Take a photo of a receipt or an invoice, or choose one you already have. The app reads the shop, the date
          and the total for you to check.
        </Text>
        <Button label="Take a photo" onPress={() => run(() => pick('camera'))} disabled={busy || job !== null} />
        <Button
          kind="quiet"
          label="Choose a photo"
          onPress={() => run(() => pick('library'))}
          disabled={busy || job !== null}
        />
        <Text style={type.small}>
          The photo is read on this phone. It is not sent anywhere and it is not kept. Lay the receipt flat, in good
          light, and fill the picture with it.
        </Text>

        {job ? <Notice>Reading the photo… This can take up to a minute.</Notice> : null}
        {/* The hidden photo reader. It is one point wide and shows nothing. See components/receipt-reader.tsx. */}
        {job ? (
          <View style={styles.hidden} pointerEvents="none">
            <ReceiptReader
              key={job.id}
              base64={job.base64}
              mime={job.mime}
              onText={async (lines, confidence) => answer(job.id, { lines, confidence })}
              onProblem={async (found) => answer(job.id, { problem: found })}
              dom={{ scrollEnabled: false }}
            />
          </View>
        ) : null}

        {problem ? <Notice tone="bad">{problem}</Notice> : null}

        {text && !reading ? (
          <Notice tone="bad">
            I couldn’t find an amount in that photo. Try again with the receipt flat, in good light and filling the
            picture. Or add the entry by hand.
          </Notice>
        ) : null}

        {text && reading ? (
          <Card style={styles.card}>
            <Text style={type.heading}>What I read</Text>
            <Line label="Shop" value={reading.payee || 'Not found'} />
            <Divider />

            {reading.otherDate && reading.date ? (
              <View style={styles.question}>
                <Text style={type.body}>The date can be read two ways. Which day is it?</Text>
                <View style={styles.chips}>
                  {[reading.date, reading.otherDate].map((option) => (
                    <Chip
                      key={option}
                      label={dateLabel(option)}
                      selected={pickedDate === option}
                      onPress={() => setPickedDate(option)}
                    />
                  ))}
                </View>
              </View>
            ) : (
              <Line label="Date" value={reading.date ? dateLabel(reading.date) : 'Not found, so today'} />
            )}
            <Divider />

            {reading.total ? (
              <View style={styles.block}>
                <Line label="Total" value={amountLabel(reading.total)} />
                <Text style={type.small}>
                  {reading.totalAddsUp
                    ? 'The lines above it on the receipt add up to this.'
                    : reading.totalSeenTwice
                      ? 'This amount shows twice on the receipt.'
                      : 'Read from the line that names the total. Nothing else on the receipt confirms it, so check it.'}
                </Text>
              </View>
            ) : (
              <View style={styles.question}>
                <Text style={type.body}>
                  {reading.choices.length > 1
                    ? 'I couldn’t tell which amount is the total. Which is it?'
                    : 'I found one amount, but no line calls it the total. Is this it?'}
                </Text>
                <View style={styles.chips}>
                  {reading.choices.map((choice, index) => (
                    <Chip
                      key={`${choice.currency ?? ''}${choice.cents}`}
                      label={amountLabel(choice)}
                      selected={pickedTotal === index}
                      onPress={() => setPickedTotal(pickedTotal === index ? null : index)}
                    />
                  ))}
                </View>
                <Text style={type.small}>If none is right, carry on and type it on the next screen.</Text>
              </View>
            )}

            {text.confidence < 60 ? (
              <Notice>
                The reader was unsure about this photo. A flat receipt in good light, filling the picture, reads
                better.
              </Notice>
            ) : null}
            <Text style={type.small}>
              A photo is read with mistakes. Check the shop, the date and the amount against the receipt on the next
              screen. Nothing is saved until you save it there.
            </Text>
            <Button label="Continue" onPress={carryOn} />
            <Button
              kind="quiet"
              label={showText ? 'Hide the text I read' : 'Show the text I read'}
              onPress={() => setShowText(!showText)}
            />
            {showText ? (
              <View style={styles.read}>
                {text.lines.map((line, index) => (
                  <Text key={index} style={type.small}>
                    {line}
                  </Text>
                ))}
              </View>
            ) : null}
          </Card>
        ) : null}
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
  card: { gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  value: { flex: 1, textAlign: 'right' },
  block: { gap: 2 },
  question: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  read: { gap: 2 },
  // The hidden photo reader: one point of space, off to the side, so its web view exists but shows nothing.
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'hidden' },
});
