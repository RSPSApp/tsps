import type { OsrsClient } from "../../game/OsrsClient";
import { VertexBuffer } from "../buffer/VertexBuffer";
import { GEAR_TEXTURE_START } from "../../custom/items/GearVisualRegistry";
import {
    DEFAULT_WATER_MATERIAL,
    ICE_WATER_MATERIAL,
    MATERIAL_TEXTURE_ROWS,
    MAX_TEXTURES,
    SWAMP_WATER_MATERIAL,
    TEXTURE_SIZE,
    VANILLA_WATER_SURFACE_COLORS,
    WATER_TEXTURE_ASSETS,
    WATER_TEXTURE_SIZE,
    materialByte,
    waterRgb,
    type WaterMaterialParams,
} from "../render/constants";
import { KNOWN_WATER_TEXTURE_IDS } from "../water/WaterTextureIds";
import {
    GPU_BUFFER_USAGE,
    GPU_SHADER_STAGE,
    GPU_TEXTURE_USAGE,
    MAP_TEXTURE_BINDINGS,
    SCENE_DEPTH_FORMAT,
    SCENE_UNIFORM_BYTES,
    SCENE_UNIFORM_FLOATS,
    WORLD_TEXTURE_BINDINGS,
} from "./bindings";
import { createScenePipeline, withSampleCount } from "./multisample";
import type { WebGPUSceneExtension } from "./sceneExtension";
import {
    DEPTH_FRAGMENT_ENTRY,
    MAIN_DEPTH_VERTEX_ENTRY,
    MAIN_FRAGMENT_ENTRY,
    MAIN_VERTEX_ENTRY,
    createMainShaderModule,
} from "./shaders";

const MAP_UNIFORM_MIN_BINDING_SIZE = 96;
const SHADER_STAGES = GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT;

type WaterRgb = [number, number, number];

interface MapPipelines {
    pipelines: [GPURenderPipeline, GPURenderPipeline];
    punchPipelines: [GPURenderPipeline, GPURenderPipeline];
    depthPipelines?: [GPURenderPipeline, GPURenderPipeline];
}

/** One provider's pipelines and group(1), kept together across runtime switches. */
export interface SceneExtensionResources extends MapPipelines {
    extension: WebGPUSceneExtension;
    texturesLayout: GPUBindGroupLayout;
    textureBindGroup: GPUBindGroup;
    depthTextureBindGroup?: GPUBindGroup;
    mapPipelinesForStride(stride: number): MapPipelines;
    refreshBindings(): void;
}

function collectWaterOverlayColors(osrsClient: OsrsClient): Map<number, WaterRgb> {
    const colors = new Map<number, WaterRgb>();
    const loaderFactory = osrsClient.loaderFactory;
    if (!loaderFactory?.getOverlayTypeLoader) return colors;

    let overlayTypeLoader: ReturnType<typeof loaderFactory.getOverlayTypeLoader>;
    try {
        overlayTypeLoader = loaderFactory.getOverlayTypeLoader();
    } catch {
        return colors;
    }

    const overlayCount = overlayTypeLoader.getCount();
    for (let overlayId = 0; overlayId < overlayCount; overlayId++) {
        let overlay;
        try {
            overlay = overlayTypeLoader.load(overlayId);
        } catch {
            continue;
        }

        const textureId = overlay?.textureId ?? -1;
        if (
            !KNOWN_WATER_TEXTURE_IDS.has(textureId) ||
            colors.has(textureId) ||
            (overlay.primaryRgb & 0xffffff) === 0
        ) {
            continue;
        }
        colors.set(textureId, waterRgb(overlay.primaryRgb));
    }
    return colors;
}

function getWaterMaterialParams(
    textureId: number,
    overlayColors: Map<number, WaterRgb>,
): WaterMaterialParams {
    if (textureId === 25) return SWAMP_WATER_MATERIAL;
    if (textureId === 91) return ICE_WATER_MATERIAL;

    const surfaceColor =
        VANILLA_WATER_SURFACE_COLORS.get(textureId) ?? overlayColors.get(textureId);
    if (surfaceColor) {
        return { ...DEFAULT_WATER_MATERIAL, surfaceColor };
    }
    return DEFAULT_WATER_MATERIAL;
}

