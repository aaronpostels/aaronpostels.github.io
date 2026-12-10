// L1 @artisan/render-2d public entry point.
// Wraps Artisan's 2D WebGPU renderer, tilemaps, parallax, 2D lights, particles, SVG, and SDF text
// behind @artisan/render-core's declarative RenderGraph and standalone .wgsl shaders.

import { loadWgsl, loadWgslSync } from '../render-core/wgsl.js?v=6931e6d707';
import { SHADERS_2D, register2DPasses } from './pass.js?v=6931e6d707';

export { SHADERS_2D, register2DPasses } from './pass.js?v=6931e6d707';
                                                         
export {
  Renderer2D,
  blendState2D,
  depthStencilState2D,
} from './src/Renderer2D.js?v=6931e6d707';
             
              
                   
                
                  
                 
                          
                           
                        
               
                 
                 
                 
                  
                             
export { countTileInstances, fillTileInstances, tileChunks } from './src/Tilemap2D.js?v=6931e6d707';
export { parallaxFrame } from './src/Parallax2D.js?v=6931e6d707';
export { clampCamera2D, computeLetterboxViewport, packCamera2DUniform } from './src/Camera2D.js?v=6931e6d707';
                                                           
export {
  Trail2D,
  TRAIL2D_FLOATS_PER_VERTEX,
  TRAIL2D_VERTEX_STRIDE,
  TRAIL2D_VERTEX_LAYOUT,
  TRAIL2D_SHADER_PATH,
  TRAIL2D_SHADER_URL,
  TRAIL2D_WGSL,
} from './src/Trail2D.js?v=6931e6d707';
                                                                                      
export { Light2D, LIGHT2D_WGSL, packLights2D, lightAt2D, pixelToWorld2D, shadowed2D, shadowGeometry2D } from './src/Light2D.js?v=6931e6d707';
export { GpuParticles2D, PARTICLES2D_STEP_WGSL, PARTICLES2D_DRAW_WGSL } from './src/Particles2D.js?v=6931e6d707';
export { svgTriangleList, tessellateSvgPath } from './src/Svg2D.js?v=6931e6d707';
export { cubicToPolyline } from './src/Path2D.js?v=6931e6d707';
export {
  SDF_SS,
  SDF_ATLAS_SIZE,
  DEFAULT_SDF_FONT_STACK,
  sdfFont,
  buildSdfAtlas,
  registerFontFamily,
  getRegisteredFonts,
  loadCustomFont,
} from './src/FontAtlas.js?v=6931e6d707';
                                                          

                                                   

export async function loadValidatedShader2D(name              )                  {
  return loadWgsl(SHADERS_2D[name], { validate: true });
}

export function loadShader2DSync(name              )         {
  return loadWgslSync(SHADERS_2D[name], { validate: true });
}
