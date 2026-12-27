/**
 * SHARED BUILDING BLOCKS
 *
 * Small pieces that many screens use: the page frame, the top bar, cards,
 * buttons, chips. Building screens out of the same few pieces is what keeps
 * the app looking like one app.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { Children, useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

/** The frame of every screen: background colour, and space for the status bar and home bar. */
export function Page({ children, bottomInset = false }: { children: ReactNode; bottomInset?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { paddingTop: insets.top, paddingBottom: bottomInset ? insets.bottom : 0 }]}>
      {children}
    </View>
  );
}

/** A scrolling area with the standard side margins. */
export function Scroll({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.scrollContent, style]}
      keyboardShouldPersistTaps="handled"
      // iPhone: make room for the keyboard and keep the box being typed in visible.
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

/** The bar at the top of a screen that was opened on top of another: a close button and a title. */
export function TopBar({ title, onClose, right }: { title: string; onClose: () => void; right?: ReactNode }) {
  return (
    <View style={styles.topBar}>
      <Pressable onPress={onClose} hitSlop={12} style={styles.topBarButton} accessibilityLabel="Close">
        <Ionicons name="close" size={24} color={colors.ink} />
      </Pressable>
      <Text style={[type.heading, styles.topBarTitle]} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.topBarButton}>{right}</View>
    </View>
  );
}

/** The large title at the top of a tab. */
export function TabTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={styles.tabTitle}>
      <Text style={type.title}>{title}</Text>
      {right}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** A thin line between rows inside a card. */
export function Divider() {
  return <View style={styles.divider} />;
}

/** A small capital heading above a group, such as PAID FROM. */
export function Label({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.label, style]}>
      <Text style={type.label}>{children}</Text>
    </View>
  );
}

type ButtonKind = 'primary' | 'quiet' | 'danger';

export function Button({
  label, onPress, kind = 'primary', disabled = false, style,
}: {
  label: string; onPress: () => void; kind?: ButtonKind; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.buttonPrimary,
        kind === 'quiet' && styles.buttonQuiet,
        kind === 'danger' && styles.buttonDanger,
        disabled && styles.buttonDisabled,
        pressed && styles.pressed,
        style,
      ]}>
      <Text
        style={[
          styles.buttonText,
          kind === 'primary' && { color: colors.onGreen },
          kind === 'danger' && { color: colors.red },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A button for things that cannot be undone. The first tap only arms it and
 * changes its words. The second tap does the deed. This takes the place of
 * an "Are you sure?" pop-up and works the same on every phone.
 */
export function ConfirmButton({
  label, confirmLabel, onConfirm,
}: { label: string; confirmLabel: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  const armedAt = useRef(0);

  // An armed button calms down again after a few seconds, so that a tap
  // much later is a fresh first tap.
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <Button
      kind="danger"
      label={armed ? confirmLabel : label}
      onPress={() => {
        if (!armed) {
          armedAt.current = Date.now();
          setArmed(true);
          return;
        }
        // A fast double tap is one slip of the finger, not two decisions. Ignore the second half.
        if (Date.now() - armedAt.current < 700) return;
        setArmed(false);
        onConfirm();
      }}
    />
  );
}

/**
 * Guards a Save or Delete against being run twice at once. `run` ignores a
 * second call while the first is still going. `busy` is true meanwhile.
 */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, run };
}

