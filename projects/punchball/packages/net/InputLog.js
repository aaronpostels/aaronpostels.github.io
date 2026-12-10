const FORMAT_VERSION = 1;
const canon = (list)=>[
        ...new Set(list)
    ].sort();
export class InputLog {
    entries;
    constructor(){
        this.entries = [];
    }
    record(tick, { pressed = [], held = [], axes } = {}) {
        if (!Number.isInteger(tick) || tick < 0) throw new RangeError(`InputLog: tick ${tick} is not a non-negative integer`);
        const last = this.entries.at(-1);
        if (last && tick <= last.tick) throw new RangeError(`InputLog: tick ${tick} does not follow tick ${last.tick}`);
        const entry = {
            tick,
            pressed: canon(pressed),
            held: canon(held)
        };
        if (axes !== undefined) entry.axes = Object.fromEntries(Object.keys(axes).sort().map((name)=>[
                name,
                axes[name]
            ]));
        this.entries.push(entry);
        return entry;
    }
    capture(map, tick, { pressed = [], held = [], axes = [] } = {}) {
        const values = axes.length ? Object.fromEntries(axes.map((action)=>[
                action,
                map.value(action)
            ])) : undefined;
        return this.record(tick, {
            pressed: pressed.filter((action)=>map.pressed(action)),
            held: held.filter((action)=>map.down(action)),
            axes: values
        });
    }
    serialize() {
        const ticks = this.entries.map((e)=>e.axes ? [
                e.tick,
                e.pressed,
                e.held,
                e.axes
            ] : [
                e.tick,
                e.pressed,
                e.held
            ]);
        return JSON.stringify({
            v: FORMAT_VERSION,
            ticks
        });
    }
    static parse(text) {
        const data = JSON.parse(text);
        if (data.v !== FORMAT_VERSION || !Array.isArray(data.ticks)) {
            throw new Error(`InputLog: format version ${data.v} is not ${FORMAT_VERSION}`);
        }
        const log = new InputLog();
        for (const [tick, pressed, held, axes] of data.ticks){
            log.record(tick, {
                pressed,
                held,
                axes
            });
        }
        return log;
    }
    replay(sender) {
        let down = new Set();
        for (const e of this.entries){
            const held = new Set(e.held);
            const changed = [
                ...new Set([
                    ...down,
                    ...held
                ])
            ].sort().filter((action)=>down.has(action) !== held.has(action));
            for (const action of changed)sender.input(action, held.has(action), e.tick);
            for (const action of e.pressed){
                sender.input(action, true, e.tick);
                sender.input(action, false, e.tick);
            }
            if (e.axes) for (const name of Object.keys(e.axes))sender.axis?.(name, e.axes[name], e.tick);
            down = held;
        }
    }
}
