// 1:1 port of PunchballDeterministicSim.cs
// Pure integer fixed-point (Q12: 4096 = 1.0 world unit) 60Hz deterministic simulation.

export const TICK_RATE = 60;
export const SHIFT = 12;
export const ONE = 1 << SHIFT; // 4096

export function fromFloat(v        )         {
  return Math.round(v * ONE);
}

export function toFloat(v        )         {
  return v / ONE;
}

// Arena constants (Q12)
export const HALF_ARENA_X = 43704; // 10.67
export const HALF_ARENA_Y = 23306; // 5.69
export const PLAYER_HALF_W = 2340; // 0.5712
export const PLAYER_HALF_H = 3119; // 0.7616
export const FLOOR_PLAYER_Y = -20187; // -4.9284
export const CEIL_PLAYER_Y = 20187; // 4.9284
export const SPAWN_X = 22938; // 5.60
export const BALL_SPAWN_X = 17203; // 4.20
export const BALL_SPAWN_Y = -9011; // -2.20
export const BALL_RADIUS = 1337; // 0.3264

// Shield geometry (Q12)
export const SHIELD_CENTER_X = 42394; // 10.35
export const SHIELD_HALF_W = 1188; // 0.29
export const SHIELD_HALF_H = 4588; // 1.12
export const SHIELD_BASE_Y = -18350; // -4.48
export const SHIELD_STEP_Y = 9175; // 2.24
export const GOAL_TRIGGER_X = 41288; // 10.08

// Player movement (Q12, per-tick delta at 60Hz)
export const MAX_RUN_SPEED = 73728; // 18.0
const GROUND_ACCEL_TICK = 11605; // 170 / 60
const GROUND_DECEL_TICK = 13653; // 200 / 60
const TURN_ACCEL_TICK = 9557; // 140 / 60
const AIR_ACCEL_TICK = 11947; // 175 / 60
const AIR_DECEL_TICK = 956; // 14 / 60
const JUMP_VEL = 142541; // 34.8
const JUMP_CUT_NUM = 22; // 0.22
const GRAVITY_TICK = 5793; // 8.65 * 9.81 / 60
const MAX_FALL_SPEED = 163840; // 40.0
const ZERO_G_MAX_SPEED = 73728; // 18.0
const ZERO_G_THRUST_TICK = 9557; // 140 / 60
const ZERO_G_DRAG_TICK = 956; // 14 / 60
const COYOTE_MAX_TICKS = 6; // 0.10s
const JUMP_BUF_MAX_TICKS = 9; // 0.15s

// Attack (60Hz)
const ATTACK_COOLDOWN_MAX = 15; // 0.25s (4/s max)
const ATTACK_ACTIVE_MAX = 10; // 0.16s
export const HITBOX_OFFSET_X = 0; // 0.0 (centered around player, non-directional)
export const HITBOX_HALF_W = 6554; // 1.60 (size 3.20)
export const HITBOX_HALF_H = 6144; // 1.50 (size 3.00)
const BASE_LAUNCH_SPEED = 57344; // 14.0

// Ball (Q12)
const BALL_MIN_SPEED = 3072; // 0.75
export const BALL_MAX_SPEED = 294912; // 72.0
const FLAT_PUNCH_SPEED = 15565; // 3.8
const BALL_GRAVITY_TICK = 201; // 0.30 * 9.81 / 60
const SHIELD_BOUNCE_SPEED = 20480; // 5.0
const LOW_BALL_FLOOR_Y = -19046; // -4.65
export const HIT_STOP_SPEED_THRESHOLD = 24.0;
export const SHIELD_AOE_SPEED = 122880; // 30.0 in Q12

// Abstracted rule scales (level 5 = 100%, pure integer percentages for determinism)
const BALL_SPEED_PCT = [100, 62, 71, 80, 90, 100, 112, 124, 136, 148, 160]         ;
const BALL_DAMAGE_PCT = [100, 40, 55, 70, 85, 100, 120, 140, 165, 195, 230]         ;
const WALL_REGEN_PCT = [0, 25, 45, 65, 82, 100, 125, 155, 190, 230, 280]         ;
const BALL_GRAVITY_PCT = [0, 25, 45, 65, 82, 100, 130, 165, 205, 250, 300]         ;
const PLAYER_JUMP_PCT = [100, 62, 74, 84, 92, 100, 112, 124, 136, 148, 160]         ;

                             
                                                                   
                                    
                                              
                                               
                                                       
                                                            
 

