// Heuristic AI controller for Punchball (Left side=0 or Right side=1).
// Easy/Normal use fixed-horizon prediction; Hard uses an earliest-reachable intercept solver,
// jump-height control (jump-cut), and vertical shot aiming toward the weakest/broken opponent shield.

import {
  BALL_RADIUS,
  HITBOX_HALF_H,
  HITBOX_HALF_W,
  HITBOX_OFFSET_X,
  SHIELD_BASE_Y,
  SHIELD_STEP_Y,
  toFloat,
                   
                         
} from './sim.js?v=7956201898';

                                                      

                     
                                
                                  
                                 
                              
                                 
                                   
                                  
 

const PROFILES                                  = {
  Easy: {
    reactionTime: 0.72,
    predictionTime: 0.08,
    positionError: 2.2,
    aggression: 0.18,
    mistakeChance: 0.42,
    reflexHitChance: 0.14,
    attackCooldown: 0.95,
  },
  Normal: {
    reactionTime: 0.26,
    predictionTime: 0.38,
    positionError: 0.72,
    aggression: 0.55,
    mistakeChance: 0.14,
    reflexHitChance: 0.48,
    attackCooldown: 0.42,
  },
  Hard: {
    reactionTime: 0.085,
    predictionTime: 0.9,
    positionError: 0.14,
    aggression: 0.9,
    mistakeChance: 0.03,
    reflexHitChance: 0.82,
    attackCooldown: 0.4,
  },
};

                          
                           
                           
                          
                        
                       
                         
                             
                         
 

export function createAiState(difficulty               = 'Normal')          {
  return {
    difficulty,
    nextDecisionTime: 0,
    desiredMove: 0,
    jumpHeldUntil: 0,
    nextJumpTime: 0,
    nextAttackTime: 0,
    nextReflexRollTime: 0,
    jumpsAttempted: 0,
  };
}

function stepBallPreview(
  px        ,
  py        ,
  vx        ,
  vy        ,
  activeGravity         ,
  dt        ,
)                                   {
  if (activeGravity) vy -= 2.943 * dt; // 0.30 * 9.81
  const decay = Math.exp(-0.035 * dt);
  vx *= decay;
  vy *= decay;
  px += vx * dt;
  py += vy * dt;
  const floor = -5.36;
  const ceiling = 5.36;
  const leftWall = -9.95;
  const rightWall = 9.95;
  if (py < floor) {
    py = floor + (floor - py);
    vy = Math.abs(vy);
  } else if (py > ceiling) {
    py = ceiling - (py - ceiling);
    vy = -Math.abs(vy);
  }
  if (px < leftWall) {
    px = leftWall + (leftWall - px);
    vx = Math.abs(vx);
  } else if (px > rightWall) {
    px = rightWall - (px - rightWall);
    vx = -Math.abs(vx);
  }
  return [px, py, vx, vy];
}

function predictBall(
  px        ,
  py        ,
  vx        ,
  vy        ,
  activeGravity         ,
  duration        ,
)                   {
  if (!activeGravity && vx * vx + vy * vy < 0.01) return [px, py];
  const step = 0.04;
  let elapsed = 0;
  while (elapsed < duration) {
    [px, py, vx, vy] = stepBallPreview(px, py, vx, vy, activeGravity, step);
    elapsed += step;
  }
  return [px, py];
}

/**
 * Finds the earliest future ball position reachable by a player running at ~17 u/s.
 */
