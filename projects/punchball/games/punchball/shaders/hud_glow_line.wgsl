struct CameraUniform {
  pos: vec2<f32>,
  zoom: f32,
  rotation: f32,
  viewport: vec2<f32>,
  rot_cs: vec2<f32>,
};

struct HudGlowUniform {
  left_color: vec4<f32>,
  center_color: vec4<f32>,
  right_color: vec4<f32>,
  geom: vec4<f32>,  // half_width, half_height, notch_x, blur_radius
  extra: vec4<f32>, // glow_intensity, 0, 0, 0
};

@group(0) @binding(0) var<uniform> cam: CameraUniform;
@group(1) @binding(0) var<uniform> hud: HudGlowUniform;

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
  let hw = hud.geom.x;
  let hh = hud.geom.y;
  let nx = hud.geom.z;
  let blur = max(0.01, hud.geom.w);
  let intensity = hud.extra.x;

  let p_notch_l = vec2<f32>(-nx, hh);
  let p_top_l = vec2<f32>(-hw, hh);
  let p_bot_l = vec2<f32>(-hw, -hh);
  let p_bot_m = vec2<f32>(0.0, -hh);
  let p_bot_r = vec2<f32>(hw, -hh);
  let p_top_r = vec2<f32>(hw, hh);
  let p_notch_r = vec2<f32>(nx, hh);

  var d = dist_to_segment(p, p_notch_l, p_top_l);
  d = min(d, dist_to_segment(p, p_top_l, p_bot_l));
  d = min(d, dist_to_segment(p, p_bot_l, p_bot_m));
  d = min(d, dist_to_segment(p, p_bot_m, p_bot_r));
  d = min(d, dist_to_segment(p, p_bot_r, p_top_r));
  d = min(d, dist_to_segment(p, p_top_r, p_notch_r));

  let glow = exp(-pow(d / blur, 1.85)) * intensity;
  if (glow < 0.002) {
    discard;
  }

  let t = clamp((p.x + hw) / (2.0 * max(0.01, hw)), 0.0, 1.0);
  var color: vec4<f32>;
  if (t < 0.36) {
    let blend = smoothstep(0.05, 0.36, t);
    color = mix(hud.left_color, hud.center_color, blend);
  } else if (t > 0.64) {
    let blend = smoothstep(0.64, 0.95, t);
    color = mix(hud.center_color, hud.right_color, blend);
  } else {
    color = hud.center_color;
  }

  return vec4<f32>(color.rgb, color.a * glow);
}
