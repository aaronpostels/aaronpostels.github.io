import { THEME, lerpColor } from '../src/theme.js';
const TARGET_FRAME_WIDTH = 21.94;
const TARGET_FRAME_HEIGHT = 11.86;
const SCORE_Y_OFFSET = 0.012;
const IDENTITY = {
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: 0,
    f: 0
};
function mulMat(m, n) {
    return {
        a: m.a * n.a + m.c * n.b,
        b: m.b * n.a + m.d * n.b,
        c: m.a * n.c + m.c * n.d,
        d: m.b * n.c + m.d * n.d,
        e: m.a * n.e + m.c * n.f + m.e,
        f: m.b * n.e + m.d * n.f + m.f
    };
}
function applyMat(m, p) {
    return {
        x: m.a * p.x + m.c * p.y + m.e,
        y: m.b * p.x + m.d * p.y + m.f
    };
}
function parseTransform(str) {
    let result = IDENTITY;
    const re = /(matrix|translate|scale)\(([^)]+)\)/g;
    let m;
    while((m = re.exec(str)) !== null){
        const type = m[1];
        const parts = m[2].split(/[,\s]+/).filter(Boolean).map(Number);
        if (type === 'matrix' && parts.length >= 6) {
            result = mulMat(result, {
                a: parts[0],
                b: parts[1],
                c: parts[2],
                d: parts[3],
                e: parts[4],
                f: parts[5]
            });
        } else if (type === 'translate' && parts.length >= 1) {
            result = mulMat(result, {
                a: 1,
                b: 0,
                c: 0,
                d: 1,
                e: parts[0],
                f: parts[1] ?? 0
            });
        }
    }
    return result;
}
function parsePathPoints(d) {
    const nums = d.match(/[-+]?[0-9]*\.?[0-9]+(?:[eE][-+]?[0-9]+)?/g);
    if (!nums) return [];
    const pts = [];
    for(let i = 0; i + 1 < nums.length; i += 2){
        pts.push({
            x: Number(nums[i]),
            y: Number(nums[i + 1])
        });
    }
    if (pts.length > 3) {
        const first = pts[0], last = pts[pts.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) < 0.001) pts.pop();
    }
    return pts;
}
function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}
function evaluateWorldColor(worldX) {
    const halfW = TARGET_FRAME_WIDTH * 0.5;
    const t = Math.max(0, Math.min(1, (worldX + halfW) / TARGET_FRAME_WIDTH));
    if (t < 0.36) return lerpColor(THEME.cyanAccent, THEME.centerNeutral, smoothstep(0.05, 0.36, t));
    if (t > 0.64) return lerpColor(THEME.centerNeutral, THEME.redAccent, smoothstep(0.64, 0.95, t));
    return [
        ...THEME.centerNeutral
    ];
}
function getColorForId(id) {
    const clean = id.replace(/[\s_]/g, '').toLowerCase();
    if (clean.includes('leftdiamond') || clean.includes('leftmarker')) return THEME.cyanAccent;
    if (clean.includes('rightdiamond') || clean.includes('rightmarker')) return THEME.redAccent;
    if (clean.includes('centerdiamond') || clean.includes('centermarker')) return THEME.neutralAccent;
    if (clean.includes('left') && clean.includes('score')) return THEME.cyanAccent;
    if ((clean.includes('right') || clean.includes('rlght')) && clean.includes('score')) return THEME.redAccent;
    return THEME.translucentScore;
}
export function buildHudBorderFromSvg(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const elements = [];
    const extractRawPoints = (el)=>{
        const pathEl = el.tagName === 'path' ? el : el.querySelector('path');
        if (pathEl) {
            const d = pathEl.getAttribute('d');
            if (d) return parsePathPoints(d);
        }
        const rectEl = el.tagName === 'rect' ? el : el.querySelector('rect');
        if (rectEl) {
            const x = Number(rectEl.getAttribute('x') ?? '0');
            const y = Number(rectEl.getAttribute('y') ?? '0');
            const w = Number(rectEl.getAttribute('width') ?? '0');
            const h = Number(rectEl.getAttribute('height') ?? '0');
            return [
                {
                    x,
                    y
                },
                {
                    x: x + w,
                    y
                },
                {
                    x: x + w,
                    y: y + h
                },
                {
                    x,
                    y: y + h
                }
            ];
        }
        return [];
    };
    const collect = (parent, mat)=>{
        for (const child of Array.from(parent.children)){
            const tfAttr = child.getAttribute('transform');
            const nextMat = tfAttr ? mulMat(mat, parseTransform(tfAttr)) : mat;
            const id = child.getAttribute('id');
            if (id) {
                const raw = extractRawPoints(child);
                if (raw.length > 0) {
                    elements.push({
                        id,
                        pts: raw.map((p)=>applyMat(nextMat, p))
                    });
                    continue;
                }
            }
            if (child.children.length > 0) collect(child, nextMat);
        }
    };
    collect(doc.documentElement, IDENTITY);
    let centerSvgX = 720.284;
    let centerSvgY = 411.0;
    let svgFrameW = 1335.842;
    let svgFrameH = 726.001;
    const svgToWorld = (p)=>({
            x: (p.x - centerSvgX) / svgFrameW * TARGET_FRAME_WIDTH,
            y: (centerSvgY - p.y) / svgFrameH * TARGET_FRAME_HEIGHT
        });
    const verts = [];
    const pushV = (x, y, c)=>{
        verts.push(x, y, c[0], c[1], c[2], c[3]);
    };
    let notchX = 2.49;
    const halfW = TARGET_FRAME_WIDTH * 0.5;
    const halfH = TARGET_FRAME_HEIGHT * 0.5;
    const borderEl = elements.find((e)=>e.id.replace(/[\s_]/g, '').toLowerCase() === 'border');
    if (borderEl && borderEl.pts.length >= 12) {
        const p = borderEl.pts;
        const mid = (a, b)=>({
                x: (a.x + b.x) * 0.5,
                y: (a.y + b.y) * 0.5
            });
        const cTopRight = mid(p[2], p[11]);
        const cBotRight = mid(p[3], p[10]);
        const cBotLeft = mid(p[4], p[9]);
        const cTopLeft = mid(p[5], p[8]);
        const cNotchLeft = mid(p[6], p[7]);
        const cNotchRight = mid(p[1], p[0]);
        const leftX = (cTopLeft.x + cBotLeft.x) * 0.5;
        const rightX = (cTopRight.x + cBotRight.x) * 0.5;
        const topY = (cTopLeft.y + cTopRight.y) * 0.5;
        const botY = (cBotLeft.y + cBotRight.y) * 0.5;
        centerSvgX = (leftX + rightX) * 0.5;
        centerSvgY = (topY + botY) * 0.5;
        svgFrameW = Math.max(1, rightX - leftX);
        svgFrameH = Math.max(1, botY - topY);
        const wNotchL = svgToWorld(cNotchLeft);
        const wTopL = svgToWorld(cTopLeft);
        const wBotL = svgToWorld(cBotLeft);
        const wBotR = svgToWorld(cBotRight);
        const wTopR = svgToWorld(cTopRight);
        const wNotchR = svgToWorld(cNotchRight);
        const wBotCenter = {
            x: 0,
            y: wBotL.y
        };
        notchX = wNotchR.x;
        const addStrip = (pts, width)=>{
            const hw = width * 0.5;
            const vPos = [];
            const vCol = [];
            for(let i = 0; i < pts.length; i++){
                const cur = pts[i];
                let nx, ny;
                if (i === 0) {
                    const dx = pts[1].x - cur.x, dy = pts[1].y - cur.y;
                    const len = Math.hypot(dx, dy) || 1;
                    nx = -dy / len;
                    ny = dx / len;
                } else if (i === pts.length - 1) {
                    const dx = cur.x - pts[i - 1].x, dy = cur.y - pts[i - 1].y;
                    const len = Math.hypot(dx, dy) || 1;
                    nx = -dy / len;
                    ny = dx / len;
                } else {
                    const d1x = cur.x - pts[i - 1].x, d1y = cur.y - pts[i - 1].y;
                    const l1 = Math.hypot(d1x, d1y) || 1;
                    const d2x = pts[i + 1].x - cur.x, d2y = pts[i + 1].y - cur.y;
                    const l2 = Math.hypot(d2x, d2y) || 1;
                    const n1x = -d1y / l1, n1y = d1x / l1;
                    const n2x = -d2y / l2, n2y = d2x / l2;
                    let mx = n1x + n2x, my = n1y + n2y;
                    const ml = Math.hypot(mx, my) || 1;
                    mx /= ml;
                    my /= ml;
                    const dot = mx * n1x + my * n1y;
                    const miterLen = Math.max(0.7, Math.min(1.42, Math.abs(dot) > 0.05 ? 1 / dot : 1));
                    nx = mx * miterLen;
                    ny = my * miterLen;
                }
                vPos.push({
                    x: cur.x + nx * hw,
                    y: cur.y + ny * hw
                });
                vPos.push({
                    x: cur.x - nx * hw,
                    y: cur.y - ny * hw
                });
                const col = evaluateWorldColor(cur.x);
                vCol.push(col, col);
            }
            for(let i = 0; i < pts.length - 1; i++){
                const i0 = i * 2, i1 = i * 2 + 1, i2 = (i + 1) * 2, i3 = (i + 1) * 2 + 1;
                pushV(vPos[i0].x, vPos[i0].y, vCol[i0]);
                pushV(vPos[i2].x, vPos[i2].y, vCol[i2]);
                pushV(vPos[i1].x, vPos[i1].y, vCol[i1]);
                pushV(vPos[i1].x, vPos[i1].y, vCol[i1]);
                pushV(vPos[i2].x, vPos[i2].y, vCol[i2]);
                pushV(vPos[i3].x, vPos[i3].y, vCol[i3]);
            }
        };
        addStrip([
            wNotchL,
            wTopL,
            wBotL,
            wBotCenter
        ], 0.065);
        addStrip([
            wNotchR,
            wTopR,
            wBotR,
            wBotCenter
        ], 0.065);
    }
    const scoreMarkGlows = [];
    for (const elem of elements){
        const cleanId = elem.id.replace(/[\s_]/g, '').toLowerCase();
        if (cleanId === 'border' || elem.pts.length < 3) continue;
        const yOff = cleanId.includes('score') ? SCORE_Y_OFFSET : 0;
        const worldPts = elem.pts.map((pt)=>{
            const w = svgToWorld(pt);
            return {
                x: w.x,
                y: w.y + yOff
            };
        });
        const color = getColorForId(elem.id);
        const isTeamScoreMark = (cleanId.includes('left') || cleanId.includes('right') || cleanId.includes('rlght')) && cleanId.includes('score') && cleanId.includes('mark');
        if (isTeamScoreMark && worldPts.length >= 4) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for(let i = 0; i < 4; i++){
                const wp = worldPts[i];
                if (wp.x < minX) minX = wp.x;
                if (wp.x > maxX) maxX = wp.x;
                if (wp.y < minY) minY = wp.y;
                if (wp.y > maxY) maxY = wp.y;
            }
            const pad = 0.55;
            const x0 = minX - pad, x1 = maxX + pad, y0 = minY - pad, y1 = maxY + pad;
            scoreMarkGlows.push({
                quadVerts: new Float32Array([
                    x0,
                    y0,
                    x1,
                    y1,
                    x1,
                    y0,
                    x0,
                    y0,
                    x0,
                    y1,
                    x1,
                    y1
                ]),
                color,
                v0: worldPts[0],
                v1: worldPts[1],
                v2: worldPts[2],
                v3: worldPts[3]
            });
        }
        for(let i = 1; i < worldPts.length - 1; i++){
            pushV(worldPts[0].x, worldPts[0].y, color);
            pushV(worldPts[i].x, worldPts[i].y, color);
            pushV(worldPts[i + 1].x, worldPts[i + 1].y, color);
        }
    }
    const pad = 1.4;
    const qw = halfW + pad;
    const qh = halfH + pad;
    const borderGlowQuad = new Float32Array([
        -qw,
        -qh,
        qw,
        qh,
        qw,
        -qh,
        -qw,
        -qh,
        -qw,
        qh,
        qw,
        qh
    ]);
    return {
        polyVerts: new Float32Array(verts),
        polyVertexCount: verts.length / 6,
        borderGlowQuad,
        halfWidth: halfW,
        halfHeight: halfH,
        notchX,
        scoreMarkGlows
    };
}
