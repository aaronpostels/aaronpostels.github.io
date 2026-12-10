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
  @location(1) uv: vec2<f32>,
  @location(2) color: vec4<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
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
  out.color = in.color;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let dist = length(in.uv - vec2<f32>(0.5, 0.5)) * 2.0;
  let falloff = pow(clamp(1.0 - dist, 0.0, 1.0), 2.4);
  return vec4<f32>(in.color.rgb, in.color.a * falloff);
}
