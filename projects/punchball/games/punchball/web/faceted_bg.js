const WIDTH = 25.6;
const HEIGHT = 14.4;
const CENTER_X = -1.536;
const CENTER_Y = 0.288;
const FIXED_POINT_COUNT = 4;
function makeSeededRng(seed) {
    let x = seed >>> 0;
    let y = Math.imul(x, 1812433253) + 1 >>> 0;
    let z = Math.imul(y, 1812433253) + 2 >>> 0;
    let w = Math.imul(z, 1812433253) + 3 >>> 0;
    return ()=>{
        const t = (x ^ x << 11) >>> 0;
        x = y;
        y = z;
        z = w;
        w = (w ^ w >>> 19 ^ t ^ t >>> 8) >>> 0;
        return (w & 0x007fffff) / 0x00800000;
    };
}
function hash01(value) {
    let x = value >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x7feb352d) >>> 0;
    x ^= x >>> 15;
    x = Math.imul(x, 0x846ca68b) >>> 0;
    x ^= x >>> 16;
    return (x & 0x00ffffff) / 16777215;
}
function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}
function invLerp(a, b, v) {
    if (Math.abs(b - a) < 1e-6) return 0;
    return Math.max(0, Math.min(1, (v - a) / (b - a)));
}
function insideCircumcircle(p, a, b, c) {
    const ax = a.x - p.x, ay = a.y - p.y;
    const bx = b.x - p.x, by = b.y - p.y;
    const cx = c.x - p.x, cy = c.y - p.y;
    const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
    const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    return ccw < 0 ? det < 0 : det > 0;
}
function triangulate(source) {
    const all = source.slice();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of source){
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
    }
    const d = Math.max(maxX - minX, maxY - minY) * 10;
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    all.push({
        x: midX - d,
        y: midY - d,
        z: 0
    });
    all.push({
        x: midX,
        y: midY + d,
        z: 0
    });
    all.push({
        x: midX + d,
        y: midY - d,
        z: 0
    });
    const sa = all.length - 3, sb = all.length - 2, sc = all.length - 1;
    let triangles = [
        {
            a: sa,
            b: sb,
            c: sc
        }
    ];
    for(let p = 0; p < source.length; p++){
        const bad = [];
        for (const t of triangles){
            if (insideCircumcircle(all[p], all[t.a], all[t.b], all[t.c])) bad.push(t);
        }
        const boundary = [];
        const toggle = (u, v)=>{
            const a = Math.min(u, v), b = Math.max(u, v);
            const idx = boundary.findIndex((e)=>e[0] === a && e[1] === b);
            if (idx >= 0) boundary.splice(idx, 1);
            else boundary.push([
                a,
                b
            ]);
        };
        for (const t of bad){
            toggle(t.a, t.b);
            toggle(t.b, t.c);
            toggle(t.c, t.a);
        }
        triangles = triangles.filter((t)=>!bad.includes(t));
        for (const [ea, eb] of boundary)triangles.push({
            a: ea,
            b: eb,
            c: p
        });
    }
    return triangles.filter((t)=>t.a < source.length && t.b < source.length && t.c < source.length);
}
export const FACET_FLOATS_PER_VERTEX = 14;
export class FacetedBackground {
    basePoints = [];
    points = [];
    phases = [];
    topology;
    vertices;
    vertexCount;
    nextRefresh = -1;
    constructor(){
        const rand = makeSeededRng(881726);
        const range = (a, b)=>a + rand() * (b - a);
        const pad = 1.6;
        this.basePoints.push({
            x: -WIDTH * 0.5 - pad,
            y: HEIGHT * 0.5 + pad,
            z: 0
        }, {
            x: WIDTH * 0.5 + pad,
            y: HEIGHT * 0.5 + pad,
            z: 0
        }, {
            x: WIDTH * 0.5 + pad,
            y: -HEIGHT * 0.5 - pad,
            z: 0
        }, {
            x: -WIDTH * 0.5 - pad,
            y: -HEIGHT * 0.5 - pad,
            z: 0
        });
        for(let i = 0; i < FIXED_POINT_COUNT; i++)this.phases.push([
            0,
            0
        ]);
        const perimeterCount = 10;
        for(let i = 0; i < perimeterCount; i++){
            const angle = i / perimeterCount * Math.PI * 2 + rand() * 0.2;
            this.basePoints.push({
                x: Math.cos(angle) * WIDTH * 0.58,
                y: -Math.sin(angle) * HEIGHT * 0.58,
                z: range(-0.32, 0.32)
            });
            this.phases.push([
                rand() * 20,
                rand() * 20
            ]);
        }
        const minDist = HEIGHT * 0.24;
        const target = FIXED_POINT_COUNT + perimeterCount + 13;
        let attempts = 0;
        while(this.basePoints.length < target && attempts++ < 1000){
            const cx = range(-WIDTH * 0.42, WIDTH * 0.42);
            const cy = range(-HEIGHT * 0.42, HEIGHT * 0.42);
            const cz = range(-0.75, 0.75);
            let valid = true;
            for (const pt of this.basePoints){
                if (Math.hypot(cx - pt.x, cy - pt.y) < minDist) {
                    valid = false;
                    break;
                }
            }
            if (!valid) continue;
            this.basePoints.push({
                x: cx,
                y: cy,
                z: cz
            });
            this.phases.push([
                rand() * 20,
                rand() * 20
            ]);
        }
        for (const p of this.basePoints)this.points.push({
            ...p
        });
        this.topology = triangulate(this.basePoints);
        this.vertexCount = this.topology.length * 3;
        this.vertices = new Float32Array(this.vertexCount * FACET_FLOATS_PER_VERTEX);
        this.update(0, 11.2, 6.3, true);
    }
    update(timeSeconds, camHalfW, camHalfH, force = false) {
        if (!force && timeSeconds < this.nextRefresh) return false;
        this.nextRefresh = timeSeconds + 1 / 30;
        for(let i = 0; i < this.basePoints.length; i++){
            const bp = this.basePoints[i];
            const p = this.points[i];
            if (i < FIXED_POINT_COUNT) {
                p.x = bp.x;
                p.y = bp.y;
                p.z = bp.z;
                continue;
            }
            const [px, py] = this.phases[i];
            const amp = i < 14 ? 0.05 : 0.11;
            p.x = bp.x + Math.sin(timeSeconds * 1.1 + px) * amp + Math.sin(timeSeconds * 0.48 + py) * amp * 0.35;
            p.y = bp.y + Math.cos(timeSeconds * 0.91 + py) * amp + Math.sin(timeSeconds * 0.36 + px) * amp * 0.3;
            p.z = bp.z + Math.sin(timeSeconds * 0.6 + px + py) * amp * 0.45;
        }
        const scaleX = camHalfW * 2 / WIDTH;
        const scaleY = camHalfH * 2 / HEIGHT;
        this.rebuild(scaleX, scaleY);
        return true;
    }
    rebuild(scaleX, scaleY) {
        const lLen = Math.hypot(0.4, -0.35, 0.84);
        const lx = 0.4 / lLen, ly = -0.35 / lLen, lz = 0.84 / lLen;
        const faces = new Array(this.topology.length);
        for(let i = 0; i < this.topology.length; i++){
            const t = this.topology[i];
            const a = this.points[t.a], b = this.points[t.b], c = this.points[t.c];
            const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
            const acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
            let nx = aby * acz - abz * acy;
            let ny = abz * acx - abx * acz;
            let nz = abx * acy - aby * acx;
            const nLen = Math.hypot(nx, ny, nz) || 1;
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;
            if (nz < 0) {
                nx = -nx;
                ny = -ny;
                nz = -nz;
            }
            const mx = (a.x + b.x + c.x) / 3;
            const my = (a.y + b.y + c.y) / 3;
            const dist = Math.hypot((mx - CENTER_X) / (WIDTH * 0.55), (my - CENTER_Y) / (HEIGHT * 0.55));
            const centerBias = Math.max(0, 1 - dist) * 0.15;
            const diffuse = Math.max(0, nx * lx + ny * ly + nz * lz);
            const offset = ((i * 17 + 5) % 11 / 10 - 0.5) * 0.18;
            const luminance = 0.185 + diffuse * 0.38 + offset + centerBias;
            const angle = hash01(i * 41 + 17) * Math.PI * 2;
            let gx = nx * 0.6 + Math.cos(angle) * 0.4;
            let gy = ny * 0.6 + Math.sin(angle) * 0.4;
            const gLen = Math.hypot(gx, gy);
            if (gLen < 0.032) {
                gx = 1;
                gy = 0;
            } else {
                gx /= gLen;
                gy /= gLen;
            }
            faces[i] = {
                nx,
                ny,
                nz,
                luminance,
                gx,
                gy
            };
        }
        const edges = new Map();
        const addEdge = (u, v, tri, comp)=>{
            const lo = Math.min(u, v), hi = Math.max(u, v);
            const key = lo * 1024 + hi;
            let list = edges.get(key);
            if (!list) {
                list = [];
                edges.set(key, list);
            }
            list.push({
                triangle: tri,
                component: comp
            });
        };
        for(let i = 0; i < this.topology.length; i++){
            const t = this.topology[i];
            addEdge(t.a, t.b, i, 2);
            addEdge(t.b, t.c, i, 0);
            addEdge(t.c, t.a, i, 1);
        }
        const edgeMasks = new Float32Array(this.topology.length * 9);
        for (const refs of edges.values()){
            let contrast;
            let average;
            if (refs.length > 1) {
                const fa = faces[refs[0].triangle];
                const fb = faces[refs[1].triangle];
                const dotN = fa.nx * fb.nx + fa.ny * fb.ny + fa.nz * fb.nz;
                contrast = Math.abs(fa.luminance - fb.luminance) * 2.35 + Math.max(0, 1 - dotN) * 0.49;
                average = (fa.luminance + fb.luminance) * 0.5;
            } else {
                contrast = 0.115;
                average = faces[refs[0].triangle].luminance;
            }
            const score = contrast * 0.59 + Math.max(0, 0.38 - average) * 0.195;
            if (score < 0.012) continue;
            const vis = smoothstep(0, 1, invLerp(0.012, 0.065, score));
            const intensity = Math.min(0.052, (score * 0.5 + 0.038) * 0.32) * vis;
            for (const ref of refs){
                const startCorner = ref.component === 2 ? 0 : ref.component === 0 ? 1 : 2;
                const endCorner = ref.component === 2 ? 1 : ref.component === 0 ? 2 : 0;
                const startVar = 0.65 + hash01(ref.triangle * 97 + ref.component * 23 + 11) * 0.35;
                const endVar = 0.35 + hash01(ref.triangle * 61 + ref.component * 47 + 29) * 0.65;
                edgeMasks[ref.triangle * 9 + startCorner * 3 + ref.component] = intensity * startVar;
                edgeMasks[ref.triangle * 9 + endCorner * 3 + ref.component] = intensity * endVar;
            }
        }
        const out = this.vertices;
        for(let fi = 0; fi < this.topology.length; fi++){
            const t = this.topology[fi];
            const f = faces[fi];
            const src = [
                this.points[t.a],
                this.points[t.b],
                this.points[t.c]
            ];
            let minP = Infinity, maxP = -Infinity;
            for (const v of src){
                const pr = v.x * f.gx + v.y * f.gy;
                if (pr < minP) minP = pr;
                if (pr > maxP) maxP = pr;
            }
            for(let c = 0; c < 3; c++){
                const v = src[c];
                const blend = invLerp(minP, maxP, v.x * f.gx + v.y * f.gy);
                const lum = Math.max(0, Math.min(1, f.luminance - 0.05 + blend * 0.1));
                const r = Math.round(3 + Math.pow(lum, 1.28) * 18) / 255;
                const g = Math.round(7 + Math.pow(lum, 1.1) * 35) / 255;
                const b = Math.round(18 + Math.pow(lum, 0.86) * 64) / 255;
                const o = (fi * 3 + c) * FACET_FLOATS_PER_VERTEX;
                out[o + 0] = v.x * scaleX;
                out[o + 1] = v.y * scaleY;
                out[o + 2] = r;
                out[o + 3] = g;
                out[o + 4] = b;
                out[o + 5] = 1;
                out[o + 6] = v.x / WIDTH + 0.5;
                out[o + 7] = v.y / HEIGHT + 0.5;
                out[o + 8] = c === 0 ? 1 : 0;
                out[o + 9] = c === 1 ? 1 : 0;
                out[o + 10] = c === 2 ? 1 : 0;
                const mo = fi * 9 + c * 3;
                out[o + 11] = edgeMasks[mo];
                out[o + 12] = edgeMasks[mo + 1];
                out[o + 13] = edgeMasks[mo + 2];
            }
        }
    }
}
