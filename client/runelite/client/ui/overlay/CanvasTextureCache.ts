import { imageId } from "@runelite/awt/Graphics2D";

/** The renderer calls the cache uses; `T` is the renderer's texture handle. */
export interface TextureSource<T> {
    getTexture(key: string): T | undefined;
    createTextureFromCanvas(key: string, canvas: HTMLCanvasElement): T;
    deleteTexture(key: string): boolean;
}

/**
 * GL textures for canvases that overlays and world map points draw, one per canvas, bounded:
 * past the limit the least recently created is deleted. A canvas is treated as immutable once
 * drawn: redraw it into a new canvas to change what shows, or call `imageChanged`.
 */
export class CanvasTextureCache {
    private readonly keys = new WeakMap<HTMLCanvasElement, string>();
    private readonly order: string[] = [];

    constructor(private readonly limit = 256) {}

    texture<T>(glr: TextureSource<T>, canvas: HTMLCanvasElement): T {
        const key = `rl-canvas:${imageId(canvas)}`, last = this.keys.get(canvas);
        if (key === last && this.order.includes(key)) {
            // The renderer may have dropped it (a context loss); make it again under the same key.
            return glr.getTexture(key) ?? glr.createTextureFromCanvas(key, canvas);
        }
        if (last !== undefined && last !== key && this.order.includes(last)) {
            this.order.splice(this.order.indexOf(last), 1);
            glr.deleteTexture(last);
        }
        this.keys.set(canvas, key);
        this.order.push(key);
        while (this.order.length > this.limit) glr.deleteTexture(this.order.shift()!);
        return glr.createTextureFromCanvas(key, canvas);
    }

    /** Deletes every texture this cache made. */
    clear(glr: TextureSource<unknown>): void {
        for (const key of this.order) glr.deleteTexture(key);
        this.order.length = 0;
    }
}
