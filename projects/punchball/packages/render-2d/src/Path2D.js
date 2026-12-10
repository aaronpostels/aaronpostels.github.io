// Arc-length parameterised 2D paths for followers (sprites, cameras, particles). A path is a polyline. Cubic
// Beziers are flattened into one once, with cumulative lengths, so sampling a distance is a binary search.
// ponytail: fixed steps per cubic, no adaptive flattening. Raise `steps` if a tight curve looks faceted.

const CUBIC_STEPS = 24;

                                       
                                                         

                             
                    
                
                 
 

                               
            
            
             
             
 

                                                           

                                 
                   
                
                       
                 
 

// Flattens a chain of cubic segments into points. start is [x, y]; each segment is [c1, c2, end] with [x, y] points.
export function cubicToPolyline(start         , segments                           , steps = CUBIC_STEPS)            {
  const out            = [start];
  let [x0, y0] = start;
  for (const [[c1x, c1y], [c2x, c2y], [x3, y3]] of segments) {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      out.push([a * x0 + b * c1x + c * c2x + d * x3, a * y0 + b * c1y + c * c2y + d * y3]);
    }
    [x0, y0] = [x3, y3];
  }
  return out;
}

// points: [[x, y], ...]. A closed path repeats the first point at the end so the last edge is sampled too.
export function createPath2D(points                    , { closed = false }                       = {})             {
  if (points.length < 2) throw new Error("createPath2D: need at least two points");
  const pts            = closed ? [...points, points[0]] : points.slice();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { points: pts, cum, length: cum[cum.length - 1] };
}

// Position and unit tangent at arc length s, clamped to [0, length].
export function samplePath2D(path            , s        )               {
  const { points, cum, length } = path;
  const d = Math.min(Math.max(s, 0), length);
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const f = seg > 0 ? (d - cum[lo]) / seg : 0;
  const [ax, ay] = points[lo], [bx, by] = points[hi];
  const dx = bx - ax, dy = by - ay;
  const L = Math.hypot(dx, dy) || 1;
  return { x: ax + dx * f, y: ay + dy * f, tx: dx / L, ty: dy / L };
}

// Follower state. The travel distance is kept unbounded and folded into [0, length] by the mode when sampled:
// clamp stops at the ends, loop wraps, pingpong bounces. A negative speed walks the path backwards.
export function createPathFollower({ path, speed = 1, mode = "clamp", distance = 0 }                                                                                )                 {
  if (!["clamp", "loop", "pingpong"].includes(mode)) throw new Error(`createPathFollower: unknown mode ${mode}`);
  return { path, speed, mode, travel: distance };
}

export function stepPathFollower(f                , dt        )               {
  f.travel += f.speed * dt;
  const L = f.path.length;
  let s        ;
  if (f.mode === "loop") s = L > 0 ? ((f.travel % L) + L) % L : 0;
  else if (f.mode === "pingpong") {
    const m = L > 0 ? ((f.travel % (2 * L)) + 2 * L) % (2 * L) : 0;
    s = m <= L ? m : 2 * L - m;
  } else s = f.travel;
  return samplePath2D(f.path, s);
}

// Engine binding. The ECS PathFollower component (crates/artisan-core/src/component.rs) follows a target entity, not a polyline,
// so these only build its data. The polyline sampler above is not connected to the engine.
// The scene loader resolves target_id by entity name; a live entity needs the numeric handle (id and generation).
export function pathFollowerComponent({ target, speed = 1, progress = 0, active = true }                                                                         ) {
  if (typeof target !== "string" || target === "") throw new Error("pathFollowerComponent: target must be an entity name");
  return { PathFollower: { target_id: target, speed, progress, active: active ? 1 : 0 } };
}

                                         
                                                            
 

// Sets PathFollower on a live entity: an EntityBuilder from Artisan.js, or anything with add(name, data).
export function setPathFollower                                  (entity   , { targetId, targetGen = 0, speed = 1, progress = 0, active = true }                                                                                               )    {
  if (!Number.isInteger(targetId) || targetId < 0) throw new Error("setPathFollower: targetId must be a non-negative entity id");
  entity.add("PathFollower", { target_id: targetId, target_gen: targetGen, speed, progress, active: active ? 1 : 0 });
  return entity;
}
