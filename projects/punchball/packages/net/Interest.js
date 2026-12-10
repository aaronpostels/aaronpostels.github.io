// Interest management: per-connection relevancy. An entity is relevant to a connection when any clause of the rule
// holds: the entity is always relevant, it shares the connection's team, or it lies within maxDistance of the
// connection's view position. The rule is plain data (it can come from scene data) and is evaluated per connection
// each tick. filterDirty keeps only the dirty slots a connection can use, so packReplica sends fewer runs.
// Slot i of the dirty map is entity i.

/**
 * @typedef {{pos: ArrayLike<number>, team?: number, always?: boolean}} Entity
 * @typedef {{pos: ArrayLike<number>, team?: number}} View
 * @typedef {{maxDistance?: number, team?: boolean}} Rule
 */

                                 
                         
                
                   
 

                               
                         
                
 

                               
                       
                 
 

/**
 * @param {Entity[]} entities one per slot
 * @param {View} view the connection's viewpoint
 * @param {Rule} rule
 * @param {Uint8Array} [out] reused mask, at least entities.length long
 * @returns {Uint8Array} 1 for each relevant slot, 0 otherwise
 */
export function relevantMask(entities                  , view              , rule              , out = new Uint8Array(entities.length))             {
  const maxSq = rule.maxDistance === undefined ? -1 : rule.maxDistance * rule.maxDistance;
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    let on = e.always === true;
    if (!on && rule.team && e.team !== undefined && e.team === view.team) on = true;
    if (!on && maxSq >= 0) {
      const dx = e.pos[0] - view.pos[0];
      const dy = e.pos[1] - view.pos[1];
      const dz = e.pos[2] - view.pos[2];
      on = dx * dx + dy * dy + dz * dz <= maxSq;
    }
    out[i] = on ? 1 : 0;
  }
  return out;
}

/**
 * @param {Record<string, Iterable<number>>} dirty dirty slots per column name
 * @param {Uint8Array} mask from relevantMask; slots past its end are dropped
 * @returns {Record<string, number[]>} the dirty slots that are relevant
 */
export function filterDirty(dirty                                  , mask            )                           {
  const out                           = {};
  for (const name of Object.keys(dirty)) {
    out[name] = [...dirty[name]].filter((s) => mask[s] === 1);
  }
  return out;
}