function findEarliestIntercept(
  bx        ,
  by        ,
  bvx        ,
  bvy        ,
  activeGravity         ,
  playerX        ,
  attackDir        ,
  maxHorizon        ,
)                                      {
  const standOffset = -attackDir * 0.78;
  if (!activeGravity && bvx * bvx + bvy * bvy < 0.05) {
    return { x: bx + standOffset, y: by, t: Math.abs(bx + standOffset - playerX) / 17 };
  }

  let px = bx, py = by, vx = bvx, vy = bvy;
  const step = 0.025;
  let best = { x: bx + standOffset, y: by, t: maxHorizon };
  let bestScore = Infinity;

  for (let t = step; t <= maxHorizon; t += step) {
    [px, py, vx, vy] = stepBallPreview(px, py, vx, vy, activeGravity, step);
    const desiredX = Math.max(-9.1, Math.min(9.1, px + standOffset));
    const horizDist = Math.abs(desiredX - playerX);
    const maxReachX = 16.8 * t + 1.15;
    if (horizDist <= maxReachX) {
      return { x: desiredX, y: py, t };
    }
    const deficit = horizDist - maxReachX;
    if (deficit < bestScore) {
      bestScore = deficit;
      best = { x: desiredX, y: py, t };
    }
  }
  return best;
}

/** Picks the Y coordinate of the opponent's broken or lowest-HP shield block to aim at. */
function findOpponentWeakY(sim                   , side       )         {
  const oppStart = side === 0 ? 5 : 0;
  let bestIdx = 2;
  let bestHp = Infinity;
  for (let i = 0; i < 5; i++) {
    const hp = sim.blocks[oppStart + i] .health;
    if (hp < bestHp) {
      bestHp = hp;
      bestIdx = i;
    }
  }
  return toFloat(SHIELD_BASE_Y + bestIdx * SHIELD_STEP_Y);
}

