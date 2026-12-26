/**
 * COLOURS
 *
 * Every colour in the app comes from this list. Screens never write a colour
 * code themselves. Change a value here and the whole app follows.
 * The look: warm paper-like neutrals and one confident green.
 */
export const colors = {
  /** The page behind everything. */
  bg: '#FAFAF7',
  /** Cards and sheets that sit on the page. */
  card: '#FFFFFF',
  /** The rounded square behind an emoji, and quiet buttons. */
  tile: '#F2F2EB',
  /** Thin lines between rows. */
  line: '#EAEAE2',
  /** The empty part of a progress bar. */
  track: '#EDEDE5',
  /** Main text. */
  ink: '#1D1D18',
  /** Secondary text. */
  muted: '#73736A',
  /** Money you have, and the main action. */
  green: '#167A52',
  greenSoft: '#E3F1EA',
  /** Overspent, and money owed. Kept gentle, never alarming. */
  red: '#B5371F',
  redSoft: '#FBEBE7',
  /** Text on top of green. */
  onGreen: '#FFFFFF',
} as const;
