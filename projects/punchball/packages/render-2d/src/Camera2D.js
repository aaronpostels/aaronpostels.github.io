// 2D camera: x and y are the view centre in world units. Follow is a dead zone plus damping. Inside the dead zone
// (a deadW by deadH box centred on the camera) the camera does not move. Once the target leaves the box, the goal is
// the box edge the target pushed past, and the camera eases toward that goal at a rate of `damping` per second.
// ponytail: exponential ease toward the goal, no velocity carry-over or look-ahead.

                                
            
            
                
                
                  
                
                
 

                                  
             
             
                
                
                   
                 
                 
 

                                     
               
              
                
                 
 

                                    
            
            
                
                 
 

/**
 * Computes a centered letterboxed/pillarboxed viewport rect for a target aspect ratio.
 * When fixedAspect is omitted or non-positive, returns the full canvas rect.
 */
export function computeLetterboxViewport(canvasW        , canvasH        , fixedAspect         )                    {
  const w = Math.max(0, canvasW);
  const h = Math.max(0, canvasH);
  if (w === 0 || h === 0 || fixedAspect === undefined || !(fixedAspect > 0)) {
    return { x: 0, y: 0, width: w, height: h };
  }
  const aspect = w / h;
  if (aspect < fixedAspect) {
    const lh = w / fixedAspect;
    return { x: 0, y: (h - lh) * 0.5, width: w, height: lh };
  }
  const lw = h * fixedAspect;
  return { x: (w - lw) * 0.5, y: 0, width: lw, height: h };
}

/**
 * Packs the 32-byte (8-float) 2D camera uniform buffer:
 * [pos.x, pos.y, zoom, rotationRad, viewportW, viewportH, cos(rotationRad), sin(rotationRad)].
 * Backwards-compatible with `struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f }`.
 */
export function packCamera2DUniform(
  cam                                                           ,
  viewportW        ,
  viewportH        ,
  out               = new Float32Array(8),
)               {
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

export function createCamera2D({ x = 0, y = 0, viewW, viewH, damping = 8, deadW = 0, deadH = 0 }                 )                {
  if (!(viewW > 0) || !(viewH > 0)) throw new Error("createCamera2D: viewW and viewH must be positive");
  return { x, y, viewW, viewH, damping, deadW, deadH };
}

// Goal coordinate on one axis: the centre when the target is inside the dead zone, else the box edge it pushed past.
function axisGoal(centre        , target        , half        )         {
  if (target > centre + half) return target - half;
  if (target < centre - half) return target + half;
  return centre;
}

// Moves the camera toward the target for dt seconds. A damping of 0 or less snaps straight to the goal.
export function followCamera2D(cam               , target                          , dt        )                {
  const gx = axisGoal(cam.x, target.x, cam.deadW / 2);
  const gy = axisGoal(cam.y, target.y, cam.deadH / 2);
  const k = cam.damping > 0 ? 1 - Math.exp(-cam.damping * dt) : 1;
  cam.x += (gx - cam.x) * k;
  cam.y += (gy - cam.y) * k;
  return cam;
}

// Left, top, right and bottom edges of the view in world units.
export function cameraBounds(cam               )                     {
  return { left: cam.x - cam.viewW / 2, top: cam.y - cam.viewH / 2, right: cam.x + cam.viewW / 2, bottom: cam.y + cam.viewH / 2 };
}

// Keeps the view inside world bounds { left, top, right, bottom }. halfW and halfH are the view's half size in world
// units. A world smaller than the view on an axis centres the view on that axis. Returns a new { x, y }.
export function clampCamera2D(x        , y        , halfW        , halfH        , bounds                    )                           {
  const clampAxis = (c        , half        , lo        , hi        )         =>
    (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(Math.max(c, lo + half), hi - half));
  return {
    x: clampAxis(x, halfW, bounds.left, bounds.right),
    y: clampAxis(y, halfH, bounds.top, bounds.bottom),
  };
}
