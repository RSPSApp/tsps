import type { CacheIndex } from "../../rs/cache/CacheIndex";
import { IndexedSprite } from "../../rs/sprite/IndexedSprite";
import { SpriteLoader } from "../../rs/sprite/SpriteLoader";
import { SpritePixels } from "../../rs/sprite/SpritePixels";
import type { GLRenderer } from "./renderer";
import { getSpriteOverride, hasSpriteOverride } from "./spriteOverrides";
import { getDefinitionArchiveKey } from "../../custom/archives/ArchivedDefinitionStore";
import { getVisualAssetRevision } from "../../common/cache/VisualAssetRevision";
import { getPaletteRevision } from "../../rs/util/ColorUtil";
import { CustomItemRegistry } from "../../custom/items/CustomItemRegistry";
import { CustomModelRegistry } from "../../custom/items/CustomModelRegistry";
import { requestServerSprite } from "../../custom/sprites/ServerSprites";
import { getCustomModIconCanvas } from "../../common/gamemode/GamemodeContentStore";

type Texture = { tex: WebGLTexture; w: number; h: number };

export interface SpriteMaskData {
    texture: Texture;
    width: number;
    height: number;
    xStarts: Int32Array;
    xWidths: Int32Array;
    contains(x: number, y: number): boolean;
}

function resolveSpriteAlpha(sprite: IndexedSprite): Uint8Array | undefined {
    let alpha = sprite.alpha;
    if (alpha) {
        let anyNonZero = false;
        for (let i = 0; i < alpha.length; i++) {
            if (alpha[i] !== 0) {
                anyNonZero = true;
                break;
            }
        }
        if (!anyNonZero) alpha = undefined;
    }
    return alpha;
}

export function spriteToCanvas(sprite: IndexedSprite): HTMLCanvasElement {
    try {
        sprite.normalize();
    } catch {}
    const w = sprite.width || sprite.subWidth;
    const h = sprite.height || sprite.subHeight;
    const cw = Math.max(1, w);
    const ch = Math.max(1, h);
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", {
        willReadFrequently: true as any,
    }) as CanvasRenderingContext2D;
    const img = ctx.createImageData(cw, ch);
    const pal = sprite.palette;
    const px = sprite.pixels;
    const alpha = resolveSpriteAlpha(sprite);
    const sw = sprite.subWidth;
    const sh = sprite.subHeight;
    const ox = sprite.xOffset | 0;
    const oy = sprite.yOffset | 0;
    for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
            const si = x + y * sw;
            const idx = px[si] & 0xff;
            // Palette index 0 is always transparent (no color to render)
            if (idx === 0) continue;
            const dx = x + ox;
            const dy = y + oy;
            if (dx < 0 || dy < 0 || dx >= cw || dy >= ch) continue;
            const di = (dx + dy * cw) * 4;
            const rgb = pal[idx];
            img.data[di] = (rgb >> 16) & 0xff;
            img.data[di + 1] = (rgb >> 8) & 0xff;
            img.data[di + 2] = rgb & 0xff;
            // Use per-pixel alpha if present, otherwise fully opaque
            img.data[di + 3] = alpha ? alpha[si] : 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
}

function createCanvasFromPixels(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext("2d", {
        willReadFrequently: true as any,
    }) as CanvasRenderingContext2D;
    const imageData = ctx.createImageData(canvas.width, canvas.height);
    imageData.data.set(pixels);
    ctx.putImageData(imageData, 0, 0);
    return canvas;
}

function indexedSpriteToSpritePixels(sprite: IndexedSprite): SpritePixels {
    const pixelCount = Math.max(0, (sprite.subWidth | 0) * (sprite.subHeight | 0));
    const pixels = new Int32Array(pixelCount);
    const palette = sprite.palette;
    const indexedPixels = sprite.pixels;
    const alpha = resolveSpriteAlpha(sprite);
    for (let i = 0; i < pixelCount; i++) {
        const paletteIndex = indexedPixels[i] & 0xff;
        if (paletteIndex === 0) continue;
        const a = alpha ? alpha[i] & 0xff : 0xff;
        if (a === 0) continue;
        pixels[i] = ((a & 0xff) << 24) | (palette[paletteIndex] & 0xffffff);
    }
    const result = new SpritePixels();
    result.pixels = pixels;
    result.subWidth = Math.max(1, sprite.subWidth | 0);
    result.subHeight = Math.max(1, sprite.subHeight | 0);
    result.xOffset = sprite.xOffset | 0;
    result.yOffset = sprite.yOffset | 0;
    result.width = Math.max(1, sprite.width | 0);
    result.height = Math.max(1, sprite.height | 0);
    return result;
}

