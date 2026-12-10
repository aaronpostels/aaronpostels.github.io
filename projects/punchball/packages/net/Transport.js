export class Transport {
    closed;
    handler;
    queue;
    constructor(){
        this.handler = null;
        this.queue = [];
        this.closed = false;
    }
    onMessage(fn) {
        this.handler = fn;
        while(this.queue.length > 0){
            const next = this.queue.shift();
            if (next && this.handler) this.handler(next);
        }
    }
    send(data) {
        if (this.closed) throw new Error("transport is closed");
        this.sendBytes(toBytes(data));
    }
    close() {
        this.closed = true;
    }
    sendBytes(_bytes) {
        throw new Error("Transport.sendBytes is not implemented");
    }
    deliver(bytes) {
        if (this.handler) this.handler(bytes);
        else this.queue.push(bytes);
    }
}
export function createLoopbackPair() {
    const a = new LoopbackTransport();
    const b = new LoopbackTransport();
    a.peer = b;
    b.peer = a;
    return [
        a,
        b
    ];
}
class LoopbackTransport extends Transport {
    peer;
    constructor(){
        super();
        this.peer = null;
    }
    sendBytes(bytes) {
        if (this.peer && !this.peer.closed) this.peer.deliver(bytes.slice());
    }
}
export function toBytes(data) {
    if (data instanceof Uint8Array) return data.slice();
    if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    throw new TypeError("transport data must be bytes");
}
export function hasWebTransport(global = globalThis) {
    return typeof global.WebTransport === "function";
}
export async function connectWithFallback(attempts, { timeoutMs = 3000 } = {}) {
    const errors = [];
    for (const attempt of attempts){
        let timer;
        let timedOut = false;
        const timeout = new Promise((_, reject)=>{
            timer = setTimeout(()=>{
                timedOut = true;
                reject(new Error(`no connection after ${timeoutMs} ms`));
            }, timeoutMs);
        });
        let started;
        try {
            started = Promise.resolve().then(()=>attempt.connect());
            const transport = await Promise.race([
                started,
                timeout
            ]);
            clearTimeout(timer);
            return {
                transport,
                name: attempt.name,
                errors
            };
        } catch (err) {
            clearTimeout(timer);
            errors.push({
                name: attempt.name,
                message: String(err?.message ?? err)
            });
            if (timedOut) started?.then((late)=>late?.close?.(), ()=>{});
        }
    }
    const names = errors.map((e)=>`${e.name}: ${e.message}`).join("; ");
    throw new Error(`no transport connected (${names || "no attempts given"})`);
}
