// Turnkey room-code P2P (WebRTC) + WebSocket fallback rollback session preset.
// Composes Lobby, Transport/connectWithFallback, RtcTransport, WebSocketTransport,
// RollbackLoop, and DesyncDetector into a fixed-step 2-player 1-byte input session.

import { DesyncDetector, confirmedChecksums } from "./Desync.js?v=7875b94e83";
import { Lobby } from "./Lobby.js?v=7875b94e83";
                                                
import { RollbackLoop } from "./Rollback.js?v=7875b94e83";
import { RTC_UNRELIABLE, RtcTransport } from "./RtcTransport.js?v=7875b94e83";
                                                        
import { Transport, connectWithFallback } from "./Transport.js?v=7875b94e83";
                                                        
import { WebSocketTransport } from "./WebSocketTransport.js?v=7875b94e83";
                                                             

/** Unambiguous 32-character uppercase alphabet (excludes 0/O and 1/I). */
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

const ROOM_CODE_SET = new Set(ROOM_CODE_ALPHABET);

/** Generates a random uppercase room code using the unambiguous alphabet. */
export function generateRoomCode(length = 4, rng               )         {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError(`room code length must be a positive integer, got ${length}`);
  }
  const len = ROOM_CODE_ALPHABET.length;
  let out = "";
  if (!rng && typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      out += ROOM_CODE_ALPHABET[bytes[i] % len];
    }
    return out;
  }
  const next = rng ?? Math.random;
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(next() * len) % len;
    out += ROOM_CODE_ALPHABET[idx < 0 ? idx + len : idx];
  }
  return out;
}

/** Normalizes a room code by trimming, removing whitespace/hyphens, and uppercasing. */
export function normalizeRoomCode(code        )         {
  return code.trim().replace(/[\s-]+/g, "").toUpperCase();
}

/** Returns true when `code` normalizes to `length` characters from `ROOM_CODE_ALPHABET`. */
export function isValidRoomCode(code        , length = 4)          {
  if (!Number.isInteger(length) || length < 1) return false;
  const normalized = normalizeRoomCode(code);
  if (normalized.length !== length) return false;
  for (let i = 0; i < normalized.length; i++) {
    if (!ROOM_CODE_SET.has(normalized[i])) return false;
  }
  return true;
}

/** Builds an invite URL with `?room=XXXX` (or custom query parameter). */
export function buildInviteUrl(baseUrl        , roomCode        , param = "room")         {
  const normalized = normalizeRoomCode(roomCode);
  if (normalized.length === 0) {
    throw new Error("roomCode must be non-empty");
  }
  const url = new URL(baseUrl);
  url.searchParams.set(param, normalized);
  return url.toString();
}

/** Extracts and validates a room code from a full URL or query string (`?room=XXXX`). */
export function parseRoomCodeFromUrl(url        , param = "room", length = 4)                {
  try {
    const parsed = new URL(url, "http://localhost");
    const raw = parsed.searchParams.get(param);
    if (!raw) return null;
    const normalized = normalizeRoomCode(raw);
    return isValidRoomCode(normalized, length) ? normalized : null;
  } catch {
    return null;
  }
}

// --- Compact binary wire packets ---

const PACKET_MAGIC_MASK = 0xfe;
const PACKET_INPUT_MAGIC = 0x50; // bit 0 = hasHash (0x50 = 6 bytes, 0x51 = 10 bytes)
const PACKET_HASH_TAG = 0x52; // 9 bytes: tag(1) + frame(4) + hash(4)

                                  
                
                
                
 

/**
 * Encodes a 1-byte input packet into a compact binary `Uint8Array`:
 * - 6 bytes without hash: `[0x50, frame:u32le, input:u8]`
 * - 10 bytes with hash: `[0x51, frame:u32le, input:u8, hash:u32le]`
 */
export function encodeInputPacket(packet                 )             {
  if (!Number.isInteger(packet.frame) || packet.frame < 0 || packet.frame > 0xffffffff) {
    throw new RangeError(`frame must be a uint32, got ${packet.frame}`);
  }
  const hasHash = packet.hash !== undefined;
  const out = new Uint8Array(hasHash ? 10 : 6);
  const view = new DataView(out.buffer);
  out[0] = PACKET_INPUT_MAGIC | (hasHash ? 1 : 0);
  view.setUint32(1, packet.frame >>> 0, true);
  out[5] = packet.input & 0xff;
  if (hasHash) {
    view.setUint32(6, (packet.hash ?? 0) >>> 0, true);
  }
  return out;
}

