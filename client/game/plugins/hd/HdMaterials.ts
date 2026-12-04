import PicoGL, { type App, type Texture } from "picogl";
import type { HdInfernalCape, HdTextureResolution } from "./HdConfig";
import { HD_AUTHORED_MATERIALS, HD_AUTHORED_MATERIAL_VARIANTS, HD_MATERIALS, HD_GROUND_MATERIALS, HD_DETAIL_TEXTURES, HD_DISPLACEMENT_MAPS, HD_SEASONAL_MODEL_MATERIALS, type HdMaterial } from "./HdMaterialData";
import {
    HD_AUTHORED_BASE_COLOR, HD_AUTHORED_CACHE_LAYER_SHIFT, HD_AUTHORED_FORCE,
    HD_AUTHORED_LOOKUP_OFFSET, HD_AUTHORED_METADATA_ONLY, HD_AUTHORED_NONE, HD_AUTHORED_STOCK_UV, HD_MATERIAL_ALPHA_CUTOUT,
} from "./HdAuthoredMaterialLayout";
import type { HdSeason } from "./HdSeasons";
import { WATER_CAUSTICS_ASSET } from "../../../render/render/constants";
import legacyInfernalCape from "./textures/legacy_infernal_cape.jpg";

export const HD_TEXTURE_SIZE = 256;
export const HD_DETAIL_TEXTURE_SIZE = 512;
const allAuthoredMaterials = [...HD_AUTHORED_MATERIALS, ...HD_AUTHORED_MATERIAL_VARIANTS.map(([, , material]) => material)];
export const HD_LOOKUP_WIDTH = HD_AUTHORED_LOOKUP_OFFSET + 1 + Math.max(0, ...allAuthoredMaterials.map(material => material.id));
export const HD_LOOKUP_ROWS = 3;
export function resolveHdTextureSize(resolution: HdTextureResolution, deviceLimit = HD_TEXTURE_SIZE): number {
    return resolution === "RES_128" || deviceLimit < HD_TEXTURE_SIZE ? 128 : HD_TEXTURE_SIZE;
}
export const HD_TEXTURE_FILES = [...new Set([
    ...[...HD_MATERIALS, ...HD_GROUND_MATERIALS, ...HD_SEASONAL_MODEL_MATERIALS.map(([, , material]) => material), ...allAuthoredMaterials]
        .flatMap((m: HdMaterial) => [m.file, m.normal, m.displacementMap?.file]).filter((file): file is string => !!file),
    ...Array.from(HD_DISPLACEMENT_MAPS.values(), map => map.file),
    legacyInfernalCape,
    WATER_CAUSTICS_ASSET,
])];
// Detail textures use their own small 512px array in both backends.
const files = HD_TEXTURE_FILES.filter(file => !HD_DETAIL_TEXTURES.includes(file));

function foliageFiles(base: readonly HdMaterial[],
    variants: ReadonlyArray<readonly [HdSeason, boolean, HdMaterial]>): string[] {
    const seasonal = variants.filter(([, foliage, material]) => foliage || material.seasonalFoliage)
        .map(([, , material]) => material);
    const slots = new Set(seasonal.map(material => material.id));
    return [...seasonal, ...base.filter(material => material.seasonalFoliage || slots.has(material.id))]
        .flatMap(material => [material.file, material.normal, material.displacementMap?.file])
        .filter((file): file is string => !!file);
}

const foliageTextures = new Set([
    ...foliageFiles(HD_MATERIALS, HD_SEASONAL_MODEL_MATERIALS),
    ...foliageFiles(HD_AUTHORED_MATERIALS, HD_AUTHORED_MATERIAL_VARIANTS),
]);

export function resolveHdModelMaterial(material: HdMaterial, cape: HdInfernalCape): HdMaterial | undefined {
    if (material.id !== 59 || cape === "HD") return material;
    return cape === "LEGACY" ? { ...material, file: legacyInfernalCape } : undefined;
}

