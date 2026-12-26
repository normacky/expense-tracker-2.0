/**
 * BUCKET  (new or edit)
 *
 * Opened as /bucket/new to make a bucket, or /bucket/<id> to rename it,
 * change its emoji, or remove it.
 */

import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, ConfirmButton, Field, Label, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { bucketHasHistory } from '@/engine/budget';
import { newId, useStore } from '@/store/store';
import { EMOJI_CHOICES } from '@/store/seed';
import { colors } from '@/theme/colors';
import { space, type } from '@/theme/type';

export default function BucketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ledger, saveBucket, removeBucket } = useStore();
  const existing = id === 'new' ? undefined : ledger.buckets.find((b) => b.id === id);

  const [bucketId] = useState(() => existing?.id ?? newId());
  const [name, setName] = useState(existing?.name ?? '');
  const [emoji, setEmoji] = useState(existing?.emoji ?? EMOJI_CHOICES[0]);
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, run } = useBusy();

  async function save() {
    const refusal = await saveBucket({
      id: bucketId,
      name,
      emoji,
      sortOrder: existing?.sortOrder ?? 0, // the store gives a new bucket its place at the end
      archived: false,
    });
    if (refusal) return setProblem(refusal);
    router.back();
  }

  async function remove() {
    const refusal = await removeBucket(bucketId);
    if (refusal) return setProblem(refusal);
    // Leave both this screen and the Assign screen under it; the bucket is gone.
    router.dismissAll();
  }

  if (id !== 'new' && (!existing || existing.archived)) {
    return (
      <Page bottomInset>
        <TopBar title="Bucket" onClose={() => router.back()} />
        <Scroll>
          <Notice>
            {existing ? 'This bucket was removed. To use it again, make a new bucket with the same name.' : 'This bucket no longer exists.'}
          </Notice>
        </Scroll>
      </Page>
    );
  }

  return (
    <Page bottomInset>
      <TopBar title={existing ? 'Edit bucket' : 'New bucket'} onClose={() => router.back()} />
      <Scroll>
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="Groceries, Transport, Fun…"
          maxLength={30}
          autoFocus={!existing}
          returnKeyType="done"
        />

        <View>
          <Label>Picture</Label>
          <View style={styles.grid}>
            {EMOJI_CHOICES.map((choice) => (
              <Pressable
                key={choice}
                onPress={() => setEmoji(choice)}
                accessibilityLabel={`Picture ${choice}`}
                style={[styles.emoji, choice === emoji && styles.emojiOn]}>
                <Text style={styles.emojiText}>{choice}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <Button label="Save" onPress={() => run(save)} disabled={busy} />

        {existing ? (
          <View style={styles.remove}>
            <Text style={type.small}>
              {bucketHasHistory(ledger, existing.id)
                ? 'Removing hides the bucket. Money left in it goes back to Left to assign. Its past entries stay in Activity.'
                : 'This bucket has never been used, so it can be deleted completely.'}
            </Text>
            <ConfirmButton label="Remove this bucket" confirmLabel="Tap again to remove" onConfirm={() => run(remove)} />
          </View>
        ) : null}
      </Scroll>
    </Page>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  emoji: {
    width: 46, height: 46, borderRadius: 14, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center',
  },
  emojiOn: { borderColor: colors.green, borderWidth: 2, backgroundColor: colors.greenSoft },
  emojiText: { fontSize: 22 },
  remove: { gap: space.sm, marginTop: space.xl },
});