export function createDefaultRules()             {
  return {
    targetScore: 11,
    winByTwo: true,
    ballSpeedLevel: 5,
    ballDamageLevel: 5,
    wallRegenLevel: 5,
    ballGravityLevel: 5,
  };
}

export function cloneRules(r                                 )             {
  const clampInt = (v         , lo        , hi        , def        )         =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : def;
  return {
    targetScore: clampInt(r?.targetScore, 0, 99, 11),
    winByTwo: typeof r?.winByTwo === 'boolean' ? r.winByTwo : true,
    ballSpeedLevel: clampInt(r?.ballSpeedLevel, 1, 10, 5),
    ballDamageLevel: clampInt(r?.ballDamageLevel, 1, 10, 5),
    wallRegenLevel: clampInt(r?.wallRegenLevel, 0, 10, 5),
    ballGravityLevel: clampInt(r?.ballGravityLevel, 0, 10, 5),
  };
}

export function serializeRules(r            )         {
  return `${r.targetScore},${r.winByTwo ? 1 : 0},${r.ballSpeedLevel},${r.ballDamageLevel},${r.wallRegenLevel},${r.ballGravityLevel}`;
}

export function deserializeRules(raw        )                    {
  if (!raw) return null;
  const parts = raw.split(',');
  if (parts.length < 6) return null;
  const nums = parts.slice(0, 6).map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n))) return null;
  return cloneRules({
    targetScore: nums[0],
    winByTwo: nums[1] !== 0,
    ballSpeedLevel: nums[2],
    ballDamageLevel: nums[3],
    wallRegenLevel: nums[4],
    ballGravityLevel: nums[5],
  });
}

export function checkMatchWinner(leftScore        , rightScore        , rules            )             {
  if (rules.targetScore <= 0) return -1;
  const margin = rules.winByTwo ? 2 : 1;
  if (leftScore >= rules.targetScore && leftScore - rightScore >= margin) return 0;
  if (rightScore >= rules.targetScore && rightScore - leftScore >= margin) return 1;
  return -1;
}

export function isMatchPoint(leftScore        , rightScore        , side       , rules            )          {
  if (rules.targetScore <= 0 || checkMatchWinner(leftScore, rightScore, rules) >= 0) return false;
  return side === 0
    ? checkMatchWinner(leftScore + 1, rightScore, rules) === 0
    : checkMatchWinner(leftScore, rightScore + 1, rules) === 1;
}

// Blocks & Match
export const MAX_BLOCK_HEALTH = 100;
export const COUNTDOWN_BEAT_TICKS = 27; // 0.45s * 60
export const COUNTDOWN_TOTAL_TICKS = 81; // 1.35s (3 * 0.45s)
const REGEN_DELAY_TICKS = 120; // 2.0s
const BASE_REGEN_PER_TICK_Q12 = 273; // 4.0 / 60 * 4096

                              
                      
                    
                         
                     
 

export function packInput(input             )         {
  let m = input.moveDir > 0 ? 1 : input.moveDir < 0 ? 2 : 0;
  if (input.jumpHeld) m |= 4;
  if (input.attackPressed) m |= 8;
  if (input.downHeld) m |= 16;
  return m;
}

export function unpackInput(raw        )              {
  const mv = raw & 3;
  const out              = {
    moveDir: mv === 1 ? 1 : mv === 2 ? -1 : 0,
    jumpHeld: (raw & 4) !== 0,
    attackPressed: (raw & 8) !== 0,
  };
  if ((raw & 16) !== 0) out.downHeld = true;
  return out;
}

                                 
               
               
               
               
                 
                   
                    
                     
                           
                       
                      
                          
                              
                            
                          
 

                               
               
               
               
               
                                                         
                        
 

                                
                 
                                          
                          
                          
 

                                 
                             
                              
                      
                       
                   
                           
                   
                   
                       
                      
                      
                       
                       
                       
                        
                        
                           
                        
                          
                        
                        
                         
                         
                            
                           
                      
                     
                
                
                          
                          
 

                                    
               
                       
                        
                     
                    
                     
                     
                     
                         
                    
                                                                                         
 