function widgetSpriteToCanvas(
    sprite: IndexedSprite,
    flipH: boolean,
    flipV: boolean,
    borderType: number,
    shadowColor: number,
): HTMLCanvasElement {
    const transformed = indexedSpriteToSpritePixels(sprite);
    if (flipV) transformed.flipVertically();
    if (flipH) transformed.flipHorizontally();
    if ((borderType | 0) > 0) transformed.pad(borderType | 0);
    if ((borderType | 0) >= 1) transformed.outline(0x000001);
    if ((borderType | 0) >= 2) transformed.outline(0xffffff);
    if ((shadowColor | 0) !== 0) transformed.shadow(shadowColor | 0);

    const normalized = transformed.copyNormalized();
    const width = Math.max(1, normalized.subWidth | 0);
    const height = Math.max(1, normalized.subHeight | 0);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < normalized.pixels.length; i++) {
        const pixel = normalized.pixels[i] | 0;
        if (pixel === 0) continue;
        const dstIndex = i * 4;
        data[dstIndex] = (pixel >>> 16) & 0xff;
        data[dstIndex + 1] = (pixel >>> 8) & 0xff;
        data[dstIndex + 2] = pixel & 0xff;
        const alpha = (pixel >>> 24) & 0xff;
        data[dstIndex + 3] = alpha !== 0 ? alpha : 0xff;
    }

    return createCanvasFromPixels(data, width, height);
}

function buildSpriteMask(texture: Texture, canvas: HTMLCanvasElement): SpriteMaskData {
    const width = Math.max(1, canvas.width | 0);
    const height = Math.max(1, canvas.height | 0);
    const ctx = canvas.getContext("2d", {
        willReadFrequently: true as any,
    }) as CanvasRenderingContext2D | null;
    const data = ctx?.getImageData(0, 0, width, height).data;
    const xStarts = new Int32Array(height);
    const xWidths = new Int32Array(height);

    for (let y = 0; y < height; y++) {
        let start = 0;
        let end = width;
        if (data) {
            for (let x = 0; x < width; x++) {
                if (data[(x + y * width) * 4 + 3] === 0) {
                    start = x;
                    break;
                }
            }
            for (let x = width - 1; x >= start; x--) {
                if (data[(x + y * width) * 4 + 3] === 0) {
                    end = x + 1;
                    break;
                }
            }
        }
        xStarts[y] = start;
        xWidths[y] = end - start;
    }

    return {
        texture,
        width,
        height,
        xStarts,
        xWidths,
        contains(x: number, y: number): boolean {
            const yy = y | 0;
            if (yy < 0 || yy >= xStarts.length) return false;
            const start = xStarts[yy] | 0;
            return (x | 0) >= start && (x | 0) <= start + (xWidths[yy] | 0);
        },
    };
}

// Item icons are keyed by quantity, so bank, shop and inventory stacks make a new one for
// every count they show. Keep the most recently drawn ones (36x32 each, ~9 MB at the cap).
const ITEM_ICON_TEXTURE_MAX = 2048;

export class TextureCache {
    private readonly spriteOverrideKeys = new Map<number, string>();
    private readonly frameOverrideKeys = new Map<string, string>();
    private readonly spriteOverrideMasks = new Map<number, { version: number; mask: SpriteMaskData }>();
    private glr: GLRenderer;
    /** Item icon texture keys, least recently drawn first. */
    private itemIconKeys = new Set<string>();
    private itemContentKey = "";
    private spriteIndex: CacheIndex;
    private itemIconCanvas?: (
        itemId: number,
        qty?: number,
        outline?: number,
        shadow?: number,
        quantityMode?: number,
        width?: number,
        height?: number,
    ) => HTMLCanvasElement | undefined;

