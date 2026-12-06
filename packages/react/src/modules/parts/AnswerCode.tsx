// A code block of the answer: the code as the model wrote it, left to right and unwrapped, scrolling
// sideways inside the module when a line is wider than it, under a bar with the code's language and a
// button that copies the code. When the browser refuses the clipboard, the code is selected instead, so
// the visitor copies it from the selection.

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useModuleCopy } from '../../ModuleCopyContext.ts';
import { CheckIcon, CopyIcon } from './icons.tsx';

// How long the button says the code was copied.
const COPIED_MS = 2000;

function selectCode(code: HTMLElement | null) {
  const selection = code?.ownerDocument.getSelection();
  if (code && selection) {
    selection.selectAllChildren(code);
  }
}

function useCopyCode(text: string) {
  const codeRef = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      selectCode(codeRef.current);
    }
  };
  return { codeRef, copied, copy };
}

interface AnswerCodeProps {
  language: string;
  text: string;
  caret: ReactNode;
}

export function AnswerCode({ language, text, caret }: AnswerCodeProps) {
  const { moduleMessages } = useModuleCopy();
  const { codeRef, copied, copy } = useCopyCode(text);
  return (
    <div className="aic-code">
      <div className="aic-code-bar">
        {language ? <span className="aic-code-language" dir="ltr">{language}</span> : null}
        <button type="button" className="aic-code-copy" onClick={copy} data-copied={copied || undefined}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span>{copied ? moduleMessages.codeCopied : moduleMessages.copyCode}</span>
        </button>
      </div>
      <pre dir="ltr" tabIndex={0}><code ref={codeRef}>{text}</code>{caret}</pre>
      <span className="aic-visually-hidden" role="status">{copied ? moduleMessages.codeCopied : ''}</span>
    </div>
  );
}
