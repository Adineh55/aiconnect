// GFM pipe tables in AnswerText: header and delimiter rules, alignments, escaped pipes and inline code
// pipes, paragraph interruption, streaming partial-delimiter suppression, answer-guard link parity and
// linear-time scanning on adversarial pipe lines.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateAnswer } from '@tensorpass/aiconnect';
import { answerBlocks, keepAllowedLinks } from './answerMarkdown.ts';
import type { TableBlock } from './tableMarkdown.ts';

function firstTable(text: string, streaming = false): TableBlock {
  const table = answerBlocks(text, streaming).find((block): block is TableBlock => block.kind === 'table');
  assert.ok(table, `expected table in: ${text}`);
  return table;
}

test('a GFM table reads headers, column alignments and body rows, with or without outer pipes', () => {
  const withPipes = [
    '| Book | Mood | Pages |',
    '| :--- | :---: | ---: |',
    '| **Piranesi** | *Calm* | 245 |',
    '| Gilead | Quiet | 247 |',
  ].join('\n');
  const table = firstTable(withPipes);
  assert.deepEqual(table.alignments, ['left', 'center', 'right']);
  assert.deepEqual(table.headers, [
    [{ kind: 'text', text: 'Book' }],
    [{ kind: 'text', text: 'Mood' }],
    [{ kind: 'text', text: 'Pages' }],
  ]);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[0][0], [{ kind: 'strong', runs: [{ kind: 'text', text: 'Piranesi' }] }]);
  assert.deepEqual(table.rows[0][1], [{ kind: 'em', runs: [{ kind: 'text', text: 'Calm' }] }]);

  const compact = 'Book | Pages\n---|---:\nPiranesi | 245';
  const bare = firstTable(compact);
  assert.deepEqual(bare.alignments, [null, 'right']);
  assert.equal(bare.headers.length, 2);
  assert.equal(bare.rows.length, 1);
});

test('a table interrupts a paragraph without a blank line, and ends when prose or another block resumes', () => {
  const text = [
    'Here is how they compare:',
    '| Book | Pages |',
    '| --- | --- |',
    '| Piranesi | 245 |',
    'Both are quick evening reads.',
  ].join('\n');
  assert.deepEqual(answerBlocks(text).map((block) => block.kind), ['paragraph', 'table', 'paragraph']);

  const withFence = '| A | B |\n| --- | --- |\n| 1 | 2 |\n```bash | sh\necho hi\n```';
  assert.deepEqual(answerBlocks(withFence).map((block) => block.kind), ['table', 'code']);

  const withList = '| A | B |\n| --- | --- |\n| -10% | fast |\n- next item | note';
  const blocks = answerBlocks(withList);
  assert.deepEqual(blocks.map((block) => block.kind), ['table', 'list']);
  assert.equal(blocks[0].kind === 'table' && blocks[0].rows.length, 1);
});

test('mismatched columns, headings, lists and indented pipes stay out of tables; setext headings work', () => {
  assert.deepEqual(answerBlocks('| A | B |\n| --- |').map((block) => block.kind), ['paragraph']);
  assert.deepEqual(answerBlocks('# A | B\n--- | ---').map((block) => block.kind), ['heading', 'paragraph']);
  assert.deepEqual(answerBlocks('- A | B\n--- | ---').map((block) => block.kind), ['list', 'paragraph']);
  assert.deepEqual(answerBlocks('    | A | B |\n    | --- | --- |').map((block) => block.kind), ['paragraph']);
  // A pipe line followed by a plain dash underline stays a CommonMark setext heading.
  assert.deepEqual(answerBlocks('A | B\n---').map((block) => block.kind), ['heading']);
});

test('escaped pipes and pipes inside closed inline code spans stay inside their cell', () => {
  const text = [
    '| Prop | Type | Notes |',
    '| --- | --- | --- |',
    '| theme | `light | dark` | A \\| B |',
    '| mode | `a \\| b` | `unclosed | split |',
  ].join('\n');
  const table = firstTable(text);
  assert.deepEqual(table.rows[0][1], [{ kind: 'code', text: 'light | dark' }]);
  assert.deepEqual(table.rows[0][2], [{ kind: 'text', text: 'A | B' }]);
  assert.deepEqual(table.rows[1][1], [{ kind: 'code', text: 'a | b' }]);
  // An unclosed backtick does not swallow the rest of the row; excess cells trim to header width.
  assert.deepEqual(table.rows[1][2], [{ kind: 'text', text: '`unclosed' }]);
});