    constructor(
        glr: GLRenderer,
        spriteIndex: CacheIndex,
        itemIconCanvas?: (
            id: number,
            qty?: number,
            outline?: number,
            shadow?: number,
            quantityMode?: number,
        ) => HTMLCanvasElement | undefined,
    ) {
        this.glr = glr;
        this.spriteIndex = spriteIndex;
        this.itemIconCanvas = itemIconCanvas;
    }

    getCacheStats(): {
        glTextures: number;
        spriteCanvas: number;
        urlImages: number;
        urlPending: number;
    } {
        const spriteCanvasCache = (this as any).__spriteCanvasCache as
            | Map<string, HTMLCanvasElement>
            | undefined;
        return {
            glTextures: this.glr.textures.size,
            spriteCanvas: spriteCanvasCache?.size ?? 0,
            urlImages: this.loadedImages.size,
            urlPending: this.pendingUrlLoads.size,
        };
    }

    getSpriteById(id: number) {
        const override = getSpriteOverride(id);
        const overrideKey = override ? `spro:${id}:${override.version}` : undefined;
        const previousKey = this.spriteOverrideKeys.get(id);
        if (previousKey && previousKey !== overrideKey) {
            this.glr.deleteTexture(previousKey);
            this.spriteOverrideKeys.delete(id);
            this.spriteOverrideMasks.delete(id);
        }
        if (override) {
            const key = overrideKey!;
            this.spriteOverrideKeys.set(id, key);
            return this.glr.getTexture(key) ?? this.glr.createTextureFromCanvas(key, override.canvas);
        }
        const key = `spr:${id}`;
        const cached = this.glr.getTexture(key);
        if (cached) return cached;
        try {
            const spr = SpriteLoader.loadIntoIndexedSprite(this.spriteIndex, id);
            if (spr) return this.glr.createTextureFromCanvas(key, spriteToCanvas(spr));
        } catch {
            // Not in the cache.
        }
        // The world's own sprites come from the server; it draws as an override once loaded.
        requestServerSprite(id);
        return undefined;
    }

    getWidgetSpriteById(
        id: number,
        options?: {
            borderType?: number;
            shadowColor?: number;
            flipH?: boolean;
            flipV?: boolean;
        },
    ) {
        const borderType = options?.borderType ?? 0;
        const shadowColor = options?.shadowColor ?? 0;
        const flipH = options?.flipH === true;
        const flipV = options?.flipV === true;
        // A plugin's image is drawn as it is.
        if ((borderType === 0 && shadowColor === 0 && !flipH && !flipV) || hasSpriteOverride(id)) {
            return this.getSpriteById(id);
        }

        const key = `wspr:${id}:${borderType | 0}:${shadowColor | 0}:${flipH ? 1 : 0}:${
            flipV ? 1 : 0
        }`;
        const cached = this.glr.getTexture(key);
        if (cached) return cached;
        try {
            const sprite = SpriteLoader.loadIntoIndexedSprite(this.spriteIndex, id);
            if (!sprite) return undefined;
            const canvas = widgetSpriteToCanvas(
                sprite,
                flipH,
                flipV,
                borderType | 0,
                shadowColor | 0,
            );
            return this.glr.createTextureFromCanvas(key, canvas);
        } catch {
            return undefined;
        }
    }

