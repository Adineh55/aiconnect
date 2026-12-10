// Markdown tables and blockquotes in AnswerText: wide tables scroll sideways inside narrow modules on a
// phone without widening the page, incremental streaming suppresses partial divider rows and places the
// caret inside the active cell, Hebrew RTL mirrors the blockquote bar and table direction in dark mode,
// and Web Components draw the same markup inside their shadow root.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

interface StreamWindow {
  __push?: (delta: string) => void;
  __finish?: () => void;
}

// Stubs window.aiwallet with a connected account that answers either at once (`answer`) or chunk by chunk
// through window.__push and window.__finish (`streamed: true`).
async function stubWallet(page: Page, options: { answer?: string; streamed?: boolean }) {
  await page.addInitScript(({ answer, streamed }) => {
    const win = window as unknown as StreamWindow & { aiwallet?: unknown };
    type EventFn = (event: { kind: string; [key: string]: unknown }) => void;
    let buffer = '';
    const emit = (onEvent: EventFn | undefined, delta: string) => {
      buffer += delta;
      onEvent?.({ kind: 'text', delta });
    };
    win.aiwallet = {
      isAIWallet: true,
      host: 'extension',
      onLink: () => () => undefined,
      request: async (method: string, _params: unknown, onEvent?: EventFn) => {
        if (method === 'status') {
          return { connected: true, providerName: 'ChatGPT', model: 'gpt-5' };
        }
        if (method !== 'chat') {
          return {};
        }
        buffer = '';
        onEvent?.({ kind: 'start', providerName: 'ChatGPT', model: 'gpt-5' });
        const done = () => ({
          message: { role: 'assistant', content: buffer },
          finishReason: 'stop',
          model: 'gpt-5',
        });
        if (!streamed) {
          emit(onEvent, answer ?? '');
          return done();
        }
        return new Promise((resolve) => {
          win.__push = (delta: string) => emit(onEvent, delta);
          win.__finish = () => resolve(done());
        });
      },
    };
  }, options);
}

async function ask(page: Page, question: string) {
  const field = page.getByRole('textbox').first();
  await field.fill(question);
  await field.press('Enter');
}

const WIDE_ANSWER = [
  '> **Store note:** All paperback editions ship within 24 hours.',
  '',
  'Here is how the three calm picks compare:',
  '| Book title | Author | Atmosphere | Pages | Format |',
  '| :--- | :--- | :---: | ---: | :--- |',
  '| [**Piranesi**](/books/piranesi) | Susanna Clarke | Dreamlike labyrinth | 245 | Hardcover |',
  '| Gilead | Marilynne Robinson | Quiet reflection | 247 | Paperback |',
  '| A Psalm for the Wild-Built | Becky Chambers | Gentle hopeful | 160 | Paperback |',
].join('\n');

test('on a 360px phone a wide table scrolls inside the module and stays keyboard focusable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await stubWallet(page, { answer: WIDE_ANSWER });
  await page.goto('/?module=inline');
  await ask(page, 'Compare three calm books');

  const quote = page.locator('.aic-answer blockquote');
  await expect(quote).toContainText('Store note:');
  await expect(page.locator('.aic-error')).toHaveCount(0);
  const table = page.locator('.aic-answer .aic-table');
  await expect(table.locator('thead th')).toHaveText(['Book title', 'Author', 'Atmosphere', 'Pages', 'Format']);
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tbody a')).toHaveAttribute('href', '/books/piranesi');

  const scroller = table.locator('.aic-table-scroll');
  await expect(scroller).toHaveAttribute('tabindex', '0');
  expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('incremental streaming suppresses partial delimiters and places the caret inside the active cell', async ({
  page,
}) => {
  await stubWallet(page, { streamed: true });
  await page.goto('/?module=inline');
  await ask(page, 'Compare');

  await page.waitForFunction(() => Boolean((window as unknown as StreamWindow).__push));
  await page.evaluate(() => (window as unknown as StreamWindow).__push?.('Compare:\n| Book | Pages |\n| ---'));
  await expect(page.locator('.aic-answer')).toContainText('Compare:');
  await expect(page.locator('.aic-answer')).not.toContainText('---');

  await page.evaluate(() => (window as unknown as StreamWindow).__push?.(' | --- |\n|'));
  const table = page.locator('.aic-answer .aic-table');
  await expect(table.locator('thead th')).toHaveText(['Book', 'Pages']);
  await expect(table.locator('tbody tr')).toHaveCount(0);
  await expect(table.locator('thead th .aic-caret')).toHaveCount(1);

  await page.evaluate(() => (window as unknown as StreamWindow).__push?.(' Piranesi | 24'));
  await expect(table.locator('tbody td')).toHaveText(['Piranesi', '24']);
  await expect(table.locator('tbody td').nth(1).locator('.aic-caret')).toHaveCount(1);

  await page.evaluate(() => (window as unknown as StreamWindow).__finish?.());
  await expect(table.locator('.aic-caret')).toHaveCount(0);
  await expect(page.locator('.aic-error')).toHaveCount(0);
});

test('Hebrew RTL and dark mode mirror the blockquote border and align table columns cleanly', async ({ page }) => {
  const rtlAnswer = [
    '> **הערה:** משלוח חינם תוך 24 שעות.',
    '',
    '| ספר | עמודים |',
    '| --- | ---: |',
    '| פירנזי | 245 |',
    '| Piranesi (EN) | 245 |',
  ].join('\n');
  await stubWallet(page, { answer: rtlAnswer });
  await page.goto('/?module=inline&lang=he&theme=dark');
  await ask(page, 'השוואה');

  const quote = page.locator('.aic-answer blockquote');
  await expect(quote).toContainText('הערה:');
  const layout = await quote.evaluate((el) => {
    const style = getComputedStyle(el);
    const bar = getComputedStyle(el, '::before');
    return {
      padLeft: style.paddingLeft, padRight: style.paddingRight, dir: style.direction,
      barRight: bar.right, barWidth: bar.width,
    };
  });
  expect(layout).toEqual({ padLeft: '0px', padRight: '14px', dir: 'rtl', barRight: '0px', barWidth: '3px' });

  const tableDir = await page.locator('.aic-answer table').evaluate((el) => getComputedStyle(el).direction);
  expect(tableDir).toBe('rtl');
});

test('Web Components draw tables and blockquotes inside their shadow root', async ({ page }) => {
  await stubWallet(page, { answer: WIDE_ANSWER });
  await page.goto('/elements.html');
  const inline = page.locator('aiconnect-chat[variant="inline"]');
  const field = inline.getByRole('textbox', { name: 'Ask a question' });
  await field.fill('Compare three calm books');
  await field.press('Enter');
  await expect(inline.locator('.aic-answer blockquote')).toContainText('Store note:');
  await expect(inline.locator('.aic-answer .aic-table tbody tr')).toHaveCount(3);
});
