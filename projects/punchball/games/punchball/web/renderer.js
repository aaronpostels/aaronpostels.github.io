import { loadWgsl } from '../../../packages/render-core/wgsl.js';
import { Renderer2D, TRAIL2D_VERTEX_LAYOUT, TRAIL2D_WGSL, computeLetterboxViewport } from '../../../packages/render-2d/index.js';
import { MAX_BLOCK_HEALTH, SHIELD_BASE_Y, SHIELD_CENTER_X, SHIELD_STEP_Y, toFloat } from '../src/sim.js';
import { THEME } from '../src/theme.js';
import { FACET_FLOATS_PER_VERTEX, FacetedBackground } from './faceted_bg.js';
import { buildHudBorderFromSvg } from './hud_border.js';
import { updatePlayerVisual } from './effects.js';
const TARGET_ASPECT = 16 / 9;
const ORTHO_SIZE = 6.3;
const CAM_HALF_H = ORTHO_SIZE;
const CAM_HALF_W = ORTHO_SIZE * TARGET_ASPECT;
const PLAYER_SCALE = 1.12;
const BALL_SCALE = 0.68;
const RADIAL_GLOW_UNIT = 3.0;
function srgbToLin(c) {
    return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}
function linColor(c, alphaOverride) {
    return [
        srgbToLin(c[0]),
        srgbToLin(c[1]),
        srgbToLin(c[2]),
        alphaOverride ?? c[3]
    ];
}
function invLerp(a, b, v) {
    return Math.max(0, Math.min(1, (v - a) / (b - a)));
}
function lerp(a, b, t) {
    return a + (b - a) * t;
}
export function getLetterboxedRect(screenW, screenH) {
    const vp = computeLetterboxViewport(screenW, screenH, TARGET_ASPECT);
    return {
        x: vp.x,
        y: vp.y,
        w: vp.width,
        h: vp.height
    };
}
const EMPTY_BATCHES = new Uint32Array(0);
const EMPTY_WORLD = {
    query: ()=>[],
    getTileMapData: ()=>EMPTY_BATCHES,
    wasm: {
        wasm_get_render_batches_2d: ()=>EMPTY_BATCHES,
        get_structural_gen: ()=>0
    },
    memory: {
        buffer: new ArrayBuffer(0)
    }
};
export class PunchballRenderer {
    canvas;
    device;
    context;
    swapFormat;
    r2d;
    host;
    bg = new FacetedBackground();
    hudGeo;
    hudLinVerts;
    leftPlayerStyle = new Float32Array(16);
    rightPlayerStyle = new Float32Array(16);
    ballStyle = new Float32Array(12);
    hudGlowUniform = new Float32Array(20);
    scoreMarkUniforms = [];
    screenParams = new Float32Array(8);
    flatDynData = new Float32Array(16384 * 6);
    glowDynData = new Float32Array(256 * 8);
    leftPlayerQuad = new Float32Array(6 * 4);
    rightPlayerQuad = new Float32Array(6 * 4);
    blockVertData = new Float32Array(10 * 6 * 17);
    ballQuadData = new Float32Array(6 * 4);
    maskVertData = new Float32Array(256 * 2);
    leftTrailBuf = new Float32Array(4096 * 6);
    rightTrailBuf = new Float32Array(4096 * 6);
    ballTrailBuf = new Float32Array(4096 * 6);
    constructor(canvas){
        this.canvas = canvas;
    }
    async init(svgText) {
        if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
        const adapter = await navigator.gpu.requestAdapter({
            powerPreference: 'high-performance'
        });
        if (!adapter) throw new Error('No WebGPU adapter available.');
        this.device = await adapter.requestDevice();
        this.context = this.canvas.getContext('webgpu');
        this.swapFormat = navigator.gpu.getPreferredCanvasFormat();
        this.context.configure({
            device: this.device,
            format: this.swapFormat,
            alphaMode: 'opaque'
        });
        const [bgCode, flatCode, glowCode, playerCode, blockCode, ballCode, hudGlowCode, scoreMarkGlowCode, trailMaskCode, screenEffectCode] = await Promise.all([
            loadWgsl(new URL('../shaders/faceted_bg.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/flat_poly.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/additive_glow.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/geometric_player.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/goal_wall_block.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/stylized_ball.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/hud_glow_line.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/score_mark_glow.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/trail_mask.wgsl', import.meta.url), {
                validate: true
            }),
            loadWgsl(new URL('../shaders/screen_effect.wgsl', import.meta.url), {
                validate: true
            })
        ]);
        const meshes = new Map();
        let nextMeshId = 1;
        const device = this.device;
        const context = this.context;
        const canvas = this.canvas;
        const swapFormat = this.swapFormat;
        this.host = {
            device,
            canvas,
            gpuFormat: swapFormat,
            msaaCount: 1,
            msaaColorTextureView: null,
            depthTextureView: null,
            renderWidth: canvas.width,
            renderHeight: canvas.height,
            renderPassDescriptor: {
                colorAttachments: [],
                depthStencilAttachment: {}
            },
            assets: {
                createMesh (vertices, indices) {
                    const vb = device.createBuffer({
                        size: vertices.byteLength,
                        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
                    });
                    device.queue.writeBuffer(vb, 0, vertices.buffer, vertices.byteOffset, vertices.byteLength);
                    const ib = device.createBuffer({
                        size: indices.byteLength,
                        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
                    });
                    device.queue.writeBuffer(ib, 0, indices.buffer, indices.byteOffset, indices.byteLength);
                    const id = nextMeshId++;
                    meshes.set(id, {
                        vertexBuffer: vb,
                        indexBuffer: ib,
                        indexCount: indices.length
                    });
                    return id;
                },
                getMesh: (id)=>meshes.get(id),
                getTexture: ()=>{
                    throw new Error('Punchball does not use sprite atlas textures');
                },
                getSampler: ()=>{
                    throw new Error('Punchball does not use sprite atlas samplers');
                }
            },
            colorTargetView: ()=>context.getCurrentTexture().createView(),
            resolveRenderScale: ()=>{}
        };
        this.r2d = new Renderer2D(this.host);
        this.r2d.init();
        this.r2d.enableOffscreenTarget({
            format: 'rgba16float',
            fixedAspect: TARGET_ASPECT,
            sampleCount: 4
        });
        this.r2d.addPostProcessPass({
            name: 'screen_effect',
            wgsl: screenEffectCode,
            uniformSize: 32
        });
        this.r2d.registerMaterial2D('faceted_bg', {
            wgsl: bgCode,
            blend: 'alpha',
            vertexLayout: {
                arrayStride: FACET_FLOATS_PER_VERTEX * 4,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 1,
                        offset: 8,
                        format: 'float32x4'
                    },
                    {
                        shaderLocation: 2,
                        offset: 24,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 3,
                        offset: 32,
                        format: 'float32x3'
                    },
                    {
                        shaderLocation: 4,
                        offset: 44,
                        format: 'float32x3'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('flat_poly', {
            wgsl: flatCode,
            blend: 'alpha',
            vertexLayout: {
                arrayStride: 24,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 1,
                        offset: 8,
                        format: 'float32x4'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('additive_glow', {
            wgsl: glowCode,
            blend: 'additive',
            vertexLayout: {
                arrayStride: 32,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 1,
                        offset: 8,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 2,
                        offset: 16,
                        format: 'float32x4'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('geometric_player', {
            wgsl: playerCode,
            blend: 'alpha',
            uniformSize: 64,
            vertexLayout: {
                arrayStride: 16,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 1,
                        offset: 8,
                        format: 'float32x2'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('goal_wall_block', {
            wgsl: blockCode,
            blend: 'alpha',
            vertexLayout: {
                arrayStride: 17 * 4,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 1,
                        offset: 8,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 2,
                        offset: 16,
                        format: 'float32x4'
                    },
                    {
                        shaderLocation: 3,
                        offset: 32,
                        format: 'float32x4'
                    },
                    {
                        shaderLocation: 4,
                        offset: 48,
                        format: 'float32x4'
                    },
                    {
                        shaderLocation: 5,
                        offset: 64,
                        format: 'float32'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('stylized_ball', {
            wgsl: ballCode,
            blend: 'alpha',
            uniformSize: 48,
            vertexLayout: {
                arrayStride: 16,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    },
                    {
                        shaderLocation: 1,
                        offset: 8,
                        format: 'float32x2'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('hud_glow_line', {
            wgsl: hudGlowCode,
            blend: 'additive',
            uniformSize: 80,
            vertexLayout: {
                arrayStride: 8,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('score_mark_glow', {
            wgsl: scoreMarkGlowCode,
            blend: 'additive',
            uniformSize: 64,
            vertexLayout: {
                arrayStride: 8,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('trail_mask', {
            wgsl: trailMaskCode,
            colorWrite: false,
            vertexLayout: {
                arrayStride: 8,
                attributes: [
                    {
                        shaderLocation: 0,
                        offset: 0,
                        format: 'float32x2'
                    }
                ]
            }
        });
        this.r2d.registerMaterial2D('trail_2d', {
            wgsl: TRAIL2D_WGSL,
            blend: 'alpha',
            vertexLayout: TRAIL2D_VERTEX_LAYOUT
        });
        this.leftPlayerStyle.set([
            ...linColor(THEME.cyanBodyBottom),
            ...linColor(THEME.cyanBodyTop),
            ...linColor(THEME.cyanAccent),
            0.075,
            0,
            0,
            0
        ]);
        this.rightPlayerStyle.set([
            ...linColor(THEME.pinkBodyBottom),
            ...linColor(THEME.pinkBodyTop),
            ...linColor(THEME.pinkAccent),
            0.075,
            0,
            0,
            0
        ]);
        this.hudGeo = buildHudBorderFromSvg(svgText);
        this.hudLinVerts = new Float32Array(this.hudGeo.polyVerts.length);
        for(let i = 0; i < this.hudGeo.polyVertexCount; i++){
            const o = i * 6;
            this.hudLinVerts[o] = this.hudGeo.polyVerts[o];
            this.hudLinVerts[o + 1] = this.hudGeo.polyVerts[o + 1];
            this.hudLinVerts[o + 2] = srgbToLin(this.hudGeo.polyVerts[o + 2]);
            this.hudLinVerts[o + 3] = srgbToLin(this.hudGeo.polyVerts[o + 3]);
            this.hudLinVerts[o + 4] = srgbToLin(this.hudGeo.polyVerts[o + 4]);
            this.hudLinVerts[o + 5] = this.hudGeo.polyVerts[o + 5];
        }
        this.scoreMarkUniforms = this.hudGeo.scoreMarkGlows.map(()=>new Float32Array(16));
    }
    render(sim, fx, unscaledTime, gameTime, dtGame, camX, camY, camRotRad, glitchIntensity, menuFx = 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cw = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
        const ch = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
        if (this.canvas.width !== cw || this.canvas.height !== ch) {
            this.canvas.width = cw;
            this.canvas.height = ch;
        }
        this.host.renderWidth = cw;
        this.host.renderHeight = ch;
        const lb = getLetterboxedRect(cw, ch);
        this.bg.update(unscaledTime, CAM_HALF_W, CAM_HALF_H);
        this.r2d.setCamera2D({
            x: camX,
            y: camY,
            viewW: CAM_HALF_W * 2,
            rotation: camRotRad,
            fixedAspect: TARGET_ASPECT
        });
        const lx = toFloat(sim.left.posX), ly = toFloat(sim.left.posY);
        const lvx = toFloat(sim.left.velX), lvy = toFloat(sim.left.velY);
        const rx = toFloat(sim.right.posX), ry = toFloat(sim.right.posY);
        const rvx = toFloat(sim.right.velX), rvy = toFloat(sim.right.velY);
        const bx = toFloat(sim.ball.posX), by = toFloat(sim.ball.posY);
        const bvx = toFloat(sim.ball.velX), bvy = toFloat(sim.ball.velY);
        const lAnim = updatePlayerVisual(fx.leftVisual, lx, ly, lvx, lvy, sim.left.grounded !== 0, gameTime, dtGame);
        const rAnim = updatePlayerVisual(fx.rightVisual, rx, ry, rvx, rvy, sim.right.grounded !== 0, gameTime, dtGame);
        const ballSpeed = Math.hypot(bvx, bvy);
        const ballEnergy = invLerp(1.5, 50, ballSpeed);
        let ballBody, ballRim, ballGlowCol, ballGlowAlpha;
        if (sim.ball.owner === 0) {
            ballBody = THEME.cyanBallBody;
            ballRim = THEME.cyanAccent;
            ballGlowCol = THEME.cyanAccent;
            ballGlowAlpha = lerp(0.35, 0.7, ballEnergy);
        } else if (sim.ball.owner === 1) {
            ballBody = THEME.pinkBallBody;
            ballRim = THEME.pinkAccent;
            ballGlowCol = THEME.pinkAccent;
            ballGlowAlpha = lerp(0.22, 0.48, ballEnergy);
        } else {
            ballBody = THEME.neutralBallBody;
            ballRim = THEME.neutralAccent;
            ballGlowCol = THEME.neutralGlow;
            ballGlowAlpha = lerp(0.2, 0.35, ballEnergy);
        }
        const ballBorderW = lerp(0.095, 0.13, ballEnergy);
        this.ballStyle.set([
            ...linColor(ballBody),
            ...linColor(ballRim),
            ballBorderW,
            ballEnergy,
            0,
            0
        ]);
        const trailAlpha = ballSpeed > 0.5 ? lerp(0.6, 0.95, ballEnergy) : 0;
        fx.ballTrail.setColors([
            srgbToLin(ballRim[0]),
            srgbToLin(ballRim[1]),
            srgbToLin(ballRim[2]),
            trailAlpha
        ], [
            srgbToLin(ballBody[0]),
            srgbToLin(ballBody[1]),
            srgbToLin(ballBody[2]),
            0
        ]);
        fx.ballTrail.setWidths(lerp(0.38, 0.52, ballEnergy), 0);
        fx.ballTrail.setLifetime(lerp(0.18, 0.32, ballEnergy));
        fx.ballTrail.update(bx, by, dtGame);
        const lTrailCol = linColor(THEME.cyanAccent, 0.62);
        fx.leftVisual.trail.setColors(lTrailCol, [
            lTrailCol[0],
            lTrailCol[1],
            lTrailCol[2],
            0
        ]);
        const rTrailCol = linColor(THEME.pinkAccent, 0.62);
        fx.rightVisual.trail.setColors(rTrailCol, [
            rTrailCol[0],
            rTrailCol[1],
            rTrailCol[2],
            0
        ]);
        const buildPlayerCorners = (px, py, stretch, lean, bob, rotRad, scale, offX = 0, offY = 0)=>{
            const hw = 0.5 * lerp(1.14, 0.88, invLerp(0.8, 1.2, stretch)) * scale * PLAYER_SCALE;
            const hh = 0.68 * stretch * scale * PLAYER_SCALE;
            const ts = lean * scale * PLAYER_SCALE;
            const b = bob * PLAYER_SCALE;
            const c = Math.cos(rotRad), s = Math.sin(rotRad);
            const tx = (x, y)=>[
                    px + offX + x * c - y * s,
                    py + offY + x * s + y * c
                ];
            const [x0, y0] = tx(-hw - ts * 0.35, -hh + b);
            const [x1, y1] = tx(hw - ts * 0.35, -hh + b);
            const [x2, y2] = tx(hw + ts, hh + b);
            const [x3, y3] = tx(-hw + ts, hh + b);
            return [
                x0,
                y0,
                x1,
                y1,
                x2,
                y2,
                x3,
                y3
            ];
        };
        const writeUvQuad = (out, q)=>{
            out[0] = q[0];
            out[1] = q[1];
            out[2] = 0;
            out[3] = 0;
            out[4] = q[4];
            out[5] = q[5];
            out[6] = 1;
            out[7] = 1;
            out[8] = q[2];
            out[9] = q[3];
            out[10] = 1;
            out[11] = 0;
            out[12] = q[0];
            out[13] = q[1];
            out[14] = 0;
            out[15] = 0;
            out[16] = q[6];
            out[17] = q[7];
            out[18] = 0;
            out[19] = 1;
            out[20] = q[4];
            out[21] = q[5];
            out[22] = 1;
            out[23] = 1;
        };
        writeUvQuad(this.leftPlayerQuad, buildPlayerCorners(lx, ly, lAnim.stretch, lAnim.lean, lAnim.bob, lAnim.rotRad, 1.0));
        writeUvQuad(this.rightPlayerQuad, buildPlayerCorners(rx, ry, rAnim.stretch, rAnim.lean, rAnim.bob, rAnim.rotRad, 1.0));
        const bHalf = 0.5 * BALL_SCALE;
        writeUvQuad(this.ballQuadData, [
            bx - bHalf,
            by - bHalf,
            bx + bHalf,
            by - bHalf,
            bx + bHalf,
            by + bHalf,
            bx - bHalf,
            by + bHalf
        ]);
        let mOff = 0;
        const pushMaskQuad = (q)=>{
            const m = this.maskVertData;
            m[mOff++] = q[0];
            m[mOff++] = q[1];
            m[mOff++] = q[4];
            m[mOff++] = q[5];
            m[mOff++] = q[2];
            m[mOff++] = q[3];
            m[mOff++] = q[0];
            m[mOff++] = q[1];
            m[mOff++] = q[6];
            m[mOff++] = q[7];
            m[mOff++] = q[4];
            m[mOff++] = q[5];
        };
        pushMaskQuad(buildPlayerCorners(lx, ly, lAnim.stretch, lAnim.lean, lAnim.bob, lAnim.rotRad, 1.25));
        pushMaskQuad(buildPlayerCorners(rx, ry, rAnim.stretch, rAnim.lean, rAnim.bob, rAnim.rotRad, 1.25));
        const ballMaskR = 0.5 * 1.26 * BALL_SCALE;
        const segs = 36;
        for(let i = 0; i < segs; i++){
            const a0 = i / segs * Math.PI * 2;
            const a1 = (i + 1) / segs * Math.PI * 2;
            this.maskVertData[mOff++] = bx;
            this.maskVertData[mOff++] = by;
            this.maskVertData[mOff++] = bx + Math.cos(a0) * ballMaskR;
            this.maskVertData[mOff++] = by + Math.sin(a0) * ballMaskR;
            this.maskVertData[mOff++] = bx + Math.cos(a1) * ballMaskR;
            this.maskVertData[mOff++] = by + Math.sin(a1) * ballMaskR;
        }
        let fOff = 0;
        const fBuf = this.flatDynData;
        const shadowCol = linColor(THEME.shadow);
        const pushFlatV = (x, y, c)=>{
            if (fOff + 6 > fBuf.length) return;
            fBuf[fOff++] = x;
            fBuf[fOff++] = y;
            fBuf[fOff++] = c[0];
            fBuf[fOff++] = c[1];
            fBuf[fOff++] = c[2];
            fBuf[fOff++] = c[3];
        };
        const pushFlatQuad = (q, c)=>{
            pushFlatV(q[0], q[1], c);
            pushFlatV(q[4], q[5], c);
            pushFlatV(q[2], q[3], c);
            pushFlatV(q[0], q[1], c);
            pushFlatV(q[6], q[7], c);
            pushFlatV(q[4], q[5], c);
        };
        const pShOffX = 0.1 * PLAYER_SCALE, pShOffY = -0.1 * PLAYER_SCALE;
        pushFlatQuad(buildPlayerCorners(lx, ly, lAnim.stretch, lAnim.lean, lAnim.bob, lAnim.rotRad, 1.0, pShOffX, pShOffY), shadowCol);
        pushFlatQuad(buildPlayerCorners(rx, ry, rAnim.stretch, rAnim.lean, rAnim.bob, rAnim.rotRad, 1.0, pShOffX, pShOffY), shadowCol);
        let blockVertCount = 0;
        const bOut = this.blockVertData;
        const lBot = linColor(THEME.cyanBodyBottom), lTop = linColor(THEME.cyanBodyTop), lBor = linColor(THEME.cyanAccent);
        const rBot = linColor(THEME.pinkBodyBottom), rTop = linColor(THEME.pinkBodyTop), rBor = linColor(THEME.pinkAccent);
        const shieldW = 0.58, shieldH = 2.24;
        for(let i = 0; i < 10; i++){
            const blk = sim.blocks[i];
            if (blk.health <= 0) continue;
            const isLeft = i < 5;
            const idx = isLeft ? i : i - 5;
            const sx = (isLeft ? -1 : 1) * toFloat(SHIELD_CENTER_X);
            const sy = toFloat(SHIELD_BASE_Y + idx * SHIELD_STEP_Y);
            const dmg = 1 - blk.health / MAX_BLOCK_HEALTH;
            const shCx = sx + 0.12 * shieldW;
            const shCy = sy - 0.032 * shieldH;
            const shHw = shieldW * 1.08 * 0.5;
            const shHh = shieldH * 1.025 * 0.5;
            pushFlatQuad([
                shCx - shHw,
                shCy - shHh,
                shCx + shHw,
                shCy - shHh,
                shCx + shHw,
                shCy + shHh,
                shCx - shHw,
                shCy + shHh
            ], shadowCol);
            const hw = shieldW * 0.5, hh = shieldH * 0.5;
            const bot = isLeft ? lBot : rBot, top = isLeft ? lTop : rTop, bor = isLeft ? lBor : rBor;
            const corners = [
                [
                    sx - hw,
                    sy - hh,
                    0,
                    0
                ],
                [
                    sx + hw,
                    sy + hh,
                    1,
                    1
                ],
                [
                    sx + hw,
                    sy - hh,
                    1,
                    0
                ],
                [
                    sx - hw,
                    sy - hh,
                    0,
                    0
                ],
                [
                    sx - hw,
                    sy + hh,
                    0,
                    1
                ],
                [
                    sx + hw,
                    sy + hh,
                    1,
                    1
                ]
            ];
            for (const [vx, vy, u, v] of corners){
                const o = blockVertCount * 17;
                bOut[o + 0] = vx;
                bOut[o + 1] = vy;
                bOut[o + 2] = u;
                bOut[o + 3] = v;
                bOut[o + 4] = bot[0];
                bOut[o + 5] = bot[1];
                bOut[o + 6] = bot[2];
                bOut[o + 7] = bot[3];
                bOut[o + 8] = top[0];
                bOut[o + 9] = top[1];
                bOut[o + 10] = top[2];
                bOut[o + 11] = top[3];
                bOut[o + 12] = bor[0];
                bOut[o + 13] = bor[1];
                bOut[o + 14] = bor[2];
                bOut[o + 15] = bor[3];
                bOut[o + 16] = dmg;
                blockVertCount++;
            }
        }
        const bShX = bx + 0.1 * BALL_SCALE, bShY = by - 0.1 * BALL_SCALE;
        const bShR = 0.48 * BALL_SCALE;
        for(let i = 0; i < segs; i++){
            const a0 = i / segs * Math.PI * 2;
            const a1 = (i + 1) / segs * Math.PI * 2;
            pushFlatV(bShX, bShY, shadowCol);
            pushFlatV(bShX + Math.cos(a0) * bShR, bShY + Math.sin(a0) * bShR, shadowCol);
            pushFlatV(bShX + Math.cos(a1) * bShR, bShY + Math.sin(a1) * bShR, shadowCol);
        }
        const shadowFloatEnd = fOff;
        const shardFloatStart = fOff;
        for (const sh of fx.shards){
            const a = Math.max(0, Math.min(1, sh.remaining / sh.lifetime));
            const c = [
                srgbToLin(sh.r),
                srgbToLin(sh.g),
                srgbToLin(sh.b),
                a
            ];
            const hw = sh.sx * 0.5, hh = sh.sy * 0.5;
            const cs = Math.cos(sh.rot), sn = Math.sin(sh.rot);
            const tx = (x, y)=>[
                    sh.x + x * cs - y * sn,
                    sh.y + x * sn + y * cs
                ];
            const [x0, y0] = tx(-hw, -hh);
            const [x1, y1] = tx(hw, -hh);
            const [x2, y2] = tx(hw, hh);
            const [x3, y3] = tx(-hw, hh);
            pushFlatQuad([
                x0,
                y0,
                x1,
                y1,
                x2,
                y2,
                x3,
                y3
            ], c);
        }
        const shardFloatEnd = fOff;
        let gOff = 0;
        const gBuf = this.glowDynData;
        const pushGlow = (cx, cy, w, h, col, alpha)=>{
            const lc = linColor(col, alpha);
            const hw = w * 0.5, hh = h * 0.5;
            const pts = [
                [
                    cx - hw,
                    cy - hh,
                    0,
                    0
                ],
                [
                    cx + hw,
                    cy + hh,
                    1,
                    1
                ],
                [
                    cx + hw,
                    cy - hh,
                    1,
                    0
                ],
                [
                    cx - hw,
                    cy - hh,
                    0,
                    0
                ],
                [
                    cx - hw,
                    cy + hh,
                    0,
                    1
                ],
                [
                    cx + hw,
                    cy + hh,
                    1,
                    1
                ]
            ];
            for (const [x, y, u, v] of pts){
                gBuf[gOff++] = x;
                gBuf[gOff++] = y;
                gBuf[gOff++] = u;
                gBuf[gOff++] = v;
                gBuf[gOff++] = lc[0];
                gBuf[gOff++] = lc[1];
                gBuf[gOff++] = lc[2];
                gBuf[gOff++] = lc[3];
            }
        };
        pushGlow(-10.35, 0, 1.1 * RADIAL_GLOW_UNIT, 4.85 * RADIAL_GLOW_UNIT, THEME.cyanAccent, 0.3);
        pushGlow(10.35, 0, 1.1 * RADIAL_GLOW_UNIT, 4.85 * RADIAL_GLOW_UNIT, THEME.pinkAccent, 0.2);
        pushGlow(lx, ly, 1.22 * PLAYER_SCALE * RADIAL_GLOW_UNIT, 1.34 * PLAYER_SCALE * RADIAL_GLOW_UNIT, THEME.cyanGlow, THEME.cyanGlow[3]);
        pushGlow(rx, ry, 1.22 * PLAYER_SCALE * RADIAL_GLOW_UNIT, 1.34 * PLAYER_SCALE * RADIAL_GLOW_UNIT, THEME.pinkGlow, THEME.pinkGlow[3]);
        const bGlowSize = lerp(1.45, 2.15, ballEnergy) * BALL_SCALE * RADIAL_GLOW_UNIT;
        pushGlow(bx, by, bGlowSize, bGlowSize, ballGlowCol, ballGlowAlpha);
        const hudPulse = 0.22 * (0.9 + Math.sin(unscaledTime * 1.6) * 0.1);
        this.hudGlowUniform.set([
            ...linColor(THEME.cyanAccent),
            ...linColor(THEME.centerNeutral),
            ...linColor(THEME.redAccent),
            this.hudGeo.halfWidth,
            this.hudGeo.halfHeight,
            this.hudGeo.notchX,
            0.24,
            hudPulse,
            0,
            0,
            0
        ]);
        for(let i = 0; i < this.hudGeo.scoreMarkGlows.length; i++){
            const sm = this.hudGeo.scoreMarkGlows[i];
            this.scoreMarkUniforms[i].set([
                ...linColor(sm.color),
                0.18,
                hudPulse,
                0,
                0,
                sm.v0.x,
                sm.v0.y,
                sm.v1.x,
                sm.v1.y,
                sm.v2.x,
                sm.v2.y,
                sm.v3.x,
                sm.v3.y
            ]);
        }
        this.screenParams.set([
            1.0,
            glitchIntensity,
            unscaledTime,
            fx.flashAlpha,
            fx.flashColor[0],
            fx.flashColor[1],
            fx.flashColor[2],
            menuFx
        ]);
        this.r2d.setPostProcessUniforms('screen_effect', this.screenParams);
        this.r2d.drawCustomMesh2D('faceted_bg', this.bg.vertices, null, 0, {
            vertexCount: this.bg.vertexCount
        });
        this.r2d.beginStencilMask(4);
        this.r2d.drawCustomMesh2D('trail_mask', this.maskVertData.subarray(0, mOff), null, 1);
        this.r2d.endStencilMask();
        this.r2d.setStencilTest('not-equal', 4);
        const lt = fx.leftVisual.trail.buildVertices(this.leftTrailBuf);
        if (lt.vertexCount > 0) {
            this.r2d.drawCustomMesh2D('trail_2d', lt.vertices.subarray(0, lt.vertexCount * 6), null, 2, {
                vertexCount: lt.vertexCount
            });
        }
        const rt = fx.rightVisual.trail.buildVertices(this.rightTrailBuf);
        if (rt.vertexCount > 0) {
            this.r2d.drawCustomMesh2D('trail_2d', rt.vertices.subarray(0, rt.vertexCount * 6), null, 2, {
                vertexCount: rt.vertexCount
            });
        }
        const bt = fx.ballTrail.buildVertices(this.ballTrailBuf);
        if (bt.vertexCount > 0) {
            this.r2d.drawCustomMesh2D('trail_2d', bt.vertices.subarray(0, bt.vertexCount * 6), null, 2, {
                vertexCount: bt.vertexCount
            });
        }
        this.r2d.setStencilTest('always');
        if (shadowFloatEnd > 0) {
            this.r2d.drawCustomMesh2D('flat_poly', fBuf.subarray(0, shadowFloatEnd), null, 3);
        }
        if (gOff > 0) {
            this.r2d.drawCustomMesh2D('additive_glow', gBuf.subarray(0, gOff), null, 4, {
                blend: 'additive'
            });
        }
        if (blockVertCount > 0) {
            this.r2d.drawCustomMesh2D('goal_wall_block', this.blockVertData.subarray(0, blockVertCount * 17), null, 5, {
                vertexCount: blockVertCount
            });
        }
        this.r2d.drawCustomMesh2D('geometric_player', this.leftPlayerQuad, this.leftPlayerStyle, 6, {
            vertexCount: 6
        });
        this.r2d.drawCustomMesh2D('geometric_player', this.rightPlayerQuad, this.rightPlayerStyle, 6, {
            vertexCount: 6
        });
        this.r2d.drawCustomMesh2D('stylized_ball', this.ballQuadData, this.ballStyle, 7, {
            vertexCount: 6
        });
        if (shardFloatEnd > shardFloatStart) {
            this.r2d.drawCustomMesh2D('flat_poly', fBuf.subarray(shardFloatStart, shardFloatEnd), null, 8);
        }
        this.r2d.drawCustomMesh2D('hud_glow_line', this.hudGeo.borderGlowQuad, this.hudGlowUniform, 9, {
            blend: 'additive',
            vertexCount: 6
        });
        if (this.hudGeo.polyVertexCount > 0) {
            this.r2d.drawCustomMesh2D('flat_poly', this.hudLinVerts, null, 10, {
                vertexCount: this.hudGeo.polyVertexCount
            });
        }
        for(let i = 0; i < this.hudGeo.scoreMarkGlows.length; i++){
            this.r2d.drawCustomMesh2D('score_mark_glow', this.hudGeo.scoreMarkGlows[i].quadVerts, this.scoreMarkUniforms[i], 11, {
                blend: 'additive',
                vertexCount: 6
            });
        }
        this.r2d.render(EMPTY_WORLD);
        return lb;
    }
}
