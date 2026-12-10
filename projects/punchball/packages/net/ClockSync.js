// Clock and tick offset sync. The client sends ping {kind, t0} stamped on its clock. The server answers pong {kind, t0, t1}
// with its clock at receipt. The client stamps t3 when the pong arrives. offset = t1 - (t0 + rtt / 2) estimates
// serverTime - clientTime. It is exact when the two legs take the same time. ClockSync keeps the last `window` samples
// and uses the one with the least RTT (the least queueing delay), as NTP does.

                              
               
             
 

                              
               
             
             
 

                              
              
                 
 

/** @returns {{kind: "ping", t0: number}} */
export function pingMessage(t0        )              {
  return { kind: "ping", t0 };
}

/** @returns {{kind: "pong", t0: number, t1: number}} */
export function pongMessage(ping                , serverTime        )              {
  return { kind: "pong", t0: ping.t0, t1: serverTime };
}

/** Pure estimator: rtt and the server-minus-client clock offset from one ping round trip. */
export function estimateOffset(t0        , t1        , t3        )              {
  const rtt = t3 - t0;
  return { rtt, offset: t1 - (t0 + rtt / 2) };
}

export class ClockSync {
  samples               ;
  window        ;
  constructor(window = 8) {
    this.window = window;
    this.samples = [];
  }

  /** @returns {boolean} false if the pong is malformed (received before it was sent) */
  onPong(pong                                           , clientNow        )          {
    const s = estimateOffset(pong.t0, pong.t1, clientNow);
    if (s.rtt < 0) return false;
    this.samples.push(s);
    if (this.samples.length > this.window) this.samples.shift();
    return true;
  }

  /** The buffered sample with the least RTT, or null before the first pong. */
  best()                     {
    let best                     = null;
    for (const s of this.samples) if (best === null || s.rtt < best.rtt) best = s;
    return best;
  }

  /** @returns {number|null} server clock minus client clock, in ms */
  get offset()                {
    const b = this.best();
    return b === null ? null : b.offset;
  }

  /** @returns {number|null} server clock time for a client clock reading */
  serverTime(clientNow        )                {
    const o = this.offset;
    return o === null ? null : clientNow + o;
  }

  /** @returns {number|null} the server tick the client is on */
  serverTick(clientNow        , tickMs        )                {
    const t = this.serverTime(clientNow);
    return t === null ? null : Math.floor(t / tickMs);
  }
}
