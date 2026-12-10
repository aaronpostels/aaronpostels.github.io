export const RPC_HEADER_BYTES = 6;
const textEncoder = new TextEncoder();
export function rpcId(name) {
    let h = 0x811c9dc5;
    for (const b of textEncoder.encode(name)){
        h ^= b;
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
}
export class RpcRegistry {
    byId;
    byName;
    constructor(){
        this.byId = new Map();
        this.byName = new Map();
    }
    define(name, { version = 1, id = rpcId(name) } = {}) {
        if (!name) throw new Error("rpc name must not be empty");
        if (!Number.isInteger(version) || version < 1 || version > 0xffff) throw new Error("rpc version must be 1..65535");
        if (this.byName.has(name)) throw new Error(`rpc ${name} is already defined`);
        const other = this.byId.get(id);
        if (other) throw new Error(`rpc id ${id} for ${name} collides with ${other.name}`);
        const entry = {
            name,
            id,
            version,
            handler: null
        };
        this.byId.set(id, entry);
        this.byName.set(name, entry);
        return {
            name,
            id,
            version
        };
    }
    handle(name, fn) {
        const entry = this.require(name);
        entry.handler = fn;
    }
    encode(name, payload = new Uint8Array(0)) {
        const entry = this.require(name);
        const out = new Uint8Array(RPC_HEADER_BYTES + payload.byteLength);
        const view = new DataView(out.buffer);
        view.setUint32(0, entry.id, true);
        view.setUint16(4, entry.version, true);
        out.set(payload, RPC_HEADER_BYTES);
        return out;
    }
    dispatch(bytes) {
        if (bytes.byteLength < RPC_HEADER_BYTES) throw new Error("rpc packet is shorter than its header");
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const id = view.getUint32(0, true);
        const version = view.getUint16(4, true);
        const entry = this.byId.get(id);
        if (!entry) throw new Error(`unknown rpc id ${id}`);
        if (version > entry.version) throw new Error(`rpc ${entry.name} v${version} is newer than v${entry.version}`);
        if (!entry.handler) throw new Error(`rpc ${entry.name} has no handler`);
        return entry.handler(bytes.subarray(RPC_HEADER_BYTES), version);
    }
    require(name) {
        const entry = this.byName.get(name);
        if (!entry) throw new Error(`rpc ${name} is not defined`);
        return entry;
    }
}
