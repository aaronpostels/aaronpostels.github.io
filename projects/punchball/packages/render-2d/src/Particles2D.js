import { loadWgsl } from "../../render-core/wgsl.js?v=7956201898";
// CPU reference for 2D particles. It applies the same step as the GPU path: semi-implicit Euler (velocity first, then
// position), an age countdown, and removal of dead particles. Storage is Float32 so a CPU run and a GPU run agree to
// float precision. Dead particles are removed by swapping in the last live one, so the live range stays dense.
// ponytail: swap-remove, so particle order is not kept. Add a stable compaction pass if draw order matters.

                                 
                   
                
                  
                  
                   
                   
                    
                     
 

                                  
             
             
              
              
               
 

                                 
            
            
             
             
              
               
 

export function createParticles2D(capacity        )                 {
  const f = () => new Float32Array(capacity);
  return { capacity, count: 0, x: f(), y: f(), vx: f(), vy: f(), age: f(), life: f() };
}

// Adds one particle. Returns false when the pool is full; the caller decides whether to drop or overwrite.
export function emitParticle2D(p                , { x = 0, y = 0, vx = 0, vy = 0, life }                 )          {
  if (p.count >= p.capacity) return false;
  const i = p.count++;
  p.x[i] = x; p.y[i] = y; p.vx[i] = vx; p.vy[i] = vy; p.age[i] = 0; p.life[i] = life;
  return true;
}

function removeAt(p                , i        )       {
  const last = --p.count;
  p.x[i] = p.x[last];
  p.y[i] = p.y[last];
  p.vx[i] = p.vx[last];
  p.vy[i] = p.vy[last];
  p.age[i] = p.age[last];
  p.life[i] = p.life[last];
}

// Advances every live particle by dt seconds under a constant acceleration (gravity: [gx, gy]).
export function updateParticles2D(p                , dt        , gravity                            = [0, 0])         {
  const [gx, gy] = gravity;
  let i = 0;
  while (i < p.count) {
    p.vx[i] += gx * dt;
    p.vy[i] += gy * dt;
    p.x[i] += p.vx[i] * dt;
    p.y[i] += p.vy[i] * dt;
    p.age[i] += dt;
    if (p.age[i] >= p.life[i]) removeAt(p, i);
    else i++;
  }
  return p.count;
}

export const PARTICLE2D_FLOATS = 8;
export const PARTICLE2D_WORKGROUP = 64;

export const PARTICLES2D_STEP_WGSL         = await loadWgsl(new URL('../shaders/particles_2d_step.wgsl?v=7956201898', import.meta.url), { validate: true });
export const PARTICLES2D_DRAW_WGSL         = await loadWgsl(new URL('../shaders/particles_2d_draw.wgsl?v=7956201898', import.meta.url), { validate: true });

/** The pool record of one particle, 8 floats, as the GPU reads it. */
export function packParticle2D({ x = 0, y = 0, vx = 0, vy = 0, life }                 )           {
  return [x, y, vx, vy, 0, life, 0, 0];
}

/** The live particles of a pool read back from the GPU (8 floats per slot), as { x, y, vx, vy, age, life }. */
export function liveParticles2D(pool                   )                   {
  const out                   = [];
  for (let i = 0; i + PARTICLE2D_FLOATS <= pool.length; i += PARTICLE2D_FLOATS) {
    if (pool[i + 4] < pool[i + 5]) out.push({ x: pool[i], y: pool[i + 1], vx: pool[i + 2], vy: pool[i + 3], age: pool[i + 4], life: pool[i + 5] });
  }
  return out;
}

                                        
                   
                           
                     
                                           
                            
                
                
 

export class GpuParticles2D {
           device           ;
           capacity        ;
  next        ;
           pool           ;
           stepParams           ;
           drawParams           ;
           stepPipeline                    ;
           stepBind              ;
  drawPipeline                           = null;
  drawBind                      = null;