function buildMaterialTextureData(
    osrsClient: OsrsClient,
    textureIds: number[],
    waterAvailable: boolean,
): { data: Int8Array; width: number } {
    const textureLayerCount = textureIds.length + 1;
    const waterOverlayColors = waterAvailable
        ? collectWaterOverlayColors(osrsClient)
        : new Map<number, WaterRgb>();
    const data = new Int8Array(textureLayerCount * MATERIAL_TEXTURE_ROWS * 4);
    data[3] = 1;

    const textureLoader = osrsClient.textureLoader;
    if (!textureLoader) return { data, width: textureLayerCount };

    for (let i = 0; i < textureIds.length; i++) {
        const id = textureIds[i];
        try {
            const material = textureLoader.getMaterial(id);
            const baseLayer = i + 1;
            const row0 = baseLayer * 4;
            const row1 = (textureLayerCount + baseLayer) * 4;
            const row2 = (textureLayerCount * 2 + baseLayer) * 4;
            const row3 = (textureLayerCount * 3 + baseLayer) * 4;
            const row4 = (textureLayerCount * 4 + baseLayer) * 4;
            const row5 = (textureLayerCount * 5 + baseLayer) * 4;
            const isWater = waterAvailable && KNOWN_WATER_TEXTURE_IDS.has(id);

            data[row0] = material.animU;
            data[row0 + 1] = material.animV;
            data[row0 + 2] = materialByte(material.alphaCutOff * 255);
            data[row0 + 3] = 1;

            data[row1] = material.animSpeed;
            data[row1 + 1] = (isWater ? 1 : 0) | (textureLoader.isAlphaMasked?.(id) ? 2 : 0);

            if (isWater) {
                const water = getWaterMaterialParams(id, waterOverlayColors);
                data[row1 + 2] = (water.hasFoam ? 1 : 0) | (water.useNormalMap2 ? 2 : 0);

                data[row2] = materialByte(water.surfaceColor[0] * 255);
                data[row2 + 1] = materialByte(water.surfaceColor[1] * 255);
                data[row2 + 2] = materialByte(water.surfaceColor[2] * 255);
                data[row2 + 3] = materialByte(water.baseOpacity * 255);

                data[row3] = materialByte(water.depthColor[0] * 255);
                data[row3 + 1] = materialByte(water.depthColor[1] * 255);
                data[row3 + 2] = materialByte(water.depthColor[2] * 255);
                data[row3 + 3] = materialByte(water.fresnelAmount * 255);

                data[row4] = materialByte((water.normalStrength / 0.5) * 255);
                data[row4 + 1] = materialByte(water.specularStrength * 255);
                data[row4 + 2] = materialByte((water.specularGloss / 500) * 255);
                data[row4 + 3] = materialByte((water.duration / 4) * 255);

                data[row5] = materialByte(water.foamColor[0] * 255);
                data[row5 + 1] = materialByte(water.foamColor[1] * 255);
                data[row5 + 2] = materialByte(water.foamColor[2] * 255);
            }
        } catch (e) {
            console.error("Failed loading texture", id, e);
        }
    }

    return { data, width: textureLayerCount };
}

async function loadWaterLayer(src: string): Promise<ImageBitmap> {
    const image = new Image();
    image.src = src;
    await image.decode();

    const canvas = document.createElement("canvas");
    canvas.width = WATER_TEXTURE_SIZE;
    canvas.height = WATER_TEXTURE_SIZE;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Could not create canvas context for water texture upload");
    }
    context.drawImage(image, 0, 0, WATER_TEXTURE_SIZE, WATER_TEXTURE_SIZE);
    return createImageBitmap(canvas);
}

