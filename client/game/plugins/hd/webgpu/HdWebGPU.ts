/**
 * 117 HD's WebGPU scene extension (render/webgpu/sceneExtension.ts): the HD uniform buffer,
 * material lookup, texture array and shadow map appended to group(1), the per-frame uniform and
 * light update, and the shadow pass. Port of ../HdPlugin.ts and ../HdMaterials.ts.
 *
 * HD images upload with their mip chains before their lookup entries become ready. A small
 * separate array preserves the existing 512px detail assets; layer zero stays white.
 */
import { mat4, vec3 } from "gl-matrix";
import { Frustum } from "../../../Frustum";
import { ProjectionType } from "../../../Camera";

import {
    GPU_BUFFER_USAGE,
    GPU_SHADER_STAGE,
    GPU_TEXTURE_USAGE,
} from "../../../../render/webgpu/bindings";
import { resolveWebGPURenderDistance } from "../../../../render/webgpu/frameConfig";
import { fogSettings, hdFogBounds, resolveFogRange, resolveHdFogDensity } from "../../../../render/RenderDistancePolicy";
import { HD_AUTO_FOG_DEPTH_FACTOR, WATER_CAUSTICS_ASSET } from "../../../../render/render/constants";
import {
    SCENE_EXTENSION_FIRST_BINDING,
    type WebGPUSceneExtension,
    type WebGPUSceneExtensionContext,
    type WebGPUSceneFrameTargets,
} from "../../../../render/webgpu/sceneExtension";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { environmentAt, environmentViewPlane } from "../../../../render/render/environment";
import { HdLights, hdLightSourceMask, writeHdPlayerLight } from "../HdLights";
import { HdLightGrid, hdLightBudgets, hdLightGridEnabled, HD_FALLBACK_LIGHTS, HD_LIGHT_GRID_HEIGHT,
    HD_LIGHT_GRID_RADIUS, HD_LIGHT_GRID_WIDTH, HD_MAX_SCENE_LIGHTS } from "../HdLightGrid";
import { HD_DETAIL_TEXTURES } from "../HdMaterialData";
import { HD_LOOKUP_WIDTH, HD_LOOKUP_ROWS, HD_TEXTURE_FILES, HD_DETAIL_TEXTURE_SIZE, fillHdMaterialLookup, hdAuthoredImageReady,
    hdMaterialMappingKey, resolveHdTextureSize, uploadHdTextureMips } from "../HdMaterials";
import { HdClutterLayer } from "./hd-clutter";
import { HD_SCENE_SHADERS } from "./hdSceneShaders";
import type { HdInfernalCape, HdOptions, HdTextureResolution } from "../HdConfig";
import { HdMist } from "../HdMist";
import { HdSceneInputs } from "../HdSceneInputs";
import { isOutdoorEnvironment } from "../../realweather/WeatherAtmosphere";
import { weatherFogColor, weatherOwnsSurfaceFog } from "../../realweather/WeatherFogOptics";
import { WeatherSceneLighting } from "../../realweather/WeatherSceneLighting";
import { HD_FILMIC_EXPOSURE } from "./hd-tonemap";
import { HdPostProcess, hdDepthOfFieldStrength } from "./hdPostProcess";
import { HdSky, HD_SKY_FLOATS } from "../HdSky";
import { writeWeatherSkyReflections } from "../HdWeatherSky";
import { resolveHdSkyArea } from "../HdSkyAreas";
import { HD_VOID_TEXTURE } from "../HdVoidMaterial";
import { HdSceneAreaMask, HD_AREA_UNIFORM_FLOATS } from "../HdSceneArea";
import { HD_SURFACE_ENVIRONMENT_FLOATS, resolveHdSceneCausticsLayer } from "../HdSurfaceEnvironment";
import { HdSurfaceEnvironmentTransition } from "../HdSurfaceEnvironmentTransition";
import { HdWind, hdWindMode, HD_WIND_UNIFORM_FLOATS } from "../HdWind";
import type { HdWindProfile } from "../HdWindProfiles";
import { HdSkyPass } from "./hd-sky";
import { resolveHdLightingEnvironment, resolveHdSeason, type HdSeason } from "../HdSeasons";
import { hdModelShadingSettings } from "../HdModelShading";

/** group(1) bindings, matching HD_BINDINGS_WGSL. */
const HD_BINDINGS = {
    uniforms: SCENE_EXTENSION_FIRST_BINDING,
    materials: SCENE_EXTENSION_FIRST_BINDING + 1,
    textures: SCENE_EXTENSION_FIRST_BINDING + 2,
    shadowMap: SCENE_EXTENSION_FIRST_BINDING + 3,
    detailTextures: SCENE_EXTENSION_FIRST_BINDING + 4,
    sampler: SCENE_EXTENSION_FIRST_BINDING + 5,
    lightGrid: SCENE_EXTENSION_FIRST_BINDING + 6,
} as const;