export function createEmptyEvents()                 {
  return {
    leftAttackStarted: false,
    rightAttackStarted: false,
    leftJumped: false,
    rightJumped: false,
    ballHit: false,
    ballHitOwner: -1,
    ballHitX: 0,
    ballHitY: 0,
    ballHitSpeed: 0,
    ballHitDirX: 0,
    ballHitDirY: 0,
    arenaImpact: false,
    arenaImpactX: 0,
    arenaImpactY: 0,
    arenaImpactNx: 0,
    arenaImpactNy: 0,
    arenaImpactSpeed: 0,
    shieldImpact: false,
    shieldImpactSide: 0,
    shieldImpactX: 0,
    shieldImpactY: 0,
    shieldImpactNx: 0,
    shieldImpactNy: 0,
    shieldImpactSpeed: 0,
    brokenBlocksMask: 0,
    goalScored: false,
    goalSideHit: 0,
    goalX: 0,
    goalY: 0,
    positionsReset: false,
    matchWinner: -1,
  };
}

function makePlayer(posX        , facing        )                 {
  return {
    posX,
    posY: FLOOR_PLAYER_Y,
    velX: 0,
    velY: 0,
    facing,
    grounded: 1,
    isJumping: 0,
    canJumpCut: 0,
    airJumpAvailable: 1,
    prevJumpHeld: 0,
    coyoteTicks: 0,
    jumpBufferTicks: 0,
    attackCooldownTicks: 0,
    attackActiveTicks: 0,
    attackConnected: 0,
  };
}

function makeBlock()                {
  return {
    health: MAX_BLOCK_HEALTH,
    regenCarry: 0,
    lastDamagedTick: 0,
    damagedRecently: 0,
  };
}

export function createInitialState(rules                      )                    {
  const blocks                  = [];
  for (let i = 0; i < 10; i++) blocks.push(makeBlock());
  const state                    = {
    tick: 0,
    left: makePlayer(-SPAWN_X, 1),
    right: makePlayer(SPAWN_X, -1),
    ball: {
      posX: -BALL_SPAWN_X,
      posY: BALL_SPAWN_Y,
      velX: 0,
      velY: 0,
      owner: -1,
      activeGravity: 0,
    },
    leftScore: 0,
    rightScore: 0,
    winner: -1,
    servingSide: 0,
    countdownTicks: COUNTDOWN_TOTAL_TICKS,
    rules: cloneRules(rules),
    blocks,
  };
  return state;
}

export function resetMatch(s                   , rules                      )       {
  s.tick = 0;
  s.leftScore = 0;
  s.rightScore = 0;
  s.winner = -1;
  if (rules) s.rules = cloneRules(rules);
  for (let i = 0; i < 10; i++) s.blocks[i] = makeBlock();
  prepareServe(s, 0);
}

export function computeStateHash(s                   )         {
  let h = 2166136261 >>> 0;
  const mix = (v        )       => {
    h = Math.imul(h ^ (v >>> 0), 16777619) >>> 0;
  };
  mix(s.tick);
  mix(s.left.posX); mix(s.left.posY); mix(s.left.velX); mix(s.left.velY);
  mix(s.right.posX); mix(s.right.posY); mix(s.right.velX); mix(s.right.velY);
  mix(s.ball.posX); mix(s.ball.posY); mix(s.ball.velX); mix(s.ball.velY);
  mix(s.ball.owner);
  mix(s.leftScore); mix(s.rightScore); mix(s.winner + 1); mix(s.countdownTicks);
  mix(s.rules.targetScore);
  mix(s.rules.winByTwo ? 1 : 0);
  mix(s.rules.ballSpeedLevel);
  mix(s.rules.ballDamageLevel);
  mix(s.rules.wallRegenLevel);
  mix(s.rules.ballGravityLevel);
  for (let i = 0; i < 10; i++) mix(s.blocks[i] .health);
  return h >>> 0;
}

export function stepSim(s                   , leftInput             , rightInput             )                 {
  const ev = createEmptyEvents();
  s.tick++;

  if (s.winner >= 0) {
    s.left.velX = 0; s.left.velY = 0;
    s.right.velX = 0; s.right.velY = 0;
    return ev;
  }

  if (s.countdownTicks > 0) {
    s.countdownTicks--;
    s.left.velX = 0; s.left.velY = 0;
    s.right.velX = 0; s.right.velY = 0;
    s.left.prevJumpHeld = leftInput.jumpHeld ? 1 : 0;
    s.right.prevJumpHeld = rightInput.jumpHeld ? 1 : 0;
    return ev;
  }

  stepPlayer(s.left, leftInput, true, s, ev);
  stepPlayer(s.right, rightInput, false, s, ev);
  stepBall(s, ev);
  stepBlockRegen(s);
  return ev;
}

