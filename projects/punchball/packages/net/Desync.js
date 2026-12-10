// Desync detection. Peers running the same deterministic simulation exchange a checksum of the world (for the engine,
// wasm_world_checksum) every `interval` ticks, and only for ticks whose inputs are all confirmed: a tick that ran on a
// predicted input may legitimately differ until the rollback corrects it. The first tick where a peer's checksum differs
// from ours is reported once per peer, with both values, so the session can stop or resync from a snapshot.

                               
               
                
                
                 
 

                                  
                   
               
                   
 

                                        
                    
                  
                                       
 

function desyncError(code        , cause        , fix        )                                                       {
  return Object.assign(new Error(`${code}: ${cause}. ${fix}`), { code, cause, fix });
}

export class DesyncDetector {
  desynced                            ;
  interval        ;
  local                     ;
  newestTick        ;
  onDesync                           ;
  remote                                   ;
  window        ;
  /**
   * @param {{ interval?: number, window?: number, onDesync?: (d: {tick: number, peer: unknown, local: string, remote: string}) => void }} [options]
   *   interval: send a checksum every this many ticks; window: how many ticks of checksums to keep for late messages
   */
  constructor({ interval = 30, window = 600, onDesync = () => {} }                        = {}) {
    if (!Number.isInteger(interval) || interval < 1) throw desyncError("bad_interval", `interval is ${interval}`, "Use a whole number of at least 1");
    if (!Number.isInteger(window) || window < interval) throw desyncError("bad_window", `window is ${window}`, "Use a whole number of at least the interval");
    this.interval = interval;
    this.window = window;
    this.onDesync = onDesync;
    this.local = new Map(); // tick -> checksum
    this.remote = new Map(); // peer -> Map(tick -> checksum)
    this.desynced = new Map(); // peer -> first desync record
    this.newestTick = -1;
  }

  /** Whether a checksum is due at this tick. */
  due(tick        )          {
    return tick % this.interval === 0;
  }

  /**
   * Records our checksum of a confirmed tick. Returns the message to send to every peer, or null when none is due.
   * @param {number} tick
   * @param {string} checksum
   * @returns {{type: "checksum", tick: number, checksum: string} | null}
   */
  recordLocal(tick        , checksum                 )                         {
    checkTick(tick);
    if (!this.due(tick)) return null;
    this.local.set(tick, String(checksum));
    this.newestTick = Math.max(this.newestTick, tick);
    this.compareTick(tick);
    this.prune();
    return { type: "checksum", tick, checksum: String(checksum) };
  }

  /**
   * Records a peer's checksum message. Ticks older than the window are ignored. Returns the desync record when this
   * message is the first to show one for that peer, else null.
   */
  receive(peer         , message                                                           )                      {
    const { tick, checksum } = message ?? {};
    checkTick(tick);
    if (typeof checksum !== "string" && typeof checksum !== "number") {
      throw desyncError("bad_message", `checksum is ${JSON.stringify(checksum)}`, "Send the message recordLocal returned");
    }
    if (tick < this.newestTick - this.window) return null;
    let ticks = this.remote.get(peer);
    if (!ticks) this.remote.set(peer, (ticks = new Map()));
    ticks.set(tick, String(checksum));
    return this.compare(peer, tick);
  }

  compareTick(tick        )       {
    for (const peer of this.remote.keys()) this.compare(peer, tick);
  }

  compare(peer         , tick        )                      {
    if (this.desynced.has(peer)) return null;
    const local = this.local.get(tick);
    const remote = this.remote.get(peer)?.get(tick);
    if (local === undefined || remote === undefined || local === remote) return null;
    const record               = { tick, peer, local, remote };
    this.desynced.set(peer, record);
    this.onDesync(record);
    return record;
  }

  /** The first desync seen with a peer, or null. */
  desyncWith(peer         )                      {
    return this.desynced.get(peer) ?? null;
  }

  /** The newest tick whose checksum matched for every peer that sent one, or -1. */
  lastAgreedTick()         {
    let best = -1;
    for (const [tick, sum] of this.local) {
      if (tick <= best) continue;
      let seen = false;
      let ok = true;
      for (const ticks of this.remote.values()) {
        const r = ticks.get(tick);
        if (r === undefined) continue;
        seen = true;
        if (r !== sum) ok = false;
      }
      if (seen && ok) best = tick;
    }
    return best;
  }

  prune()       {
    const oldest = this.newestTick - this.window;
    for (const t of this.local.keys()) if (t < oldest) this.local.delete(t);
    for (const ticks of this.remote.values()) for (const t of ticks.keys()) if (t < oldest) ticks.delete(t);
  }
}

function checkTick(tick         )                         {
  if (typeof tick !== "number" || !Number.isInteger(tick) || tick < 0) throw desyncError("bad_tick", `tick is ${tick}`, "Use a whole, non-negative tick");
}

                                        
                           
               
                                     
 

/**
 * Checksums the state at the start of each due tick of a RollbackLoop once every input before that tick is confirmed
 * and no correction is pending, so both peers hash the same history. `checksumAt(tick)` returns the checksum of the
 * state at the start of that tick (for example of the loop's snapshot `loop.ring.get(tick)`). Call it after advance().
 * Returns the messages to send, oldest first; `cursor` ({ next: 0 } at the start) remembers how far it got.
 */
export function confirmedChecksums(
  loop                       ,
  detector                ,
  cursor                  ,
  checksumAt                                   ,
)                    {
  const out                    = [];
  if (loop.dirtyFrom !== null) return out;
  // The start of tick `next` is settled when tick next - 1 is confirmed (earlier ticks were checked on the way here).
  while (cursor.next < loop.tick && (cursor.next === 0 || loop.isConfirmed(cursor.next - 1))) {
    const tick = cursor.next++;
    if (detector.due(tick)) {
      const msg = detector.recordLocal(tick, checksumAt(tick));
      if (msg) out.push(msg);
    }
  }
  return out;
}
