import { cp1252Byte } from "../../../common/cp1252";
import { BitmapFont } from "../../../rs/font/BitmapFont";
import { getBitmapFontAtlas, writeGlyphQuad } from "../../../ui/text/BitmapFontAtlas";
import { GLRenderer } from "../renderer";
import { WORLD_MAP_LABEL_QUADS, WORLD_MAP_LABEL_TINT } from "./constants";
export type WorldMapLabelMetrics = {
    lines: string[];
    lineWidths: number[];
    logicalWidth: number;
    lineHeight: number;
    logicalHeight: number;
};

export type WorldMapLabelDraw = {
    text: string;
    fontId: number;
    font: BitmapFont | undefined;
    metrics: WorldMapLabelMetrics;
    x: number;
    y: number;
    width: number;
    height: number;
    color: number;
    scaleX: number;
    scaleY: number;
};
export function getWorldMapFlashTexture(glr: GLRenderer) {
    const key = "__worldmap_flash_marker";
    const cached = glr.getTexture(key);
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = 30;
    canvas.height = 30;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) return undefined;
    ctx.clearRect(0, 0, 30, 30);
    ctx.beginPath();
    ctx.arc(15, 15, 15, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 0, 0.5)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(15, 15, 7, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 1)";
    ctx.fill();
    return glr.createTextureFromCanvas(key, canvas);
}

export function ensureWorldMapLabelQuadCapacity(addQuads: number): void {
    const requiredQuads = WORLD_MAP_LABEL_QUADS.quadCount + addQuads;
    const currentQuads = WORLD_MAP_LABEL_QUADS.data.length / 16;
    if (requiredQuads <= currentQuads) return;

    let nextQuads = Math.max(1, currentQuads);
    while (nextQuads < requiredQuads) {
        nextQuads <<= 1;
    }

    const next = new Float32Array(nextQuads * 16);
    next.set(WORLD_MAP_LABEL_QUADS.data.subarray(0, WORLD_MAP_LABEL_QUADS.quadCount * 16));
    WORLD_MAP_LABEL_QUADS.data = next;
}

export function drawWorldMapLabelGL(
    glr: GLRenderer,
    font: BitmapFont,
    metrics: WorldMapLabelMetrics,
    x: number,
    y: number,
    color: number,
    scaleX: number,
    scaleY: number,
): void {
    const atlas = getBitmapFontAtlas(glr, font);

    const originX = x | 0;
    const originY = y | 0;
    const ascent = (font.maxAscent || font.ascent || 0) | 0;
    const appendLabelQuads = (offsetX: number, offsetY: number) => {
        for (let lineIndex = 0; lineIndex < metrics.lines.length; lineIndex++) {
            const line = metrics.lines[lineIndex];
            let penX =
                (((metrics.logicalWidth - (metrics.lineWidths[lineIndex] ?? 0)) / 2) | 0) + offsetX;
            const baselineY = ascent + lineIndex * metrics.lineHeight + offsetY;
            let previous = -1;
            for (let i = 0; i < line.length; i++) {
                let ch = cp1252Byte(line.charCodeAt(i));
                if (ch === 160) ch = 32;
                if (font.kerning && previous !== -1) {
                    penX += font.kerning[(previous << 8) + ch] || 0;
                }

                const glyph = atlas.glyphs[ch];
                if (glyph?.drawable) {
                    const left = penX + glyph.lb;
                    const top = baselineY - atlas.ascent + glyph.tb;
                    ensureWorldMapLabelQuadCapacity(1);
                    const labels = WORLD_MAP_LABEL_QUADS;
                    if (writeGlyphQuad(labels.data, labels.quadCount * 16, glyph, originX, originY, left, top,
                        scaleX, scaleY, glr.blendsTexelSteps)) {
                        labels.quadCount++;
                    }
                }
                penX += glyph?.adv ?? font.advances[ch] ?? glyph?.w ?? 0;
                previous = ch;
            }
        }
    };

    WORLD_MAP_LABEL_QUADS.quadCount = 0;
    appendLabelQuads(1, 1);
    if (WORLD_MAP_LABEL_QUADS.quadCount > 0) {
        WORLD_MAP_LABEL_TINT[0] = 0;
        WORLD_MAP_LABEL_TINT[1] = 0;
        WORLD_MAP_LABEL_TINT[2] = 0;
        glr.drawTextureQuads(
            atlas.texture,
            WORLD_MAP_LABEL_QUADS.data,
            WORLD_MAP_LABEL_QUADS.quadCount,
            1,
            WORLD_MAP_LABEL_TINT,
            1,
        );
    }

    WORLD_MAP_LABEL_QUADS.quadCount = 0;
    appendLabelQuads(0, 0);
    if (WORLD_MAP_LABEL_QUADS.quadCount <= 0) return;
    WORLD_MAP_LABEL_TINT[0] = ((color >>> 16) & 0xff) / 255;
    WORLD_MAP_LABEL_TINT[1] = ((color >>> 8) & 0xff) / 255;
    WORLD_MAP_LABEL_TINT[2] = (color & 0xff) / 255;
    glr.drawTextureQuads(
        atlas.texture,
        WORLD_MAP_LABEL_QUADS.data,
        WORLD_MAP_LABEL_QUADS.quadCount,
        1,
        WORLD_MAP_LABEL_TINT,
        1,
    );
}