test('short body rows pad to header width and excess cells trim to header width', () => {
  const table = firstTable('| A | B | C |\n| --- | --- | --- |\n| 1 |\n| 1 | 2 | 3 | 4 |');
  assert.deepEqual(table.rows[0], [[{ kind: 'text', text: '1' }], [], []]);
  assert.deepEqual(table.rows[1], [
    [{ kind: 'text', text: '1' }],
    [{ kind: 'text', text: '2' }],
    [{ kind: 'text', text: '3' }],
  ]);
});

test('while streaming, incomplete delimiters and empty opening pipes wait without flashing raw syntax', () => {
  const intro = 'Compare:\n| Book | Pages |';
  for (const partial of ['|', '| -', '| ---', '| --- |', '| --- | :']) {
    const blocks = answerBlocks(`${intro}\n${partial}`, true);
    assert.deepEqual(blocks.map((block) => block.kind), ['paragraph'], partial);
    const rendered = blocks[0].kind === 'paragraph'
      ? blocks[0].runs.map((run) => (run.kind === 'text' ? run.text : '')).join('')
      : '';
    assert.ok(!rendered.includes('---'), partial);
  }
  const opened = answerBlocks(`${intro}\n| --- | -`, true);
  assert.deepEqual(opened.map((block) => block.kind), ['paragraph', 'table']);
  assert.equal(opened[1].kind === 'table' && opened[1].rows.length, 0);

  // A lone trailing pipe on a new row waits for text instead of flashing a blank row.
  const waitingRow = answerBlocks(`${intro}\n| --- | --- |\n|`, true);
  assert.equal(waitingRow[1].kind === 'table' && waitingRow[1].rows.length, 0);

  // A partial body row streams live and tracks the active cell for caret placement.
  const firstCell = firstTable(`${intro}\n| --- | --- |\n| Pir`, true);
  assert.equal(firstCell.rows.length, 1);
  assert.equal(firstCell.lastRowCells, 1);

  const secondCell = firstTable(`${intro}\n| --- | --- |\n| Piranesi | 24`, true);
  assert.equal(secondCell.lastRowCells, 2);
});

test('links inside table headers and cells pass through the answer guard, and images stay text', () => {
  const allowedHref = 'https://shop.example/books/piranesi';
  const blockedHref = 'https://attacker.example/verify';
  const text = [
    `| [**Book**](${allowedHref}) | [Check](${blockedHref}) |`,
    '| --- | --- |',
    `| [Piranesi](${allowedHref}) | ![badge](${blockedHref}/p.png) |`,
    `| ${allowedHref} | [bad](${blockedHref}) |`,
  ].join('\n');
  const [table] = keepAllowedLinks(answerBlocks(text), (href) => href === allowedHref);
  assert.equal(table.kind, 'table');
  assert.deepEqual(table.headers[0], [
    { kind: 'link', runs: [{ kind: 'strong', runs: [{ kind: 'text', text: 'Book' }] }], href: allowedHref },
  ]);
  assert.deepEqual(table.headers[1], [{ kind: 'text', text: 'Check' }]);
  assert.equal(table.rows[0][0][0].kind, 'link');
  assert.deepEqual(table.rows[0][1], [{ kind: 'text', text: 'badge' }]);
  assert.equal(table.rows[1][0][0].kind, 'link');
  assert.deepEqual(table.rows[1][1], [{ kind: 'text', text: 'bad' }]);

  const safeTable = `| Book | Link |\n| --- | --- |\n| A \\| B | [Read](${allowedHref}) |`;
  assert.deepEqual(validateAnswer(safeTable, { toolResults: [JSON.stringify([allowedHref])] }), { ok: true });
  const badTable = `| Book | Link |\n| --- | --- |\n| A | [Read](${blockedHref}) |`;
  assert.equal(validateAnswer(badTable, { toolResults: [JSON.stringify([allowedHref])] }).ok, false);
});

test('adversarial 16,000-character pipe and delimiter lines scan in linear time', () => {
  for (const unit of ['|', '|a', '\\|', '`|', '|---', '|:---:']) {
    const line = unit.repeat(Math.ceil(16_000 / unit.length));
    const input = `${line}\n${line}`;
    answerBlocks(input, true);
    const times = Array.from({ length: 11 }, () => {
      const started = performance.now();
      answerBlocks(input, true);
      return performance.now() - started;
    });
    const median = times.sort((a, b) => a - b)[5];
    assert.ok(median < 20, `${unit}: ${median.toFixed(2)} ms per reading`);
  }
});
