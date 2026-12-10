// Browser-native RenderGraph pass registration for @artisan/render-2d.
                                                                     

export const SHADERS_2D = Object.freeze({
  sprite2d: new URL('./shaders/sprite_2d.wgsl?v=7956201898', import.meta.url),
  sprite2dInstanced: new URL('./shaders/sprite_2d_instanced.wgsl?v=7956201898', import.meta.url),
  tile2d: new URL('./shaders/tile_2d.wgsl?v=7956201898', import.meta.url),
  shape2d: new URL('./shaders/shape_2d.wgsl?v=7956201898', import.meta.url),
  line2d: new URL('./shaders/line_2d.wgsl?v=7956201898', import.meta.url),
  text2d: new URL('./shaders/text_2d.wgsl?v=7956201898', import.meta.url),
  light2d: new URL('./shaders/light_2d.wgsl?v=7956201898', import.meta.url),
  particles2dStep: new URL('./shaders/particles_2d_step.wgsl?v=7956201898', import.meta.url),
  particles2dDraw: new URL('./shaders/particles_2d_draw.wgsl?v=7956201898', import.meta.url),
  blit2d: new URL('./shaders/blit_2d.wgsl?v=7956201898', import.meta.url),
});

                                          
                 
                  
                        
                           
                               
                                     
                            
                                          
                                         
                                            
                                              
 

/**
 * Registers typed 2D rendering passes (sprites/tiles, optional 2D lighting, particles, UI/text)
 * onto an @artisan/render-core RenderGraph.
 */
export function register2DPasses(graph             , opts                          = {})       {
  const width = opts.width ?? 1280;
  const height = opts.height ?? 720;

  if (!graph.hasResource('swapchain')) {
    graph.importExternal('swapchain', {
      kind: 'texture',
      format: 'bgra8unorm',
      size: [width, height],
      isOutput: true,
      allowMultipleWriters: true,
    });
  }

  if (opts.hasDepthStencil) {
    graph.declareTexture('depthStencil2d', {
      format: 'depth24plus-stencil8',
      size: [width, height],
    });
  }

  const sceneTarget = opts.hasOffscreenTarget ? 'scene2d' : 'swapchain';
  if (opts.hasOffscreenTarget) {
    graph.declareTexture('scene2d', {
      format: opts.offscreenFormat ?? 'rgba16float',
      size: [width, height],
      allowMultipleWriters: true,
    });
  }

  if (opts.hasLights2D) {
    graph.declareTexture('lightmap2d', {
      format: 'rgba16float',
      size: [width, height],
    });
    graph.addPass({
      name: 'render2d.lights',
      stage: 'lighting',
      order: 10,
      writes: ['lightmap2d'],
      run: opts.executeLights ?? (() => {}),
    });
  }

  const spriteWrites = opts.hasDepthStencil ? [sceneTarget, 'depthStencil2d'] : [sceneTarget];
  graph.addPass({
    name: 'render2d.sprites',
    stage: opts.hasOffscreenTarget ? 'hdr' : 'display',
    order: 20,
    reads: opts.hasLights2D ? ['lightmap2d'] : [],
    writes: spriteWrites,
    keep: true,
    run: opts.executeSprites ?? (() => {}),
  });

  if (opts.hasParticles2D) {
    graph.addPass({
      name: 'render2d.particles',
      stage: opts.hasOffscreenTarget ? 'hdr' : 'overlay',
      order: 30,
      reads: [],
      writes: [sceneTarget],
      keep: true,
      run: opts.executeParticles ?? (() => {}),
    });
  }

  if (opts.hasOffscreenTarget) {
    graph.addPass({
      name: 'render2d.post',
      stage: 'display',
      order: 40,
      reads: ['scene2d'],
      writes: ['swapchain'],
      keep: true,
      run: opts.executePostProcess ?? (() => {}),
    });
  }
}
