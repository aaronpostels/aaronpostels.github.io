// 1:1 online multiplayer & GGPO rollback netcode for Artisan Punchball.
// Wire-compatible with Unity WebGL Punchball (PunchballWebRtc.jslib + PunchballRollbackEngine.cs).

import {
  TICK_RATE,
  cloneRules,
  computeStateHash,
  createDefaultRules,
  createEmptyEvents,
  createInitialState,
  deserializeRules,
  packInput,
  serializeRules,
  stepSim,
  unpackInput,
} from '../src/sim.js?v=7956201898';
             
             
              
                    
                
                 
                       
import { buildInviteUrl, generateRoomCode } from '../../../packages/net/index.js?v=7956201898';

export const DEFAULT_SIGNALING_URL = 'wss://punchball-signal.postels-aaron.workers.dev';

export const MATCH_START_PACKET = 'M|START';
export const RULES_PACKET = 'M|RULES|';
export const RETURN_MENU_PACKET = 'M|MENU';
export const PAUSE_PACKET = 'M|PAUSE';
export const RESUME_PACKET = 'M|RESUME';
export const LEAVE_PACKET = 'M|LEAVE';

const ICE_SERVERS                 = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const RELAY_FALLBACK_MS = 4500;
const FIXED_DT = 1 / TICK_RATE;

// --- Portable Base64 (works in Browser and Node without DOM globals) ---

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

function bytesToBase64(bytes            )         {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i] ;
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1]  : 0;
    const b2 = has2 ? bytes[i + 2]  : 0;

    out += B64_CHARS[b0 >> 2] ;
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)] ;
    out += has1 ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)]  : '=';
    out += has2 ? B64_CHARS[b2 & 63]  : '=';
  }
  return out;
}

function base64ToBytes(str        )                    {
  const len = str.length;
  if (len === 0 || (len & 3) !== 0) return null;

  let pad = 0;
  if (str.charCodeAt(len - 1) === 61) pad++;
  if (str.charCodeAt(len - 2) === 61) pad++;

  const outLen = (len >> 2) * 3 - pad;
  const out = new Uint8Array(outLen);
  let oi = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const c2 = str.charCodeAt(i + 2);
    const c3 = str.charCodeAt(i + 3);

    const v0 = c0 < 128 ? B64_LOOKUP[c0]  : -1;
    const v1 = c1 < 128 ? B64_LOOKUP[c1]  : -1;
    if (v0 < 0 || v1 < 0) return null;

    const isLast = i + 4 === len;
    const v2 = c2 === 61 && isLast && pad === 2 ? 0 : c2 < 128 ? B64_LOOKUP[c2]  : -1;
    const v3 = c3 === 61 && isLast && pad >= 1 ? 0 : c3 < 128 ? B64_LOOKUP[c3]  : -1;
    if (v2 < 0 || v3 < 0) return null;

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[oi++] = (triple >> 16) & 0xff;
    if (oi < outLen) out[oi++] = (triple >> 8) & 0xff;
    if (oi < outLen) out[oi++] = triple & 0xff;
  }
  return out;
}

// --- Rollback input packet codec ("B|" + base64([latestFrame u32 LE, count u8, ...inputs])) ---

export function encodeRollbackInputPacket(
  latestFrame        ,
  inputsOldestToNewest            ,
)         {
  const count = inputsOldestToNewest.length;
  const buf = new Uint8Array(5 + count);
  buf[0] = latestFrame & 0xff;
  buf[1] = (latestFrame >>> 8) & 0xff;
  buf[2] = (latestFrame >>> 16) & 0xff;
  buf[3] = (latestFrame >>> 24) & 0xff;
  buf[4] = count & 0xff;
  buf.set(inputsOldestToNewest, 5);
  return 'B|' + bytesToBase64(buf);
}

export function decodeRollbackInputPacket(
  payload        ,
)                                                     {
  if (!payload || !payload.startsWith('B|')) return null;

  const buf = base64ToBytes(payload.slice(2));
  if (!buf || buf.length < 6) return null;

  const count = buf[4] ;
  if (count <= 0 || count > 32 || buf.length < 5 + count) return null;

  const latestFrame = (buf[0]  | (buf[1]  << 8) | (buf[2]  << 16) | (buf[3]  << 24)) >>> 0;
  const inputs = buf.slice(5, 5 + count);
  return { latestFrame, inputs };
}

