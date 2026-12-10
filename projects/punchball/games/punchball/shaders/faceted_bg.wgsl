struct CameraUniform {
  pos: vec2<f32>,
  zoom: f32,
  rotation: f32,
  viewport: vec2<f32>,
  rot_cs: vec2<f32>,
};

@group(0) @binding(0) var<uniform> cam: CameraUniform;

struct VertexIn {
  @location(0) pos: vec2<f32>,
  @location(1) color: vec4<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) bary: vec3<f32>,
  @location(4) edge_mask: vec3<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) color: vec4<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) @interpolate(linear) bary: vec3<f32>,
  @location(3) @interpolate(linear) edge_mask: vec3<f32>,
};

fn srgb_to_linear(c: vec3<f32>) -> vec3<f32> {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  var out: VertexOut;
  // Background is fitted to the camera (follows camera position without rotation distortion)
  let d = in.pos;
  let half_size = (cam.viewport / max(cam.zoom, 0.0001)) * 0.5;
  out.clip_pos = vec4<f32>(d.x / half_size.x, d.y / half_size.y, 0.0, 1.0);
  out.color = in.color;
  out.uv = in.uv;
  out.bary = in.bary;
  out.edge_mask = in.edge_mask;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let edge_brightness = 0.26;
  let edge_width = 1.35;

  var color = srgb_to_linear(in.color.rgb) * 1.15;

  let glow_delta = vec2<f32>(in.uv.x - 0.44, (in.uv.y - 0.52) * 0.5625);
  let glow_t = clamp(length(glow_delta) / 0.45, 0.0, 1.0);
  var glow_alpha: f32;
  if (glow_t < 0.5) {
    glow_alpha = mix(0.22, 0.09, glow_t * 2.0);
  } else {
    glow_alpha = mix(0.09, 0.0, (glow_t - 0.5) * 2.0);
  }
  let glow = srgb_to_linear(vec3<f32>(28.0, 70.0, 150.0) / 255.0);
  color = vec3<f32>(1.0) - (vec3<f32>(1.0) - color) * (vec3<f32>(1.0) - glow * glow_alpha);

  let vig_delta = vec2<f32>(in.uv.x - 0.47, (in.uv.y - 0.51) * 0.5625);
  let vig_t = clamp((length(vig_delta) - 0.20) / 0.60, 0.0, 1.0);
  var vig_alpha: f32;
  if (vig_t < 0.4) {
    vig_alpha = mix(0.0, 0.05, vig_t / 0.4);
  } else if (vig_t < 0.7) {
    vig_alpha = mix(0.05, 0.22, (vig_t - 0.4) / 0.3);
  } else {
    vig_alpha = mix(0.22, 0.48, (vig_t - 0.7) / 0.3);
  }
  color = color * (1.0 - vig_alpha);

  let facet_lum = dot(color, vec3<f32>(0.2126, 0.7152, 0.0722));
  color = mix(color, vec3<f32>(facet_lum), 0.04) * 1.04;

  let width = max(fwidth(in.bary), vec3<f32>(0.0001));
  let edge_shape = vec3<f32>(1.0) - smoothstep(vec3<f32>(0.0), width * edge_width, in.bary);
  let edge_alpha = clamp(dot(edge_shape, in.edge_mask) * edge_brightness, 0.0, 1.0);
  let edge_color = srgb_to_linear(vec3<f32>(145.0, 205.0, 255.0) / 255.0);
  color = vec3<f32>(1.0) - (vec3<f32>(1.0) - color) * (vec3<f32>(1.0) - edge_color * edge_alpha);

  return vec4<f32>(color, 1.0);
}
