// The tab's session with the TensorPass app on Android, and the intent address that hands it over. The page
// makes a session id of 16 random bytes and an ECDH P-256 key pair, keeps them in `sessionStorage` for the tab
// as the protocol asks, and opens the app with the page's address, the id and its public key. A page that
// reloads takes the session back from the tab's storage and connects again while the app keeps it.
// Storage holds strings only, so the private key goes there as its JWK; the page itself uses it as a key it
// cannot read back (see frameCipher.ts).

import { createPageKeys, fromBase64url, importPrivateKey, publicPointOf, randomBytes, SESSION_BYTES, toBase64url }
  from './frameCipher.ts';

const STORAGE_KEY = 'tensorpass.localConnection';
const APP_PACKAGE = 'app.tensorpass.aiwallet';
// The app ends a session no page connects to for 5 minutes, after its hand over or after its socket closed.
export const SESSION_LIFETIME_MS = 5 * 60_000;

export interface LocalSession {
  // The id in base64url, as the address and the socket's query carry it, and its bytes, the HKDF salt.
  id: string;
  idBytes: Uint8Array<ArrayBuffer>;
  // The page's public key in base64url, its raw uncompressed point.
  publicKey: string;
  privateKey: CryptoKey;
}

interface StoredSession {
  id: string;
  key: string;
  jwk: JsonWebKey;
  // When the app last showed it kept the session: its hand over, or the last time a socket was open.
  alive: number;
}

/** The address that opens the TensorPass app with this tab's session, or Google Play when the app is missing. */
export function handOverAddress(pageUrl: string, session: Pick<LocalSession, 'id' | 'publicKey'>): string {
  const query = `url=${encodeURIComponent(pageUrl)}&session=${session.id}&key=${session.publicKey}`;
  return `intent://tensorpass.app/open?${query}#Intent;scheme=https;package=${APP_PACKAGE};end`;
}

/** The session stored as JSON, or null for anything else. */
function storedOf(text: string | null): StoredSession | null {
  if (!text) {
    return null;
  }
  try {
    const stored = JSON.parse(text) as Partial<StoredSession> | null;
    const valid = typeof stored?.id === 'string' && fromBase64url(stored.id).length === SESSION_BYTES
      && publicPointOf(stored.key) !== null && typeof stored.jwk === 'object' && typeof stored.alive === 'number';
    return valid ? stored as StoredSession : null;
  } catch {
    return null;
  }
}

/** The tab's session in its storage, injected so the tests give their own. */
export class SessionStore {
  private readonly storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;
  }

  /** The session this tab holds, or null; a stored session that cannot be read is forgotten. */
  async load(): Promise<LocalSession | null> {
    const text = this.storage.getItem(STORAGE_KEY);
    if (!text) {
      return null;
    }
    const stored = storedOf(text);
    if (!stored) {
      this.forget();
      return null;
    }
    try {
      const privateKey = await importPrivateKey(stored.jwk);
      return { id: stored.id, idBytes: fromBase64url(stored.id), publicKey: stored.key, privateKey };
    } catch {
      this.forget();
      return null;
    }
  }

  /** A new session for a hand over, in place of any session the tab held. */
  async create(now: number): Promise<LocalSession> {
    const idBytes = randomBytes(SESSION_BYTES);
    const { keys, privateJwk } = await createPageKeys();
    const session: LocalSession = {
      id: toBase64url(idBytes), idBytes, publicKey: toBase64url(keys.publicKey), privateKey: keys.privateKey,
    };
    const stored: StoredSession = { id: session.id, key: session.publicKey, jwk: privateJwk, alive: now };
    this.storage.setItem(STORAGE_KEY, JSON.stringify(stored));
    return session;
  }

  markAlive(now: number): void {
    const stored = storedOf(this.storage.getItem(STORAGE_KEY));
    if (stored) {
      this.storage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, alive: now }));
    }
  }

  /** Forgets a session the app no longer keeps: no app answered, and it showed no life for the session's span. */
  forgetEnded(now: number): void {
    const stored = storedOf(this.storage.getItem(STORAGE_KEY));
    if (stored && now - stored.alive > SESSION_LIFETIME_MS) {
      this.forget();
    }
  }

  private forget(): void {
    this.storage.removeItem(STORAGE_KEY);
  }
}
