// Per-tick input log for lockstep netcode. Each tick keeps the actions pressed and held on that tick, plus optional
// analog values. Lists are sorted and entries are kept in tick order, so one input always serializes to one text.

const FORMAT_VERSION = 1;

const canon = (list                  )           => [...new Set(list)].sort();

                                
               
                    
                 
                                
 

                                
                     
                  
                                
 

                               
                                   
                                
                                
 

                                 
                                                           
                                                         
 

export class InputLog {
  entries                 ;
  constructor() {
    this.entries = [];
  }

  /**
   * Appends one tick. Ticks must rise, so a replay runs them in the order the game ran them.
   * @param {number} tick non-negative integer tick
   * @param {{pressed?: string[], held?: string[], axes?: Object<string, number>}} [state]
   * @returns {{tick: number, pressed: string[], held: string[], axes?: Object<string, number>}}
   */
  record(tick        , { pressed = [], held = [], axes }                = {})                {
    if (!Number.isInteger(tick) || tick < 0) throw new RangeError(`InputLog: tick ${tick} is not a non-negative integer`);
    const last = this.entries.at(-1);
    if (last && tick <= last.tick) throw new RangeError(`InputLog: tick ${tick} does not follow tick ${last.tick}`);
    const entry                = { tick, pressed: canon(pressed), held: canon(held) };
    if (axes !== undefined) entry.axes = Object.fromEntries(Object.keys(axes).sort().map((name) => [name, axes[name]]));
    this.entries.push(entry);
    return entry;
  }

  /**
   * Reads one tick from an InputMap. `pressed` and `held` are candidate action names; only the ones active on this
   * tick are kept. `axes` names actions whose analog value (InputMap.value) is stored.
   * @param {{pressed(action: string): boolean, down(action: string): boolean, value(action: string): number}} map an InputMap
   * @param {number} tick
   * @param {{pressed?: string[], held?: string[], axes?: string[]}} [actions]
   */
  capture(map              , tick        , { pressed = [], held = [], axes = [] }                                                           = {})                {
    const values = axes.length ? Object.fromEntries(axes.map((action        ) => [action, map.value(action)])) : undefined;
    return this.record(tick, {
      pressed: pressed.filter((action        ) => map.pressed(action)),
      held: held.filter((action        ) => map.down(action)),
      axes: values,
    });
  }

  /** Compact JSON: `{v, ticks: [[tick, pressed, held, axes?], ...]}`. Axes are left out on ticks that have none. */
  serialize()         {
    const ticks = this.entries.map((e               ) => (e.axes ? [e.tick, e.pressed, e.held, e.axes] : [e.tick, e.pressed, e.held]));
    return JSON.stringify({ v: FORMAT_VERSION, ticks });
  }

  /** Reads text written by serialize(). Rejects other format versions instead of guessing. */
  static parse(text        )           {
    const data = JSON.parse(text)                                    ;
    if (data.v !== FORMAT_VERSION || !Array.isArray(data.ticks)) {
      throw new Error(`InputLog: format version ${data.v} is not ${FORMAT_VERSION}`);
    }
    const log = new InputLog();
    for (const [tick, pressed, held, axes] of data.ticks                                                           ) {
      log.record(tick, { pressed, held, axes });
    }
    return log;
  }

  /**
   * Sends the log to a sender with the FixedStepHost input shape. Per tick: held changes first (sorted), then each
   * pressed action as down then up, then axes. A held action is sent once when it goes down and once when it comes up.
   * @param {{input(action: string, down: boolean, tick: number): void, axis?(name: string, value: number, tick: number): void}} sender
   */
  replay(sender                )       {
    let down = new Set        ();
    for (const e of this.entries) {
      const held = new Set(e.held);
      const changed = [...new Set([...down, ...held])].sort().filter((action) => down.has(action) !== held.has(action));
      for (const action of changed) sender.input(action, held.has(action), e.tick);
      for (const action of e.pressed) {
        sender.input(action, true, e.tick);
        sender.input(action, false, e.tick);
      }
      if (e.axes) for (const name of Object.keys(e.axes)) sender.axis?.(name, e.axes[name], e.tick);
      down = held;
    }
  }
}