// --- Room code & URL helpers ---

export function sanitizeRoomCode(raw        )         {
  if (!raw) return '';
  let out = '';
  const upper = raw.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const c = upper.charCodeAt(i);
    if ((c >= 65 && c <= 90) || (c >= 48 && c <= 57)) {
      out += upper[i] ;
      if (out.length >= 8) break;
    }
  }
  return out;
}

export function generatePunchballRoomCode(length = 5)         {
  return generateRoomCode(length);
}

export function getInviteRoomCodeFromSearch(search        )         {
  try {
    const params = new URLSearchParams(search);
    const clean = sanitizeRoomCode(params.get('room') ?? '');
    return clean.length >= 4 ? clean : '';
  } catch {
    return '';
  }
}

export function getSignalingUrlFromSearch(
  search        ,
  fallback = DEFAULT_SIGNALING_URL,
)         {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('signal')?.trim();
    return raw ? raw : fallback;
  } catch {
    return fallback;
  }
}

export function buildPunchballInviteUrl(origin        , pathname        , code        )         {
  const clean = sanitizeRoomCode(code);
  if (!clean) return '';
  return buildInviteUrl(`${origin}${pathname}`, clean);
}

// --- Fast manual state clone ---

function cloneSimState(s                   )                    {
  const blocks = new Array               (10);
  for (let i = 0; i < 10; i++) {
    const b = s.blocks[i] ;
    blocks[i] = {
      health: b.health,
      regenCarry: b.regenCarry,
      lastDamagedTick: b.lastDamagedTick,
      damagedRecently: b.damagedRecently,
    };
  }
  return {
    tick: s.tick,
    left: { ...s.left },
    right: { ...s.right },
    ball: { ...s.ball },
    leftScore: s.leftScore,
    rightScore: s.rightScore,
    winner: s.winner,
    servingSide: s.servingSide,
    countdownTicks: s.countdownTicks,
    rules: s.rules,
    blocks,
  };
}

// --- GGPO Rollback Engine ---

export class PunchballRollbackEngine {
  static          BufferSize = 128;
  static          MaxRollbackFrames = 12;
  static          RedundantInputCount = 10;

                   stateBeforeFrame                                 ;
                   localInputs            ;
                   remoteInputs            ;
                   predictedRemoteInputs            ;
                   remoteConfirmedFrameTag            ;
                   localIsLeft         ;
          rules            ;

          _currentState                   ;
          _currentFrame = 0;
          lastConfirmedRemoteFrame = -1;
          highestRemoteFrameReceived = -1;
          _rollbackCount = 0;
          lastEmittedAtkFrame                   = [-20, -20];
          lastEmittedJumpFrame                   = [-20, -20];
          lastEmittedBallHitFrame = -20;
          lastEmittedShieldFrame = -20;
          lastEmittedGoalFrame = -20;
          pendingReplayEvents                   = [];

  constructor(isHost         , rules                      ) {
    const size = PunchballRollbackEngine.BufferSize;
    this.stateBeforeFrame = new Array                          (size).fill(null);
    this.localInputs = new Uint8Array(size);
    this.remoteInputs = new Uint8Array(size);
    this.predictedRemoteInputs = new Uint8Array(size);
    this.remoteConfirmedFrameTag = new Int32Array(size).fill(-1);
    this.localIsLeft = isHost;
    this.rules = cloneRules(rules);
    this._currentState = createInitialState(this.rules);
    this.reset(this.rules);
  }

  get currentState()                    {
    return this._currentState;
  }

  get currentFrame()         {
    return this._currentFrame;
  }

  get confirmedFrame()         {
    return this.lastConfirmedRemoteFrame;
  }

  get highestRemoteFrame()         {
    return this.highestRemoteFrameReceived;
  }

  get rollbackCount()         {
    return this._rollbackCount;
  }

  get frameAdvantage()         {
    return this.highestRemoteFrameReceived < 0
      ? 0
      : this._currentFrame - this.highestRemoteFrameReceived;
  }

  get isWaitingForRemote()          {
    return (
      this._currentFrame - (this.lastConfirmedRemoteFrame + 1) >=
      PunchballRollbackEngine.MaxRollbackFrames
    );
  }

