// Inline runs of an answer (plain text, bold, italic, inline code and allowed links), plus directional
// resolution for tables and blockquotes whose descendants carry their own dir="auto" (which HTML skips when
// resolving dir="auto" on an ancestor).

import type { ReactNode } from 'react';
import { onSite } from './answerMarkdown.ts';
import type { AnswerBlock, InlineRun } from './answerMarkdown.ts';
import type { TableBlock } from './tableMarkdown.ts';

const STRONG_LETTER = /\p{L}/u;
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

export type TextDirection = 'ltr' | 'rtl';

// Resolves reading direction from the first strong letter in `text`, or undefined when none appears so
// numeric-only blocks inherit the module's direction.
function textDirection(text: string): TextDirection | undefined {
  const match = STRONG_LETTER.exec(text);
  if (!match) {
    return undefined;
  }
  return RTL_LETTER.test(match[0]) ? 'rtl' : 'ltr';
}

export function runsDirection(runs: InlineRun[]): TextDirection | undefined {
  for (const run of runs) {
    const dir = run.kind === 'text' || run.kind === 'code' ? textDirection(run.text) : runsDirection(run.runs);
    if (dir) {
      return dir;
    }
  }
  return undefined;
}

export function tableDirection(block: TableBlock): TextDirection | undefined {
  for (const cell of block.headers) {
    const dir = runsDirection(cell);
    if (dir) {
      return dir;
    }
  }
  for (const row of block.rows) {
    for (const cell of row) {
      const dir = runsDirection(cell);
      if (dir) {
        return dir;
      }
    }
  }
  return undefined;
}

export function blocksDirection(blocks: AnswerBlock[]): TextDirection | undefined {
  for (const block of blocks) {
    let dir: TextDirection | undefined;
    if (block.kind === 'paragraph' || block.kind === 'heading') {
      dir = runsDirection(block.runs);
    } else if (block.kind === 'list') {
      dir = block.items.reduce<TextDirection | undefined>((found, item) => found ?? runsDirection(item), undefined);
    } else if (block.kind === 'blockquote') {
      dir = blocksDirection(block.blocks);
    } else if (block.kind === 'table') {
      dir = tableDirection(block);
    }
    if (dir) {
      return dir;
    }
  }
  return undefined;
}

function Run({ run }: { run: InlineRun }) {
  switch (run.kind) {
    case 'strong':
      return <strong><AnswerRuns runs={run.runs} caret={null} /></strong>;
    case 'em':
      return <em><AnswerRuns runs={run.runs} caret={null} /></em>;
    case 'code':
      return <code>{run.text}</code>;
    case 'link': {
      const external = !onSite(run.href);
      return (
        <a href={run.href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}>
          <AnswerRuns runs={run.runs} caret={null} />
        </a>
      );
    }
    default:
      return <>{run.text}</>;
  }
}

export function AnswerRuns({ runs, caret }: { runs: InlineRun[]; caret: ReactNode }) {
  return <>{runs.map((run, index) => <Run key={index} run={run} />)}{caret}</>;
}