function stepPlayer(
  p                ,
  input             ,
  isLeft         ,
  s                   ,
  ev                ,
)       {
  const jumpPressed = input.jumpHeld && p.prevJumpHeld === 0;
  const jumpReleased = !input.jumpHeld && p.prevJumpHeld !== 0;
  p.prevJumpHeld = input.jumpHeld ? 1 : 0;

  if (jumpPressed) p.jumpBufferTicks = JUMP_BUF_MAX_TICKS;
  else if (p.jumpBufferTicks > 0) p.jumpBufferTicks--;

  if (input.moveDir !== 0) p.facing = input.moveDir;

  const gravLevel = clamp(s.rules.ballGravityLevel, 0, 10);
  const gravPct = BALL_GRAVITY_PCT[gravLevel] ?? 100;
  const isZeroG = gravPct === 0;

  if (isZeroG) {
    // Weightless Zero-G flight: Jump thrusts up, Down thrusts down, gentle drift when released
    p.grounded = p.posY <= FLOOR_PLAYER_Y + 64 ? 1 : 0;
    p.isJumping = 0;
    p.canJumpCut = 0;
    p.airJumpAvailable = 1;
    p.coyoteTicks = COYOTE_MAX_TICKS;
    p.jumpBufferTicks = 0;

    const targetVx = input.moveDir * MAX_RUN_SPEED;
    const changingDirX = targetVx !== 0 && p.velX !== 0 && (targetVx > 0) !== (p.velX > 0);
    const accelX = changingDirX ? TURN_ACCEL_TICK : targetVx !== 0 ? AIR_ACCEL_TICK : ZERO_G_DRAG_TICK;
    p.velX = moveTowards(p.velX, targetVx, accelX);

    const vertDir = (input.jumpHeld ? 1 : 0) - (input.downHeld ? 1 : 0);
    const targetVy = vertDir * ZERO_G_MAX_SPEED;
    const changingDirY = targetVy !== 0 && p.velY !== 0 && (targetVy > 0) !== (p.velY > 0);
    const accelY = changingDirY ? ZERO_G_THRUST_TICK : targetVy !== 0 ? ZERO_G_THRUST_TICK : ZERO_G_DRAG_TICK;
    p.velY = moveTowards(p.velY, targetVy, accelY);
  } else {
    // Grounded check
    const grounded = p.posY <= FLOOR_PLAYER_Y + 64 && p.velY <= 410;
    p.grounded = grounded ? 1 : 0;
    if (grounded) {
      p.coyoteTicks = COYOTE_MAX_TICKS;
      p.isJumping = 0;
      p.canJumpCut = 0;
      p.airJumpAvailable = 1;
    } else if (p.coyoteTicks > 0) {
      p.coyoteTicks--;
    }

    // Horizontal acceleration
    const targetVx = input.moveDir * MAX_RUN_SPEED;
    const changingDir = targetVx !== 0 && p.velX !== 0 && (targetVx > 0) !== (p.velX > 0);
    let accel        ;
    if (!grounded) {
      accel = changingDir ? TURN_ACCEL_TICK : targetVx !== 0 ? AIR_ACCEL_TICK : AIR_DECEL_TICK;
    } else {
      accel = changingDir ? TURN_ACCEL_TICK : targetVx !== 0 ? GROUND_ACCEL_TICK : GROUND_DECEL_TICK;
    }
    p.velX = moveTowards(p.velX, targetVx, accel);

    // Jump (scaled cleanly with gravity setting)
    const jumpPct = PLAYER_JUMP_PCT[gravLevel] ?? 100;
    const scaledJumpVel = Math.trunc((JUMP_VEL * jumpPct) / 100);
    const canGroundJump = p.coyoteTicks > 0;
    const canAirJump = !grounded && p.airJumpAvailable !== 0;
    if (p.jumpBufferTicks > 0 && (canGroundJump || canAirJump)) {
      if (!canGroundJump) p.airJumpAvailable = 0;
      p.velY = scaledJumpVel;
      p.isJumping = 1;
      p.canJumpCut = 1;
      p.coyoteTicks = 0;
      p.jumpBufferTicks = 0;
      if (isLeft) ev.leftJumped = true;
      else ev.rightJumped = true;

      if (!input.jumpHeld) {
        p.velY = Math.trunc((p.velY * JUMP_CUT_NUM) / 100);
        p.canJumpCut = 0;
      }
    } else if (jumpReleased && p.canJumpCut !== 0 && p.velY > 0) {
      p.velY = Math.trunc((p.velY * JUMP_CUT_NUM) / 100);
      p.canJumpCut = 0;
    }

    // Gravity
    const scaledGrav = Math.trunc((GRAVITY_TICK * gravPct) / 100);
    const maxFall = Math.trunc((MAX_FALL_SPEED * Math.max(60, gravPct)) / 100);
    if (!grounded || p.isJumping !== 0 || p.velY > 410) {
      p.velY -= scaledGrav;
      if (p.velY < -maxFall) p.velY = -maxFall;
    } else {
      p.velY = 0;
    }
  }

  // Integrate position (pos += vel / 60)
  p.posX += Math.trunc(p.velX / TICK_RATE);
  p.posY += Math.trunc(p.velY / TICK_RATE);

  // Clamp inside arena walls & intact shields
  let minX = -HALF_ARENA_X + PLAYER_HALF_W;
  let maxX = HALF_ARENA_X - PLAYER_HALF_W;
  const leftShieldRight = -SHIELD_CENTER_X + SHIELD_HALF_W + PLAYER_HALF_W;
  const rightShieldLeft = SHIELD_CENTER_X - SHIELD_HALF_W - PLAYER_HALF_W;
  if (hasIntactShieldAtY(s, 0, p.posY, PLAYER_HALF_H) && p.posX < leftShieldRight) {
    minX = leftShieldRight;
  }
  if (hasIntactShieldAtY(s, 1, p.posY, PLAYER_HALF_H) && p.posX > rightShieldLeft) {
    maxX = rightShieldLeft;
  }

  if (p.posX < minX) { p.posX = minX; if (p.velX < 0) p.velX = 0; }
  if (p.posX > maxX) { p.posX = maxX; if (p.velX > 0) p.velX = 0; }
  if (p.posY < FLOOR_PLAYER_Y) {
    p.posY = FLOOR_PLAYER_Y;
    if (p.velY < 0) p.velY = isZeroG ? Math.trunc((-p.velY * 65) / 100) : 0;
  }
  if (p.posY > CEIL_PLAYER_Y) {
    p.posY = CEIL_PLAYER_Y;
    if (p.velY > 0) p.velY = isZeroG ? -Math.max(16384, Math.trunc((p.velY * 70) / 100)) : 0;
  }

  // Attack timers
  if (p.attackCooldownTicks > 0) p.attackCooldownTicks--;
  if (p.attackActiveTicks > 0) p.attackActiveTicks--;

  if (input.attackPressed && p.attackCooldownTicks === 0) {
    p.attackCooldownTicks = ATTACK_COOLDOWN_MAX;
    p.attackActiveTicks = ATTACK_ACTIVE_MAX;
    p.attackConnected = 0;
    if (isLeft) ev.leftAttackStarted = true;
    else ev.rightAttackStarted = true;
  }

  // Punch hitbox overlap with ball
  if (p.attackActiveTicks > 0 && p.attackConnected === 0) {
    const boxX = p.posX + p.facing * HITBOX_OFFSET_X;
    const boxY = p.posY;
    const dx = Math.abs(s.ball.posX - boxX);
    const dy = Math.abs(s.ball.posY - boxY);
    if (dx <= HITBOX_HALF_W + BALL_RADIUS && dy <= HITBOX_HALF_H + BALL_RADIUS) {
      p.attackConnected = 1;
      applyBallPunch(s, p, isLeft ? 0 : 1, ev);
    }
  }
}

