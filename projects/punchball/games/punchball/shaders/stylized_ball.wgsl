struct CameraUniform {
  pos: vec2<f32>,
  zoom: f32,
  rotation: f32,
  viewport: vec2<f32>,
  rot_cs: vec2<f32>,
};

struct BallStyleUniform {
  body_color: vec4<f32>,
  rim_color: vec4<f32>,
  params: vec4<f32>, // x = border_width, y = energy
};

@group(0) @binding(0) var<uniform> cam: CameraUniform;
@group(1) @binding(0) var<uniform> style: BallStyleUniform;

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
  let centered = in.uv - vec2<f32>(0.5, 0.5);
  let dist = length(centered);
  let delta = max(fwidth(dist) * 1.25, 0.0001);

  let outer_mask = 1.0 - smoothstep(0.5 - delta, 0.5, dist);
  let inner_edge = 0.5 - style.params.x;
  let border_factor = smoothstep(inner_edge - delta, inner_edge + delta, dist);

  var final_color = mix(style.body_color, style.rim_color, border_factor);
  final_color = vec4<f32>(
    final_color.rgb + style.rim_color.rgb * (style.params.y * 0.25 * border_factor),
    outer_mask,
  );
  return final_color;
}
