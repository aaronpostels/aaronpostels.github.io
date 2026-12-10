// 1:1 port of ArenaPresentation2D, GeometricPlayerView2D, BallPresentation2D, and CountdownScreenEffect2D state.

import { Trail2D } from '../../../packages/render-2d/index.js';
import { THEME,           } from '../src/theme.js';

// --- 2D Perlin noise matching Unity Mathf.PerlinNoise ---
const PERM = new Uint8Array(512);
{
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = 1337;
  for (let i = 255; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = p[i] ; p[i] = p[j] ; p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255] ;
}

function fade(t        )         { return t * t * t * (t * (t * 6 - 15) + 10); }
function lerp(a        , b        , t        )         { return a + (b - a) * t; }
function grad(hash        , x        , y        )         {
  const h = hash & 7;
  const u = h < 4 ? x : y;
  const v = h < 4 ? y : x;
  return ((h & 1) !== 0 ? -u : u) + ((h & 2) !== 0 ? -2 * v : 2 * v);
}

export function perlinNoise(x        , y        )         {
  const xi = Math.floor(x) & 255;
  const yi = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const u = fade(xf);
  const v = fade(yf);
  const aa = PERM[PERM[xi]  + yi] ;
  const ab = PERM[PERM[xi]  + yi + 1] ;
  const ba = PERM[PERM[xi + 1]  + yi] ;
  const bb = PERM[PERM[xi + 1]  + yi + 1] ;
  const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
  const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
  return Math.max(0, Math.min(1, lerp(x1, x2, v) * 0.5 + 0.5));
}

function moveTowards(cur        , target        , maxDelta        )         {
  if (Math.abs(target - cur) <= maxDelta) return target;
  return cur + Math.sign(target - cur) * maxDelta;
}

function invLerp(a        , b        , v        )         {
  return Math.max(0, Math.min(1, (v - a) / (b - a)));
}

// Unity Mathf.SmoothDamp exact formula
function smoothDamp(
  current        ,
  target        ,
  velRef               ,
  smoothTime        ,
  maxSpeed        ,
  dt        ,
)         {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let change = current - target;
  const origTarget = target;
  const maxChange = maxSpeed * st;
  change = Math.max(-maxChange, Math.min(maxChange, change));
  const clampedTarget = current - change;
  const temp = (velRef.v + omega * change) * dt;
  velRef.v = (velRef.v - omega * temp) * exp;
  let output = clampedTarget + (change + temp) * exp;
  if ((origTarget - current > 0) === (output > origTarget)) {
    output = origTarget;
    velRef.v = (output - origTarget) / Math.max(dt, 1e-6);
  }
  return output;
}

// --- Impact Shards ---
                              
            
            
             
             
              
               
             
             
            
            
            
                    
                   
 

// --- Player Visual Animation State (GeometricPlayerView2D) ---
                                    
                      
                            
                              
                    
                       
                          
                 
 

export function createPlayerVisual(isLeft         )                    {
  const c = isLeft ? THEME.cyanAccent : THEME.pinkAccent;
  return {
    attackAngle: 0,
    attackTargetAngle: 0,
    attackVelRef: { v: 0 },
    jumpPulse: 0,
    smoothedLean: 0,
    smoothedStretch: 1,
    trail: new Trail2D({
      lifetime: 0.16,
      minVertexDistance: 0.04,
      startWidth: 0.5,
      endWidth: 0,
      startColor: [c[0], c[1], c[2], 0.62],
      endColor: [c[0], c[1], c[2], 0],
    }),
  };
}

export function resetPlayerVisual(v                   )       {
  v.attackAngle = 0;
  v.attackTargetAngle = 0;
  v.attackVelRef.v = 0;
  v.jumpPulse = 0;
  v.trail.clear();
}

