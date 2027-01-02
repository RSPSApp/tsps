/*
 * Copyright (c) 2018, Jordan Atwood <jordan.atwood423@gmail.com>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import type { Client } from "@runelite/api/Client";
import type { SpritePixels } from "@runelite/api/SpritePixels";
import type { IndexedSprite } from "@runelite/api/IndexedSprite";
import type { Color } from "@runelite/awt/Color";
import { SpritePixelsImpl } from "../../impl/SpritePixelsImpl";
import { asyncBufferedImage, newImage, pendingImage, type BufferedImage } from "./AsyncBufferedImage";

/**
 * Makes an image from another. From one that is still loading it gives an image that fills in later,
 * so a plugin can load, resize and recolour in one go, as in Java.
 */
function derive(image: BufferedImage, width: number, height: number, make: (source: BufferedImage) => BufferedImage): BufferedImage {
    const pending = pendingImage(image);
    if (!pending) return make(image);
    const result = asyncBufferedImage(width, height);
    pending.onLoaded(() => {
        const made = make(image);
        result.width = made.width;
        result.height = made.height;
        context(result).drawImage(made, 0, 0);
        result.loaded();
    });
    return result;
}

function context(image: BufferedImage): CanvasRenderingContext2D {
    const context = image.getContext("2d");
    if (!context) throw new Error("Canvas2D is not available");
    return context;
}

/** A copy with each pixel's [r, g, b, a] changed in place. */
function mapPixels(image: BufferedImage, change: (rgba: Uint8ClampedArray, at: number) => void): BufferedImage {
    return derive(image, image.width, image.height, (source) => {
        const { width, height } = source;
        const out = newImage(width, height);
        if (!width || !height) return out;
        const pixels = context(source).getImageData(0, 0, width, height);
        for (let at = 0; at < pixels.data.length; at += 4) change(pixels.data, at);
        context(out).putImageData(pixels, 0, 0);
        return out;
    });
}

function drawn(image: BufferedImage, width: number, height: number, draw: (to: CanvasRenderingContext2D, source: BufferedImage) => void): BufferedImage {
    return derive(image, width || image.width, height || image.height, (source) => {
        const out = newImage(width || source.width, height || source.height);
        draw(context(out), source);
        return out;
    });
}

/** The image tinted: the colour is laid over it, by the colour's alpha. */
function recolorImage(image: BufferedImage, color: Color): BufferedImage {
    const alpha = color.getAlpha() / 255, over = [color.getRed(), color.getGreen(), color.getBlue()];
    return mapPixels(image, (rgba, at) => {
        for (let i = 0; i < 3; i++) rgba[at + i] = rgba[at + i] * (1 - alpha) + over[i] * alpha;
    });
}

/** Brighter, or darker for a negative offset (-255 to 255). */
function luminanceOffset(image: BufferedImage, offset: number): BufferedImage {
    return mapPixels(image, (rgba, at) => {
        for (let i = 0; i < 3; i++) rgba[at + i] += offset;
    });
}

function luminanceScale(image: BufferedImage, percentage: number): BufferedImage {
    return mapPixels(image, (rgba, at) => {
        for (let i = 0; i < 3; i++) rgba[at + i] = Math.trunc(rgba[at + i] * percentage);
    });
}

/**
 * Less transparent, or more for a negative offset. Java has two of these: the int one adds (-255 to
 * 255) and the float one multiplies. That one is `alphaScale` here.
 */
function alphaOffset(image: BufferedImage, offset: number): BufferedImage {
    return mapPixels(image, (rgba, at) => {
        rgba[at + 3] += offset;
    });
}

/** Java's `alphaOffset(image, float)`. */
function alphaScale(image: BufferedImage, percentage: number): BufferedImage {
    return mapPixels(image, (rgba, at) => {
        rgba[at + 3] = Math.trunc(rgba[at + 3] * percentage);
    });
}

/** Pale grey, as Swing shows something disabled. */
function grayscaleImage(image: BufferedImage): BufferedImage {
    return mapPixels(image, (rgba, at) => {
        const gray = Math.trunc((0.3 * rgba[at] + 0.59 * rgba[at + 1] + 0.11 * rgba[at + 2]) / 3);
        rgba.fill(255 - Math.trunc(((255 - gray) * 50) / 100), at, at + 3);
    });
}

/** With `preserveAspectRatio` the longer side gets its new length, and the other follows. */
function resizeImage(image: BufferedImage, newWidth: number, newHeight: number, preserveAspectRatio = false): BufferedImage {
    return derive(image, newWidth, newHeight, (source) => {
        let width = newWidth, height = newHeight;
        if (preserveAspectRatio && source.width > source.height) height = Math.max(1, Math.trunc((source.height * newWidth) / source.width));
        else if (preserveAspectRatio) width = Math.max(1, Math.trunc((source.width * newHeight) / source.height));
        const out = newImage(width, height), to = context(out);
        // Enlarged pixels stay sharp.
        to.imageSmoothingEnabled = width < source.width || height < source.height;
        to.imageSmoothingQuality = "high";
        to.drawImage(source, 0, 0, width, height);
        return out;
    });
}

