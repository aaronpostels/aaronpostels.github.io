// Standalone 2D ribbon trail shader for @artisan/render-2d (validated by tools/scripts/check_wgsl.ts).

struct CameraUniform {
  pos: vec2<f32>,
  zoom: f32,
  rotation: f32,
  viewport: vec2<f32>,
  rot_cs: vec2<f32>,
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;

struct VertexIn {
  @location(0) pos: vec2<f32>,
  @location(1) color: vec4<f32>,
};

struct VertexOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) color: vec4<f32>,
};

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let d = in.pos - camera.pos;
  let rx = d.x * camera.rot_cs.x + d.y * camera.rot_cs.y;
  let ry = -d.x * camera.rot_cs.y + d.y * camera.rot_cs.x;
  let halfSize = max((camera.viewport / max(camera.zoom, 0.0001)) * 0.5, vec2<f32>(0.0001, 0.0001));
  var out: VertexOut;
  out.clipPos = vec4<f32>(rx / halfSize.x, ry / halfSize.y, 0.0, 1.0);
  out.color = in.color;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  return in.color;
}
