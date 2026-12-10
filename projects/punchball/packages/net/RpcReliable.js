// Reliable RPC over an unreliable transport: each call gets a sequence number, the receiver acks it, and the sender
// resends calls that are not acked within retryMs. The receiver runs each sequence number once, even when the
// network duplicates it. Delivery is at most once per call, and order is not guaranteed.
// Packet layout (little endian): u32 seq, u8 kind (0 = call, 1 = ack), then the RPC bytes for calls.
// The caller drives time with tick(nowMs), so tests need no timers.

                                            

                                       
                            
                                               
 

                                     
                   
                    
                                               
 

                      
                     
               
                 
                
 

const HEADER = 5;
const KIND_CALL = 0;
const KIND_ACK = 1;
const SEEN_LIMIT = 4096;

export class ReliableRpc {
  handled        ;
  maxTries        ;
  nextSeq        ;
  now        ;
  onFail                                     ;
  pending                         ;
  registry             ;
  retryMs        ;
  seen             ;
  seenOrder          ;
  transport                      ;
  /**
   * @param {import("./Rpc.js?v=7956201898").RpcRegistry} registry procedures this end can call and serve
   * @param {{send(b: Uint8Array): void, onMessage(fn: (b: Uint8Array) => void): void}} transport
   * @param {{retryMs?: number, maxTries?: number, onFail?: (name: string, seq: number) => void}} [opts]
   *   retryMs: wait before resending an unacked call; maxTries: total sends before a call is failed.
   */
  constructor(registry             , transport                      , { retryMs = 100, maxTries = 5, onFail = () => {} }                     = {}) {
    this.registry = registry;
    this.transport = transport;
    this.retryMs = retryMs;
    this.maxTries = maxTries;
    this.onFail = onFail;
    this.nextSeq = 1;
    this.pending = new Map(); // seq -> {packet, name, sentAt, tries}
    this.seen = new Set();
    this.seenOrder = [];
    this.now = 0;
    this.handled = 0;
    transport.onMessage((bytes            ) => this.receive(bytes));
  }

  /** Send a call. Returns its sequence number. The call is sent now and resent by tick() until acked. */
  call(name        , payload             )         {
    const seq = this.nextSeq++;
    const rpc = this.registry.encode(name, payload);
    const packet = new Uint8Array(HEADER + rpc.byteLength);
    const view = new DataView(packet.buffer);
    view.setUint32(0, seq, true);
    view.setUint8(4, KIND_CALL);
    packet.set(rpc, HEADER);
    this.pending.set(seq, { packet, name, sentAt: this.now, tries: 1 });
    this.transport.send(packet);
    return seq;
  }

  /** Advance the clock to nowMs and resend overdue calls. Calls out of tries are dropped and reported via onFail. */
  tick(nowMs        )       {
    this.now = nowMs;
    for (const [seq, p] of [...this.pending]) {
      if (nowMs - p.sentAt < this.retryMs) continue;
      if (p.tries >= this.maxTries) {
        this.pending.delete(seq);
        this.onFail(p.name, seq);
        continue;
      }
      p.tries += 1;
      p.sentAt = nowMs;
      this.transport.send(p.packet);
    }
  }

  /** Number of calls not yet acked. */
  get inFlight()         {
    return this.pending.size;
  }

  receive(bytes            )       {
    if (bytes.byteLength < HEADER) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const seq = view.getUint32(0, true);
    const kind = view.getUint8(4);
    if (kind === KIND_ACK) {
      this.pending.delete(seq);
      return;
    }
    if (kind !== KIND_CALL) return;
    // Ack every copy, so a lost ack is repaired by the next resend.
    const ack = new Uint8Array(HEADER);
    new DataView(ack.buffer).setUint32(0, seq, true);
    ack[4] = KIND_ACK;
    this.transport.send(ack);
    if (this.remember(seq)) return;
    this.registry.dispatch(bytes.subarray(HEADER));
    this.handled += 1;
  }

  // Returns true if seq was already handled. Keeps the last SEEN_LIMIT sequence numbers.
  remember(seq        )          {
    if (this.seen.has(seq)) return true;
    this.seen.add(seq);
    this.seenOrder.push(seq);
    if (this.seenOrder.length > SEEN_LIMIT) {
      const oldest = this.seenOrder.shift();
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return false;
  }
}
