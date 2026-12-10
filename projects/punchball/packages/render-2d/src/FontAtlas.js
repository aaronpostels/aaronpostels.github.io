                                                      
// SDF and MSDF glyph atlases for the 2D text pipeline: rasterise the 96 printable ASCII glyphs on a canvas, then turn the
// supersampled coverage into signed distance fields. CPU only, so the layout math and the EDT can be tested in Node.

// Supersampling factor of the SDF atlas, and the font it is rasterised with. Shared by the glyph measurement and the atlas.
export const SDF_SS = 4;
export const SDF_ATLAS_SIZE = 1024;
export const DEFAULT_SDF_FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol'";

const registeredFonts = new Map                ();
const loadedFonts = new Map                         ();

                        
                                
 

                                   
       
                   
                                                   
                                      
                  
 

                           
                                   
 

                          
                                     
                                         
                          
 

function formatFontFamily(family        )         {
  const registered = registeredFonts.get(family);
  if (registered !== undefined) return registered;
  const trimmed = family.trim();
  if (!trimmed) return DEFAULT_SDF_FONT_STACK;
  if (trimmed.includes(",") || trimmed.includes("'") || trimmed.includes('"') || !/\s/.test(trimmed)) {
    return trimmed;
  }
  return `"${trimmed}"`;
}

/**
 * Registers a named font family stack so `sdfFont(sizePx, name)` and `buildSdfAtlas({ fontFamily: name })` resolve it.
 */
export function registerFontFamily(name        , stack        )       {
  const key = name.trim();
  const value = stack.trim();
  if (!key) throw new Error("registerFontFamily: name must be non-empty");
  if (!value) throw new Error("registerFontFamily: stack must be non-empty");
  registeredFonts.set(key, value);
}

/**
 * Returns the names of all registered custom font families.
 */
export function getRegisteredFonts()                    {
  return Array.from(registeredFonts.keys());
}

/**
 * Loads a custom `.ttf`/`.otf`/`.woff2` font via `FontFace` and registers it with `document.fonts` (or worker `self.fonts`).
 * Caches by family and descriptors to avoid duplicate loads.
 */
export function loadCustomFont(
  family        ,
  source                                        ,
  descriptors                      ,
)                  {
  const keyName = family.trim();
  if (!keyName) {
    return Promise.reject(new Error("loadCustomFont: family must be non-empty"));
  }
  const cacheKey = `${keyName}|${descriptors?.weight ?? ""}|${descriptors?.style ?? ""}|${descriptors?.stretch ?? ""}`;
  const cached = loadedFonts.get(cacheKey);
  if (cached) return cached;

  const host = globalThis                             ;
  const FontFaceCtor = host.FontFace;
  const fontSet = host.document?.fonts ?? host.fonts;
  if (!FontFaceCtor || !fontSet) {
    return Promise.reject(new Error("loadCustomFont: browser FontFace and FontFaceSet (document.fonts or self.fonts) are not available in this environment"));
  }

  const resolvedSource = typeof source === "string" && !/^(url|local)\s*\(/i.test(source.trim())
    ? `url(${source})`
    : source;

  const pending = (async ()                  => {
    const face = new FontFaceCtor(keyName, resolvedSource, descriptors);
    const loaded = await face.load();
    fontSet.add(loaded);
    if (!registeredFonts.has(keyName)) {
      registeredFonts.set(keyName, formatFontFamily(keyName));
    }
    return keyName;
  })();

  loadedFonts.set(cacheKey, pending);
  pending.catch(() => {
    if (loadedFonts.get(cacheKey) === pending) {
      loadedFonts.delete(cacheKey);
    }
  });
  return pending;
}

export const sdfFont = (sizePx         = 76 * SDF_SS, family         , weight = "bold")         =>
  `${weight} ${sizePx}px ${family ? formatFontFamily(family) : DEFAULT_SDF_FONT_STACK}`;

const INF = 1e20;

/**
 * One-dimensional squared Euclidean distance transform (Felzenszwalb and Huttenlocher), in place on f.
 */
export function edt1d(f              , v            , z              , n        , INF_VAL = 1e20)       {
  let k = 0; v[0] = 0; z[0] = -INF_VAL; z[1] = INF_VAL;
  for (let q = 1; q < n; q++) {
    let s        ;
    do {
      const r = v[k];
      s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r);
      if (s <= z[k]) k--; else break;
    } while (k >= 0);
    k++; v[k] = q; z[k] = s; z[k + 1] = INF_VAL;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    f[q] = f[r] + (q - r) * (q - r);
  }
}

// Exact distance transform of a w by h grid in place: holds squared seed distances on entry, plain distances on exit.
function edt2d(g              , w        , h        )       {
  const n = Math.max(w, h);
  const f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    edt1d(f, v, z, h, INF);
    for (let y = 0; y < h; y++) g[y * w + x] = f[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    edt1d(f, v, z, w, INF);
    for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(f[x]);
  }
}

// Distance in pixels from every pixel to the nearest seed (a nonzero seed entry).
function distanceFrom(seed            , w        , h        )               {
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = seed[i] ? 0 : INF;
  edt2d(g, w, h);
  return g;
}

/**
 * Gives each boundary pixel two of the three MSDF channels, picked by its outward normal sector (120 degrees each).
 * Each edge then reaches two channels, so the median of the three is the exact distance at every pixel centre.
 * Ceiling: a raster stand-in for edge colouring on outlines. A corner whose two edges share one sector is not split.
 */
