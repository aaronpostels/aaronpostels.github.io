struct Particle { pos: vec2f, vel: vec2f, age: f32, life: f32, pad: vec2f };


struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f };
struct DrawParams { color: vec4f, size: f32, fade: f32, pad: vec2f };
@group(0) @binding(0) var<uniform> camera: Camera;
@group(1) @binding(0) var<storage, read> particles: array<Particle>;
@group(1) @binding(1) var<uniform> draw_params: DrawParams;

struct QuadOut { @builtin(position) position: vec4f, @location(0) color: vec4f };

@vertex fn vs_particle(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> QuadOut {
  var corners = array<vec2f, 6>(vec2f(-0.5, -0.5), vec2f(0.5, -0.5), vec2f(0.5, 0.5), vec2f(-0.5, -0.5), vec2f(0.5, 0.5), vec2f(-0.5, 0.5));
  let p = particles[ii];
  var out: QuadOut;
  if (p.age >= p.life) {
    out.position = vec4f(2.0, 2.0, 2.0, 1.0);
    out.color = vec4f(0.0);
    return out;
  }
  let world = p.pos + corners[vi] * draw_params.size;
  out.position = vec4f((world - camera.pos) * camera.zoom / (camera.resolution * 0.5), 0.5, 1.0);
  // fade 1 takes the alpha from 1 at birth to 0 at the end of life.
  let a = draw_params.color.a * mix(1.0, 1.0 - p.age / p.life, draw_params.fade);
  out.color = vec4f(draw_params.color.rgb * a, a);
  return out;
}

@fragment fn fs_particle(in: QuadOut) -> @location(0) vec4f { return in.color; }
