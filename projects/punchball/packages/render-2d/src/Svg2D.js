// SVG path subset for 2D: M L C Q Z in absolute and relative forms, with implicit repeats. Curves reuse the Path2D
// flattening. Each subpath is filled by ear clipping, so concave shapes work; holes are not cut out (each subpath
// fills on its own).
// ponytail: ear clipping is O(n^2) per subpath. Fine for UI and icon paths, not for city-sized outlines.
import { cubicToPolyline,              } from "./Path2D.js?v=3850c8926f";

const TOKEN = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const ARITY                         = { M: 2, L: 2, C: 6, Q: 4, Z: 0 };

                             
                    
                  
 

                          
                     
                    
 

// Parses path data into subpaths: [{ points: [[x, y], ...], closed }]. Throws on unsupported commands or bad numbers.
export function parseSvgPath(d        )               {
  const tokens = d.match(TOKEN) || [];
  const subpaths               = [];
  let i = 0, cmd                = null, x = 0, y = 0, sx = 0, sy = 0, cur                    = null;
  const num = ()         => {
    const v = Number(tokens[i++]);
    if (!Number.isFinite(v)) throw new Error(`parseSvgPath: expected a number, got "${tokens[i - 1]}"`);
    return v;
  };
  const open = ()             => {
    if (!cur) { cur = { points: [[x, y]], closed: false }; subpaths.push(cur); }
    return cur;
  };
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) cmd = tokens[i++];
    else if (cmd === null) throw new Error(`parseSvgPath: path must start with a command, got "${tokens[i]}"`);
    const activeCmd         = cmd ;
    const upper = activeCmd.toUpperCase();
    if (!(upper in ARITY)) throw new Error(`parseSvgPath: unsupported command ${activeCmd}`);
    if (!subpaths.length && upper !== "M") throw new Error("parseSvgPath: path must start with M");
    const rel = activeCmd !== upper;
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (upper === "Z") {
      if (cur !== null) (cur              ).closed = true;
      x = sx; y = sy; cur = null;
      cmd = null; // Z takes no numbers, so a number after it needs a new command
      continue;
    }
    if (upper === "M") {
      x = num() + ox; y = num() + oy; sx = x; sy = y;
      cur = null; open();
      cmd = rel ? "l" : "L"; // extra pairs after M are line-tos
      continue;
    }
    if (upper === "L") {
      x = num() + ox; y = num() + oy;
      open().points.push([x, y]);
    } else {
      const v            = [];
      for (let k = 0; k < ARITY[upper]; k += 2) v.push([num() + ox, num() + oy]);
      let c1         , c2         , e         ;
      if (upper === "C") [c1, c2, e] = v;
      else { // Quadratic to cubic: each control point sits two thirds of the way to the quadratic control.
        const q = v[0], p0          = [x, y];
        e = v[1];
        c1 = [p0[0] + (2 / 3) * (q[0] - p0[0]), p0[1] + (2 / 3) * (q[1] - p0[1])];
        c2 = [e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1])];
      }
      const seg = cubicToPolyline([x, y], [[c1, c2, e]]);
      const pts = open().points;
      for (let k = 1; k < seg.length; k++) pts.push(seg[k]);
      [x, y] = e;
    }
  }
  return subpaths;
}

const cross = (o         , a         , b         )         => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function pointInTriangle(p         , a         , b         , c         )          {
  const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

// Ear clipping of one simple polygon. Returns index triples into pts. Orientation of pts does not matter.
export function triangulatePolygon(pts                    )           {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sign = area >= 0 ? 1 : -1;
  const idx = pts.map((_, i) => i);
  const out           = [];
  while (idx.length > 3) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (sign * cross(a, b, c) <= 0) continue; // reflex or flat corner, not an ear
      let inside = false;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (pointInTriangle(pts[j], a, b, c)) { inside = true; break; }
      }
      if (inside) continue;
      out.push(ia, ib, ic);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // self-intersecting or degenerate input: keep what was clipped
  }
  if (idx.length === 3 && sign * cross(pts[idx[0]], pts[idx[1]], pts[idx[2]]) > 0) out.push(idx[0], idx[1], idx[2]);
  return out;
}

// Fill triangles for a path string: { vertices: [x, y, ...], indices: [...] }, one block of indices per subpath.
export function tessellateSvgPath(d        )          {
  const vertices           = [], indices           = [];
  for (const sp of parseSvgPath(d)) {
    let pts = sp.points;
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1);
    if (pts.length < 3) continue;
    const base = vertices.length / 2;
    for (const [px, py] of pts) vertices.push(px, py);
    for (const j of triangulatePolygon(pts)) indices.push(base + j);
  }
  return { vertices, indices };
}

/**
 * Places a tessellated path in the world as a flat triangle list, [x, y] per vertex, three vertices per triangle. SVG y
 * points down and the 2D world's y up, so flipY (the default) mirrors the path about its origin before the offset.
 */
export function svgTriangleList(mesh         , { x = 0, y = 0, scale = 1, flipY = true }                                                              = {})               {
  const sy = flipY ? -scale : scale;
  const out = new Float32Array(mesh.indices.length * 2);
  mesh.indices.forEach((k, i) => {
    out[2 * i] = x + mesh.vertices[2 * k] * scale;
    out[2 * i + 1] = y + mesh.vertices[2 * k + 1] * sy;
  });
  return out;
}