  reset(rules                      )       {
    if (rules) this.rules = cloneRules(rules);
    this._currentState = createInitialState(this.rules);
    this._currentFrame = 0;
    this.lastConfirmedRemoteFrame = -1;
    this.highestRemoteFrameReceived = -1;
    this._rollbackCount = 0;
    this.lastEmittedAtkFrame = [-20, -20];
    this.lastEmittedJumpFrame = [-20, -20];
    this.lastEmittedBallHitFrame = -20;
    this.lastEmittedShieldFrame = -20;
    this.lastEmittedGoalFrame = -20;
    this.pendingReplayEvents = [];
    this.remoteConfirmedFrameTag.fill(-1);
    this.localInputs.fill(0);
    this.remoteInputs.fill(0);
    this.predictedRemoteInputs.fill(0);
    this.stateBeforeFrame.fill(null);
    this.stateBeforeFrame[0] = cloneSimState(this._currentState);
  }

  drainReplayEvents()                   {
    if (this.pendingReplayEvents.length === 0) return [];
    const out = this.pendingReplayEvents;
    this.pendingReplayEvents = [];
    return out;
  }

          recordAndFilterEvents(frame        , ev                )                        {
    let any = false;
    const out = createEmptyEvents();
    if (ev.leftAttackStarted && frame - this.lastEmittedAtkFrame[0] > 4) {
      this.lastEmittedAtkFrame[0] = frame;
      out.leftAttackStarted = true;
      any = true;
    }
    if (ev.rightAttackStarted && frame - this.lastEmittedAtkFrame[1] > 4) {
      this.lastEmittedAtkFrame[1] = frame;
      out.rightAttackStarted = true;
      any = true;
    }
    if (ev.leftJumped && frame - this.lastEmittedJumpFrame[0] > 4) {
      this.lastEmittedJumpFrame[0] = frame;
      out.leftJumped = true;
      any = true;
    }
    if (ev.rightJumped && frame - this.lastEmittedJumpFrame[1] > 4) {
      this.lastEmittedJumpFrame[1] = frame;
      out.rightJumped = true;
      any = true;
    }
    if (ev.ballHit && frame - this.lastEmittedBallHitFrame > 4) {
      this.lastEmittedBallHitFrame = frame;
      out.ballHit = true;
      out.ballHitOwner = ev.ballHitOwner;
      out.ballHitX = ev.ballHitX;
      out.ballHitY = ev.ballHitY;
      out.ballHitSpeed = ev.ballHitSpeed;
      out.ballHitDirX = ev.ballHitDirX;
      out.ballHitDirY = ev.ballHitDirY;
      any = true;
    }
    if (ev.shieldImpact && frame - this.lastEmittedShieldFrame > 4) {
      this.lastEmittedShieldFrame = frame;
      out.shieldImpact = true;
      out.shieldImpactSide = ev.shieldImpactSide;
      out.shieldImpactX = ev.shieldImpactX;
      out.shieldImpactY = ev.shieldImpactY;
      out.shieldImpactNx = ev.shieldImpactNx;
      out.shieldImpactNy = ev.shieldImpactNy;
      out.shieldImpactSpeed = ev.shieldImpactSpeed;
      any = true;
    }
    if (ev.brokenBlocksMask !== 0) {
      out.brokenBlocksMask = ev.brokenBlocksMask;
      any = true;
    }
    if (ev.goalScored && frame - this.lastEmittedGoalFrame > 10) {
      this.lastEmittedGoalFrame = frame;
      out.goalScored = true;
      out.goalSideHit = ev.goalSideHit;
      out.goalX = ev.goalX;
      out.goalY = ev.goalY;
      out.positionsReset = ev.positionsReset;
      out.matchWinner = ev.matchWinner;
      any = true;
    }
    return any ? out : null;
  }

  stepLocalFrame(localInput             )                        {
    if (this.isWaitingForRemote) return null;

    const mask = PunchballRollbackEngine.BufferSize - 1;
    const slot = this._currentFrame & mask;
    this.stateBeforeFrame[slot] = cloneSimState(this._currentState);
    this.localInputs[slot] = packInput(localInput);

    let remoteRaw        ;
    if (this.remoteConfirmedFrameTag[slot] === this._currentFrame) {
      remoteRaw = this.remoteInputs[slot] ;
    } else {
      // Hold previous confirmed movement/jump, never predict a new punch press.
      const prevRaw =
        this.lastConfirmedRemoteFrame >= 0
          ? this.remoteInputs[this.lastConfirmedRemoteFrame & mask] 
          : 0;
      remoteRaw = prevRaw & ~8;
    }
    this.predictedRemoteInputs[slot] = remoteRaw;
    const remoteInput = unpackInput(remoteRaw);

    const stepFrame = this._currentFrame;
    const ev = this.localIsLeft
      ? stepSim(this._currentState, localInput, remoteInput)
      : stepSim(this._currentState, remoteInput, localInput);

    this.recordAndFilterEvents(stepFrame, ev);
    this._currentFrame++;
    return ev;
  }

