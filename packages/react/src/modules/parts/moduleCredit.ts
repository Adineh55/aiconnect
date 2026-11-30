// The TensorPass credit a module draws at its foot when the site turns `credit` on: where its link goes,
// and whether it shows. Inside the TensorPass app's own browser (host 'app') the visitor is already in
// TensorPass, so the credit stays out there; a page in another browser of the phone that the app answers over
// the local connection (host 'local') keeps it. The link names the site as its source, as the credits sites
// wrote themselves did.

import type { WalletHost } from '@tensorpass/aiconnect';

// `true` draws the credit with its link to TensorPass; `{ href }` sends the link to the site's own address.
export type ModuleCredit = boolean | { href?: string };

const TENSORPASS_URL = 'https://tensorpass.app/';

export function creditShown(credit: ModuleCredit | undefined, walletHost: WalletHost | null): boolean {
  return Boolean(credit) && walletHost !== 'app';
}

// The credit's link: the site's own address when it gives one, else TensorPass's with the site's host, without
// www, as the source. A page rendered on the server has no host yet and names it once it runs in the browser.
export function creditHref(credit: ModuleCredit, pageHost: string): string {
  if (typeof credit === 'object' && credit.href) {
    return credit.href;
  }
  const url = new URL(TENSORPASS_URL);
  const source = pageHost.replace(/^www\./i, '');
  if (source) {
    url.searchParams.set('utm_source', source);
  }
  url.searchParams.set('utm_medium', 'referral');
  url.searchParams.set('utm_campaign', 'ai_credit');
  return url.href;
}
