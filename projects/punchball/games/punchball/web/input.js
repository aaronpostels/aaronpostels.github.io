// 1:1 port of PlayerInputSource.cs for Keyboard, Mouse, Web Gamepad API, and Mobile Touch.

import { TouchModalityWatcher } from '../../../packages/runtime/VirtualPad.js?v=d52a89891c';
                                                 

const STICK_RADIUS = 38;
const STICK_FOLLOW_RADIUS = 48;
const STICK_DEADZONE_X = 0.2;
const STICK_JUMP_Y = -0.45;
const STICK_DOWN_Y = 0.48;
const SWIPE_HYSTERESIS_PX = 5;

                                             

                                 
                
                 
                     
                     
                     
                      
                      
                       
                       
                     
                     
                       
 

                                   
                      
                    
                    
                        
                        
                       
                     
                     
                     
                     
                     
                     
                         
                          
                           
 

export function computeTouchPadLayout(width        , height        )                 {
  const w = Math.max(320, width);
  const h = Math.max(240, height);
  const buttonSize = 58;
  const punchCenterX = w - 54;
  const punchCenterY = h - 84;
  const jumpCenterX = w - 144;
  const jumpCenterY = h - 60;
  return {
    width: w,
    height: h,
    stickRestX: 80,
    stickRestY: h - 76,
    buttonSize,
    jumpCenterX,
    jumpCenterY,
    punchCenterX,
    punchCenterY,
    actionMinX: Math.max(w * 0.5, jumpCenterX - 108),
    actionMinY: Math.max(76, Math.min(jumpCenterY, punchCenterY) - 108),
    pauseHitSize: 74,
  };
}

function clamp(v        , min        , max        )         {
  return Math.max(min, Math.min(max, v));
}

export class PunchballTouchPad {
          layout                ;
          stickPointerId                = null;
          stickBaseX = 0;
          stickBaseY = 0;
          stickCurX = 0;
          stickCurY = 0;
          rightPointers = new Map                              ();
          pausePointerId                = null;
          pendingPunchTap = false;
          pendingJumpTap = false;
          pendingPauseTap = false;

  constructor(width = 844, height = 390) {
    this.layout = computeTouchPadLayout(width, height);
    this.stickBaseX = this.layout.stickRestX;
    this.stickBaseY = this.layout.stickRestY;
    this.stickCurX = this.stickBaseX;
    this.stickCurY = this.stickBaseY;
  }

  setViewport(width        , height        )                 {
    this.layout = computeTouchPadLayout(width, height);
    if (this.stickPointerId === null) {
      this.stickBaseX = this.layout.stickRestX;
      this.stickBaseY = this.layout.stickRestY;
      this.stickCurX = this.stickBaseX;
      this.stickCurY = this.stickBaseY;
    }
    return this.layout;
  }

  getLayout()                 {
    return this.layout;
  }

  hasPointer(pointerId        )          {
    return (
      this.stickPointerId === pointerId ||
      this.pausePointerId === pointerId ||
      this.rightPointers.has(pointerId)
    );
  }

          pickRightButton(x        , y        , current                      )                       {
    const l = this.layout;
    if (x < l.actionMinX || x > l.width || y < l.actionMinY || y > l.height) {
      return null;
    }
    const dJump = Math.hypot(x - l.jumpCenterX, y - l.jumpCenterY);
    const dPunch = Math.hypot(x - l.punchCenterX, y - l.punchCenterY);
    if (current === 'jump') {
      return dPunch + SWIPE_HYSTERESIS_PX < dJump ? 'punch' : 'jump';
    }
    if (current === 'punch') {
      return dJump + SWIPE_HYSTERESIS_PX < dPunch ? 'jump' : 'punch';
    }
    return dJump <= dPunch ? 'jump' : 'punch';
  }

          activateButton(btn                      )       {
    if (btn === 'punch') this.pendingPunchTap = true;
    else if (btn === 'jump') this.pendingJumpTap = true;
  }

  pointerDown(pointerId        , x        , y        )       {
    const l = this.layout;
    if (x < l.width * 0.5) {
      if (this.stickPointerId === null) {
        this.stickPointerId = pointerId;
        this.stickBaseX = x;
        this.stickBaseY = y;
        this.stickCurX = x;
        this.stickCurY = y;
      }
      return;
    }

    if (x >= l.width - l.pauseHitSize && y <= l.pauseHitSize) {
      this.pausePointerId = pointerId;
      this.pendingPauseTap = true;
      return;
    }

    const btn = this.pickRightButton(x, y, null);
    this.rightPointers.set(pointerId, btn);
    this.activateButton(btn);
  }

