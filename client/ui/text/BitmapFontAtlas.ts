import { BitmapFont } from "../../rs/font/BitmapFont";
import type { GLRenderer } from "../../widgets/gl/renderer";

export type AtlasTexture = ReturnType<GLRenderer["createTextureFromCanvas"]>;

export interface GlyphAtlasEntry {
    ch: number;
    u0: number;
    v0: number;
    u1: number;
    v1: number;
    w: number;
    h: number;
    lb: number;
    tb: number;
    adv: number;
    drawable: boolean;
}

export interface BitmapFontAtlas {
    texture: AtlasTexture;
    glyphs: GlyphAtlasEntry[];
    ascent: number;
    maxAscent: number;
    maxDescent: number;
    font: BitmapFont;
}

const MAX_ATLAS_ROW_WIDTH = 512;
const fontIds = new WeakMap<BitmapFont, number>();
const atlasCache = new WeakMap<GLRenderer, WeakMap<BitmapFont, BitmapFontAtlas>>();
let nextFontId = 1;

// The atlas cache is weak, but GLRenderer.textures holds each atlas texture under a
// per-font key. Free it when its font is collected, or every discarded BitmapFont
// leaks a GL texture (#559).
const atlasTextures =
    typeof FinalizationRegistry === "function"
        ? new FinalizationRegistry<{ glr: WeakRef<GLRenderer>; key: string }>(({ glr, key }) => {
              glr.deref()?.deleteTexture(key);
          })
        : undefined;

function getFontId(font: BitmapFont): number {
    let id = fontIds.get(font);
    if (id === undefined) {
        id = nextFontId++;
        fontIds.set(font, id);
    }
    return id;
}

export function getBitmapFontAtlas(glr: GLRenderer, font: BitmapFont): BitmapFontAtlas {
    let rendererCache = atlasCache.get(glr);
    if (!rendererCache) {
        rendererCache = new WeakMap<BitmapFont, BitmapFontAtlas>();
        atlasCache.set(glr, rendererCache);
    }

    const cached = rendererCache.get(font);
    if (cached) {
        return cached;
    }

    const glyphs: GlyphAtlasEntry[] = new Array(256);
    let penX = 1;
    let penY = 1;
    let rowHeight = 0;
    let atlasWidth = 2;
    let atlasHeight = 2;

    for (let ch = 0; ch < 256; ch++) {
        const w = font.widths[ch] | 0;
        const h = font.heights[ch] | 0;
        const drawable = !!font.glyphPixels[ch] && w > 0 && h > 0;

        if (!drawable) {
            glyphs[ch] = {
                ch,
                u0: 0,
                v0: 0,
                u1: 0,
                v1: 0,
                w,
                h,
                lb: font.leftBearings[ch] | 0,
                tb: font.topBearings[ch] | 0,
                adv: font.advances[ch] | 0 || w,
                drawable: false,
            };
            continue;
        }

        if (penX + w + 1 > MAX_ATLAS_ROW_WIDTH) {
            penX = 1;
            penY += rowHeight + 1;
            rowHeight = 0;
        }

        glyphs[ch] = {
            ch,
            u0: 0,
            v0: 0,
            u1: 0,
            v1: 0,
            w,
            h,
            lb: font.leftBearings[ch] | 0,
            tb: font.topBearings[ch] | 0,
            adv: font.advances[ch] | 0 || w,
            drawable: true,
        };

        const right = penX + w;
        const bottom = penY + h;
        atlasWidth = Math.max(atlasWidth, right + 1);
        atlasHeight = Math.max(atlasHeight, bottom + 1);
        rowHeight = Math.max(rowHeight, h);
        penX = right + 1;
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, atlasWidth);
    canvas.height = Math.max(1, atlasHeight);
    const ctx = canvas.getContext("2d", {
        willReadFrequently: true as any,
    }) as CanvasRenderingContext2D;
    const imageData = ctx.createImageData(canvas.width, canvas.height);
    const data = imageData.data;

    penX = 1;
    penY = 1;
    rowHeight = 0;

    for (let ch = 0; ch < 256; ch++) {
        const glyph = glyphs[ch];
        if (!glyph.drawable) {
            continue;
        }

        if (penX + glyph.w + 1 > MAX_ATLAS_ROW_WIDTH) {
            penX = 1;
            penY += rowHeight + 1;
            rowHeight = 0;
        }

        const gp = font.glyphPixels[ch]!;
        for (let y = 0; y < glyph.h; y++) {
            for (let x = 0; x < glyph.w; x++) {
                const srcIndex = x + y * glyph.w;
                if ((gp[srcIndex] & 0xff) === 0) {
                    continue;
                }
                const dstIndex = (penX + x + (penY + y) * canvas.width) * 4;
                data[dstIndex] = 255;
                data[dstIndex + 1] = 255;
                data[dstIndex + 2] = 255;
                data[dstIndex + 3] = 255;
            }
        }

        glyph.u0 = penX / canvas.width;
        glyph.v0 = penY / canvas.height;
        glyph.u1 = (penX + glyph.w) / canvas.width;
        glyph.v1 = (penY + glyph.h) / canvas.height;
        rowHeight = Math.max(rowHeight, glyph.h);
        penX += glyph.w + 1;
    }

    ctx.putImageData(imageData, 0, 0);

    const textureKey = `fontatlas:${getFontId(font)}`;
    const atlas: BitmapFontAtlas = {
        texture: glr.createTextureFromCanvas(textureKey, canvas),
        glyphs,
        ascent: font.ascent | 0,
        maxAscent: font.maxAscent | 0,
        maxDescent: font.maxDescent | 0,
        font,
    };
    rendererCache.set(font, atlas);
    atlasTextures?.register(font, { glr: new WeakRef(glr), key: textureKey });
    return atlas;
}