  receiveRemoteInputs(latestFrame        , inputsOldestToNewest            )          {
    const count = inputsOldestToNewest.length;
    if (count <= 0) return false;

    const mask = PunchballRollbackEngine.BufferSize - 1;
    const startFrame = latestFrame - count + 1;
    let earliestMismatch = Number.MAX_SAFE_INTEGER;

    for (let i = 0; i < count; i++) {
      const f = startFrame + i;
      if (f < 0) continue;
      if (f > this.highestRemoteFrameReceived) {
        this.highestRemoteFrameReceived = f;
      }

      const slot = f & mask;
      if (this.remoteConfirmedFrameTag[slot] === f) continue;

      const actual = inputsOldestToNewest[i] ;
      this.remoteInputs[slot] = actual;
      this.remoteConfirmedFrameTag[slot] = f;

      if (
        f < this._currentFrame &&
        this.predictedRemoteInputs[slot] !== actual &&
        f < earliestMismatch
      ) {
        earliestMismatch = f;
      }
    }

    while (
      this.remoteConfirmedFrameTag[(this.lastConfirmedRemoteFrame + 1) & mask] ===
      this.lastConfirmedRemoteFrame + 1
    ) {
      this.lastConfirmedRemoteFrame++;
    }

    if (earliestMismatch < this._currentFrame) {
      this.rollbackAndReplay(earliestMismatch);
      return true;
    }
    return false;
  }

  encodeLocalInputPacket()                {
    const latest = this._currentFrame - 1;
    if (latest < 0) return null;

    const mask = PunchballRollbackEngine.BufferSize - 1;
    const count = Math.min(PunchballRollbackEngine.RedundantInputCount, latest + 1);
    const startFrame = latest - count + 1;
    const inputs = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      inputs[i] = this.localInputs[(startFrame + i) & mask] ;
    }
    return encodeRollbackInputPacket(latest, inputs);
  }

  computeCurrentHash()         {
    return computeStateHash(this._currentState);
  }

  /** State hash BEFORE `frame` (using confirmed inputs 0..frame-1), or null if out of buffer window. */
  getConfirmedStateHash(frame        )                {
    if (frame < 0 || frame >= this._currentFrame || frame > this.lastConfirmedRemoteFrame + 1) return null;
    if (this._currentFrame - frame >= PunchballRollbackEngine.BufferSize) return null;
    const saved = this.stateBeforeFrame[frame & (PunchballRollbackEngine.BufferSize - 1)];
    return saved ? computeStateHash(saved) : null;
  }

          rollbackAndReplay(fromFrame        )       {
    const mask = PunchballRollbackEngine.BufferSize - 1;
    const oldestAvailable = Math.max(0, this._currentFrame - PunchballRollbackEngine.BufferSize + 1);
    if (fromFrame < oldestAvailable) fromFrame = oldestAvailable;

    const saved = this.stateBeforeFrame[fromFrame & mask];
    if (!saved) return;

    this._currentState = cloneSimState(saved);
    this._rollbackCount++;

    for (let f = fromFrame; f < this._currentFrame; f++) {
      const slot = f & mask;
      if (f > fromFrame) {
        this.stateBeforeFrame[slot] = cloneSimState(this._currentState);
      }

      const localIn = unpackInput(this.localInputs[slot] );
      let remoteRaw        ;
      if (this.remoteConfirmedFrameTag[slot] === f) {
        remoteRaw = this.remoteInputs[slot] ;
      } else {
        const prevRaw =
          this.lastConfirmedRemoteFrame >= 0
            ? this.remoteInputs[this.lastConfirmedRemoteFrame & mask] 
            : 0;
        remoteRaw = prevRaw & ~8;
      }
      this.predictedRemoteInputs[slot] = remoteRaw;
      const remoteIn = unpackInput(remoteRaw);

      const ev = this.localIsLeft
        ? stepSim(this._currentState, localIn, remoteIn)
        : stepSim(this._currentState, remoteIn, localIn);
      const filtered = this.recordAndFilterEvents(f, ev);
      if (filtered) this.pendingReplayEvents.push(filtered);
    }
  }
}

