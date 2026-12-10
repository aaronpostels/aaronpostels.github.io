// Lobby state machine: a host creates a lobby, players join and mark ready, the host starts the match.
// Phases: open -> started, or open -> closed (host left). Pure state, no transport, so the rules run in node tests.
// Invalid moves throw LobbyError with a stable `code`, so a network layer can send the code back to the client.

                                                       

                               
               
                      
                      
 

                                
               
                    
                     
                     
                                            
 

export class LobbyError extends Error {
  code        ;
  constructor(code        , message        ) {
    super(message);
    this.name = "LobbyError";
    this.code = code;
  }
}

export class Lobby {
  host        ;
  maxPlayers        ;
  minPlayers        ;
  phase            ;
  players                                 ;
  /**
   * @param {{host: string, maxPlayers?: number, minPlayers?: number}} opts player ids are strings;
   *   the host joins at creation. minPlayers counts the host.
   */
  constructor({ host, maxPlayers = 8, minPlayers = 2 }              ) {
    if (typeof host !== "string" || host === "") throw new LobbyError("bad_host", "host id must be a non-empty string");
    if (!(minPlayers >= 1 && minPlayers <= maxPlayers)) throw new LobbyError("bad_limits", "need 1 <= minPlayers <= maxPlayers");
    this.host = host;
    this.maxPlayers = maxPlayers;
    this.minPlayers = minPlayers;
    this.phase = "open";
    this.players = new Map([[host, { ready: false }]]);
  }

  /** @param {string} id */
  join(id        )       {
    this.requirePhase("open", "join");
    if (this.players.has(id)) throw new LobbyError("already_joined", `${id} is already in the lobby`);
    if (this.players.size >= this.maxPlayers) throw new LobbyError("full", "lobby is full");
    this.players.set(id, { ready: false });
  }

  /** A player leaves. If the host leaves while open, the lobby closes. */
  leave(id        )       {
    if (!this.players.has(id)) throw new LobbyError("not_joined", `${id} is not in the lobby`);
    if (this.phase === "started") throw new LobbyError("wrong_phase", "cannot leave a started match through the lobby");
    if (id === this.host) {
      this.phase = "closed";
      this.players.clear();
      return;
    }
    this.players.delete(id);
  }

  /** @param {string} id @param {boolean} [ready=true] */
  setReady(id        , ready = true)       {
    this.requirePhase("open", "ready");
    const p = this.players.get(id);
    if (!p) throw new LobbyError("not_joined", `${id} is not in the lobby`);
    p.ready = Boolean(ready);
  }

  /** Host starts the match. Needs minPlayers present and every player ready. */
  start(by        )       {
    this.requirePhase("open", "start");
    if (by !== this.host) throw new LobbyError("not_host", "only the host can start");
    if (this.players.size < this.minPlayers) throw new LobbyError("too_few", `need at least ${this.minPlayers} players`);
    for (const p of this.players.values()) {
      if (!p.ready) throw new LobbyError("not_ready", "every player must be ready");
    }
    this.phase = "started";
  }

  /** Plain copy of the state, for sending to clients. */
  snapshot()                {
    return {
      host: this.host,
      phase: this.phase,
      maxPlayers: this.maxPlayers,
      minPlayers: this.minPlayers,
      players: [...this.players].map(([id, p]) => ({ id, ready: p.ready })),
    };
  }

  requirePhase(phase            , action        )       {
    if (this.phase !== phase) throw new LobbyError("wrong_phase", `cannot ${action} while lobby is ${this.phase}`);
  }
}
