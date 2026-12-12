import { GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE } from "../../../../render/webgpu/bindings";
import { resolveWebGPURenderDistance } from "../../../../render/webgpu/frameConfig";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import type { WebGPUSceneExtension, WebGPUSceneExtensionContext, WebGPUSceneFrameTargets } from "../../../../render/webgpu/sceneExtension";
import { HdpsBloom } from "./HdpsBloom";
import type { HdpsOptions } from "./HdpsConfig";
import { HDPS_UNIFORM_FLOATS, writeHdpsFrame } from "./HdpsFrame";
import { HDPS_SCENE_SHADERS } from "./HdpsShader";
import { HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_ROWS, hdpsMaterialColors, type HdpsMaterialColor } from "./HdpsMaterials";
import type { HdpsWaterData } from "./HdpsWaterData";
import { HdpsGpuWaterResources, HDPS_WATER_LAYOUT } from "./HdpsWaterResources";
import { HdpsSkyWebGPU } from "./HdpsSkyWebGPU";
import type { HdpsNativeMapSource } from "./HdpsPointLights";
import { HDPS_POINT_LIGHT_LAYOUT, HdpsGpuPointLights } from "./HdpsPointLightResources";
import type { HdpsSkyRenderFrame } from "./HdpsSkyFrame";
import type { TextureLoader } from "../../../../rs/texture/TextureLoader";
import { buildHdpsTextureAtlas, HDPS_TEXTURE_BINDING, HDPS_TEXTURE_MIPS,
    HDPS_TEXTURE_SAMPLER_BINDING, HDPS_TEXTURE_SIZE } from "./HdpsTextureAtlas";

/** Native Fwu.H sets white point to 1, leaving scene luminance unchanged during bloom. */
export const HDPS_COMPOSITE_WGSL = `
@group(0) @binding(0) var sceneTex: texture_2d<f32>;
@group(0) @binding(1) var bloomTex: texture_2d<f32>;
@group(0) @binding(2) var texSampler: sampler;
struct Composite { bloom: f32, padding0: f32, padding1: f32, padding2: f32 };
@group(0) @binding(3) var<uniform> params: Composite;
struct Output { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex fn vs_fullscreen(@builtin(vertex_index) index: u32) -> Output {
    var result: Output;
    let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    result.position = vec4<f32>(uv * vec2<f32>(2.0, -2.0) + vec2<f32>(-1.0, 1.0), 0.0, 1.0);
    result.uv = uv;
    return result;
}
@fragment fn fs_main(input: Output) -> @location(0) vec4<f32> {
    var color = textureSample(sceneTex, texSampler, input.uv).rgb;
    if (params.bloom > 0.0) {
        let bloom = textureSample(bloomTex, texSampler, input.uv).rgb;
        color += bloom * params.bloom;
    }
    return vec4<f32>(max(color, vec3<f32>(0.0)), 1.0);
}
`;