const modelMaterialIds = [...new Set([
    ...HD_MATERIALS.map(m => m.id),
    ...HD_SEASONAL_MODEL_MATERIALS.map(([, , m]) => m.id),
    ...allAuthoredMaterials.flatMap(m => m.stockTextureId === undefined ? [] : [m.stockTextureId]),
])];

export function hdMaterialMappingKey(layers: ReadonlyMap<number, number>, cape: HdInfernalCape, season: HdSeason, foliage: boolean): string {
    return `${cape}:${season}:${foliage}:${modelMaterialIds.map(id => layers.get(id) ?? 0).join(",")}`;
}

export function resolveHdModelMaterials(cape: HdInfernalCape, season: HdSeason, foliage: boolean): Iterable<HdMaterial> {
    const selected = new Map<number, HdMaterial>();
    for (const material of HD_MATERIALS) {
        const resolved = resolveHdModelMaterial(material, cape);
        if (resolved) selected.set(resolved.id, resolved);
    }
    for (const [when, needsFoliage, material] of HD_SEASONAL_MODEL_MATERIALS) {
        if (when === season && (!needsFoliage || foliage)) selected.set(material.id, material);
    }
    return selected.values();
}

export function hdMaterialFlags(material: HdMaterial): number {
    return (material.unlit ? 1 : 0) | (material.worldUv ? 2 : 0) | (material.seasonalFoliage ? 8 : 0)
        | (material.file && foliageTextures.has(material.file) ? HD_MATERIAL_ALPHA_CUTOUT : 0);
}

export function fillHdMaterialLookup(
    data: Float32Array,
    layers: ReadonlyMap<number, number>,
    readyLayer: (file: string | null) => number,
    cape: HdInfernalCape,
    season: HdSeason,
    foliage: boolean,
): void {
    data.fill(0);
    for (let column = 0; column < HD_LOOKUP_WIDTH; column++) data[(HD_LOOKUP_WIDTH + column) * 4 + 3] = 1;
    const write = (material: HdMaterial, column: number, extraFlags = 0) => {
        data.set(material.params, column * 4);
        data.set([
            readyLayer(material.file), hdMaterialFlags(material) | extraFlags,
            readyLayer(material.normal), material.brightness,
        ], (HD_LOOKUP_WIDTH + column) * 4);
        const displacement = column > HD_AUTHORED_LOOKUP_OFFSET ? material.displacementMap
            : material.file ? HD_DISPLACEMENT_MAPS.get(material.file) : undefined;
        const properties = (HD_LOOKUP_WIDTH * 2 + column) * 4;
        if (displacement) data.set([readyLayer(displacement.file), displacement.scale], properties);
        if (material.worldProjection) data.set(material.worldProjection, properties + 2);
    };
    for (const material of resolveHdModelMaterials(cape, season, foliage)) {
        const layer = layers.get(material.id);
        // Layer zero is shared by untextured faces and capacity fallbacks.
        if (layer !== undefined && layer > 0 && layer < 1024) write(material, layer);
    }
    for (const material of HD_GROUND_MATERIALS) write(material, 1024 + material.id);
    const authored = new Map(HD_AUTHORED_MATERIALS.map(material => [material.id, material]));
    for (const [when, needsFoliage, material] of HD_AUTHORED_MATERIAL_VARIANTS) {
        if (when === season && (!needsFoliage || foliage)) authored.set(material.id, material);
    }
    for (const material of authored.values()) {
        const stockLayer = material.stockTextureId === undefined ? 0 : layers.get(material.stockTextureId) ?? 0;
        const metadataOnly = !material.file && material.stockTextureId === undefined && !material.stockUvOnly && !material.suppressTexture;
        const flags = ((stockLayer > 0 && stockLayer < 1024 ? stockLayer : 0) << HD_AUTHORED_CACHE_LAYER_SHIFT)
            | (material.alwaysApply ? HD_AUTHORED_FORCE : 0)
            | (material.suppressTexture ? HD_AUTHORED_NONE : 0)
            | (material.overrideBaseColor ? HD_AUTHORED_BASE_COLOR : 0)
            | (material.stockUvOnly ? HD_AUTHORED_STOCK_UV : 0)
            | (metadataOnly ? HD_AUTHORED_METADATA_ONLY : 0);
        write(material, HD_AUTHORED_LOOKUP_OFFSET + material.id, flags);
    }
}