function applyBallPunch(
  s                   ,
  p                ,
  newOwner       ,
  ev                ,
)       {
  const stole = s.ball.owner >= 0 && s.ball.owner !== newOwner;
  s.ball.owner = newOwner;
  s.ball.activeGravity = 1;

  const spdPct = BALL_SPEED_PCT[clamp(s.rules.ballSpeedLevel, 1, 10)] ?? 100;
  const baseLaunch = Math.trunc((BASE_LAUNCH_SPEED * spdPct) / 100);
  const flatPunch = Math.trunc((FLAT_PUNCH_SPEED * spdPct) / 100);
  const maxBallSpeed = Math.trunc((BALL_MAX_SPEED * Math.max(100, spdPct)) / 100);

  const curSpeed = magnitude(s.ball.velX, s.ball.velY);
  const multPercent = stole ? 12 : 9;
  const gained = flatPunch + Math.trunc((curSpeed * multPercent) / 100);
  let launchSpeed = curSpeed < 410 ? baseLaunch : Math.max(baseLaunch, curSpeed + gained);
  launchSpeed = clamp(launchSpeed, BALL_MIN_SPEED, maxBallSpeed);

  // Launch direction: balanced vertical angle (~52 deg straight up/down, ~60 deg pull-back)
  // while keeping grounded flat shots crisp and always launching forward.
  let dirX = p.facing * 2662; // 0.65 * 4096
  let dirY = 0;
  const momMag = magnitude(p.velX, p.velY);
  if (momMag > 410) {
    dirX += Math.trunc((p.velX * 1720) / momMag); // 0.42 * 4096
    dirY += Math.trunc((p.velY * 3359) / momMag); // 0.82 * 4096
  } else {
    dirY += 410; // 0.1
  }

  if (s.ball.posY < LOW_BALL_FLOOR_Y && dirY < 1720) dirY = 1720; // 0.42
  else if (p.grounded !== 0 && dirY < 655) dirY = 655; // 0.16

  const dirMag = Math.max(1, magnitude(dirX, dirY));
  s.ball.velX = Math.trunc((dirX * launchSpeed) / dirMag);
  s.ball.velY = Math.trunc((dirY * launchSpeed) / dirMag);

  ev.ballHit = true;
  ev.ballHitOwner = newOwner;
  ev.ballHitX = s.ball.posX;
  ev.ballHitY = s.ball.posY;
  ev.ballHitSpeed = launchSpeed;
  ev.ballHitDirX = dirX / dirMag;
  ev.ballHitDirY = dirY / dirMag;
}

