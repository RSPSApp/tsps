import type { Camera } from "../../game/Camera";
import { loadSkyboxGeometry, type SkyboxLoaders } from "../SkyboxGeometry";
import { GPU_BUFFER_USAGE, GPU_SHADER_STAGE, SCENE_DEPTH_FORMAT } from "./bindings";
import { createScenePipeline, withSampleCount, type ScenePipeline } from "./multisample";

/** Matches WebGL's 128 model units per tile and converts GL's clip depth for WebGPU. */
const SKYBOX_WGSL = `
struct SkyboxUniforms {
    viewProjection: mat4x4<f32>,
    cameraPosition: vec4<f32>,
};
@group(0) @binding(0) var<uniform> skybox: SkyboxUniforms;

struct SkyboxVertex {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
};
@vertex
fn vs_skybox(@location(0) position: vec3<f32>, @location(1) color: vec4<f32>) -> SkyboxVertex {
    let worldPosition = skybox.cameraPosition.xyz + position / 128.0;
    let clip = skybox.viewProjection * vec4<f32>(worldPosition, 1.0);
    var out: SkyboxVertex;
    out.position = vec4<f32>(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
    out.color = color;
    return out;
}
@fragment
fn fs_skybox(input: SkyboxVertex) -> @location(0) vec4<f32> {
    return input.color;
}
@fragment
fn fs_hdrSkybox(input: SkyboxVertex) -> @location(0) vec4<f32> {
    return vec4<f32>(pow(max(input.color.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)), input.color.a);
}
`;

/** Draws a lit cache model before world geometry, using alpha but no culling or depth writes. */
export class WebGPUSkybox {
    private modelId = -1;
    private builtModelId = -1;
    private vertexCount = 0;
    private positions?: GPUBuffer;
    private colors?: GPUBuffer;
    private readonly uniforms = new Float32Array(20);
    private readonly uniformBuffer: GPUBuffer;
    private readonly uniformGroup: GPUBindGroup;
    private readonly layout: GPUPipelineLayout;
    private readonly shader: GPUShaderModule;
    private readonly pipelines = new Map<string, ScenePipeline>();

    constructor(private readonly device: GPUDevice, private readonly loaders: () => SkyboxLoaders) {
        this.uniformBuffer = device.createBuffer({
            label: "scripted skybox uniforms",
            size: this.uniforms.byteLength,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
        });
        const bindGroupLayout = device.createBindGroupLayout({
            entries: [{ binding: 0, visibility: GPU_SHADER_STAGE.VERTEX, buffer: { type: "uniform" } }],
        });
        this.uniformGroup = device.createBindGroup({
            layout: bindGroupLayout,
            entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }],
        });
        this.layout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
        this.shader = device.createShaderModule({ label: "scripted skybox", code: SKYBOX_WGSL });
    }

    setModel(modelId: number): void {
        const selected = modelId >= 0 ? modelId : -1;
        if (this.modelId === selected) return;
        this.modelId = selected;
        this.releaseGeometry();
    }

    draw(pass: GPURenderPassEncoder, camera: Camera, format: GPUTextureFormat, sampleCount: number, linear: boolean): void {
        if (this.modelId < 0 || !this.ensureGeometry() || !this.positions || !this.colors) return;
        this.uniforms.set(camera.viewProjMatrix);
        this.uniforms[16] = camera.getPosX();
        this.uniforms[17] = camera.getPosY();
        this.uniforms[18] = camera.getPosZ();
        this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniforms);

        pass.setPipeline(withSampleCount(this.pipeline(format, linear), sampleCount));
        pass.setBindGroup(0, this.uniformGroup);
        pass.setVertexBuffer(0, this.positions);
        pass.setVertexBuffer(1, this.colors);
        pass.draw(this.vertexCount);
    }

    dispose(): void {
        this.releaseGeometry();
        this.uniformBuffer.destroy();
        this.pipelines.clear();
    }

    private pipeline(format: GPUTextureFormat, linear: boolean): ScenePipeline {
        const key = `${format}:${linear}`;
        let pipeline = this.pipelines.get(key);
        if (!pipeline) {
            const blend: GPUBlendComponent = { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" };
            pipeline = createScenePipeline(this.device, {
                label: "scripted skybox",
                layout: this.layout,
                vertex: {
                    module: this.shader,
                    entryPoint: "vs_skybox",
                    buffers: [
                        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] },
                        { arrayStride: 16, attributes: [{ shaderLocation: 1, offset: 0, format: "float32x4" }] },
                    ],
                },
                fragment: {
                    module: this.shader,
                    entryPoint: linear ? "fs_hdrSkybox" : "fs_skybox",
                    targets: [{ format, blend: { color: blend, alpha: blend } }],
                },
                primitive: { topology: "triangle-list", cullMode: "none" },
                depthStencil: { format: SCENE_DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
            });
            this.pipelines.set(key, pipeline);
        }
        return pipeline;
    }

    private ensureGeometry(): boolean {
        if (this.builtModelId === this.modelId) return true;
        const geometry = loadSkyboxGeometry(this.modelId, this.loaders());
        if (!geometry) return false;
        this.builtModelId = this.modelId;
        this.vertexCount = geometry.vertexCount;
        if (this.vertexCount > 0) {
            this.positions = this.uploadVertices("scripted skybox positions", geometry.positions);
            this.colors = this.uploadVertices("scripted skybox colors", geometry.colors);
        }
        return true;
    }

    private uploadVertices(label: string, data: Float32Array): GPUBuffer {
        const buffer = this.device.createBuffer({
            label, size: data.byteLength, usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
        });
        this.device.queue.writeBuffer(buffer, 0, data);
        return buffer;
    }

    private releaseGeometry(): void {
        this.positions?.destroy();
        this.colors?.destroy();
        this.positions = this.colors = undefined;
        this.vertexCount = 0;
        this.builtModelId = -1;
    }
}
