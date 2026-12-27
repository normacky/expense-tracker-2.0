/**
 * CHECKING WHAT THE PHOTO READER HANDS BACK
 *
 * The reader runs in a hidden web view. What crosses back into the app is
 * plain data, and the app does not take its shape on trust: this file checks
 * it is a list of short lines of text and a number, and nothing else.
 */

import { MAX_LINE_LENGTH, MAX_LINES, type PhotoProblem, type PhotoText } from './read-photo';

const PROBLEMS: PhotoProblem[] = ['unreadable', 'too-old', 'failed'];

/** The lines and the confidence, or null if what came back is not that. */
export function checkPhotoText(lines: unknown, confidence: unknown): PhotoText | null {
  if (!Array.isArray(lines) || lines.length > MAX_LINES) return null;
  const checked: string[] = [];
  for (const line of lines) {
    if (typeof line !== 'string' || line.length > MAX_LINE_LENGTH) return null;
    checked.push(line);
  }
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 100) return null;
  return { lines: checked, confidence: Math.round(confidence) };
}

/** One of the known problems. Anything else counts as "failed". */
export function checkPhotoProblem(value: unknown): PhotoProblem {
  return PROBLEMS.includes(value as PhotoProblem) ? (value as PhotoProblem) : 'failed';
}
