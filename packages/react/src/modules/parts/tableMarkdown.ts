// GFM pipe tables for AnswerText: single-pass cell splitting with escaped pipes and inline code spans,
// alignment delimiter parsing, streaming partial-delimiter detection, and body row normalization. Kept
// separate from answerMarkdown.ts so each file stays concise and focused on one responsibility.

import type { InlineRun } from './answerMarkdown.ts';

export type TableAlignment = 'left' | 'center' | 'right' | null;

export interface TableBlock {
  kind: 'table';
  alignments: TableAlignment[];
  headers: InlineRun[][];
  rows: InlineRun[][][];
  // How many cells the last body row wrote before padding, so the streaming caret sits in the active cell.
  lastRowCells?: number;
}

const INDENTED = /^(?: {4,}|\t)/;
const DELIMITER_CELL = /^:?-{1,}:?$/;
const PARTIAL_DELIMITER_CHARS = /^[ \t|:-]+$/;
const PARTIAL_LAST_CELL = /^:?-*:?$/;
const EMPTY_PIPE_ROW = /^[ \t]*\|[ \t]*$/;
// Block openers that terminate a GFM table even without a blank line between them.
const TABLE_BREAKER = /^(?: {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$| {0,3}#{1,6}\s| {0,3}>|\s*[-*•]\s+|\s*\d+[.)]\s+)/;

// Unescapes `\|` inside a code span while keeping an even pair of backslashes (`\\`) intact, per GFM §4.10.
function unescapePipes(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\' && text[i + 1] === '\\') {
      out += '\\\\';
      i += 1;
    } else if (text[i] === '\\' && text[i + 1] === '|') {
      out += '|';
      i += 1;
    } else {
      out += text[i];
    }
  }
  return out;
}

interface RowScan {
  parts: string[];
  pipes: number;
  endedWithPipe: boolean;
}

// Scans a trimmed table row once. Unescaped pipes inside closed single-line backtick spans stay inside the
// cell so union types (`'light' | 'dark'`) do not split columns.
function scanRow(trimmed: string): RowScan {
  const parts: string[] = [];
  let current = '';
  let pipes = 0;
  let endedWithPipe = false;
  let noClosingTick = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const char = trimmed[i];
    if (char === '\\' && (trimmed[i + 1] === '\\' || trimmed[i + 1] === '|')) {
      current += trimmed[i + 1] === '|' ? '|' : '\\\\';
      i += 1;
      continue;
    }
    if (char === '\x60' && !noClosingTick) {
      const close = trimmed.indexOf('\x60', i + 1);
      if (close === -1) {
        noClosingTick = true;
      } else if (close > i + 1) {
        current += unescapePipes(trimmed.slice(i, close + 1));
        i = close;
        continue;
      }
    }
    if (char === '|') {
      parts.push(current);
      current = '';
      pipes += 1;
      endedWithPipe = i === trimmed.length - 1;
      continue;
    }
    current += char;
  }
  parts.push(current);
  return { parts, pipes, endedWithPipe };
}

// Splits a candidate table line into trimmed cell strings, or null when the line holds no unescaped pipe.
export function splitTableCells(line: string): string[] | null {
  if (INDENTED.test(line)) {
    return null;
  }
  const trimmed = line.trim();
  if (!trimmed) {
    return null;
  }
  const { parts, pipes, endedWithPipe } = scanRow(trimmed);
  if (pipes === 0) {
    return null;
  }
  if (trimmed[0] === '|') {
    parts.shift();
  }
  if (endedWithPipe) {
    parts.pop();
  }
  return parts.length > 0 ? parts.map((cell) => cell.trim()) : null;
}

function alignmentOf(cell: string): TableAlignment {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) {
    return 'center';
  }
  if (left) {
    return 'left';
  }
  return right ? 'right' : null;
}

// Reads a GFM delimiter row into column alignments, or null when any cell is not a valid divider.
export function parseDelimiterRow(line: string): TableAlignment[] | null {
  const cells = splitTableCells(line);
  if (!cells || !cells.every((cell) => DELIMITER_CELL.test(cell))) {
    return null;
  }
  return cells.map(alignmentOf);
}

// Whether a trailing line during streaming is a lone opening pipe starting a row or delimiter.
export function isEmptyPipeRow(line: string): boolean {
  return EMPTY_PIPE_ROW.test(line);
}

// Whether a trailing line directly under a candidate header row is an incomplete delimiter row while
// streaming (such as `| ---` or `| --- | :`), so raw divider syntax does not flash before the table opens.
export function isPartialDelimiter(line: string, headerCount: number): boolean {
  if (INDENTED.test(line) || !PARTIAL_DELIMITER_CHARS.test(line) || !line.includes('|')) {
    return false;
  }
  if (isEmptyPipeRow(line)) {
    return true;
  }
  const cells = splitTableCells(line);
  if (!cells || cells.length > headerCount) {
    return false;
  }
  const finished = cells.slice(0, -1).every((cell) => DELIMITER_CELL.test(cell));
  const last = cells.at(-1) ?? '';
  return finished && (last === '' || PARTIAL_LAST_CELL.test(last));
}

// Number of header cells on a candidate table header line, or 0 when the line cannot start a table.
export function headerCellCount(line: string): number {
  if (TABLE_BREAKER.test(line)) {
    return 0;
  }
  return splitTableCells(line)?.length ?? 0;
}

// Opens a table when a header row and the delimiter row right under it have the same number of columns.
export function openTable(
  headerLine: string,
  delimiterLine: string,
  parseInline: (text: string) => InlineRun[],
): TableBlock | null {
  if (TABLE_BREAKER.test(headerLine)) {
    return null;
  }
  const headers = splitTableCells(headerLine);
  const alignments = parseDelimiterRow(delimiterLine);
  if (!headers || !alignments || headers.length !== alignments.length) {
    return null;
  }
  return {
    kind: 'table',
    alignments,
    headers: headers.map((cell) => (cell ? parseInline(cell) : [])),
    rows: [],
  };
}

// Appends a body row to an open table, padding short rows and trimming excess cells to the header width.
// Returns false when the line ends the table.
export function appendTableRow(
  table: TableBlock,
  line: string,
  parseInline: (text: string) => InlineRun[],
): boolean {
  if (!line.trim() || TABLE_BREAKER.test(line)) {
    return false;
  }
  const cells = splitTableCells(line);
  if (!cells) {
    return false;
  }
  const width = table.alignments.length;
  const row: InlineRun[][] = Array.from({ length: width }, (_, index) => {
    const cell = cells[index];
    return cell ? parseInline(cell) : [];
  });
  table.rows.push(row);
  table.lastRowCells = Math.min(cells.length, width);
  return true;
}