// --- Signaling + WebRTC/Relay Online Session ---

                                
                  
                
             
                 
           
            

                                     
                                                      
                                        
                            
                                                     
                          
                                      
                                                     
                                                     
                              
                               
                                 
                                             
                                     
 

                         
             
             
             
             
                                  
                          
 

export class PunchballOnlineSession {
  signalingUrl        ;

                   events                    ;
          _state                     = 'disconnected';
          _isHost = false;
          _roomCode = '';
          _transportMode                       = '';
          _lastError = '';
          _inOnlineMatch = false;
          _isPaused = false;
          _rollback                                 = null;

          ws                   = null;
          pc                           = null;
          dc                        = null;
          fallbackTimer                                       = null;
          startRetryTimer                                        = null;
          pendingIce                        = [];
          remoteDescSet = false;

          tickAccumulator = 0;
          throttleCounter = 0;
          nextSyncCheckFrame = 60;
          desyncReported = false;
          activeRules             = createDefaultRules();
          startPacketPayload = MATCH_START_PACKET;

  constructor(events                     = {}) {
    this.events = events;
    this.signalingUrl =
      typeof location !== 'undefined'
        ? getSignalingUrlFromSearch(location.search, DEFAULT_SIGNALING_URL)
        : DEFAULT_SIGNALING_URL;
  }

  get state()                     {
    return this._state;
  }

  get isHost()          {
    return this._isHost;
  }

  get roomCode()         {
    return this._roomCode;
  }

  get transportMode()                       {
    return this._transportMode;
  }

  get lastError()         {
    return this._lastError;
  }

  get isConnected()          {
    return this._state === 'ready';
  }

  get inOnlineMatch()          {
    return this._inOnlineMatch;
  }

  get isPaused()          {
    return this._isPaused;
  }

  get rollback()                                 {
    return this._rollback;
  }

  hostRoom(optionalCode         )       {
    const code =
      optionalCode && optionalCode.trim()
        ? sanitizeRoomCode(optionalCode)
        : generatePunchballRoomCode(5);
    if (code.length < 4) {
      this.handleError('Enter a valid room code (4-8 characters)');
      return;
    }
    this.connect(code, true);
  }

  joinRoom(code        )       {
    const clean = sanitizeRoomCode(code);
    if (clean.length < 4) {
      this.handleError('Enter a valid room code (4-8 characters)');
      return;
    }
    this.connect(clean, false);
  }

  disconnect()       {
    this.cleanupTransport();
    this._transportMode = '';
    this._lastError = '';
    this.setState('disconnected');
  }

