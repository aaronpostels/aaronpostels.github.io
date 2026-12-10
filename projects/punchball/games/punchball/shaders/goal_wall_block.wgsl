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
  @location(2) bottom_color: vec4<f32>,
  @location(3) top_color: vec4<f32>,
  @location(4) border_color: vec4<f32>,
  @location(5) damage: f32,
};

struct VertexOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) bottom_color: vec4<f32>,
  @location(2) top_color: vec4<f32>,
  @location(3) border_color: vec4<f32>,
  @location(4) damage: f32,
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
  out.bottom_color = in.bottom_color;
  out.top_color = in.top_color;
  out.border_color = in.border_color;
  out.damage = in.damage;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let border_pixels = 2.2;
  let uv_to_edge = min(in.uv, vec2<f32>(1.0) - in.uv);
  let uv_per_pixel = max(fwidth(in.uv), vec2<f32>(0.00001));
  let edge_dist_px = min(uv_to_edge.x / uv_per_pixel.x, uv_to_edge.y / uv_per_pixel.y);
  let border = 1.0 - smoothstep(border_pixels, border_pixels + 1.25, edge_dist_px);

  var body = mix(in.bottom_color, in.top_color, smoothstep(0.0, 1.0, in.uv.y));
  let lum = dot(body.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
  body = vec4<f32>(
    mix(body.rgb, vec3<f32>(lum * 0.34), in.damage * 0.78),
    body.a * mix(1.0, 0.68, in.damage),
  );

  var rim = in.border_color;
  rim = vec4<f32>(
    rim.rgb * mix(1.0, 0.48, in.damage),
    rim.a * mix(1.0, 0.65, in.damage),
  );

  return mix(body, rim, border);
}