function updateHardAi(
  ai         ,
  sim                   ,
  side       ,
  nowSeconds        ,
  rng              ,
)              {
  const profile = PROFILES.Hard;
  const p = side === 0 ? sim.left : sim.right;
  const attackDir         = side === 0 ? 1 : -1;

  const bx = toFloat(sim.ball.posX);
  const by = toFloat(sim.ball.posY);
  const bvx = toFloat(sim.ball.velX);
  const bvy = toFloat(sim.ball.velY);
  const px = toFloat(p.posX);
  const py = toFloat(p.posY);
  const pvy = toFloat(p.velY);

  if (p.grounded !== 0) ai.jumpsAttempted = 0;

  // Periodic decision tick (human-like 85ms reaction instead of frame-0 robot)
  if (nowSeconds >= ai.nextDecisionTime) {
    ai.nextDecisionTime = nowSeconds + profile.reactionTime;

    const intercept = findEarliestIntercept(
      bx,
      by,
      bvx,
      bvy,
      sim.ball.activeGravity !== 0,
      px,
      attackDir,
      0.9,
    );

    // Don't camp inside the opponent's goal wall; pull back to midfield after launching a shot
    const ballOwnedByUs = sim.ball.owner === side;
    const ballHeadingToOpponent = ballOwnedByUs && (side === 1 ? bvx < -6 && bx < 0 : bvx > 6 && bx > 0);
    const maxPushX = side === 1 ? -6.8 : 6.8;
    const clampedInterceptX = side === 1
      ? Math.max(maxPushX, intercept.x)
      : Math.min(maxPushX, intercept.x);
    const targetX = ballHeadingToOpponent ? -attackDir * 3.2 : clampedInterceptX;

    const dxTarget = targetX - px;
    ai.desiredMove = Math.abs(dxTarget) < 0.16 ? 0 : (dxTarget > 0 ? 1 : -1);

    // Jump toward intercept or nearby high ball, ensuring a clean 0->1 rising edge
    const nearBallHigh = by > py + 0.65 && Math.abs(bx - px) < 2.8;
    const interceptHigh = intercept.y > py + 0.55 && Math.abs(clampedInterceptX - px) < 3.4 && intercept.t < 0.45;
    if (!ballHeadingToOpponent && (nearBallHigh || interceptHigh) && ai.jumpsAttempted < 2 && nowSeconds >= ai.nextJumpTime) {
      const targetY = nearBallHigh ? by : intercept.y;
      const canUseJump = p.grounded !== 0 || (pvy < 6 && py < targetY - 0.45);
      if (canUseJump && p.prevJumpHeld === 0) {
        const climb = Math.max(0.5, targetY - py);
        ai.jumpHeldUntil = nowSeconds + Math.min(0.24, 0.08 + climb * 0.042);
        ai.nextJumpTime = nowSeconds + 0.22;
        ai.jumpsAttempted++;
      }
    }
  }

  // Release jump once timer expires OR when we reach the ball's height (jump-cut)
  let jumpHeld = nowSeconds < ai.jumpHeldUntil;
  if (jumpHeld && p.grounded !== 0 && pvy <= 0.1 && p.prevJumpHeld !== 0) {
    // Force a 1-tick release on landing so the next jump gets a fresh rising edge
    jumpHeld = false;
    ai.jumpHeldUntil = 0;
  } else if (jumpHeld && py >= by - 0.1 && pvy > 4) {
    jumpHeld = false;
    ai.jumpHeldUntil = 0;
  }

  // Reflex punch with weak-shield vertical aiming and human-beatable cooldown/chance
  let moveDir             = ai.desiredMove;
  let attackPressed = false;
  const reachX = toFloat(HITBOX_HALF_W + BALL_RADIUS) - 0.05;
  const reachY = toFloat(HITBOX_HALF_H + BALL_RADIUS) - 0.05;
  const boxCenterX = px + attackDir * toFloat(HITBOX_OFFSET_X);
  const inHitbox = Math.abs(bx - boxCenterX) <= reachX && Math.abs(by - py) <= reachY;

  if (inHitbox && p.attackCooldownTicks === 0 && nowSeconds >= ai.nextAttackTime) {
    moveDir = attackDir;
    if (nowSeconds >= ai.nextReflexRollTime) {
      if (rng() < profile.reflexHitChance) {
        const weakY = findOpponentWeakY(sim, side);
        if (weakY > by + 1.8 && p.grounded !== 0 && p.prevJumpHeld === 0) {
          jumpHeld = true;
          ai.jumpHeldUntil = nowSeconds + 0.12;
        }
        attackPressed = true;
        ai.nextAttackTime = nowSeconds + profile.attackCooldown;
      } else {
        ai.nextReflexRollTime = nowSeconds + 0.18;
      }
    }
  }

  if (sim.rules.ballGravityLevel === 0) {
    // Zero-G AI: fly vertically toward target ball height
    const dy = by - py;
    if (dy > 0.45) {
      jumpHeld = true;
    } else if (dy < -0.45) {
      jumpHeld = false;
    }
    return {
      moveDir,
      jumpHeld,
      attackPressed,
      ...(dy < -0.45 ? { downHeld: true } : {}),
    };
  }

  return { moveDir, jumpHeld, attackPressed };
}