export class HdpsWebGPUExtension implements WebGPUSceneExtension {
    readonly shaders = HDPS_SCENE_SHADERS;
    readonly transparentWorldDepthWrite = false;
    readonly sceneColorFormat = "rgba16float" as const;
    // Native F2Q.r defaults off. Float storage retains bloom headroom while
    // fog, alpha and bloom combine in the same display-referred space as HDOS.
    readonly sceneColorEncoding = "display" as const;
    readonly layoutEntries: GPUBindGroupLayoutEntry[] = [{ binding: 6,
        visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
        buffer: { type: "uniform", minBindingSize: HDPS_UNIFORM_FLOATS * 4 } },
        { binding: 7, visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "unfilterable-float" } },
        ...HDPS_WATER_LAYOUT, ...HDPS_POINT_LIGHT_LAYOUT,
        { binding: HDPS_TEXTURE_BINDING, visibility: GPU_SHADER_STAGE.FRAGMENT,
            texture: { sampleType: "float", viewDimension: "2d-array" } },
        { binding: HDPS_TEXTURE_SAMPLER_BINDING, visibility: GPU_SHADER_STAGE.FRAGMENT, sampler: { type: "filtering" } }];
    private bindings?: {
        entries: GPUBindGroupEntry[];
        uniformBuffer: GPUBuffer;
        materialColors: GPUTexture;
        filteredTextures: GPUTexture;
        filteredTextureCapacity: number;
        waterResources: HdpsGpuWaterResources;
        pointLights: HdpsGpuPointLights;
    };
    private readonly uniforms = new Float32Array(HDPS_UNIFORM_FLOATS);
    private readonly compositeBuffer: GPUBuffer;
    private readonly colorSource: () => readonly HdpsMaterialColor[];
    private materialRows?: readonly HdpsMaterialColor[];
    private materialKey?: number;
    private materialLoader?: TextureLoader;
    private filteredTextureLayers?: ReadonlyMap<number, number>;
    private readonly compositeLayout: GPUBindGroupLayout;
    private readonly sampler: GPUSampler;
    private composite?: { scene: GPUTextureView; bloom: GPUTextureView; group: GPUBindGroup };
    private bloomEnabled?: boolean;
    private bloom?: HdpsBloom;
    private pipeline?: GPURenderPipeline;
    private pipelineFormat?: GPUTextureFormat;
    private disposed = false;
    private sky?: HdpsSkyWebGPU;
    private skyFailed = false;

    constructor(private readonly enabled: () => boolean, private readonly options: () => HdpsOptions,
        private readonly context: WebGPUSceneExtensionContext, colors: readonly HdpsMaterialColor[] | (() => readonly HdpsMaterialColor[]) = [],
        private readonly water: () => HdpsWaterData | undefined = () => undefined,
        private readonly skyFrame?: (renderer: WebGPURenderer) => HdpsSkyRenderFrame,
        private readonly onDispose?: () => void,
        private readonly pointLightSource?: () => HdpsNativeMapSource | undefined) {
        const { device } = context;
        this.colorSource = typeof colors === "function" ? colors : () => colors;
        this.compositeBuffer = device.createBuffer({ label: "HDPS composite uniforms", size: 16,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST });
        this.compositeLayout = device.createBindGroupLayout({ label: "HDPS composite layout", entries: [
            { binding: 0, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
            { binding: 1, visibility: GPU_SHADER_STAGE.FRAGMENT, texture: { sampleType: "float" } },
            { binding: 2, visibility: GPU_SHADER_STAGE.FRAGMENT, sampler: { type: "filtering" } },
            { binding: 3, visibility: GPU_SHADER_STAGE.FRAGMENT, buffer: { type: "uniform", minBindingSize: 16 } },
        ] });
        this.sampler = device.createSampler({ minFilter: "linear", magFilter: "linear" });
    }

    get bindGroupEntries(): GPUBindGroupEntry[] {
        return this.initializeBindings().entries;
    }

    private initializeBindings(): NonNullable<HdpsWebGPUExtension["bindings"]> {
        if (this.bindings) return this.bindings;
        const { device } = this.context;
        const uniformBuffer = device.createBuffer({ label: "HDPS scene uniforms", size: this.uniforms.byteLength,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST });
        const materialColors = device.createTexture({ label: "HDPS material colours", size: [HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_ROWS], format: "rgba32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST });
        const filteredTextureCapacity = Math.max(1, Math.min(this.context.textureIdIndexMap.size, device.limits.maxTextureArrayLayers));
        const filteredTextures = device.createTexture({ label: "HDPS filtered native textures",
            size: [HDPS_TEXTURE_SIZE, HDPS_TEXTURE_SIZE, filteredTextureCapacity], mipLevelCount: HDPS_TEXTURE_MIPS,
            format: "rgba8unorm", usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST });
        let waterResources: HdpsGpuWaterResources | undefined;
        try {
            waterResources = new HdpsGpuWaterResources(device, this.water());
            const pointLights = new HdpsGpuPointLights(device);
            const filter = device.createSampler({ addressModeU: "repeat", addressModeV: "repeat",
                minFilter: "linear", magFilter: "linear", mipmapFilter: "linear" });
            const entries = [{ binding: 6, resource: { buffer: uniformBuffer } },
                { binding: 7, resource: materialColors.createView() }, ...waterResources.entries, ...pointLights.entries,
                { binding: HDPS_TEXTURE_BINDING, resource: filteredTextures.createView({ dimension: "2d-array" }) },
                { binding: HDPS_TEXTURE_SAMPLER_BINDING, resource: filter }];
            return this.bindings = { entries, uniformBuffer, materialColors, filteredTextures, filteredTextureCapacity, waterResources, pointLights };
        } catch (error) {
            waterResources?.dispose();
            uniformBuffer.destroy();
            materialColors.destroy();
            filteredTextures.destroy();
            throw error;
        }
    }

    isActive(): boolean { return !this.disposed && this.enabled(); }
    underwaterEnabled(): boolean { return this.isActive() && this.options().water !== false && !!this.water(); }

    drawBackground(renderer: WebGPURenderer, pass: GPURenderPassEncoder, sampleCount: number): boolean {
        if (!this.isActive() || this.skyFailed || !this.skyFrame) return false;
        const frame = this.skyFrame(renderer);
        if (!frame.handled || !frame.resources || frame.environment.skybox?.id === -1) {
            this.releaseSky();
            return frame.handled;
        }
        try {
            this.sky ??= new HdpsSkyWebGPU(this.context.device, this.sceneColorFormat);
            return this.sky.draw(pass, sampleCount, frame.resources, renderer.osrsClient.camera, frame.environment,
                frame.options, performance.now() / 1000, this.options().bloom);
        } catch (error) {
            this.sky?.dispose(); this.sky = undefined; this.skyFailed = true;
            console.error("HDPS: native WebGPU sky draw failed", error);
            return false;
        }
    }

    releaseSky(): void { this.sky?.dispose(); this.sky = undefined; this.skyFailed = false; }

    releasePostProcessing(): void {
        this.bloom?.dispose();
        this.bloom = undefined;
        this.composite = undefined;
    }

    private updateMaterialColors(textureLoader?: TextureLoader): void {
        const rows = this.colorSource();
        let key = rows.length;
        for (const row of rows) key = (Math.imul(key, 31) + (this.context.textureIdIndexMap.get(row.id) ?? 0)) | 0;
        if (this.materialRows === rows && this.materialLoader === textureLoader && this.materialKey === key) return;
        const { materialColors, filteredTextures, filteredTextureCapacity } = this.initializeBindings();
        const queue = this.context.device.queue;
        const atlas = buildHdpsTextureAtlas(rows.filter(row => this.context.textureIdIndexMap.has(row.id)), textureLoader, filteredTextureCapacity);
        atlas.levels.forEach((level, mipLevel) => {
            const size = HDPS_TEXTURE_SIZE >> mipLevel;
            queue.writeTexture({ texture: filteredTextures, mipLevel }, level, { bytesPerRow: size * 4, rowsPerImage: size },
                [size, size, atlas.layers.size]);
        });
        this.filteredTextureLayers = atlas.layers;
        this.materialLoader = textureLoader;
        queue.writeTexture({ texture: materialColors }, hdpsMaterialColors(rows, this.context.textureIdIndexMap, this.filteredTextureLayers),
            { bytesPerRow: HDPS_MATERIAL_LAYERS * 16 }, [HDPS_MATERIAL_LAYERS, HDPS_MATERIAL_ROWS]);
        this.materialRows = rows; this.materialKey = key;
    }

    beforeScene(renderer: WebGPURenderer): void {
        if (!this.isActive()) return;
        this.updateMaterialColors(renderer.osrsClient.textureLoader);
        const { waterResources, pointLights, uniformBuffer } = this.initializeBindings();
        waterResources.update(this.water());
        const options = this.options();
        writeHdpsFrame(renderer, options, resolveWebGPURenderDistance(renderer), this.uniforms);
        // WebGPU controls.x selects the native material transfer's bloom gain.
        this.uniforms[40] = options.bloom ? 1 : 0;
        if (!this.water()) this.uniforms[49] = 0;
        const lightsEnabled = options.lighting && pointLights.update(this.pointLightSource?.(), renderer);
        this.uniforms.set(pointLights.grid.origin, 46);
        this.uniforms[50] = lightsEnabled ? 1 : 0;
        this.context.device.queue.writeBuffer(uniformBuffer, 0, this.uniforms);
    }

    afterScene(renderer: WebGPURenderer, encoder: GPUCommandEncoder, frame: WebGPUSceneFrameTargets): void {
        if (!this.isActive()) return;
        const { device } = this.context;
        if (!this.pipeline || this.pipelineFormat !== renderer.format) {
            const module = device.createShaderModule({ label: "HDPS composite", code: HDPS_COMPOSITE_WGSL });
            this.pipeline = device.createRenderPipeline({ label: "HDPS composite", layout: device.createPipelineLayout({ bindGroupLayouts: [this.compositeLayout] }),
                vertex: { module, entryPoint: "vs_fullscreen" }, fragment: { module, entryPoint: "fs_main", targets: [{ format: renderer.format }] },
                primitive: { topology: "triangle-list" } });
            this.pipelineFormat = renderer.format;
        }
        let bloomView = frame.colorView;
        const bloomEnabled = this.options().bloom;
        if (bloomEnabled) {
            this.bloom ??= new HdpsBloom(device);
            bloomView = this.bloom.encode(encoder, frame.colorTexture, frame.colorView);
        } else if (this.bloom) {
            this.releasePostProcessing();
        }
        if (this.bloomEnabled !== bloomEnabled) {
            device.queue.writeBuffer(this.compositeBuffer, 0, new Float32Array([bloomEnabled ? 0.25 : 0, 0, 0, 0]));
            this.bloomEnabled = bloomEnabled;
        }
        if (this.composite?.scene !== frame.colorView || this.composite.bloom !== bloomView) {
            const group = device.createBindGroup({ layout: this.compositeLayout, entries: [
                { binding: 0, resource: frame.colorView }, { binding: 1, resource: bloomView },
                { binding: 2, resource: this.sampler }, { binding: 3, resource: { buffer: this.compositeBuffer } },
            ] });
            this.composite = { scene: frame.colorView, bloom: bloomView, group };
        }
        const pass = encoder.beginRenderPass({ label: "HDPS composite", colorAttachments: [{ view: frame.canvasView,
            loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.composite.group);
        pass.draw(3);
        pass.end();
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.compositeBuffer.destroy();
        this.bindings?.uniformBuffer.destroy();
        this.bindings?.materialColors.destroy();
        this.bindings?.filteredTextures.destroy();
        this.bindings?.waterResources.dispose();
        this.bindings?.pointLights.dispose();
        this.bindings = undefined;
        this.releasePostProcessing();
        this.releaseSky();
        this.onDispose?.();
    }
}
