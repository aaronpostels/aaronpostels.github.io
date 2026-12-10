// 1:1 port of PlayerInputSource.cs for Keyboard, Mouse, Web Gamepad API, and Mobile Touch (VirtualPad).

import {
  TouchModalityWatcher,
  VirtualPad,
                          
                            
} from '../../../packages/runtime/VirtualPad.js?v=7875b94e83';
                                                 

const VPAD_DEADZONE = 0.18;

const VPAD_CONTROLS                       = [
  { id: 'vpad-stick', kind: 'stick', x: 'moveX', y: 'moveY' },
  { id: 'vpad-jump', kind: 'button', name: 'jump' },
  { id: 'vpad-punch', kind: 'button', name: 'punch' },
  { id: 'vpad-pause', kind: 'button', name: 'pause' },
];

export class InputCollector {
          target        ;
          keysDown = new Set        ();
          keysPressed = new Set        ();
          mouseLeftPressed = false;
          prevPadButtons = new Map                   ();

          modalityWatcher                      ;
          matchActive = false;
          vpad                    = null;
          vpadOverlay                        = null;
          vpadElements = new Map                     ();
          vpadSynced = false;
          vpadVisible = false;
          pendingVpadTaps = new Set        ();

          onKeyDown                            ;
          onKeyUp                            ;
          onBlur            ;
          onMouseDown                         ;
          onResize                      = null;
          onPointerDown                                     = null;
          onPointerMove                                     = null;
          onPointerUp                                     = null;

  constructor(target        ) {
    this.target = target;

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
      this.vpad?.reset();
      this.pendingVpadTaps.clear();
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
    if (shouldShow && !this.vpad && typeof document !== 'undefined' && document.body) {
      this.mountVirtualPad();
    }
    this.setTouchUiVisible(shouldShow);
  }

          setTouchUiVisible(visible         )       {
    this.vpadVisible = visible;
    if (this.vpadOverlay) {
      this.vpadOverlay.style.display = visible ? 'block' : 'none';
    }
    if (!visible) this.vpad?.reset();
  }

          mountVirtualPad()       {
    const vpad = new VirtualPad(VPAD_CONTROLS);
    const overlay = document.createElement('div');
    overlay.id = 'vpad-overlay';
    overlay.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:50;touch-action:none;user-select:none;';

    const makeControl = (id        , label        , style        )                 => {
      const el = document.createElement('div');
      el.id = id;
      el.textContent = label;
      el.style.cssText =
        'position:fixed;pointer-events:auto;touch-action:none;display:flex;align-items:center;' +
        'justify-content:center;font-family:inherit;font-weight:700;letter-spacing:0.06em;' +
        'color:rgba(255,255,255,0.9);background:rgba(4,8,17,0.48);' +
        style;
      overlay.appendChild(el);
      this.vpadElements.set(id, el);
      return el;
    };

    makeControl(
      'vpad-stick',
      '‹   ›',
      'left:24px;bottom:24px;width:136px;height:136px;border-radius:50%;' +
        'border:2px solid rgba(0,229,255,0.65);font-size:28px;',
    );
    makeControl(
      'vpad-jump',
      'JUMP',
      'right:124px;bottom:28px;width:84px;height:84px;border-radius:50%;' +
        'border:2px solid rgba(0,229,255,0.75);font-size:16px;',
    );
    makeControl(
      'vpad-punch',
      'PUNCH',
      'right:24px;bottom:56px;width:88px;height:88px;border-radius:50%;' +
        'border:2px solid rgba(255,42,133,0.85);font-size:16px;',
    );
    makeControl(
      'vpad-pause',
      '❚❚',
      'right:18px;top:18px;width:48px;height:48px;border-radius:10px;' +
        'border:2px solid rgba(112,128,153,0.8);font-size:16px;',
    );

    document.body.appendChild(overlay);
    this.vpad = vpad;
    this.vpadOverlay = overlay;
    this.syncVpadLayout();

    this.onResize = () => this.syncVpadLayout();
    this.onPointerDown = (e              ) => {
      e.preventDefault();
      this.syncVpadLayout();
      vpad.pointer('down', e.pointerId, e.clientX, e.clientY);
      const held = vpad.held.get(e.pointerId);
      if (held && held.control.kind === 'button') {
        this.pendingVpadTaps.add(held.control.name);
      }
    };
    this.onPointerMove = (e              ) => {
      if (!vpad.held.has(e.pointerId)) return;
      e.preventDefault();
      vpad.pointer('move', e.pointerId, e.clientX, e.clientY);
    };
    this.onPointerUp = (e              ) => {
      if (!vpad.held.has(e.pointerId)) return;
      vpad.pointer('up', e.pointerId, e.clientX, e.clientY);
    };

    overlay.addEventListener('pointerdown', this.onPointerDown);
    this.target.addEventListener('pointermove', this.onPointerMove);
    this.target.addEventListener('pointerup', this.onPointerUp);
    this.target.addEventListener('pointercancel', this.onPointerUp);
    this.target.addEventListener('resize', this.onResize);
  }

          syncVpadLayout()       {
    if (!this.vpad) return;
    const nodes                         = [];
    for (const [id, el] of this.vpadElements) {
      const r = el.getBoundingClientRect();
      nodes.push({ id, rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
    }
    this.vpad.setLayout(nodes);
  }

          syncVpad()       {
    if (!this.vpad || this.vpadSynced) return;
    this.vpad.update();
    this.vpadSynced = true;
  }

  wasKeyPressed(code        )          {
    if (this.keysPressed.has(code)) return true;
    if (this.vpad && this.vpadVisible && (code === 'Escape' || code === 'KeyP')) {
      this.syncVpad();
      return this.vpad.pressed('pause') || this.pendingVpadTaps.has('pause');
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

      if (this.vpad && this.vpadVisible) {
        this.syncVpad();
        const moveX = this.vpad.value('moveX');
        const moveY = this.vpad.value('moveY');
        if (moveX < -VPAD_DEADZONE) move -= 1;
        else if (moveX > VPAD_DEADZONE) move += 1;
        if (moveY > 0.35) downHeld = true;
        if (this.vpad.down('jump')) jumpHeld = true;
        if (this.vpad.pressed('punch') || this.pendingVpadTaps.has('punch')) attackPressed = true;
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
    this.syncVpad();
    this.vpadSynced = false;
    this.pendingVpadTaps.clear();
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
    this.vpadElements.clear();
    this.vpad?.reset();
    this.vpad = null;
    this.pendingVpadTaps.clear();
  }
}