/** One axis of a glyph quad: screen start and end, and how many texels it reaches past the glyph. */
function glyphAxis(origin: number, start: number, end: number, scale: number, smooth: boolean): [number, number, number] {
    if (smooth && scale > 1 && !Number.isInteger(scale)) {
        return [origin + start * scale - 0.5, origin + end * scale + 0.5, 0.5 / scale];
    }
    const x0 = origin + Math.round(start * scale);
    const x1 = origin + Math.round(end * scale);
    return [x0, end > start && x1 <= x0 ? x0 + 1 : x1, 0];
}

/**
 * Writes one glyph's quad (x, y, u, v per corner) for a glyph at `left`/`top` in unscaled pixels from
 * the origin; false if it is empty. At a fractional scale rounding each glyph's edges would draw equal
 * strokes 1 or 2 px wide, so when the renderer blends texel steps (`smooth`) the glyph keeps its exact
 * place and size. Its quad then reaches half a pixel into the atlas's gap, where its edge fades out.
 */
export function writeGlyphQuad(
    data: Float32Array,
    offset: number,
    glyph: GlyphAtlasEntry,
    originX: number,
    originY: number,
    left: number,
    top: number,
    scaleX: number,
    scaleY: number,
    smooth: boolean,
): boolean {
    const [x0, x1, padX] = glyphAxis(originX, left, left + glyph.w, scaleX, smooth);
    const [y0, y1, padY] = glyphAxis(originY, top, top + glyph.h, scaleY, smooth);
    if (x1 <= x0 || y1 <= y0) return false;
    const du = (padX * (glyph.u1 - glyph.u0)) / glyph.w;
    const dv = (padY * (glyph.v1 - glyph.v0)) / glyph.h;
    const u0 = glyph.u0 - du, u1 = glyph.u1 + du;
    const v0 = glyph.v0 - dv, v1 = glyph.v1 + dv;
    data[offset + 0] = x0;
    data[offset + 1] = y0;
    data[offset + 2] = u0;
    data[offset + 3] = v0;
    data[offset + 4] = x1;
    data[offset + 5] = y0;
    data[offset + 6] = u1;
    data[offset + 7] = v0;
    data[offset + 8] = x1;
    data[offset + 9] = y1;
    data[offset + 10] = u1;
    data[offset + 11] = v1;
    data[offset + 12] = x0;
    data[offset + 13] = y1;
    data[offset + 14] = u0;
    data[offset + 15] = v1;
    return true;
}
