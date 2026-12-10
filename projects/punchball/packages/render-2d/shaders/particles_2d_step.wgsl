struct Particle { pos: vec2f, vel: vec2f, age: f32, life: f32, pad: vec2f };


struct StepParams { dt: f32, gx: f32, gy: f32, capacity: u32 };
@group(0) @binding(0) var<uniform> step_params: StepParams;
@group(0) @binding(1) var<storage, read_write> pool: array<Particle>;

@compute @workgroup_size(64)
fn cs_step(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= step_params.capacity) { return; }
  var p = pool[i];
  if (p.age >= p.life) { return; }
  p.vel = p.vel + vec2f(step_params.gx, step_params.gy) * step_params.dt;
  p.pos = p.pos + p.vel * step_params.dt;
  p.age = p.age + step_params.dt;
  pool[i] = p;
}
