export const THEME = {
    background: [
        0.018,
        0.05,
        0.105,
        1.0
    ],
    cyanAccent: [
        0.0,
        0.898,
        1.0,
        1.0
    ],
    cyanBodyTop: [
        0.0,
        0.706,
        0.847,
        1.0
    ],
    cyanBodyBottom: [
        0.0,
        0.467,
        0.714,
        1.0
    ],
    cyanBallBody: [
        0.0,
        0.588,
        0.78,
        1.0
    ],
    cyanGlow: [
        0.0,
        0.898,
        1.0,
        0.32
    ],
    pinkAccent: [
        1.0,
        0.165,
        0.522,
        1.0
    ],
    pinkBodyTop: [
        0.878,
        0.118,
        0.412,
        1.0
    ],
    pinkBodyBottom: [
        0.639,
        0.035,
        0.282,
        1.0
    ],
    pinkBallBody: [
        0.761,
        0.075,
        0.345,
        1.0
    ],
    pinkGlow: [
        1.0,
        0.165,
        0.522,
        0.24
    ],
    redAccent: [
        1.0,
        0.05,
        0.18,
        1.0
    ],
    neutralAccent: [
        1.0,
        1.0,
        1.0,
        1.0
    ],
    neutralBallBody: [
        0.557,
        0.604,
        0.686,
        1.0
    ],
    neutralGlow: [
        0.78,
        0.84,
        0.92,
        0.26
    ],
    centerNeutral: [
        0.92,
        0.96,
        1.0,
        0.52
    ],
    translucentScore: [
        0.88,
        0.94,
        1.0,
        0.28
    ],
    shadow: [
        0.0,
        0.005,
        0.02,
        0.72
    ],
    textShadow: [
        0.0,
        0.005,
        0.02,
        0.92
    ]
};
export function lerpColor(a, b, t) {
    const k = t < 0 ? 0 : t > 1 ? 1 : t;
    return [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
        a[3] + (b[3] - a[3]) * k
    ];
}
export function withAlpha(c, a) {
    return [
        c[0],
        c[1],
        c[2],
        a
    ];
}
