// ChatGPT's mark drawn inline and as a data URL is the same mark: the data URL holds the exported path,
// filled as the other marks are.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHATGPT_ICON, CHATGPT_PATH } from './providerMarks.ts';

test('the ChatGPT data URL draws the exported path', () => {
  const svg = decodeURIComponent(CHATGPT_ICON.replace('data:image/svg+xml,', ''));
  assert.match(svg, /^<svg fill='#111111' fill-rule='evenodd' viewBox='0 0 24 24'/);
  assert.ok(svg.includes(`<path d='${CHATGPT_PATH}'></path>`));
  assert.match(CHATGPT_PATH, /^M[\d. -]/);
});
