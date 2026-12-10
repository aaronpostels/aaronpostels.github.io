import { loadWgsl } from "../../render-core/wgsl.js?v=3850c8926f";

                                                                     

                                 
                                                      
                   
                                                                                         
                             
                                                    
                     
                                                           
                   
                                                         
                           
                                                                
                         
                                                                    
                     
 

                                  
                         
                      
 

/** 6 floats per vertex: pos (vec2f) + color (vec4f). */
export const TRAIL2D_FLOATS_PER_VERTEX = 6;
/** Byte stride per vertex (6 * 4 = 24 bytes). */
export const TRAIL2D_VERTEX_STRIDE = 24;

/** Vertex buffer layout matching packages/render-2d/shaders/trail_2d.wgsl. */
export const TRAIL2D_VERTEX_LAYOUT                        = {
  arrayStride: TRAIL2D_VERTEX_STRIDE,
  stepMode: "vertex",
  attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x2" },
    { shaderLocation: 1, offset: 8, format: "float32x4" },
  ],
};

export const TRAIL2D_SHADER_PATH = "packages/render-2d/shaders/trail_2d.wgsl";
export const TRAIL2D_SHADER_URL      = new URL("../shaders/trail_2d.wgsl?v=3850c8926f", import.meta.url);
export const TRAIL2D_WGSL         = await loadWgsl(TRAIL2D_SHADER_URL, { validate: true });

                      
            
            
              
 

function lerp(a        , b        , t        )         {
  return a + (b - a) * t;
}

/**
 * Time-decayed 2D ribbon trail generator.
 * Produces a triangle-list vertex buffer with smooth normal extrusion, width taper, and RGBA interpolation.
 */
export class Trail2D {
                   pts               = [];
          lifetime        ;
          minVertexDistance        ;
          startWidth        ;
          endWidth        ;
          startColor                                  ;
          endColor                                  ;
          maxPoints                    ;

  constructor(options                ) {
    this.lifetime = Math.max(0, options.lifetime);
    this.minVertexDistance = Math.max(0, options.minVertexDistance ?? 0.05);
    this.startWidth = options.startWidth;
    this.endWidth = options.endWidth;
    this.startColor = [options.startColor[0], options.startColor[1], options.startColor[2], options.startColor[3]];
    this.endColor = [options.endColor[0], options.endColor[1], options.endColor[2], options.endColor[3]];
    this.maxPoints = options.maxPoints !== undefined ? Math.max(0, Math.floor(options.maxPoints)) : undefined;
  }

  get pointCount()         {
    return this.pts.length;
  }

  clear()       {
    this.pts.length = 0;
  }

  setLifetime(lifetime        )       {
    this.lifetime = Math.max(0, lifetime);
  }

  setColors(startColor              , endColor              )       {
    this.startColor = [startColor[0], startColor[1], startColor[2], startColor[3]];
    this.endColor = [endColor[0], endColor[1], endColor[2], endColor[3]];
  }

  setWidths(startWidth        , endWidth        )       {
    this.startWidth = startWidth;
    this.endWidth = endWidth;
  }

  /**
   * Advances point ages by `dt`, prunes expired points, and appends `(x, y)` when `emitting` is true
   * and either no points exist or distance from the last point is at least `minVertexDistance`.
   */
  update(x        , y        , dt        , emitting = true)       {
    const step = Math.max(0, dt);
    if (step > 0) {
      for (let i = 0; i < this.pts.length; i++) {
        this.pts[i].age += step;
      }
    }

    let drop = 0;
    while (drop < this.pts.length && this.pts[drop].age >= this.lifetime) {
      drop++;
    }
    if (drop > 0) {
      this.pts.splice(0, drop);
    }

    if (!emitting || this.lifetime <= 0 || this.maxPoints === 0) {
      return;
    }

    if (this.pts.length === 0) {
      this.pts.push({ x, y, age: 0 });
      return;
    }

    const last = this.pts[this.pts.length - 1];
    if (Math.hypot(x - last.x, y - last.y) >= this.minVertexDistance) {
      this.pts.push({ x, y, age: 0 });
      if (this.maxPoints !== undefined && this.pts.length > this.maxPoints) {
        this.pts.splice(0, this.pts.length - this.maxPoints);
      }
    }
  }

  /**
   * Builds a triangle-list vertex buffer (6 floats per vertex: x, y, r, g, b, a).
   * Reuses `out` when provided and large enough; otherwise allocates a tightly-sized Float32Array.
   */
  buildVertices(out               )                  {
    const n = this.pts.length;
    if (n < 2) {
      return { vertices: out ?? new Float32Array(0), vertexCount: 0 };
    }

    const vertexCount = (n - 1) * 6;
    const neededFloats = vertexCount * TRAIL2D_FLOATS_PER_VERTEX;
    const buf = out && out.length >= neededFloats ? out : new Float32Array(neededFloats);

    const invLife = this.lifetime > 0 ? 1 / this.lifetime : 0;
    const sc = this.startColor;
    const ec = this.endColor;

    let o = 0;
    const writeVertex = (x        , y        , r        , g        , b        , a        )       => {
      buf[o++] = x;
      buf[o++] = y;
      buf[o++] = r;
      buf[o++] = g;
      buf[o++] = b;
      buf[o++] = a;
    };

    const sample = (idx            
                                                     
                                                 
    ) => {
      const p = this.pts[idx];
      const prev = this.pts[Math.max(0, idx - 1)];
      const next = this.pts[Math.min(n - 1, idx + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy);
      const nx = len > 1e-8 ? -dy / len : 0;
      const ny = len > 1e-8 ? dx / len : 1;
      const t = invLife > 0 ? Math.max(0, Math.min(1, p.age * invLife)) : 1;
      const hw = lerp(this.startWidth, this.endWidth, t) * 0.5;
      return {
        lx: p.x + nx * hw,
        ly: p.y + ny * hw,
        rx: p.x - nx * hw,
        ry: p.y - ny * hw,
        r: lerp(sc[0], ec[0], t),
        g: lerp(sc[1], ec[1], t),
        b: lerp(sc[2], ec[2], t),
        a: lerp(sc[3], ec[3], t),
      };
    };

    let prev = sample(0);
    for (let i = 1; i < n; i++) {
      const cur = sample(i);
      writeVertex(prev.lx, prev.ly, prev.r, prev.g, prev.b, prev.a);
      writeVertex(prev.rx, prev.ry, prev.r, prev.g, prev.b, prev.a);
      writeVertex(cur.lx, cur.ly, cur.r, cur.g, cur.b, cur.a);

      writeVertex(prev.rx, prev.ry, prev.r, prev.g, prev.b, prev.a);
      writeVertex(cur.rx, cur.ry, cur.r, cur.g, cur.b, cur.a);
      writeVertex(cur.lx, cur.ly, cur.r, cur.g, cur.b, cur.a);
      prev = cur;
    }

    return { vertices: buf, vertexCount };
  }
}