  constructor(device           , { capacity, format, msaaCount = 1, cameraLayout, color = [1, 1, 1, 1], size = 1, fade = 0 }                       ) {
    this.device = device;
    this.capacity = capacity;
    this.next = 0;
    const U = GPUBufferUsage;
    this.pool = device.createBuffer({ label: "particles2d-pool", size: capacity * PARTICLE2D_FLOATS * 4, usage: U.STORAGE | U.COPY_DST | U.COPY_SRC });
    this.stepParams = device.createBuffer({ label: "particles2d-step", size: 16, usage: U.UNIFORM | U.COPY_DST });
    this.drawParams = device.createBuffer({ label: "particles2d-draw", size: 32, usage: U.UNIFORM | U.COPY_DST });
    this.setStyle({ color, size, fade });
    const stepModule = device.createShaderModule({ label: "particles2d-step", code: PARTICLES2D_STEP_WGSL });
    this.stepPipeline = device.createComputePipeline({ layout: "auto", compute: { module: stepModule, entryPoint: "cs_step" } });
    this.stepBind = device.createBindGroup({
      layout: this.stepPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.stepParams } }, { binding: 1, resource: { buffer: this.pool } }],
    });
    if (cameraLayout) {
      const drawLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
          { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform" } },
        ],
      });
      const module = device.createShaderModule({ label: "particles2d-draw", code: PARTICLES2D_DRAW_WGSL });
      const premultiplied                    = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
      this.drawPipeline = device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [cameraLayout, drawLayout] }),
        vertex: { module, entryPoint: "vs_particle" },
        fragment: { module, entryPoint: "fs_particle", targets: [{ format, blend: { color: premultiplied, alpha: premultiplied } }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
        multisample: { count: msaaCount },
        depthStencil: { depthWriteEnabled: false, depthCompare: "always", format: "depth24plus" },
      });
      this.drawBind = device.createBindGroup({
        layout: drawLayout,
        entries: [{ binding: 0, resource: { buffer: this.pool } }, { binding: 1, resource: { buffer: this.drawParams } }],
      });
    }
  }

  /**
   * Sets how particles draw: premultiplied colour, quad size in world units, and fade (1 fades alpha out over life).
   */
  setStyle({ color = [1, 1, 1, 1], size = 1, fade = 0 }                                                             )       {
    this.device.queue.writeBuffer(this.drawParams, 0, Float32Array.from([...color, size, fade, 0, 0]));
  }

  /**
   * Writes new particles into the next ring slots. A particle is { x, y, vx, vy, life }.
   */
  emit(particles                            )       {
    for (const p of particles) {
      this.device.queue.writeBuffer(this.pool, this.next * PARTICLE2D_FLOATS * 4, Float32Array.from(packParticle2D(p)));
      this.next = (this.next + 1) % this.capacity;
    }
  }

  /**
   * Records one step of every live particle.
   */
  encodeStep(encoder                   , dt        , gravity                            = [0, 0])       {
    const params = new ArrayBuffer(16);
    new Float32Array(params, 0, 3).set([dt, gravity[0], gravity[1]]);
    new Uint32Array(params, 12, 1)[0] = this.capacity;
    this.device.queue.writeBuffer(this.stepParams, 0, params);
    const pass = encoder.beginComputePass({ label: "particles2d-step" });
    pass.setPipeline(this.stepPipeline);
    pass.setBindGroup(0, this.stepBind);
    pass.dispatchWorkgroups(Math.ceil(this.capacity / PARTICLE2D_WORKGROUP));
    pass.end();
  }

  /**
   * Steps every live particle by dt and submits it. Steps run in queue order, before a later frame's draw.
   */
  step(dt        , gravity                            = [0, 0])       {
    const encoder = this.device.createCommandEncoder();
    this.encodeStep(encoder, dt, gravity);
    this.device.queue.submit([encoder.finish()]);
  }

  /**
   * Inside the 2D pass, with the camera bound at group 0: one instanced draw of every slot.
   */
  draw(pass                      )       {
    if (!this.drawPipeline || !this.drawBind) return;
    pass.setPipeline(this.drawPipeline);
    pass.setBindGroup(1, this.drawBind);
    pass.draw(6, this.capacity);
  }

  /** Reads the pool back (8 floats per slot). Waits for the GPU. */
  async readPool()                        {
    const size = this.capacity * PARTICLE2D_FLOATS * 4;
    const staging = this.device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.pool, 0, staging, 0, size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(staging.getMappedRange().slice(0));
    staging.unmap();
    staging.destroy();
    return out;
  }

  /** Frees the pool and the parameter buffers. */
  destroy()       {
    this.pool.destroy();
    this.stepParams.destroy();
    this.drawParams.destroy();
  }
}
