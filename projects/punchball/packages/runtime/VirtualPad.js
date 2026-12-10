// On-screen touch controls: a virtual stick and buttons placed by the UI layout. Each control is a laid-out UI node with
// an id, and it reads the touches that land on its rectangle. An action map reads it with a "vpad:" code, so keyboard,
// gamepad and touch share one map. Pointer events go in with pointer(); update() once per tick, as the other input does.
//
// A control spec is either {id, kind: "button", name} (held while a touch is on it) or {id, kind: "stick", x, y}: the
// stick reads two axes from -1 to 1 from its centre to the touch, clamped to its radius (half its width). y is screen y,
// so up is negative, as on a gamepad.

                                
                                                
                                                        

                                 
            
            
            
            
 

                                       
                    
                       
 

const clamp1 = (v        )         => Math.max(-1, Math.min(1, v));

export class VirtualPad {
  axes                     ;
  controls                      ;
  cur                     ;
  held                                                                             ;
  prev                     ;
  rects                             ;
  /** @param {Array<{id: string, kind: "button", name: string}|{id: string, kind: "stick", x: string, y: string}>} controls */
  constructor(controls                      ) {
    this.controls = controls;
    this.rects = new Map();
    this.held = new Map(); // pointer id -> {control, x, y}
    this.cur = new Map(); // button name -> 1 while held this tick
    this.prev = new Map();
    this.axes = new Map(); // axis name -> value this tick
  }

  /**
   * Takes the rectangles of the controls from a layout (the result of layoutUi). Every control needs a node with its id.
   * @param {Array<{id: string|null, rect: {x: number, y: number, w: number, h: number}}>} laid
   */
  setLayout(laid                                 )       {
    for (const c of this.controls) {
      const node = laid.find((n) => n.id === c.id);
      if (!node) {
        throw Object.assign(new Error(`bad_control: no laid-out node with id ${c.id}. Give the on-screen control a node with that id`), { code: "bad_control" });
      }
      this.rects.set(c.id, node.rect);
    }
  }

  /**
   * A pointer event at a screen position. A touch that lands on a control is held by it until it goes up, even when it
   * moves off the control.
   * @param {"down"|"move"|"up"} type the event
   * @param {number|string} pointerId the touch
   * @param {number} x screen x
   * @param {number} y screen y
   */
  pointer(type                                 , pointerId                 , x        , y        )       {
    if (type === "down") {
      for (let i = this.controls.length - 1; i >= 0; i--) {
        const c = this.controls[i];
        const r = this.rects.get(c.id);
        if (r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
          this.held.set(pointerId, { control: c, x, y });
          return;
        }
      }
    } else if (type === "move") {
      const h = this.held.get(pointerId);
      if (h) Object.assign(h, { x, y });
    } else {
      this.held.delete(pointerId);
    }
  }

  /** Reads the held touches into this tick's state. Call once per tick, before the action map is read. */
  update()       {
    this.prev = this.cur;
    this.cur = new Map();
    this.axes = new Map();
    for (const { control: c, x, y } of this.held.values()) {
      if (c.kind === "button") {
        this.cur.set(c.name, 1);
      } else {
        const r = this.rects.get(c.id) ;
        const radius = r.w / 2;
        this.axes.set(c.x, clamp1((x - (r.x + radius)) / radius));
        this.axes.set(c.y, clamp1((y - (r.y + r.h / 2)) / radius));
      }
    }
  }

  /**
   * Whether an action code is held. An axis name is held past the threshold (default 0.5), a button while touched.
   * @param {string} name the button name or axis name
   * @param {number} [threshold]
   */
  down(name        , threshold = 0.5)          {
    if (this.axes.has(name)) return Math.abs(this.axes.get(name) ) >= threshold;
    return this.cur.get(name) === 1;
  }

  /** True on the tick a button went down. Axes have no edges. */
  pressed(name        )          {
    return this.cur.get(name) === 1 && this.prev.get(name) !== 1;
  }

  /** True on the tick a button went up. Axes have no edges. */
  released(name        )          {
    return this.cur.get(name) !== 1 && this.prev.get(name) === 1;
  }

  /** The axis value from -1 to 1, or 1 or 0 for a button. */
  value(name        )         {
    if (this.axes.has(name)) return this.axes.get(name) ;
    return this.cur.get(name) === 1 ? 1 : 0;
  }

  /** Drops every touch, as on window blur, so nothing stays held. */
  reset()       {
    this.held.clear();
    this.cur = new Map();
    this.prev = new Map();
    this.axes = new Map();
  }
}

                                                

                                      
                                                       
                                                                     
                                                                        
 

const TOUCH_PRIMARY_QUERY = '(pointer: coarse) and (hover: none)';

export function isMobileTouchPrimary(
  win                                                                       =
    typeof window !== 'undefined' ? window : undefined,
)          {
  return typeof win?.matchMedia === 'function' && Boolean(win.matchMedia(TOUCH_PRIMARY_QUERY).matches);
}

export class TouchModalityWatcher {
          _target                     ;
          _onChange                                                 ;
          _modality               ;
          _onPointerDown                    ;
          _onKeyDown            ;

  constructor(target                     , onChange                                    ) {
    this._target = target;
    this._onChange = onChange;
    this._modality = isMobileTouchPrimary(target) ? 'touch' : 'desktop';
    this._onPointerDown = (e       ) => {
      const pointerType = (e                                                )?.pointerType;
      if (pointerType === 'touch') this._set('touch');
      else if (pointerType === 'mouse') this._set('desktop');
    };
    this._onKeyDown = () => {
      this._set('desktop');
    };
    target.addEventListener('pointerdown', this._onPointerDown);
    target.addEventListener('keydown', this._onKeyDown);
  }

          _set(next               )       {
    if (next === this._modality) return;
    this._modality = next;
    this._onChange?.(next);
  }

  get modality()                {
    return this._modality;
  }

  get isTouch()          {
    return this._modality === 'touch';
  }

  dispose()       {
    this._target.removeEventListener('pointerdown', this._onPointerDown);
    this._target.removeEventListener('keydown', this._onKeyDown);
  }
}
