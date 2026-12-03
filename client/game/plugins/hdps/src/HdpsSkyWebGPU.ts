import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import type { VisualSkyMesh } from "../../../../common/cache/VisualSky";
import type { VisualTexture } from "../../../../common/cache/VisualAssetBundle";
import { GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";
import { HdpsSkyResources, type HdpsSkyOptions } from "./HdpsSkyResources";
import { buildHdpsSkyGeometry, writeHdpsSkyUniforms, HDPS_SKY_DRAW_FLOATS, HDPS_SKY_UNIFORM_FLOATS,
    HDPS_SKY_WGSL, type HdpsSkyBatch, type HdpsSkyCamera } from "./HdpsSkyDraw";

type Material = { image: GPUTexture; uniform: GPUBuffer; group: GPUBindGroup; texture?: VisualTexture };

/** Draws into the world's active MSAA/HDR pass, before opaque geometry. */
export class HdpsSkyWebGPU {
    private source?: HdpsSkyResources;
    private layout?: GPUBindGroupLayout;
    private pipeline?: GPURenderPipeline;
    private samples = 0;
    private mesh?: VisualSkyMesh;
    private buffer?: GPUBuffer;
    private batches: Array<HdpsSkyBatch & { material: Material }> = [];
    private activeMaterials = new Set<Material>();
    private readonly materials = new Map<number, Material>();

    constructor(private readonly device: GPUDevice, private readonly format: GPUTextureFormat) {}

    draw(pass: GPURenderPassEncoder, sampleCount: number, source: HdpsSkyResources | undefined, camera: HdpsSkyCamera,
        environment: VisualEnvironment, options: HdpsSkyOptions, seconds: number, bloom: boolean): boolean {
        if (options.enabled === false || !source) return false;
        if (environment.skybox?.id === -1) return true;
        const selection = source.select(environment, options);
        if (!selection) return false;
        if (!selection.mesh) return true;
        if (source !== this.source) { this.releaseAssets(); this.source = source; }
        const { device } = this;
        if (!this.pipeline || this.samples !== sampleCount) {
            this.layout ??= device.createBindGroupLayout({ label: "HDPS sky resources", entries: [
                { binding: 0, visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    buffer: { type: "uniform", minBindingSize: HDPS_SKY_UNIFORM_FLOATS * 4 } },
                { binding: 1, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
                { binding: 2, visibility: GPU_SHADER_STAGE.FRAGMENT, sampler: { type: "filtering" } },
            ] });
            const module = device.createShaderModule({ label: "HDPS native sky", code: HDPS_SKY_WGSL });
            this.pipeline = device.createRenderPipeline({ label: "HDPS native sky", layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
                vertex: { module, entryPoint: "vs_main", buffers: [{ arrayStride: HDPS_SKY_DRAW_FLOATS * 4, attributes: [
                    { shaderLocation: 0, offset: 0, format: "float32x3" }, { shaderLocation: 1, offset: 12, format: "float32x2" },
                    { shaderLocation: 2, offset: 20, format: "float32x4" },
                ] }] }, fragment: { module, entryPoint: "fs_main", targets: [{ format: this.format,
                    blend: { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
                        alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" } } }] },
                primitive: { topology: "triangle-list", cullMode: "none" },
                depthStencil: { format: "depth32float", depthWriteEnabled: false, depthCompare: "always" },
                multisample: { count: sampleCount } });
            this.samples = sampleCount;
        }
        if (selection.mesh !== this.mesh) {
            const geometry = buildHdpsSkyGeometry(source, selection.mesh);
            const batches = geometry.batches.map(batch => ({ ...batch, material: this.material(source, batch.textureId) }));
            this.buffer?.destroy(); this.buffer = undefined; this.mesh = undefined;
            const buffer = device.createBuffer({ label: "HDPS native sky vertices", size: geometry.vertices.byteLength,
                usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST });
            try { device.queue.writeBuffer(buffer, 0, geometry.vertices); }
            catch (error) { buffer.destroy(); throw error; }
            this.buffer = buffer; this.mesh = selection.mesh; this.batches = batches;
            this.activeMaterials = new Set(batches.map(batch => batch.material));
        }
        for (const material of this.activeMaterials) {
            const uniform = writeHdpsSkyUniforms(camera, selection, environment, seconds, bloom, material.texture);
            device.queue.writeBuffer(material.uniform, 0, uniform);
        }
        pass.setPipeline(this.pipeline);
        pass.setVertexBuffer(0, this.buffer!);
        for (const batch of this.batches) {
            pass.setBindGroup(0, batch.material.group);
            pass.draw(batch.count, 1, batch.first);
        }
        return true;
    }

    private material(source: HdpsSkyResources, textureId: number): Material {
        const existing = this.materials.get(textureId);
        if (existing) return existing;
        const { device } = this;
        const texture = source.texture(textureId), size = texture?.size ?? 1;
        const pixels = texture ? source.texturePixels(texture) : new Uint8Array([255, 255, 255, 255]);
        const image = device.createTexture({ label: "HDPS sky image", size: [size, size], format: "rgba8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST });
        let uniform: GPUBuffer | undefined;
        try {
            device.queue.writeTexture({ texture: image }, pixels, { bytesPerRow: size * 4 }, [size, size]);
            uniform = device.createBuffer({ label: "HDPS sky uniforms", size: HDPS_SKY_UNIFORM_FLOATS * 4,
                usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST });
            const sampler = device.createSampler({ minFilter: "linear", magFilter: "linear",
                addressModeU: texture?.color?.clampU ? "clamp-to-edge" : "repeat", addressModeV: texture?.color?.clampV ? "clamp-to-edge" : "repeat" });
            const group = device.createBindGroup({ layout: this.layout!, entries: [{ binding: 0, resource: { buffer: uniform } },
                { binding: 1, resource: image.createView() }, { binding: 2, resource: sampler }] });
            const material = { image, uniform, group, texture };
            this.materials.set(textureId, material);
            return material;
        } catch (error) { image.destroy(); uniform?.destroy(); throw error; }
    }

    private releaseAssets(): void {
        this.buffer?.destroy(); this.buffer = undefined; this.mesh = undefined; this.batches = [];
        this.activeMaterials.clear();
        for (const row of this.materials.values()) { row.image.destroy(); row.uniform.destroy(); }
        this.materials.clear();
    }
    dispose(): void { this.releaseAssets(); this.source = undefined; this.pipeline = undefined; this.layout = undefined; this.samples = 0; }
}
