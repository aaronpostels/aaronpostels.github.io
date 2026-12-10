export class SnapshotRing {
    capacity;
    entries;
    constructor(capacity){
        if (!Number.isInteger(capacity) || capacity < 1) {
            throw Object.assign(new Error(`bad_capacity: capacity is ${capacity}. Use a whole number of at least 1`), {
                code: "bad_capacity",
                cause: `capacity is ${capacity}`,
                fix: "Use a whole number of at least 1"
            });
        }
        this.capacity = capacity;
        this.entries = new Map();
    }
    put(tick, snapshot) {
        if (!Number.isInteger(tick) || tick < 0) {
            throw Object.assign(new Error("bad_tick: a snapshot tick must be a whole, non-negative number"), {
                code: "bad_tick",
                cause: `tick is ${tick}`,
                fix: "Use the tick the snapshot was taken at"
            });
        }
        this.entries.set(tick, snapshot);
        while(this.entries.size > this.capacity){
            this.entries.delete(Math.min(...this.entries.keys()));
        }
    }
    get(tick) {
        return this.entries.get(tick);
    }
    atOrBefore(tick) {
        let best = null;
        for (const t of this.entries.keys()){
            if (t <= tick && (best === null || t > best)) best = t;
        }
        return best === null ? null : {
            tick: best,
            snapshot: this.entries.get(best)
        };
    }
    oldestTick() {
        return this.entries.size === 0 ? null : Math.min(...this.entries.keys());
    }
    truncateAfter(tick) {
        for (const t of [
            ...this.entries.keys()
        ])if (t > tick) this.entries.delete(t);
    }
    get size() {
        return this.entries.size;
    }
}
function rollbackError(code, cause, fix) {
    return Object.assign(new Error(`${code}: ${cause}. ${fix}`), {
        code,
        cause,
        fix
    });
}
const sameInput = (a, b)=>JSON.stringify(a) === JSON.stringify(b);
export class RollbackLoop {
    confirmed;
    dirtyFrom;
    neutral;
    players;
    resimulatedTicks;
    ring;
    rollbacks;
    sim;
    tick;
    used;
    constructor(sim, { players, capacity, neutral = null, startTick = 0 }){
        if (!Number.isInteger(players) || players < 1) throw rollbackError("bad_players", `players is ${players}`, "Use a whole number of at least 1");
        this.sim = sim;
        this.players = players;
        this.neutral = neutral;
        this.ring = new SnapshotRing(capacity);
        this.tick = startTick;
        this.confirmed = new Map();
        this.used = new Map();
        this.dirtyFrom = null;
        this.rollbacks = 0;
        this.resimulatedTicks = 0;
    }
    addInput(tick, player, input) {
        if (!Number.isInteger(tick) || tick < 0) throw rollbackError("bad_tick", `tick is ${tick}`, "Use a whole, non-negative tick");
        if (!Number.isInteger(player) || player < 0 || player >= this.players) {
            throw rollbackError("bad_player", `player is ${player}`, `Use a player index from 0 to ${this.players - 1}`);
        }
        if (tick < this.tick) {
            const oldest = this.ring.oldestTick();
            if (oldest === null || tick < oldest) {
                throw rollbackError("too_late", `input for tick ${tick} is older than the oldest snapshot (${oldest})`, "Raise the capacity or drop the peer");
            }
        }
        let byPlayer = this.confirmed.get(tick);
        if (!byPlayer) this.confirmed.set(tick, byPlayer = new Map());
        byPlayer.set(player, input);
        for(let t = tick; t < this.tick; t++){
            const ran = this.used.get(t);
            if (ran && !sameInput(ran[player], this.inputFor(t, player))) {
                this.dirtyFrom = this.dirtyFrom === null ? t : Math.min(this.dirtyFrom, t);
                break;
            }
        }
    }
    inputFor(tick, player) {
        let best = -1;
        let found = this.neutral;
        for (const [t, byPlayer] of this.confirmed){
            if (t <= tick && t > best && byPlayer.has(player)) {
                best = t;
                found = byPlayer.get(player);
            }
        }
        return found;
    }
    isConfirmed(tick) {
        return (this.confirmed.get(tick)?.size ?? 0) === this.players;
    }
    stepOne() {
        this.ring.put(this.tick, this.sim.snapshot());
        const inputs = [];
        for(let p = 0; p < this.players; p++)inputs.push(this.inputFor(this.tick, p));
        this.sim.step(inputs);
        this.used.set(this.tick, inputs);
        this.tick++;
    }
    reconcile() {
        if (this.dirtyFrom === null) return 0;
        const from = this.dirtyFrom;
        const target = this.tick;
        this.dirtyFrom = null;
        const entry = this.ring.get(from);
        if (entry === undefined) throw rollbackError("too_late", `no snapshot for tick ${from}`, "Raise the capacity");
        this.sim.restore(entry);
        this.ring.truncateAfter(from);
        this.tick = from;
        while(this.tick < target)this.stepOne();
        this.rollbacks++;
        this.resimulatedTicks += target - from;
        return target - from;
    }
    advance() {
        this.reconcile();
        const ran = this.tick;
        this.stepOne();
        this.prune();
        return ran;
    }
    prune() {
        const oldest = this.ring.oldestTick();
        if (oldest === null) return;
        for (const t of this.used.keys())if (t < oldest) this.used.delete(t);
        const keep = new Map();
        for(let p = 0; p < this.players; p++){
            let best = -1;
            for (const [t, byPlayer] of this.confirmed)if (t < oldest && t > best && byPlayer.has(p)) best = t;
            if (best >= 0) keep.set(p, best);
        }
        for (const [t, byPlayer] of [
            ...this.confirmed
        ]){
            if (t >= oldest) continue;
            for (const p of [
                ...byPlayer.keys()
            ])if (keep.get(p) !== t) byPlayer.delete(p);
            if (byPlayer.size === 0) this.confirmed.delete(t);
        }
    }
}
const U32_MAX = 0xffffffff;
const I16 = [
    -32768,
    32767
];
function checkResimInput(input, i) {
    const { tick, player, buttons, axes } = input ?? {};
    if (typeof tick !== "number" || !Number.isInteger(tick) || tick < 0) throw rollbackError("bad_input", `input ${i} has tick ${tick}`, "Give each input a whole, non-negative tick");
    if (typeof player !== "number" || !Number.isInteger(player) || player < 0 || player > 65535) throw rollbackError("bad_input", `input ${i} has player ${player}`, "Use a player index from 0 to 65535");
    if (typeof buttons !== "number" || !Number.isInteger(buttons) || buttons < 0 || buttons > U32_MAX) throw rollbackError("bad_input", `input ${i} has buttons ${buttons}`, "Use a 32-bit unsigned button mask");
    if (!Array.isArray(axes) || axes.length !== 4 || axes.some((a)=>typeof a !== "number" || !Number.isInteger(a) || a < I16[0] || a > I16[1])) {
        throw rollbackError("bad_input", `input ${i} has axes ${JSON.stringify(axes)}`, "Give four 16-bit signed integers");
    }
    return {
        tick,
        player,
        buttons,
        axes: [
            ...axes
        ]
    };
}
export function resimulate(engine, snapshot, inputs, ticks) {
    if (!(snapshot instanceof Uint8Array)) throw rollbackError("bad_snapshot", "the snapshot is not a Uint8Array", "pass the bytes from snapshot_bytes");
    if (!Number.isInteger(ticks) || ticks < 0) throw rollbackError("bad_ticks", `ticks is ${ticks}`, "pass a whole, non-negative number of ticks");
    if (!Array.isArray(inputs)) throw rollbackError("bad_input", "the input list is not an array", "pass an array of inputs");
    const list = inputs.map(checkResimInput);
    for(let i = 1; i < list.length; i++){
        if (list[i].tick < list[i - 1].tick) throw rollbackError("bad_input", `input ${i} at tick ${list[i].tick} is before tick ${list[i - 1].tick}`, "sort the inputs by tick");
    }
    if (typeof engine?.wasm_resimulate !== "function") {
        throw rollbackError("no_export", "this build has no wasm_resimulate export", "rebuild the wasm from src/wasm_api");
    }
    return engine.wasm_resimulate(snapshot, JSON.stringify(list), ticks);
}
const DELTA_MAGIC = 0x4e545241;
const TEXT_ENC = new TextEncoder();
const TEXT_DEC = new TextDecoder();
export function hashWorldDeltaState(state) {
    let h = 0xcbf29ce484222325n;
    const PRIME = 0x00000100000001b3n;
    const MASK = 0xffffffffffffffffn;
    const mixByte = (b)=>{
        h ^= BigInt(b & 0xff);
        h = h * PRIME & MASK;
    };
    const mixU32 = (v)=>{
        mixByte(v);
        mixByte(v >>> 8);
        mixByte(v >>> 16);
        mixByte(v >>> 24);
    };
    mixU32(state.schemaVersion);
    mixU32(state.tick);
    const sorted = [
        ...state.archetypes
    ].sort((a, b)=>a.archetype.localeCompare(b.archetype));
    mixU32(sorted.length);
    const fbuf = new ArrayBuffer(4);
    const fview = new DataView(fbuf);
    for (const slice of sorted){
        const nameBytes = TEXT_ENC.encode(slice.archetype);
        mixU32(nameBytes.length);
        for (const b of nameBytes)mixByte(b);
        mixU32(slice.stride);
        mixU32(slice.entities.length);
        for (const id of slice.entities)mixU32(id);
        for(let i = 0; i < slice.data.length; i++){
            fview.setFloat32(0, slice.data[i], true);
            mixU32(fview.getUint32(0, true));
        }
    }
    return h.toString(16).padStart(16, "0");
}
export function cloneWorldDeltaState(state) {
    return {
        schemaVersion: state.schemaVersion,
        tick: state.tick,
        archetypes: state.archetypes.map((a)=>({
                archetype: a.archetype,
                entities: [
                    ...a.entities
                ],
                stride: a.stride,
                data: new Float32Array(a.data)
            }))
    };
}
export function encodeDeltaSnapshot(base, next) {
    const baseMap = new Map();
    if (base) {
        for (const a of base.archetypes)baseMap.set(a.archetype, a);
    }
    const entries = [];
    let totalBytes = 16;
    for (const cur of next.archetypes){
        const prev = baseMap.get(cur.archetype) ?? null;
        const prevIndex = new Map();
        if (prev) {
            for(let i = 0; i < prev.entities.length; i++)prevIndex.set(prev.entities[i], i);
        }
        const curSet = new Set(cur.entities);
        const removed = [];
        if (prev) {
            for (const id of prev.entities){
                if (!curSet.has(id)) removed.push(id);
            }
        }
        const dirtyRows = [];
        for(let i = 0; i < cur.entities.length; i++){
            const id = cur.entities[i];
            const pi = prevIndex.get(id);
            let changed = pi === undefined || prev === null || prev.stride !== cur.stride;
            if (!changed && prev !== null && pi !== undefined) {
                const cOff = i * cur.stride;
                const pOff = pi * prev.stride;
                for(let k = 0; k < cur.stride; k++){
                    if (Object.is(cur.data[cOff + k], prev.data[pOff + k]) === false) {
                        changed = true;
                        break;
                    }
                }
            }
            if (changed) dirtyRows.push({
                id,
                offset: i * cur.stride
            });
        }
        if (dirtyRows.length === 0 && removed.length === 0 && prev !== null) continue;
        const nameBytes = TEXT_ENC.encode(cur.archetype);
        entries.push({
            nameBytes,
            stride: cur.stride,
            removed,
            dirtyRows,
            data: cur.data
        });
        totalBytes += 2 + nameBytes.length + 2 + 4 + 4 + removed.length * 4 + dirtyRows.length * (4 + cur.stride * 4);
    }
    const out = new Uint8Array(totalBytes);
    const view = new DataView(out.buffer);
    let pos = 0;
    view.setUint32(pos, DELTA_MAGIC, true);
    pos += 4;
    view.setUint16(pos, next.schemaVersion, true);
    pos += 2;
    view.setUint16(pos, base === null ? 1 : 0, true);
    pos += 2;
    view.setUint32(pos, next.tick, true);
    pos += 4;
    view.setUint32(pos, entries.length, true);
    pos += 4;
    for (const e of entries){
        view.setUint16(pos, e.nameBytes.length, true);
        pos += 2;
        out.set(e.nameBytes, pos);
        pos += e.nameBytes.length;
        view.setUint16(pos, e.stride, true);
        pos += 2;
        view.setUint32(pos, e.dirtyRows.length, true);
        pos += 4;
        view.setUint32(pos, e.removed.length, true);
        pos += 4;
        for (const id of e.removed){
            view.setUint32(pos, id, true);
            pos += 4;
        }
        for (const row of e.dirtyRows){
            view.setUint32(pos, row.id, true);
            pos += 4;
            for(let k = 0; k < e.stride; k++){
                view.setFloat32(pos, e.data[row.offset + k], true);
                pos += 4;
            }
        }
    }
    return out;
}
export function decodeDeltaSnapshot(base, bytes, opts = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 16) {
        throw rollbackError("bad_delta", "delta payload is truncated (< 16 bytes)", "Pass bytes produced by encodeDeltaSnapshot().");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 0;
    const magic = view.getUint32(pos, true);
    pos += 4;
    if (magic !== DELTA_MAGIC) {
        throw rollbackError("bad_delta_magic", `unexpected magic 0x${magic.toString(16)}`, "Ensure bytes were encoded with encodeDeltaSnapshot().");
    }
    const schemaVersion = view.getUint16(pos, true);
    pos += 2;
    const flags = view.getUint16(pos, true);
    pos += 2;
    const tick = view.getUint32(pos, true);
    pos += 4;
    const count = view.getUint32(pos, true);
    pos += 4;
    const isKeyframe = (flags & 1) !== 0;
    if (!isKeyframe && base === null) {
        throw rollbackError("missing_base", "cannot decode incremental delta without base state", "Apply a keyframe or pass the prior WorldDeltaState.");
    }
    const archMap = new Map();
    const strideMap = new Map();
    if (!isKeyframe && base) {
        for (const a of base.archetypes){
            strideMap.set(a.archetype, a.stride);
            const rows = new Map();
            for(let i = 0; i < a.entities.length; i++){
                const vals = [];
                for(let k = 0; k < a.stride; k++)vals.push(a.data[i * a.stride + k]);
                rows.set(a.entities[i], vals);
            }
            archMap.set(a.archetype, rows);
        }
    }
    for(let c = 0; c < count; c++){
        const nameLen = view.getUint16(pos, true);
        pos += 2;
        const name = TEXT_DEC.decode(bytes.subarray(pos, pos + nameLen));
        pos += nameLen;
        const stride = view.getUint16(pos, true);
        pos += 2;
        const dirtyCount = view.getUint32(pos, true);
        pos += 4;
        const removedCount = view.getUint32(pos, true);
        pos += 4;
        strideMap.set(name, stride);
        let rows = archMap.get(name);
        if (!rows) {
            rows = new Map();
            archMap.set(name, rows);
        }
        for(let r = 0; r < removedCount; r++){
            const id = view.getUint32(pos, true);
            pos += 4;
            rows.delete(id);
        }
        for(let d = 0; d < dirtyCount; d++){
            const id = view.getUint32(pos, true);
            pos += 4;
            const vals = new Array(stride);
            for(let k = 0; k < stride; k++){
                vals[k] = view.getFloat32(pos, true);
                pos += 4;
            }
            rows.set(id, vals);
        }
    }
    const archetypes = [];
    for (const [name, rows] of [
        ...archMap.entries()
    ].sort((a, b)=>a[0].localeCompare(b[0]))){
        const stride = strideMap.get(name) ?? 0;
        const ids = [
            ...rows.keys()
        ].sort((a, b)=>a - b);
        const data = new Float32Array(ids.length * stride);
        for(let i = 0; i < ids.length; i++){
            const vals = rows.get(ids[i]);
            for(let k = 0; k < stride; k++)data[i * stride + k] = vals[k];
        }
        archetypes.push({
            archetype: name,
            entities: ids,
            stride,
            data
        });
    }
    let state = {
        schemaVersion,
        tick,
        archetypes
    };
    if (opts.targetSchemaVersion !== undefined && state.schemaVersion !== opts.targetSchemaVersion) {
        if (!opts.migrate) {
            throw rollbackError("schema_version_mismatch", `snapshot schema v${state.schemaVersion} != expected v${opts.targetSchemaVersion}`, "Provide a `migrate(fromVersion, state)` hook to decodeDeltaSnapshot().");
        }
        state = opts.migrate(state.schemaVersion, state);
    }
    return state;
}
