export function computeLetterboxViewport(canvasW, canvasH, fixedAspect) {
    const w = Math.max(0, canvasW);
    const h = Math.max(0, canvasH);
    if (w === 0 || h === 0 || fixedAspect === undefined || !(fixedAspect > 0)) {
        return {
            x: 0,
            y: 0,
            width: w,
            height: h
        };
    }
    const aspect = w / h;
    if (aspect < fixedAspect) {
        const lh = w / fixedAspect;
        return {
            x: 0,
            y: (h - lh) * 0.5,
            width: w,
            height: lh
        };
    }
    const lw = h * fixedAspect;
    return {
        x: (w - lw) * 0.5,
        y: 0,
        width: lw,
        height: h
    };
}
export function packCamera2DUniform(cam, viewportW, viewportH, out = new Float32Array(8)) {
    const rot = cam.rotation ?? 0;
    out[0] = cam.x;
    out[1] = cam.y;
    out[2] = cam.zoom;
    out[3] = rot;
    out[4] = viewportW;
    out[5] = viewportH;
    out[6] = Math.cos(rot);
    out[7] = Math.sin(rot);
    return out;
}
export function createCamera2D({ x = 0, y = 0, viewW, viewH, damping = 8, deadW = 0, deadH = 0 }) {
    if (!(viewW > 0) || !(viewH > 0)) throw new Error("createCamera2D: viewW and viewH must be positive");
    return {
        x,
        y,
        viewW,
        viewH,
        damping,
        deadW,
        deadH
    };
}
function axisGoal(centre, target, half) {
    if (target > centre + half) return target - half;
    if (target < centre - half) return target + half;
    return centre;
}
export function followCamera2D(cam, target, dt) {
    const gx = axisGoal(cam.x, target.x, cam.deadW / 2);
    const gy = axisGoal(cam.y, target.y, cam.deadH / 2);
    const k = cam.damping > 0 ? 1 - Math.exp(-cam.damping * dt) : 1;
    cam.x += (gx - cam.x) * k;
    cam.y += (gy - cam.y) * k;
    return cam;
}
export function cameraBounds(cam) {
    return {
        left: cam.x - cam.viewW / 2,
        top: cam.y - cam.viewH / 2,
        right: cam.x + cam.viewW / 2,
        bottom: cam.y + cam.viewH / 2
    };
}
export function clampCamera2D(x, y, halfW, halfH, bounds) {
    const clampAxis = (c, half, lo, hi)=>hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(Math.max(c, lo + half), hi - half);
    return {
        x: clampAxis(x, halfW, bounds.left, bounds.right),
        y: clampAxis(y, halfH, bounds.top, bounds.bottom)
    };
}
