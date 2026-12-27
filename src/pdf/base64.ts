/**
 * BYTES TO BASE64 TEXT
 *
 * A PDF is a file of raw bytes. The hidden PDF reader runs in a web view, and
 * only plain text and numbers can be handed to a web view. Base64 is a way
 * of writing bytes as ordinary letters and digits, so the file can cross.
 *
 * On a phone, Expo reads a file straight to base64. This function is for the
 * web preview, where the browser hands over the bytes instead.
 */

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  // Text is built in pieces. Adding to one huge string letter by letter is slow.
  const pieces: string[] = [];
  let piece = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    // Three bytes (24 bits) become four letters (6 bits each).
    piece += LETTERS[a >> 2];
    piece += LETTERS[((a & 3) << 4) | (b >> 4)];
    // "=" fills the end when the file's length is not a multiple of three.
    piece += i + 1 < bytes.length ? LETTERS[((b & 15) << 2) | (c >> 6)] : '=';
    piece += i + 2 < bytes.length ? LETTERS[c & 63] : '=';
    if (piece.length >= 8192) {
      pieces.push(piece);
      piece = '';
    }
  }
  pieces.push(piece);
  return pieces.join('');
}