/** Matches HdUniforms in hd-lighting.wgsl.ts, including mist and quality flags. */
const OFF_SKY = 200;
const OFF_EXTRA_OPTIONS = OFF_SKY + HD_SKY_FLOATS;
const OFF_SHADOW_FEATURES = OFF_EXTRA_OPTIONS + 4;
const OFF_FOG_BOUNDS = OFF_SHADOW_FEATURES + 4;
const OFF_LIGHT_GRID = OFF_FOG_BOUNDS + 4;
const OFF_WIND = OFF_LIGHT_GRID + 4;
const OFF_AREA = OFF_WIND + HD_WIND_UNIFORM_FLOATS;
const OFF_GROUND_OPTIONS = OFF_AREA + HD_AREA_UNIFORM_FLOATS;
const OFF_SURFACE_ENVIRONMENT = OFF_GROUND_OPTIONS + 4;
const OFF_VOID = OFF_SURFACE_ENVIRONMENT + HD_SURFACE_ENVIRONMENT_FLOATS;
const OFF_PLAYER_LIGHT = OFF_VOID + 4;
const HD_UNIFORM_FLOATS = OFF_PLAYER_LIGHT + 8;
const HD_UNIFORM_BYTES = HD_UNIFORM_FLOATS * 4;
const LIGHT_INTERVAL_MS = 1000 / 30;
const SHADOW_INTERVAL_MS = 1000 / 15;
const SHADER_STAGES = GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT;

// Field offsets in the uniform buffer, matching HdUniforms in hd-lighting.wgsl.ts.
const OFF_INVERSE_VIEW = 0;
const OFF_SHADOW_MATRIX = 16;
const OFF_LIGHT_DIRECTION = 32;
const OFF_AMBIENT = 36;
const OFF_DIRECTIONAL = 40;
const OFF_FOG_COLOR = 44;
const OFF_FOG = 48;
const OFF_GROUND_FOG = 52;
const OFF_SURFACE_OPTIONS = 56;
const OFF_SPECULAR = 60;
const OFF_SHADOW_STRENGTH = 61;
const OFF_LIGHT_COUNT = 62; // i32 bit pattern
const OFF_ENABLED = 63;
const OFF_LIGHT_POSITIONS = 64;
const OFF_LIGHT_COLORS = 128;
const OFF_MIST = 192;
const OFF_QUALITY = 196;

/** Port of HdMaterials: the RGBA32F lookup plus the HD texture array. */
export class HdMaterialsGpu {
    readonly lookup: GPUTexture;
    textures: GPUTexture;
    readonly detailTextures: GPUTexture;
    private readonly device: GPUDevice;
    private readonly lookupData = new Float32Array(HD_LOOKUP_WIDTH * HD_LOOKUP_ROWS * 4);
    private readonly loaded = new Map<string, HTMLImageElement>();
    private started = false;
    private dirty = true;
    private mapping = "";
    private filtered = false;
    private disposed = false;

    authoredAlphaReady(slot: number, modelTextures: boolean): boolean {
        return hdAuthoredImageReady(this.lookupData, slot, modelTextures);
    }

    get sceneCausticsLayer(): number {
        return this.loaded.has(WATER_CAUSTICS_ASSET) ? HD_TEXTURE_FILES.indexOf(WATER_CAUSTICS_ASSET) + 1 : 0;
    }

