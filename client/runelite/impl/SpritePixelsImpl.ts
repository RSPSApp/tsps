import type { SpritePixels } from "@runelite/api/SpritePixels";
import { type BufferedImage, newImage } from "@runelite/client/util/AsyncBufferedImage";
import { IndexedSprite } from "../../rs/sprite/IndexedSprite";
import { spriteToCanvas } from "../../widgets/gl/texture-cache";

/** A picture as RuneLite's SpritePixels. Without an edge it is as big as its image, also one that loads later. */
export class SpritePixelsImpl implements SpritePixels {
    constructor(private readonly image: BufferedImage, private readonly edge?: { x: number; y: number; width: number; height: number }) {}

    static of(sprite: IndexedSprite): SpritePixelsImpl {
        const { subWidth, subHeight, xOffset, yOffset, width, height } = sprite;
        const trimmed = Object.assign(new IndexedSprite(), sprite, { width: subWidth, height: subHeight, xOffset: 0, yOffset: 0 });
        return new SpritePixelsImpl(spriteToCanvas(trimmed), { x: xOffset, y: yOffset, width, height });
    }

    getWidth(): number {
        return this.image.width;
    }

    getHeight(): number {
        return this.image.height;
    }

    getMaxWidth(): number {
        return this.edge?.width ?? this.image.width;
    }

    getMaxHeight(): number {
        return this.edge?.height ?? this.image.height;
    }

    getOffsetX(): number {
        return this.edge?.x ?? 0;
    }

    getOffsetY(): number {
        return this.edge?.y ?? 0;
    }

    getPixels(): Int32Array {
        const { width, height } = this.image;
        const pixels = new Int32Array(width * height);
        const rgba = width && height ? this.image.getContext("2d")?.getImageData(0, 0, width, height).data : undefined;
        if (!rgba) return pixels;
        for (let i = 0, at = 0; i < pixels.length; i++, at += 4) {
            if (rgba[at + 3]) pixels[i] = (rgba[at + 3] << 24) | (rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2];
        }
        return pixels;
    }

    toBufferedImage(): BufferedImage {
        return this.image;
    }

    /** With its edge, as the game draws it. */
    drawn(): BufferedImage {
        if (!this.edge) return this.image;
        const out = newImage(this.edge.width, this.edge.height);
        out.getContext("2d")?.drawImage(this.image, this.edge.x, this.edge.y);
        return out;
    }
}
