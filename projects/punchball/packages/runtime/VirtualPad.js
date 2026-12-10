const clamp1 = (v)=>Math.max(-1, Math.min(1, v));
export class VirtualPad {
    axes;
    controls;
    cur;
    held;
    prev;
    rects;
    constructor(controls){
        this.controls = controls;
        this.rects = new Map();
        this.held = new Map();
        this.cur = new Map();
        this.prev = new Map();
        this.axes = new Map();
    }
    setLayout(laid) {
        for (const c of this.controls){
            const node = laid.find((n)=>n.id === c.id);
            if (!node) {
                throw Object.assign(new Error(`bad_control: no laid-out node with id ${c.id}. Give the on-screen control a node with that id`), {
                    code: "bad_control"
                });
            }
            this.rects.set(c.id, node.rect);
        }
    }
    pointer(type, pointerId, x, y) {
        if (type === "down") {
            for(let i = this.controls.length - 1; i >= 0; i--){
                const c = this.controls[i];
                const r = this.rects.get(c.id);
                if (r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
                    this.held.set(pointerId, {
                        control: c,
                        x,
                        y
                    });
                    return;
                }
            }
        } else if (type === "move") {
            const h = this.held.get(pointerId);
            if (h) Object.assign(h, {
                x,
                y
            });
        } else {
            this.held.delete(pointerId);
        }
    }
    update() {
        this.prev = this.cur;
        this.cur = new Map();
        this.axes = new Map();
        for (const { control: c, x, y } of this.held.values()){
            if (c.kind === "button") {
                this.cur.set(c.name, 1);
            } else {
                const r = this.rects.get(c.id);
                const radius = r.w / 2;
                this.axes.set(c.x, clamp1((x - (r.x + radius)) / radius));
                this.axes.set(c.y, clamp1((y - (r.y + r.h / 2)) / radius));
            }
        }
    }
    down(name, threshold = 0.5) {
        if (this.axes.has(name)) return Math.abs(this.axes.get(name)) >= threshold;
        return this.cur.get(name) === 1;
    }
    pressed(name) {
        return this.cur.get(name) === 1 && this.prev.get(name) !== 1;
    }
    released(name) {
        return this.cur.get(name) !== 1 && this.prev.get(name) === 1;
    }
    value(name) {
        if (this.axes.has(name)) return this.axes.get(name);
        return this.cur.get(name) === 1 ? 1 : 0;
    }
    reset() {
        this.held.clear();
        this.cur = new Map();
        this.prev = new Map();
        this.axes = new Map();
    }
}
const TOUCH_PRIMARY_QUERY = '(pointer: coarse) and (hover: none)';
export function isMobileTouchPrimary(win = typeof window !== 'undefined' ? window : undefined) {
    return typeof win?.matchMedia === 'function' && Boolean(win.matchMedia(TOUCH_PRIMARY_QUERY).matches);
}
export class TouchModalityWatcher {
    _target;
    _onChange;
    _modality;
    _onPointerDown;
    _onKeyDown;
    constructor(target, onChange){
        this._target = target;
        this._onChange = onChange;
        this._modality = isMobileTouchPrimary(target) ? 'touch' : 'desktop';
        this._onPointerDown = (e)=>{
            const pointerType = e?.pointerType;
            if (pointerType === 'touch') this._set('touch');
            else if (pointerType === 'mouse') this._set('desktop');
        };
        this._onKeyDown = ()=>{
            this._set('desktop');
        };
        target.addEventListener('pointerdown', this._onPointerDown);
        target.addEventListener('keydown', this._onKeyDown);
    }
    _set(next) {
        if (next === this._modality) return;
        this._modality = next;
        this._onChange?.(next);
    }
    get modality() {
        return this._modality;
    }
    get isTouch() {
        return this._modality === 'touch';
    }
    dispose() {
        this._target.removeEventListener('pointerdown', this._onPointerDown);
        this._target.removeEventListener('keydown', this._onKeyDown);
    }
}