export class WorldResources {
    static async create(
        device: GPUDevice,
        osrsClient: OsrsClient,
        canvasFormat: GPUTextureFormat,
    ): Promise<WorldResources> {
        const sceneData = new Float32Array(SCENE_UNIFORM_FLOATS);
        const sceneUniformBuffer = device.createBuffer({
            label: "webgpu scene uniforms",
            size: SCENE_UNIFORM_BYTES,
            usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
        });
        const sceneLayout = device.createBindGroupLayout({
            label: "webgpu scene uniforms layout",
            entries: [
                {
                    binding: 0,
                    visibility: SHADER_STAGES,
                    buffer: { type: "uniform", minBindingSize: SCENE_UNIFORM_BYTES },
                },
            ],
        });
        const sceneBindGroup = device.createBindGroup({
            layout: sceneLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: sceneUniformBuffer, offset: 0, size: SCENE_UNIFORM_BYTES },
                },
            ],
        });

        const mapUniformsLayout = device.createBindGroupLayout({
            label: "webgpu map uniforms layout",
            entries: [
                {
                    binding: 0,
                    visibility: SHADER_STAGES,
                    buffer: {
                        type: "uniform",
                        hasDynamicOffset: true,
                        minBindingSize: MAP_UNIFORM_MIN_BINDING_SIZE,
                    },
                },
            ],
        });

        const mapTexturesLayout = device.createBindGroupLayout({
            label: "webgpu map textures layout",
            entries: [
                {
                    binding: MAP_TEXTURE_BINDINGS.modelInfo,
                    visibility: GPU_SHADER_STAGE.VERTEX,
                    texture: { sampleType: "uint", viewDimension: "2d" },
                },
                {
                    binding: MAP_TEXTURE_BINDINGS.heightMap,
                    visibility: GPU_SHADER_STAGE.VERTEX,
                    texture: { sampleType: "sint", viewDimension: "2d-array" },
                },
                {
                    binding: MAP_TEXTURE_BINDINGS.waterMask,
                    visibility: SHADER_STAGES,
                    texture: { sampleType: "float", viewDimension: "2d-array" },
                },
                {
                    binding: MAP_TEXTURE_BINDINGS.groundMaterial,
                    visibility: SHADER_STAGES,
                    texture: { sampleType: "uint", viewDimension: "2d-array" },
                },
                { binding: MAP_TEXTURE_BINDINGS.waterColumns, visibility: SHADER_STAGES,
                    texture: { sampleType: "unfilterable-float", viewDimension: "2d" } },
                { binding: MAP_TEXTURE_BINDINGS.terrainShadow, visibility: GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "float", viewDimension: "2d" } },
            ],
        });

        const worldTexturesEntries: GPUBindGroupLayoutEntry[] = [
            {
                binding: WORLD_TEXTURE_BINDINGS.textures,
                visibility: SHADER_STAGES,
                texture: { sampleType: "float", viewDimension: "2d-array" },
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.materials,
                visibility: SHADER_STAGES,
                texture: { sampleType: "uint", viewDimension: "2d" },
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.waterTextures,
                visibility: SHADER_STAGES,
                texture: { sampleType: "float", viewDimension: "2d-array" },
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.heightMap,
                visibility: SHADER_STAGES,
                texture: { sampleType: "sint", viewDimension: "2d-array" },
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.waterMask,
                visibility: SHADER_STAGES,
                texture: { sampleType: "float", viewDimension: "2d-array" },
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.sampler,
                visibility: SHADER_STAGES,
                sampler: { type: "filtering" },
            },
        ];
        const worldTexturesLayout = device.createBindGroupLayout({
            label: "webgpu world textures layout",
            entries: worldTexturesEntries,
        });

        const ownedTextures: GPUTexture[] = [];

        const textureLoader = osrsClient.textureLoader;
        let textureIds: number[] = [];
        if (textureLoader) {
            textureIds = textureLoader
                .getTextureIds()
                .filter((id) => textureLoader.isSd(id))
                .slice(0, MAX_TEXTURES - 1);
        }

        const pixelCount = TEXTURE_SIZE * TEXTURE_SIZE;
        const requestedLayers = textureIds.length + 1;
        const maxLayers = device.limits.maxTextureArrayLayers || requestedLayers;
        const layerCount = Math.max(1, Math.min(requestedLayers, maxLayers));
        if (layerCount < requestedLayers) {
            console.warn(
                `[webgpu] world texture atlas capped at ${layerCount} layers (device limit)`,
            );
        }

        // Mirror initTextureArray: layer 0 is white, textureIds[i] is layer i+1.
        const textureIdIndexMap = new Map<number, number>();
        const loadedTextureIds = new Set<number>();
        for (let i = 0; i < layerCount - 1; i++) {
            textureIdIndexMap.set(textureIds[i], i + 1);
        }

        const textureArray = device.createTexture({
            label: "webgpu world texture atlas",
            size: [TEXTURE_SIZE, TEXTURE_SIZE, layerCount],
            format: "rgba8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        ownedTextures.push(textureArray);

        const whitePixels = new Uint8Array(pixelCount * 4).fill(255);
        for (let layer = 0; layer < layerCount; layer++) {
            device.queue.writeTexture(
                { texture: textureArray, origin: { x: 0, y: 0, z: layer } },
                whitePixels,
                { bytesPerRow: TEXTURE_SIZE * 4, rowsPerImage: TEXTURE_SIZE },
                { width: TEXTURE_SIZE, height: TEXTURE_SIZE, depthOrArrayLayers: 1 },
            );
        }

        let waterAvailable = true;
        let waterTexture: GPUTexture;
        try {
            const bitmaps = await Promise.all(WATER_TEXTURE_ASSETS.map(loadWaterLayer));
            waterTexture = device.createTexture({
                label: "webgpu water atlas",
                size: [WATER_TEXTURE_SIZE, WATER_TEXTURE_SIZE, bitmaps.length],
                format: "rgba8unorm",
                usage:
                    GPU_TEXTURE_USAGE.TEXTURE_BINDING |
                    GPU_TEXTURE_USAGE.COPY_DST |
                    GPU_TEXTURE_USAGE.RENDER_ATTACHMENT,
            });
            bitmaps.forEach((bitmap, layer) => {
                device.queue.copyExternalImageToTexture(
                    { source: bitmap },
                    { texture: waterTexture, origin: { x: 0, y: 0, z: layer } },
                    { width: WATER_TEXTURE_SIZE, height: WATER_TEXTURE_SIZE, depthOrArrayLayers: 1 },
                );
                bitmap.close();
            });
        } catch (error) {
            console.log(
                "[webgpu] Failed to load water textures; water renders with the vanilla texture path",
                error,
            );
            waterAvailable = false;
            waterTexture = device.createTexture({
                label: "webgpu water atlas fallback",
                size: [1, 1, 1],
                format: "rgba8unorm",
                usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
            });
        }
        ownedTextures.push(waterTexture);

        const { data: materialData, width: materialWidth } = buildMaterialTextureData(
            osrsClient,
            textureIds,
            waterAvailable,
        );
        const materialTexture = device.createTexture({
            label: "webgpu material lookup",
            size: [materialWidth, MATERIAL_TEXTURE_ROWS],
            format: "rgba8uint",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        ownedTextures.push(materialTexture);
        device.queue.writeTexture(
            { texture: materialTexture },
            materialData,
            { bytesPerRow: materialWidth * 4, rowsPerImage: MATERIAL_TEXTURE_ROWS },
            { width: materialWidth, height: MATERIAL_TEXTURE_ROWS, depthOrArrayLayers: 1 },
        );

        const heightMapPlaceholder = device.createTexture({
            label: "webgpu global height map placeholder",
            size: [1, 1, 1],
            format: "r16sint",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        ownedTextures.push(heightMapPlaceholder);

        const waterMaskPlaceholder = device.createTexture({
            label: "webgpu global water mask placeholder",
            size: [1, 1, 1],
            format: "rgba8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING | GPU_TEXTURE_USAGE.COPY_DST,
        });
        const emptyWaterColumns = device.createTexture({
            label: "webgpu empty water columns", size: [1, 1], format: "rgba32float",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING,
        });
        const emptyTerrainShadow = device.createTexture({
            label: "webgpu empty terrain shadow", size: [1, 1], format: "r8unorm",
            usage: GPU_TEXTURE_USAGE.TEXTURE_BINDING,
        });
        ownedTextures.push(waterMaskPlaceholder, emptyWaterColumns, emptyTerrainShadow);

        const sampler = device.createSampler({
            addressModeU: "repeat",
            addressModeV: "repeat",
            addressModeW: "repeat",
            magFilter: "linear",
            minFilter: "linear",
        });

        const worldTextureEntries: GPUBindGroupEntry[] = [
            {
                binding: WORLD_TEXTURE_BINDINGS.textures,
                resource: textureArray.createView({ dimension: "2d-array" }),
            },
            { binding: WORLD_TEXTURE_BINDINGS.materials, resource: materialTexture.createView() },
            {
                binding: WORLD_TEXTURE_BINDINGS.waterTextures,
                resource: waterTexture.createView({ dimension: "2d-array" }),
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.heightMap,
                resource: heightMapPlaceholder.createView({ dimension: "2d-array" }),
            },
            {
                binding: WORLD_TEXTURE_BINDINGS.waterMask,
                resource: waterMaskPlaceholder.createView({ dimension: "2d-array" }),
            },
            { binding: WORLD_TEXTURE_BINDINGS.sampler, resource: sampler },
        ];
        const worldTextureBindGroup = device.createBindGroup({
            label: "webgpu world textures",
            layout: worldTexturesLayout,
            entries: worldTextureEntries,
        });

        const extensions = osrsClient.clientPlugins.createWebGPUSceneExtensions({
            device,
            textureIdIndexMap,
        });

        const pipelineLayout = device.createPipelineLayout({
            label: "webgpu main world pipeline layout",
            bindGroupLayouts: [
                sceneLayout,
                worldTexturesLayout,
                mapUniformsLayout,
                mapTexturesLayout,
            ],
        });

        /** `punch`: no colour and no depth test, for SunkenLocs' depth reset (drawn at depth 1). */
        const createMainPipeline = (
            alpha: boolean,
            mode: "base" | "extended" | "depth",
            punch: boolean,
            stride: number,
            extension?: WebGPUSceneExtension,
            extendedPipelineLayout?: GPUPipelineLayout,
        ): GPURenderPipeline => {
            const depth = mode === "depth";
            const ext = mode === "base" ? undefined : extension!.shaders;
            const attributes: GPUVertexAttribute[] = [{ shaderLocation: 0, offset: 0, format: "uint32x3" }];
            if (stride === VertexBuffer.NATIVE_STRIDE) {
                attributes.push(
                    { shaderLocation: 1, offset: VertexBuffer.NATIVE_COLOR_OFFSET, format: "uint32" },
                    { shaderLocation: 2, offset: VertexBuffer.NATIVE_NORMAL_OFFSET, format: "uint32" },
                );
            } else if (stride === VertexBuffer.HD_STRIDE && ext?.world.materialAttribute) {
                attributes.push({ shaderLocation: 1, offset: VertexBuffer.AUTHORED_MATERIAL_OFFSET, format: "uint32" });
            }
            const module = createMainShaderModule(device, {
                alpha,
                ext,
                depth,
                vertexStride: stride,
            });
            return createScenePipeline(device, {
                label: `webgpu main${alpha ? " alpha" : ""}${punch ? " punch" : ""} pipeline${mode === "base" ? "" : ` ${mode}`}${stride === VertexBuffer.STRIDE ? "" : ` stride ${stride}`}`,
                layout: mode === "base" ? pipelineLayout : extendedPipelineLayout!,
                vertex: {
                    module,
                    entryPoint: depth ? MAIN_DEPTH_VERTEX_ENTRY : MAIN_VERTEX_ENTRY,
                    buffers: [
                        {
                            arrayStride: stride,
                            attributes,
                        },
                    ],
                },
                fragment: depth
                    ? { module, entryPoint: DEPTH_FRAGMENT_ENTRY, targets: [] }
                    : {
                          module,
                          entryPoint: MAIN_FRAGMENT_ENTRY,
                          targets: [
                              {
                                  // Extended pipelines write the extension's offscreen HDR
                                  // target when it declares one.
                                  format:
                                      mode === "extended"
                                          ? extension!.sceneColorFormat ?? canvasFormat
                                          : canvasFormat,
                                  writeMask: punch ? 0 : undefined,
                                  blend: alpha && !punch
                                      ? {
                                            color: {
                                                srcFactor: "src-alpha",
                                                dstFactor: "one-minus-src-alpha",
                                                operation: "add",
                                            },
                                            alpha: {
                                                srcFactor: "src-alpha",
                                                dstFactor: "one-minus-src-alpha",
                                                operation: "add",
                                            },
                                        }
                                      : undefined,
                              },
                          ],
                      },
                primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
                depthStencil: {
                    format: depth ? extension!.depthFormat ?? SCENE_DEPTH_FORMAT : SCENE_DEPTH_FORMAT,
                    depthWriteEnabled: depth || punch || !alpha || extension?.transparentWorldDepthWrite !== false,
                    depthCompare: punch ? "always" : "less-equal",
                },
            });
        };

        const mapPipelines = (stride: number, extension?: WebGPUSceneExtension,
            extendedPipelineLayout?: GPUPipelineLayout): MapPipelines => {
            const render = (alpha: boolean, punch = false) => createMainPipeline(
                alpha, extension ? "extended" : "base", punch, stride, extension, extendedPipelineLayout);
            const depth = (alpha: boolean) => createMainPipeline(
                alpha, "depth", false, stride, extension, extendedPipelineLayout);
            return {
                pipelines: [render(false), render(true)],
                punchPipelines: [render(false, true), render(true, true)],
                depthPipelines: extension?.shaders.depth ? [depth(false), depth(true)] : undefined,
            };
        };

        const cacheMapPipelines = (create: (stride: number) => MapPipelines) => {
            const byStride = new Map([[VertexBuffer.STRIDE, create(VertexBuffer.STRIDE)]]);
            return (stride: number): MapPipelines => {
                let pipelines = byStride.get(stride);
                if (!pipelines) {
                    pipelines = create(stride);
                    byStride.set(stride, pipelines);
                }
                return pipelines;
            };
        };

        // Each provider owns its shader layout. Keeping the layouts separate also permits
        // providers to reuse binding and varying numbers without composing their shaders.
        const extensionResources = extensions.map((extension): SceneExtensionResources => {
            const texturesLayout = device.createBindGroupLayout({
                label: "webgpu world textures extended layout",
                entries: [...worldTexturesEntries, ...extension.layoutEntries],
            });
            const extendedGroup = (label: string, entries: GPUBindGroupEntry[]) =>
                device.createBindGroup({ label, layout: texturesLayout, entries: [...worldTextureEntries, ...entries] });
            const extendedPipelineLayout = device.createPipelineLayout({
                label: "webgpu main world extended pipeline layout",
                bindGroupLayouts: [sceneLayout, texturesLayout, mapUniformsLayout, mapTexturesLayout],
            });
            let textureGroup: GPUBindGroup | undefined;
            let depthGroup: GPUBindGroup | undefined;
            const mapPipelinesForStride = cacheMapPipelines(stride => mapPipelines(stride, extension, extendedPipelineLayout));
            return {
                extension,
                texturesLayout,
                get textureBindGroup() {
                    return textureGroup ??= extendedGroup("webgpu world textures extended", extension.bindGroupEntries);
                },
                get depthTextureBindGroup() {
                    if (!extension.shaders.depth) return undefined;
                    return depthGroup ??= extendedGroup("webgpu world textures depth pass", extension.depthBindGroupEntries ?? extension.bindGroupEntries);
                },
                ...mapPipelinesForStride(VertexBuffer.STRIDE),
                mapPipelinesForStride,
                refreshBindings() {
                    if (extension.updateBindings?.()) {
                        textureGroup = undefined;
                        depthGroup = undefined;
                    }
                },
            };
        });

        const world = new WorldResources({
            device,
            canvasFormat,
            sceneData,
            sceneUniformBuffer,
            baseMapPipelines: cacheMapPipelines(mapPipelines),
            extensionResources,
            sceneBindGroup,
            worldTextureBindGroup,
            mapUniformsLayout,
            mapTexturesLayout,
            sceneUniformsLayout: sceneLayout,
            ownedTextures,
            emptyWaterColumns,
            emptyTerrainShadow,
            textureArray,
            textureLayerCount: layerCount,
            textureIdIndexMap,
            loadedTextureIds,
        });
        void osrsClient.workerPool.preloadWorldTextures(textureIds.slice(0, layerCount - 1).filter(id=>id<GEAR_TEXTURE_START), TEXTURE_SIZE)
            .then((textures) => world.uploadMapTextures(textures))
            .catch((error) => {
                if (!world.destroyed) console.warn("World texture preload failed", error);
            });
        return world;
    }

    /** Float array matching the SceneUniforms layout in bindings.ts. */
    readonly sceneData: Float32Array;

    /** Selected per frame by `selectExtension`; map draws always read these fields. */
    opaquePipeline: GPURenderPipeline;
    alphaPipeline: GPURenderPipeline;
    /** The opaque and alpha depth-reset pipelines of SunkenLocs, selected with the others. */
    punchPipelines: [GPURenderPipeline, GPURenderPipeline];
    /** group(1) for map draws: base or extended, chosen by `selectExtension`. */
    mapWorldTextureBindGroup: GPUBindGroup;
    /** A plugin's scene extension, see ./sceneExtension.ts. */
    get extension(): WebGPUSceneExtension | undefined {
        return (this.selectedExtension ?? this.extensionResources[0])?.extension;
    }
    readonly extensionResources: readonly SceneExtensionResources[];
    private selectedExtension?: SceneExtensionResources;
    /** True while the extension's pipelines are selected; actor draws read this. */
    extensionActive = false;
    underwaterActive = false;
    /** The world pass's MSAA sample count this frame (1 or 4), set by `selectExtension`. */
    sampleCount = 1;
    readonly canvasFormat: GPUTextureFormat;
    /** The extension's group(1) layout and bind group; extended actor pipelines use these. */
    get extensionTexturesLayout(): GPUBindGroupLayout | undefined {
        return (this.selectedExtension ?? this.extensionResources[0])?.texturesLayout;
    }
    get extensionTextureBindGroup(): GPUBindGroup | undefined {
        return (this.selectedExtension ?? this.extensionResources[0])?.textureBindGroup;
    }
    /** Depth pipelines (opaque, alpha) and their group(1), when the extension has a depth shader. */
    get depthPipelines(): [GPURenderPipeline, GPURenderPipeline] | undefined {
        return (this.selectedExtension ?? this.extensionResources[0])?.depthPipelines;
    }
    get depthTextureBindGroup(): GPUBindGroup | undefined {
        return this.selectedExtension?.depthTextureBindGroup;
    }
    readonly sceneBindGroup: GPUBindGroup;
    /** Base group(1) bind group, also used by the base actor pipelines. */
    readonly worldTextureBindGroup: GPUBindGroup;
    /** The exact group(0) layout `sceneBindGroup` was created with; reuse it in any pipeline
     *  layout that binds the scene bind group (WebGPU requires layout identity). */
    readonly sceneUniformsLayout: GPUBindGroupLayout;
    /** Layouts for the per-map group(2) uniform and group(3) textures. */
    readonly mapUniformsLayout: GPUBindGroupLayout;
    readonly mapTexturesLayout: GPUBindGroupLayout;
    readonly emptyWaterColumns: GPUTexture;
    readonly emptyTerrainShadow: GPUTexture;
    /** Texture ids already present in the atlas (preloaded or streamed). */
    readonly loadedTextureIds: Set<number>;

    private readonly device: GPUDevice;
    private readonly sceneUniformBuffer: GPUBuffer;
    private readonly basePipelines: [GPURenderPipeline, GPURenderPipeline];
    private readonly basePunchPipelines: [GPURenderPipeline, GPURenderPipeline];
    private readonly baseMapPipelines: (stride: number) => MapPipelines;
    private readonly ownedTextures: GPUTexture[];
    private readonly textureArray: GPUTexture;
    private readonly textureLayerCount: number;
    private readonly textureIdIndexMap: Map<number, number>;
    private destroyed = false;

    private constructor(parts: {
        device: GPUDevice;
        canvasFormat: GPUTextureFormat;
        sceneData: Float32Array;
        sceneUniformBuffer: GPUBuffer;
        baseMapPipelines: (stride: number) => MapPipelines;
        extensionResources: SceneExtensionResources[];
        sceneBindGroup: GPUBindGroup;
        worldTextureBindGroup: GPUBindGroup;
        mapUniformsLayout: GPUBindGroupLayout;
        mapTexturesLayout: GPUBindGroupLayout;
        sceneUniformsLayout: GPUBindGroupLayout;
        ownedTextures: GPUTexture[];
        emptyWaterColumns: GPUTexture;
        emptyTerrainShadow: GPUTexture;
        textureArray: GPUTexture;
        textureLayerCount: number;
        textureIdIndexMap: Map<number, number>;
        loadedTextureIds: Set<number>;
    }) {
        this.device = parts.device;
        this.canvasFormat = parts.canvasFormat;
        this.sceneData = parts.sceneData;
        this.sceneUniformBuffer = parts.sceneUniformBuffer;
        this.baseMapPipelines = parts.baseMapPipelines;
        const basePipelines = this.baseMapPipelines(VertexBuffer.STRIDE);
        this.basePipelines = basePipelines.pipelines;
        this.basePunchPipelines = basePipelines.punchPipelines;
        this.punchPipelines = this.basePunchPipelines;
        [this.opaquePipeline, this.alphaPipeline] = this.basePipelines;
        this.extensionResources = parts.extensionResources;
        this.sceneBindGroup = parts.sceneBindGroup;
        this.worldTextureBindGroup = parts.worldTextureBindGroup;
        this.mapWorldTextureBindGroup = parts.worldTextureBindGroup;
        this.mapUniformsLayout = parts.mapUniformsLayout;
        this.mapTexturesLayout = parts.mapTexturesLayout;
        this.sceneUniformsLayout = parts.sceneUniformsLayout;
        this.ownedTextures = parts.ownedTextures;
        this.emptyWaterColumns = parts.emptyWaterColumns;
        this.emptyTerrainShadow = parts.emptyTerrainShadow;
        this.textureArray = parts.textureArray;
        this.textureLayerCount = parts.textureLayerCount;
        this.textureIdIndexMap = parts.textureIdIndexMap;
        this.loadedTextureIds = parts.loadedTextureIds;
    }

    /**
     * Port of updateTextureArray: upload per-map texture pixels the worker sent along with
     * SdMapData into their atlas layer, skipping ids already present.
     */
    uploadMapTextures(textures: Map<number, Int32Array>): void {
        if (this.destroyed || !textures || textures.size === 0) return;
        for (const [id, pixels] of textures) {
            if (this.loadedTextureIds.has(id)) continue;
            const layer = this.textureIdIndexMap.get(id) ?? 0;
            if (layer <= 0 || layer >= this.textureLayerCount) continue;
            this.device.queue.writeTexture(
                { texture: this.textureArray, origin: { x: 0, y: 0, z: layer } },
                new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
                { bytesPerRow: TEXTURE_SIZE * 4, rowsPerImage: TEXTURE_SIZE },
                { width: TEXTURE_SIZE, height: TEXTURE_SIZE, depthOrArrayLayers: 1 },
            );
            this.loadedTextureIds.add(id);
        }
    }

    flushSceneUniforms(): void {
        if (this.destroyed) return;
        this.device.queue.writeBuffer(this.sceneUniformBuffer, 0, this.sceneData);
    }

    /**
     * Selects one provider before the frame's map/actor draws. With no override, the first
     * active provider wins; false selects the base renderer for diagnostic draws.
     */
    selectExtension(active?: boolean, sampleCount: number = 1): void {
        const selected = active === false ? undefined
            : this.extensionResources.find(resource => resource.extension.isActive())
                ?? (active === true ? this.extensionResources[0] : undefined);
        selected?.refreshBindings();
        this.selectedExtension = selected;
        this.extensionActive = !!selected;
        this.underwaterActive = !!selected?.extension.underwaterEnabled?.();
        this.sampleCount = sampleCount;
        const [opaque, alpha] = selected?.pipelines ?? this.basePipelines;
        this.opaquePipeline = withSampleCount(opaque, sampleCount);
        this.alphaPipeline = withSampleCount(alpha, sampleCount);
        const [opaquePunch, alphaPunch] = selected?.punchPipelines ?? this.basePunchPipelines;
        this.punchPipelines = [withSampleCount(opaquePunch, sampleCount), withSampleCount(alphaPunch, sampleCount)];
        this.mapWorldTextureBindGroup = selected?.textureBindGroup ?? this.worldTextureBindGroup;
    }

    /** Resident map batches can retain their previous format while new geometry loads. */
    mapPipeline(stride: number, alpha: boolean, depth = false, punch = false): GPURenderPipeline | undefined {
        const index = alpha ? 1 : 0;
        if (depth) return this.selectedExtension?.mapPipelinesForStride(stride).depthPipelines?.[index];
        if (stride === VertexBuffer.STRIDE) {
            return punch ? this.punchPipelines[index] : alpha ? this.alphaPipeline : this.opaquePipeline;
        }
        const pipelines = this.selectedExtension?.mapPipelinesForStride(stride) ?? this.baseMapPipelines(stride);
        return withSampleCount((punch ? pipelines.punchPipelines : pipelines.pipelines)[index], this.sampleCount);
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.sceneUniformBuffer.destroy();
        for (const resource of this.extensionResources) resource.extension.dispose();
        for (const texture of this.ownedTextures) {
            texture.destroy();
        }
        this.ownedTextures.length = 0;
    }
}