/** Decodes a binary `Uint8Array` produced by `encodeInputPacket`. */
export function decodeInputPacket(bytes            )                  {
  if (bytes.byteLength < 6) {
    throw new Error(`input packet too short: ${bytes.byteLength} bytes`);
  }
  const header = bytes[0];
  if ((header & PACKET_MAGIC_MASK) !== PACKET_INPUT_MAGIC) {
    throw new Error(`unexpected input packet header: 0x${header.toString(16)}`);
  }
  const hasHash = (header & 1) !== 0;
  const expected = hasHash ? 10 : 6;
  if (bytes.byteLength < expected) {
    throw new Error(`input packet truncated: expected ${expected} bytes, got ${bytes.byteLength}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frame = view.getUint32(1, true);
  const input = bytes[5];
  if (hasHash) {
    return { frame, input, hash: view.getUint32(6, true) };
  }
  return { frame, input };
}

function encodeHashPacket(frame        , hash        )             {
  const out = new Uint8Array(9);
  const view = new DataView(out.buffer);
  out[0] = PACKET_HASH_TAG;
  view.setUint32(1, frame >>> 0, true);
  view.setUint32(5, hash >>> 0, true);
  return out;
}

function decodeHashPacket(bytes            )                                         {
  if (bytes.byteLength < 9 || bytes[0] !== PACKET_HASH_TAG) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    frame: view.getUint32(1, true),
    hash: view.getUint32(5, true),
  };
}

// --- Session types ---

                              
          
              
             
                
               
                  
            

                                                                
                                        

                                       
                   
                 
                        
 

                                                              
                               
 

                                          
                                               
                 
                            
                 
 

                                  
                
                    
                     
 

                                 
                
                           
                    
                           
 

                                   
                   
                     
 

                                     
                        
                   
                               
                  
                             
                            
                              
                            
                          
                                   
                                                                   
                                                                                           
                                                    
                                              
                                   
 

                               
                
               
 

// --- Default browser WebSocket / WebRTC helpers ---

function appendQueryParams(baseUrl        , params                        )         {
  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

function openWebSocket(url        )                         {
  const Ctor = globalThis.WebSocket                                                             ;
  if (!Ctor) {
    return Promise.reject(new Error("no WebSocket constructor available"));
  }
  return new Promise               ((resolve, reject) => {
    const ws = new Ctor(url);
    if (ws.readyState === 1) {
      resolve(ws);
      return;
    }
    const done = (ok         , reason         ) => {
      ws.onopen = null;
      ws.onclose = null;
      if (ok) resolve(ws);
      else reject(new Error(reason ?? "WebSocket failed to open"));
    };
    ws.onopen = () => done(true);
    ws.onclose = () => done(false, "WebSocket closed before opening");
  });
}

async function defaultCreateWebSocketTransport(ctx                      )                     {
  if (!ctx.signalingUrl) {
    throw new Error("signalingUrl is required for WebSocket relay fallback");
  }
  const relayUrl = appendQueryParams(ctx.signalingUrl, {
    room: ctx.roomCode,
    role: ctx.role,
    mode: "relay",
  });
  const ws = await openWebSocket(relayUrl);
  return new WebSocketTransport(ws);
}

                          
                
                                  
                                  
 

async function defaultCreateRtcTransport(ctx                )                     {
  if (typeof globalThis.RTCPeerConnection !== "function") {
    throw new Error("RTCPeerConnection is unavailable");
  }
  if (!ctx.signalingUrl) {
    throw new Error("signalingUrl is required for WebRTC signaling");
  }

  const sigUrl = appendQueryParams(ctx.signalingUrl, {
    room: ctx.roomCode,
    role: ctx.role,
    mode: "signal",
  });
  const sigWs = await openWebSocket(sigUrl);
  const pc = new globalThis.RTCPeerConnection(ctx.rtcConfig);
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const sendSignal = (msg                ) => {
    if (sigWs.readyState === 1) {
      const bytes = enc.encode(JSON.stringify(msg));
      sigWs.send(bytes.buffer               );
    }
  };

  return await new Promise           ((resolve, reject) => {
    let settled = false;
    const finish = (transport                  , err        ) => {
      if (settled) return;
      settled = true;
      sigWs.close();
      if (transport) {
        resolve(transport);
      } else {
        pc.close();
        reject(err ?? new Error("WebRTC connection failed"));
      }
    };

    const bindChannel = (channel                ) => {
      if (channel.readyState === "open") {
        finish(new RtcTransport(channel));
        return;
      }
      channel.onopen = () => finish(new RtcTransport(channel));
      channel.onclose = () => finish(null, new Error("RTCDataChannel closed before opening"));
    };

    pc.onicecandidate = (ev                           ) => {
      if (ev.candidate) {
        sendSignal({ type: "ice", candidate: ev.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        finish(null, new Error(`RTCPeerConnection ${pc.connectionState}`));
      }
    };

    sigWs.onclose = () => finish(null, new Error("signaling closed before WebRTC connected"));

    sigWs.onmessage = (ev                   ) => {
      void (async () => {
        try {
          const text =
            typeof ev.data === "string"
              ? ev.data
              : ev.data instanceof ArrayBuffer
                ? dec.decode(new Uint8Array(ev.data))
                : "";
          if (!text) return;
          const msg = JSON.parse(text)                  ;
          if (msg.type === "offer" && msg.sdp && ctx.role === "guest") {
            await pc.setRemoteDescription(msg.sdp);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({ type: "answer", sdp: answer });
          } else if (msg.type === "answer" && msg.sdp && ctx.role === "host") {
            await pc.setRemoteDescription(msg.sdp);
          } else if (msg.type === "ice" && msg.candidate) {
            await pc.addIceCandidate(msg.candidate);
          }
        } catch (err         ) {
          finish(null, err instanceof Error ? err : new Error(String(err)));
        }
      })();
    };

    if (ctx.role === "host") {
      const ch = pc.createDataChannel("artisan-room", { ...RTC_UNRELIABLE })                             ;
      bindChannel(ch);
      void pc
        .createOffer()
        .then((offer) => pc.setLocalDescription(offer).then(() => offer))
        .then((offer) => sendSignal({ type: "offer", sdp: offer }))
        .catch((err         ) => finish(null, err instanceof Error ? err : new Error(String(err))));
    } else {
      pc.ondatachannel = (ev                     ) => {
        bindChannel(ev.channel                             );
      };
    }
  });
}

// --- RoomSession ---

export class RoomSession                   {
           tickHz        ;
           maxRollbackFrames        ;
           inputDelayFrames        ;
           hashIntervalFrames        ;

                   options                    ;
                   roomCodeLength        ;
                   connectTimeoutMs        ;
                   allowWebSocketFallback         ;

          _state                  ;
          _transportMode                   ;
          _localPlayerIndex       ;
          _roomCode               ;

          transport                  ;
          lobby              ;
          sim                                ;
          loop                                                  ;
          desyncDetector                       ;
          checksumCursor                  ;
          _lastDesync                        ;
          pendingPackets              ;

  constructor(options                     = {}) {
    this.options = options;
    this.tickHz = options.tickHz ?? 60;
    this.maxRollbackFrames = options.maxRollbackFrames ?? 12;
    this.inputDelayFrames = options.inputDelayFrames ?? 0;
    this.hashIntervalFrames = options.hashIntervalFrames ?? 15;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 3000;
    this.roomCodeLength = options.roomCodeLength ?? 4;
    this.allowWebSocketFallback = options.allowWebSocketFallback ?? true;

    if (!Number.isInteger(this.maxRollbackFrames) || this.maxRollbackFrames < 1) {
      throw new RangeError(`maxRollbackFrames must be >= 1, got ${this.maxRollbackFrames}`);
    }
    if (!Number.isInteger(this.inputDelayFrames) || this.inputDelayFrames < 0) {
      throw new RangeError(`inputDelayFrames must be >= 0, got ${this.inputDelayFrames}`);
    }
    if (!Number.isInteger(this.hashIntervalFrames) || this.hashIntervalFrames < 1) {
      throw new RangeError(`hashIntervalFrames must be >= 1, got ${this.hashIntervalFrames}`);
    }

    this._state = "idle";
    this._transportMode = "none";
    this._localPlayerIndex = 0;
    this._roomCode = null;
    this.transport = null;
    this.lobby = null;
    this.sim = null;
    this.loop = null;
    this.desyncDetector = null;
    this.checksumCursor = { next: 0 };
    this._lastDesync = null;
    this.pendingPackets = [];
  }

  get state()                   {
    return this._state;
  }

  get transportMode()                    {
    return this._transportMode;
  }

  get localPlayerIndex()        {
    return this._localPlayerIndex;
  }

  get roomCode()                {
    return this._roomCode;
  }

  get tick()         {
    return this.loop?.tick ?? 0;
  }

  get rollbackCount()         {
    return this.loop?.rollbacks ?? 0;
  }

  get resimulatedFrames()         {
    return this.loop?.resimulatedTicks ?? 0;
  }

  get lastDesync()                         {
    return this._lastDesync;
  }

  get lobbySnapshot()                       {
    return this.lobby ? this.lobby.snapshot() : null;
  }

  /** Creates a room as host (player 0) and connects P2P or WebSocket relay transport. */
  async createRoom(code         )                            {
    this.resetConnection();
    this.setState("creating");

    const resolved = code !== undefined ? normalizeRoomCode(code) : generateRoomCode(this.roomCodeLength);
    if (!isValidRoomCode(resolved, this.roomCodeLength)) {
      const err = new Error(`invalid room code: "${code ?? resolved}"`);
      this.fail(err);
      throw err;
    }

    this._roomCode = resolved;
    this._localPlayerIndex = 0;
    this.lobby = new Lobby({ host: "p0", maxPlayers: 2, minPlayers: 2 });
    this.setState("waiting");

    await this.connectPeer(resolved, "host");

    const result                   = { roomCode: resolved };
    if (this.options.baseUrl) {
      result.inviteUrl = buildInviteUrl(this.options.baseUrl, resolved);
    }
    return result;
  }

  /** Joins an existing room as guest (player 1) and connects P2P or WebSocket relay transport. */
  async joinRoom(code        )                {
    this.resetConnection();
    const normalized = normalizeRoomCode(code);
    if (!isValidRoomCode(normalized, this.roomCodeLength)) {
      const err = new Error(`invalid room code: "${code}"`);
      this.fail(err);
      throw err;
    }

    this._roomCode = normalized;
    this._localPlayerIndex = 1;
    this.lobby = new Lobby({ host: "p0", maxPlayers: 2, minPlayers: 2 });

    await this.connectPeer(normalized, "guest");
  }

  /** Closes the active transport and resets the session to disconnected. */
  leave()       {
    if (this.lobby && this.lobby.phase === "open") {
      const id = this._localPlayerIndex === 0 ? "p0" : "p1";
      if (this.lobby.players.has(id)) {
        this.lobby.leave(id);
      }
    }
    if (this.transport) {
      this.transport.close();
      this.transport = null;
    }
    this._transportMode = "none";
    this.pendingPackets.length = 0;
    this.setState("disconnected");
  }

  /** Attaches a deterministic 2-player simulation and initializes the rollback loop. */
  attachSim(sim                         )       {
    this.sim = sim;
    this._lastDesync = null;
    this.checksumCursor = { next: 0 };

    const capacity = this.maxRollbackFrames + this.inputDelayFrames + 2;
    this.loop = new RollbackLoop                             (
      {
        snapshot: () => ({ state: sim.save(), hash: sim.hash() >>> 0 }),
        restore: (snap) => sim.load(snap.state),
        step: (inputs) => sim.step(inputs[0] ?? 0, inputs[1] ?? 0),
      },
      {
        players: 2,
        capacity,
        neutral: 0,
        startTick: 0,
      },
    );

    // Pre-seed neutral inputs for the initial input-delay window on both peers.
    for (let f = 0; f < this.inputDelayFrames; f++) {
      this.loop.addInput(f, 0, 0);
      this.loop.addInput(f, 1, 0);
    }

    this.desyncDetector = new DesyncDetector({
      interval: this.hashIntervalFrames,
      window: Math.max(this.hashIntervalFrames * 20, 600),
      onDesync: (record) => {
        const ev                  = {
          frame: record.tick,
          localHash: Number(record.local) >>> 0,
          remoteHash: Number(record.remote) >>> 0,
        };
        this._lastDesync = ev;
        this.options.onDesync?.(ev);
      },
    });

    // Apply any remote packets received before attachSim().
    if (this.pendingPackets.length > 0) {
      const queued = this.pendingPackets.splice(0);
      for (const bytes of queued) {
        this.handleIncomingBytes(bytes);
      }
    }
  }

  /**
   * Advances one fixed-step frame with the local player's 1-byte input:
   * sends the packed input packet, reconciles any late remote inputs via RollbackLoop,
   * steps the simulation, exchanges confirmed FNV-1a hashes, and reports desync status.
   */
  stepFrame(localInputByte        )                 {
    if (!this.sim || !this.loop || !this.desyncDetector) {
      throw new Error("attachSim() must be called before stepFrame()");
    }

    const inputByte = localInputByte & 0xff;
    const currentFrame = this.loop.tick;
    const targetFrame = currentFrame + this.inputDelayFrames;

    this.loop.addInput(targetFrame, this._localPlayerIndex, inputByte);
    this.sendWire(encodeInputPacket({ frame: targetFrame, input: inputByte }));

    const rolledBackFrames = this.loop.reconcile();
    const ranFrame = this.loop.advance();
    const localHash = this.sim.hash() >>> 0;

    // Emit confirmed state hashes for ticks whose full input history is settled.
    const oldest = this.loop.ring.oldestTick();
    if (oldest !== null && this.checksumCursor.next < oldest) {
      this.checksumCursor.next = oldest;
    }
    const msgs = confirmedChecksums(this.loop, this.desyncDetector, this.checksumCursor, (tick) => {
      const snap = this.loop?.ring.get(tick);
      return snap ? snap.hash >>> 0 : 0;
    });
    for (const msg of msgs) {
      this.sendWire(encodeHashPacket(msg.tick, Number(msg.checksum) >>> 0));
    }

    return {
      frame: ranFrame,
      rolledBackFrames,
      desynced: this._lastDesync !== null,
      localHash,
    };
  }

          async connectPeer(roomCode        , role          )                {
    this.setState("connecting");
    const baseCtx                       = {
      roomCode,
      role,
      signalingUrl: this.options.signalingUrl,
    };
    const rtcCtx                 = {
      ...baseCtx,
      rtcConfig: this.options.rtcConfig,
    };

    const attempts                      = [
      {
        name: "webrtc",
        connect: () =>
          this.options.createRtcTransport
            ? this.options.createRtcTransport(rtcCtx)
            : defaultCreateRtcTransport(rtcCtx),
      },
    ];

    if (this.allowWebSocketFallback) {
      attempts.push({
        name: "websocket",
        connect: async () =>
          this.options.createWebSocketTransport
            ? await this.options.createWebSocketTransport(baseCtx)
            : await defaultCreateWebSocketTransport(baseCtx),
      });
    }

    try {
      const { transport, name } = await connectWithFallback(attempts, {
        timeoutMs: this.connectTimeoutMs,
      });
      this.transport = transport;
      this._transportMode = name === "webrtc" ? "webrtc" : "websocket";
      this.transport.onMessage((bytes) => this.handleIncomingBytes(bytes));

      if (this.lobby && this.lobby.phase === "open") {
        if (!this.lobby.players.has("p1")) this.lobby.join("p1");
        this.lobby.setReady("p0", true);
        this.lobby.setReady("p1", true);
        this.lobby.start("p0");
      }

      this.setState("connected");
    } catch (err         ) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.fail(error);
      throw error;
    }
  }

          handleIncomingBytes(bytes            )       {
    if (!this.loop || !this.desyncDetector) {
      this.pendingPackets.push(bytes.slice());
      return;
    }

    const remotePlayer        = this._localPlayerIndex === 0 ? 1 : 0;

    if (bytes.byteLength >= 9 && bytes[0] === PACKET_HASH_TAG) {
      const hashPkt = decodeHashPacket(bytes);
      if (hashPkt) {
        this.desyncDetector.receive(remotePlayer, {
          tick: hashPkt.frame,
          checksum: hashPkt.hash >>> 0,
        });
      }
      return;
    }

    let packet                 ;
    try {
      packet = decodeInputPacket(bytes);
    } catch {
      return;
    }

    try {
      this.loop.addInput(packet.frame, remotePlayer, packet.input & 0xff);
    } catch (err         ) {
      // Ignore inputs older than the rollback ring; report via onError.
      const error = err instanceof Error ? err : new Error(String(err));
      this.options.onError?.(error);
    }

    if (packet.hash !== undefined) {
      this.desyncDetector.receive(remotePlayer, {
        tick: packet.frame,
        checksum: packet.hash >>> 0,
      });
    }
  }

          sendWire(bytes            )       {
    if (this.transport && !this.transport.closed) {
      this.transport.send(bytes);
    }
  }

          resetConnection()       {
    if (this.transport) {
      this.transport.close();
      this.transport = null;
    }
    this._transportMode = "none";
    this.pendingPackets.length = 0;
  }

          setState(next                  )       {
    if (this._state === next) return;
    this._state = next;
    this.options.onStateChange?.(next);
  }

          fail(error       )       {
    this._transportMode = "none";
    this.setState("error");
    this.options.onError?.(error);
  }
}
