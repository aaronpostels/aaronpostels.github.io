export function lerpPose(a, b, renderTime) {
    if (a.pose.length !== b.pose.length) throw new Error(`pose length ${a.pose.length} vs ${b.pose.length}`);
    const span = b.time - a.time;
    const t = span > 0 ? Math.min(1, Math.max(0, (renderTime - a.time) / span)) : 1;
    const out = new Array(a.pose.length);
    for(let i = 0; i < out.length; i++)out[i] = a.pose[i] + (b.pose[i] - a.pose[i]) * t;
    return out;
}
export class SnapshotBuffer {
    capacity;
    snaps;
    constructor(capacity = 32){
        this.capacity = capacity;
        this.snaps = [];
    }
    push(time, pose) {
        const last = this.snaps[this.snaps.length - 1];
        if (last && time <= last.time) return false;
        this.snaps.push({
            time,
            pose: Array.from(pose)
        });
        if (this.snaps.length > this.capacity) this.snaps.shift();
        return true;
    }
    sample(renderTime) {
        const s = this.snaps;
        const n = s.length;
        if (n === 0) return null;
        if (renderTime <= s[0].time) return [
            ...s[0].pose
        ];
        if (renderTime >= s[n - 1].time) return [
            ...s[n - 1].pose
        ];
        let lo = 0;
        let hi = n - 1;
        while(hi - lo > 1){
            const mid = lo + hi >> 1;
            if (s[mid].time <= renderTime) lo = mid;
            else hi = mid;
        }
        return lerpPose(s[lo], s[hi], renderTime);
    }
}