    getWidgetSpriteMaskById(
        id: number,
        options?: {
            borderType?: number;
            shadowColor?: number;
            flipH?: boolean;
            flipV?: boolean;
        },
    ): SpriteMaskData | undefined {
        const override = getSpriteOverride(id);
        if (override && !override.preserveMask) {
            const cached = this.spriteOverrideMasks.get(id);
            if (cached?.version === override.version) return cached.mask;
            const texture = this.getSpriteById(id);
            if (texture) try {
                const mask = buildSpriteMask(texture, override.canvas);
                this.spriteOverrideMasks.set(id, { version: override.version, mask });
                return mask;
            } catch {
                // Cross-origin plugin images can be displayed but cannot be read as masks.
            }
        }
        if (this.spriteOverrideMasks.has(id)) this.getSpriteById(id);
        const borderType = options?.borderType ?? 0;
        const shadowColor = options?.shadowColor ?? 0;
        const flipH = options?.flipH === true;
        const flipV = options?.flipV === true;
        const key = `wmask:${id}:${borderType | 0}:${shadowColor | 0}:${flipH ? 1 : 0}:${
            flipV ? 1 : 0
        }`;
        let maskCache = (this as any).__spriteMaskCache as Map<string, SpriteMaskData> | undefined;
        const cached = maskCache?.get(key);
        if (cached) return cached;

        try {
            const sprite = SpriteLoader.loadIntoIndexedSprite(this.spriteIndex, id);
            if (!sprite) return undefined;
            const canvas =
                borderType === 0 && shadowColor === 0 && !flipH && !flipV
                    ? spriteToCanvas(sprite)
                    : widgetSpriteToCanvas(sprite, flipH, flipV, borderType | 0, shadowColor | 0);
            const textureKey =
                borderType === 0 && shadowColor === 0 && !flipH && !flipV
                    ? `spr:${id}`
                    : `wspr:${id}:${borderType | 0}:${shadowColor | 0}:${
                          flipH ? 1 : 0
                      }:${flipV ? 1 : 0}`;
            const texture = this.glr.createTextureFromCanvas(textureKey, canvas);
            const mask = buildSpriteMask(texture, canvas);
            if (!maskCache) {
                maskCache = new Map<string, SpriteMaskData>();
                (this as any).__spriteMaskCache = maskCache;
            }
            maskCache.set(key, mask);
            return mask;
        } catch {
            return undefined;
        }
    }

    getSpriteByArchiveFrame(archiveId: number, frameIndex: number) {
        const archive = archiveId | 0;
        const frame = frameIndex | 0;
        const key = `sprf:${archive}:${frame}`;
        const override = getSpriteOverride(archive, frame);
        const overrideKey = override ? `${key}:override:${override.version}` : undefined;
        const previousKey = this.frameOverrideKeys.get(key);
        if (previousKey && previousKey !== overrideKey) {
            this.glr.deleteTexture(previousKey);
            this.frameOverrideKeys.delete(key);
        }
        if (override && overrideKey) {
            this.frameOverrideKeys.set(key, overrideKey);
            return this.glr.getTexture(overrideKey) ?? this.glr.createTextureFromCanvas(overrideKey, override.canvas);
        }
        const cached = this.glr.getTexture(key);
        if (cached) return cached;
        try {
            const sprites = SpriteLoader.loadIntoIndexedSprites(this.spriteIndex, archive);
            const spr = sprites?.[frame];
            if (!spr) return undefined;
            const can = spriteToCanvas(spr);
            return this.glr.createTextureFromCanvas(key, can);
        } catch {
            return undefined;
        }
    }

    getByNameToken(token: string) {
        const key = `tok:${token}`;
        const cached = this.glr.getTexture(key);
        if (cached) return cached;
        try {
            let archiveId = (this.spriteIndex as any).getArchiveId?.(token);
            let frameIndex: number | null = null;

            if (typeof archiveId !== "number" || archiveId < 0) {
                const commaIdx = token.lastIndexOf(",");
                if (commaIdx > -1 && commaIdx < token.length - 1) {
                    const candidate = token.slice(commaIdx + 1);
                    if (/^\d+$/.test(candidate)) {
                        const archiveToken = token.slice(0, commaIdx);
                        const fallbackId = (this.spriteIndex as any).getArchiveId?.(archiveToken);
                        if (typeof fallbackId === "number" && fallbackId >= 0) {
                            archiveId = fallbackId;
                            frameIndex = Number(candidate);
                        }
                    }
                }
            }

            if (typeof archiveId !== "number" || archiveId < 0) return undefined;

            if (frameIndex != null) {
                const sprites = SpriteLoader.loadIntoIndexedSprites(this.spriteIndex, archiveId);
                const sprite = sprites?.[frameIndex] ?? sprites?.[0];
                if (!sprite) return undefined;
                return this.glr.createTextureFromCanvas(key, spriteToCanvas(sprite));
            }

            const spr = SpriteLoader.loadIntoIndexedSprite(this.spriteIndex, archiveId);
            if (!spr) return undefined;
            return this.glr.createTextureFromCanvas(key, spriteToCanvas(spr));
        } catch {
            return undefined;
        }
    }

