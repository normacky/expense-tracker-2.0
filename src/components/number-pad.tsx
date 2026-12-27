/**
 * THE NUMBER PAD
 *
 * The app's own keys for typing an amount. Big, always in the same place,
 * and the same on every phone. The typing rules live in engine/keypad.ts.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PadKey } from '@/engine/keypad';
import { colors } from '@/theme/colors';
import { font, radius, space } from '@/theme/type';

const ROWS: PadKey[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'back'],
];

export function NumberPad({ onKey }: { onKey: (key: PadKey) => void }) {
  return (
    <View style={styles.pad}>
      {ROWS.map((row) => (
        <View key={row.join('')} style={styles.row}>
          {row.map((key) => (
            <Pressable
              key={key}
              onPress={() => onKey(key)}
              accessibilityRole="button"
              accessibilityLabel={key === 'back' ? 'Delete' : key === '.' ? 'Point' : key}
              style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}>
              {key === 'back' ? (
                <Ionicons name="backspace-outline" size={24} color={colors.ink} />
              ) : (
                <Text style={styles.keyText}>{key}</Text>
              )}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Kept a little short, so more of the form shows above the pad.
  pad: { gap: 6 },
  row: { flexDirection: 'row', gap: space.sm },
  key: {
    flex: 1, height: 46, borderRadius: radius.md, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center',
  },
  keyPressed: { backgroundColor: colors.tile },
  keyText: { fontFamily: font.medium, fontSize: 22, color: colors.ink },
});
