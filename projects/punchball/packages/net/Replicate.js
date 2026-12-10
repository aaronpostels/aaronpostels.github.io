// Replicates component columns from dirty slots. The sender packs only the slots that changed, as contiguous runs,
// using coalesceDirtySlots (the same run merging the GPU instance writes use). The receiver copies the runs into its
// own column of the same layout. Values are little-endian float32, one column = `stride` floats per slot.
// Packet: u32 section count, then per section: u16 name length, name (UTF-8), u32 stride, u32 run count,
// then per run: u32 start slot, u32 slot count, and count*stride float32 values.
import { coalesceDirtySlots } from "../runtime/DirtyRanges.js?v=d52a89891c";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

                                
                     
                 
 

/**
 * @param {Record<string, {data: Float32Array, stride: number}>} columns the sender's columns by name
 * @param {Record<string, Iterable<number>>} dirty dirty slots per column name; a column with no entry sends nothing
 * @returns {Uint8Array}
 */
export function packReplica(columns                               , dirty                                  )             {
  const sections                                                                                   = [];
  for (const name of Object.keys(dirty)) {
    const col = columns[name];
    if (!col) throw new Error(`no column ${name} to replicate`);
    const slots = [...dirty[name]];
    const capacity = col.data.length / col.stride;
    const runs = coalesceDirtySlots(slots, capacity);
    if (runs.length === 0) continue;
    sections.push({ name, col, runs });
  }
  let size = 4;
  for (const s of sections) {
    size += 2 + encoder.encode(s.name).byteLength + 8;
    for (const r of s.runs) size += 8 + r.count * s.col.stride * 4;
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  view.setUint32(at, sections.length, true); at += 4;
  for (const s of sections) {
    const nameBytes = encoder.encode(s.name);
    view.setUint16(at, nameBytes.byteLength, true); at += 2;
    out.set(nameBytes, at); at += nameBytes.byteLength;
    view.setUint32(at, s.col.stride, true); at += 4;
    view.setUint32(at, s.runs.length, true); at += 4;
    for (const r of s.runs) {
      view.setUint32(at, r.start, true); at += 4;
      view.setUint32(at, r.count, true); at += 4;
      const floats = r.count * s.col.stride;
      const src = s.col.data.subarray(r.start * s.col.stride, r.start * s.col.stride + floats);
      for (let i = 0; i < floats; i++) {
        view.setFloat32(at, src[i], true);
        at += 4;
      }
    }
  }
  return out;
}

/**
 * Copy a replica packet into the receiver's columns. Throws, and writes nothing, if a section names an unknown
 * column, a stride does not match, or a run falls outside the column.
 * @param {Uint8Array} bytes
 * @param {Record<string, {data: Float32Array, stride: number}>} columns
 * @returns {number} number of slots written
 */
export function applyReplica(bytes            , columns                               )         {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sections                                                                                             = [];
  let at = 0;
  const need = (n        )       => { if (at + n > bytes.byteLength) throw new Error("replica packet is truncated"); };
  need(4);
  const count = view.getUint32(at, true); at += 4;
  // First pass parses and checks everything, so a bad packet leaves the columns untouched.
  for (let s = 0; s < count; s++) {
    need(2);
    const nameLen = view.getUint16(at, true); at += 2;
    need(nameLen + 8);
    const name = decoder.decode(bytes.subarray(at, at + nameLen)); at += nameLen;
    const stride = view.getUint32(at, true); at += 4;
    const runCount = view.getUint32(at, true); at += 4;
    const col = columns[name];
    if (!col) throw new Error(`replica names unknown column ${name}`);
    if (col.stride !== stride) throw new Error(`column ${name} stride is ${col.stride}, packet has ${stride}`);
    const capacity = col.data.length / col.stride;
    const runs                                             = [];
    for (let r = 0; r < runCount; r++) {
      need(8);
      const start = view.getUint32(at, true); at += 4;
      const n = view.getUint32(at, true); at += 4;
      if (start + n > capacity) throw new Error(`run ${start}+${n} is past column ${name} capacity ${capacity}`);
      need(n * stride * 4);
      runs.push({ start, n, at });
      at += n * stride * 4;
    }
    sections.push({ col, stride, runs });
  }
  let written = 0;
  for (const { col, stride, runs } of sections) {
    for (const { start, n, at: from } of runs) {
      const dst = start * stride;
      for (let i = 0; i < n * stride; i++) col.data[dst + i] = view.getFloat32(from + i * 4, true);
      written += n;
    }
  }
  return written;
}
