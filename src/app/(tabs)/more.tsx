/**
 * MORE
 *
 * The housekeeping screen: two tools (read a bank alert, check a statement),
 * where the data lives, a self-check of the sums, example data to play with,
 * and a way to start over.
 */

import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text } from 'react-native';

import { Button, Card, ConfirmButton, Notice, Page, Scroll, TabTitle } from '@/components/ui';
import { booksGapCents } from '@/engine/budget';
import { formatCents } from '@/engine/money';
import { useStore } from '@/store/store';
import { space, type } from '@/theme/type';

export default function MoreScreen() {
  const { ledger, loadExample, eraseAll } = useStore();
  const [message, setMessage] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null);

  const gap = useMemo(() => booksGapCents(ledger), [ledger]);
  const isEmpty = ledger.accounts.length === 0 && ledger.buckets.length === 0;

  const report = (problem: string | null, success: string) =>
    setMessage(problem ? { text: problem, tone: 'bad' } : { text: success, tone: 'good' });

  return (
    <Page>
      <TabTitle title="More" />
      <Scroll>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

        <Card style={{ gap: space.sm }}>
          <Text style={type.heading}>Tools</Text>
          <Text style={type.body}>
            Paste a payment alert from your bank, or take a photo of a receipt, and the app fills in the entry. Or
            open a statement and the app checks your entries against it.
          </Text>
          <Button kind="quiet" label="Read a bank alert" onPress={() => router.push('/alert')} />
          <Button kind="quiet" label="Read a receipt photo" onPress={() => router.push('/receipt')} />
          <Button kind="quiet" label="Check a statement" onPress={() => router.push('/statement')} />
        </Card>

        <Card style={{ gap: space.sm }}>
          <Text style={type.heading}>Your data</Text>
          <Text style={type.body}>
            Everything is saved on this phone only. It is not backed up yet. If you delete the app, the data
            goes with it. While you are trying the app inside Expo Go, treat what you enter as a test: that
            data can be lost when Expo Go is updated or cleared.
          </Text>
        </Card>

        <Card style={{ gap: space.sm }}>
          <Text style={type.heading}>Books check</Text>
          {gap === 0 ? (
            <Notice tone="good">
              All good. The money in your everyday accounts, with what you owe others taken off, equals Left
              to assign plus what your buckets hold, to the cent. Money others owe you is kept apart until
              they pay.
            </Notice>
          ) : (
            <Notice tone="bad">
              The accounts and the plan differ by {formatCents(Math.abs(gap))}. This should never happen.
              Please report it.
            </Notice>
          )}
        </Card>

        <Card style={{ gap: space.sm }}>
          <Text style={type.heading}>Example data</Text>
          <Text style={type.body}>
            {isEmpty
              ? 'Fill the app with a made-up household to look around. You can erase it afterwards.'
              : 'Example data can only be loaded into an empty app.'}
          </Text>
          {isEmpty ? (
            <Button
              kind="quiet"
              label="Load example data"
              onPress={async () => report(await loadExample(), 'Example data loaded. Have a look at Plan.')}
            />
          ) : null}
        </Card>

        <Card style={{ gap: space.sm }}>
          <Text style={type.heading}>Start over</Text>
          <Text style={type.body}>Removes every account, bucket and entry from this phone. This cannot be undone.</Text>
          <ConfirmButton
            label="Erase everything"
            confirmLabel="Tap again to erase everything"
            onConfirm={async () => report(await eraseAll(), 'Everything was erased.')}
          />
        </Card>

        <Text style={[type.small, { textAlign: 'center' }]}>
          Buckets {Constants.expoConfig?.version ?? ''}
        </Text>
      </Scroll>
    </Page>
  );
}