  pointerMove(pointerId        , x        , y        )       {
    if (pointerId === this.stickPointerId) {
      const l = this.layout;
      const dx = x - this.stickBaseX;
      const dy = y - this.stickBaseY;
      const dist = Math.hypot(dx, dy);
      if (dist > STICK_FOLLOW_RADIUS) {
        const pull = (dist - STICK_FOLLOW_RADIUS) / dist;
        this.stickBaseX = clamp(this.stickBaseX + dx * pull, 16, l.width * 0.5);
        this.stickBaseY = clamp(this.stickBaseY + dy * pull, 16, l.height - 16);
      }
      this.stickCurX = x;
      this.stickCurY = y;
      if ((y - this.stickBaseY) / STICK_RADIUS <= STICK_JUMP_Y) {
        this.pendingJumpTap = true;
      }
      return;
    }

    if (this.rightPointers.has(pointerId)) {
      const prev = this.rightPointers.get(pointerId) ?? null;
      const next = this.pickRightButton(x, y, prev);
      if (next !== prev) {
        this.rightPointers.set(pointerId, next);
        this.activateButton(next);
      }
    }
  }

  pointerUp(pointerId        )       {
    if (pointerId === this.stickPointerId) {
      this.stickPointerId = null;
      this.stickBaseX = this.layout.stickRestX;
      this.stickBaseY = this.layout.stickRestY;
      this.stickCurX = this.stickBaseX;
      this.stickCurY = this.stickBaseY;
      return;
    }
    if (pointerId === this.pausePointerId) {
      this.pausePointerId = null;
      return;
    }
    this.rightPointers.delete(pointerId);
  }

  snapshot()                   {
    const stickActive = this.stickPointerId !== null;
    const dx = stickActive ? this.stickCurX - this.stickBaseX : 0;
    const dy = stickActive ? this.stickCurY - this.stickBaseY : 0;
    const moveX = clamp(dx / STICK_RADIUS, -1, 1);
    const moveY = clamp(dy / STICK_RADIUS, -1, 1);
    const moveDir             =
      moveX < -STICK_DEADZONE_X ? -1 : moveX > STICK_DEADZONE_X ? 1 : 0;
    const stickJumpHeld = stickActive && moveY <= STICK_JUMP_Y;
    const downHeld = stickActive && moveY >= STICK_DOWN_Y;

    let jumpButtonDown = false;
    let punchButtonDown = false;
    for (const btn of this.rightPointers.values()) {
      if (btn === 'jump') jumpButtonDown = true;
      else if (btn === 'punch') punchButtonDown = true;
    }

    const knobDist = Math.hypot(dx, dy);
    const knobScale = knobDist > STICK_RADIUS ? STICK_RADIUS / knobDist : 1;
    return {
      moveDir,
      jumpHeld: stickJumpHeld || jumpButtonDown || this.pendingJumpTap,
      downHeld,
      punchPressed: this.pendingPunchTap,
      pausePressed: this.pendingPauseTap,
      stickActive,
      stickBaseX: this.stickBaseX,
      stickBaseY: this.stickBaseY,
      stickKnobX: this.stickBaseX + dx * knobScale,
      stickKnobY: this.stickBaseY + dy * knobScale,
      stickMoveX: moveX,
      stickMoveY: moveY,
      stickJumpHeld,
      jumpButtonDown,
      punchButtonDown,
    };
  }

  consumeFrameEdges()       {
    this.pendingPunchTap = false;
    this.pendingJumpTap = false;
    this.pendingPauseTap = false;
  }

  reset()       {
    this.stickPointerId = null;
    this.pausePointerId = null;
    this.rightPointers.clear();
    this.pendingPunchTap = false;
    this.pendingJumpTap = false;
    this.pendingPauseTap = false;
    this.stickBaseX = this.layout.stickRestX;
    this.stickBaseY = this.layout.stickRestY;
    this.stickCurX = this.stickBaseX;
    this.stickCurY = this.stickBaseY;
  }
}

export class InputCollector {
          target        ;
          keysDown = new Set        ();
          keysPressed = new Set        ();
          mouseLeftPressed = false;
          prevPadButtons = new Map                   ();