export function updatePlayerVisual(
  v                   ,
  x        ,
  y        ,
  vx        ,
  vy        ,
  grounded         ,
  time        ,
  dt        ,
)                                                                 {
  const normSpeed = Math.abs(vx) / 18.0;
  const targetLean = Math.max(-0.2, Math.min(0.2, -vx * 0.018));
  const targetStretch = grounded
    ? 1 - Math.abs(Math.sin(time * 10)) * normSpeed * 0.08
    : lerp(0.84, 1.2, invLerp(-22, 22, vy));
  v.smoothedLean = lerp(v.smoothedLean, targetLean, 1 - Math.exp(-15 * dt));
  v.smoothedStretch = lerp(v.smoothedStretch, targetStretch, 1 - Math.exp(-14 * dt));
  v.jumpPulse = moveTowards(v.jumpPulse, 0, dt * 4.8);

  const bob = grounded ? Math.sin(time * 12) * normSpeed * 0.07 : 0;
  const stretch = v.smoothedStretch + v.jumpPulse;

  v.attackAngle = smoothDamp(v.attackAngle, v.attackTargetAngle, v.attackVelRef, 0.07, 1800, dt);
  if (Math.abs(v.attackTargetAngle - v.attackAngle) < 0.1 && Math.abs(v.attackVelRef.v) < 0.2) {
    let snapped = Math.round(v.attackTargetAngle / 180) * 180;
    snapped = ((snapped % 360) + 360) % 360;
    if (snapped > 180) snapped -= 360;
    v.attackAngle = snapped;
    v.attackTargetAngle = snapped;
    v.attackVelRef.v = 0;
  }

  v.trail.update(x, y, dt);
  return { stretch, lean: v.smoothedLean, bob, rotRad: (v.attackAngle * Math.PI) / 180 };
}

// --- Arena Presentation FX State ---
export class ArenaEffects {
  trauma = 0;
  impulseX = 0;
  impulseY = 0;
  shakeSeed = Math.random() * 100;
  flashAlpha = 0;
  flashColor                           = [1, 1, 1];
  glitchTimer = 0;
  glitchDuration = 0.28;
  glitchPeak = 0;
  hitStopRemaining = 0;
           shards                = [];
           leftVisual = createPlayerVisual(true);
           rightVisual = createPlayerVisual(false);
           ballTrail = new Trail2D({
    lifetime: 0.22,
    minVertexDistance: 0.05,
    startWidth: 0.42,
    endWidth: 0,
    startColor: [1, 1, 1, 0.6],
    endColor: [0.557, 0.604, 0.686, 0],
  });

  addTrauma(amount        , impX = 0, impY = 0)       {
    this.trauma = Math.min(1, this.trauma + amount);
    this.impulseX += impX * 0.28;
    this.impulseY += impY * 0.28;
  }

  flash(color      , alpha        )       {
    this.flashColor = [color[0], color[1], color[2]];
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
  }

  triggerGlitch(duration = 0.28, intensity = 0.85)       {
    this.glitchDuration = Math.max(0.05, duration);
    this.glitchTimer = this.glitchDuration;
    this.glitchPeak = Math.max(0, Math.min(1, intensity));
  }