/**
 * True while the phone's own keyboard is on screen. It follows the keyboard
 * itself, because on Android the keyboard can be closed with the back
 * gesture while the text box still counts as selected.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

/** A rounded option that can be selected, such as a bucket or an account. */
export function Chip({
  label, emoji, selected, onPress,
}: { label: string; emoji?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}>
      {emoji ? <Text style={styles.chipEmoji}>{emoji}</Text> : null}
      <Text style={[styles.chipText, selected && { color: colors.onGreen }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * One row of chips that scrolls sideways when there are many.
 *
 * Pass `selectedIndex` (the place of the selected chip, counting from 0) and
 * the row slides by itself so that chip is never cut off at an edge.
 */
export function ChipRow({ children, selectedIndex = -1 }: { children: ReactNode; selectedIndex?: number }) {
  // ComponentRef means: the thing a ScrollView hands back when you ask to hold on to it.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where each chip sits in the row, how wide the row is on screen, and how far it has been slid.
  const spots = useRef<{ x: number; width: number }[]>([]);
  const view = useRef({ width: 0, offset: 0 });
  const EDGE = 16; // a little air between the chip and the edge

  const reveal = useCallback(() => {
    const spot = spots.current[selectedIndex];
    const { width, offset } = view.current;
    if (!spot || width === 0) return;
    if (spot.x < offset) {
      scroller.current?.scrollTo({ x: Math.max(spot.x - EDGE, 0), animated: true });
    } else if (spot.x + spot.width > offset + width) {
      scroller.current?.scrollTo({ x: spot.x + spot.width - width + EDGE, animated: true });
    }
  }, [selectedIndex]);

  // Runs when another chip becomes the selected one.
  useEffect(reveal, [reveal]);

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={32}
      onScroll={(event) => {
        view.current.offset = event.nativeEvent.contentOffset.x;
      }}
      onLayout={(event) => {
        view.current.width = event.nativeEvent.layout.width;
        reveal();
      }}
      contentContainerStyle={styles.chipRow}>
      {Children.toArray(children).map((child, index) => (
        <View
          key={index}
          onLayout={(event) => {
            const { x, width } = event.nativeEvent.layout;
            spots.current[index] = { x, width };
            if (index === selectedIndex) reveal();
          }}>
          {child}
        </View>
      ))}
    </ScrollView>
  );
}

/** The rounded square that holds a bucket's emoji. */
export function EmojiTile({ emoji, size = 40 }: { emoji: string; size?: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size * 0.3 }]}>
      <Text style={{ fontSize: size * 0.5 }}>{emoji}</Text>
    </View>
  );
}

/** A text box with a label above it. */
export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View>
      <Label>{label}</Label>
      <TextInput
        placeholderTextColor={colors.muted}
        {...input}
        style={[styles.input, input.style]}
      />
    </View>
  );
}

/** A coloured message box. "bad" is for something that stopped a save. */
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'bad' | 'good' }) {
  const background = tone === 'bad' ? colors.redSoft : tone === 'good' ? colors.greenSoft : colors.tile;
  const color = tone === 'bad' ? colors.red : tone === 'good' ? colors.green : colors.ink;
  return (
    <View style={[styles.notice, { backgroundColor: background }]}>
      <Text style={[type.small, { color }]}>{children}</Text>
    </View>
  );
}

/** A progress bar. `fraction` runs from 0 (empty) to 1 (full). */
export function Bar({ fraction, over = false }: { fraction: number; over?: boolean }) {
  const width = Math.max(0, Math.min(1, fraction)) * 100;
  return (
    <View style={styles.barTrack}>
      <View style={[styles.barFill, { width: `${width}%`, backgroundColor: over ? colors.red : colors.green }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.md },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.md, height: 52,
  },
  topBarButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { flex: 1, textAlign: 'center' },
  tabTitle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md,
  },
  card: {
    backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg,
    borderWidth: 1, borderColor: colors.line,
  },
  divider: { height: 1, backgroundColor: colors.line },
  label: { paddingTop: space.sm, paddingBottom: space.sm },
  button: {
    height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  buttonPrimary: { backgroundColor: colors.green },
  buttonQuiet: { backgroundColor: colors.tile },
  buttonDanger: { backgroundColor: colors.redSoft },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { fontFamily: font.semibold, fontSize: 16, color: colors.ink },
  pressed: { opacity: 0.6 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14,
    borderRadius: radius.pill, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
  },
  chipSelected: { backgroundColor: colors.green, borderColor: colors.green },
  chipEmoji: { fontSize: 16 },
  chipText: { fontFamily: font.medium, fontSize: 14, color: colors.ink, maxWidth: 220 },
  chipRow: { gap: space.sm, paddingRight: space.lg },
  tile: { backgroundColor: colors.tile, alignItems: 'center', justifyContent: 'center' },
  input: {
    height: 50, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.card, paddingHorizontal: space.md,
    fontFamily: font.regular, fontSize: 16, color: colors.ink,
  },
  notice: { borderRadius: radius.md, padding: space.md },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
});
