import { loadWgsl } from "../../render-core/wgsl.js";
export const LIGHT2D_FLOATS = 8;
export const LIGHT2D_FORMAT = "rgba16float";
export const LIGHT2D_STENCIL_FORMAT = "stencil8";
function segmentsCross(p1, p2, p3, p4) {
    const d = (a, b, c)=>(b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
    return (d1 > 0 !== d2 > 0 || d1 === 0 || d2 === 0) && (d3 > 0 !== d4 > 0 || d3 === 0 || d4 === 0) && !(d1 === 0 && d2 === 0);
}
export function shadowed2D(light, occluders, x, y) {
    const l = [
        light.x,
        light.y
    ], p = [
        x,
        y
    ];
    for (const poly of occluders){
        for(let i = 0; i < poly.length; i++){
            if (segmentsCross(l, p, poly[i], poly[(i + 1) % poly.length])) return true;
        }
    }
    return false;
}
export function shadowGeometry2D(light, occluders) {
    const out = [];
    const far = (p)=>{
        const dx = p[0] - light.x, dy = p[1] - light.y;
        const len = Math.hypot(dx, dy) || 1;
        const k = (light.radius * 64 + len) / len;
        return [
            light.x + dx * k,
            light.y + dy * k
        ];
    };
    for (const poly of occluders){
        for(let i = 0; i < poly.length; i++){
            const a = poly[i], b = poly[(i + 1) % poly.length];
            const side = (b[0] - a[0]) * (light.y - a[1]) - (b[1] - a[1]) * (light.x - a[0]);
            if (side === 0) continue;
            const fa = far(a), fb = far(b);
            out.push(a[0], a[1], b[0], b[1], fb[0], fb[1], a[0], a[1], fb[0], fb[1], fa[0], fa[1]);
        }
    }
    return Float32Array.from(out);
}
export function packLights2D(lights) {
    const kept = lights.filter((l)=>l.radius > 0 && (l.intensity ?? 1) > 0);
    const data = new Float32Array(Math.max(1, kept.length) * LIGHT2D_FLOATS);
    kept.forEach((l, i)=>{
        const c = l.color ?? [
            1,
            1,
            1
        ];
        data.set([
            l.x,
            l.y,
            l.radius,
            l.intensity ?? 1,
            c[0],
            c[1],
            c[2],
            0
        ], i * LIGHT2D_FLOATS);
    });
    return {
        data,
        count: kept.length
    };
}
export function lightAt2D(lights, ambient, x, y, occluders = null) {
    const out = [
        ambient[0],
        ambient[1],
        ambient[2]
    ];
    for (const l of lights){
        if (!(l.radius > 0) || !((l.intensity ?? 1) > 0)) continue;
        if (occluders?.length && shadowed2D(l, occluders, x, y)) continue;
        const t = Math.max(0, 1 - Math.hypot(x - l.x, y - l.y) / l.radius);
        const k = t * t * (l.intensity ?? 1);
        const c = l.color ?? [
            1,
            1,
            1
        ];
        for(let j = 0; j < 3; j++)out[j] += c[j] * k;
    }
    return out;
}
export function pixelToWorld2D(cam, px, py, width, height) {
    const ndcX = (px + 0.5) / width * 2 - 1;
    const ndcY = 1 - (py + 0.5) / height * 2;
    return [
        cam[0] + ndcX * cam[4] * 0.5 / cam[2],
        cam[1] + ndcY * cam[5] * 0.5 / cam[2]
    ];
}
export const LIGHT2D_WGSL = await loadWgsl(new URL('../shaders/light_2d.wgsl', import.meta.url), {
    validate: true
});
export class Light2D {
    device;
    width = 0;
    height = 0;
    lightMap = null;
    lightMapView = null;
    stencil = null;
    stencilView = null;
    lightCapacity = 0;
    lightBuffer = null;
    cameraBuffer;
    lightLayout;
    applyLayout;
    lightPipeline;
    shadowPipeline;
    shadowBuffer = null;
    applyPipeline;
    lightBind = null;
    applyBind = null;
    constructor(device, targetFormat){
        this.device = device;
        this.cameraBuffer = device.createBuffer({
            label: "light2d-camera",
            size: 32,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        const module = device.createShaderModule({
            label: "light2d",
            code: LIGHT2D_WGSL
        });
        const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
        this.lightLayout = device.createBindGroupLayout({
            entries: [
                {
                    binding: 0,
                    visibility: V,
                    buffer: {
                        type: "uniform"
                    }
                },
                {
                    binding: 1,
                    visibility: V | F,
                    buffer: {
                        type: "read-only-storage"
                    }
                }
            ]
        });
        this.applyLayout = device.createBindGroupLayout({
            entries: [
                {
                    binding: 2,
                    visibility: F,
                    texture: {
                        sampleType: "unfilterable-float"
                    }
                }
            ]
        });
        const add = {
            srcFactor: "one",
            dstFactor: "one",
            operation: "add"
        };
        const lightLayout = device.createPipelineLayout({
            bindGroupLayouts: [
                this.lightLayout
            ]
        });
        const stencil = (compare, passOp)=>({
                format: LIGHT2D_STENCIL_FORMAT,
                depthWriteEnabled: false,
                depthCompare: "always",
                stencilFront: {
                    compare,
                    passOp
                },
                stencilBack: {
                    compare,
                    passOp
                }
            });
        this.lightPipeline = device.createRenderPipeline({
            layout: lightLayout,
            vertex: {
                module,
                entryPoint: "vs_light"
            },
            fragment: {
                module,
                entryPoint: "fs_light",
                targets: [
                    {
                        format: LIGHT2D_FORMAT,
                        blend: {
                            color: add,
                            alpha: add
                        }
                    }
                ]
            },
            depthStencil: stencil("not-equal", "keep"),
            primitive: {
                topology: "triangle-list"
            }
        });
        this.shadowPipeline = device.createRenderPipeline({
            layout: lightLayout,
            vertex: {
                module,
                entryPoint: "vs_shadow",
                buffers: [
                    {
                        arrayStride: 8,
                        attributes: [
                            {
                                shaderLocation: 0,
                                offset: 0,
                                format: "float32x2"
                            }
                        ]
                    }
                ]
            },
            fragment: {
                module,
                entryPoint: "fs_shadow",
                targets: [
                    {
                        format: LIGHT2D_FORMAT,
                        writeMask: 0
                    }
                ]
            },
            depthStencil: stencil("always", "replace"),
            primitive: {
                topology: "triangle-list",
                cullMode: "none"
            }
        });
        this.applyPipeline = device.createRenderPipeline({
            layout: device.createPipelineLayout({
                bindGroupLayouts: [
                    this.applyLayout
                ]
            }),
            vertex: {
                module,
                entryPoint: "vs_apply"
            },
            fragment: {
                module,
                entryPoint: "fs_apply",
                targets: [
                    {
                        format: targetFormat,
                        blend: {
                            color: {
                                srcFactor: "dst",
                                dstFactor: "zero",
                                operation: "add"
                            },
                            alpha: {
                                srcFactor: "zero",
                                dstFactor: "one",
                                operation: "add"
                            }
                        }
                    }
                ]
            },
            primitive: {
                topology: "triangle-list"
            }
        });
    }
    ensureSize(width, height) {
        if (this.lightMap && this.width === width && this.height === height) return;
        this.lightMap?.destroy();
        this.width = width;
        this.height = height;
        this.lightMap = this.device.createTexture({
            label: "light2d-map",
            size: [
                width,
                height
            ],
            format: LIGHT2D_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC
        });
        this.lightMapView = this.lightMap.createView();
        this.stencil?.destroy();
        this.stencil = this.device.createTexture({
            label: "light2d-stencil",
            size: [
                width,
                height
            ],
            format: LIGHT2D_STENCIL_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.stencilView = this.stencil.createView();
        this.applyBind = this.device.createBindGroup({
            layout: this.applyLayout,
            entries: [
                {
                    binding: 2,
                    resource: this.lightMapView
                }
            ]
        });
    }
    encode(encoder, targetView, { cam, lights, ambient = [
        1,
        1,
        1
    ], occluders = null, width, height }) {
        this.ensureSize(width, height);
        const { data, count } = packLights2D(lights);
        if (!this.lightBuffer || this.lightCapacity < data.length) {
            this.lightBuffer?.destroy();
            this.lightCapacity = Math.max(data.length, 64 * LIGHT2D_FLOATS);
            this.lightBuffer = this.device.createBuffer({
                label: "light2d-lights",
                size: this.lightCapacity * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
            });
            this.lightBind = this.device.createBindGroup({
                layout: this.lightLayout,
                entries: [
                    {
                        binding: 0,
                        resource: {
                            buffer: this.cameraBuffer
                        }
                    },
                    {
                        binding: 1,
                        resource: {
                            buffer: this.lightBuffer
                        }
                    }
                ]
            });
        }
        this.device.queue.writeBuffer(this.lightBuffer, 0, data);
        this.device.queue.writeBuffer(this.cameraBuffer, 0, Float32Array.from([
            cam[0],
            cam[1],
            cam[2],
            0,
            cam[4],
            cam[5],
            0,
            0
        ]));
        const kept = lights.filter((l)=>l.radius > 0 && (l.intensity ?? 1) > 0);
        const volumes = occluders?.length ? kept.map((l)=>shadowGeometry2D(l, occluders)) : null;
        if (volumes) {
            const bytes = volumes.reduce((n, v)=>n + v.byteLength, 0);
            if (!this.shadowBuffer || this.shadowBuffer.size < bytes) {
                this.shadowBuffer?.destroy();
                this.shadowBuffer = this.device.createBuffer({
                    label: "light2d-shadow-volumes",
                    size: Math.max(256, bytes * 2),
                    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
                });
            }
            let offset = 0;
            for (const v of volumes){
                if (v.byteLength > 0) this.device.queue.writeBuffer(this.shadowBuffer, offset, v);
                offset += v.byteLength;
            }
        }
        const lightPassDesc = (stencilLoad)=>({
                label: "light2d-lights",
                colorAttachments: [
                    {
                        view: this.lightMapView,
                        loadOp: stencilLoad === "clear" ? "clear" : "load",
                        storeOp: "store",
                        clearValue: {
                            r: ambient[0],
                            g: ambient[1],
                            b: ambient[2],
                            a: 1
                        }
                    }
                ],
                depthStencilAttachment: {
                    view: this.stencilView,
                    stencilLoadOp: "clear",
                    stencilStoreOp: "discard",
                    stencilClearValue: 0
                }
            });
        let lightPass = encoder.beginRenderPass(lightPassDesc("clear"));
        if (count > 0) {
            lightPass.setBindGroup(0, this.lightBind);
            if (!volumes) {
                lightPass.setPipeline(this.lightPipeline);
                lightPass.setStencilReference(1);
                lightPass.draw(6, count);
            } else {
                let first = 0;
                for(let i = 0; i < count; i++){
                    const ref = i % 255 + 1;
                    if (i > 0 && ref === 1) {
                        lightPass.end();
                        lightPass = encoder.beginRenderPass(lightPassDesc("load"));
                        lightPass.setBindGroup(0, this.lightBind);
                    }
                    lightPass.setStencilReference(ref);
                    const verts = volumes[i].length / 2;
                    if (verts > 0) {
                        lightPass.setPipeline(this.shadowPipeline);
                        lightPass.setVertexBuffer(0, this.shadowBuffer);
                        lightPass.draw(verts, 1, first, 0);
                    }
                    first += verts;
                    lightPass.setPipeline(this.lightPipeline);
                    lightPass.draw(6, 1, 0, i);
                }
            }
        }
        lightPass.end();
        const apply = encoder.beginRenderPass({
            label: "light2d-apply",
            colorAttachments: [
                {
                    view: targetView,
                    loadOp: "load",
                    storeOp: "store"
                }
            ]
        });
        apply.setPipeline(this.applyPipeline);
        apply.setBindGroup(0, this.applyBind);
        apply.draw(3);
        apply.end();
    }
    destroy() {
        this.lightMap?.destroy();
        this.stencil?.destroy();
        this.shadowBuffer?.destroy();
        this.lightBuffer?.destroy();
        this.cameraBuffer.destroy();
    }
}
