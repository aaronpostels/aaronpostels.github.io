// Transport interface for netcode: send opaque byte messages to the other end of a link and receive them.
// Adapters (WebSocket, WebRTC, WebTransport) implement this same shape. The loopback pair runs in node tests.
// Messages are copied on send, so the sender may reuse its buffer. Delivery is in order per link.

                                                                 

                                    
               
                                    
 

export class Transport {
  closed         ;
  handler                                ;
  queue              ;
  constructor() {
    this.handler = null;
    this.queue = [];
    this.closed = false;
  }

  /**
   * Set the receiver. Messages that arrived before it was set are delivered now, in order.
   * @param {(data: Uint8Array) => void} fn
   */
  onMessage(fn                         )       {
    this.handler = fn;
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next && this.handler) this.handler(next);
    }
  }

  /**
   * Send one message to the peer. Throws after close().
   * @param {Uint8Array | ArrayBuffer} data
   */
  send(data                                            )       {
    if (this.closed) throw new Error("transport is closed");
    this.sendBytes(toBytes(data));
  }

  /** Stop the link. Further send calls throw. Messages already queued for the receiver are kept. */
  close()       {
    this.closed = true;
  }

  /** Adapter hook: put one copied message on the wire. */
  sendBytes(_bytes            )       {
    throw new Error("Transport.sendBytes is not implemented");
  }

  /** Adapter hook: hand a received message to the receiver, or queue it until one is set. */
  deliver(bytes            )       {
    if (this.handler) this.handler(bytes);
    else this.queue.push(bytes);
  }
}

/** Two linked in-memory transports: a message sent on one arrives at the other, synchronously. */
export function createLoopbackPair()                         {
  const a = new LoopbackTransport();
  const b = new LoopbackTransport();
  a.peer = b;
  b.peer = a;
  return [a, b];
}

class LoopbackTransport extends Transport {
  peer                          ;
  constructor() {
    super();
    this.peer = null;
  }

  sendBytes(bytes            )       {
    if (this.peer && !this.peer.closed) this.peer.deliver(bytes.slice());
  }
}

/** Copy any binary input into a fresh Uint8Array. */
export function toBytes(data         )             {
  if (data instanceof Uint8Array) return data.slice();
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  throw new TypeError("transport data must be bytes");
}

/** True when the runtime has a WebTransport constructor (the probe the adapters need before they can connect). */
export function hasWebTransport(global                             = globalThis)          {
  return typeof global.WebTransport === "function";
}

/**
 * Try connection attempts in order and keep the first that connects in time. Each attempt is {name, connect}, where
 * connect() returns a Promise of a Transport. An attempt that throws, or is still pending after timeoutMs, is skipped.
 * A late success from a skipped attempt is closed, so nothing stays open behind the caller's back.
 * @param {{name: string, connect: () => Promise<Transport>}[]} attempts
 * @param {{timeoutMs?: number}} [opts]
 * @returns {Promise<{transport: Transport, name: string, errors: {name: string, message: string}[]}>}
 */
export async function connectWithFallback(
  attempts                     ,
  { timeoutMs = 3000 }                         = {},
)                                                                                               {
  const errors                                      = [];
  for (const attempt of attempts) {
    let timer                                           ;
    let timedOut = false;
    const timeout = new Promise       ((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`no connection after ${timeoutMs} ms`));
      }, timeoutMs);
    });
    let started                                ;
    try {
      started = Promise.resolve().then(() => attempt.connect());
      const transport = await Promise.race([started, timeout]);
      clearTimeout(timer);
      return { transport, name: attempt.name, errors };
    } catch (err         ) {
      clearTimeout(timer);
      errors.push({ name: attempt.name, message: String((err                         )?.message ?? err) });
      if (timedOut) started?.then((late) => late?.close?.(), () => {});
    }
  }
  const names = errors.map((e) => `${e.name}: ${e.message}`).join("; ");
  throw new Error(`no transport connected (${names || "no attempts given"})`);
}