          modalityWatcher                      ;
          onModalityChange                                          ;
          matchActive = false;
          touchPad                           = null;
          vpadOverlay                        = null;
          stickBaseEl                        = null;
          stickKnobEl                        = null;
          stickJumpArcEl                        = null;
          jumpBtnEl                        = null;
          punchBtnEl                        = null;
          pauseBtnEl                        = null;
          vpadVisible = false;

          onKeyDown                            ;
          onKeyUp                            ;
          onBlur            ;
          onMouseDown                         ;
          onResize                      = null;
          onPointerDown                                     = null;
          onPointerMove                                     = null;
          onPointerUp                                     = null;

  constructor(target        , onModalityChange                             ) {
    this.target = target;
    this.onModalityChange = onModalityChange;

    this.onKeyDown = (e               ) => {
      if (typeof document !== 'undefined' && document.activeElement?.tagName === 'INPUT') return;
      if (!this.keysDown.has(e.code)) this.keysPressed.add(e.code);
      this.keysDown.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    };
    this.onKeyUp = (e               ) => {
      this.keysDown.delete(e.code);
    };
    this.onBlur = () => {
      this.keysDown.clear();
      this.keysPressed.clear();
      this.touchPad?.reset();
      this.renderTouchPadVisuals();
    };
    this.onMouseDown = (e            ) => {
      if (this.vpadOverlay && e.target instanceof Node && this.vpadOverlay.contains(e.target)) return;
      if (e.button === 0) this.mouseLeftPressed = true;
    };

    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    target.addEventListener('mousedown', this.onMouseDown);

    this.modalityWatcher = new TouchModalityWatcher(target, () => {
      this.updateTouchUi();
      this.onModalityChange?.(this.modalityWatcher.isTouch);
    });
  }

  get isTouchModality()          {
    return this.modalityWatcher.isTouch;
  }

  setMatchActive(active         )       {
    this.matchActive = active;
    this.updateTouchUi();
  }

          updateTouchUi()       {
    const shouldShow = this.matchActive && this.modalityWatcher.isTouch;
    if (shouldShow && !this.touchPad && typeof document !== 'undefined' && document.body) {
      this.mountVirtualPad();
    }
    this.setTouchUiVisible(shouldShow);
  }

          setTouchUiVisible(visible         )       {
    this.vpadVisible = visible;
    if (this.vpadOverlay) {
      this.vpadOverlay.style.display = visible ? 'block' : 'none';
      this.vpadOverlay.style.pointerEvents = visible ? 'auto' : 'none';
    }
    if (!visible) {
      this.touchPad?.reset();
    } else {
      this.syncVpadLayout();
    }
    this.renderTouchPadVisuals();
  }

