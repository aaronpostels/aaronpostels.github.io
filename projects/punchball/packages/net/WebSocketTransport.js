// WebSocket adapter for the Transport interface. Used for lobby traffic and relayed play. Frames are binary.
// Sends made before the socket opens are held and flushed in order on open.
import { Transport } from "./Transport.js?v=3850c8926f";

const OPEN = 1;

                                
                     
                      
                             
                
                                          
                                             
                                           
 

export class WebSocketTransport extends Transport {
  pendingOut              ;
  socket               ;
  /**
   * @param socket a WebSocket, or any object with the same surface (tests pass a fake)
   */
  constructor(socket               ) {
    super();
    this.socket = socket;
    this.pendingOut = [];
    socket.binaryType = "arraybuffer";
    socket.onopen = () => this.flush();
    socket.onmessage = (ev                   ) => {
      if (ev.data instanceof ArrayBuffer) this.deliver(new Uint8Array(ev.data));
    };
    socket.onclose = () => {
      this.closed = true;
      this.pendingOut.length = 0;
    };
    if (socket.readyState === OPEN) this.flush();
  }

  /**
   * Open a socket to `url` with the given WebSocket constructor (the global one by default).
   */
  static connect(url        , WebSocketCtor                                     = globalThis.WebSocket                                                 )                     {
    if (!WebSocketCtor) throw new Error("no WebSocket constructor available");
    return new WebSocketTransport(new WebSocketCtor(url));
  }

  sendBytes(bytes            )       {
    if (this.socket.readyState === OPEN) this.socket.send(bytes.buffer               );
    else this.pendingOut.push(bytes);
  }

  flush()       {
    while (this.pendingOut.length > 0 && this.socket.readyState === OPEN) {
      const next = this.pendingOut.shift();
      if (next) this.socket.send(next.buffer               );
    }
  }

  close()       {
    super.close();
    this.pendingOut.length = 0;
    this.socket.close();
  }
}