function stepBall(s                   , ev                )       {
  const gravPct = BALL_GRAVITY_PCT[clamp(s.rules.ballGravityLevel, 0, 10)] ?? 100;
  if (s.ball.activeGravity !== 0 && gravPct > 0) {
    s.ball.velY -= Math.trunc((BALL_GRAVITY_TICK * gravPct) / 100);
  }

  // Gentle momentum decay (~0.035/s -> 0.058% per 60Hz tick)
  s.ball.velX = Math.trunc((s.ball.velX * 9994) / 10000);
  s.ball.velY = Math.trunc((s.ball.velY * 9994) / 10000);

  const spdPct = BALL_SPEED_PCT[clamp(s.rules.ballSpeedLevel, 1, 10)] ?? 100;
  const maxBallSpeed = Math.trunc((BALL_MAX_SPEED * Math.max(100, spdPct)) / 100);
  let speed = magnitude(s.ball.velX, s.ball.velY);
  if (speed > maxBallSpeed) {
    s.ball.velX = Math.trunc((s.ball.velX * maxBallSpeed) / speed);
    s.ball.velY = Math.trunc((s.ball.velY * maxBallSpeed) / speed);
    speed = maxBallSpeed;
  }

  const minY = -HALF_ARENA_Y + BALL_RADIUS;
  const maxY = HALF_ARENA_Y - BALL_RADIUS;

  for (let sub = 0; sub < 2; sub++) {
    s.ball.posX += Math.trunc(s.ball.velX / (TICK_RATE * 2));
    s.ball.posY += Math.trunc(s.ball.velY / (TICK_RATE * 2));

    if (s.ball.posY < minY) {
      s.ball.posY = minY;
      if (s.ball.velY < 0) {
        s.ball.velY = -s.ball.velY;
        ev.arenaImpact = true;
        ev.arenaImpactX = s.ball.posX;
        ev.arenaImpactY = minY - BALL_RADIUS;
        ev.arenaImpactNx = 0;
        ev.arenaImpactNy = 1;
        ev.arenaImpactSpeed = speed;
      }
    }
    if (s.ball.posY > maxY) {
      s.ball.posY = maxY;
      if (s.ball.velY > 0) {
        s.ball.velY = -s.ball.velY;
        ev.arenaImpact = true;
        ev.arenaImpactX = s.ball.posX;
        ev.arenaImpactY = maxY + BALL_RADIUS;
        ev.arenaImpactNx = 0;
        ev.arenaImpactNy = -1;
        ev.arenaImpactSpeed = speed;
      }
    }

    if (checkShieldCollisions(s, ev)) continue;

    if (s.ball.posX <= -GOAL_TRIGGER_X) {
      scoreGoal(s, 0, ev);
      return;
    }
    if (s.ball.posX >= GOAL_TRIGGER_X) {
      scoreGoal(s, 1, ev);
      return;
    }
  }
}