/** The image as it is, in the middle of a canvas of another size. */
function resizeCanvas(image: BufferedImage, newWidth: number, newHeight: number): BufferedImage {
    const half = (size: number) => Math.trunc(size / 2);
    return drawn(image, newWidth, newHeight, (to, source) => to.drawImage(source, half(newWidth) - half(source.width), half(newHeight) - half(source.height)));
}

/** Turned about its middle, clockwise in radians. It keeps its size, so corners can fall outside. */
function rotateImage(image: BufferedImage, theta: number): BufferedImage {
    return drawn(image, 0, 0, (to, source) => {
        to.translate(source.width / 2, source.height / 2);
        to.rotate(theta);
        to.drawImage(source, -source.width / 2, -source.height / 2);
    });
}

function flipImage(image: BufferedImage, horizontal: boolean, vertical: boolean): BufferedImage {
    return drawn(image, 0, 0, (to, source) => {
        to.translate(horizontal ? source.width : 0, vertical ? source.height : 0);
        to.scale(horizontal ? -1 : 1, vertical ? -1 : 1);
        to.drawImage(source, 0, 0);
    });
}

/** Every pixel that isn't fully transparent gets the colour. */
function fillImage(image: BufferedImage, color: Color): BufferedImage {
    const fill = [color.getRed(), color.getGreen(), color.getBlue(), color.getAlpha()];
    return mapPixels(image, (rgba, at) => {
        if (rgba[at + 3] !== 0) rgba.set(fill, at);
    });
}

/** The image with a line of one pixel around what is drawn in it. */
function outlineImage(image: BufferedImage, color: Color, outlineCorners = false): BufferedImage {
    return drawn(image, 0, 0, (to, source) => {
        const filled = fillImage(source, color);
        for (let x = -1; x <= 1; x++) {
            for (let y = -1; y <= 1; y++) {
                if ((x === 0 && y === 0) || (!outlineCorners && Math.abs(x) + Math.abs(y) !== 1)) continue;
                to.drawImage(filled, x, y);
            }
        }
        to.drawImage(source, 0, 0);
    });
}

/**
 * An image from its URL: what a plugin gets from `import icon from "./icon.png"`. It is 1x1 and empty
 * until it has loaded, and may be drawn or passed to the functions above before that.
 */
function loadImageResource(url: string): BufferedImage {
    const image = asyncBufferedImage(1, 1);
    const source = new Image();
    // Without this an image from another origin can be drawn but not recoloured.
    source.crossOrigin = "anonymous";
    source.onload = () => {
        image.width = source.naturalWidth;
        image.height = source.naturalHeight;
        context(image).drawImage(source, 0, 0);
        image.loaded();
    };
    source.onerror = () => console.warn(`[ImageUtil] Failed to load ${url}`);
    source.src = url;
    return image;
}

/** The image as one of the game's sprites, for `client.getSpriteOverrides()`. It may still be loading. */
function getImageSpritePixels(image: BufferedImage, _client?: Client): SpritePixels {
    return new SpritePixelsImpl(image);
}

/**
 * The image as a chat icon, for `client.setModIcons()`. It may still be loading. A pixel is there or not:
 * one that is partly transparent is left out. At most 255 colours.
 */
function getImageIndexedSprite(image: BufferedImage, client: Pick<Client, "createIndexedSprite">): IndexedSprite {
    const sprite = client.createIndexedSprite();
    const fill = () => {
        const { width, height } = image;
        const pixels = new Uint8Array(width * height), palette = [0], places = new Map<number, number>();
        const rgba = width && height ? context(image).getImageData(0, 0, width, height).data : [];
        for (let i = 0, at = 0; i < pixels.length; i++, at += 4) {
            if (rgba[at + 3] !== 255) continue;
            const rgb = (rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2];
            if (!places.has(rgb)) places.set(rgb, palette.push(rgb) - 1);
            pixels[i] = places.get(rgb)!;
        }
        if (palette.length > 256) throw new Error(`The image has ${palette.length - 1} different colors, more than the 255 a sprite can have.`);
        sprite.setWidth(width);
        sprite.setHeight(height);
        sprite.setOriginalWidth(width);
        sprite.setOriginalHeight(height);
        sprite.setPalette(Int32Array.from(palette));
        sprite.setPixels(pixels);
    };
    fill();
    pendingImage(image)?.onLoaded(fill);
    return sprite;
}

/** An `<img>` or other picture as an image to draw or change. One that is an image already stays itself. */
function bufferedImageFromImage(image: HTMLImageElement | ImageBitmap | BufferedImage): BufferedImage {
    if (typeof HTMLCanvasElement !== "undefined" && image instanceof HTMLCanvasElement) return image;
    const [width, height] = "naturalWidth" in image ? [image.naturalWidth, image.naturalHeight] : [image.width, image.height];
    const out = newImage(width, height);
    if (width && height) context(out).drawImage(image, 0, 0);
    return out;
}

/** RuneLite's ImageUtil. The functions that change an image give a new one and leave the one they were given. */
export const ImageUtil = {
    bufferedImageFromImage,
    recolorImage,
    luminanceOffset,
    luminanceScale,
    alphaOffset,
    alphaScale,
    grayscaleImage,
    resizeImage,
    resizeCanvas,
    rotateImage,
    flipImage,
    fillImage,
    outlineImage,
    loadImageResource,
    getImageSpritePixels,
    getImageIndexedSprite,
};
