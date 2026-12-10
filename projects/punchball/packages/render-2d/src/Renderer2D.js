import { loadWgsl } from "../../render-core/wgsl.js";
import { SDF_SS, SDF_ATLAS_SIZE, sdfFont, buildSdfAtlas } from "./FontAtlas.js";
import { countTileInstances, fillTileInstances, tileChunks } from "./Tilemap2D.js";
import { parallaxFrame } from "./Parallax2D.js";
import { clampCamera2D, computeLetterboxViewport, packCamera2DUniform } from "./Camera2D.js";
import { Light2D } from "./Light2D.js";
import { GpuParticles2D } from "./Particles2D.js";
import { svgTriangleList, tessellateSvgPath } from "./Svg2D.js";
const shader2D = await loadWgsl(new URL('../shaders/sprite_2d_instanced.wgsl', import.meta.url), {
    validate: true
});
const tileShader2D = await loadWgsl(new URL('../shaders/tile_2d.wgsl', import.meta.url), {
    validate: true
});
const shapeShader2D = await loadWgsl(new URL('../shaders/shape_2d.wgsl', import.meta.url), {
    validate: true
});
const lineShader = await loadWgsl(new URL('../shaders/line_2d.wgsl', import.meta.url), {
    validate: true
});
const textShader2D = await loadWgsl(new URL('../shaders/text_2d.wgsl', import.meta.url), {
    validate: true
});
const blitShader2D = await loadWgsl(new URL('../shaders/blit_2d.wgsl', import.meta.url), {
    validate: true
});
export function blendState2D(mode) {
    if (mode === "additive") {
        return {
            color: {
                srcFactor: "src-alpha",
                dstFactor: "one",
                operation: "add"
            },
            alpha: {
                srcFactor: "zero",
                dstFactor: "one",
                operation: "add"
            }
        };
    }
    if (mode === "alpha") {
        return {
            color: {
                srcFactor: "src-alpha",
                dstFactor: "one-minus-src-alpha",
                operation: "add"
            },
            alpha: {
                srcFactor: "one",
                dstFactor: "one-minus-src-alpha",
                operation: "add"
            }
        };
    }
    return {
        color: {
            srcFactor: "one",
            dstFactor: "one-minus-src-alpha",
            operation: "add"
        },
        alpha: {
            srcFactor: "one",
            dstFactor: "one-minus-src-alpha",
            operation: "add"
        }
    };
}
export function depthStencilState2D(depthWrite, depthCompare, stencilMode = "none") {
    const base = {
        format: "depth24plus-stencil8",
        depthWriteEnabled: depthWrite,
        depthCompare
    };
    if (stencilMode === "write") {
        const face = {
            compare: "always",
            passOp: "replace",
            failOp: "keep",
            depthFailOp: "keep"
        };
        base.stencilFront = face;
        base.stencilBack = face;
    } else if (stencilMode === "test-equal") {
        const face = {
            compare: "equal",
            passOp: "keep",
            failOp: "keep",
            depthFailOp: "keep"
        };
        base.stencilFront = face;
        base.stencilBack = face;
    } else if (stencilMode === "test-not-equal") {
        const face = {
            compare: "not-equal",
            passOp: "keep",
            failOp: "keep",
            depthFailOp: "keep"
        };
        base.stencilFront = face;
        base.stencilBack = face;
    }
    return base;
}
export class Renderer2D {
    renderer;
    device;
    assets;
    pipeline;
    tilePipeline;
    maxInstances;
    transformBuffers;
    materialBuffers;
    shapePipeline;
    maxShapeInstances;
    shapeInstanceBuffer;
    shapeData;
    shapeScratch;
    shapeZ;
    shapeOrder;
    frameIndex;
    materialNeedsUpload;
    lastStructuralGen;
    lastMemoryBuffer;
    cachedMemView;
    cameraBuffer;
    cameraBindGroupLayout;
    cameraBindGroup;
    textureBindGroupLayout;
    textureBindGroups;
    quadMeshId;
    lineData;
    lineCount;
    lineBuffer;
    linePipeline;
    immShapeData;
    immShapeCount;
    polyData;
    polyVertexCount;
    svgMeshes;
    polyBuffer;
    polyPipeline;
    parallaxLayers;
    lights2D;
    light2DPass;
    particles2D;
    camera2D;
    camera2DBounds;
    maxParallaxInstances;
    parallaxTransformBuffer;
    parallaxMaterialBuffer;
    textPipeline;
    sdfTexture;
    sdfBindGroup;
    sdfSampler;
    textInstanceBuffer;
    maxTextChars;
    charWidths;
    pipelineCache;
    spriteShaderModule;
    tileShaderModule;
    shapeShaderModule;
    lineShaderModule;
    textShaderModule;
    blitShaderModule;
    spritePipelineLayout;
    cameraOnlyPipelineLayout;
    customUniformBindGroupLayout;
    activeStencilMode;
    activeStencilRef;
    spriteBlendMode;
    immShapeStates;
    polyRuns;
    lineRuns;
    customMaterials;
    customDraws;
    customVertexBuffer;
    customVertexCapacity;
    customIndexBuffer;
    customIndexCapacity;
    customUniformPool;
    offscreenConfig;
    offscreenWidth;
    offscreenHeight;
    offscreenMsaaTex;
    offscreenColorTex;
    offscreenPingPongTex;
    offscreenDepthStencilTex;
    postSampler;
    postBindGroupLayoutNoUniform;
    postBindGroupLayoutWithUniform;
    blitPipelineCache;
    postProcessPasses;
    constructor(renderer){
        this.renderer = renderer;
        this.maxInstances = 0;
        this.transformBuffers = [];
        this.materialBuffers = [];
        this.maxShapeInstances = 0;
        this.shapeInstanceBuffer = null;
        this.shapeData = null;
        this.shapeScratch = null;
        this.shapeZ = null;
        this.shapeOrder = null;
        this.frameIndex = 0;
        this.materialNeedsUpload = [
            true,
            true,
            true
        ];
        this.lastStructuralGen = -1;
        this.lastMemoryBuffer = null;
        this.cachedMemView = null;
        this.textureBindGroups = new Map();
        this.quadMeshId = 0;
        this.lineData = new Float32Array(10000 * 12);
        this.lineCount = 0;
        this.immShapeData = new Float32Array(4096 * 28);
        this.immShapeCount = 0;
        this.polyData = new Float32Array(65536 * 6);
        this.polyVertexCount = 0;
        this.svgMeshes = new Map();
        this.parallaxLayers = [];
        this.lights2D = null;
        this.light2DPass = null;
        this.particles2D = [];
        this.camera2D = null;
        this.camera2DBounds = null;
        this.maxParallaxInstances = 0;
        this.parallaxTransformBuffer = null;
        this.parallaxMaterialBuffer = null;
        this.sdfTexture = null;
        this.sdfBindGroup = null;
        this.sdfSampler = null;
        this.textInstanceBuffer = null;
        this.maxTextChars = 0;
        this.charWidths = new Float32Array(96);
        this.pipelineCache = new Map();
        this.spriteShaderModule = null;
        this.tileShaderModule = null;
        this.shapeShaderModule = null;
        this.lineShaderModule = null;
        this.textShaderModule = null;
        this.blitShaderModule = null;
        this.spritePipelineLayout = null;
        this.cameraOnlyPipelineLayout = null;
        this.customUniformBindGroupLayout = null;
        this.activeStencilMode = "none";
        this.activeStencilRef = 0;
        this.spriteBlendMode = "premultiplied";
        this.immShapeStates = [];
        this.polyRuns = [];
        this.lineRuns = [];
        this.customMaterials = new Map();
        this.customDraws = [];
        this.customVertexBuffer = null;
        this.customVertexCapacity = 0;
        this.customIndexBuffer = null;
        this.customIndexCapacity = 0;
        this.customUniformPool = [];
        this.offscreenConfig = null;
        this.offscreenWidth = 0;
        this.offscreenHeight = 0;
        this.offscreenMsaaTex = null;
        this.offscreenColorTex = null;
        this.offscreenPingPongTex = null;
        this.offscreenDepthStencilTex = null;
        this.postSampler = null;
        this.postBindGroupLayoutNoUniform = null;
        this.postBindGroupLayoutWithUniform = null;
        this.blitPipelineCache = new Map();
        this.postProcessPasses = [];
    }
    init() {
        this.device = this.renderer.device;
        this.assets = this.renderer.assets;
        this.cameraBuffer = this.device.createBuffer({
            size: 32,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        const cameraBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                {
                    binding: 0,
                    visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                    buffer: {
                        type: "uniform"
                    }
                }
            ]
        });
        this.cameraBindGroupLayout = cameraBindGroupLayout;
        this.textureBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                {
                    binding: 0,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: {}
                },
                {
                    binding: 1,
                    visibility: GPUShaderStage.FRAGMENT,
                    sampler: {}
                }
            ]
        });
        this.customUniformBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                {
                    binding: 0,
                    visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                    buffer: {
                        type: "uniform"
                    }
                }
            ]
        });
        this.cameraBindGroup = this.device.createBindGroup({
            layout: cameraBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer: this.cameraBuffer
                    }
                }
            ]
        });
        this.spritePipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [
                cameraBindGroupLayout,
                this.textureBindGroupLayout
            ]
        });
        this.cameraOnlyPipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [
                cameraBindGroupLayout
            ]
        });
        this.spriteShaderModule = this.device.createShaderModule({
            code: shader2D
        });
        this.tileShaderModule = this.device.createShaderModule({
            code: tileShader2D
        });
        this.shapeShaderModule = this.device.createShaderModule({
            code: shapeShader2D
        });
        this.lineShaderModule = this.device.createShaderModule({
            code: lineShader
        });
        this.textShaderModule = this.device.createShaderModule({
            code: textShader2D
        });
        const fmt = this.renderer.gpuFormat;
        const msaa = this.renderer.msaaCount;
        this.pipeline = this.getBuiltinPipeline("sprite", "premultiplied", "none", fmt, msaa);
        this.tilePipeline = this.getBuiltinPipeline("tile", "premultiplied", "none", fmt, msaa);
        this.shapePipeline = this.getBuiltinPipeline("shape", "premultiplied", "none", fmt, msaa);
        this.linePipeline = this.getBuiltinPipeline("line", "premultiplied", "none", fmt, msaa);
        this.polyPipeline = this.getBuiltinPipeline("poly", "premultiplied", "none", fmt, msaa);
        this.textPipeline = this.getBuiltinPipeline("text", "premultiplied", "none", fmt, msaa);
        this.lineBuffer = this.device.createBuffer({
            size: this.lineData.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
        });
        this.polyBuffer = this.device.createBuffer({
            size: this.polyData.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
        });
        this.sdfSampler = this.device.createSampler({
            magFilter: "linear",
            minFilter: "linear",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge"
        });
        this.measureGlyphWidths();
        if (this.quadMeshId === 0) this.createQuadMesh();
        console.log("[Renderer2D] Initialization complete. Proportional EDT SDF Pipeline Ready.");
    }
    getBuiltinPipeline(kind, blend, stencilMode, format, sampleCount) {
        const key = `${kind}:${blend}:${stencilMode}:${format}:${sampleCount}`;
        const cached = this.pipelineCache.get(key);
        if (cached) return cached;
        const vertexBufferLayout = {
            arrayStride: 20,
            stepMode: "vertex",
            attributes: [
                {
                    shaderLocation: 0,
                    offset: 0,
                    format: "float32x3"
                },
                {
                    shaderLocation: 1,
                    offset: 12,
                    format: "float32x2"
                }
            ]
        };
        const instanceTransformLayout = {
            arrayStride: 24,
            stepMode: "instance",
            attributes: [
                {
                    shaderLocation: 2,
                    offset: 0,
                    format: "float32x4"
                },
                {
                    shaderLocation: 3,
                    offset: 16,
                    format: "float32x2"
                }
            ]
        };
        const instanceMaterialLayout = {
            arrayStride: 36,
            stepMode: "instance",
            attributes: [
                {
                    shaderLocation: 4,
                    offset: 0,
                    format: "float32x4"
                },
                {
                    shaderLocation: 5,
                    offset: 16,
                    format: "float32"
                },
                {
                    shaderLocation: 6,
                    offset: 20,
                    format: "float32x4"
                }
            ]
        };
        const target = stencilMode === "write" ? {
            format,
            writeMask: 0
        } : {
            format,
            blend: blendState2D(blend)
        };
        let desc;
        if (kind === "sprite" || kind === "tile") {
            const mod = kind === "sprite" ? this.spriteShaderModule : this.tileShaderModule;
            desc = {
                layout: this.spritePipelineLayout,
                vertex: {
                    module: mod,
                    entryPoint: "vs_main",
                    buffers: [
                        vertexBufferLayout,
                        instanceTransformLayout,
                        instanceMaterialLayout
                    ]
                },
                fragment: {
                    module: mod,
                    entryPoint: "fs_main",
                    targets: [
                        target
                    ]
                },
                depthStencil: depthStencilState2D(true, "less", stencilMode),
                multisample: {
                    count: sampleCount
                },
                primitive: {
                    topology: "triangle-list",
                    cullMode: "none"
                }
            };
        } else if (kind === "shape") {
            const mod = this.shapeShaderModule;
            desc = {
                layout: this.cameraOnlyPipelineLayout,
                vertex: {
                    module: mod,
                    entryPoint: "vs_main",
                    buffers: [
                        vertexBufferLayout,
                        {
                            arrayStride: 112,
                            stepMode: "instance",
                            attributes: [
                                {
                                    shaderLocation: 2,
                                    offset: 0,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 3,
                                    offset: 16,
                                    format: "float32x2"
                                },
                                {
                                    shaderLocation: 4,
                                    offset: 24,
                                    format: "float32"
                                },
                                {
                                    shaderLocation: 5,
                                    offset: 28,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 6,
                                    offset: 44,
                                    format: "float32x2"
                                },
                                {
                                    shaderLocation: 7,
                                    offset: 52,
                                    format: "float32"
                                },
                                {
                                    shaderLocation: 8,
                                    offset: 56,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 9,
                                    offset: 72,
                                    format: "float32"
                                },
                                {
                                    shaderLocation: 10,
                                    offset: 76,
                                    format: "float32"
                                },
                                {
                                    shaderLocation: 11,
                                    offset: 80,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 12,
                                    offset: 96,
                                    format: "float32x4"
                                }
                            ]
                        }
                    ]
                },
                fragment: {
                    module: mod,
                    entryPoint: "fs_main",
                    targets: [
                        target
                    ]
                },
                primitive: {
                    topology: "triangle-list",
                    cullMode: "none"
                },
                multisample: {
                    count: sampleCount
                },
                depthStencil: depthStencilState2D(false, "always", stencilMode)
            };
        } else if (kind === "line" || kind === "poly") {
            const mod = this.lineShaderModule;
            desc = {
                layout: this.cameraOnlyPipelineLayout,
                vertex: {
                    module: mod,
                    entryPoint: "vs_main",
                    buffers: [
                        {
                            arrayStride: 24,
                            stepMode: "vertex",
                            attributes: [
                                {
                                    shaderLocation: 0,
                                    offset: 0,
                                    format: "float32x2"
                                },
                                {
                                    shaderLocation: 1,
                                    offset: 8,
                                    format: "float32x4"
                                }
                            ]
                        }
                    ]
                },
                fragment: {
                    module: mod,
                    entryPoint: "fs_main",
                    targets: [
                        target
                    ]
                },
                primitive: {
                    topology: kind === "line" ? "line-list" : "triangle-list"
                },
                multisample: {
                    count: sampleCount
                },
                depthStencil: depthStencilState2D(false, "always", stencilMode)
            };
        } else {
            const mod = this.textShaderModule;
            desc = {
                layout: this.spritePipelineLayout,
                vertex: {
                    module: mod,
                    entryPoint: "vs_main",
                    buffers: [
                        vertexBufferLayout,
                        {
                            arrayStride: 72,
                            stepMode: "instance",
                            attributes: [
                                {
                                    shaderLocation: 2,
                                    offset: 0,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 3,
                                    offset: 16,
                                    format: "float32x2"
                                },
                                {
                                    shaderLocation: 4,
                                    offset: 24,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 5,
                                    offset: 40,
                                    format: "float32x4"
                                },
                                {
                                    shaderLocation: 6,
                                    offset: 56,
                                    format: "float32x4"
                                }
                            ]
                        }
                    ]
                },
                fragment: {
                    module: mod,
                    entryPoint: "fs_main",
                    targets: [
                        target
                    ]
                },
                depthStencil: depthStencilState2D(false, "always", stencilMode),
                multisample: {
                    count: sampleCount
                },
                primitive: {
                    topology: "triangle-list",
                    cullMode: "none"
                }
            };
        }
        const pipeline = this.device.createRenderPipeline(desc);
        this.pipelineCache.set(key, pipeline);
        return pipeline;
    }
    measureGlyphWidths() {
        if (typeof OffscreenCanvas === "undefined") {
            this.charWidths.fill(0.5);
            return;
        }
        const ctx = new OffscreenCanvas(1, 1).getContext("2d");
        ctx.font = sdfFont();
        for(let i = 0; i < 96; i++){
            const char = String.fromCharCode(32 + i);
            this.charWidths[i] = ctx.measureText(char).width / (76 * SDF_SS);
            if (char === " ") this.charWidths[i] = 0.3;
        }
    }
    ensureSdfAtlas() {
        if (this.sdfBindGroup) return;
        const atlasTexture = this.generateSDFAtlas();
        this.sdfBindGroup = this.device.createBindGroup({
            layout: this.textureBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: atlasTexture.createView()
                },
                {
                    binding: 1,
                    resource: this.sdfSampler
                }
            ]
        });
    }
    generateSDFAtlas() {
        const sdf = buildSdfAtlas();
        const atlasSize = SDF_ATLAS_SIZE;
        const texture = this.device.createTexture({
            size: [
                atlasSize,
                atlasSize,
                1
            ],
            format: "r8unorm",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
        });
        this.device.queue.writeTexture({
            texture
        }, sdf, {
            bytesPerRow: atlasSize,
            rowsPerImage: atlasSize
        }, [
            atlasSize,
            atlasSize,
            1
        ]);
        return texture;
    }
    ensureBufferSize(count) {
        if (count <= this.maxInstances) return;
        for (const buf of this.transformBuffers){
            if (buf) buf.destroy();
        }
        for (const buf of this.materialBuffers){
            if (buf) buf.destroy();
        }
        this.transformBuffers = [];
        this.materialBuffers = [];
        this.maxInstances = Math.max(count, 1000);
        for(let i = 0; i < 3; i++){
            this.transformBuffers.push(this.device.createBuffer({
                size: this.maxInstances * 24,
                usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
            }));
            this.materialBuffers.push(this.device.createBuffer({
                size: this.maxInstances * 36,
                usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
            }));
        }
        this.materialNeedsUpload.fill(true);
    }
    createQuadMesh() {
        const vertices = new Float32Array([
            -0.5,
            -0.5,
            0.0,
            0.0,
            1.0,
            0.5,
            -0.5,
            0.0,
            1.0,
            1.0,
            -0.5,
            0.5,
            0.0,
            0.0,
            0.0,
            0.5,
            0.5,
            0.0,
            1.0,
            0.0
        ]);
        const indices = new Uint16Array([
            0,
            1,
            2,
            2,
            1,
            3
        ]);
        this.quadMeshId = this.assets.createMesh(vertices, indices);
        return this.quadMeshId;
    }
    getTextureBindGroup(texId) {
        const cached = this.textureBindGroups.get(texId);
        if (cached) return cached;
        const texture = this.assets.getTexture(texId);
        const group = this.device.createBindGroup({
            layout: this.textureBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: texture.createView()
                },
                {
                    binding: 1,
                    resource: this.assets.getSampler(0)
                }
            ]
        });
        this.textureBindGroups.set(texId, group);
        return group;
    }
    screenToWorld(screenX, screenY, cameraEntityView) {
        if (!cameraEntityView || cameraEntityView.len === 0 || !cameraEntityView.arrays) return [
            0,
            0
        ];
        const camPos = cameraEntityView.arrays["Transform2D"];
        const camData = cameraEntityView.arrays["Camera"];
        const zoom = camData[0];
        const ndcX = screenX / this.renderer.canvas.width * 2.0 - 1.0;
        const ndcY = -(screenY / this.renderer.canvas.height * 2.0 - 1.0);
        return [
            ndcX * (this.renderer.canvas.width * 0.5) / zoom + camPos[0],
            ndcY * (this.renderer.canvas.height * 0.5) / zoom + camPos[1]
        ];
    }
    pushDrawRun(runs, start, count, blend) {
        if (count <= 0) return;
        const mode = this.activeStencilMode;
        const ref = this.activeStencilRef;
        const prev = runs.length > 0 ? runs[runs.length - 1] : null;
        if (prev && prev.start + prev.count === start && prev.blend === blend && prev.stencilMode === mode && prev.stencilRef === ref) {
            prev.count += count;
        } else {
            runs.push({
                start,
                count,
                blend,
                stencilMode: mode,
                stencilRef: ref
            });
        }
    }
    beginStencilMask(ref = 1) {
        this.activeStencilMode = "write";
        this.activeStencilRef = ref & 0xff;
    }
    endStencilMask() {
        this.activeStencilMode = "none";
        this.activeStencilRef = 0;
    }
    setStencilTest(compare, ref = 1) {
        if (compare === "always") {
            this.activeStencilMode = "none";
            this.activeStencilRef = 0;
        } else if (compare === "equal") {
            this.activeStencilMode = "test-equal";
            this.activeStencilRef = ref & 0xff;
        } else {
            this.activeStencilMode = "test-not-equal";
            this.activeStencilRef = ref & 0xff;
        }
    }
    getStencilState() {
        return {
            mode: this.activeStencilMode,
            ref: this.activeStencilRef
        };
    }
    setSpriteBlendMode(blend) {
        this.spriteBlendMode = blend;
    }
    registerMaterial2D(name, desc) {
        if (!name || name.trim().length === 0) throw new Error("registerMaterial2D: name must be non-empty");
        if (!desc.wgsl || desc.wgsl.trim().length === 0) throw new Error(`registerMaterial2D(${name}): wgsl must be non-empty`);
        if (!desc.vertexLayout || !(desc.vertexLayout.arrayStride > 0)) {
            throw new Error(`registerMaterial2D(${name}): vertexLayout.arrayStride must be positive`);
        }
        if (desc.uniformSize !== undefined && desc.uniformSize < 0) {
            throw new Error(`registerMaterial2D(${name}): uniformSize must be non-negative`);
        }
        this.customMaterials.set(name, {
            desc: {
                ...desc
            },
            module: null,
            pipelineLayout: null,
            pipelines: new Map()
        });
    }
    hasMaterial2D(name) {
        return this.customMaterials.has(name);
    }
    drawCustomMesh2D(material, vertices, uniforms = null, z = 0, options = {}) {
        const entry = this.customMaterials.get(material);
        if (!entry) throw new Error(`drawCustomMesh2D: unknown material "${material}"`);
        const stride = entry.desc.vertexLayout.arrayStride;
        const vertexCount = options.vertexCount ?? Math.floor(vertices.byteLength / stride);
        const indices = options.indices ?? null;
        if (vertexCount <= 0 && (!indices || indices.length === 0)) return;
        const blend = options.blend ?? entry.desc.blend ?? "premultiplied";
        const stencilMode = options.stencilMode ?? entry.desc.stencil?.mode ?? this.activeStencilMode;
        const stencilRef = (options.stencilRef ?? entry.desc.stencil?.ref ?? this.activeStencilRef) & 0xff;
        const uniformCopy = uniforms ? new Uint8Array(uniforms.buffer, uniforms.byteOffset, uniforms.byteLength).slice() : null;
        const indexCopy = indices ? indices instanceof Uint32Array ? indices.slice() : indices.slice() : null;
        const indexFormat = indexCopy ? indexCopy instanceof Uint32Array ? "uint32" : "uint16" : null;
        this.customDraws.push({
            material,
            vertices: vertices.slice(),
            vertexCount,
            indices: indexCopy,
            indexFormat,
            uniforms: uniformCopy,
            z,
            order: this.customDraws.length,
            blend,
            stencilMode,
            stencilRef
        });
    }
    enableOffscreenTarget(options = {}) {
        const nextFormat = options.format ?? "rgba16float";
        const nextSampleCount = options.sampleCount ?? this.renderer.msaaCount ?? 1;
        const changed = !this.offscreenConfig || this.offscreenConfig.format !== nextFormat || this.offscreenConfig.sampleCount !== nextSampleCount;
        this.offscreenConfig = {
            format: nextFormat,
            fixedAspect: options.fixedAspect,
            sampleCount: nextSampleCount
        };
        if (changed) this.destroyOffscreenTextures();
    }
    disableOffscreenTarget() {
        this.offscreenConfig = null;
        this.destroyOffscreenTextures();
    }
    destroyOffscreenTextures() {
        this.offscreenMsaaTex?.destroy();
        this.offscreenColorTex?.destroy();
        this.offscreenPingPongTex?.destroy();
        this.offscreenDepthStencilTex?.destroy();
        this.offscreenMsaaTex = null;
        this.offscreenColorTex = null;
        this.offscreenPingPongTex = null;
        this.offscreenDepthStencilTex = null;
        this.offscreenWidth = 0;
        this.offscreenHeight = 0;
    }
    addPostProcessPass(desc) {
        if (!desc.name || desc.name.trim().length === 0) throw new Error("addPostProcessPass: name must be non-empty");
        if (!desc.wgsl || desc.wgsl.trim().length === 0) throw new Error(`addPostProcessPass(${desc.name}): wgsl must be non-empty`);
        const existingIdx = this.postProcessPasses.findIndex((p)=>p.desc.name === desc.name);
        const entry = {
            desc: {
                ...desc
            },
            module: null,
            pipelines: new Map(),
            uniformBuffer: null,
            pendingUniforms: null
        };
        if (existingIdx >= 0) {
            this.postProcessPasses[existingIdx].uniformBuffer?.destroy();
            this.postProcessPasses[existingIdx] = entry;
        } else {
            this.postProcessPasses.push(entry);
        }
    }
    setPostProcessUniforms(name, data) {
        const pass = this.postProcessPasses.find((p)=>p.desc.name === name);
        if (!pass) throw new Error(`setPostProcessUniforms: unknown pass "${name}"`);
        const copy = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
        pass.pendingUniforms = copy;
        if (pass.uniformBuffer && this.device) {
            this.device.queue.writeBuffer(pass.uniformBuffer, 0, copy.buffer, copy.byteOffset, copy.byteLength);
        }
    }
    removePostProcessPass(name) {
        const idx = this.postProcessPasses.findIndex((p)=>p.desc.name === name);
        if (idx < 0) return false;
        this.postProcessPasses[idx].uniformBuffer?.destroy();
        this.postProcessPasses.splice(idx, 1);
        return true;
    }
    getPostProcessPassNames() {
        return this.postProcessPasses.map((p)=>p.desc.name);
    }
    drawLine(x1, y1, x2, y2, color, width = 0, blend = "premultiplied") {
        if (width > 1) {
            const dx = x2 - x1, dy = y2 - y1;
            const len = Math.hypot(dx, dy);
            this.drawShape({
                x: (x1 + x2) / 2,
                y: (y1 + y2) / 2,
                rotation: Math.atan2(dy, dx),
                shape_type: 2,
                color: [
                    ...color
                ],
                extents_x: len / 2,
                extents_y: width / 2,
                blend
            });
            return;
        }
        if (this.lineCount >= 10000) return;
        const startVert = this.lineCount * 2;
        const offset = this.lineCount * 12;
        this.lineData[offset] = x1;
        this.lineData[offset + 1] = y1;
        this.lineData[offset + 2] = color[0];
        this.lineData[offset + 3] = color[1];
        this.lineData[offset + 4] = color[2];
        this.lineData[offset + 5] = color[3];
        this.lineData[offset + 6] = x2;
        this.lineData[offset + 7] = y2;
        this.lineData[offset + 8] = color[0];
        this.lineData[offset + 9] = color[1];
        this.lineData[offset + 10] = color[2];
        this.lineData[offset + 11] = color[3];
        this.lineCount++;
        this.pushDrawRun(this.lineRuns, startVert, 2, blend);
    }
    drawPolyline(points, width, color, blend = "premultiplied") {
        const n = points.length;
        if (n === 0) return;
        const startVert = this.polyVertexCount;
        const w = width / 2;
        const d = this.polyData;
        const pushV = (x, y)=>{
            if (this.polyVertexCount >= 65536) return;
            const o = this.polyVertexCount * 6;
            d[o] = x;
            d[o + 1] = y;
            d[o + 2] = color[0];
            d[o + 3] = color[1];
            d[o + 4] = color[2];
            d[o + 5] = color[3];
            this.polyVertexCount++;
        };
        const tri = (ax, ay, bx, by, cx, cy)=>{
            pushV(ax, ay);
            pushV(bx, by);
            pushV(cx, cy);
        };
        const fan = (cx, cy, x0, y0, a0, a1, r)=>{
            let sweep = a1 - a0;
            while(sweep > Math.PI * 2)sweep -= Math.PI * 2;
            while(sweep < -Math.PI * 2)sweep += Math.PI * 2;
            const steps = Math.max(1, Math.ceil(Math.abs(sweep) / 0.35));
            let px = x0, py = y0;
            for(let s = 1; s <= steps; s++){
                const a = a0 + sweep * (s / steps);
                const nx = cx + Math.cos(a) * r, ny = cy + Math.sin(a) * r;
                tri(cx, cy, px, py, nx, ny);
                px = nx;
                py = ny;
            }
        };
        if (n === 1) {
            const p = points[0];
            fan(p.x, p.y, p.x + w, p.y, 0, Math.PI * 2, w);
            this.pushDrawRun(this.polyRuns, startVert, this.polyVertexCount - startVert, blend);
            return;
        }
        const dirs = [];
        for(let i = 0; i < n - 1; i++){
            const dx = points[i + 1].x - points[i].x, dy = points[i + 1].y - points[i].y;
            const len = Math.hypot(dx, dy) || 1;
            dirs.push({
                x: dx / len,
                y: dy / len
            });
        }
        const lefts = new Array(n);
        const rights = new Array(n);
        for(let i = 0; i < n; i++){
            const p = points[i];
            if (i === 0) {
                const dd = dirs[0];
                lefts[i] = {
                    x: p.x - dd.y * w,
                    y: p.y + dd.x * w
                };
                rights[i] = {
                    x: p.x + dd.y * w,
                    y: p.y - dd.x * w
                };
            } else if (i === n - 1) {
                const dd = dirs[n - 2];
                lefts[i] = {
                    x: p.x - dd.y * w,
                    y: p.y + dd.x * w
                };
                rights[i] = {
                    x: p.x + dd.y * w,
                    y: p.y - dd.x * w
                };
            } else {
                const dA = dirs[i - 1], dB = dirs[i];
                const cross = dA.x * dB.y - dA.y * dB.x;
                const nAx = -dA.y, nAy = dA.x, nBx = -dB.y, nBy = dB.x;
                if (Math.abs(cross) < 1e-6) {
                    lefts[i] = {
                        x: p.x + nAx * w,
                        y: p.y + nAy * w
                    };
                    rights[i] = {
                        x: p.x - nAx * w,
                        y: p.y - nAy * w
                    };
                } else {
                    let mx = nAx + nBx, my = nAy + nBy;
                    const mlen = Math.hypot(mx, my) || 1;
                    mx /= mlen;
                    my /= mlen;
                    const cosHalf = Math.max(mx * nAx + my * nAy, 0.15);
                    const miter = w / cosHalf;
                    if (cross > 0) {
                        lefts[i] = {
                            x: p.x + mx * miter,
                            y: p.y + my * miter
                        };
                        rights[i] = null;
                    } else {
                        rights[i] = {
                            x: p.x - mx * miter,
                            y: p.y - my * miter
                        };
                        lefts[i] = null;
                    }
                }
            }
        }
        for(let i = 0; i < n - 1; i++){
            const dd = dirs[i];
            const nx = -dd.y * w, ny = dd.x * w;
            const p0 = points[i], p1 = points[i + 1];
            const sL = lefts[i] || {
                x: p0.x + nx,
                y: p0.y + ny
            };
            const sR = rights[i] || {
                x: p0.x - nx,
                y: p0.y - ny
            };
            const eL = lefts[i + 1] || {
                x: p1.x + nx,
                y: p1.y + ny
            };
            const eR = rights[i + 1] || {
                x: p1.x - nx,
                y: p1.y - ny
            };
            tri(sL.x, sL.y, sR.x, sR.y, eR.x, eR.y);
            tri(sL.x, sL.y, eR.x, eR.y, eL.x, eL.y);
        }
        for(let i = 1; i < n - 1; i++){
            const p = points[i];
            const dA = dirs[i - 1], dB = dirs[i];
            const cross = dA.x * dB.y - dA.y * dB.x;
            if (Math.abs(cross) < 1e-6) continue;
            if (cross > 0) {
                const m = lefts[i];
                const a0 = Math.atan2(-dA.x, dA.y);
                const a1 = Math.atan2(-dB.x, dB.y);
                let sweep = a1 - a0;
                while(sweep > Math.PI)sweep -= Math.PI * 2;
                while(sweep < -Math.PI)sweep += Math.PI * 2;
                const steps = Math.max(1, Math.ceil(Math.abs(sweep) / 0.35));
                let px = p.x + Math.cos(a0) * w, py = p.y + Math.sin(a0) * w;
                for(let s = 1; s <= steps; s++){
                    const a = a0 + sweep * (s / steps);
                    const qx = p.x + Math.cos(a) * w, qy = p.y + Math.sin(a) * w;
                    tri(m.x, m.y, px, py, qx, qy);
                    px = qx;
                    py = qy;
                }
            } else {
                const m = rights[i];
                const a0 = Math.atan2(dA.x, -dA.y);
                const a1 = Math.atan2(dB.x, -dB.y);
                let sweep = a1 - a0;
                while(sweep > Math.PI)sweep -= Math.PI * 2;
                while(sweep < -Math.PI)sweep += Math.PI * 2;
                const steps = Math.max(1, Math.ceil(Math.abs(sweep) / 0.35));
                let px = p.x + Math.cos(a0) * w, py = p.y + Math.sin(a0) * w;
                for(let s = 1; s <= steps; s++){
                    const a = a0 + sweep * (s / steps);
                    const qx = p.x + Math.cos(a) * w, qy = p.y + Math.sin(a) * w;
                    tri(m.x, m.y, px, py, qx, qy);
                    px = qx;
                    py = qy;
                }
            }
        }
        {
            const d0 = dirs[0];
            const aL = Math.atan2(d0.x, -d0.y);
            fan(points[0].x, points[0].y, points[0].x + Math.cos(aL) * w, points[0].y + Math.sin(aL) * w, aL, aL + Math.PI, w);
            const d1 = dirs[n - 2];
            const aR = Math.atan2(-d1.x, d1.y);
            fan(points[n - 1].x, points[n - 1].y, points[n - 1].x + Math.cos(aR) * w, points[n - 1].y + Math.sin(aR) * w, aR, aR + Math.PI, w);
        }
        this.pushDrawRun(this.polyRuns, startVert, this.polyVertexCount - startVert, blend);
    }
    drawSvgPath(d, color, place = {}, blend = "premultiplied") {
        const startVert = this.polyVertexCount;
        let mesh = this.svgMeshes.get(d);
        if (!mesh) {
            if (this.svgMeshes.size >= 256) this.svgMeshes.clear();
            mesh = tessellateSvgPath(d);
            this.svgMeshes.set(d, mesh);
        }
        const tris = svgTriangleList(mesh, place);
        const data = this.polyData;
        for(let i = 0; i + 6 <= tris.length; i += 6){
            if (this.polyVertexCount + 3 > 65536) break;
            for(let v = 0; v < 3; v++){
                const o = this.polyVertexCount * 6;
                data[o] = tris[i + 2 * v];
                data[o + 1] = tris[i + 2 * v + 1];
                data[o + 2] = color[0];
                data[o + 3] = color[1];
                data[o + 4] = color[2];
                data[o + 5] = color[3];
                this.polyVertexCount++;
            }
        }
        this.pushDrawRun(this.polyRuns, startVert, this.polyVertexCount - startVert, blend);
    }
    drawPolygon(points, color, blend = "premultiplied") {
        const n = points.length;
        if (n < 3) return;
        const startVert = this.polyVertexCount;
        const d = this.polyData;
        const pushV = (x, y)=>{
            if (this.polyVertexCount >= 65536) return;
            const o = this.polyVertexCount * 6;
            d[o] = x;
            d[o + 1] = y;
            d[o + 2] = color[0];
            d[o + 3] = color[1];
            d[o + 4] = color[2];
            d[o + 5] = color[3];
            this.polyVertexCount++;
        };
        for(let i = 1; i < n - 1; i++){
            pushV(points[0].x, points[0].y);
            pushV(points[i].x, points[i].y);
            pushV(points[i + 1].x, points[i + 1].y);
        }
        this.pushDrawRun(this.polyRuns, startVert, this.polyVertexCount - startVert, blend);
    }
    drawShape(opts) {
        if (this.immShapeCount >= 4096) return;
        const o = this.immShapeCount * 28;
        const d = this.immShapeData;
        const col = opts.color || [
            1,
            1,
            1,
            1
        ];
        const bcol = opts.border_color || [
            0,
            0,
            0,
            0
        ];
        const gcol = opts.grad_color || [
            0,
            0,
            0,
            0
        ];
        const gp0 = opts.grad_p0 || [
            0,
            0
        ];
        const gp1 = opts.grad_p1 || [
            0,
            0
        ];
        d[o] = opts.x || 0;
        d[o + 1] = opts.y || 0;
        d[o + 2] = opts.z !== undefined ? opts.z : 10.0;
        d[o + 3] = opts.rotation || 0;
        d[o + 4] = opts.scale_x !== undefined ? opts.scale_x : 1;
        d[o + 5] = opts.scale_y !== undefined ? opts.scale_y : 1;
        d[o + 6] = opts.shape_type || 0;
        d[o + 7] = col[0];
        d[o + 8] = col[1];
        d[o + 9] = col[2];
        d[o + 10] = col[3];
        d[o + 11] = opts.extents_x !== undefined ? opts.extents_x : 10;
        d[o + 12] = opts.extents_y !== undefined ? opts.extents_y : 10;
        d[o + 13] = opts.border_radius || 0;
        d[o + 14] = bcol[0];
        d[o + 15] = bcol[1];
        d[o + 16] = bcol[2];
        d[o + 17] = bcol[3];
        d[o + 18] = opts.border_thickness || 0;
        d[o + 19] = opts.grad_type || 0;
        d[o + 20] = gcol[0];
        d[o + 21] = gcol[1];
        d[o + 22] = gcol[2];
        d[o + 23] = gcol[3];
        d[o + 24] = gp0[0];
        d[o + 25] = gp0[1];
        d[o + 26] = gp1[0];
        d[o + 27] = gp1[1];
        this.immShapeStates[this.immShapeCount] = {
            blend: opts.blend ?? "premultiplied",
            stencilMode: this.activeStencilMode,
            stencilRef: this.activeStencilRef
        };
        this.immShapeCount++;
    }
    setParallaxLayers(layers) {
        this.parallaxLayers = layers;
    }
    setLights2D(lights, { ambient = [
        1,
        1,
        1
    ], occluders = null } = {}) {
        this.lights2D = lights ? {
            lights,
            ambient,
            occluders
        } : null;
    }
    addParticles2D(options) {
        const system = new GpuParticles2D(this.device, {
            ...options,
            format: this.renderer.gpuFormat,
            msaaCount: this.renderer.msaaCount,
            cameraLayout: this.cameraBindGroupLayout
        });
        this.particles2D.push(system);
        return system;
    }
    removeParticles2D(system) {
        this.particles2D = this.particles2D.filter((s)=>s !== system);
        system.destroy();
    }
    setCamera2D(camera, bounds = null) {
        this.camera2D = camera;
        this.camera2DBounds = bounds;
    }
    drawParallax(passEncoder, cam) {
        if (this.parallaxLayers.length === 0) return;
        const zoom = cam[2] || 1;
        const viewW = cam[4] / zoom, viewH = cam[5] / zoom;
        const left = cam[0] - viewW / 2, bottom = cam[1] - viewH / 2;
        const rects = parallaxFrame(this.parallaxLayers, left, bottom, viewW, viewH);
        const n = rects.length;
        if (n === 0) return;
        const mesh = this.assets.getMesh(this.quadMeshId);
        if (!mesh) return;
        if (n > this.maxParallaxInstances) {
            if (this.parallaxTransformBuffer) {
                this.parallaxTransformBuffer.destroy();
                this.parallaxMaterialBuffer?.destroy();
            }
            this.maxParallaxInstances = Math.max(n, 256);
            this.parallaxTransformBuffer = this.device.createBuffer({
                size: this.maxParallaxInstances * 24,
                usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
            });
            this.parallaxMaterialBuffer = this.device.createBuffer({
                size: this.maxParallaxInstances * 36,
                usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
            });
        }
        const t = new Float32Array(n * 6), m = new Float32Array(n * 9);
        for(let i = 0; i < n; i++){
            const r = rects[i];
            t[i * 6] = r.x + left + r.w / 2;
            t[i * 6 + 1] = r.y + bottom + r.h / 2;
            t[i * 6 + 2] = r.z;
            t[i * 6 + 4] = r.w;
            t[i * 6 + 5] = r.h;
            m[i * 9] = 1;
            m[i * 9 + 1] = 1;
            m[i * 9 + 2] = 1;
            m[i * 9 + 3] = 1;
            m[i * 9 + 4] = r.texture;
            m[i * 9 + 7] = 1;
            m[i * 9 + 8] = 1;
        }
        this.device.queue.writeBuffer(this.parallaxTransformBuffer, 0, t.buffer);
        this.device.queue.writeBuffer(this.parallaxMaterialBuffer, 0, m.buffer);
        passEncoder.setVertexBuffer(0, mesh.vertexBuffer);
        passEncoder.setIndexBuffer(mesh.indexBuffer, "uint16");
        passEncoder.setVertexBuffer(1, this.parallaxTransformBuffer);
        passEncoder.setVertexBuffer(2, this.parallaxMaterialBuffer);
        let first = 0;
        for(let i = 1; i <= n; i++){
            if (i === n || rects[i].texture !== rects[first].texture) {
                passEncoder.setBindGroup(1, this.getTextureBindGroup(rects[first].texture));
                passEncoder.drawIndexed(mesh.indexCount, i - first, 0, 0, first);
                first = i;
            }
        }
    }
    getCustomMaterialPipeline(entry, blend, stencilMode, format, sampleCount) {
        const key = `${blend}:${stencilMode}:${format}:${sampleCount}`;
        const cached = entry.pipelines.get(key);
        if (cached) return cached;
        if (!entry.module) {
            entry.module = this.device.createShaderModule({
                code: entry.desc.wgsl
            });
        }
        if (!entry.pipelineLayout) {
            const bindCamera = entry.desc.bindCamera !== false;
            const hasUniform = (entry.desc.uniformSize ?? 0) > 0;
            const layouts = [];
            if (bindCamera) layouts.push(this.cameraBindGroupLayout);
            if (hasUniform) layouts.push(this.customUniformBindGroupLayout);
            entry.pipelineLayout = this.device.createPipelineLayout({
                bindGroupLayouts: layouts
            });
        }
        const colorWrite = entry.desc.colorWrite !== false && (entry.desc.colorWrite === true || stencilMode !== "write");
        const target = colorWrite ? {
            format,
            blend: blendState2D(blend)
        } : {
            format,
            writeMask: 0
        };
        const pipeline = this.device.createRenderPipeline({
            layout: entry.pipelineLayout,
            vertex: {
                module: entry.module,
                entryPoint: entry.desc.vertexEntry ?? "vs_main",
                buffers: [
                    entry.desc.vertexLayout
                ]
            },
            fragment: {
                module: entry.module,
                entryPoint: entry.desc.fragmentEntry ?? "fs_main",
                targets: [
                    target
                ]
            },
            primitive: {
                topology: entry.desc.topology ?? "triangle-list",
                cullMode: "none"
            },
            multisample: {
                count: sampleCount
            },
            depthStencil: depthStencilState2D(entry.desc.depthWrite ?? false, entry.desc.depthCompare ?? "always", stencilMode)
        });
        entry.pipelines.set(key, pipeline);
        return pipeline;
    }
    getCustomUniformSlot(index, byteSize) {
        const alignedSize = Math.max(16, Math.ceil(byteSize / 16) * 16);
        const existing = this.customUniformPool[index];
        if (existing && existing.size >= alignedSize) return existing;
        existing?.buffer.destroy();
        const buffer = this.device.createBuffer({
            size: alignedSize,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        const bindGroup = this.device.createBindGroup({
            layout: this.customUniformBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: {
                        buffer
                    }
                }
            ]
        });
        const slot = {
            buffer,
            size: alignedSize,
            bindGroup
        };
        this.customUniformPool[index] = slot;
        return slot;
    }
    uploadAndPrepareCustomDraws(draws) {
        if (draws.length === 0) return [];
        let totalVBytes = 0;
        let totalIBytes = 0;
        for (const d of draws){
            totalVBytes += Math.ceil(d.vertices.byteLength / 4) * 4;
            if (d.indices) totalIBytes += Math.ceil(d.indices.byteLength / 4) * 4;
        }
        if (totalVBytes > this.customVertexCapacity) {
            this.customVertexBuffer?.destroy();
            this.customVertexCapacity = Math.max(totalVBytes, 4096);
            this.customVertexBuffer = this.device.createBuffer({
                size: this.customVertexCapacity,
                usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
            });
        }
        if (totalIBytes > this.customIndexCapacity) {
            this.customIndexBuffer?.destroy();
            this.customIndexCapacity = Math.max(totalIBytes, 1024);
            this.customIndexBuffer = this.device.createBuffer({
                size: this.customIndexCapacity,
                usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
            });
        }
        const prepared = [];
        let vCur = 0;
        let iCur = 0;
        let uSlotIdx = 0;
        for (const draw of draws){
            const entry = this.customMaterials.get(draw.material);
            if (!entry) continue;
            const vBytes = draw.vertices.byteLength;
            if (vBytes > 0) {
                this.device.queue.writeBuffer(this.customVertexBuffer, vCur, draw.vertices.buffer, draw.vertices.byteOffset, vBytes);
            }
            const vOffset = vCur;
            vCur += Math.ceil(vBytes / 4) * 4;
            let iOffset = 0;
            let iBytes = 0;
            if (draw.indices && draw.indices.byteLength > 0) {
                iBytes = draw.indices.byteLength;
                this.device.queue.writeBuffer(this.customIndexBuffer, iCur, draw.indices.buffer, draw.indices.byteOffset, iBytes);
                iOffset = iCur;
                iCur += Math.ceil(iBytes / 4) * 4;
            }
            let uniformBindGroup = null;
            const uSize = entry.desc.uniformSize ?? 0;
            if (uSize > 0) {
                const slot = this.getCustomUniformSlot(uSlotIdx++, Math.max(uSize, draw.uniforms?.byteLength ?? 0));
                if (draw.uniforms && draw.uniforms.byteLength > 0) {
                    this.device.queue.writeBuffer(slot.buffer, 0, draw.uniforms.buffer, draw.uniforms.byteOffset, draw.uniforms.byteLength);
                }
                uniformBindGroup = slot.bindGroup;
            }
            prepared.push({
                draw,
                entry,
                vOffset,
                vBytes,
                iOffset,
                iBytes,
                uniformBindGroup
            });
        }
        return prepared;
    }
    encodeCustomDraws(passEncoder, prepared, format, sampleCount) {
        for (const item of prepared){
            const { draw, entry, vOffset, vBytes, iOffset, iBytes, uniformBindGroup } = item;
            const pipeline = this.getCustomMaterialPipeline(entry, draw.blend, draw.stencilMode, format, sampleCount);
            passEncoder.setPipeline(pipeline);
            if (draw.stencilMode !== "none") {
                passEncoder.setStencilReference(draw.stencilRef);
            }
            const bindCamera = entry.desc.bindCamera !== false;
            if (bindCamera) {
                passEncoder.setBindGroup(0, this.cameraBindGroup);
                if (uniformBindGroup) passEncoder.setBindGroup(1, uniformBindGroup);
            } else if (uniformBindGroup) {
                passEncoder.setBindGroup(0, uniformBindGroup);
            }
            passEncoder.setVertexBuffer(0, this.customVertexBuffer, vOffset, vBytes);
            if (draw.indices && draw.indexFormat && iBytes > 0) {
                passEncoder.setIndexBuffer(this.customIndexBuffer, draw.indexFormat, iOffset, iBytes);
                passEncoder.drawIndexed(draw.indices.length, 1, 0, 0, 0);
            } else {
                passEncoder.draw(draw.vertexCount, 1, 0, 0);
            }
        }
    }
    ensureOffscreenTargets(width, height) {
        const cfg = this.offscreenConfig;
        const rw = Math.max(1, Math.round(width));
        const rh = Math.max(1, Math.round(height));
        const needPingPong = this.postProcessPasses.length > 1;
        if (this.offscreenWidth === rw && this.offscreenHeight === rh && this.offscreenColorTex && (!needPingPong || this.offscreenPingPongTex)) {
            return;
        }
        if (this.offscreenWidth !== rw || this.offscreenHeight !== rh || !this.offscreenColorTex) {
            this.destroyOffscreenTextures();
            this.offscreenWidth = rw;
            this.offscreenHeight = rh;
            if (cfg.sampleCount > 1) {
                this.offscreenMsaaTex = this.device.createTexture({
                    size: [
                        rw,
                        rh,
                        1
                    ],
                    sampleCount: cfg.sampleCount,
                    format: cfg.format,
                    usage: GPUTextureUsage.RENDER_ATTACHMENT
                });
            }
            this.offscreenColorTex = this.device.createTexture({
                size: [
                    rw,
                    rh,
                    1
                ],
                format: cfg.format,
                usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
            });
            this.offscreenDepthStencilTex = this.device.createTexture({
                size: [
                    rw,
                    rh,
                    1
                ],
                sampleCount: cfg.sampleCount,
                format: "depth24plus-stencil8",
                usage: GPUTextureUsage.RENDER_ATTACHMENT
            });
        }
        if (needPingPong && !this.offscreenPingPongTex) {
            this.offscreenPingPongTex = this.device.createTexture({
                size: [
                    rw,
                    rh,
                    1
                ],
                format: cfg.format,
                usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
            });
        }
        if (!this.postSampler) {
            this.postSampler = this.device.createSampler({
                magFilter: "linear",
                minFilter: "linear",
                addressModeU: "clamp-to-edge",
                addressModeV: "clamp-to-edge"
            });
        }
        if (!this.postBindGroupLayoutNoUniform) {
            this.postBindGroupLayoutNoUniform = this.device.createBindGroupLayout({
                entries: [
                    {
                        binding: 0,
                        visibility: GPUShaderStage.FRAGMENT,
                        texture: {
                            sampleType: "float"
                        }
                    },
                    {
                        binding: 1,
                        visibility: GPUShaderStage.FRAGMENT,
                        sampler: {
                            type: "filtering"
                        }
                    }
                ]
            });
        }
        if (!this.postBindGroupLayoutWithUniform) {
            this.postBindGroupLayoutWithUniform = this.device.createBindGroupLayout({
                entries: [
                    {
                        binding: 0,
                        visibility: GPUShaderStage.FRAGMENT,
                        texture: {
                            sampleType: "float"
                        }
                    },
                    {
                        binding: 1,
                        visibility: GPUShaderStage.FRAGMENT,
                        sampler: {
                            type: "filtering"
                        }
                    },
                    {
                        binding: 2,
                        visibility: GPUShaderStage.FRAGMENT,
                        buffer: {
                            type: "uniform"
                        }
                    }
                ]
            });
        }
    }
    getBlitPipeline(targetFormat) {
        const cached = this.blitPipelineCache.get(targetFormat);
        if (cached) return cached;
        if (!this.blitShaderModule) {
            this.blitShaderModule = this.device.createShaderModule({
                code: blitShader2D
            });
        }
        const pipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({
                bindGroupLayouts: [
                    this.postBindGroupLayoutNoUniform
                ]
            }),
            vertex: {
                module: this.blitShaderModule,
                entryPoint: "vs_main"
            },
            fragment: {
                module: this.blitShaderModule,
                entryPoint: "fs_main",
                targets: [
                    {
                        format: targetFormat
                    }
                ]
            },
            primitive: {
                topology: "triangle-list",
                cullMode: "none"
            }
        });
        this.blitPipelineCache.set(targetFormat, pipeline);
        return pipeline;
    }
    getPostProcessPipeline(pass, targetFormat) {
        const cached = pass.pipelines.get(targetFormat);
        if (cached) return cached;
        if (!pass.module) {
            pass.module = this.device.createShaderModule({
                code: pass.desc.wgsl
            });
        }
        const hasUniform = (pass.desc.uniformSize ?? 0) > 0;
        const bgl = hasUniform ? this.postBindGroupLayoutWithUniform : this.postBindGroupLayoutNoUniform;
        const pipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({
                bindGroupLayouts: [
                    bgl
                ]
            }),
            vertex: {
                module: pass.module,
                entryPoint: pass.desc.vertexEntry ?? "vs_main"
            },
            fragment: {
                module: pass.module,
                entryPoint: pass.desc.fragmentEntry ?? "fs_main",
                targets: [
                    {
                        format: targetFormat
                    }
                ]
            },
            primitive: {
                topology: "triangle-list",
                cullMode: "none"
            }
        });
        pass.pipelines.set(targetFormat, pipeline);
        return pipeline;
    }
    encodePostProcessPasses(commandEncoder, vp) {
        const cfg = this.offscreenConfig;
        const swapView = this.renderer.colorTargetView();
        const swapFormat = this.renderer.gpuFormat;
        const scissorX = Math.max(0, Math.round(vp.x));
        const scissorY = Math.max(0, Math.round(vp.y));
        const scissorW = Math.max(1, Math.round(vp.width));
        const scissorH = Math.max(1, Math.round(vp.height));
        if (this.postProcessPasses.length === 0) {
            const bg = this.device.createBindGroup({
                layout: this.postBindGroupLayoutNoUniform,
                entries: [
                    {
                        binding: 0,
                        resource: this.offscreenColorTex.createView()
                    },
                    {
                        binding: 1,
                        resource: this.postSampler
                    }
                ]
            });
            const pass = commandEncoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: swapView,
                        clearValue: {
                            r: 0,
                            g: 0,
                            b: 0,
                            a: 1
                        },
                        loadOp: "clear",
                        storeOp: "store"
                    }
                ]
            });
            pass.setViewport(vp.x, vp.y, vp.width, vp.height, 0, 1);
            pass.setScissorRect(scissorX, scissorY, scissorW, scissorH);
            pass.setPipeline(this.getBlitPipeline(swapFormat));
            pass.setBindGroup(0, bg);
            pass.draw(3);
            pass.end();
            return;
        }
        const total = this.postProcessPasses.length;
        for(let i = 0; i < total; i++){
            const entry = this.postProcessPasses[i];
            const isLast = i === total - 1;
            const srcTex = i % 2 === 0 ? this.offscreenColorTex : this.offscreenPingPongTex;
            const dstView = isLast ? swapView : i % 2 === 0 ? this.offscreenPingPongTex.createView() : this.offscreenColorTex.createView();
            const dstFormat = isLast ? swapFormat : cfg.format;
            const uSize = entry.desc.uniformSize ?? 0;
            const entries = [
                {
                    binding: 0,
                    resource: srcTex.createView()
                },
                {
                    binding: 1,
                    resource: this.postSampler
                }
            ];
            if (uSize > 0) {
                if (!entry.uniformBuffer) {
                    const alignedSize = Math.max(16, Math.ceil(uSize / 16) * 16);
                    entry.uniformBuffer = this.device.createBuffer({
                        size: alignedSize,
                        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
                    });
                    if (entry.pendingUniforms) {
                        this.device.queue.writeBuffer(entry.uniformBuffer, 0, entry.pendingUniforms.buffer, entry.pendingUniforms.byteOffset, entry.pendingUniforms.byteLength);
                    }
                }
                entries.push({
                    binding: 2,
                    resource: {
                        buffer: entry.uniformBuffer
                    }
                });
            }
            const bgl = uSize > 0 ? this.postBindGroupLayoutWithUniform : this.postBindGroupLayoutNoUniform;
            const bg = this.device.createBindGroup({
                layout: bgl,
                entries
            });
            const pass = commandEncoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: dstView,
                        clearValue: {
                            r: 0,
                            g: 0,
                            b: 0,
                            a: 1
                        },
                        loadOp: "clear",
                        storeOp: "store"
                    }
                ]
            });
            if (isLast) {
                pass.setViewport(vp.x, vp.y, vp.width, vp.height, 0, 1);
                pass.setScissorRect(scissorX, scissorY, scissorW, scissorH);
            }
            pass.setPipeline(this.getPostProcessPipeline(entry, dstFormat));
            pass.setBindGroup(0, bg);
            pass.draw(3);
            pass.end();
        }
    }
    render(world) {
        const fixedAspect = this.camera2D?.fixedAspect ?? this.offscreenConfig?.fixedAspect;
        const vp = computeLetterboxViewport(this.renderer.canvas.width, this.renderer.canvas.height, fixedAspect);
        const camViews = world.query([
            "Camera",
            "GlobalTransform2D"
        ]);
        let camX = 0;
        let camY = 0;
        let camZoom = 1.0;
        let camRot = 0;
        if (camViews.length > 0 && camViews[0].len > 0) {
            const cams = camViews[0].arrays["Camera"];
            const gts = camViews[0].arrays["GlobalTransform2D"];
            const camsU32 = new Uint32Array(cams.buffer, cams.byteOffset, cams.length);
            let activeCamIdx = 0;
            for(let i = 0; i < camViews[0].len; i++){
                if (camsU32[i * 2 + 1] !== 0) {
                    activeCamIdx = i;
                    break;
                }
            }
            camX = gts[activeCamIdx * 6];
            camY = gts[activeCamIdx * 6 + 1];
            camZoom = cams[activeCamIdx * 2];
        }
        if (this.camera2D) {
            camZoom = vp.width / this.camera2D.viewW;
            const halfW = this.camera2D.viewW / 2;
            const halfH = vp.height / camZoom / 2;
            const at = this.camera2DBounds ? clampCamera2D(this.camera2D.x, this.camera2D.y, halfW, halfH, this.camera2DBounds) : this.camera2D;
            camX = at.x;
            camY = at.y;
            camRot = this.camera2D.rotation ?? 0;
        }
        const cameraData = packCamera2DUniform({
            x: camX,
            y: camY,
            zoom: camZoom,
            rotation: camRot
        }, vp.width, vp.height);
        this.device.queue.writeBuffer(this.cameraBuffer, 0, cameraData.buffer, cameraData.byteOffset, cameraData.byteLength);
        const batches = world.wasm.wasm_get_render_batches_2d();
        const batchCount = batches.length / 5;
        let totalInstances = 0;
        for(let i = 0; i < batchCount; i++){
            totalInstances += batches[i * 5 + 4];
        }
        const tmViews = world.query([
            "TileMap",
            "GlobalTransform2D"
        ]);
        const tileInstances = countTileInstances(world, tmViews);
        const overallInstances = totalInstances + tileInstances;
        let tileRuns = [];
        this.ensureBufferSize(overallInstances);
        const currentGen = world.wasm.get_structural_gen();
        if (currentGen !== this.lastStructuralGen) {
            this.lastStructuralGen = currentGen;
            this.materialNeedsUpload.fill(true);
        }
        const activeTransformBuffer = this.transformBuffers[this.frameIndex];
        const activeMaterialBuffer = this.materialBuffers[this.frameIndex];
        if (overallInstances > 0) {
            const memBuf = typeof world.memoryBuffer === "function" ? world.memoryBuffer() : world.memory.buffer;
            const memView = new Uint8Array(memBuf);
            let currentInstanceOffset = 0;
            if (tileInstances > 0) {
                const tileTransformData = new Float32Array(tileInstances * 6);
                const tileMaterialData = new Float32Array(tileInstances * 9);
                tileRuns = fillTileInstances(world, tmViews, tileTransformData, tileMaterialData);
                this.device.queue.writeBuffer(activeTransformBuffer, 0, tileTransformData.buffer);
                this.device.queue.writeBuffer(activeMaterialBuffer, 0, tileMaterialData.buffer);
                currentInstanceOffset += tileInstances;
            }
            for(let i = 0; i < batchCount; i++){
                const gtPtr = batches[i * 5 + 0];
                const matPtr = batches[i * 5 + 1];
                const count = batches[i * 5 + 4];
                this.device.queue.writeBuffer(activeTransformBuffer, currentInstanceOffset * 24, memView, gtPtr, count * 24);
                if (this.materialNeedsUpload[this.frameIndex]) {
                    this.device.queue.writeBuffer(activeMaterialBuffer, currentInstanceOffset * 36, memView, matPtr, count * 36);
                }
                currentInstanceOffset += count;
            }
            this.materialNeedsUpload[this.frameIndex] = false;
        }
        const shapeViews = world.query([
            "Shape2D",
            "GlobalTransform2D"
        ]);
        let retainedShapes = 0;
        for (const v of shapeViews)retainedShapes += v.len;
        const shapeInstances = retainedShapes + this.immShapeCount;
        const shapeRuns = [];
        if (shapeInstances > 0) {
            if (shapeInstances > this.maxShapeInstances) {
                if (this.shapeInstanceBuffer) this.shapeInstanceBuffer.destroy();
                this.maxShapeInstances = Math.max(shapeInstances, 1000);
                this.shapeInstanceBuffer = this.device.createBuffer({
                    size: this.maxShapeInstances * 112,
                    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
                });
                this.shapeData = new Float32Array(this.maxShapeInstances * 28);
                this.shapeScratch = new Float32Array(this.maxShapeInstances * 28);
                this.shapeZ = new Float32Array(this.maxShapeInstances);
                this.shapeOrder = new Uint32Array(this.maxShapeInstances);
            }
            const scratch = this.shapeScratch;
            const zArr = this.shapeZ;
            const states = new Array(shapeInstances);
            const defaultState = {
                blend: "premultiplied",
                stencilMode: "none",
                stencilRef: 0
            };
            let n = 0;
            for (const v of shapeViews){
                const shapes = v.arrays["Shape2D"];
                const gts = v.arrays["GlobalTransform2D"];
                for(let i = 0; i < v.len; i++){
                    const sIdx = i * 22;
                    const gIdx = i * 6;
                    const o = n * 28;
                    scratch[o] = gts[gIdx];
                    scratch[o + 1] = gts[gIdx + 1];
                    scratch[o + 2] = gts[gIdx + 2];
                    scratch[o + 3] = gts[gIdx + 3];
                    scratch[o + 4] = gts[gIdx + 4];
                    scratch[o + 5] = gts[gIdx + 5];
                    for(let k = 0; k < 22; k++)scratch[o + 6 + k] = shapes[sIdx + k];
                    zArr[n] = gts[gIdx + 2];
                    states[n] = defaultState;
                    n++;
                }
            }
            for(let i = 0; i < this.immShapeCount; i++){
                const src = i * 28;
                const o = n * 28;
                for(let k = 0; k < 28; k++)scratch[o + k] = this.immShapeData[src + k];
                zArr[n] = this.immShapeData[src + 2];
                states[n] = this.immShapeStates[i] ?? defaultState;
                n++;
            }
            const order = this.shapeOrder.subarray(0, n);
            for(let i = 0; i < n; i++)order[i] = i;
            const orderArr = Array.from(order);
            orderArr.sort((a, b)=>zArr[a] - zArr[b] || a - b);
            for(let i = 0; i < n; i++){
                const idx = orderArr[i];
                const src = idx * 28;
                const dst = i * 28;
                for(let k = 0; k < 28; k++)this.shapeData[dst + k] = scratch[src + k];
                const st = states[idx];
                const prev = shapeRuns.length > 0 ? shapeRuns[shapeRuns.length - 1] : null;
                if (prev && prev.blend === st.blend && prev.stencilMode === st.stencilMode && prev.stencilRef === st.stencilRef) {
                    prev.count++;
                } else {
                    shapeRuns.push({
                        start: i,
                        count: 1,
                        blend: st.blend,
                        stencilMode: st.stencilMode,
                        stencilRef: st.stencilRef
                    });
                }
            }
            this.device.queue.writeBuffer(this.shapeInstanceBuffer, 0, this.shapeData.buffer, 0, shapeInstances * 112);
        }
        this.immShapeCount = 0;
        this.immShapeStates.length = 0;
        let textCharCount = 0;
        const textViews = world.query([
            "Text2D",
            "GlobalTransform2D"
        ]);
        for (const v of textViews){
            const textData = v.arrays["Text2D"];
            for(let i = 0; i < v.len; i++){
                textCharCount += textData[i * 132 + 7];
            }
        }
        if (textCharCount > 0) {
            if (textCharCount > this.maxTextChars) {
                if (this.textInstanceBuffer) this.textInstanceBuffer.destroy();
                this.maxTextChars = Math.max(textCharCount, 1000);
                this.textInstanceBuffer = this.device.createBuffer({
                    size: this.maxTextChars * 72,
                    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
                });
            }
            const textInstanceData = new Float32Array(textCharCount * 18);
            let tOffset = 0;
            const textEntries = [];
            for (const v of textViews){
                const gts = v.arrays["GlobalTransform2D"];
                for(let i = 0; i < v.len; i++)textEntries.push({
                    z: gts[i * 6 + 2],
                    v,
                    i
                });
            }
            textEntries.sort((a, b)=>a.z - b.z);
            for (const entry of textEntries){
                const v = entry.v;
                const i = entry.i;
                const textData = v.arrays["Text2D"];
                const gts = v.arrays["GlobalTransform2D"];
                const tIdx = i * 132;
                const gIdx = i * 6;
                const fontSize = textData[tIdx + 0];
                const colorR = textData[tIdx + 1];
                const colorG = textData[tIdx + 2];
                const colorB = textData[tIdx + 3];
                const colorA = textData[tIdx + 4];
                const alignment = textData[tIdx + 5];
                const len = textData[tIdx + 7];
                const bold = textData[tIdx + 8];
                const italic = textData[tIdx + 9];
                const underline = textData[tIdx + 10];
                let totalW = 0.0;
                for(let j = 0; j < len; j++){
                    const charCode = textData[tIdx + 12 + j];
                    const charIdx = charCode >= 32 && charCode <= 127 ? charCode - 32 : 0;
                    totalW += this.charWidths[charIdx] * fontSize;
                }
                let currentX = 0.0;
                if (alignment === 1.0) currentX = -totalW * 0.5;
                else if (alignment === 2.0) currentX = -totalW;
                const gx = gts[gIdx];
                const gy = gts[gIdx + 1];
                const gz = gts[gIdx + 2];
                const rot = gts[gIdx + 3];
                const s = Math.sin(rot);
                const c = Math.cos(rot);
                for(let j = 0; j < len; j++){
                    const charCode = textData[tIdx + 12 + j];
                    const charIdx = charCode >= 32 && charCode <= 127 ? charCode - 32 : 0;
                    const advance = this.charWidths[charIdx] * fontSize;
                    const col = charIdx % 10;
                    const row = Math.floor(charIdx / 10);
                    const uvX = col / 10.0;
                    const uvY = row / 10.0;
                    const uvW = 1.0 / 10.0;
                    const uvH = 1.0 / 10.0;
                    const localX = currentX + advance * 0.5;
                    const localY = 0.0;
                    const rx = localX * c - localY * s;
                    const ry = localX * s + localY * c;
                    const instIdx = tOffset * 18;
                    textInstanceData[instIdx + 0] = gx + rx;
                    textInstanceData[instIdx + 1] = gy + ry;
                    textInstanceData[instIdx + 2] = gz;
                    textInstanceData[instIdx + 3] = rot;
                    textInstanceData[instIdx + 4] = fontSize;
                    textInstanceData[instIdx + 5] = fontSize;
                    textInstanceData[instIdx + 6] = colorR;
                    textInstanceData[instIdx + 7] = colorG;
                    textInstanceData[instIdx + 8] = colorB;
                    textInstanceData[instIdx + 9] = colorA;
                    textInstanceData[instIdx + 10] = uvX;
                    textInstanceData[instIdx + 11] = uvY;
                    textInstanceData[instIdx + 12] = uvW;
                    textInstanceData[instIdx + 13] = uvH;
                    textInstanceData[instIdx + 14] = bold;
                    textInstanceData[instIdx + 15] = italic;
                    textInstanceData[instIdx + 16] = underline;
                    textInstanceData[instIdx + 17] = 0.0;
                    currentX += advance;
                    tOffset++;
                }
            }
            this.device.queue.writeBuffer(this.textInstanceBuffer, 0, textInstanceData.buffer, 0, textCharCount * 72);
        }
        const sortedCustom = this.customDraws.length > 0 ? this.customDraws.slice().sort((a, b)=>a.z - b.z || a.order - b.order) : [];
        const preparedCustom = this.uploadAndPrepareCustomDraws(sortedCustom);
        const bgCustom = preparedCustom.filter((c)=>c.draw.z < 0);
        const fgCustom = preparedCustom.filter((c)=>c.draw.z >= 0);
        this.customDraws.length = 0;
        const useOffscreen = this.offscreenConfig !== null;
        const sceneFormat = useOffscreen ? this.offscreenConfig.format : this.renderer.gpuFormat;
        const sceneSampleCount = useOffscreen ? this.offscreenConfig.sampleCount : this.renderer.msaaCount;
        const commandEncoder = this.device.createCommandEncoder();
        let passDescriptor;
        if (useOffscreen) {
            this.ensureOffscreenTargets(vp.width, vp.height);
            const colorAttachment = sceneSampleCount > 1 ? {
                view: this.offscreenMsaaTex.createView(),
                resolveTarget: this.offscreenColorTex.createView(),
                clearValue: {
                    r: 0,
                    g: 0,
                    b: 0,
                    a: 1
                },
                loadOp: "clear",
                storeOp: "discard"
            } : {
                view: this.offscreenColorTex.createView(),
                clearValue: {
                    r: 0,
                    g: 0,
                    b: 0,
                    a: 1
                },
                loadOp: "clear",
                storeOp: "store"
            };
            passDescriptor = {
                colorAttachments: [
                    colorAttachment
                ],
                depthStencilAttachment: {
                    view: this.offscreenDepthStencilTex.createView(),
                    depthClearValue: 1.0,
                    depthLoadOp: "clear",
                    depthStoreOp: "discard",
                    stencilClearValue: 0,
                    stencilLoadOp: "clear",
                    stencilStoreOp: "discard"
                }
            };
        } else {
            if (this.renderer.msaaCount > 1) {
                this.renderer.renderPassDescriptor.colorAttachments[0].view = this.renderer.msaaColorTextureView;
                this.renderer.renderPassDescriptor.colorAttachments[0].resolveTarget = this.renderer.colorTargetView();
                this.renderer.renderPassDescriptor.colorAttachments[0].storeOp = "discard";
            } else {
                this.renderer.renderPassDescriptor.colorAttachments[0].view = this.renderer.colorTargetView();
                this.renderer.renderPassDescriptor.colorAttachments[0].resolveTarget = undefined;
                this.renderer.renderPassDescriptor.colorAttachments[0].storeOp = "store";
            }
            this.renderer.renderPassDescriptor.depthStencilAttachment.view = this.renderer.depthTextureView;
            this.renderer.renderPassDescriptor.depthStencilAttachment.depthStoreOp = "discard";
            this.renderer.renderPassDescriptor.depthStencilAttachment.stencilClearValue = 0;
            this.renderer.renderPassDescriptor.depthStencilAttachment.stencilLoadOp = "clear";
            this.renderer.renderPassDescriptor.depthStencilAttachment.stencilStoreOp = "discard";
            passDescriptor = this.renderer.renderPassDescriptor;
        }
        const passEncoder = commandEncoder.beginRenderPass(passDescriptor);
        if (!useOffscreen && fixedAspect !== undefined && fixedAspect > 0) {
            passEncoder.setViewport(vp.x, vp.y, vp.width, vp.height, 0, 1);
            passEncoder.setScissorRect(Math.max(0, Math.round(vp.x)), Math.max(0, Math.round(vp.y)), Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
        }
        if (bgCustom.length > 0) {
            this.encodeCustomDraws(passEncoder, bgCustom, sceneFormat, sceneSampleCount);
        }
        const spritePipe = this.getBuiltinPipeline("sprite", this.spriteBlendMode, "none", sceneFormat, sceneSampleCount);
        const tilePipe = this.getBuiltinPipeline("tile", "premultiplied", "none", sceneFormat, sceneSampleCount);
        passEncoder.setPipeline(spritePipe);
        passEncoder.setBindGroup(0, this.cameraBindGroup);
        this.drawParallax(passEncoder, cameraData);
        if (overallInstances > 0) {
            let currentInstanceOffset = 0;
            let lastTextureBindGroup = null;
            let lastVertexBuffer = null;
            let lastIndexBuffer = null;
            let lastTransformBuffer = null;
            let lastMaterialBuffer = null;
            if (tileInstances > 0) {
                const mesh = this.assets.getMesh(this.quadMeshId);
                if (mesh) {
                    passEncoder.setPipeline(tilePipe);
                    passEncoder.setVertexBuffer(0, mesh.vertexBuffer);
                    lastVertexBuffer = mesh.vertexBuffer;
                    passEncoder.setIndexBuffer(mesh.indexBuffer, "uint16");
                    lastIndexBuffer = mesh.indexBuffer;
                    passEncoder.setVertexBuffer(1, activeTransformBuffer);
                    lastTransformBuffer = activeTransformBuffer;
                    passEncoder.setVertexBuffer(2, activeMaterialBuffer);
                    lastMaterialBuffer = activeMaterialBuffer;
                    let runFirst = 0;
                    for (const run of tileRuns){
                        const group = this.getTextureBindGroup(run.texture);
                        passEncoder.setBindGroup(1, group);
                        lastTextureBindGroup = group;
                        for (const c of tileChunks(run.count))passEncoder.drawIndexed(mesh.indexCount, c.count, 0, 0, runFirst + c.first);
                        runFirst += run.count;
                    }
                    passEncoder.setPipeline(spritePipe);
                }
                currentInstanceOffset += tileInstances;
            }
            for(let i = 0; i < batchCount; i++){
                const tId = batches[i * 5 + 2];
                const mId = batches[i * 5 + 3];
                const count = batches[i * 5 + 4];
                const mesh = this.assets.getMesh(mId);
                if (mesh) {
                    const texBindGroup = this.getTextureBindGroup(tId);
                    if (texBindGroup !== lastTextureBindGroup) {
                        passEncoder.setBindGroup(1, texBindGroup);
                        lastTextureBindGroup = texBindGroup;
                    }
                    if (mesh.vertexBuffer !== lastVertexBuffer) {
                        passEncoder.setVertexBuffer(0, mesh.vertexBuffer);
                        lastVertexBuffer = mesh.vertexBuffer;
                    }
                    if (mesh.indexBuffer !== lastIndexBuffer) {
                        passEncoder.setIndexBuffer(mesh.indexBuffer, "uint16");
                        lastIndexBuffer = mesh.indexBuffer;
                    }
                    if (activeTransformBuffer !== lastTransformBuffer) {
                        passEncoder.setVertexBuffer(1, activeTransformBuffer);
                        lastTransformBuffer = activeTransformBuffer;
                    }
                    if (activeMaterialBuffer !== lastMaterialBuffer) {
                        passEncoder.setVertexBuffer(2, activeMaterialBuffer);
                        lastMaterialBuffer = activeMaterialBuffer;
                    }
                    passEncoder.drawIndexed(mesh.indexCount, count, 0, 0, currentInstanceOffset);
                }
                currentInstanceOffset += count;
            }
        }
        if (this.particles2D.length > 0) {
            passEncoder.setBindGroup(0, this.cameraBindGroup);
            for (const system of this.particles2D)system.draw(passEncoder);
        }
        if (shapeInstances > 0) {
            const mesh = this.assets.getMesh(this.quadMeshId);
            if (mesh) {
                passEncoder.setBindGroup(0, this.cameraBindGroup);
                passEncoder.setVertexBuffer(0, mesh.vertexBuffer);
                passEncoder.setVertexBuffer(1, this.shapeInstanceBuffer);
                passEncoder.setIndexBuffer(mesh.indexBuffer, "uint16");
                for (const run of shapeRuns){
                    passEncoder.setPipeline(this.getBuiltinPipeline("shape", run.blend, run.stencilMode, sceneFormat, sceneSampleCount));
                    if (run.stencilMode !== "none") passEncoder.setStencilReference(run.stencilRef);
                    passEncoder.drawIndexed(mesh.indexCount, run.count, 0, 0, run.start);
                }
            }
        }
        if (this.polyVertexCount > 0) {
            this.device.queue.writeBuffer(this.polyBuffer, 0, this.polyData.buffer, 0, this.polyVertexCount * 24);
            passEncoder.setBindGroup(0, this.cameraBindGroup);
            passEncoder.setVertexBuffer(0, this.polyBuffer);
            const runs = this.polyRuns.length > 0 ? this.polyRuns : [
                {
                    start: 0,
                    count: this.polyVertexCount,
                    blend: "premultiplied",
                    stencilMode: "none",
                    stencilRef: 0
                }
            ];
            for (const run of runs){
                passEncoder.setPipeline(this.getBuiltinPipeline("poly", run.blend, run.stencilMode, sceneFormat, sceneSampleCount));
                if (run.stencilMode !== "none") passEncoder.setStencilReference(run.stencilRef);
                passEncoder.draw(run.count, 1, run.start, 0);
            }
            this.polyVertexCount = 0;
            this.polyRuns.length = 0;
        }
        if (fgCustom.length > 0) {
            this.encodeCustomDraws(passEncoder, fgCustom, sceneFormat, sceneSampleCount);
        }
        if (textCharCount > 0) {
            const mesh = this.assets.getMesh(this.quadMeshId);
            if (mesh) {
                this.ensureSdfAtlas();
                passEncoder.setPipeline(this.getBuiltinPipeline("text", "premultiplied", "none", sceneFormat, sceneSampleCount));
                passEncoder.setBindGroup(0, this.cameraBindGroup);
                passEncoder.setBindGroup(1, this.sdfBindGroup);
                passEncoder.setVertexBuffer(0, mesh.vertexBuffer);
                passEncoder.setVertexBuffer(1, this.textInstanceBuffer);
                passEncoder.setIndexBuffer(mesh.indexBuffer, "uint16");
                passEncoder.drawIndexed(mesh.indexCount, textCharCount, 0, 0, 0);
            }
        }
        if (this.lineCount > 0) {
            this.device.queue.writeBuffer(this.lineBuffer, 0, this.lineData.buffer, 0, this.lineCount * 48);
            passEncoder.setBindGroup(0, this.cameraBindGroup);
            passEncoder.setVertexBuffer(0, this.lineBuffer);
            const runs = this.lineRuns.length > 0 ? this.lineRuns : [
                {
                    start: 0,
                    count: this.lineCount * 2,
                    blend: "premultiplied",
                    stencilMode: "none",
                    stencilRef: 0
                }
            ];
            for (const run of runs){
                passEncoder.setPipeline(this.getBuiltinPipeline("line", run.blend, run.stencilMode, sceneFormat, sceneSampleCount));
                if (run.stencilMode !== "none") passEncoder.setStencilReference(run.stencilRef);
                passEncoder.draw(run.count, 1, run.start, 0);
            }
            this.lineCount = 0;
            this.lineRuns.length = 0;
        }
        passEncoder.end();
        if (this.lights2D) {
            this.light2DPass ??= new Light2D(this.device, sceneFormat);
            this.light2DPass.encode(commandEncoder, useOffscreen ? this.offscreenColorTex.createView() : this.renderer.colorTargetView(), {
                cam: cameraData,
                lights: this.lights2D.lights,
                ambient: this.lights2D.ambient,
                occluders: this.lights2D.occluders,
                width: useOffscreen ? this.offscreenWidth : this.renderer.renderWidth,
                height: useOffscreen ? this.offscreenHeight : this.renderer.renderHeight
            });
        }
        if (useOffscreen) {
            this.encodePostProcessPasses(commandEncoder, vp);
        }
        this.renderer.resolveRenderScale(commandEncoder);
        this.device.queue.submit([
            commandEncoder.finish()
        ]);
        this.frameIndex = (this.frameIndex + 1) % 3;
    }
}
