// WebRTC DataChannel adapter for the Transport interface. Default channel is unordered and unreliable (maxRetransmits 0),
// the usual choice for per-tick netcode where a late packet is worse than a lost one. Pass ordered/reliable options
// for state that must arrive in order. Sends made before the channel opens are held and flushed on open.
import { Transport } from "./Transport.js?v=3850c8926f";

export const RTC_UNRELIABLE = Object.freeze({ ordered: false, maxRetransmits: 0 });

                                 
                     
                     
                             
                
                              
                                                      
                               
 

                                        
                                                                                                         
 

export class RtcTransport extends Transport {
  channel                ;
  pendingOut              ;
  /**
   * @param channel an RTCDataChannel, or a fake with the same surface
   */
  constructor(channel                ) {
    super();
    this.channel = channel;
    this.pendingOut = [];
    channel.binaryType = "arraybuffer";
    channel.onopen = () => this.flush();
    channel.onmessage = (ev                   ) => {
      if (ev.data instanceof ArrayBuffer) this.deliver(new Uint8Array(ev.data));
    };
    channel.onclose = () => {
      this.closed = true;
      this.pendingOut.length = 0;
    };
    if (channel.readyState === "open") this.flush();
  }

  /**
   * Create a channel on an RTCPeerConnection. Options default to unordered and unreliable.
   */
  static create(pc                       , label = "net", options                                                 = RTC_UNRELIABLE)               {
    return new RtcTransport(pc.createDataChannel(label, { ...options }));
  }

  sendBytes(bytes            )       {
    if (this.channel.readyState === "open") this.channel.send(bytes.buffer               );
    else this.pendingOut.push(bytes);
  }

  flush()       {
    while (this.pendingOut.length > 0 && this.channel.readyState === "open") {
      const next = this.pendingOut.shift();
      if (next) this.channel.send(next.buffer               );
    }
  }

  close()       {
    super.close();
    this.pendingOut.length = 0;
    this.channel.close();
  }
}
