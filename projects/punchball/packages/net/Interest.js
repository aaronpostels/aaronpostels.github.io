export function relevantMask(entities, view, rule, out = new Uint8Array(entities.length)) {
    const maxSq = rule.maxDistance === undefined ? -1 : rule.maxDistance * rule.maxDistance;
    for(let i = 0; i < entities.length; i++){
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
export function filterDirty(dirty, mask) {
    const out = {};
    for (const name of Object.keys(dirty)){
        out[name] = [
            ...dirty[name]
        ].filter((s)=>mask[s] === 1);
    }
    return out;
}
