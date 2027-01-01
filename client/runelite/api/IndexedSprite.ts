/** RuneLite's IndexedSprite: a picture as numbers into a list of colours. The client keeps its chat icons as these. */
export interface IndexedSprite {
    /** Row by row, each an index into the palette. 0 is transparent. */
    getPixels(): Uint8Array;
    setPixels(pixels: Uint8Array): void;
    /** As 0xRRGGBB. The first one is not used. */
    getPalette(): Int32Array;
    setPalette(palette: Int32Array): void;
    /** Where the picture is within its original size. */
    getOffsetX(): number;
    setOffsetX(offsetX: number): void;
    getOffsetY(): number;
    setOffsetY(offsetY: number): void;
    /** Of the picture itself. */
    getWidth(): number;
    setWidth(width: number): void;
    getHeight(): number;
    setHeight(height: number): void;
    /** With the empty edge around it: the room it takes in a text. */
    getOriginalWidth(): number;
    setOriginalWidth(originalWidth: number): void;
    getOriginalHeight(): number;
    setOriginalHeight(originalHeight: number): void;
}
