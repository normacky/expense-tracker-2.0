/**
 * READING A CSV FILE
 *
 * A CSV file is a table saved as plain text: one line per row, with commas
 * between the cells. Banks let you download statements this way.
 *
 * Splitting each line at its commas is not enough. A shop's name can hold a
 * comma itself ("COFFEE, TEA & CO"), and the bank then wraps that cell in
 * quotes. This reader goes through the text one character at a time so that
 * such a cell stays in one piece.
 */

/** Finds what separates the cells: a comma, a semicolon or a tab. */
function findSeparator(text: string): string {
  const firstLines = text.split(/\r?\n/).filter((line) => line.trim() !== '').slice(0, 10).join('\n');
  let best = ',';
  let bestCount = 0;
  for (const candidate of [',', ';', '\t']) {
    // Count only separators outside quoted cells.
    let count = 0;
    let quoted = false;
    let atCellStart = true;
    for (const char of firstLines) {
      if (quoted) {
        if (char === '"') quoted = false;
      } else if (char === '"' && atCellStart) {
        quoted = true;
      } else if (char === candidate) {
        count++;
        atCellStart = true;
        continue;
      } else if (char === '\n') {
        atCellStart = true;
        continue;
      }
      if (char !== ' ') atCellStart = false;
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Turns CSV text into rows of cells. Empty rows are left out. */
export function parseCsv(input: string): string[][] {
  // Some programs put an invisible mark at the very start of the file. Drop it.
  const text = input.replace(/^\uFEFF/, '');
  const separator = findSeparator(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'; // two quotes in a row mean one real quote
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell.trim() === '') {
      // A quote opens a quoted cell only at the START of a cell. In the middle
      // of one it is just a character, as in: MONITOR 24" WIDE.
      quoted = true;
      cell = '';
    } else if (char === separator) {
      endCell();
    } else if (char === '\n') {
      endRow();
    } else if (char !== '\r') {
      cell += char;
    }
  }
  endRow(); // the last line may have no line break after it
  return rows;
}