export function hdAuthoredImageReady(lookup: Float32Array, slot: number, modelTextures: boolean): boolean {
    const metadata = (HD_LOOKUP_WIDTH + HD_AUTHORED_LOOKUP_OFFSET + slot) * 4;
    return !!lookup[metadata] && (modelTextures || (lookup[metadata + 1] & HD_AUTHORED_FORCE) !== 0);
}

/** Upload each mip from the source image so only the new atlas layer changes. */
export function uploadHdTextureMips(
    file: string,
    image: HTMLImageElement,
    size: number,
    upload: (pixels: Uint8ClampedArray<ArrayBuffer>, width: number, mip: number) => void,
): boolean {
    const canvas = document.createElement("canvas");
    // GPU-backed canvas reads here made subsequent HUD composites slow after resizing.
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return false;
    // RLHD reflects the source PNG horizontally before matching it to cache model UVs.
    const flip = foliageTextures.has(file);
    try {
        for (let mip = 0; size > 0; mip++, size >>= 1) {
            canvas.width = canvas.height = size;
            context.imageSmoothingQuality = "high";
            if (flip) context.setTransform(-1, 0, 0, 1, size, 0);
            context.drawImage(image, 0, 0, size, size);
            upload(context.getImageData(0, 0, size, size).data, size, mip);
        }
        return true;
    } catch (error) {
        console.warn("117 HD: texture unavailable", error);
        return false;
    }
}

export class HdMaterials {
    readonly lookup: Texture;
    textures: Texture;
    readonly detailTextures: Texture;
    private readonly lookupData = new Float32Array(HD_LOOKUP_WIDTH * HD_LOOKUP_ROWS * 4);
    private textureSize: number;
    private readonly loaded = new Map<string, HTMLImageElement>();
    private started = false;
    private disposed = false;
    private dirty = true;
    private mapping = "";
    private filteringLevel = 8;
    private readonly anisotropy: EXT_texture_filter_anisotropic | null;
    private readonly maxAnisotropy: number;

    authoredAlphaReady(slot: number, modelTextures: boolean): boolean {
        return hdAuthoredImageReady(this.lookupData, slot, modelTextures);
    }

    get sceneCausticsLayer(): number {
        return this.loaded.has(WATER_CAUSTICS_ASSET) ? files.indexOf(WATER_CAUSTICS_ASSET) + 1 : 0;
    }

