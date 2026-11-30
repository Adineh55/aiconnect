// The TensorPass app's side of the local connection on Android (android/LOCAL_CONNECTION.md of AI Wallet),
// played in Node for the demo's end to end tests: it reads the hand over's intent address, listens on the
// phone's loopback, accepts the WebSocket handshake of the session only from the page's own origin, greets the
// page with its public key, opens the page's sealed frames and answers the wallet's window protocol. Its
// cryptography uses node:crypto's own ECDH, HKDF and AES-GCM, apart from the SDK's WebCrypto code it tests.

import { createCipheriv, createDecipheriv, createECDH, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';

const INTENT = /^intent:\/\/tensorpass\.app\/open\?(.+)#Intent;scheme=https;package=app\.tensorpass\.aiwallet;end$/;
const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const INFO = 'tensorpass local connection v1';
const TEXT = 0x1;
const CLOSE = 0x8;

export interface HandOver {
  url: string;
  session: string;
  key: string;
}

export interface PlayedRequest {
  id: string;
  method: string;
  params?: unknown;
}

// The events the app answers a request with, in order, each sent once the previous promise settles.
export type RequestPlay = (request: PlayedRequest) => AsyncIterable<object>;

export function handOverOf(address: string): HandOver {
  const query = new URLSearchParams(INTENT.exec(address)?.[1] ?? '');
  return { url: query.get('url') ?? '', session: query.get('session') ?? '', key: query.get('key') ?? '' };
}

function textFrame(text: string): Buffer {
  const payload = Buffer.from(text);
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x80 | TEXT, payload.length]), payload]);
  }
  const header = Buffer.alloc(payload.length < 65_536 ? 4 : 10);
  header[0] = 0x80 | TEXT;
  if (header.length === 4) {
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, payload]);
}

// The first whole frame of what the browser sent, unmasked, and what follows it; null until it is whole.
function takeFrame(buffer: Buffer): { opcode: number; payload: Buffer; rest: Buffer } | null {
  if (buffer.length < 2) {
    return null;
  }
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    length = buffer.length >= 4 ? buffer.readUInt16BE(2) : Infinity;
    offset = 4;
  } else if (length === 127) {
    length = buffer.length >= 10 ? Number(buffer.readBigUInt64BE(2)) : Infinity;
    offset = 10;
  }
  const maskLength = buffer[1] & 0x80 ? 4 : 0;
  const start = offset + maskLength;
  if (buffer.length < start + length) {
    return null;
  }
  const mask = buffer.subarray(offset, start);
  const payload = Buffer.from(buffer.subarray(start, start + length));
  payload.forEach((byte, index) => {
    payload[index] = maskLength ? byte ^ mask[index % 4] : byte;
  });
  return { opcode: buffer[0] & 0x0f, payload, rest: buffer.subarray(start + length) };
}

export class PlayedTensorPassApp {
  // The Origin header of every handshake, accepted or refused.
  readonly origins: string[] = [];
  // Every message the page sent, opened.
  readonly received: unknown[] = [];
  private readonly handOver: HandOver;
  private readonly play: RequestPlay;
  private readonly ecdh = createECDH('prime256v1');
  private readonly key: Buffer;
  private readonly server: Server;
  private socket: Duplex | null = null;
  private pending: Buffer = Buffer.alloc(0);
  private sent = 0;
  private read = 0;

  constructor(handOver: HandOver, play: RequestPlay) {
    this.handOver = handOver;
    this.play = play;
    this.ecdh.generateKeys();
    const secret = this.ecdh.computeSecret(Buffer.from(handOver.key, 'base64url'));
    this.key = Buffer.from(hkdfSync('sha256', secret, Buffer.from(handOver.session, 'base64url'), INFO, 32));
    this.server = createServer((_, response) => response.writeHead(404).end());
    this.server.on('upgrade', (request: IncomingMessage, socket: Duplex) => this.handshake(request, socket));
  }

  listen(port: number): Promise<void> {
    return new Promise((resolve) => this.server.listen(port, '127.0.0.1', resolve));
  }

  close(): Promise<void> {
    this.socket?.destroy();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  private handshake(request: IncomingMessage, socket: Duplex): void {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const origin = request.headers.origin ?? '';
    this.origins.push(origin);
    const accepted = url.pathname === '/tensorpass' && url.searchParams.get('session') === this.handOver.session
      && origin === new URL(this.handOver.url).origin && !this.socket;
    if (!accepted) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}${WEBSOCKET_GUID}`)
      .digest('base64');
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
    this.socket = socket;
    this.sent = 0;
    this.read = 0;
    socket.on('data', (chunk: Buffer) => this.receive(chunk));
    socket.on('close', () => {
      this.socket = null;
    });
    const hello = { type: 'hello', key: this.ecdh.getPublicKey().toString('base64url'), version: 1 };
    socket.write(textFrame(JSON.stringify(hello)));
  }

  private receive(chunk: Buffer): void {
    this.pending = Buffer.concat([this.pending, chunk]);
    for (let frame = takeFrame(this.pending); frame; frame = takeFrame(this.pending)) {
      this.pending = frame.rest;
      if (frame.opcode === CLOSE) {
        this.socket?.end();
        return;
      }
      if (frame.opcode === TEXT) {
        void this.answer(this.open(frame.payload.toString()));
      }
    }
  }

  // The page's message, after its IV, its ciphertext, its tag and its number are checked.
  private open(text: string): unknown {
    const bytes = Buffer.from(text, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(bytes.length - 16));
    const plain = Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]);
    const frame = JSON.parse(plain.toString()) as { seq: number; message: unknown };
    if (frame.seq !== ++this.read) {
      throw new Error(`The page's frame ${frame.seq} came after ${this.read - 1}`);
    }
    this.received.push(frame.message);
    return frame.message;
  }

  private async answer(message: unknown): Promise<void> {
    const request = (message as { request?: PlayedRequest }).request;
    if (!request) {
      return;
    }
    for await (const event of this.play(request)) {
      this.send({ event: { id: request.id, ...event } });
    }
  }

  private send(message: object): void {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const plain = JSON.stringify({ seq: ++this.sent, message });
    const sealed = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    this.socket?.write(textFrame(sealed.toString('base64url')));
  }
}
