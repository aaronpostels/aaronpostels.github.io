struct CameraUniform {
  pos: vec2<f32>,
  zoom: f32,
  rotation: f32,
  viewport: vec2<f32>,
  rot_cs: vec2<f32>,
};

struct PlayerStyleUniform {
  bottom_color: vec4<f32>,
  top_color: vec4<f32>,
  border_color: vec4<f32>,
  params: vec4<f32>, // x = border_width
};

@group(0) @binding(0) var<uniform> cam: CameraUniform;
@group(1) @binding(0) var<uniform> style: PlayerStyleUniform;

struct VertexIn {
  @location(0) pos: vec2<f32>,
  @location(1) uv: vec2<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let d = in.pos - cam.pos;
  let c = cam.rot_cs.x;
  let s = cam.rot_cs.y;
  let rx = d.x * c + d.y * s;
  let ry = -d.x * s + d.y * c;
  let half_size = (cam.viewport / max(cam.zoom, 0.0001)) * 0.5;
  var out: VertexOut;
  out.clip_pos = vec4<f32>(rx / half_size.x, ry / half_size.y, 0.0, 1.0);
  out.uv = in.uv;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let uv = in.uv;
  let edge_dist = min(uv, vec2<f32>(1.0) - uv);
  let min_edge = min(edge_dist.x, edge_dist.y);
  let delta = fwidth(min_edge) * 1.25;

  let outer_mask = smoothstep(0.0, max(delta, 0.0001), min_edge);
  let bw = style.params.x;
  let border_factor = 1.0 - smoothstep(bw - delta, bw + delta, min_edge);

  let x_factor = 4.0 * uv.x * (1.0 - uv.x);
  let y_factor = 4.0 * uv.y * (1.0 - uv.y);
  let smooth_field = clamp(x_factor * y_factor, 0.0, 1.0);
  let blend = smoothstep(0.0, 0.95, smooth_field);

  let body_color = mix(style.top_color, style.bottom_color, blend * 0.75);
  var final_color = mix(body_color, style.border_color, border_factor);
  final_color.a = outer_mask;
  return final_color;
}
