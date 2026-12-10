struct Camera { pos: vec2f, zoom: f32, pad: f32, resolution: vec2f, pad2: vec2f };
struct Light { pos: vec2f, radius: f32, intensity: f32, color: vec4f };
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<storage, read> lights: array<Light>;

struct LightOut { @builtin(position) position: vec4f, @location(0) world: vec2f, @location(1) @interpolate(flat) light: u32 };

// One quad per light, two triangles from the vertex index, covering the light's circle.
@vertex fn vs_light(@builtin(vertex_index) vi: u32, @builtin(instance_index) li: u32) -> LightOut {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let l = lights[li];
  let world = l.pos + corners[vi] * l.radius;
  var out: LightOut;
  out.position = vec4f((world - camera.pos) * camera.zoom / (camera.resolution * 0.5), 0.0, 1.0);
  out.world = world;
  out.light = li;
  return out;
}

// Shadow volumes: world positions, drawn into the stencil only (the colour write mask is empty).
@vertex fn vs_shadow(@location(0) world: vec2f) -> @builtin(position) vec4f {
  return vec4f((world - camera.pos) * camera.zoom / (camera.resolution * 0.5), 0.0, 1.0);
}

@fragment fn fs_shadow() -> @location(0) vec4f { return vec4f(0.0); }

@fragment fn fs_light(in: LightOut) -> @location(0) vec4f {
  let l = lights[in.light];
  let t = max(0.0, 1.0 - distance(in.world, l.pos) / l.radius);
  return vec4f(l.color.rgb * (t * t * l.intensity), 0.0);
}

@group(0) @binding(2) var light_map: texture_2d<f32>;

@vertex fn vs_apply(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

// Blended as dst * src: the target colour times the light map, alpha kept.
@fragment fn fs_apply(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  return vec4f(textureLoad(light_map, vec2i(frag.xy), 0).rgb, 1.0);
}
