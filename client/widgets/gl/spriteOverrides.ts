/**
 * RuneLite's SpriteManager.addSpriteOverrides: images a plugin draws in place of a sprite id,
 * typically a negative id the cache doesn't have (Bank Tags' tab backgrounds are -201 to -205).
 * A graphic widget whose spriteId has an override draws the image as it would draw the sprite.
 */
interface SpriteOverrideOptions {
    frame?: number;
    preserveMask?: boolean;
    healthBarPadding?: number;
}

interface LoadedSpriteOverride {
    canvas: HTMLCanvasElement;
    version: number;
    preserveMask?: boolean;
    healthBarPadding?: number;
}

type SpriteKey = number | string;
type Override = Omit<Partial<LoadedSpriteOverride>, "version"> & {
    url: string;
    version: number;
    active: boolean;
    previous?: Override;
};

const overrides = new Map<SpriteKey, Override>();
const spriteKey = (id: number, frame = 0): SpriteKey => frame === 0 ? id : `${id}:${frame}`;
const listeners = new Set<() => void>();
let nextVersion = 1;
let revision = 0;

/** Shared by the WebGL and WebGPU HUD compositor to invalidate retained UI frames. */
export function spriteOverrideRevision(): number { return revision; }

export function hasSpriteOverride(id: number): boolean {
    return overrides.get(id)?.canvas !== undefined;
}

/** The loaded image for `id`, and a version that changes when it does (for texture keys). */
export function getSpriteOverride(id: number, frame?: number): LoadedSpriteOverride | undefined {
    const o = overrides.get(spriteKey(id, frame));
    return o?.canvas ? { canvas: o.canvas, version: o.version, preserveMask: o.preserveMask,
        healthBarPadding: o.healthBarPadding } : undefined;
}

/** Calls `listener` whenever an override image finishes loading or is removed. */
export function onSpriteOverridesChanged(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function addSpriteOverride(id: number, url: string): void {
    if (overrides.get(id)?.url === url) return;
    loadOverride(id, { url, version: nextVersion++, active: true });
}

/** Temporary plugin skin. Removing a hidden layer must not restore it later. */
export function pushSpriteOverride(id: number, url: string, options?: SpriteOverrideOptions): () => void {
    const key = spriteKey(id, options?.frame);
    const entry: Override = { url, version: nextVersion++, active: true, previous: overrides.get(key),
        preserveMask: options?.preserveMask, healthBarPadding: options?.healthBarPadding };
    loadOverride(key, entry);
    return () => {
        if (!entry.active) return;
        entry.active = false;
        if (overrides.get(key) !== entry) return;
        let previous = entry.previous;
        while (previous && !previous.active) previous = previous.previous;
        if (previous) overrides.set(key, previous);
        else overrides.delete(key);
        notify();
    };
}

function loadOverride(id: SpriteKey, entry: Override): void {
    overrides.set(id, entry);
    if (typeof Image === "undefined" || typeof document === "undefined") return;
    const image = new Image();
    image.onload = () => {
        if (!entry.active) return;
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext("2d")?.drawImage(image, 0, 0);
        entry.canvas = canvas;
        if (overrides.get(id) === entry) notify();
    };
    image.onerror = () => console.warn(`[sprites] couldn't load the override for sprite ${id}: ${entry.url}`);
    image.src = entry.url;
}

export function removeSpriteOverride(id: number): void {
    if (overrides.delete(id)) notify();
}

function notify(): void {
    revision++;
    for (const listener of listeners) listener();
}


interface OverlaySpriteTexture<T> {
    texture: T;
    width: number;
    height: number;
    version: number;
    healthBarPadding?: number;
}

/** GPU overlay textures are rebuilt lazily when a sprite layer changes. */
export class SpriteOverrideTextures<T> {
    private readonly entries = new Map<SpriteKey, OverlaySpriteTexture<T>>();

    constructor(
        private readonly upload: (pixels: Uint8Array, width: number, height: number) => T,
        private readonly release: (texture: T) => void,
    ) {}

    get(id: number | undefined, frame = 0): OverlaySpriteTexture<T> | undefined {
        if (id === undefined || id < 0) return undefined;
        const key = spriteKey(id, frame);
        const sprite = getSpriteOverride(id, frame);
        const cached = this.entries.get(key);
        if (cached) {
            if (cached.version === sprite?.version) return cached;
            this.entries.delete(key);
            this.release(cached.texture);
        }
        if (!sprite) return undefined;
        const { width, height } = sprite.canvas;
        try {
            const image = sprite.canvas.getContext("2d")?.getImageData(0, 0, width, height);
            if (!image) return undefined;
            const pixels = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
            const texture = this.upload(pixels, width, height);
            const entry = { texture, width, height, version: sprite.version, healthBarPadding: sprite.healthBarPadding };
            this.entries.set(key, entry);
            return entry;
        } catch {
            // A cross-origin or unavailable image falls back to the cache sprite.
            return undefined;
        }
    }

    clear(): void {
        for (const entry of this.entries.values()) this.release(entry.texture);
        this.entries.clear();
    }
}
