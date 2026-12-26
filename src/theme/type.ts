/**
 * TEXT STYLES
 *
 * The app uses one typeface, Instrument Sans, in four weights. On phones each
 * weight is its own font file, so a style picks a font NAME rather than
 * setting "bold".
 */
import { StyleSheet } from 'react-native';

import { colors } from './colors';

export const font = {
  regular: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_700Bold',
} as const;

export const type = StyleSheet.create({
  /** Small capital labels such as LEFT TO ASSIGN. */
  label: { fontFamily: font.semibold, fontSize: 11, letterSpacing: 0.9, color: colors.muted, textTransform: 'uppercase' },
  /** Screen titles. */
  title: { fontFamily: font.bold, fontSize: 26, color: colors.ink },
  /** Headings inside a screen. */
  heading: { fontFamily: font.semibold, fontSize: 17, color: colors.ink },
  /** Ordinary text. */
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: colors.ink },
  bodyStrong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21, color: colors.ink },
  /** Smaller supporting text. */
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: colors.muted },
  /** Amounts in rows. Digits are all the same width so columns line up. */
  amount: { fontFamily: font.semibold, fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] },
  /** The one big number on a screen. */
  hero: { fontFamily: font.bold, fontSize: 38, color: colors.ink, fontVariant: ['tabular-nums'] },
});

/** Space between things, in steps. Using the steps keeps screens even. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;
