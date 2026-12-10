function desyncError(code, cause, fix) {
    return Object.assign(new Error(`${code}: ${cause}. ${fix}`), {
        code,
        cause,
        fix
    });
}
export class DesyncDetector {
    desynced;
    interval;
    local;
    newestTick;
    onDesync;
    remote;
    window;
    constructor({ interval = 30, window = 600, onDesync = ()=>{} } = {}){
        if (!Number.isInteger(interval) || interval < 1) throw desyncError("bad_interval", `interval is ${interval}`, "Use a whole number of at least 1");
        if (!Number.isInteger(window) || window < interval) throw desyncError("bad_window", `window is ${window}`, "Use a whole number of at least the interval");
        this.interval = interval;
        this.window = window;
        this.onDesync = onDesync;
        this.local = new Map();
        this.remote = new Map();
        this.desynced = new Map();
        this.newestTick = -1;
    }
    due(tick) {
        return tick % this.interval === 0;
    }
    recordLocal(tick, checksum) {
        checkTick(tick);
        if (!this.due(tick)) return null;
        this.local.set(tick, String(checksum));
        this.newestTick = Math.max(this.newestTick, tick);
        this.compareTick(tick);
        this.prune();
        return {
            type: "checksum",
            tick,
            checksum: String(checksum)
        };
    }
    receive(peer, message) {
        const { tick, checksum } = message ?? {};
        checkTick(tick);
        if (typeof checksum !== "string" && typeof checksum !== "number") {
            throw desyncError("bad_message", `checksum is ${JSON.stringify(checksum)}`, "Send the message recordLocal returned");
        }
        if (tick < this.newestTick - this.window) return null;
        let ticks = this.remote.get(peer);
        if (!ticks) this.remote.set(peer, ticks = new Map());
        ticks.set(tick, String(checksum));
        return this.compare(peer, tick);
    }
    compareTick(tick) {
        for (const peer of this.remote.keys())this.compare(peer, tick);
    }
    compare(peer, tick) {
        if (this.desynced.has(peer)) return null;
        const local = this.local.get(tick);
        const remote = this.remote.get(peer)?.get(tick);
        if (local === undefined || remote === undefined || local === remote) return null;
        const record = {
            tick,
            peer,
            local,
            remote
        };
        this.desynced.set(peer, record);
        this.onDesync(record);
        return record;
    }
    desyncWith(peer) {
        return this.desynced.get(peer) ?? null;
    }
    lastAgreedTick() {
        let best = -1;
        for (const [tick, sum] of this.local){
            if (tick <= best) continue;
            let seen = false;
            let ok = true;
            for (const ticks of this.remote.values()){
                const r = ticks.get(tick);
                if (r === undefined) continue;
                seen = true;
                if (r !== sum) ok = false;
            }
            if (seen && ok) best = tick;
        }
        return best;
    }
    prune() {
        const oldest = this.newestTick - this.window;
        for (const t of this.local.keys())if (t < oldest) this.local.delete(t);
        for (const ticks of this.remote.values())for (const t of ticks.keys())if (t < oldest) ticks.delete(t);
    }
}
function checkTick(tick) {
    if (typeof tick !== "number" || !Number.isInteger(tick) || tick < 0) throw desyncError("bad_tick", `tick is ${tick}`, "Use a whole, non-negative tick");
}
export function confirmedChecksums(loop, detector, cursor, checksumAt) {
    const out = [];
    if (loop.dirtyFrom !== null) return out;
    while(cursor.next < loop.tick && (cursor.next === 0 || loop.isConfirmed(cursor.next - 1))){
        const tick = cursor.next++;
        if (detector.due(tick)) {
            const msg = detector.recordLocal(tick, checksumAt(tick));
            if (msg) out.push(msg);
        }
    }
    return out;
}
