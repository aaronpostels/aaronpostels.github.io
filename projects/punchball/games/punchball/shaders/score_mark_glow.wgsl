struct CameraUniform {
  pos: vec2<f32>,
  zoom: f32,
  rotation: f32,
  viewport: vec2<f32>,
  rot_cs: vec2<f32>,
};

struct ScoreMarkGlowUniform {
  color: vec4<f32>,
  params: vec4<f32>, // blur_radius, glow_intensity, 0, 0
  v01: vec4<f32>,    // v0.xy, v1.xy
  v23: vec4<f32>,    // v2.xy, v3.xy
};

@group(0) @binding(0) var<uniform> cam: CameraUniform;
@group(1) @binding(0) var<uniform> mark: ScoreMarkGlowUniform;

struct VertexIn {
  @location(0) pos: vec2<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) world_pos: vec2<f32>,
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
  out.world_pos = in.pos;
  return out;
}

fn dist_to_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(0.0001, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let p = in.world_pos;
  let v0 = mark.v01.xy;
  let v1 = mark.v01.zw;
  let v2 = mark.v23.xy;
  let v3 = mark.v23.zw;

  var d = dist_to_segment(p, v0, v1);
  d = min(d, dist_to_segment(p, v1, v2));
  d = min(d, dist_to_segment(p, v2, v3));
  d = min(d, dist_to_segment(p, v3, v0));

  let glow = exp(-pow(d / max(0.01, mark.params.x), 1.85)) * mark.params.y;
  if (glow < 0.005) {
    discard;
  }

  return vec4<f32>(mark.color.rgb, mark.color.a * glow);
}
