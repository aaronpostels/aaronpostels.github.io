export function createParallaxLayer({ texture, width, height, x = 0, y = 0, scrollX = 1, scrollY = 1, wrapX = true, wrapY = false, z = 0 }) {
    if (!(width > 0) || !(height > 0)) throw new Error("createParallaxLayer: width and height must be positive");
    return {
        texture,
        width,
        height,
        x,
        y,
        scrollX,
        scrollY,
        wrapX,
        wrapY,
        z
    };
}
const mod = (a, n)=>(a % n + n) % n;
function axisStarts(origin, size, viewSize, wrap) {
    if (wrap) {
        const first = mod(origin, size) - size;
        const starts = [];
        for(let p = first; p < viewSize; p += size)starts.push(p);
        return starts;
    }
    return origin < viewSize && origin + size > 0 ? [
        origin
    ] : [];
}
export function parallaxOrigin(layer, camX, camY) {
    return {
        x: layer.x - camX * layer.scrollX,
        y: layer.y - camY * layer.scrollY
    };
}
export function parallaxTiles(layer, camX, camY, viewW, viewH) {
    const o = parallaxOrigin(layer, camX, camY);
    const xs = axisStarts(o.x, layer.width, viewW, layer.wrapX);
    const ys = axisStarts(o.y, layer.height, viewH, layer.wrapY);
    const rects = [];
    for (const y of ys)for (const x of xs)rects.push({
        texture: layer.texture,
        x,
        y,
        w: layer.width,
        h: layer.height,
        z: layer.z
    });
    return rects;
}
export function parallaxFrame(layers, camX, camY, viewW, viewH) {
    return layers.map((layer, i)=>({
            layer,
            i
        })).sort((a, b)=>a.layer.z - b.layer.z || a.i - b.i).flatMap(({ layer })=>parallaxTiles(layer, camX, camY, viewW, viewH));
}
