// A GFM table of the answer: framed and horizontally scrollable inside narrow modules (tabIndex 0 for
// keyboard scrolling, matching AnswerCode), with resolved table direction so columns align along one edge
// and an inline bidi isolate per cell so mixed-script text keeps its punctuation order. While streaming,
// the cyan caret sits inside the cell being written so the table DOM stays valid.

import type { ReactNode } from 'react';
import type { InlineRun } from './answerMarkdown.ts';
import type { TableAlignment, TableBlock } from './tableMarkdown.ts';
import { AnswerRuns, tableDirection } from './AnswerRuns.tsx';

interface TableCellProps {
  header?: boolean;
  align: TableAlignment;
  runs: InlineRun[];
  caret: ReactNode;
}

function TableCell({ header, align, runs, caret }: TableCellProps) {
  // Wrapping inline content in a dir="auto" span isolates mixed Hebrew/Arabic and Latin runs without
  // flipping the cell's own text-align: start edge against the rest of its column.
  const content = (
    <span className="aic-cell-text" dir="auto">
      <AnswerRuns runs={runs} caret={caret} />
    </span>
  );
  if (header) {
    return <th scope="col" data-align={align ?? undefined}>{content}</th>;
  }
  return <td data-align={align ?? undefined}>{content}</td>;
}

export function AnswerTable({ block, caret }: { block: TableBlock; caret: ReactNode }) {
  const { alignments, headers, rows, lastRowCells } = block;
  const caretInHeader = Boolean(caret) && rows.length === 0;
  const activeCol = Math.min(Math.max((lastRowCells ?? alignments.length) - 1, 0), alignments.length - 1);
  return (
    <div className="aic-table">
      <div className="aic-table-scroll" tabIndex={0}>
        <table dir={tableDirection(block)}>
          <thead>
            <tr>
              {headers.map((runs, col) => (
                <TableCell key={col} header align={alignments[col]} runs={runs}
                  caret={caretInHeader && col === headers.length - 1 ? caret : null} />
              ))}
            </tr>
          </thead>
          {rows.length > 0 ? (
            <tbody>
              {rows.map((row, rowIndex) => {
                const lastRow = rowIndex === rows.length - 1;
                return (
                  <tr key={rowIndex}>
                    {row.map((runs, col) => (
                      <TableCell key={col} align={alignments[col]} runs={runs}
                        caret={lastRow && col === activeCol ? caret : null} />
                    ))}
                  </tr>
                );
              })}
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  );
}
