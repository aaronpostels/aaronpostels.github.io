// Turns a set of dirty instance slots into the minimal list of contiguous
// writes for a persistent GPU instance buffer.
//
// Transforms live in one buffer with stable slots, and only dirty ranges are
// written each frame. Adjacent dirty slots are merged so one frame costs one
// writeBuffer per run instead of one per slot. Pure function, no GPU access.

                               
                
                
 

                                 
                     
                     
 

const BITMAP_MIN_DENSITY = 16; // bitmap when list.length * 16 >= capacity

export function coalesceDirtySlots(slots                                      , capacity         )                 {
  const list                    = ArrayBuffer.isView(slots) || Array.isArray(slots)
    ? (slots                     )
    : Array.from(slots                    );
  let max = -1;
  for (let i = 0; i < list.length; i++) {
    const s = list[i] ;
    if (!Number.isInteger(s) || s < 0) {
      throw new RangeError(`slot must be a non-negative integer, got ${s}`);
    }
    if (s > max) max = s;
  }
  const n = capacity ?? max + 1;
  if (max >= n) throw new RangeError(`slot ${max} is past capacity ${n}`);
  if (list.length === 0) return [];
  if (list.length * BITMAP_MIN_DENSITY < n) return runsBySort(list);
  return runsByBitmap(list, n);
}

function runsBySort(list                   )                 {
  const unique = new Set        ();
  for (let i = 0; i < list.length; i++) unique.add(list[i] );
  const sorted = [...unique].sort((a, b) => a - b);
  const runs                 = [];
  for (const s of sorted) {
    const last = runs[runs.length - 1];
    if (last && s === last.start + last.count) last.count += 1;
    else runs.push({ start: s, count: 1 });
  }
  return runs;
}

function runsByBitmap(list                   , n        )                 {
  const marks = new Uint8Array(n);
  for (let i = 0; i < list.length; i++) marks[list[i] ] = 1;
  const runs                 = [];
  let open                      = null;
  for (let i = 0; i < n; i++) {
    if (marks[i]) {
      if (open) open.count += 1;
      else runs.push((open = { start: i, count: 1 }));
    } else {
      open = null;
    }
  }
  return runs;
}

// Converts coalesced slot runs into byte ranges for writeBuffer.
export function dirtyRangesToBytes(runs                         , strideBytes        )                   {
  return runs.map((r) => ({
    byteOffset: r.start * strideBytes,
    byteLength: r.count * strideBytes,
  }));
}

// Joins runs separated by at most maxGap clean slots. Writing a clean slot is harmless (the staging array holds every
// slot), and one larger write costs less than another writeBuffer call once the gap is small. Input sorted by start.
export function mergeSmallGaps(runs                , maxGap        )                 {
  if (runs.length < 2 || maxGap <= 0) return runs;
  const out                 = [{ ...runs[0]  }];
  for (let i = 1; i < runs.length; i++) {
    const last = out[out.length - 1] ;
    const cur = runs[i] ;
    const gap = cur.start - (last.start + last.count);
    if (gap <= maxGap) last.count = cur.start + cur.count - last.start;
    else out.push({ ...cur });
  }
  return out;
}
