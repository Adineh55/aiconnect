// The TensorPass credit at a module's foot: shown when the site turns it on, except inside the TensorPass
// app's own browser, and linked to TensorPass with the site named as the source.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { creditHref, creditShown } from './moduleCredit.ts';

test('the credit shows when the site turns it on, with no wallet, a wallet not yet known or an extension', () => {
  assert.equal(creditShown(true, null), true);
  assert.equal(creditShown({ href: 'https://example.com/ai' }, 'extension'), true);
  assert.equal(creditShown(undefined, 'extension'), false);
  assert.equal(creditShown(false, null), false);
});

test('a page the TensorPass app answers from another browser of the phone keeps the credit', () => {
  assert.equal(creditShown(true, 'local'), true);
  assert.equal(creditShown({ href: 'https://example.com/ai' }, 'local'), true);
});

test('inside the TensorPass app the credit stays out', () => {
  assert.equal(creditShown(true, 'app'), false);
  assert.equal(creditShown({ href: 'https://example.com/ai' }, 'app'), false);
});

test('the link names the site\'s host without www as its source, or goes to the site\'s own address', () => {
  assert.equal(creditHref(true, 'www.taamtaam.com'),
    'https://tensorpass.app/?utm_source=taamtaam.com&utm_medium=referral&utm_campaign=ai_credit');
  assert.equal(creditHref({}, ''), 'https://tensorpass.app/?utm_medium=referral&utm_campaign=ai_credit');
  assert.equal(creditHref({ href: 'https://example.com/ai' }, 'example.com'), 'https://example.com/ai');
});