    constructor(private readonly app: App, resolution: HdTextureResolution = "RES_256") {
        this.anisotropy = app.gl.getExtension("EXT_texture_filter_anisotropic");
        this.maxAnisotropy = this.anisotropy ? app.gl.getParameter(this.anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;
        this.lookup = app.createTexture2D(HD_LOOKUP_WIDTH, HD_LOOKUP_ROWS, {
            internalFormat: PicoGL.RGBA32F, type: PicoGL.FLOAT,
            minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
        });
        this.textureSize = this.resolveSize(resolution);
        this.textures = this.createAtlas(this.textureSize, files.length + 1);
        this.detailTextures = this.createAtlas(HD_DETAIL_TEXTURE_SIZE, HD_DETAIL_TEXTURES.length + 1);
    }

    update(layers: Map<number, number>, filteringLevel: number, cape: HdInfernalCape, season: HdSeason = "SUMMER", foliage = true,
        resolution: HdTextureResolution = "RES_256"): void {
        this.resizeMainAtlas(resolution);
        this.updateFiltering(filteringLevel);
        if (!this.started) {
            this.started = true;
            [...files, ...HD_DETAIL_TEXTURES].forEach(file => {
                const image = new Image();
                image.onload = () => {
                    if (this.disposed || !this.uploadFile(file, image)) return;
                    this.loaded.set(file, image);
                    this.dirty = true;
                };
                image.onerror = () => { console.warn("117 HD: texture unavailable", file); };
                image.src = file;
            });
        }
        const mapping = hdMaterialMappingKey(layers, cape, season, foliage);
        if (!this.dirty && this.mapping === mapping) return;
        // Negative layers select the small 512px array; zero is the fallback.
        const readyLayer = (file: string | null) => {
            if (!file || !this.loaded.has(file)) return 0;
            const detail = HD_DETAIL_TEXTURES.indexOf(file);
            return detail >= 0 ? -(detail + 1) : files.indexOf(file) + 1;
        };
        fillHdMaterialLookup(this.lookupData, layers, readyLayer, cape, season, foliage);
        this.lookup.data(this.lookupData);
        this.mapping = mapping;
        this.dirty = false;
    }

    private resolveSize(resolution: HdTextureResolution): number {
        const gl = this.app.gl;
        return resolveHdTextureSize(resolution, gl.getParameter(gl.MAX_TEXTURE_SIZE) ?? HD_TEXTURE_SIZE);
    }

    private createAtlas(size: number, depth: number): Texture {
        // An empty mip list allocates storage without uploading the entire array.
        const texture = this.app.createTextureArray([], size, size, depth, {
            minFilter: PicoGL.LINEAR_MIPMAP_LINEAR, magFilter: PicoGL.LINEAR,
            wrapS: PicoGL.REPEAT, wrapT: PicoGL.REPEAT,
            maxAnisotropy: Math.max(1, this.filteringLevel),
        });
        if (!this.filteringLevel) this.applyFiltering(texture, 0);
        const white = new Uint8Array(size * size * 4).fill(255);
        texture.bind(0);
        for (let mip = 0, width = size; width > 0; mip++, width >>= 1) {
            this.uploadPixels(white, width, mip, 0);
        }
        return texture;
    }

    private resizeMainAtlas(resolution: HdTextureResolution): void {
        const size = this.resolveSize(resolution);
        if (this.textureSize === size) return;
        const previous = this.textures;
        this.textureSize = size;
        this.textures = this.createAtlas(size, files.length + 1);
        for (const [file, image] of this.loaded) {
            if (!HD_DETAIL_TEXTURES.includes(file) && !this.uploadFile(file, image)) this.loaded.delete(file);
        }
        previous.delete();
        this.dirty = true;
    }

    private uploadFile(file: string, image: HTMLImageElement): boolean {
        const detail = HD_DETAIL_TEXTURES.indexOf(file);
        const texture = detail >= 0 ? this.detailTextures : this.textures;
        const layer = (detail >= 0 ? detail : files.indexOf(file)) + 1;
        texture.bind(0);
        return uploadHdTextureMips(file, image, texture.width,
            (pixels, width, mip) => this.uploadPixels(pixels, width, mip, layer));
    }

    private uploadPixels(pixels: Uint8Array | Uint8ClampedArray, width: number, mip: number, layer: number): void {
        const gl = this.app.gl as WebGL2RenderingContext;
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, mip, 0, 0, layer, width, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }

    private updateFiltering(level: number): void {
        if (level === this.filteringLevel) return;
        this.filteringLevel = level;
        this.applyFiltering(this.textures, level);
        this.applyFiltering(this.detailTextures, level);
    }

    private applyFiltering(texture: Texture, level: number): void {
        const gl = this.app.gl as WebGL2RenderingContext;
        const previous = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY) as WebGLTexture | null;
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture.texture);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, level > 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, level > 0 ? gl.LINEAR : gl.NEAREST);
        if (this.anisotropy) {
            gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
                Math.max(1, Math.min(level, this.maxAnisotropy)));
        }
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, previous);
    }

    dispose(): void {
        this.disposed = true;
        this.loaded.clear();
        this.lookup.delete();
        this.textures.delete();
        this.detailTextures.delete();
    }
}
