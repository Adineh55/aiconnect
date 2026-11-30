// The tab's connection to the TensorPass app on an Android phone, for Chrome and the other Chromium browsers
// whose pages the app's wallet cannot reach otherwise (LOCAL_CONNECTION.md of the app). Use TensorPass hands
// the tab's new session to the app through an intent address; the app listens on the phone's loopback and
// sends the visitor back. When the tab becomes visible again, and when a page of a tab holding a session
// loads, the page tries the app's ports and, once one greets it, announces the wallet over that socket as a
// wallet announces itself, so the SDK uses it as it uses `window.aiwallet`. A session the app no longer keeps
// is forgotten (localSession.ts).

import type { WalletProvider } from '../walletProvider.ts';
import { openChannel } from './localChannel.ts';
import type { LocalChannel, SocketFactory } from './localChannel.ts';
import { handOverAddress, SessionStore } from './localSession.ts';
import { LocalWallet } from './localWallet.ts';

// What the connection needs from the browser, injected so the tests play the app's socket.
export interface LocalEnvironment {
  storage: Storage;
  openSocket: SocketFactory;
  now: () => number;
}

export class LocalConnection {
  private readonly env: LocalEnvironment;
  private readonly sessions: SessionStore;
  private readonly wallet: LocalWallet;
  private channel: LocalChannel | null = null;
  private opening: Promise<LocalChannel | null> | null = null;
  private watched: EventTarget | null = null;

  constructor(env: LocalEnvironment) {
    this.env = env;
    this.sessions = new SessionStore(env.storage);
    this.wallet = new LocalWallet({
      open: async () => (await this.open()) !== null,
      send: (message) => this.sendOnChannel(message),
    });
  }

  get provider(): WalletProvider {
    return this.wallet.provider;
  }

  /** The wallet over the app's socket, once an app greets this tab's session; null without either. */
  async connect(): Promise<WalletProvider | null> {
    return (await this.open()) ? this.wallet.provider : null;
  }

  /** Makes the tab's new session and returns the address that hands it, with the page, to the app. */
  async handOver(pageUrl: string): Promise<string> {
    this.channel?.close();
    const session = await this.sessions.create(this.env.now());
    return handOverAddress(pageUrl, session);
  }

  /**
   * Connects when the page becomes visible and once now, and answers a page's request for its wallet while
   * connected. A tab without a session does nothing on either.
   */
  watch(page: Window): void {
    if (this.watched) {
      return;
    }
    this.watched = page;
    page.document.addEventListener('visibilitychange', () => {
      if (page.document.visibilityState === 'visible') {
        void this.connect();
      }
    });
    page.addEventListener('aiwallet:request', () => {
      if (this.channel) {
        this.announce();
      }
    });
    void this.connect();
  }

  private open(): Promise<LocalChannel | null> {
    if (this.channel) {
      return Promise.resolve(this.channel);
    }
    this.opening ??= this.scan().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async scan(): Promise<LocalChannel | null> {
    const session = await this.sessions.load();
    if (!session) {
      return null;
    }
    const channel = await openChannel(session, {
      onMessage: (message) => this.wallet.receive(message),
      onClose: (closed) => this.closed(closed),
    }, this.env.openSocket);
    if (!channel) {
      this.sessions.forgetEnded(this.env.now());
      return null;
    }
    this.channel = channel;
    this.sessions.markAlive(this.env.now());
    this.wallet.connected();
    this.announce();
    return channel;
  }

  private closed(channel: LocalChannel): void {
    if (this.channel !== channel) {
      return;
    }
    this.channel = null;
    this.sessions.markAlive(this.env.now());
    this.wallet.disconnected();
  }

  private sendOnChannel(message: object): boolean {
    this.channel?.send(message);
    return this.channel !== null;
  }

  private announce(): void {
    this.watched?.dispatchEvent(new CustomEvent('aiwallet:announce', { detail: this.wallet.provider }));
  }
}

let tabConnection: LocalConnection | null = null;

/**
 * The connection of this tab, or null where a page cannot hold one: on a server, or in a page without
 * WebCrypto, which browsers give secure pages only.
 */
export function localConnection(): LocalConnection | null {
  if (tabConnection) {
    return tabConnection;
  }
  const page = (globalThis as { window?: Window }).window;
  if (!page?.sessionStorage || !page.crypto?.subtle || typeof WebSocket !== 'function') {
    return null;
  }
  tabConnection = new LocalConnection({
    storage: page.sessionStorage,
    openSocket: (url) => new WebSocket(url),
    now: () => Date.now(),
  });
  return tabConnection;
}
