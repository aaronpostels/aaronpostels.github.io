import { Transport } from "./Transport.js";
export class WebTransportTransport extends Transport {
    failed;
    pendingOut;
    readerStarted;
    session;
    writer;
    constructor(session){
        super();
        this.session = session;
        this.writer = null;
        this.pendingOut = [];
        this.readerStarted = false;
        this.failed = null;
        Promise.resolve(session.ready).then(()=>this.open(), (err)=>this.fail(err));
        session.closed?.then?.(()=>this.fail(new Error("session closed")), (err)=>this.fail(err));
    }
    open() {
        if (this.closed) return;
        this.writer = this.session.datagrams.writable.getWriter();
        this.startReading();
        const held = this.pendingOut;
        this.pendingOut = [];
        for (const bytes of held)this.write(bytes);
    }
    async startReading() {
        if (this.readerStarted) return;
        this.readerStarted = true;
        const reader = this.session.datagrams.readable.getReader();
        try {
            for(;;){
                const { value, done } = await reader.read();
                if (done) break;
                if (!this.closed && value) this.deliver(new Uint8Array(value));
            }
        } catch (err) {
            this.fail(err);
        }
    }
    sendBytes(bytes) {
        if (this.writer) this.write(bytes);
        else this.pendingOut.push(bytes);
    }
    write(bytes) {
        this.writer?.write(bytes).catch((err)=>this.fail(err));
    }
    fail(err) {
        if (this.closed) return;
        this.failed = err instanceof Error ? err : new Error(String(err));
        this.closed = true;
        this.pendingOut.length = 0;
    }
    close() {
        super.close();
        this.pendingOut.length = 0;
        this.session.close();
    }
}