function checkShieldCollisions(s                   , ev                )          {
  for (let i = 0; i < 10; i++) {
    const block = s.blocks[i] ;
    if (block.health <= 0) continue;

    const side        = i < 5 ? 0 : 1;
    const idxOnSide = i < 5 ? i : i - 5;
    const bx = side === 0 ? -SHIELD_CENTER_X : SHIELD_CENTER_X;
    const by = SHIELD_BASE_Y + idxOnSide * SHIELD_STEP_Y;

    const dx = Math.abs(s.ball.posX - bx);
    const dy = Math.abs(s.ball.posY - by);
    if (dx > SHIELD_HALF_W + BALL_RADIUS || dy > SHIELD_HALF_H + BALL_RADIUS) continue;

    const bounceXDir = side === 0 ? 1 : -1;
    s.ball.posX = side === 0
      ? bx + SHIELD_HALF_W + BALL_RADIUS + 4
      : bx - SHIELD_HALF_W - BALL_RADIUS - 4;

    const canDamage = s.ball.owner >= 0 && s.ball.owner !== side;
    if (!canDamage) {
      const spd = magnitude(s.ball.velX, s.ball.velY);
      if ((side === 0 && s.ball.velX < 0) || (side === 1 && s.ball.velX > 0)) {
        s.ball.velX = -s.ball.velX;
      }
      ev.arenaImpact = true;
      ev.arenaImpactX = bx + bounceXDir * SHIELD_HALF_W;
      ev.arenaImpactY = s.ball.posY;
      ev.arenaImpactNx = bounceXDir;
      ev.arenaImpactNy = 0;
      ev.arenaImpactSpeed = spd;
      return true;
    }

    const speed = magnitude(s.ball.velX, s.ball.velY);
    const ratioQ12 = Math.trunc((speed * ONE) / 57344); // speed / 14.0 in Q12
    const r2 = Math.trunc((ratioQ12 * ratioQ12) / ONE);
    const r25 = Math.trunc((r2 * intSqrt(ratioQ12 * ONE)) / ONE);
    const dmgPct = BALL_DAMAGE_PCT[clamp(s.rules.ballDamageLevel, 1, 10)] ?? 100;
    const rawDmg = 9 + Math.trunc((r25 * 14) / ONE);
    const dmg = Math.max(1, Math.trunc((rawDmg * dmgPct) / 100));

    block.health = Math.max(0, block.health - dmg);
    block.lastDamagedTick = s.tick & 0xffff;
    block.damagedRecently = 1;
    block.regenCarry = 0;

    ev.shieldImpact = true;
    ev.shieldImpactSide = side;
    ev.shieldImpactX = bx;
    ev.shieldImpactY = by;
    ev.shieldImpactNx = bounceXDir;
    ev.shieldImpactNy = 0;
    ev.shieldImpactSpeed = speed;

    if (block.health <= 0) ev.brokenBlocksMask |= 1 << i;

    // Gentle AoE splash to immediate neighbors on super-fast shield impacts (>= 30.0)
    if (speed >= SHIELD_AOE_SPEED) {
      const sideStart = side === 0 ? 0 : 5;
      const applySplash = (offset        )       => {
        const nLocal = idxOnSide + offset;
        if (nLocal < 0 || nLocal >= 5) return;
        const nIdx = sideStart + nLocal;
        const nb = s.blocks[nIdx] ;
        if (nb.health <= 0) return;
        const splashDmg = Math.max(1, Math.trunc((dmg * 22) / 100));
        nb.health = Math.max(0, nb.health - splashDmg);
        nb.lastDamagedTick = s.tick & 0xffff;
        nb.damagedRecently = 1;
        nb.regenCarry = 0;
        if (nb.health <= 0) ev.brokenBlocksMask |= 1 << nIdx;
      };
      applySplash(-1);
      applySplash(1);
    }

    s.ball.owner = side;
    const vertOffQ12 = clamp(Math.trunc(((s.ball.posY - by) * ONE) / SHIELD_HALF_H), -ONE, ONE);
    const rx = bounceXDir * Math.max(1843, Math.trunc((Math.abs(s.ball.velX) * ONE) / Math.max(1, speed)));
    const ry = Math.trunc((s.ball.velY * ONE) / Math.max(1, speed)) + Math.trunc((vertOffQ12 * 35) / 100);
    const rMag = Math.max(1, magnitude(rx, ry));
    s.ball.velX = Math.trunc((rx * SHIELD_BOUNCE_SPEED) / rMag);
    s.ball.velY = Math.trunc((ry * SHIELD_BOUNCE_SPEED) / rMag);
    return true;
  }
  return false;
}

