// Standalone 2D instanced sprite shader for @artisan/render-2d (validated by tools/scripts/check_wgsl.ts).
struct Camera2DUniform {
  viewProj: mat4x4<f32>,
  viewport: vec4<f32>,
};

struct SpriteInstance {
  posScale: vec4<f32>,
  rotZPad: vec4<f32>,
  color: vec4<f32>,
  uvRect: vec4<f32>,
};

@group(0) @binding(0) var<uniform> camera2d: Camera2DUniform;
@group(0) @binding(1) var<storage, read> sprites: array<SpriteInstance>;
@group(1) @binding(0) var spriteTex: texture_2d<f32>;
@group(1) @binding(1) var spriteSampler: sampler;

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
};

@vertex
fn vs_sprite_2d(@location(0) quadPos: vec2<f32>, @builtin(instance_index) instIdx: u32) -> VsOut {
  let inst = sprites[instIdx];
  let c = cos(inst.rotZPad.x);
  let s = sin(inst.rotZPad.x);
  let scaled = quadPos * inst.posScale.zw;
  let rotated = vec2<f32>(scaled.x * c - scaled.y * s, scaled.x * s + scaled.y * c);
  let world = vec4<f32>(rotated + inst.posScale.xy, inst.rotZPad.y, 1.0);
  var out: VsOut;
  out.clipPos = camera2d.viewProj * world;
  let localUv = quadPos + vec2<f32>(0.5, 0.5);
  out.uv = inst.uvRect.xy + localUv * inst.uvRect.zw;
  out.color = inst.color;
  return out;
}

@fragment
fn fs_sprite_2d(in: VsOut) -> @location(0) vec4<f32> {
  let tex = textureSample(spriteTex, spriteSampler, in.uv);
  return tex * in.color;
}
