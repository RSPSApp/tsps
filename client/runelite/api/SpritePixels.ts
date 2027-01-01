import type { BufferedImage } from "@runelite/client/util/AsyncBufferedImage";

/** RuneLite's SpritePixels: one of the game's pictures, or a plugin's in its place. */
export interface SpritePixels {
    /** Of the picture itself, without the empty edge the game leaves around it. */
    getWidth(): number;
    getHeight(): number;
    /** With that edge. */
    getMaxWidth(): number;
    getMaxHeight(): number;
    /** Where the picture is within it. */
    getOffsetX(): number;
    getOffsetY(): number;
    /** A copy, as 0xAARRGGBB. 0 is transparent. */
    getPixels(): Int32Array;
    /** Without the edge. Don't draw into it. */
    toBufferedImage(): BufferedImage;
}
