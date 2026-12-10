// 1:1 port of ArenaPresentation2D, GeometricPlayerView2D, BallPresentation2D, and CountdownScreenEffect2D state.

import { Trail2D } from '../../../packages/render-2d/index.js?v=7875b94e83';
import { THEME,           } from '../src/theme.js?v=7875b94e83';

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

// --- Impact Shards, Shockwave Rings & Flash Bursts ---
                              
            
            
             
             
              
               
             
             
            
            
            
                    
                   
 

                                
            
            
                      
                    
                    
            
            
            
                
                    
                   
 

                              
            
            
               
            
            
            
                
                    
                   
 

const MAX_SHARDS = 450;

// --- Player Visual Animation State (GeometricPlayerView2D) ---
                                    
                      
                            
                              
                      
                    
                       
                          
                 
 

export function createPlayerVisual(isLeft         )                    {
  const c = isLeft ? THEME.cyanAccent : THEME.pinkAccent;
  return {
    attackAngle: 0,
    attackTargetAngle: 0,
    attackVelRef: { v: 0 },
    attackPulse: 0,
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
  v.attackPulse = 0;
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
)                                                                                      {
  const normSpeed = Math.abs(vx) / 18.0;
  const targetLean = Math.max(-0.2, Math.min(0.2, -vx * 0.018));
  const targetStretch = grounded
    ? 1 - Math.abs(Math.sin(time * 10)) * normSpeed * 0.08
    : lerp(0.84, 1.2, invLerp(-22, 22, vy));
  v.smoothedLean = lerp(v.smoothedLean, targetLean, 1 - Math.exp(-15 * dt));
  v.smoothedStretch = lerp(v.smoothedStretch, targetStretch, 1 - Math.exp(-14 * dt));
  v.attackPulse = moveTowards(v.attackPulse, 0, dt * 1.4);
  v.jumpPulse = moveTowards(v.jumpPulse, 0, dt * 4.8);

  const bob = grounded ? Math.sin(time * 12) * normSpeed * 0.07 : 0;
  const stretch = v.smoothedStretch + v.jumpPulse + v.attackPulse * 0.55;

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
  return { stretch, lean: v.smoothedLean, bob, rotRad: (v.attackAngle * Math.PI) / 180, attackPulse: v.attackPulse };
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
           rings                  = [];
           flashes                = [];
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
    this.trauma = Math.min(1.4, this.trauma + amount);
    this.impulseX += impX * 0.42;
    this.impulseY += impY * 0.42;
  }

  flash(color      , alpha        )       {
    this.flashColor = [color[0], color[1], color[2]];
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
  }

  triggerGlitch(duration = 0.28, intensity = 0.85)       {
    this.glitchDuration = Math.max(0.05, duration);
    this.glitchTimer = Math.max(this.glitchTimer, this.glitchDuration);
    this.glitchPeak = Math.max(this.glitchPeak, Math.max(0, Math.min(1, intensity)));
  }

  emitShockwave(
    x        ,
    y        ,
    color      ,
    startRadius        ,
    endRadius        ,
    thickness        ,
    lifetime        ,
    alpha = 0.9,
  )       {
    this.rings.push({
      x,
      y,
      startRadius,
      endRadius,
      thickness,
      r: lerp(color[0], 1, 0.35),
      g: lerp(color[1], 1, 0.35),
      b: lerp(color[2], 1, 0.35),
      alpha,
      remaining: lifetime,
      lifetime,
    });
  }

  emitFlashBurst(x        , y        , color      , size        , alpha = 0.85, lifetime = 0.14)       {
    this.flashes.push({
      x,
      y,
      size,
      r: lerp(color[0], 1, 0.5),
      g: lerp(color[1], 1, 0.5),
      b: lerp(color[2], 1, 0.5),
      alpha,
      remaining: lifetime,
      lifetime,
    });
  }

  emitImpact(
    x        ,
    y        ,
    color      ,
    dirX        ,
    dirY        ,
    count        ,
    power = 0.3,
    radial = false,
  )       {
    const dLen = Math.hypot(dirX, dirY) || 1;
    const ndx = dirX / dLen, ndy = dirY / dLen;
    const spdScale = lerp(1.0, 2.55, Math.min(1.5, power));
    const sizeScale = lerp(1.0, 1.95, Math.min(1.5, power));
    const lifeScale = lerp(1.0, 1.45, Math.min(1.3, power));
    const streakRatio = lerp(0.22, 0.55, Math.min(1, power));

    for (let i = 0; i < count; i++) {
      let sx        , sy        ;
      if (radial) {
        const a = Math.random() * Math.PI * 2;
        sx = Math.cos(a);
        sy = Math.sin(a);
      } else {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random());
        const spread = lerp(1.15, 0.82, Math.min(1, power * 0.7));
        sx = ndx + Math.cos(a) * r * spread;
        sy = ndy + Math.sin(a) * r * spread;
        const sl = Math.hypot(sx, sy) || 1;
        sx /= sl; sy /= sl;
      }

      const isStreak = Math.random() < streakRatio;
      const spd = (isStreak ? 7 + Math.random() * 11 : 3 + Math.random() * 7.5) * spdScale;
      const whiteMix = isStreak ? 0.45 + Math.random() * 0.5 : Math.random() * 0.65;
      const life = (isStreak ? 0.14 + Math.random() * 0.22 : 0.2 + Math.random() * 0.36) * lifeScale;
      const vx = sx * spd;
      const vy = sy * spd;
      this.shards.push({
        x,
        y,
        vx,
        vy,
        rot: isStreak ? Math.atan2(vy, vx) : Math.random() * Math.PI * 2,
        spin: isStreak ? 0 : ((Math.random() * 1200 - 600) * Math.PI) / 180,
        sx: (isStreak ? 0.32 + Math.random() * 0.55 : 0.06 + Math.random() * 0.14) * sizeScale,
        sy: (isStreak ? 0.032 + Math.random() * 0.038 : 0.09 + Math.random() * 0.22) * sizeScale,
        r: lerp(color[0], 1, whiteMix),
        g: lerp(color[1], 1, whiteMix),
        b: lerp(color[2], 1, whiteMix),
        remaining: life,
        lifetime: life,
      });
    }
    if (this.shards.length > MAX_SHARDS) {
      this.shards.splice(0, this.shards.length - MAX_SHARDS);
    }
  }

  notifyBallHit(x        , y        , color      , speed        , dirX        , dirY        )       {
    const t = invLerp(12, 54, speed);
    const power = Math.pow(t, 0.9) * 1.05;
    this.emitImpact(x, y, color, dirX, dirY, Math.round(lerp(8, 42, t)), power);
    if (speed >= 32) {
      this.emitImpact(x, y, color, -dirX, -dirY, Math.round(lerp(6, 16, invLerp(32, 58, speed))), power * 0.75, true);
    }
    this.emitShockwave(x, y, color, 0.22, lerp(0.95, 2.8, t), lerp(0.045, 0.13, t), lerp(0.14, 0.26, t), lerp(0.38, 0.78, t));
    if (speed >= 34) {
      this.emitShockwave(x, y, [1, 1, 1, 1], 0.15, lerp(1.8, 3.8, invLerp(34, 58, speed)), 0.09, 0.22, 0.65);
    }
    this.emitFlashBurst(x, y, color, lerp(1.1, 3.2, t), lerp(0.3, 0.72, t), lerp(0.08, 0.16, t));
    this.addTrauma(lerp(0.16, 0.58, t), dirX * lerp(0.09, 0.32, t), dirY * lerp(0.09, 0.32, t));
    this.flash(color, lerp(0.012, 0.06, t));
    if (speed >= 32) {
      this.triggerGlitch(lerp(0.08, 0.18, invLerp(32, 58, speed)), lerp(0.25, 0.55, invLerp(32, 58, speed)));
    }
    if (speed >= 14) {
      const hsT = Math.pow(invLerp(14, 60, speed), 0.85);
      this.hitStopRemaining = Math.max(this.hitStopRemaining, lerp(0.045, 0.28, hsT));
    }
  }

  notifyShieldImpact(x        , y        , color      , speed        , nx        , ny        )       {
    const t = invLerp(10, 52, speed);
    const power = Math.pow(t, 0.8) * 1.5;
    this.emitImpact(x, y, color, nx, ny, Math.round(lerp(14, 72, t)), power);
    this.emitShockwave(x, y, color, 0.3, lerp(1.6, 4.6, t), lerp(0.08, 0.22, t), lerp(0.18, 0.34, t), lerp(0.65, 1.0, t));
    this.emitFlashBurst(x, y, color, lerp(2.0, 5.8, t), lerp(0.55, 1.0, t), lerp(0.12, 0.22, t));
    this.addTrauma(lerp(0.32, 1.05, t), nx * lerp(0.18, 0.65, t), ny * lerp(0.18, 0.65, t));
    this.flash(color, lerp(0.03, 0.14, t));

    // Super-fast AoE explosion FX (matches SHIELD_AOE_SPEED = 30)
    if (speed >= 30) {
      const aoeT = invLerp(30, 58, speed);
      this.emitImpact(x, y, [1, 1, 1, 1], nx, ny, Math.round(lerp(18, 44, aoeT)), 1.05 + aoeT * 0.3, true);
      this.emitShockwave(x, y, [1, 1, 1, 1], 0.3, lerp(2.8, 5.2, aoeT), 0.18, 0.3, 0.85);
      this.emitFlashBurst(x, y, [1, 1, 1, 1], lerp(3.4, 6.2, aoeT), 0.88, 0.2);
      this.addTrauma(lerp(0.35, 0.6, aoeT), nx * 0.35, 0);
      this.flash(color, lerp(0.1, 0.18, aoeT));
      this.triggerGlitch(lerp(0.16, 0.28, aoeT), lerp(0.5, 0.85, aoeT));
    }
    if (speed >= 20) {
      const hsT = invLerp(20, 60, speed);
      this.hitStopRemaining = Math.max(this.hitStopRemaining, lerp(0.04, 0.16, hsT));
    }
  }

  notifyArenaImpact(x        , y        , color      , speed        , nx        , ny        )       {
    const t = invLerp(8, 55, speed);
    const col       = [lerp(color[0], 1, 0.35), lerp(color[1], 1, 0.35), lerp(color[2], 1, 0.35), 1];
    this.emitImpact(x, y, col, nx, ny, Math.round(lerp(5, 32, t)), t * 1.15);
    if (speed > 16) {
      const st = invLerp(16, 55, speed);
      this.emitShockwave(x, y, col, 0.2, lerp(1.0, 2.8, st), lerp(0.05, 0.14, st), 0.2, lerp(0.4, 0.85, st));
      this.emitFlashBurst(x, y, col, lerp(1.2, 3.2, st), lerp(0.35, 0.8, st), 0.12);
      this.addTrauma(lerp(0.12, 0.42, st), nx * lerp(0.1, 0.3, st), ny * lerp(0.1, 0.3, st));
    }
  }

  notifyWallBroken(x        , y        , color      , nx        , ny        )       {
    this.emitImpact(x, y, color, nx, ny, 48, 1.25);
    this.emitImpact(x, y, [1, 1, 1, 1], nx, ny, 20, 1.1, true);
    this.emitShockwave(x, y, color, 0.3, 4.4, 0.22, 0.34, 0.95);
    this.emitFlashBurst(x, y, color, 5.5, 0.95, 0.22);
    this.addTrauma(0.95, nx * 0.5, ny * 0.5);
    this.flash(color, 0.16);
    this.triggerGlitch(0.32, 0.88);
  }

  notifyGoal(x        , y        , color      )       {
    this.emitImpact(x, y, color, 0, 1, 56, 1.4, true);
    this.emitImpact(x, y, [1, 1, 1, 1], 0, -1, 44, 1.5, true);
    this.emitShockwave(x, y, color, 0.4, 7.5, 0.3, 0.48, 1.0);
    this.emitShockwave(x, y, [1, 1, 1, 1], 0.2, 5.2, 0.22, 0.36, 0.95);
    this.emitFlashBurst(x, y, color, 9.0, 1.0, 0.3);
    this.addTrauma(1.35);
    this.flash(color, 0.24);
    this.triggerGlitch(0.48, 1.0);
  }

  resetForServe()       {
    this.hitStopRemaining = 0;
    resetPlayerVisual(this.leftVisual);
    resetPlayerVisual(this.rightVisual);
    this.ballTrail.clear();
  }

  update(dt        , unscaledTime        )                                                                             {
    this.trauma = moveTowards(this.trauma, 0, dt * (this.trauma > 0.9 ? 1.55 : 1.85));
    const impLen = Math.hypot(this.impulseX, this.impulseY);
    if (impLen > 0) {
      const nextLen = Math.max(0, impLen - dt * 7.5);
      const scale = nextLen / impLen;
      this.impulseX *= scale;
      this.impulseY *= scale;
    }

    let camX = 0, camY = 0, camRotRad = 0;
    const shake = this.trauma * this.trauma;
    if (shake > 0.0001 || this.impulseX * this.impulseX + this.impulseY * this.impulseY > 0.0001) {
      const t = unscaledTime * 42 + this.shakeSeed;
      camX = (perlinNoise(t, 0) * 2 - 1) * 0.62 * shake + this.impulseX;
      camY = (perlinNoise(0, t) * 2 - 1) * 0.50 * shake + this.impulseY;
      const rotDeg = (perlinNoise(t, t) * 2 - 1) * 3.0 * shake;
      camRotRad = (rotDeg * Math.PI) / 180;
    }

    this.flashAlpha = moveTowards(this.flashAlpha, 0, dt * 2.8);

    let glitchIntensity = 0;
    if (this.glitchTimer > 0) {
      this.glitchTimer = Math.max(0, this.glitchTimer - dt);
      const progress = Math.max(0, Math.min(1, this.glitchTimer / this.glitchDuration));
      glitchIntensity = Math.pow(progress, 1.5) * this.glitchPeak;
    }

    const drag = Math.exp(-3.6 * dt);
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

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i] ;
      r.remaining -= dt;
      if (r.remaining <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i] ;
      f.remaining -= dt;
      if (f.remaining <= 0) this.flashes.splice(i, 1);
    }

    return { camX, camY, camRotRad, glitchIntensity };
  }
}