export function updateAi(
  ai         ,
  sim                   ,
  side       ,
  nowSeconds        ,
  rng               = Math.random,
)              {
  // Stay idle during countdown so jump/attack timers never fire while locked
  if (sim.countdownTicks > 0) {
    ai.desiredMove = 0;
    ai.jumpHeldUntil = 0;
    ai.nextJumpTime = 0;
    ai.nextDecisionTime = 0;
    ai.jumpsAttempted = 0;
    return { moveDir: 0, jumpHeld: false, attackPressed: false };
  }

  if (ai.difficulty === 'Hard') {
    return updateHardAi(ai, sim, side, nowSeconds, rng);
  }

  const profile = PROFILES[ai.difficulty];
  const p = side === 0 ? sim.left : sim.right;
  const attackDir         = side === 0 ? 1 : -1;

  const ballX = toFloat(sim.ball.posX);
  const ballY = toFloat(sim.ball.posY);
  const ballVx = toFloat(sim.ball.velX);
  const ballVy = toFloat(sim.ball.velY);
  const playerX = toFloat(p.posX);
  const playerY = toFloat(p.posY);

  if (p.grounded !== 0) ai.jumpsAttempted = 0;

  let attackPressed = false;
  let moveOverride                    = null;

  if (nowSeconds >= ai.nextDecisionTime) {
    ai.nextDecisionTime = nowSeconds + profile.reactionTime;

    const [predX, predY] = predictBall(
      ballX,
      ballY,
      ballVx,
      ballVy,
      sim.ball.activeGravity !== 0,
      profile.predictionTime,
    );

    const ballIsIdle = ballVx * ballVx + ballVy * ballVy < 0.3;
    const threateningOwnGoal = side === 1
      ? (ballVx > 0.25 || ballX > 2.5)
      : (ballVx < -0.25 || ballX < -2.5);
    const pursueAttack = ballIsIdle || threateningOwnGoal || rng() < profile.aggression;

    let targetX        ;
    if (pursueAttack) {
      const error = (rng() * 2 - 1) * profile.positionError;
      const standOffset = -attackDir * 0.95;
      targetX = Math.max(-8.8, Math.min(8.8, predX + standOffset + error));
    } else {
      targetX = side === 1 ? 6.8 : -6.8;
    }

    const horizError = targetX - playerX;
    let move             = Math.abs(horizError) < 0.2 ? 0 : (horizError > 0 ? 1 : -1);
    if (rng() < profile.mistakeChance) {
      move = rng() < 0.5 ? 0 : (move === 1 ? -1 : move === -1 ? 1 : 0);
    }
    ai.desiredMove = move;

    const nearBallHigh = ballY > playerY + 0.65 && Math.abs(ballX - playerX) < 2.6;
    const predBallHigh = predY > playerY + 0.75 && Math.abs(predX - playerX) < 3.2;
    if (
      (nearBallHigh || predBallHigh) &&
      ai.jumpsAttempted < 2 &&
      nowSeconds >= ai.nextJumpTime &&
      rng() >= profile.mistakeChance
    ) {
      const aimY = nearBallHigh ? ballY : predY;
      const t = Math.max(0, Math.min(1, (aimY - (playerY + 0.65)) / 3.25));
      ai.jumpHeldUntil = nowSeconds + 0.1 + 0.14 * t;
      ai.nextJumpTime = nowSeconds + 0.26;
      ai.jumpsAttempted++;
    }
  }

  const ballDeltaY = ballY - playerY;
  const reachX = toFloat(HITBOX_HALF_W + BALL_RADIUS) - 0.05;
  const reachY = toFloat(HITBOX_HALF_H + BALL_RADIUS) - 0.05;
  const boxCenterX = playerX + attackDir * toFloat(HITBOX_OFFSET_X);
  const inAttackHitbox = Math.abs(ballX - boxCenterX) <= reachX && Math.abs(ballDeltaY) <= reachY;

  if (inAttackHitbox && p.attackCooldownTicks === 0 && nowSeconds >= ai.nextAttackTime) {
    moveOverride = attackDir;
    if (nowSeconds >= ai.nextReflexRollTime) {
      if (rng() < profile.reflexHitChance) {
        attackPressed = true;
        ai.nextAttackTime = nowSeconds + profile.attackCooldown;
      } else {
        ai.nextReflexRollTime = nowSeconds + (ai.difficulty === 'Easy' ? 0.38 : 0.24);
      }
    }
  }

  if (sim.rules.ballGravityLevel === 0) {
    const dy = ballY - playerY;
    return {
      moveDir: moveOverride ?? ai.desiredMove,
      jumpHeld: dy > 0.55,
      attackPressed,
      ...(dy < -0.55 ? { downHeld: true } : {}),
    };
  }

  return {
    moveDir: moveOverride ?? ai.desiredMove,
    jumpHeld: nowSeconds < ai.jumpHeldUntil,
    attackPressed,
  };
}