    constructor(device: GPUDevice) {
        this.device = device;
        this.lookup = device.createTexture({
            label: "webgpu hd material lookup",
            size: [HD_LOOKUP_WIDTH, HD_LOOKUP_ROWS],
            format: "rgba32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        // WorldResources builds complete bind groups at startup and expands the material
        // atlas through updateBindings on the first active HD frame.
        this.textures = this.createAtlas(1, 1, "webgpu hd material placeholder");
        this.detailTextures = this.createAtlas(HD_DETAIL_TEXTURES.length ? HD_DETAIL_TEXTURE_SIZE : 1,
            HD_DETAIL_TEXTURES.length + 1, "webgpu hd detail textures");
    }

    private createAtlas(size: number, layers: number, label: string): GPUTexture {
        const texture = this.device.createTexture({
            label, size: [size, size, layers], format: "rgba8unorm",
            mipLevelCount: Math.log2(size) + 1,
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        const white = new Uint8Array(size * size * 4).fill(255);
        for (let mip = 0; mip < texture.mipLevelCount; mip++) {
            const width = size >> mip;
            this.device.queue.writeTexture({ texture, mipLevel: mip }, white,
                { bytesPerRow: width * 4, rowsPerImage: width }, [width, width, 1]);
        }
        return texture;
    }

    resizeAtlas(resolution: HdTextureResolution): boolean {
        const size = resolveHdTextureSize(resolution, this.device.limits.maxTextureDimension2D);
        if (this.textures.width === size) return false;
        const replacement = this.createAtlas(size, HD_TEXTURE_FILES.length + 1, "webgpu hd textures");
        for (const [file, image] of this.loaded) {
            if (!this.uploadMips(replacement, file, image, HD_TEXTURE_FILES.indexOf(file) + 1)) this.loaded.delete(file);
        }
        const previous = this.textures;
        this.textures = replacement;
        previous.destroy();
        this.dirty = true;
        return true;
    }

    private uploadMips(texture: GPUTexture, file: string, image: HTMLImageElement, layer: number): boolean {
        return uploadHdTextureMips(file, image, texture.width, (pixels, size, mipLevel) => {
            this.device.queue.writeTexture({ texture, mipLevel, origin: [0, 0, layer] }, pixels,
                { bytesPerRow: size * 4, rowsPerImage: size }, [size, size, 1]);
        });
    }

    update(layers: Map<number, number>, filtered: boolean, cape: HdInfernalCape, season: HdSeason, foliage: boolean): void {
        if (!this.started) {
            this.started = true;
            HD_TEXTURE_FILES.forEach((file, index) => {
                const image = new Image();
                image.onload = () => {
                    if (this.disposed || !this.uploadMips(this.textures, file, image, index + 1)) return;
                    const detail = HD_DETAIL_TEXTURES.indexOf(file);
                    if (detail >= 0 && !this.uploadMips(this.detailTextures, file, image, detail + 1)) return;
                    this.loaded.set(file, image);
                    this.dirty = true;
                };
                image.onerror = () => { console.warn("117 HD: texture unavailable", file); };
                image.src = file;
            });
        }
        const mapping = hdMaterialMappingKey(layers, cape, season, foliage);
        if (!this.dirty && this.mapping === mapping && this.filtered === filtered) return;
        const readyLayer = (file: string | null) => {
            if (!file || !this.loaded.has(file)) return 0;
            const detail = HD_DETAIL_TEXTURES.indexOf(file);
            return filtered && detail >= 0 ? -(detail + 1) : HD_TEXTURE_FILES.indexOf(file) + 1;
        };
        fillHdMaterialLookup(this.lookupData, layers, readyLayer, cape, season, foliage);
        this.device.queue.writeTexture(
            { texture: this.lookup },
            this.lookupData,
            { bytesPerRow: HD_LOOKUP_WIDTH * 4 * 4, rowsPerImage: HD_LOOKUP_ROWS },
            { width: HD_LOOKUP_WIDTH, height: HD_LOOKUP_ROWS, depthOrArrayLayers: 1 },
        );
        this.mapping = mapping;
        this.filtered = filtered;
        this.dirty = false;
    }

    dispose(): void {
        this.disposed = true;
        this.loaded.clear();
        this.lookup.destroy();
        this.textures.destroy();
        this.detailTextures.destroy();
    }
}

class HdWebGPUExtension implements WebGPUSceneExtension {
    readonly shaders = HD_SCENE_SHADERS;
    readonly depthFormat: GPUTextureFormat = "depth32float";
    /** The world pass renders linear HDR here; afterScene tonemaps it to the canvas. */
    readonly sceneColorFormat: GPUTextureFormat = "rgba16float";

    readonly layoutEntries: GPUBindGroupLayoutEntry[];
    readonly bindGroupEntries: GPUBindGroupEntry[];

    private readonly device: GPUDevice;
    private readonly textureIdIndexMap: Map<number, number>;
    private readonly materials: HdMaterialsGpu;
    private readonly samplerBinding: GPUBindGroupEntry;
    private readonly lightGridBinding: GPUBindGroupEntry;
    private readonly lightGridFallback: GPUTextureView;
    private readonly materialTextureBinding: GPUBindGroupEntry;
    private samplerAnisotropy: number;
    private readonly uniformBuffer: GPUBuffer;
    private readonly uniforms = new Float32Array(HD_UNIFORM_FLOATS);
    private readonly playerLight = this.uniforms.subarray(OFF_PLAYER_LIGHT, OFF_PLAYER_LIGHT + 8);
    private readonly mist = new HdMist();
    private readonly weatherLighting = new WeatherSceneLighting();
    private readonly weatherReflections = new Float32Array(HD_SKY_FLOATS);
    private readonly inputs = new HdSceneInputs();
    private readonly lights = new HdLights();
    private readonly uniformInts = new DataView(this.uniforms.buffer);
    private readonly lightPositions = new Float32Array(HD_MAX_SCENE_LIGHTS * 4);
    private readonly lightColors = new Float32Array(HD_MAX_SCENE_LIGHTS * 4);
    private lightGrid?: { data: HdLightGrid; texture: GPUTexture };
    private readonly inverseView = mat4.create();
    private readonly shadowMatrix = mat4.create();
    private readonly sky = new HdSky();
    private readonly surfaceEnvironment = new HdSurfaceEnvironmentTransition();
    private readonly areaMask = new HdSceneAreaMask();
    private readonly wind = new HdWind();
    private skyPass?: HdSkyPass;
    private shadowMaps?: {
        size: number;
        combined: GPUTexture;
        combinedView: GPUTextureView;
        world: GPUTexture;
        worldView: GPUTextureView;
    };
    private readonly shadowBinding: GPUBindGroupEntry;
    private readonly shadowFrustum = new Frustum();
    private shadowPrepared = false;
    private refreshWorldShadow = false;
    private lastShadow?: { time: number; x: number; z: number; plane: number;
        environment: unknown; distance: number; roof: number; cutawayRevision: number; mode: HdOptions["shadowMode"]; windMode: number;
        windProfile?: HdWindProfile; weatherLight?: WeatherSceneLighting["source"] };
    /** Binding 9 is a 1x1 placeholder while drawing the shadow map into its own texture. */
    readonly depthBindGroupEntries: GPUBindGroupEntry[];
    private readonly shadowPlaceholder: GPUTexture;
    private lightCount = 0;
    private lastLights?: { time: number; x: number; z: number; plane: number; revision: number; limit: number; sources: number; options: Readonly<HdOptions> };
    private post?: HdPostProcess;
    private clutter?: HdClutterLayer;
    private destroyed = false;

    constructor(
        private readonly isEnabled: () => boolean,
        private readonly options: () => HdOptions,
        { device, textureIdIndexMap }: WebGPUSceneExtensionContext,
    ) {
        this.device = device;
        this.textureIdIndexMap = textureIdIndexMap;
        this.materials = new HdMaterialsGpu(device);
        this.materialTextureBinding = { binding: HD_BINDINGS.textures,
            resource: this.materials.textures.createView({ dimension: "2d-array" }) };

        this.uniformBuffer = device.createBuffer({
            label: "webgpu hd uniforms",
            size: HD_UNIFORM_BYTES,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
        });
        this.shadowPlaceholder = device.createTexture({
            label: "webgpu hd shadow placeholder",
            size: [1, 1],
            format: "depth32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING,
        });
        const shadowPlaceholderView = this.shadowPlaceholder.createView();
        this.shadowBinding = { binding: HD_BINDINGS.shadowMap, resource: shadowPlaceholderView };

        this.samplerAnisotropy = Math.max(1, options().anisotropicFilteringLevel);
        this.samplerBinding = { binding: HD_BINDINGS.sampler, resource: this.createMaterialSampler(this.samplerAnisotropy) };
        this.lightGridFallback = this.materials.lookup.createView();
        this.lightGridBinding = { binding: HD_BINDINGS.lightGrid, resource: this.lightGridFallback };
        this.layoutEntries = [
            {
                binding: HD_BINDINGS.uniforms,
                visibility: SHADER_STAGES,
                buffer: { type: "uniform", minBindingSize: HD_UNIFORM_BYTES },
            },
            {
                binding: HD_BINDINGS.materials,
                visibility: SHADER_STAGES,
                texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
            },
            {
                binding: HD_BINDINGS.textures,
                visibility: SHADER_STAGES,
                texture: { sampleType: "float", viewDimension: "2d-array" },
            },
            {
                binding: HD_BINDINGS.shadowMap,
                visibility: SHADER_STAGES,
                texture: { sampleType: "depth", viewDimension: "2d" },
            },
            { binding: HD_BINDINGS.detailTextures, visibility: SHADER_STAGES,
                texture: { sampleType: "float", viewDimension: "2d-array" } },
            { binding: HD_BINDINGS.sampler, visibility: SHADER_STAGES, sampler: { type: "filtering" } },
            { binding: HD_BINDINGS.lightGrid, visibility: GPU_SHADER_STAGE.FRAGMENT,
                texture: { sampleType: "unfilterable-float", viewDimension: "2d" } },
        ];
        this.bindGroupEntries = [
            {
                binding: HD_BINDINGS.uniforms,
                resource: { buffer: this.uniformBuffer, offset: 0, size: HD_UNIFORM_BYTES },
            },
            { binding: HD_BINDINGS.materials, resource: this.materials.lookup.createView() },
            this.materialTextureBinding,
            this.shadowBinding,
            { binding: HD_BINDINGS.detailTextures, resource: this.materials.detailTextures.createView({ dimension: "2d-array" }) },
            this.samplerBinding,
            this.lightGridBinding,
        ];
        this.depthBindGroupEntries = [
            ...this.bindGroupEntries.filter(entry => entry.binding !== HD_BINDINGS.shadowMap),
            { binding: HD_BINDINGS.shadowMap, resource: shadowPlaceholderView },
        ];
    }

    authoredAlphaReady(slot: number): boolean {
        return this.materials.authoredAlphaReady(slot, this.options().modelTextures);
    }

    isActive(): boolean {
        const active = this.isEnabled();
        if (!active) {
            this.surfaceEnvironment.reset();
            this.post?.dispose();
            this.post = undefined;
        }
        return active;
    }

    updateBindings(): boolean {
        const options = this.options();
        const shadowChanged = this.updateShadowBindings();
        const gridChanged = this.updateLightGridBinding(options);
        const textureChanged = this.materials.resizeAtlas(options.textureResolution);
        if (textureChanged) this.materialTextureBinding.resource = this.materials.textures.createView({ dimension: "2d-array" });
        const anisotropy = Math.max(1, options.anisotropicFilteringLevel);
        if (anisotropy === this.samplerAnisotropy) return shadowChanged || textureChanged || gridChanged;
        this.samplerAnisotropy = anisotropy;
        this.samplerBinding.resource = this.createMaterialSampler(anisotropy);
        return true;
    }

    private updateLightGridBinding(options: HdOptions): boolean {
        const enabled = hdLightBudgets(options.dynamicLights).tile > 0 &&
            hdLightGridEnabled(options.tiledLighting, this.device.limits?.maxTextureDimension2D ?? 0);
        if (enabled === !!this.lightGrid) return false;
        this.lastLights = undefined;
        if (enabled) {
            const texture = this.device.createTexture({
                label: "webgpu hd light grid", size: [HD_LIGHT_GRID_WIDTH, HD_LIGHT_GRID_HEIGHT],
                format: "rgba32float", usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            });
            this.lightGrid = { data: new HdLightGrid(), texture };
            this.lightGridBinding.resource = texture.createView();
        } else {
            this.lightGrid!.texture.destroy();
            this.lightGrid = undefined;
            this.lightGridBinding.resource = this.lightGridFallback;
        }
        return true;
    }

    private updateShadowBindings(): boolean {
        const { shadowMode, shadowResolution } = this.options();
        const size = shadowMode === "OFF" ? 0 : Math.min(shadowResolution, this.device.limits.maxTextureDimension2D);
        if ((this.shadowMaps?.size ?? 0) === size) return false;
        this.shadowMaps?.world.destroy();
        this.shadowMaps?.combined.destroy();
        this.shadowMaps = undefined;
        this.lastShadow = undefined;
        if (size) {
            const combined = this.device.createTexture({
                label: "webgpu hd shadow map", size: [size, size], format: this.depthFormat,
                usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            });
            const world = this.device.createTexture({
                label: "webgpu hd cached world shadow", size: [size, size], format: this.depthFormat,
                usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.COPY_SRC,
            });
            this.shadowMaps = { size, combined, combinedView: combined.createView(), world, worldView: world.createView() };
        }
        this.shadowBinding.resource = this.shadowMaps?.combinedView ?? this.shadowPlaceholder.createView();
        return true;
    }

    private createMaterialSampler(anisotropy: number): GPUSampler {
        return this.device.createSampler({
            label: "webgpu hd material sampler",
            addressModeU: "repeat", addressModeV: "repeat",
            minFilter: "linear", magFilter: "linear", mipmapFilter: "linear", maxAnisotropy: anisotropy,
        });
    }

    prepareActorVisibility(renderer: WebGPURenderer): Frustum | undefined {
        if (this.destroyed) return undefined;
        this.refreshWorldShadow = this.update(renderer);
        this.shadowPrepared = true;
        return this.shadowMaps ? this.shadowFrustum : undefined;
    }

    /**
     * Cache world depth at 15 Hz, then replace actor depth every frame, as WebGL does.
     */
    beforeScene(renderer: WebGPURenderer, encoder: GPUCommandEncoder): void {
        if (this.destroyed) return;
        const refreshShadow = this.shadowPrepared ? this.refreshWorldShadow : this.update(renderer);
        this.shadowPrepared = false;
        const maps = this.shadowMaps;
        if (!maps) return;
        if (refreshShadow) {
            const worldPass = encoder.beginRenderPass({
                colorAttachments: [],
                depthStencilAttachment: { view: maps.worldView,
                    depthClearValue: 1.0, depthLoadOp: "clear", depthStoreOp: "store" },
            });
            renderer.drawWorldDepth(worldPass, this.shadowFrustum);
            worldPass.end();
        }
        encoder.copyTextureToTexture({ texture: maps.world }, { texture: maps.combined }, [maps.size, maps.size]);
        const pass = encoder.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: {
                view: maps.combinedView,
                depthLoadOp: "load",
                depthStoreOp: "store",
            },
        });
        renderer.drawActorDepth(pass);
        pass.end();
    }

    drawBackground(renderer: WebGPURenderer, pass: GPURenderPassEncoder, sampleCount: number): void {
        if (this.destroyed || this.weatherLighting.source || !this.sky.enabled) return;
        this.skyPass ??= new HdSkyPass(this.device, this.sceneColorFormat);
        this.skyPass.draw(pass, renderer.osrsClient.camera, this.sky.uniforms, sampleCount);
    }

    needsSceneDepth(renderer: WebGPURenderer, worldDrawn: boolean): boolean {
        const options = this.options();
        return options.ambientOcclusion || this.drawsClutter(renderer, worldDrawn, options)
            || hdDepthOfFieldStrength(renderer, options) > 0;
    }

    private drawsClutter(renderer: WebGPURenderer, worldDrawn: boolean, options: HdOptions): boolean {
        return options.grass && worldDrawn && renderer.osrsClient.isLoggedIn();
    }

    /**
     * HdPlugin's grade, finally done on the assembled frame: SSAO, bloom and the ACES tonemap
     * (hd-tonemap) replace the display-referred per-surface grade that clipped highlights.
     */
    afterScene(renderer: WebGPURenderer, encoder: GPUCommandEncoder, frame: WebGPUSceneFrameTargets): void {
        if (this.destroyed) return;
        const post = (this.post ??= new HdPostProcess(this.device, renderer.format));
        // Ground clutter draws into the HDR scene before it is tonemapped. Only onto a drawn
        // world: at the login screen, and in game while the scene pipelines compile, the world
        // pass has nothing to stand the blades on and beforeScene has not set their light.
        this.clutter ??= new HdClutterLayer(this.device);
        const options = this.options();
        if (this.drawsClutter(renderer, frame.worldDrawn, options)) {
            try {
                const u = this.uniforms;
                this.clutter.setLight(
                    u.subarray(OFF_AMBIENT, OFF_AMBIENT + 4),
                    u.subarray(OFF_DIRECTIONAL, OFF_DIRECTIONAL + 3),
                    u.subarray(OFF_LIGHT_DIRECTION, OFF_LIGHT_DIRECTION + 3),
                    u.subarray(OFF_FOG_COLOR, OFF_FOG_COLOR + 3),
                    u.subarray(OFF_FOG, OFF_FOG + 4),
                    u.subarray(OFF_MIST, OFF_MIST + 4),
                    u.subarray(OFF_FOG_BOUNDS, OFF_FOG_BOUNDS + 4),
                );
                if (this.clutter.update(renderer, this.areaMask)) this.clutter.draw(encoder, frame);
            } catch (error) {
                console.warn("117 HD: ground clutter unavailable", error);
            }
        }
        // The GPU plugin's anti-aliasing replaces HD's own: FXAA here, MSAA in the world pass.
        const gpu = renderer.osrsClient.clientPlugins.gpuSettings();
        post.encode(renderer, encoder, frame, options, gpu?.fxaa ?? options.antiAliasingMode === "FXAA");
    }

    /** Port of HdPlugin.beforeSceneRender's uniform + shadow matrix block. */
    private update(renderer: WebGPURenderer): boolean {
        if (this.destroyed) return false;
        const options = this.options();
        const filtered = options.anisotropicFilteringLevel > 0;
        const season = resolveHdSeason(options);
        this.materials.update(this.textureIdIndexMap, filtered, options.infernalCape, season, options.seasonalFoliage);
        this.uniforms[OFF_QUALITY] = filtered ? 1 : 0;
        this.uniforms[OFF_EXTRA_OPTIONS] = options.vanillaColorBanding ? 1 : 0;
        this.uniforms[OFF_EXTRA_OPTIONS + 1] = season === "WINTER" ? 1 : 0;
        this.uniforms[OFF_EXTRA_OPTIONS + 2] = Number(options.flatShading);
        this.uniforms[OFF_EXTRA_OPTIONS + 3] = Number(options.decoupleSkyAndWaterColor);
        this.uniforms[OFF_QUALITY + 1] = options.modelTextures === false ? 0 : 1;
        this.uniforms[OFF_QUALITY + 2] = options.groundTextures === false ? 0 : 1;
        this.uniforms[OFF_QUALITY + 3] = options.normalMapping === false ? 0 : 1;
        this.uniforms[OFF_GROUND_OPTIONS] = Number(options.groundBlending !== "OFF");
        this.uniforms[OFF_GROUND_OPTIONS + 1] = Number(options.groundBlending === "ON");
        this.uniforms[OFF_GROUND_OPTIONS + 2] = Number(options.recolorGroundObjects);
        this.uniforms[OFF_GROUND_OPTIONS + 3] = Number(options.legacyTzHaarReskin);

        const x = renderer.playerPosUni[0];
        const z = renderer.playerPosUni[1];
        const environment = environmentAt(renderer, x, z);
        this.uniforms[OFF_VOID] = Number(environment.voidShader === true);
        this.uniforms[OFF_VOID + 1] = this.textureIdIndexMap.get(HD_VOID_TEXTURE) ?? 0;
        const camera = renderer.osrsClient.camera;
        mat4.invert(this.inverseView, camera.viewMatrix);
        const fogEnd = Math.max(1, resolveWebGPURenderDistance(renderer));
        const plane = environmentViewPlane(renderer);
        if (this.areaMask.update(renderer, options.hideUnrelatedAreas, x, z, plane)) this.lastShadow = undefined;
        this.uniforms.set(this.areaMask.uniforms, OFF_AREA);
        const now = performance.now();
        const weatherOptions = renderer.osrsClient.isLoggedIn() ? renderer.osrsClient.clientPlugins.realWeather() : undefined;
        const weather = this.weatherLighting.update(renderer, environment, weatherOptions, now);
        const scriptedSkybox = !weather && (renderer.shouldDrawScriptedSkybox?.() ?? false);
        const fogInput = { renderDistance: fogEnd, ...fogSettings({ osrsClient: renderer.osrsClient,
            autoFogDepth: true, autoFogDepthFactor: HD_AUTO_FOG_DEPTH_FACTOR, fogDepth: 0 }, environment.fogDepth, scriptedSkybox), hd: true };
        const fog = resolveFogRange(fogInput);
        const fogColor = renderer.getSceneSkyColor();
        const area = resolveHdSkyArea(renderer, x, z, plane, options);
        this.uniforms[OFF_LIGHT_DIRECTION + 3] = resolveHdSceneCausticsLayer(environment,
            options.underwaterCaustics, this.materials.sceneCausticsLayer);
        if (weather) writeWeatherSkyReflections(this.weatherReflections, weather,
            this.sky.updateLegacyLightning(options, Date.now(), area));
        else this.sky.update(options, environment, {
            now: Date.now(), perspective: camera.projectionType === ProjectionType.PERSPECTIVE,
            scriptedSkybox, fogEnabled: fog.fogEnd > 0, fogHeight: fogInput.fogHeight, fogColor,
            area, position: [x, z], season,
        });
        const direction = weather ? this.weatherLighting.lightDirection : this.sky.lightDirection;
        writeHdPlayerLight(renderer, options, plane, options.playerLight && renderer.osrsClient.isLoggedIn(), this.playerLight);
        this.surfaceEnvironment.update(environment, { now, x, z, useLighting: !options.disableEnvironmentalLighting ||
            area.forceLighting === true, instantTransition: area.instantTransition,
            fixedSun: weather ? false : options.daylightCycle === "off" ? undefined : this.sky.fixedSun });
        this.uniforms.set(this.surfaceEnvironment.surface, OFF_SURFACE_ENVIRONMENT);
        const revision = this.inputs.update(renderer, plane, environment, options);
        const roofShadows = options.roofShadows && environment.allowRoofShadows !== false;
        const roof = roofShadows ? 3 : renderer.getRoofPlaneLimit();
        const cutawayRevision = roofShadows ? 0 : renderer.roofCutaway.revision;
        const previous = this.lastShadow;
        const shadowDistance = Math.min(options.shadowDistance, fogEnd);
        const maps = this.shadowMaps;
        const windMode = hdWindMode(options);
        const windProfile = resolveHdLightingEnvironment(environment, season,
            options.disableEnvironmentalLighting, area.forceLighting).wind;
        const refreshShadow = !!maps && (!previous || now - previous.time >= SHADOW_INTERVAL_MS ||
            Math.abs(x - previous.x) >= 2 || Math.abs(z - previous.z) >= 2 ||
            plane !== previous.plane || environment !== previous.environment ||
            shadowDistance !== previous.distance || roof !== previous.roof || options.shadowMode !== previous.mode ||
            cutawayRevision !== previous.cutawayRevision || windMode !== previous.windMode || windProfile !== previous.windProfile ||
            this.weatherLighting.source !== previous.weatherLight);
        if (!maps || refreshShadow) this.wind.update(renderer, options, now, windProfile, area.instantTransition, plane);
        this.uniforms.set(this.wind.params, OFF_WIND);
        this.uniforms.set(this.wind.actors, OFF_WIND + 4);

        const weatherMist = isOutdoorEnvironment(environment.name, z, area) && weatherOwnsSurfaceFog(weatherOptions);
        const surfaceFog = options.surfaceFog && fogInput.sceneryFog?.mode !== "off" && !weatherMist;
        const [groundFogStart, groundFogEnd, authoredGroundFogOpacity] = this.surfaceEnvironment.groundFog;
        const groundFogOpacity = surfaceFog ? authoredGroundFogOpacity : 0;
        this.uniforms.set(this.mist.uniform(x, z, this.inputs.groundAt, now, groundFogOpacity, revision), OFF_MIST);
        if (maps && refreshShadow) {
            const target = vec3.fromValues(x, renderer.sampleHeightAtExactPlane(x, z, plane), z);
            const eye = vec3.scaleAndAdd(vec3.create(), target, direction, 100);
            const view = mat4.lookAt(mat4.create(), eye, target, Math.abs(direction[1]) > 0.99 ? [0, 0, 1] : [0, -1, 0]);
            const extent = shadowDistance;
            mat4.multiply(this.shadowMatrix, mat4.ortho(mat4.create(), -extent, extent, -extent, extent, 1, 220), view);
            for (const component of [12, 13]) {
                this.shadowMatrix[component] =
                    Math.round(this.shadowMatrix[component] * maps.size / 2) * 2 / maps.size;
            }
            this.shadowFrustum.setPlanes(this.shadowMatrix);
            this.lastShadow = { time: now, x, z, plane, environment, distance: shadowDistance, roof, cutawayRevision, mode: options.shadowMode,
                windMode, windProfile, weatherLight: this.weatherLighting.source };
        }

        this.uniforms.set(this.inverseView, OFF_INVERSE_VIEW);
        this.uniforms.set(this.shadowMatrix, OFF_SHADOW_MATRIX);
        this.uniforms.set(direction, OFF_LIGHT_DIRECTION);
        this.uniforms.set(weather ? this.weatherLighting.ambient : this.sky.ambient, OFF_AMBIENT);
        this.uniforms[OFF_AMBIENT + 3] = season === "WINTER" ? 1 : 0;
        this.uniforms.set(weather ? this.weatherLighting.directional : this.sky.directional, OFF_DIRECTIONAL);
        this.uniforms[OFF_DIRECTIONAL + 3] = hdModelShadingSettings(options);
        this.uniforms.set(weather ? this.weatherReflections : this.sky.uniforms, OFF_SKY);
        // The extended pipeline is linear HDR, so the display-referred fog colour is linearised
        // here; hdSceneShaders' fog blend re-encodes nothing.
        if (weather && weatherOptions) {
            this.uniforms.set(weatherFogColor(weather, weatherOptions, true, options.hdr ? HD_FILMIC_EXPOSURE : 0), OFF_FOG_COLOR);
        } else {
            for (let i = 0; i < 3; i++) this.uniforms[OFF_FOG_COLOR + i] = Math.pow(Math.max(fogColor[i], 0), 2.2);
        }
        this.uniforms[OFF_FOG_COLOR + 3] = Number(!!weather);
        // Same haze as the WebGL path (HdPlugin): one range for both backends.
        this.uniforms[OFF_FOG] = fog.fogDepth;
        this.uniforms[OFF_FOG + 1] = fog.fogEnd;
        this.uniforms[OFF_FOG + 2] = resolveHdFogDensity(fogInput);
        this.uniforms[OFF_FOG + 3] = this.inverseView[13];
        this.uniforms.set(hdFogBounds(renderer.mapManager.getGridTileBounds?.()), OFF_FOG_BOUNDS);
        this.uniforms[OFF_GROUND_FOG] = groundFogStart;
        this.uniforms[OFF_GROUND_FOG + 1] = groundFogEnd;
        this.uniforms[OFF_GROUND_FOG + 2] = groundFogOpacity;
        this.uniforms[OFF_GROUND_FOG + 3] = Number(options.shadowMode === "FAST");
        this.uniforms[OFF_SURFACE_OPTIONS] = options.parallaxOcclusionMapping === false ? 0 : 1;
        this.uniforms[OFF_SURFACE_OPTIONS + 1] = options.underwaterCaustics === false ? 0 : 1;
        this.uniforms[OFF_SURFACE_OPTIONS + 2] = options.waterSpecularReflections === false ? 0 : 1;
        this.uniforms[OFF_SURFACE_OPTIONS + 3] = 0;
        this.uniforms[OFF_SPECULAR] = 1;
        this.uniforms[OFF_SHADOW_STRENGTH] = maps ? 0.5 : 0;
        this.uniforms.set([options.shadowFiltering, Number(options.shadowTransparency), Number(options.terrainShadows),
            Number(roofShadows)], OFF_SHADOW_FEATURES);
        this.uniforms[OFF_ENABLED] = 1;

        const budget = hdLightBudgets(options.dynamicLights);
        const lightLimit = this.lightGrid ? budget.scene : budget.tile;
        const sources = hdLightSourceMask(options);
        const lastLights = this.lastLights;
        if (!lastLights || now - lastLights.time >= LIGHT_INTERVAL_MS ||
            Math.abs(x - lastLights.x) >= 1 || Math.abs(z - lastLights.z) >= 1 || plane !== lastLights.plane ||
            revision !== lastLights.revision || lightLimit !== lastLights.limit || sources !== lastLights.sources || options !== lastLights.options) {
            this.lightCount = lightLimit === 0 || sources === 0 ? 0 : this.lights.collect(renderer, this.lightPositions,
                this.lightColors, Date.now(), revision, options, now, lightLimit, this.lightGrid ? HD_LIGHT_GRID_RADIUS : 16, plane);
            if (this.lightGrid) {
                const { data, texture } = this.lightGrid;
                data.update(x, z, budget.tile, this.lightCount, this.lightPositions, this.lightColors);
                if (this.lightCount > 0) this.device.queue.writeTexture({ texture }, data.pixels,
                    { bytesPerRow: HD_LIGHT_GRID_WIDTH * 4 * 4 }, [HD_LIGHT_GRID_WIDTH, HD_LIGHT_GRID_HEIGHT]);
            }
            this.lastLights = { time: now, x, z, plane, revision, limit: lightLimit, sources, options };
        }
        if (this.lightGrid) this.uniforms.set(this.lightGrid.data.info, OFF_LIGHT_GRID);
        else this.uniforms.fill(0, OFF_LIGHT_GRID, OFF_LIGHT_GRID + 4);
        this.uniformInts.setInt32(OFF_LIGHT_COUNT * 4, Math.min(this.lightCount, HD_FALLBACK_LIGHTS), true);
        this.uniforms.set(this.lightPositions.subarray(0, HD_FALLBACK_LIGHTS * 4), OFF_LIGHT_POSITIONS);
        this.uniforms.set(this.lightColors.subarray(0, HD_FALLBACK_LIGHTS * 4), OFF_LIGHT_COLORS);

        this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniforms);
        return refreshShadow;
    }

    dispose(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.skyPass?.dispose();
        this.skyPass = undefined;
        this.post?.dispose();
        this.post = undefined;
        this.clutter?.dispose();
        this.clutter = undefined;
        this.uniformBuffer.destroy();
        this.lightGrid?.texture.destroy();
        this.shadowMaps?.combined.destroy();
        this.shadowMaps?.world.destroy();
        this.shadowPlaceholder.destroy();
        this.materials.dispose();
        this.inputs.dispose();
        this.lights.dispose();
    }
}

export function createHdWebGPUExtension(
    isEnabled: () => boolean,
    options: () => HdOptions,
    context: WebGPUSceneExtensionContext,
): WebGPUSceneExtension {
    return new HdWebGPUExtension(isEnabled, options, context);
}
