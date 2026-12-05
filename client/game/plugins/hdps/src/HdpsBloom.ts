import { GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";

/** Native bloom-test and separable 17-tap bloom-gaussian-blur equations, expressed in WGSL. */
export const HDPS_BLOOM_WGSL = `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var sourceSampler: sampler;
struct BloomVertex { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex fn vs_bloom(@builtin(vertex_index) i: u32) -> BloomVertex {
    let uv = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));
    var out: BloomVertex;
    out.position = vec4<f32>(uv * vec2<f32>(2.0, -2.0) + vec2<f32>(-1.0, 1.0), 0.0, 1.0);
    out.uv = uv;
    return out;
}
@fragment fn fs_threshold(input: BloomVertex) -> @location(0) vec4<f32> {
    let color = textureSample(source, sourceSampler, input.uv).rgb;
    return vec4<f32>(color * step(0.8, dot(color, vec3<f32>(0.2126, 0.7152, 0.0722))), 1.0);
}
fn gaussian(uv: vec2<f32>, direction: vec2<f32>) -> vec4<f32> {
    let weights = array<f32, 9>(0.091396265, 0.088584304, 0.08065692, 0.068989515,
        0.055434637, 0.04184426, 0.029672023, 0.019765828, 0.012369139);
    let delta = direction / vec2<f32>(textureDimensions(source));
    var color = textureSample(source, sourceSampler, uv) * weights[0];
    for (var tap = 1u; tap < 9u; tap++) {
        color += (textureSample(source, sourceSampler, uv + delta * f32(tap))
            + textureSample(source, sourceSampler, uv - delta * f32(tap))) * weights[tap];
    }
    return color;
}
@fragment fn fs_horizontal(input: BloomVertex) -> @location(0) vec4<f32> { return gaussian(input.uv, vec2<f32>(1.0, 0.0)); }
@fragment fn fs_vertical(input: BloomVertex) -> @location(0) vec4<f32> { return gaussian(input.uv, vec2<f32>(0.0, 1.0)); }
`;

export class HdpsBloom {
    private readonly layout: GPUBindGroupLayout;
    private readonly sampler: GPUSampler;
    private readonly pipelines: GPURenderPipeline[];
    private textures: GPUTexture[] = [];
    private views: GPUTextureView[] = [];
    private groups: GPUBindGroup[] = [];
    private input?: { view: GPUTextureView; group: GPUBindGroup };
    private width = 0;
    private height = 0;

    constructor(private readonly device: GPUDevice) {
        this.layout = device.createBindGroupLayout({ label: "HDPS bloom source", entries: [
            { binding: 0, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
            { binding: 1, visibility: GPU_SHADER_STAGE.FRAGMENT, sampler: { type: "filtering" } },
        ] });
        this.sampler = device.createSampler({ minFilter: "linear", magFilter: "linear" });
        const module = device.createShaderModule({ label: "HDPS native gaussian bloom", code: HDPS_BLOOM_WGSL });
        const layout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
        this.pipelines = ["fs_threshold", "fs_horizontal", "fs_vertical"].map(entryPoint => device.createRenderPipeline({
            label: `HDPS bloom ${entryPoint}`, layout, vertex: { module, entryPoint: "vs_bloom" },
            fragment: { module, entryPoint, targets: [{ format: "rgba16float" }] }, primitive: { topology: "triangle-list" },
        }));
    }

    private group(view: GPUTextureView): GPUBindGroup {
        return this.device.createBindGroup({ layout: this.layout, entries: [
            { binding: 0, resource: view }, { binding: 1, resource: this.sampler },
        ] });
    }

    encode(encoder: GPUCommandEncoder, scene: GPUTexture, sceneView: GPUTextureView): GPUTextureView {
        const width = Math.max(1, Math.ceil(scene.width / 2)), height = Math.max(1, Math.ceil(scene.height / 2));
        if (width !== this.width || height !== this.height) {
            this.dispose();
            try {
                for (let i = 0; i < 2; i++) {
                    this.textures.push(this.device.createTexture({ label: `HDPS bloom target ${i}`, size: [width, height],
                        format: "rgba16float", usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.TEXTURE_BINDING }));
                }
                this.views = this.textures.map(texture => texture.createView());
                this.groups = this.views.map(view => this.group(view));
                this.width = width;
                this.height = height;
            } catch (error) {
                this.dispose();
                throw error;
            }
        }
        if (this.input?.view !== sceneView) this.input = { view: sceneView, group: this.group(sceneView) };
        for (let i = 0; i < 3; i++) {
            const pass = encoder.beginRenderPass({ label: "HDPS gaussian bloom", colorAttachments: [{
                view: this.views[i === 1 ? 1 : 0], loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 },
            }] });
            pass.setPipeline(this.pipelines[i]); pass.setBindGroup(0, i === 0 ? this.input.group : this.groups[i - 1]); pass.draw(3); pass.end();
        }
        return this.views[0];
    }

    dispose(): void {
        for (const texture of this.textures) texture.destroy();
        this.textures = []; this.views = []; this.groups = []; this.width = this.height = 0;
        this.input = undefined;
    }
}
