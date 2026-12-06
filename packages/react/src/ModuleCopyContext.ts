// The copy the interface modules and their conversation parts read: the page's language and the words of
// that language. AiConnectProvider supplies it beside its client. PartsProvider supplies it alone, for a
// host that draws the parts in its own pages and has no client.

import { createContext, useContext } from 'react';
import { builtInModuleMessages } from './moduleMessages.ts';
import type { ModuleMessages } from './moduleMessages.ts';
import type { Locale } from './pickerMessages.ts';

export interface ModuleCopy {
  // The page's language, which also formats sizes and numbers.
  locale: Locale;
  moduleMessages: ModuleMessages;
}

export const ModuleCopyContext = createContext<ModuleCopy | null>(null);

// The copy of a language, which is English when the host names none. The words the host sets replace the
// built in ones of that language.
export function moduleCopyOf(locale: Locale = 'en', overrides?: Partial<ModuleMessages>): ModuleCopy {
  const builtIn = builtInModuleMessages[locale];
  return { locale, moduleMessages: overrides ? { ...builtIn, ...overrides } : builtIn };
}

export function useModuleCopy(): ModuleCopy {
  const copy = useContext(ModuleCopyContext);
  if (!copy) {
    throw new Error('useModuleCopy must be used inside AiConnectProvider or PartsProvider');
  }
  return copy;
}