function edgeColours(inside            , w        , h        )             {
  const colour = new Uint8Array(w * h);
  const TAU = Math.PI * 2;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = inside[i];
      if (inside[i - 1] === m && inside[i + 1] === m && inside[i - w] === m && inside[i + w] === m) continue;
      const gx = (inside[i - w + 1] + 2 * inside[i + 1] + inside[i + w + 1]) - (inside[i - w - 1] + 2 * inside[i - 1] + inside[i + w - 1]);
      const gy = (inside[i + w - 1] + 2 * inside[i + w] + inside[i + w + 1]) - (inside[i - w - 1] + 2 * inside[i - w] + inside[i - w + 1]);
      // The gradient of the inside mask points inward, so the outward normal is its negation.
      const s = Math.floor(((Math.atan2(-gy, -gx) + TAU) % TAU) / (TAU / 3)) % 3;
      colour[i] = (1 << s) | (1 << ((s + 1) % 3));
    }
  }
  return colour;
}

/**
 * Signed distance in pixels from a coverage mask. Inside is positive. The plain SDF has one channel seeded by every
 * pixel. The MSDF has three channels seeded by the boundary pixels in their edge colours.
 */
export function coverageToChannels(alpha            , w        , h        , msdf = false)               {
  const n = w * h;
  const inside = new Uint8Array(n);
  for (let i = 0; i < n; i++) inside[i] = alpha[i] > 127 ? 1 : 0;
  const channels = msdf ? 3 : 1;
  const colour = msdf ? edgeColours(inside, w, h) : new Uint8Array(n).fill(1);
  const out = new Float32Array(channels * n);
  const seedIn = new Uint8Array(n), seedOut = new Uint8Array(n);
  for (let c = 0; c < channels; c++) {
    const bit = 1 << c;
    for (let i = 0; i < n; i++) {
      const on = (colour[i] & bit) !== 0;
      seedIn[i] = on && inside[i] ? 1 : 0;
      seedOut[i] = on && !inside[i] ? 1 : 0;
    }
    const toOut = distanceFrom(seedOut, w, h);
    const toIn = distanceFrom(seedIn, w, h);
    for (let i = 0; i < n; i++) out[c * n + i] = inside[i] ? toOut[i] : -toIn[i];
  }
  return out;
}

/**
 * Averages each ss by ss block of hi-res distances and maps the result to 8 bits, 128 on the edge, over a 10 px radius.
 */
export function downsampleChannels(hi              , hiSize        , ss        , channels        )             {
  const atlasSize = hiSize / ss;
  const n = hiSize * hiSize;
  const out = new Uint8Array(atlasSize * atlasSize * channels);
  const radius = 10.0;
  for (let c = 0; c < channels; c++) {
    for (let ay = 0; ay < atlasSize; ay++) {
      for (let ax = 0; ax < atlasSize; ax++) {
        let sum = 0;
        for (let sy = 0; sy < ss; sy++) {
          for (let sx = 0; sx < ss; sx++) sum += hi[c * n + (ay * ss + sy) * hiSize + ax * ss + sx];
        }
        const avgAtlasPx = sum / (ss * ss) / ss; // hi-res pixels back to atlas pixels
        const val = Math.round(128 + Math.max(-128, Math.min(127, (avgAtlasPx / radius) * 128)));
        out[(ay * atlasSize + ax) * channels + c] = val;
      }
    }
  }
  return out;
}

                                  
                                  
                      
                      
                  
                 
 

// Draws up to 100 glyphs (96 printable ASCII by default) at SDF_SS times the atlas size and returns their coverage (the red channel).
// The atlas draws on an OffscreenCanvas by default (works in workers), or on any DOM canvas the host passes.
function rasterGlyphs(options                 )             {
  const createCanvas = options.createCanvas ?? (() => new OffscreenCanvas(1, 1));
  const hiSize = SDF_ATLAS_SIZE * SDF_SS;
  const canvas = createCanvas();
  canvas.width = hiSize; canvas.height = hiSize;
  const ctx = canvas.getContext("2d", { willReadFrequently: true }) ;

  ctx.fillStyle = "black"; ctx.fillRect(0, 0, hiSize, hiSize);
  ctx.fillStyle = "white";
  ctx.font = sdfFont(options.sizePx, options.fontFamily, options.fontWeight);
  ctx.textBaseline = "middle"; ctx.textAlign = "center";

  const cols = 10; const rows = 10;
  const cellW = hiSize / cols; const cellH = hiSize / rows;
  const chars = options.chars;
  const count = chars !== undefined ? Math.min(chars.length, cols * rows) : 96;
  for (let i = 0; i < count; i++) {
    const char = chars !== undefined ? chars[i] : String.fromCharCode(32 + i);
    const col = i % cols; const row = Math.floor(i / cols);
    ctx.fillText(char, Math.round(col * cellW + cellW / 2), Math.round(row * cellH + cellH / 2));
  }

  const data = ctx.getImageData(0, 0, hiSize, hiSize).data;
  const alpha = new Uint8Array(hiSize * hiSize);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4];
  return alpha;
}

/**
 * Builds the SDF atlas as 8-bit bytes: 1024 by 1024, a 10 by 10 grid of the 96 ASCII glyphs (or custom `chars`), 128 on the edge.
 */
export function buildSdfAtlas(
  createCanvasOrOptions                                       = () => new OffscreenCanvas(1, 1),
)             {
  const options                  = typeof createCanvasOrOptions === "function"
    ? { createCanvas: createCanvasOrOptions }
    : createCanvasOrOptions;
  const hiSize = SDF_ATLAS_SIZE * SDF_SS;
  return downsampleChannels(coverageToChannels(rasterGlyphs(options), hiSize, hiSize, false), hiSize, SDF_SS, 1);
}