    /**
     * Load a sprite by its archive/sprite ID (used for minimap icons).
     * Delegates to getSpriteById so custom server sprites (>= 30000) and overrides work too.
     * @param spriteId The sprite archive ID
     */
    getBySpriteId(spriteId: number) {
        return this.getSpriteById(spriteId);
    }

    public getItemIconById(
        itemId: number,
        quantity: number = 1,
        outline: number = 0,
        shadow: number = 0,
        quantityMode: number = 2,
        width: number = 36,
        height: number = 32,
    ) {
        // key matches UserComparator7.getItemSprite var6 packing.
        const contentKey = `${CustomItemRegistry.revision}:${CustomModelRegistry.revision}:${getDefinitionArchiveKey()}:${getVisualAssetRevision()}:${getPaletteRevision()}`;
        if (contentKey !== this.itemContentKey) {
            for (const key of this.itemIconKeys) this.glr.deleteTexture(key);
            this.itemIconKeys.clear();
            this.itemContentKey = contentKey;
        }
        let mode = quantityMode | 0;
        const qty = quantity | 0;
        // A component larger than the 36x32 icon gets a sprite drawn at its own size, with no
        // stack number; smaller ones use the standard icon.
        const spriteW = Math.max(36, width | 0);
        const spriteH = Math.max(32, height | 0);
        const sized = spriteW !== 36 || spriteH !== 32;
        if (sized || qty === -1) mode = 0;
        else if (mode === 2 && qty !== 1) mode = 1;

        const key = `item:${itemId | 0}:${qty}:${outline | 0}:${shadow | 0}:${mode}${sized ? `:${spriteW}x${spriteH}` : ""}`;
        const cached = this.glr.getTexture(key);
        if (cached) {
            this.touchItemIcon(key);
            return cached;
        }
        try {
            if (this.itemIconCanvas) {
                const can = sized
                    ? this.itemIconCanvas(itemId, qty, outline | 0, shadow | 0, mode, spriteW, spriteH)
                    : this.itemIconCanvas(itemId, qty, outline | 0, shadow | 0, mode);
                if (can) {
                    const tex = this.glr.createTextureFromCanvas(key, can);
                    this.touchItemIcon(key);
                    return tex;
                }
            }
        } catch {}
        try {
            const tokOrder = [
                `obj_icons,${itemId}`,
                `inv,${itemId}`,
                `obj,${itemId}`,
                `item,${itemId}`,
            ];
            for (const tok of tokOrder) {
                const t = this.getByNameToken(tok);
                if (t) return t;
            }
        } catch {}
        return undefined;
    }

    private touchItemIcon(key: string): void {
        const keys = this.itemIconKeys;
        keys.delete(key);
        keys.add(key);
        if (keys.size <= ITEM_ICON_TEXTURE_MAX) return;
        // Icons are drawn right after lookup and never held, so the oldest can go.
        const oldest = keys.values().next().value as string;
        keys.delete(oldest);
        this.glr.deleteTexture(oldest);
    }

