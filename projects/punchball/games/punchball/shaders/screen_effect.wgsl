struct ScreenParams {
  // x = weight (1.0), y = glitch_intensity, z = time, w = flash_alpha
  params: vec4<f32>,
  flash_color: vec4<f32>,
};

@group(0) @binding(0) var src_tex: texture_2d<f32>;
@group(0) @binding(1) var src_samp: sampler;
@group(0) @binding(2) var<uniform> cfg: ScreenParams;

struct VertexOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VertexOut {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0),
  );
  let p = pos[vid];
  var out: VertexOut;
  out.clip_pos = vec4<f32>(p, 0.0, 1.0);
  // WebGPU texture UV: (0,0) top-left, (1,1) bottom-right
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let weight = cfg.params.x;
  let glitch = cfg.params.y;
  let time = cfg.params.z;
  let menu_fx = clamp(cfg.flash_color.w, 0.0, 1.0);

  let uv = in.uv;
  let center = uv - vec2<f32>(0.5, 0.5);
  let dist_sq = dot(center, center);

  // Stronger 3D CRT barrel curvature in menu/lobby attract background
  let warp = 1.0 + dist_sq * (mix(0.07, 0.19, menu_fx) * weight);
  var distorted_uv = vec2<f32>(0.5, 0.5) + center * warp;

  // Subtle retro TV horizontal wobble & periodic micro-glitch in menu background
  let menu_wobble = sin(distorted_uv.y * 18.0 + time * 3.2) * (0.0018 * menu_fx);
  let menu_glitch = menu_fx * (0.05 + 0.09 * step(0.88, sin(time * 2.3) * sin(time * 5.7)));
  let eff_glitch = max(glitch, menu_glitch);

  // Glitch slice displacement
  let glitch_time = floor(time * 32.0);
  let band = step(0.80, sin(distorted_uv.y * 32.0 + glitch_time * 19.3));
  let block_offset = sin(distorted_uv.y * 75.0 + glitch_time * 47.1) * (0.035 * eff_glitch * band);
  distorted_uv.x = distorted_uv.x + block_offset + menu_wobble;

  // Chromatic split (stronger 3D RGB separation in menu background)
  let ca_base = mix(0.002, 0.0075, menu_fx);
  let ca_offset = center * (ca_base * weight) + vec2<f32>(0.016 * eff_glitch * (band + 0.25), 0.0);
  let r = textureSample(src_tex, src_samp, distorted_uv + ca_offset).r;
  let g = textureSample(src_tex, src_samp, distorted_uv).g;
  let b = textureSample(src_tex, src_samp, distorted_uv - ca_offset).b;

  var col = vec3<f32>(r, g, b);

  // Gamma & exposure balance
  col = pow(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(mix(1.0, 0.78, weight))) * mix(1.0, 1.10, weight);

  // Shadow floor boost for background facet visibility
  let lum = dot(col, vec3<f32>(0.299, 0.587, 0.114));
  let shadow_boost = clamp(1.0 - lum * 4.0, 0.0, 1.0) * (0.045 * weight);
  col = col + shadow_boost * vec3<f32>(0.14, 0.34, 0.72);

  // CRT retro raster scanlines + rolling phosphor refresh wave
  let scan_freq = mix(800.0, 440.0, menu_fx);
  let scanline = sin(distorted_uv.y * scan_freq) * (mix(0.008, 0.034, menu_fx) * weight);
  let crt_glow = sin(distorted_uv.y * mix(2.0, 5.0, menu_fx) - time * 2.8) * (mix(0.004, 0.024, menu_fx) * weight);
  col = col + vec3<f32>(scanline + crt_glow);

  // Glitch static
  let glitch_static = sin(distorted_uv.y * 950.0 + time * 90.0) * (0.05 * eff_glitch * band);
  col = col + vec3<f32>(glitch_static);

  // Softened perimeter vignette
  let dist = length(center * vec2<f32>(1.0, 1.15));
  let vignette = 1.0 - smoothstep(0.38, 0.88, dist) * (mix(0.28, 0.44, menu_fx) * weight);
  col = col * vignette;

  // Impact/goal screen flash
  if (cfg.params.w > 0.0) {
    col = mix(col, cfg.flash_color.rgb, clamp(cfg.params.w, 0.0, 1.0));
  }

  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