          mountVirtualPad()       {
    const pad = new PunchballTouchPad(this.target.innerWidth, this.target.innerHeight);
    const overlay = document.createElement('div');
    overlay.id = 'vpad-overlay';
    overlay.style.cssText =
      'position:fixed;inset:0;pointer-events:auto;z-index:50;touch-action:none;user-select:none;-webkit-user-select:none;';

    const stickBase = document.createElement('div');
    stickBase.id = 'vpad-stick';
    stickBase.style.cssText =
      'position:fixed;left:0;top:0;width:82px;height:82px;border-radius:50%;pointer-events:none;' +
      'border:1.5px solid rgba(0,229,255,0.45);background:rgba(6,14,28,0.10);opacity:0.28;' +
      'display:flex;align-items:center;justify-content:center;will-change:transform,opacity;';

    const stickJumpArc = document.createElement('div');
    stickJumpArc.style.cssText =
      'position:absolute;top:5px;left:50%;transform:translateX(-50%);font-size:11px;line-height:1;' +
      'color:rgba(0,229,255,0.55);font-weight:700;pointer-events:none;transition:color 60ms,opacity 60ms;';
    stickJumpArc.textContent = '▲';
    stickBase.appendChild(stickJumpArc);

    const stickKnob = document.createElement('div');
    stickKnob.id = 'vpad-stick-knob';
    stickKnob.style.cssText =
      'position:fixed;left:0;top:0;width:34px;height:34px;border-radius:50%;pointer-events:none;' +
      'border:1.5px solid rgba(0,229,255,0.68);background:rgba(0,229,255,0.16);opacity:0.35;' +
      'will-change:transform,opacity;';

    const makeActionBtn = (id        , label        , rgb        )                 => {
      const el = document.createElement('div');
      el.id = id;
      el.textContent = label;
      el.style.cssText =
        `position:fixed;left:0;top:0;width:58px;height:58px;border-radius:50%;pointer-events:none;` +
        `display:flex;align-items:center;justify-content:center;font-family:inherit;font-weight:700;` +
        `font-size:12px;letter-spacing:0.06em;color:rgba(255,255,255,0.68);` +
        `border:1.5px solid rgba(${rgb},0.44);background:rgba(${rgb},0.06);` +
        `will-change:transform,background-color,border-color,box-shadow;transition:transform 60ms ease-out;`;
      overlay.appendChild(el);
      return el;
    };

    const jumpEl = makeActionBtn('vpad-jump', 'JUMP', '0,229,255');
    const punchEl = makeActionBtn('vpad-punch', 'PUNCH', '255,42,133');

    const pauseEl = document.createElement('div');
    pauseEl.id = 'vpad-pause';
    pauseEl.textContent = '❚❚';
    pauseEl.style.cssText =
      'position:fixed;right:14px;top:12px;width:40px;height:40px;border-radius:10px;pointer-events:none;' +
      'display:flex;align-items:center;justify-content:center;font-family:inherit;font-weight:700;' +
      'font-size:14px;color:rgba(255,255,255,0.72);background:rgba(6,12,24,0.20);' +
      'border:1.5px solid rgba(148,163,184,0.45);';

    overlay.appendChild(stickBase);
    overlay.appendChild(stickKnob);
    overlay.appendChild(pauseEl);
    document.body.appendChild(overlay);

    this.touchPad = pad;
    this.vpadOverlay = overlay;
    this.stickBaseEl = stickBase;
    this.stickKnobEl = stickKnob;
    this.stickJumpArcEl = stickJumpArc;
    this.jumpBtnEl = jumpEl;
    this.punchBtnEl = punchEl;
    this.pauseBtnEl = pauseEl;
    this.syncVpadLayout();

    this.onResize = () => {
      this.syncVpadLayout();
      this.renderTouchPadVisuals();
    };
    this.onPointerDown = (e              ) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      this.syncVpadLayout();
      pad.pointerDown(e.pointerId, e.clientX, e.clientY);
      this.renderTouchPadVisuals();
    };
    this.onPointerMove = (e              ) => {
      if (!pad.hasPointer(e.pointerId)) return;
      e.preventDefault();
      pad.pointerMove(e.pointerId, e.clientX, e.clientY);
      this.renderTouchPadVisuals();
    };
    this.onPointerUp = (e              ) => {
      if (!pad.hasPointer(e.pointerId)) return;
      pad.pointerUp(e.pointerId);
      this.renderTouchPadVisuals();
    };

