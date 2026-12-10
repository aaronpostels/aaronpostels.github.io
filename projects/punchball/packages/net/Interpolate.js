// Remote entity interpolation for non-rollback replication. A remote entity is drawn `delay` ms behind the newest
// snapshot it has, blended between the two buffered snapshots that bracket that time. Pure: no clock, no network.
// A snapshot is { time, pose } where time is in ms on the sender's clock and pose is an array of numbers.

                               
               
                          
 

/**
 * Blend two snapshots at renderTime. renderTime is clamped to [a.time, b.time].
 * @param {{time:number, pose:ArrayLike<number>}} a earlier snapshot
 * @param {{time:number, pose:ArrayLike<number>}} b later snapshot
 * @param {number} renderTime
 * @returns {number[]} a new pose array
 */
export function lerpPose(a              , b              , renderTime        )           {
  if (a.pose.length !== b.pose.length) throw new Error(`pose length ${a.pose.length} vs ${b.pose.length}`);
  const span = b.time - a.time;
  const t = span > 0 ? Math.min(1, Math.max(0, (renderTime - a.time) / span)) : 1;
  const out = new Array        (a.pose.length);
  for (let i = 0; i < out.length; i++) out[i] = a.pose[i] + (b.pose[i] - a.pose[i]) * t;
  return out;
}

/** Fixed-capacity buffer of snapshots, oldest first. Out-of-order or duplicate snapshots are dropped. */
export class SnapshotBuffer {
  capacity        ;
  snaps                                    ;
  constructor(capacity = 32) {
    this.capacity = capacity;
    this.snaps = [];
  }

  /** @returns {boolean} false if the snapshot was dropped as stale */
  push(time        , pose                   )          {
    const last = this.snaps[this.snaps.length - 1];
    if (last && time <= last.time) return false;
    this.snaps.push({ time, pose: Array.from(pose) });
    if (this.snaps.length > this.capacity) this.snaps.shift();
    return true;
  }

  /**
   * Pose at renderTime. Holds the oldest or newest pose outside the buffered range.
   * @returns {number[]|null} null when the buffer is empty
   */
  sample(renderTime        )                  {
    const s = this.snaps;
    const n = s.length;
    if (n === 0) return null;
    if (renderTime <= s[0].time) return [...s[0].pose];
    if (renderTime >= s[n - 1].time) return [...s[n - 1].pose];
    // Invariant: s[lo].time <= renderTime < s[hi].time.
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid].time <= renderTime) lo = mid; else hi = mid;
    }
    return lerpPose(s[lo], s[hi], renderTime);
  }
}