  async copyInviteLink()                   {
    if (typeof location === 'undefined' || !this._roomCode) return false;
    const url = buildPunchballInviteUrl(location.origin, location.pathname, this._roomCode);
    if (!url) return false;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        return true;
      } catch {
        // Fall through to textarea copy fallback.
      }
    }

    if (typeof document === 'undefined' || !document.body) return false;
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  sendRules(rules            )       {
    this.activeRules = cloneRules(rules);
    if (this._isHost && this.isConnected) {
      this.sendControlPacket(RULES_PACKET + serializeRules(this.activeRules));
    }
  }

  startHostMatch(rules             )          {
    if (!this._isHost || !this.isConnected) return false;
    this.activeRules = cloneRules(rules ?? this.activeRules);
    this.startPacketPayload = `${MATCH_START_PACKET}|${serializeRules(this.activeRules)}`;
    this.beginRollbackSession(true, this.activeRules);
    this.sendControlPacket(this.startPacketPayload);
    // Re-send M|START until guest confirms with its first input frame (prevents UDP drop freeze)
    this.clearStartRetryTimer();
    this.startRetryTimer = setInterval(() => {
      if (!this._inOnlineMatch || !this._isHost || !this._rollback || this._rollback.highestRemoteFrame >= 0) {
        this.clearStartRetryTimer();
        return;
      }
      this.sendControlPacket(this.startPacketPayload);
    }, 250);
    return true;
  }

  setPaused(paused         , notifyPeer         )       {
    if (!this._inOnlineMatch) return;
    this._isPaused = paused;
    if (notifyPeer && this.isConnected) {
      this.sendControlPacket(paused ? PAUSE_PACKET : RESUME_PACKET);
    }
  }

  leaveOnlineMatch(notifyPeer         )       {
    if (notifyPeer && this._inOnlineMatch && this.isConnected) {
      this.sendControlPacket(LEAVE_PACKET);
    }
    this.stopOnlineMatch();
    this.disconnect();
  }

  stopOnlineMatch()       {
    this.clearStartRetryTimer();
    this._inOnlineMatch = false;
    this._isPaused = false;
    this._rollback = null;
    this.tickAccumulator = 0;
    this.throttleCounter = 0;
  }

  stepOnlineFrame(
    rawDt        ,
    readLocalInput                   ,
    onEvents                              ,
  )                           {
    if (!this._inOnlineMatch || this._isPaused || !this._rollback || !this.isConnected) {
      return this._rollback?.currentState ?? null;
    }

    for (const replayEv of this._rollback.drainReplayEvents()) {
      onEvents(replayEv);
    }

    const dt = Math.min(Math.max(rawDt, 0), 0.05);
    this.tickAccumulator += dt;

    let stepsThisFrame = 0;
    while (this.tickAccumulator >= FIXED_DT && stepsThisFrame < 3) {
      this.tickAccumulator -= FIXED_DT;
      stepsThisFrame++;

      if (this._rollback.frameAdvantage > 2 && ++this.throttleCounter % 4 === 0) {
        continue;
      }

      if (this._rollback.isWaitingForRemote) {
        const resend = this._rollback.encodeLocalInputPacket();
        if (resend) this.sendPacket(resend);
        break;
      }

      const localInput = readLocalInput();
      const ev = this._rollback.stepLocalFrame(localInput);
      if (ev) {
        const packet = this._rollback.encodeLocalInputPacket();
        if (packet) this.sendPacket(packet);
        onEvents(ev);
      }

      if (this._isHost && !this.desyncReported && this._rollback.confirmedFrame >= this.nextSyncCheckFrame) {
        const checkFrame = this.nextSyncCheckFrame;
        this.nextSyncCheckFrame += 60;
        const hash = this._rollback.getConfirmedStateHash(checkFrame);
        if (hash !== null) {
          this.sendPacket(`H|${checkFrame}|${hash}`);
        }
      }
    }

    return this._rollback.currentState;
  }

  dispose()       {
    this.stopOnlineMatch();
    this.disconnect();
  }

          beginRollbackSession(isHost         , rules             )       {
    this._inOnlineMatch = true;
    this._isPaused = false;
    this.tickAccumulator = 0;
    this.throttleCounter = 0;
    this.nextSyncCheckFrame = 60;
    this.desyncReported = false;
    this.activeRules = cloneRules(rules ?? this.activeRules);
    this._rollback = new PunchballRollbackEngine(isHost, this.activeRules);
  }

          connect(code        , isHost         )       {
    this.cleanupTransport();
    const base = this.signalingUrl.trim();
    if (!base) {
      this.handleError('Missing signaling URL');
      return;
    }

    this._isHost = isHost;
    this._roomCode = code;
    this._transportMode = '';
    this._lastError = '';
    this.setState('connecting');

    const wsUrl = `${base.replace(/\/+$/, '')}/room/${encodeURIComponent(code)}?role=${isHost ? 'host' : 'guest'}`;
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onmessage = (ev              ) => {
        if (typeof ev.data !== 'string') return;
        let msg               ;
        try {
          msg = JSON.parse(ev.data)                 ;
        } catch {
          return;
        }
        this.handleSignalMessage(msg);
      };

      ws.onerror = () => {
        if (this._transportMode !== 'P2P') {
          this.handleError('Cannot reach signaling server');
        }
      };

      ws.onclose = (ev            ) => {
        if (this._transportMode !== 'P2P' && ev.code !== 1000) {
          this.handleError(ev.reason || 'Connection closed');
        }
      };
    } catch {
      this.handleError('WebSocket init failed');
    }
  }

          handleSignalMessage(msg               )       {
    if (msg.t === 'hosted') {
      this.setState('waiting');
      this.events.onHosted?.(this._roomCode);
      return;
    }

    if (msg.t === 'peer_joined') {
      this.setState('negotiating');
      this.events.onPeerJoined?.();
      this.startWebRtc();
      return;
    }

    if (msg.t === 'peer_left') {
      this.handlePeerLeft();
      return;
    }

    if (msg.t === 'err') {
      this.handleError(msg.m || 'Signaling error');
      return;
    }

    if (msg.t === 'pkt' && typeof msg.d === 'string') {
      // Always accept control packets delivered reliably over WS even when P2P is active
      if (msg.d.startsWith('M|')) {
        this.handlePacket(msg.d);
        return;
      }
      if (this._transportMode !== 'P2P') {
        this.activateRelay();
        this.handlePacket(msg.d);
      }
      return;
    }

    if (msg.t === 'sig') {
      if (!this.pc && msg.k === 'offer' && !this._isHost) {
        this.startWebRtc();
      }
      const pc = this.pc;
      if (!pc) return;

      if (msg.k === 'offer' && !this._isHost && msg.sdp) {
        pc.setRemoteDescription(msg.sdp)
          .then(() => {
            this.remoteDescSet = true;
            this.flushPendingIce(pc);
            return pc.createAnswer();
          })
          .then((ans) =>
            pc.setLocalDescription(ans).then(() => {
              this.sendSignal({ t: 'sig', k: 'answer', sdp: ans });
            }),
          )
          .catch(() => this.activateRelay());
      } else if (msg.k === 'answer' && this._isHost && msg.sdp) {
        pc.setRemoteDescription(msg.sdp)
          .then(() => {
            this.remoteDescSet = true;
            this.flushPendingIce(pc);
          })
          .catch(() => this.activateRelay());
      } else if (msg.k === 'ice' && msg.c) {
        if (this.remoteDescSet) {
          pc.addIceCandidate(msg.c).catch(() => {});
        } else {
          this.pendingIce.push(msg.c);
        }
      }
    }
  }

          startWebRtc()       {
    if (typeof RTCPeerConnection === 'undefined') {
      this.activateRelay();
      return;
    }

    try {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      this.pc = pc;

      pc.onicecandidate = (e                           ) => {
        if (e.candidate) {
          this.sendSignal({ t: 'sig', k: 'ice', c: e.candidate });
        }
      };

      pc.onconnectionstatechange = () => {
        if (this.pc !== pc) return;
        if (pc.connectionState === 'failed' && this._transportMode !== 'P2P') {
          this.activateRelay();
        } else if (
          (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') &&
          this._transportMode === 'P2P'
        ) {
          this.handlePeerLeft();
        }
      };

      const wireChannel = (dc                ) => {
        this.dc = dc;
        dc.onopen = () => {
          this.clearFallbackTimer();
          this._transportMode = 'P2P';
          this.setState('ready');
          this.events.onTransportReady?.('P2P');
        };
        dc.onmessage = (ev              ) => {
          if (typeof ev.data === 'string') {
            this.handlePacket(ev.data);
          }
        };
        dc.onclose = () => {
          if (this._transportMode === 'P2P') {
            this.handlePeerLeft();
          }
        };
      };

      if (this._isHost) {
        const dc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
        wireChannel(dc);
        pc.createOffer()
          .then((offer) =>
            pc.setLocalDescription(offer).then(() => {
              this.sendSignal({ t: 'sig', k: 'offer', sdp: offer });
            }),
          )
          .catch(() => this.activateRelay());
      } else {
        pc.ondatachannel = (ev                     ) => {
          wireChannel(ev.channel);
        };
      }

      this.clearFallbackTimer();
      this.fallbackTimer = setTimeout(() => {
        if (this._transportMode !== 'P2P') {
          this.activateRelay();
        }
      }, RELAY_FALLBACK_MS);
    } catch {
      this.activateRelay();
    }
  }

          activateRelay()       {
    if (this._transportMode === 'P2P' || this._transportMode === 'RELAY') return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.cleanupPeerConnection();
      this._transportMode = 'RELAY';
      this.setState('ready');
      this.events.onTransportReady?.('RELAY');
    }
  }

          handlePacket(payload        )       {
    if (!payload) return;

    if (payload.startsWith(RULES_PACKET) && !this._isHost) {
      const parsed = deserializeRules(payload.slice(RULES_PACKET.length));
      if (parsed) {
        this.activeRules = parsed;
        this.events.onRemoteRulesChanged?.(parsed);
      }
      return;
    }

    if ((payload === MATCH_START_PACKET || payload.startsWith(`${MATCH_START_PACKET}|`)) && !this._isHost) {
      const parsed = payload.includes('|', MATCH_START_PACKET.length)
        ? deserializeRules(payload.slice(MATCH_START_PACKET.length + 1))
        : null;
      if (this._inOnlineMatch && this._rollback && this._rollback.currentState.winner < 0) return;
      this.beginRollbackSession(false, parsed ?? this.activeRules);
      this.events.onRemoteMatchStarted?.(this.activeRules);
      return;
    }

    if (payload === PAUSE_PACKET && this._inOnlineMatch) {
      if (this._isPaused) return;
      this._isPaused = true;
      this.events.onRemotePaused?.();
      return;
    }

    if (payload === RESUME_PACKET && this._inOnlineMatch) {
      if (!this._isPaused) return;
      this._isPaused = false;
      this.events.onRemoteResumed?.();
      return;
    }

    if (payload === LEAVE_PACKET || payload === RETURN_MENU_PACKET) {
      this.stopOnlineMatch();
      this.disconnect();
      this.events.onRemoteLeftMatch?.();
      return;
    }

    if (!this._inOnlineMatch || !this._rollback) return;

    if (payload.startsWith('H|')) {
      const parts = payload.split('|');
      const frame = Number(parts[1]);
      const remoteHash = Number(parts[2]);
      if (Number.isInteger(frame) && Number.isInteger(remoteHash)) {
        const localHash = this._rollback.getConfirmedStateHash(frame);
        if (localHash !== null && localHash !== remoteHash && !this.desyncReported) {
          this.desyncReported = true;
          this.events.onDesync?.(frame);
        }
      }
      return;
    }

    const decoded = decodeRollbackInputPacket(payload);
    if (decoded) {
      this.clearStartRetryTimer();
      this._rollback.receiveRemoteInputs(decoded.latestFrame, decoded.inputs);
    }
  }

          flushPendingIce(pc                   )       {
    const queued = this.pendingIce;
    this.pendingIce = [];
    for (const c of queued) {
      pc.addIceCandidate(c).catch(() => {});
    }
  }

  /** Sends control packets (M|START, M|PAUSE, etc.) over both DataChannel and reliable WebSocket. */
          sendControlPacket(payload        )       {
    this.sendPacket(payload);
    if (this._transportMode === 'P2P' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ t: 'pkt', d: payload }));
      } catch {}
    }
  }

          clearStartRetryTimer()       {
    if (this.startRetryTimer !== null) {
      clearInterval(this.startRetryTimer);
      this.startRetryTimer = null;
    }
  }

          handlePeerLeft()       {
    const wasInMatch = this._inOnlineMatch;
    if (wasInMatch) {
      this.stopOnlineMatch();
      this.disconnect();
      this.events.onPeerDisconnectedDuringMatch?.();
      this.events.onPeerLeft?.();
      return;
    }

    this.cleanupPeerConnection();
    this._transportMode = '';
    this.setState(this._isHost ? 'waiting' : 'disconnected');
    this.events.onPeerLeft?.();
  }

          sendSignal(msg                         )       {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // Ignore transient send errors.
      }
    }
  }

          sendPacket(payload        )       {
    if (this._state !== 'ready' || !payload) return;
    if (this._transportMode === 'P2P' && this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(payload);
      } catch {
        // Ignore transient send errors.
      }
    } else if (this._transportMode === 'RELAY' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ t: 'pkt', d: payload }));
      } catch {
        // Ignore transient send errors.
      }
    }
  }

          handleError(message        )       {
    this._lastError = message || 'Network error';
    this.setState('error');
    this.events.onError?.(this._lastError);
  }

          setState(next                    )       {
    if (this._state === next) return;
    this._state = next;
    this.events.onStateChange?.(next);
  }

          clearFallbackTimer()       {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

          cleanupPeerConnection()       {
    this.clearFallbackTimer();
    this.pendingIce = [];
    this.remoteDescSet = false;
    if (this.dc) {
      try {
        this.dc.onopen = this.dc.onmessage = this.dc.onclose = this.dc.onerror = null;
        this.dc.close();
      } catch {}
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.onicecandidate = this.pc.ondatachannel = this.pc.onconnectionstatechange = null;
        this.pc.close();
      } catch {}
      this.pc = null;
    }
  }

          cleanupTransport()       {
    this.cleanupPeerConnection();
    if (this.ws) {
      try {
        this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }
}
