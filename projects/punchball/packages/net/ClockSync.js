export function pingMessage(t0) {
    return {
        kind: "ping",
        t0
    };
}
export function pongMessage(ping, serverTime) {
    return {
        kind: "pong",
        t0: ping.t0,
        t1: serverTime
    };
}
export function estimateOffset(t0, t1, t3) {
    const rtt = t3 - t0;
    return {
        rtt,
        offset: t1 - (t0 + rtt / 2)
    };
}
export class ClockSync {
    samples;
    window;
    constructor(window = 8){
        this.window = window;
        this.samples = [];
    }
    onPong(pong, clientNow) {
        const s = estimateOffset(pong.t0, pong.t1, clientNow);
        if (s.rtt < 0) return false;
        this.samples.push(s);
        if (this.samples.length > this.window) this.samples.shift();
        return true;
    }
    best() {
        let best = null;
        for (const s of this.samples)if (best === null || s.rtt < best.rtt) best = s;
        return best;
    }
    get offset() {
        const b = this.best();
        return b === null ? null : b.offset;
    }
    serverTime(clientNow) {
        const o = this.offset;
        return o === null ? null : clientNow + o;
    }
    serverTick(clientNow, tickMs) {
        const t = this.serverTime(clientNow);
        return t === null ? null : Math.floor(t / tickMs);
    }
}
