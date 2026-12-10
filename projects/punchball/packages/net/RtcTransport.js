import { Transport } from "./Transport.js";
export const RTC_UNRELIABLE = Object.freeze({
    ordered: false,
    maxRetransmits: 0
});
export class RtcTransport extends Transport {
    channel;
    pendingOut;
    constructor(channel){
        super();
        this.channel = channel;
        this.pendingOut = [];
        channel.binaryType = "arraybuffer";
        channel.onopen = ()=>this.flush();
        channel.onmessage = (ev)=>{
            if (ev.data instanceof ArrayBuffer) this.deliver(new Uint8Array(ev.data));
        };
        channel.onclose = ()=>{
            this.closed = true;
            this.pendingOut.length = 0;
        };
        if (channel.readyState === "open") this.flush();
    }
    static create(pc, label = "net", options = RTC_UNRELIABLE) {
        return new RtcTransport(pc.createDataChannel(label, {
            ...options
        }));
    }
    sendBytes(bytes) {
        if (this.channel.readyState === "open") this.channel.send(bytes.buffer);
        else this.pendingOut.push(bytes);
    }
    flush() {
        while(this.pendingOut.length > 0 && this.channel.readyState === "open"){
            const next = this.pendingOut.shift();
            if (next) this.channel.send(next.buffer);
        }
    }
    close() {
        super.close();
        this.pendingOut.length = 0;
        this.channel.close();
    }
}