function scoreGoal(s                   , goalSideHit       , ev                )       {
  ev.goalScored = true;
  ev.goalSideHit = goalSideHit;
  ev.goalX = s.ball.posX;
  ev.goalY = s.ball.posY;

  if (goalSideHit === 0) s.rightScore++;
  else s.leftScore++;

  const winner = checkMatchWinner(s.leftScore, s.rightScore, s.rules);
  if (winner >= 0) {
    s.winner = winner;
    ev.matchWinner = winner;
    s.countdownTicks = 0;
    return;
  }

  ev.positionsReset = true;
  const start = goalSideHit === 0 ? 0 : 5;
  for (let i = start; i < start + 5; i++) s.blocks[i] = makeBlock();

  prepareServe(s, goalSideHit);
}

function stepBlockRegen(s                   )       {
  const regenPct = WALL_REGEN_PCT[clamp(s.rules.wallRegenLevel, 0, 10)] ?? 100;
  if (regenPct <= 0) return;
  const baseRegen = Math.trunc((BASE_REGEN_PER_TICK_Q12 * regenPct) / 100);

  for (let i = 0; i < 10; i++) {
    const b = s.blocks[i] ;
    if (b.health <= 0 || b.health >= MAX_BLOCK_HEALTH) continue;

    if (b.damagedRecently !== 0) {
      const elapsed = ((s.tick & 0xffff) - b.lastDamagedTick) & 0xffff;
      if (elapsed < REGEN_DELAY_TICKS) continue;
      b.damagedRecently = 0;
    }

    const lead = i < 5 ? s.leftScore - s.rightScore : s.rightScore - s.leftScore;
    const denom = lead > 0 ? 10 + lead * 6 : 10;
    const regenTick = Math.max(
      Math.trunc((baseRegen * 15) / 100),
      Math.trunc((baseRegen * 10) / denom),
    );

    let carry = b.regenCarry + regenTick;
    if (carry >= ONE) {
      const heal = carry >> SHIFT;
      carry &= ONE - 1;
      b.health = Math.min(MAX_BLOCK_HEALTH, b.health + heal);
    }
    b.regenCarry = carry;
  }
}

export function prepareServe(s                   , servingSide       )       {
  s.servingSide = servingSide;
  s.countdownTicks = COUNTDOWN_TOTAL_TICKS;
  s.left = makePlayer(-SPAWN_X, 1);
  s.right = makePlayer(SPAWN_X, -1);
  s.ball = {
    posX: servingSide === 0 ? -BALL_SPAWN_X : BALL_SPAWN_X,
    posY: BALL_SPAWN_Y,
    velX: 0,
    velY: 0,
    owner: -1,
    activeGravity: 0,
  };
}

function hasIntactShieldAtY(s                   , side       , y        , halfH        )          {
  const start = side === 0 ? 0 : 5;
  for (let i = 0; i < 5; i++) {
    if (s.blocks[start + i] .health <= 0) continue;
    const by = SHIELD_BASE_Y + i * SHIELD_STEP_Y;
    if (Math.abs(y - by) <= SHIELD_HALF_H + halfH) return true;
  }
  return false;
}

function moveTowards(current        , target        , maxDelta        )         {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function clamp(v        , lo        , hi        )         {
  return v < lo ? lo : v > hi ? hi : v;
}

export function magnitude(x        , y        )         {
  return intSqrt(x * x + y * y);
}

function intSqrt(n        )         {
  if (n <= 0) return 0;
  let x = Math.trunc(n);
  let y = Math.trunc((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.trunc((x + Math.trunc(n / x)) / 2);
  }
  return x;
}