  emitImpact(x        , y        , color      , dirX        , dirY        , count        )       {
    const dLen = Math.hypot(dirX, dirY) || 1;
    const ndx = dirX / dLen, ndy = dirY / dLen;
    for (let i = 0; i < count; i++) {
      // Random point inside unit circle
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random());
      let sx = ndx + Math.cos(a) * r * 1.15;
      let sy = ndy + Math.sin(a) * r * 1.15;
      const sl = Math.hypot(sx, sy) || 1;
      sx /= sl; sy /= sl;
      const spd = 3 + Math.random() * 7;
      const whiteMix = Math.random() * 0.65;
      const life = 0.18 + Math.random() * 0.34;
      this.shards.push({
        x, y,
        vx: sx * spd,
        vy: sy * spd,
        rot: Math.random() * Math.PI * 2,
        spin: ((Math.random() * 1080 - 540) * Math.PI) / 180,
        sx: 0.05 + Math.random() * 0.13,
        sy: 0.08 + Math.random() * 0.2,
        r: lerp(color[0], 1, whiteMix),
        g: lerp(color[1], 1, whiteMix),
        b: lerp(color[2], 1, whiteMix),
        remaining: life,
        lifetime: life,
      });
    }
  }

  notifyBallHit(x        , y        , color      , speed        , dirX        , dirY        )       {
    const t = invLerp(8, 50, speed);
    this.emitImpact(x, y, color, dirX, dirY, Math.round(lerp(7, 18, t)));
    this.addTrauma(lerp(0.18, 0.45, t), dirX * lerp(0.08, 0.25, t), dirY * lerp(0.08, 0.25, t));
    this.flash(color, lerp(0.015, 0.055, t));
    if (speed >= 14) {
      const hsT = Math.pow(invLerp(14, 60, speed), 0.85);
      this.hitStopRemaining = Math.max(this.hitStopRemaining, lerp(0.045, 0.28, hsT));
    }
  }

  notifyShieldImpact(x        , y        , color      , speed        , nx        , ny        )       {
    const t = invLerp(8, 50, speed);
    this.emitImpact(x, y, color, nx, ny, Math.round(lerp(9, 24, t)));
    this.addTrauma(lerp(0.25, 0.65, t), nx * lerp(0.12, 0.35, t), ny * lerp(0.12, 0.35, t));
    this.flash(color, lerp(0.025, 0.09, t));
    if (speed >= 20) {
      const hsT = invLerp(20, 60, speed);
      this.hitStopRemaining = Math.max(this.hitStopRemaining, lerp(0.04, 0.14, hsT));
    }
    if (speed > 26) this.triggerGlitch(0.14, 0.45);
  }

  notifyArenaImpact(x        , y        , color      , speed        , nx        , ny        )       {
    const t = invLerp(6, 55, speed);
    const col       = [lerp(color[0], 1, 0.35), lerp(color[1], 1, 0.35), lerp(color[2], 1, 0.35), 1];
    this.emitImpact(x, y, col, nx, ny, Math.round(lerp(4, 14, t)));
    if (speed > 16) {
      const st = invLerp(16, 55, speed);
      this.addTrauma(lerp(0.08, 0.22, st), nx * 0.08, ny * 0.08);
    }
  }

  notifyWallBroken(x        , y        , color      , nx        , ny        )       {
    this.emitImpact(x, y, color, nx, ny, 32);
    this.addTrauma(0.78, nx * 0.32, ny * 0.32);
    this.flash(color, 0.12);
    this.triggerGlitch(0.3, 0.8);
  }

  notifyGoal(x        , y        , color      )       {
    this.emitImpact(x, y, color, 0, 1, 42);
    this.emitImpact(x, y, color, 0, -1, 42);
    this.addTrauma(1.0);
    this.flash(color, 0.18);
    this.triggerGlitch(0.45, 1.0);
  }

  resetForServe()       {
    this.hitStopRemaining = 0;
    resetPlayerVisual(this.leftVisual);
    resetPlayerVisual(this.rightVisual);
    this.ballTrail.clear();
  }

  update(dt        , unscaledTime        )                                                                             {
    this.trauma = moveTowards(this.trauma, 0, dt * 1.65);
    const impLen = Math.hypot(this.impulseX, this.impulseY);
    if (impLen > 0) {
      const nextLen = Math.max(0, impLen - dt * 6.5);
      const scale = nextLen / impLen;
      this.impulseX *= scale;
      this.impulseY *= scale;
    }

    let camX = 0, camY = 0, camRotRad = 0;
    const shake = this.trauma * this.trauma;
    if (shake > 0.0001 || this.impulseX * this.impulseX + this.impulseY * this.impulseY > 0.0001) {
      const t = unscaledTime * 32 + this.shakeSeed;
      camX = (perlinNoise(t, 0) * 2 - 1) * 0.42 * shake + this.impulseX;
      camY = (perlinNoise(0, t) * 2 - 1) * 0.35 * shake + this.impulseY;
      const rotDeg = (perlinNoise(t, t) * 2 - 1) * 1.85 * shake;
      camRotRad = (rotDeg * Math.PI) / 180;
    }

    this.flashAlpha = moveTowards(this.flashAlpha, 0, dt * 2.8);

    let glitchIntensity = 0;
    if (this.glitchTimer > 0) {
      this.glitchTimer = Math.max(0, this.glitchTimer - dt);
      const progress = Math.max(0, Math.min(1, this.glitchTimer / this.glitchDuration));
      glitchIntensity = Math.pow(progress, 1.5) * this.glitchPeak;
    }

    const drag = Math.exp(-4 * dt);
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i] ;
      s.remaining -= dt;
      if (s.remaining <= 0) {
        this.shards.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.spin * dt;
      s.vx *= drag;
      s.vy *= drag;
    }

    return { camX, camY, camRotRad, glitchIntensity };
  }
}