    overlay.addEventListener('pointerdown', this.onPointerDown);
    this.target.addEventListener('pointermove', this.onPointerMove);
    this.target.addEventListener('pointerup', this.onPointerUp);
    this.target.addEventListener('pointercancel', this.onPointerUp);
    this.target.addEventListener('resize', this.onResize);
  }

          syncVpadLayout()       {
    if (!this.touchPad) return;
    const l = this.touchPad.setViewport(this.target.innerWidth, this.target.innerHeight);
    if (this.jumpBtnEl) {
      const r = l.buttonSize * 0.5;
      this.jumpBtnEl.style.left = `${l.jumpCenterX - r}px`;
      this.jumpBtnEl.style.top = `${l.jumpCenterY - r}px`;
      this.jumpBtnEl.style.width = `${l.buttonSize}px`;
      this.jumpBtnEl.style.height = `${l.buttonSize}px`;
    }
    if (this.punchBtnEl) {
      const r = l.buttonSize * 0.5;
      this.punchBtnEl.style.left = `${l.punchCenterX - r}px`;
      this.punchBtnEl.style.top = `${l.punchCenterY - r}px`;
      this.punchBtnEl.style.width = `${l.buttonSize}px`;
      this.punchBtnEl.style.height = `${l.buttonSize}px`;
    }
  }

          renderTouchPadVisuals()       {
    if (!this.touchPad) return;
    const snap = this.touchPad.snapshot();

    if (this.stickBaseEl && this.stickKnobEl) {
      const baseR = 41;
      const knobR = 17;
      const ease = snap.stickActive ? 'none' : 'transform 140ms ease-out, opacity 160ms ease-out';
      this.stickBaseEl.style.transition = ease;
      this.stickBaseEl.style.transform = `translate3d(${snap.stickBaseX - baseR}px, ${snap.stickBaseY - baseR}px, 0)`;
      this.stickBaseEl.style.opacity = snap.stickActive ? '0.88' : '0.26';
      this.stickBaseEl.style.borderColor = snap.stickJumpHeld
        ? 'rgba(0, 229, 255, 0.95)'
        : snap.stickActive
          ? 'rgba(0, 229, 255, 0.65)'
          : 'rgba(0, 229, 255, 0.42)';
      this.stickBaseEl.style.backgroundColor = snap.stickActive
        ? 'rgba(0, 229, 255, 0.08)'
        : 'rgba(6, 14, 28, 0.10)';
      this.stickBaseEl.style.boxShadow = snap.stickActive
        ? '0 0 12px rgba(0, 229, 255, 0.18)'
        : 'none';

      this.stickKnobEl.style.transition = ease;
      this.stickKnobEl.style.transform = `translate3d(${snap.stickKnobX - knobR}px, ${snap.stickKnobY - knobR}px, 0)`;
      this.stickKnobEl.style.opacity = snap.stickActive ? '0.96' : '0.32';
      this.stickKnobEl.style.backgroundColor = snap.stickActive
        ? 'rgba(0, 229, 255, 0.34)'
        : 'rgba(0, 229, 255, 0.14)';
      this.stickKnobEl.style.boxShadow = snap.stickActive
        ? '0 0 10px rgba(0, 229, 255, 0.4)'
        : 'none';
    }

    if (this.stickJumpArcEl) {
      this.stickJumpArcEl.style.color = snap.stickJumpHeld ? '#ffffff' : 'rgba(0, 229, 255, 0.55)';
      this.stickJumpArcEl.style.opacity = snap.stickJumpHeld ? '1' : snap.stickActive ? '0.75' : '0.4';
    }

    if (this.jumpBtnEl) {
      const on = snap.jumpButtonDown;
      this.jumpBtnEl.style.transform = on ? 'scale(0.92)' : 'scale(1)';
      this.jumpBtnEl.style.borderColor = on ? 'rgba(0, 229, 255, 0.96)' : 'rgba(0, 229, 255, 0.44)';
      this.jumpBtnEl.style.backgroundColor = on ? 'rgba(0, 229, 255, 0.28)' : 'rgba(0, 229, 255, 0.06)';
      this.jumpBtnEl.style.color = on ? '#ffffff' : 'rgba(224, 248, 255, 0.68)';
      this.jumpBtnEl.style.boxShadow = on ? '0 0 16px rgba(0, 229, 255, 0.45)' : 'none';
    }

    if (this.punchBtnEl) {
      const on = snap.punchButtonDown;
      this.punchBtnEl.style.transform = on ? 'scale(0.92)' : 'scale(1)';
      this.punchBtnEl.style.borderColor = on ? 'rgba(255, 42, 133, 0.96)' : 'rgba(255, 42, 133, 0.46)';
      this.punchBtnEl.style.backgroundColor = on ? 'rgba(255, 42, 133, 0.28)' : 'rgba(255, 42, 133, 0.06)';
      this.punchBtnEl.style.color = on ? '#ffffff' : 'rgba(255, 224, 240, 0.72)';
      this.punchBtnEl.style.boxShadow = on ? '0 0 16px rgba(255, 42, 133, 0.45)' : 'none';
    }
  }

  wasKeyPressed(code        )          {
    if (this.keysPressed.has(code)) return true;
    if (this.touchPad && this.vpadVisible && (code === 'Escape' || code === 'KeyP')) {
      return this.touchPad.snapshot().pausePressed;
    }
    return false;
  }

  getConnectedGamepads()            {
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const list            = [];
    for (const gp of raw) {
      if (gp && gp.connected) list.push(gp);
    }
    return list;
  }

  wasGamepadButtonPressed(padIndex        , buttonIndex        )          {
    const pads = this.getConnectedGamepads();
    const pad = pads[padIndex];
    if (!pad || !pad.buttons[buttonIndex]) return false;
    const now = pad.buttons[buttonIndex] .pressed;
    const prev = this.prevPadButtons.get(pad.index)?.[buttonIndex] ?? false;
    return now && !prev;
  }

  anyGamepadButtonPressed(buttonIndex        )          {
    const pads = this.getConnectedGamepads();
    for (let i = 0; i < pads.length; i++) {
      if (this.wasGamepadButtonPressed(i, buttonIndex)) return true;
    }
    return false;
  }

  readKeyboard(playerIndex        , allowMouseAttack         )              {
    let move = 0;
    let jumpHeld = false;
    let attackPressed = false;

    if (playerIndex === 0) {
      if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) move -= 1;
      if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) move += 1;
      jumpHeld = this.keysDown.has('Space') || this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp');
      let downHeld = this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown');
      attackPressed =
        this.keysPressed.has('KeyF') ||
        this.keysPressed.has('Enter') ||
        (allowMouseAttack && this.mouseLeftPressed);

      if (this.touchPad && this.vpadVisible) {
        const snap = this.touchPad.snapshot();
        move += snap.moveDir;
        if (snap.downHeld) downHeld = true;
        if (snap.jumpHeld) jumpHeld = true;
        if (snap.punchPressed) attackPressed = true;
      }
      const moveDir             = move < 0 ? -1 : move > 0 ? 1 : 0;
      return downHeld ? { moveDir, jumpHeld, attackPressed, downHeld: true } : { moveDir, jumpHeld, attackPressed };
    } else {
      if (this.keysDown.has('ArrowLeft')) move -= 1;
      if (this.keysDown.has('ArrowRight')) move += 1;
      jumpHeld = this.keysDown.has('ArrowUp');
      const downHeld = this.keysDown.has('ArrowDown');
      attackPressed = this.keysPressed.has('Enter') || this.keysPressed.has('ControlRight');
      const moveDir             = move < 0 ? -1 : move > 0 ? 1 : 0;
      return downHeld ? { moveDir, jumpHeld, attackPressed, downHeld: true } : { moveDir, jumpHeld, attackPressed };
    }
  }

  readGamepad(controllerIndex        )              {
    const pads = this.getConnectedGamepads();
    const pad = pads[controllerIndex];
    if (!pad) return { moveDir: 0, jumpHeld: false, attackPressed: false };

    let axis = pad.axes[0] ?? 0;
    if (Math.abs(axis) < 0.18) {
      const left = pad.buttons[14]?.pressed ? -1 : 0;
      const right = pad.buttons[15]?.pressed ? 1 : 0;
      axis = left + right;
    }
    const moveDir             = axis < -0.18 ? -1 : axis > 0.18 ? 1 : 0;
    const jumpHeld = Boolean(pad.buttons[0]?.pressed);
    const downHeld = (pad.axes[1] ?? 0) > 0.35 || Boolean(pad.buttons[13]?.pressed);
    const attackPressed = this.wasGamepadButtonPressed(controllerIndex, 2);
    return downHeld ? { moveDir, jumpHeld, attackPressed, downHeld: true } : { moveDir, jumpHeld, attackPressed };
  }

  endFrame()       {
    this.touchPad?.consumeFrameEdges();
    this.keysPressed.clear();
    this.mouseLeftPressed = false;
    const pads = this.getConnectedGamepads();
    for (const pad of pads) {
      this.prevPadButtons.set(
        pad.index,
        pad.buttons.map((b) => b.pressed),
      );
    }
  }

  dispose()       {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
    this.target.removeEventListener('mousedown', this.onMouseDown);
    this.modalityWatcher.dispose();

    if (this.vpadOverlay && this.onPointerDown) {
      this.vpadOverlay.removeEventListener('pointerdown', this.onPointerDown);
    }
    if (this.onPointerMove) this.target.removeEventListener('pointermove', this.onPointerMove);
    if (this.onPointerUp) {
      this.target.removeEventListener('pointerup', this.onPointerUp);
      this.target.removeEventListener('pointercancel', this.onPointerUp);
    }
    if (this.onResize) this.target.removeEventListener('resize', this.onResize);

    this.vpadOverlay?.remove();
    this.vpadOverlay = null;
    this.stickBaseEl = null;
    this.stickKnobEl = null;
    this.stickJumpArcEl = null;
    this.jumpBtnEl = null;
    this.punchBtnEl = null;
    this.pauseBtnEl = null;
    this.touchPad?.reset();
    this.touchPad = null;
  }
}
