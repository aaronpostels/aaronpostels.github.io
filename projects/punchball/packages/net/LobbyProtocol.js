// Lobby over a Transport: JSON commands from clients, and state broadcasts from the server.
// Client -> server: {type: "join", name} | {type: "ready", ready} | {type: "leave"} | {type: "start"}
// Server -> client: {type: "state", state} after every accepted command, or {type: "error", code, message} to the sender.
// The server binds each transport to one player name at join, so later commands cannot act for another player.
import { Lobby, LobbyError } from "./Lobby.js?v=d52a89891c";
                                                

                                 
                            
                                
                                                        
 

                                   
                                  
                                   
 

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodeJson(obj         )             {
  return encoder.encode(JSON.stringify(obj));
}

function decodeJson(bytes            )                          {
  return JSON.parse(decoder.decode(bytes))                           ;
}

export class LobbyServer {
  hooks                            ;
  hostBound         ;
  links                                    ;
  lobby       ;
  /**
   * @param {Lobby} lobby the lobby this server runs; its host is the first joined name
   * @param {{onJoin?: (name: string) => void, onLeave?: (name: string) => void}} [hooks] game code hooks, called after
   *   the lobby accepted the change: onJoin for every player that joins (the host included), onLeave for a player who
   *   leaves or whose connection is detached.
   */
  constructor(lobby       , hooks                   = {}) {
    this.lobby = lobby;
    this.hooks = { onJoin: () => {}, onLeave: () => {}, ...hooks };
    /** @type {Map<import("./Transport.js?v=d52a89891c").Transport, string | null>} */
    this.links = new Map();
    this.hostBound = false;
  }

  /** Attach a client connection. It has no player until it sends join. */
  attach(transport                )       {
    this.links.set(transport, null);
    transport.onMessage((bytes            ) => this.receive(transport, bytes));
  }

  receive(transport                , bytes            )       {
    let msg                         ;
    try {
      msg = decodeJson(bytes);
    } catch {
      transport.send(encodeJson({ type: "error", code: "bad_json", message: "message is not JSON" }));
      return;
    }
    try {
      this.apply(transport, msg);
    } catch (e         ) {
      const err = e instanceof LobbyError ? e : new LobbyError("bad_command", String((e                         )?.message ?? e));
      transport.send(encodeJson({ type: "error", code: err.code, message: err.message }));
      return;
    }
    this.broadcast();
  }

  apply(transport                , msg                                            )       {
    const name = this.links.get(transport) ?? null;
    switch (msg?.type) {
      case "join": {
        if (name !== null) throw new LobbyError("already_joined", "this connection already joined");
        if (typeof msg.name !== "string" || msg.name === "") throw new LobbyError("bad_name", "name must be a non-empty string");
        // The host is already in the lobby from creation; its first join only binds the connection.
        if (msg.name === this.lobby.host && !this.hostBound) this.hostBound = true;
        else this.lobby.join(msg.name);
        this.links.set(transport, msg.name);
        this.hooks.onJoin(msg.name);
        return;
      }
      case "ready":
        this.lobby.setReady(this.requireName(name), msg.ready !== false);
        return;
      case "leave": {
        const bound = this.requireName(name);
        this.lobby.leave(bound);
        this.links.set(transport, null);
        this.hooks.onLeave(bound);
        return;
      }
      case "start":
        this.lobby.start(this.requireName(name));
        return;
      default:
        throw new LobbyError("bad_command", `unknown command ${msg?.type}`);
    }
  }

  /**
   * The connection is gone (its socket closed). A player bound to it leaves the lobby; a host leaving closes it.
   * Does not broadcast, since the peer is gone; remaining clients get the next state change.
   */
  detach(transport                )       {
    const name = this.links.get(transport);
    this.links.delete(transport);
    if (name === null || name === undefined || this.lobby.phase !== "open") return;
    if (!this.lobby.players.has(name)) return;
    this.lobby.leave(name);
    this.hooks.onLeave(name);
    this.broadcast();
  }

  requireName(name                           )         {
    if (name === null || name === undefined) throw new LobbyError("not_joined", "join first");
    return name;
  }

  broadcast()       {
    const bytes = encodeJson({ type: "state", state: this.lobby.snapshot() });
    for (const transport of this.links.keys()) {
      if (!transport.closed) transport.send(bytes);
    }
  }
}

export class LobbyClient {
  lastError                                          ;
  onState                                ;
  state                      ;
  transport                ;
  /**
   * @param {import("./Transport.js?v=d52a89891c").Transport} transport
   * @param {(state: object) => void} [onState] called with each state broadcast
   */
  constructor(transport                , onState                                 = () => {}) {
    this.transport = transport;
    this.state = null;
    this.lastError = null;
    this.onState = onState;
    transport.onMessage((bytes            ) => {
      const msg = decodeJson(bytes);
      if (msg.type === "state") {
        const state = msg.state                 ;
        this.state = state;
        this.lastError = null;
        this.onState(state);
      } else if (msg.type === "error") {
        this.lastError = { code: String(msg.code), message: String(msg.message) };
      }
    });
  }

  join(name        )       { this.send({ type: "join", name }); }
  setReady(ready = true)       { this.send({ type: "ready", ready }); }
  leave()       { this.send({ type: "leave" }); }
  start()       { this.send({ type: "start" }); }

  send(msg                         )       {
    this.transport.send(encodeJson(msg));
  }
}
