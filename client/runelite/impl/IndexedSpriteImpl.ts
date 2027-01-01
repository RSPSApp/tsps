import type { IndexedSprite } from "@runelite/api/IndexedSprite";
import { IndexedSprite as EngineSprite } from "../../rs/sprite/IndexedSprite";
import { spriteToCanvas } from "../../widgets/gl/texture-cache";

const EMPTY = { pixels: new Uint8Array(), palette: new Int32Array(1), xOffset: 0, yOffset: 0, subWidth: 0, subHeight: 0, width: 0, height: 0 };

export class IndexedSpriteImpl implements IndexedSprite {
    /** Called after a change: a picture can load after its sprite is in use. */
    onChange?: () => void;
    private canvas?: HTMLCanvasElement;

    constructor(private readonly sprite: EngineSprite = Object.assign(new EngineSprite(), EMPTY)) {}

    /** With its edge, as the game draws it, or null for an empty one. The same canvas until it changes: renderers keep a texture by it. */
    toCanvas(): HTMLCanvasElement | null {
        if (!this.sprite.width || !this.sprite.height) return null;
        // A copy, as drawing a sprite adds its edge to it.
        return this.canvas ??= spriteToCanvas(Object.assign(new EngineSprite(), this.sprite));
    }

    private set(values: Partial<EngineSprite>): void {
        Object.assign(this.sprite, values);
        this.canvas = undefined;
        this.onChange?.();
    }

    getPixels(): Uint8Array {
        return this.sprite.pixels;
    }

    setPixels(value: Uint8Array): void {
        this.set({ pixels: value });
    }

    getPalette(): Int32Array {
        return this.sprite.palette;
    }

    setPalette(value: Int32Array): void {
        this.set({ palette: value });
    }

    getOffsetX(): number {
        return this.sprite.xOffset;
    }

    setOffsetX(value: number): void {
        this.set({ xOffset: value });
    }

    getOffsetY(): number {
        return this.sprite.yOffset;
    }

    setOffsetY(value: number): void {
        this.set({ yOffset: value });
    }

    getWidth(): number {
        return this.sprite.subWidth;
    }

    setWidth(value: number): void {
        this.set({ subWidth: value });
    }

    getHeight(): number {
        return this.sprite.subHeight;
    }

    setHeight(value: number): void {
        this.set({ subHeight: value });
    }

    getOriginalWidth(): number {
        return this.sprite.width;
    }

    setOriginalWidth(value: number): void {
        this.set({ width: value });
    }

    getOriginalHeight(): number {
        return this.sprite.height;
    }

    setOriginalHeight(value: number): void {
        this.set({ height: value });
    }
}
