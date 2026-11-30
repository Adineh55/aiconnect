import assert from 'node:assert/strict';
import { test } from 'node:test';
import { walletHostOf } from './walletProvider.ts';
import type { WalletProvider } from './walletProvider.ts';

const wallet = (host?: string): WalletProvider => ({
  isAIWallet: true,
  ...(host ? { host } : {}),
  request: async () => undefined,
  onLink: () => () => undefined,
} as WalletProvider);

test('a wallet says where it runs: an extension, the app\'s own browser or the app over the local connection', () => {
  assert.equal(walletHostOf(wallet('extension')), 'extension');
  assert.equal(walletHostOf(wallet('app')), 'app');
  assert.equal(walletHostOf(wallet('local')), 'local');
});

test('a wallet older than host, or with a host this SDK does not know, runs as an extension', () => {
  assert.equal(walletHostOf(wallet()), 'extension');
  assert.equal(walletHostOf(wallet('desktop')), 'extension');
  assert.equal(walletHostOf(null), null);
});