    /**
     * MINIMAP: Get a sprite frame as an HTMLCanvasElement for canvas compositing.
     * Used by minimap to draw sprites like mapdots and mapmarker on the minimap canvas.
     * @param archiveName The sprite archive name (e.g., "mapdots", "mapmarker")
     * @param frameIndex The frame index within the sprite archive
     * @returns HTMLCanvasElement if loaded, undefined otherwise
     */
    getSpriteCanvas(archiveName: string, frameIndex: number = 0): HTMLCanvasElement | undefined {
        if (archiveName === "mod_icons") {
            const custom = getCustomModIconCanvas(frameIndex);
            if (custom) return custom;
        }
        const key = `sprcan:${archiveName}:${frameIndex}`;
        // Check cache
        const cached = (this as any).__spriteCanvasCache?.get(key);
        if (cached) return cached;

        try {
            const archiveId = (this.spriteIndex as any).getArchiveId?.(archiveName);
            if (typeof archiveId !== "number" || archiveId < 0) return undefined;

            const sprites = SpriteLoader.loadIntoIndexedSprites(this.spriteIndex, archiveId);
            const sprite = sprites?.[frameIndex];
            if (!sprite) return undefined;

            const canvas = spriteToCanvas(sprite);

            // Cache the canvas
            if (!(this as any).__spriteCanvasCache) {
                (this as any).__spriteCanvasCache = new Map<string, HTMLCanvasElement>();
            }
            (this as any).__spriteCanvasCache.set(key, canvas);

            return canvas;
        } catch {
            return undefined;
        }
    }

    /**
     * MINIMAP: Pending URL texture loads to avoid duplicate requests.
     * Key: url, Value: Promise that resolves when loaded
     */
    private pendingUrlLoads: Map<string, Promise<void>> = new Map();
    private urlLoadVersions: Map<string, number> = new Map();

    /**
     * MINIMAP: Cache of loaded images by URL for canvas compositing.
     * Key: url, Value: HTMLImageElement
     */
    private loadedImages: Map<string, HTMLImageElement> = new Map();

    /**
     * MINIMAP: Load a texture from a URL (used for generated minimap tiles).
     * Returns immediately if cached, otherwise starts async load.
     * @param url The URL to load the image from
     * @returns The cached texture if available, undefined if still loading
     */
    getTextureFromUrl(url: string) {
        const key = `url:${url}`;
        const cached = this.glr.getTexture(key);
        if (cached) return cached;

        // Don't start duplicate loads
        if (this.pendingUrlLoads.has(url)) return undefined;

        // Start async load
        const version = this.urlLoadVersions.get(url) ?? 0;
        const loadPromise = this.loadTextureFromUrl(url, key, version);
        this.pendingUrlLoads.set(url, loadPromise);
        loadPromise.finally(() => this.pendingUrlLoads.delete(url));

        return undefined;
    }

    getTextureFromRgbaPixels(
        key: string,
        pixels: Uint8Array | Uint8ClampedArray,
        width: number,
        height: number,
    ) {
        const cached = this.glr.getTexture(key);
        if (cached) return cached;
        return this.glr.createTextureFromRgbaPixels(key, pixels, width, height);
    }

    getTextureByKey(key: string) {
        return this.glr.getTexture(key);
    }

    evictTextureKey(key: string): void {
        this.glr.deleteTexture(key);
    }

    evictUrl(url: string): void {
        this.loadedImages.delete(url);
        this.pendingUrlLoads.delete(url);
        this.urlLoadVersions.set(url, (this.urlLoadVersions.get(url) ?? 0) + 1);
        this.glr.deleteTexture(`url:${url}`);
    }

    /**
     * MINIMAP: Get the loaded HTMLImageElement for a URL.
     * Used by minimap renderer to composite tiles on canvas.
     * @param url The URL of the image
     * @returns The HTMLImageElement if loaded, undefined otherwise
     */
    getLoadedImage(url: string): HTMLImageElement | undefined {
        return this.loadedImages.get(url);
    }

    /**
     * MINIMAP: Async helper to load texture from URL.
     */
    private async loadTextureFromUrl(url: string, key: string, version: number): Promise<void> {
        try {
            const img = new Image();
            img.crossOrigin = "anonymous";

            await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error(`Failed to load: ${url}`));
                img.src = url;
            });

            if ((this.urlLoadVersions.get(url) ?? 0) !== version) {
                return;
            }

            // Store the image for canvas compositing
            this.loadedImages.set(url, img);

            // Create canvas from image for WebGL texture
            const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.drawImage(img, 0, 0);

            // Create texture
            this.glr.createTextureFromCanvas(key, canvas);
        } catch {
            // Silently fail - texture just won't be available
        }
    }
}
