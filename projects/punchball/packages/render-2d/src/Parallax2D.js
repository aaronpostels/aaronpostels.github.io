// Parallax layer records for the 2D renderer. Pure data and math: a layer scrolls by the camera position times
// its scroll factor, and parallaxTiles turns the visible part of each layer into sprite rects for the caller to draw.
// ponytail: one texture per layer, tiled by repeating the rect. No rotation or per-layer tint.

                                
                  
                
                 
            
            
                  
                  
                 
                 
            
 

                                       
                  
                
                 
             
             
                   
                   
                  
                  
             
 

                                   
                  
            
            
            
            
            
 

export function createParallaxLayer({ texture, width, height, x = 0, y = 0, scrollX = 1, scrollY = 1, wrapX = true, wrapY = false, z = 0 }                      )                {
  if (!(width > 0) || !(height > 0)) throw new Error("createParallaxLayer: width and height must be positive");
  return { texture, width, height, x, y, scrollX, scrollY, wrapX, wrapY, z };
}

// Positive modulo, so wrapping works for negative camera positions.
const mod = (a        , n        )         => ((a % n) + n) % n;

// Screen-space start of the tiles along one axis. Wrapping layers start one tile before the view edge so the
// first tile always covers it; non-wrapping layers start at the layer origin and may cover less than the view.
function axisStarts(origin        , size        , viewSize        , wrap         )           {
  if (wrap) {
    const first = mod(origin, size) - size;
    const starts           = [];
    for (let p = first; p < viewSize; p += size) starts.push(p);
    return starts;
  }
  return origin < viewSize && origin + size > 0 ? [origin] : [];
}

// Layer origin on screen for a camera at (camX, camY) that shows a viewport of viewW by viewH from its top left.
export function parallaxOrigin(layer               , camX        , camY        )                           {
  return { x: layer.x - camX * layer.scrollX, y: layer.y - camY * layer.scrollY };
}

// Sprite rects covering the viewport for one layer: { texture, x, y, w, h, z }, in screen units.
export function parallaxTiles(layer               , camX        , camY        , viewW        , viewH        )                     {
  const o = parallaxOrigin(layer, camX, camY);
  const xs = axisStarts(o.x, layer.width, viewW, layer.wrapX);
  const ys = axisStarts(o.y, layer.height, viewH, layer.wrapY);
  const rects                     = [];
  for (const y of ys) for (const x of xs) rects.push({ texture: layer.texture, x, y, w: layer.width, h: layer.height, z: layer.z });
  return rects;
}

// All layers, back to front by z (stable on ties, so insertion order is kept).
export function parallaxFrame(layers                          , camX        , camY        , viewW        , viewH        )                     {
  return layers
    .map((layer, i) => ({ layer, i }))
    .sort((a, b) => a.layer.z - b.layer.z || a.i - b.i)
    .flatMap(({ layer }) => parallaxTiles(layer, camX, camY, viewW, viewH));
}
