import { cp1252Byte } from "../../common/cp1252";
import { BitmapFont } from "../../rs/font/BitmapFont";
import type { GLRenderer } from "../gl/renderer";
import { getBitmapFontAtlas, writeGlyphQuad } from "../../ui/text/BitmapFontAtlas";
import { resolveTextTemplates } from "../../rs/font/textTemplates";

export type FontLoader = (id: number) => BitmapFont | undefined;
export type InlineImageResolver = (
    imgId: number,
) => { canvas: HTMLCanvasElement; width: number; height: number } | undefined;

/** Parsed text segment with styling information */
/** The area a text draw covered, in the same pixels as its x/y/w/h arguments. */
export interface TextBounds {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface TextSegment {
    text: string;
    color: number; // RGB color
    shadow: number; // Shadow color (-1 = default black, -2 = no shadow)
    underline: number; // Underline color (-1 = no underline)
    strikethrough: number; // Strikethrough color (-1 = no strikethrough)
    imgId?: number; // Sprite ID for inline images
}

/** The styles in force while parsing markup: a colour, shadow, underline and strikethrough. */
export interface MarkupState {
    color: number;
    shadow: number;
    underline: number;
    strikethrough: number;
}

function newMarkupState(defaultColor: number): MarkupState {
    // shadow -1 = default (black if shadow enabled); underline/strikethrough -1 = none
    return { color: defaultColor, shadow: -1, underline: -1, strikethrough: -1 };
}

/**
 * Parse OSRS text markup tags like <col=808080>text</col>
 * Returns an array of text segments with their styling. With `state`, parsing starts from those
 * styles and leaves them as the text ends them.
 */
export function parseOsrsMarkup(
    text: string,
    defaultColor: number,
    state: MarkupState = newMarkupState(defaultColor),
): TextSegment[] {
    text = resolveTextTemplates(text);
    const segments: TextSegment[] = [];
    let currentColor = state.color;
    let currentShadow = state.shadow;
    let currentUnderline = state.underline;
    let currentStrikethrough = state.strikethrough;
    let i = 0;

    const makeSegment = (t: string, imgId?: number): TextSegment => ({
        text: t,
        color: currentColor,
        shadow: currentShadow,
        underline: currentUnderline,
        strikethrough: currentStrikethrough,
        imgId,
    });

    while (i < text.length) {
        // Look for opening tag
        if (text[i] === "<") {
            const tagEnd = text.indexOf(">", i);
            if (tagEnd === -1) {
                // A "<" that is never closed hides everything after it, as in the OSRS client
                // (and BitmapFont / breakTextLines here). Live's sailing navigator login tip
                // ends in a cut-off "</col" that must not show (issue 6808).
                break;
            }
            // A tag starts at the last "<" before its ">": an earlier "<" opens nothing and
            // hides what follows it, so "them.</col</col>" draws "them." (issue 6808).
            const nextOpen = text.indexOf("<", i + 1);
            if (nextOpen !== -1 && nextOpen < tagEnd) {
                i = nextOpen;
                continue;
            }

            const tagContent = text.slice(i + 1, tagEnd).toLowerCase();

            // Handle <col=XXXXXX> or <color=XXXXXX> tag (with optional # prefix)
            if (tagContent.startsWith("col=") || tagContent.startsWith("color=")) {
                const prefixLen = tagContent.startsWith("color=") ? 6 : 4;
                let colorStr = tagContent.slice(prefixLen);
                // Strip optional # prefix
                if (colorStr.startsWith("#")) {
                    colorStr = colorStr.slice(1);
                }
                const parsed = parseInt(colorStr, 16);
                if (!isNaN(parsed)) {
                    currentColor = parsed;
                }
                i = tagEnd + 1;
                continue;
            }

            // Handle </col> or </color> closing tag
            if (tagContent === "/col" || tagContent === "/color") {
                currentColor = defaultColor;
                i = tagEnd + 1;
                continue;
            }

            // <gt>, <lt> and <at> are the escapes for a literal >, < and @ (a submenu's arrow is
            // " <gt>"). Each is a segment of its own, drawn as it stands.
            if (tagContent === "gt" || tagContent === "lt" || tagContent === "at") {
                segments.push(makeSegment(tagContent === "gt" ? ">" : tagContent === "lt" ? "<" : "@"));
                i = tagEnd + 1;
                continue;
            }

            // Handle <br> line break
            if (tagContent === "br" || tagContent === "br/") {
                segments.push(makeSegment("\n"));
                i = tagEnd + 1;
                continue;
            }

            // Handle <shad=XXXXXX> shadow color
            if (tagContent.startsWith("shad=")) {
                const colorStr = tagContent.slice(5);
                const parsed = parseInt(colorStr, 16);
                if (!isNaN(parsed)) {
                    currentShadow = parsed;
                }
                i = tagEnd + 1;
                continue;
            }

            // Handle <shad> default shadow (black)
            if (tagContent === "shad") {
                currentShadow = 0x000000;
                i = tagEnd + 1;
                continue;
            }

            // Handle </shad> - disable shadow
            if (tagContent === "/shad") {
                currentShadow = -2; // -2 = explicitly no shadow
                i = tagEnd + 1;
                continue;
            }

            // Handle <u=XXXXXX> underline with color
            if (tagContent.startsWith("u=")) {
                const colorStr = tagContent.slice(2);
                const parsed = parseInt(colorStr, 16);
                if (!isNaN(parsed)) {
                    currentUnderline = parsed;
                } else {
                    currentUnderline = currentColor; // Use text color
                }
                i = tagEnd + 1;
                continue;
            }

            // Handle <u> default underline (use text color)
            if (tagContent === "u") {
                currentUnderline = 0x000000; // Default underline color
                i = tagEnd + 1;
                continue;
            }

            // Handle </u> - disable underline
            if (tagContent === "/u") {
                currentUnderline = -1;
                i = tagEnd + 1;
                continue;
            }

            // Handle <str=XXXXXX> strikethrough with color
            if (tagContent.startsWith("str=")) {
                const parsed = parseInt(tagContent.slice(4), 16);
                if (!isNaN(parsed)) {
                    currentStrikethrough = parsed;
                }
                i = tagEnd + 1;
                continue;
            }

            // Handle <str> strikethrough
            if (tagContent === "str") {
                currentStrikethrough = 0x800000; // Default RS strikethrough color (dark red)
                i = tagEnd + 1;
                continue;
            }

            // Handle </str> - disable strikethrough
            if (tagContent === "/str") {
                currentStrikethrough = -1;
                i = tagEnd + 1;
                continue;
            }

            // Handle <img=N> inline images
            if (tagContent.startsWith("img=")) {
                const idStr = tagContent.slice(4);
                const imgId = parseInt(idStr, 10);
                if (!isNaN(imgId) && imgId >= 0) {
                    // Add a placeholder segment for the image
                    segments.push(makeSegment("", imgId));
                }
                i = tagEnd + 1;
                continue;
            }

            // RuneLite's colour names. The chatbox gives them a colour; elsewhere they show nothing.
            if (tagContent === "colnormal" || tagContent === "colhighlight") {
                i = tagEnd + 1;
                continue;
            }

            // Unknown tag, include the < character as text
            segments.push(makeSegment("<"));
            i++;
            continue;
        }

        // Regular character - collect consecutive chars with same styling
        let textChunk = "";
        while (i < text.length && text[i] !== "<") {
            textChunk += text[i];
            i++;
        }
        if (textChunk) {
            segments.push(makeSegment(textChunk));
        }
    }

    state.color = currentColor;
    state.shadow = currentShadow;
    state.underline = currentUnderline;
    state.strikethrough = currentStrikethrough;
    return segments;
}

/**
 * The lines of one wrapped text, parsed as the OSRS client draws them: AbstractFont sets the
 * colour and styles once (reset) and draws every line (draw0) without resetting them, so a tag
 * opened on one line still applies on the next until it is closed.
 */
export function parseWrappedOsrsMarkup(
    lines: readonly string[],
    defaultColor: number,
): TextSegment[][] {
    const state = newMarkupState(defaultColor);
    return lines.map((line) => parseOsrsMarkup(line, defaultColor, state));
}

/**
 * Check if text needs the markup parser: any "<" does, since even one that opens no known tag
 * changes what shows (an unclosed one hides the rest of the text).
 */
export function hasOsrsMarkup(text: string): boolean {
    return text.includes("<");
}

type QuadBuffer = {
    data: Float32Array;
    quadCount: number;
};

const _glyphQuadBuffer: QuadBuffer = {
    data: new Float32Array(16 * 128),
    quadCount: 0,
};
const _inlineCanvasIds = new WeakMap<HTMLCanvasElement, number>();
let _nextInlineCanvasId = 1;
/** Plugins can change their chat icons again and again, so the one that was drawn the longest ago goes. */
const INLINE_TEXTURE_MAX = 256;
const _inlineTextures = new WeakMap<GLRenderer, Set<string>>();

function resetQuadBuffer(buffer: QuadBuffer): void {
    buffer.quadCount = 0;
}

function ensureQuadBufferCapacity(buffer: QuadBuffer, addQuads: number): void {
    const requiredQuads = buffer.quadCount + addQuads;
    const currentQuads = buffer.data.length / 16;
    if (requiredQuads <= currentQuads) return;

    let nextQuads = Math.max(1, currentQuads);
    while (nextQuads < requiredQuads) {
        nextQuads <<= 1;
    }

    const next = new Float32Array(nextQuads * 16);
    next.set(buffer.data.subarray(0, buffer.quadCount * 16));
    buffer.data = next;
}

function toRgb01(c: number): [number, number, number] {
    return [((c >>> 16) & 0xff) / 255, ((c >>> 8) & 0xff) / 255, (c & 0xff) / 255];
}

function measureSegmentsWidth(
    font: BitmapFont,
    segments: TextSegment[],
    inlineImageResolver?: InlineImageResolver,
): number {
    const resolveInlineImage = inlineImageResolver ?? (() => undefined);
    let width = 0;
    for (const seg of segments) {
        if (seg.text === "\n") continue;
        if (seg.imgId !== undefined) {
            const icon = resolveInlineImage(seg.imgId | 0);
            if (icon) width += Math.max(0, icon.width | 0);
            continue;
        }
        width += font.measure(seg.text) | 0;
    }
    return width;
}

function scaleRange(origin: number, start: number, end: number, scale: number): [number, number] {
    const scaledStart = origin + Math.round(start * scale);
    let scaledEnd = origin + Math.round(end * scale);
    if (end > start && scaledEnd <= scaledStart) {
        scaledEnd = scaledStart + 1;
    }
    return [scaledStart, scaledEnd];
}

function getInlineCanvasTexture(glr: GLRenderer, canvas: HTMLCanvasElement) {
    let id = _inlineCanvasIds.get(canvas);
    if (id === undefined) {
        id = _nextInlineCanvasId++;
        _inlineCanvasIds.set(canvas, id);
    }
    const key = `txticon:${id}`;
    let kept = _inlineTextures.get(glr);
    if (!kept) _inlineTextures.set(glr, kept = new Set());
    kept.delete(key);
    kept.add(key);
    if (kept.size > INLINE_TEXTURE_MAX) {
        const [oldest] = kept;
        kept.delete(oldest);
        glr.deleteTexture(oldest);
    }
    return glr.createTextureFromCanvas(key, canvas);
}

function drawScaledRect(
    glr: GLRenderer,
    originX: number,
    originY: number,
    left: number,
    top: number,
    width: number,
    height: number,
    color: number,
    alpha: number,
    scaleX: number,
    scaleY: number,
): void {
    if (width <= 0 || height <= 0) return;
    const [x0, x1] = scaleRange(originX, left, left + width, scaleX);
    const [y0, y1] = scaleRange(originY, top, top + height, scaleY);
    if (x1 <= x0 || y1 <= y0) return;
    const rgb = toRgb01(color);
    glr.drawRect(x0, y0, x1 - x0, y1 - y0, [rgb[0], rgb[1], rgb[2], alpha]);
}

function drawBitmapRunGL(
    glr: GLRenderer,
    font: BitmapFont,
    text: string,
    logicalX: number,
    baselineY: number,
    color: number,
    alpha: number,
    originX: number,
    originY: number,
    scaleX: number,
    scaleY: number,
    justify?: LineJustification,
): number {
    if (!text) return 0;

    const atlas = getBitmapFontAtlas(glr, font);
    const buffer = _glyphQuadBuffer;
    resetQuadBuffer(buffer);

    let penX = logicalX;
    let prev = -1;
    let justified = 0;
    for (let i = 0; i < text.length; i++) {
        let ch = cp1252Byte(text.charCodeAt(i));
        if (ch === 160) ch = 32;
        if (font.kerning && prev !== -1) {
            penX += font.kerning[(prev << 8) + ch] || 0;
        }
        // A justified line widens each space by a share of the spare width, counted in 256ths
        // of a pixel so the shares add up to the whole.
        if (justify && ch === 32 && justify.space > 0) {
            justify.remainder += justify.space;
            const extra = justify.remainder >> 8;
            justify.remainder &= 255;
            penX += extra;
            justified += extra;
        }

        const glyph = atlas.glyphs[ch];
        if (glyph?.drawable) {
            const left = penX + glyph.lb;
            const top = baselineY - atlas.ascent + glyph.tb;
            ensureQuadBufferCapacity(buffer, 1);
            if (writeGlyphQuad(buffer.data, buffer.quadCount * 16, glyph, originX, originY, left, top,
                scaleX, scaleY, glr.blendsTexelSteps)) {
                buffer.quadCount++;
            }
        }

        penX += glyph?.adv ?? font.advances[ch] ?? glyph?.w ?? 0;
        prev = ch;
    }

    if (buffer.quadCount > 0) {
        glr.drawTextureQuads(
            atlas.texture,
            buffer.data,
            buffer.quadCount,
            1,
            toRgb01(color),
            alpha,
        );
    }
    return justified;
}

/** Extra width per space of a justified line, in 256ths of a pixel, and the fraction carried. */
export interface LineJustification {
    space: number;
    remainder: number;
}

/**
 * How much each space of a justified line grows, in 256ths of a pixel: the spare width shared
 * over the line's spaces (those outside tags). 0 when the line has no space or already fills
 * the width, so a line is never squeezed.
 */
export function lineJustificationSpace(line: string, width: number, textWidth: number): number {
    let spaces = 0;
    let inTag = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === "<") inTag = true;
        else if (ch === ">") inTag = false;
        else if (!inTag && ch === " ") spaces++;
    }
    if (spaces === 0) return 0;
    return Math.max(0, Math.trunc(((width - textWidth) * 256) / spaces));
}

/**
 * The baseline of the first line and the distance between lines for text spread over its box
 * (y alignment 3): the spare height is shared equally above, between and below the lines. One
 * line alone is centred instead.
 */
export function spreadLinesVertically(
    height: number,
    lineCount: number,
    lineHeight: number,
    maxAscent: number,
    maxDescent: number,
): { firstBaseline: number; lineHeight: number } {
    const spare = height - maxAscent - maxDescent - lineHeight * (lineCount - 1);
    if (lineCount <= 1) return { firstBaseline: maxAscent + Math.trunc(spare / 2), lineHeight };
    const padding = Math.max(0, Math.trunc(spare / (lineCount + 1)));
    return { firstBaseline: padding + maxAscent, lineHeight: lineHeight + padding };
}

function drawBitmapSegmentsGL(
    glr: GLRenderer,
    font: BitmapFont,
    segments: TextSegment[],
    logicalX: number,
    baselineY: number,
    shadow: boolean,
    alpha: number,
    originX: number,
    originY: number,
    scaleX: number,
    scaleY: number,
    fontAscent: number,
    inlineImageResolver?: InlineImageResolver,
    justify?: LineJustification,
): void {
    const resolveInlineImage = inlineImageResolver ?? (() => undefined);
    let cx = logicalX;

    for (const seg of segments) {
        if (seg.text === "\n") continue;

        if (seg.imgId !== undefined) {
            const icon = resolveInlineImage(seg.imgId | 0);
            if (icon) {
                const iconW = Math.max(0, icon.width | 0);
                const iconH = Math.max(0, icon.height | 0);
                if (iconW > 0 && iconH > 0) {
                    const tex = getInlineCanvasTexture(glr, icon.canvas);
                    const [x0, x1] = scaleRange(originX, cx, cx + iconW, scaleX);
                    const [y0, y1] = scaleRange(originY, baselineY - iconH, baselineY, scaleY);
                    if (x1 > x0 && y1 > y0) {
                        glr.drawTexture(
                            tex,
                            x0,
                            y0,
                            x1 - x0,
                            y1 - y0,
                            1,
                            1,
                            0,
                            [0, 0, 0],
                            false,
                            false,
                            alpha,
                        );
                    }
                }
                cx += iconW;
            }
            continue;
        }

        let segWidth = (font.measure(seg.text) | 0) as number;
        const shouldShadow = shadow || seg.shadow >= 0;
        const shadowColor = seg.shadow >= 0 ? seg.shadow : 0x000000;

        if (shouldShadow && seg.shadow !== -2) {
            drawBitmapRunGL(
                glr,
                font,
                seg.text,
                cx + 1,
                baselineY + 1,
                shadowColor,
                alpha,
                originX,
                originY,
                scaleX,
                scaleY,
                // The shadow takes the same spacing as the text over it.
                justify ? { ...justify } : undefined,
            );
        }

        segWidth += drawBitmapRunGL(
            glr,
            font,
            seg.text,
            cx,
            baselineY,
            seg.color,
            alpha,
            originX,
            originY,
            scaleX,
            scaleY,
            justify,
        );

        if (seg.underline >= 0) {
            drawScaledRect(
                glr,
                originX,
                originY,
                cx,
                baselineY + 2,
                segWidth,
                1,
                seg.underline,
                alpha,
                scaleX,
                scaleY,
            );
        }

        if (seg.strikethrough >= 0) {
            drawScaledRect(
                glr,
                originX,
                originY,
                cx,
                baselineY - Math.floor(fontAscent * 0.3),
                segWidth,
                1,
                seg.strikethrough,
                alpha,
                scaleX,
                scaleY,
            );
        }

        cx += segWidth;
    }
}

export function drawTextGL(
    glr: GLRenderer,
    fontLoader: FontLoader,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontId: number,
    color: number,
    xAlign: number = 0,
    yAlign: number = 0,
    shadow: boolean = false,
    alpha: number = 1,
    inlineImageResolver?: InlineImageResolver,
    renderScaleX: number = 1,
    renderScaleY: number = 1,
): TextBounds | undefined {
    text = resolveTextTemplates(text);
    // Early exit for empty text
    if (!text || w <= 0 || h <= 0) return;

    const font = fontLoader(fontId);
    if (!font) return;

    const safeScaleX = Number.isFinite(renderScaleX) && renderScaleX > 0 ? renderScaleX : 1;
    const safeScaleY = Number.isFinite(renderScaleY) && renderScaleY > 0 ? renderScaleY : 1;
    const logicalW = Math.max(1, Math.round(w / safeScaleX));
    const logicalH = Math.max(1, Math.round(h / safeScaleY));

    // Check for OSRS markup tags
    const useMarkup = hasOsrsMarkup(text);
    const defaultSegment: TextSegment = {
        text,
        color,
        shadow: -1,
        underline: -1,
        strikethrough: -1,
    };
    const segments = useMarkup ? parseOsrsMarkup(text, color) : [defaultSegment];
    const totalWidth = measureSegmentsWidth(font, segments, inlineImageResolver);

    // text alignment can overflow widget width (used by runmode 116:30)
    // so we expand the cached texture bounds instead of clipping to widget width.
    let txRaw = 0;
    // Java integer division truncates toward zero.
    if (xAlign === 1) txRaw = ((logicalW - totalWidth) / 2) | 0;
    else if (xAlign === 2) txRaw = logicalW - totalWidth;
    // AbstractFont.drawLines vertical alignment (single-line case).
    // Java integer division truncates toward zero — replicate with `| 0`.
    const ascent = (font.maxAscent || font.ascent || 0) | 0;
    const descent = (font.maxDescent || 0) | 0;
    let baselineY = ascent;
    if (yAlign === 1) baselineY = ascent + (((logicalH - ascent - descent) / 2) | 0);
    else if (yAlign === 2) baselineY = logicalH - descent;
    drawBitmapSegmentsGL(
        glr,
        font,
        segments,
        txRaw,
        baselineY,
        shadow,
        alpha,
        x | 0,
        y | 0,
        safeScaleX,
        safeScaleY,
        ascent,
        inlineImageResolver,
    );
}

/** The pieces of a word a line may break between: after each "-" that is not inside a tag. */
function splitAfterHyphens(word: string): string[] {
    if (word.indexOf("-") === -1) return [word];
    const pieces: string[] = [];
    let start = 0;
    let inTag = false;
    for (let i = 0; i < word.length - 1; i++) {
        const ch = word[i];
        if (ch === "<") inTag = true;
        else if (ch === ">") inTag = false;
        else if (ch === "-" && !inTag) {
            pieces.push(word.slice(start, i + 1));
            start = i + 1;
        }
    }
    pieces.push(word.slice(start));
    return pieces;
}

export function wrapTextToWidth(
    text: string,
    maxW: number,
    measure: (s: string) => number,
): string[] {
    const normalized = resolveTextTemplates(String(text)).replace(/<br\s*\/?\s*>/gi, "\n");
    const paragraphs = normalized.split(/\n/);
    const out: string[] = [];
    for (const para of paragraphs) {
        const p = para;
        // A non-breaking space (160) is drawn as a space but never breaks a line, as in AbstractFont;
        // JavaScript's \s would match it, so it is left out of the break characters.
        const words = p.split(/[^\S ]+/);
        // whitespace-only paragraphs (e.g. from "Public<br> ")
        // must still produce a line so the line count is preserved for centering.
        if (!p.trim()) {
            out.push("");
            continue;
        }
        let cur = "";
        for (let i = 0; i < words.length; i++) {
            if (!words[i]) continue;
            // A line may break at a space (which is dropped) or after a "-" (which stays at the
            // end of its line), as in the OSRS font code.
            const pieces = splitAfterHyphens(words[i]);
            for (let j = 0; j < pieces.length; j++) {
                const w = pieces[j];
                if (!cur) {
                    // single words that don't fit are NOT broken character-by-character.
                    // They are kept intact and allowed to overflow/clip. This prevents stat levels
                    // like "99" from being broken into "9" + "9" on separate lines.
                    cur = w;
                } else {
                    const test = cur + (j === 0 ? " " : "") + w;
                    if (measure(test) <= maxW) cur = test;
                    else {
                        out.push(cur);
                        // Same here - don't break long words, keep them whole
                        cur = w;
                    }
                }
            }
        }
        if (cur) out.push(cur);
    }
    return out;
}

export function splitExplicitLineBreaks(text: string): string[] {
    return resolveTextTemplates(String(text))
        .replace(/<br\s*\/?\s*>/gi, "\n")
        .split(/\n/);
}

export function shouldAutoWrapText(
    widgetHeight: number,
    lineHeight: number,
    maxAscent: number,
    maxDescent: number,
): boolean {
    const resolvedLineHeight = Math.max(1, lineHeight | 0);
    const ascent = Math.max(0, maxAscent | 0);
    const descent = Math.max(0, maxDescent | 0);
    const height = Math.max(0, widgetHeight | 0);
    return !(height < resolvedLineHeight + ascent + descent && height < resolvedLineHeight * 2);
}

/** The alpha a text component draws at: 255 minus its transparency. */
export function widgetTextAlpha(w: { transparency?: number; opacity?: number }): number {
    const transparency = (w.transparency ?? w.opacity ?? 0) & 0xff;
    return (255 - transparency) / 255;
}

export function drawWrappedTextGL(
    glr: GLRenderer,
    fontLoader: FontLoader,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontId: number,
    color: number,
    lineHeight: number = 12,
    shadow: boolean = true,
    yAlign: 0 | 1 | 2 | 3 = 1,
    xAlign: 0 | 1 | 2 | 3 = 1,
    inlineImageResolver?: InlineImageResolver,
    renderScaleX: number = 1,
    renderScaleY: number = 1,
    alpha: number = 1,
) {
    text = resolveTextTemplates(text);
    // Early exit for empty text
    if (!text || w <= 0 || h <= 0) return;

    const font = fontLoader(fontId);
    if (!font) return;

    const safeScaleX = Number.isFinite(renderScaleX) && renderScaleX > 0 ? renderScaleX : 1;
    const safeScaleY = Number.isFinite(renderScaleY) && renderScaleY > 0 ? renderScaleY : 1;
    const logicalW = Math.max(1, Math.round(w / safeScaleX));
    const logicalH = Math.max(1, Math.round(h / safeScaleY));
    const useMarkup = hasOsrsMarkup(text);
    const resolveInlineImage = inlineImageResolver ?? (() => undefined);

    const measure = (s: string) => {
        if (!useMarkup) return font.measure(s) | 0;
        return measureSegmentsWidth(font, parseOsrsMarkup(s, color), inlineImageResolver);
    };
    const resolvedLineHeight = Math.max(
        1,
        lineHeight | 0 || (font.lineHeight as number) || (font.ascent as number) || 12,
    );
    const maxAscent = (font.maxAscent ?? font.ascent ?? resolvedLineHeight) | 0;
    const maxDescent = (font.maxDescent ?? 0) | 0;
    const autoWrap = shouldAutoWrapText(logicalH, resolvedLineHeight, maxAscent, maxDescent);
    // short text widgets disable automatic wrapping and only honor explicit <br>.
    const paragraphs = splitExplicitLineBreaks(text).map((paragraph) => autoWrap
        ? wrapTextToWidth(paragraph, Math.max(1, logicalW), measure)
        : [paragraph]);
    const lines = paragraphs.flat();

    const lineSegments: (TextSegment[] | null)[] = new Array(lines.length);
    const lineWidths: number[] = new Array(lines.length);
    // Automatic wraps carry styles; explicit breaks reset them, as AbstractFont does.
    const wrappedSegments = useMarkup ? paragraphs.flatMap((lines) => parseWrappedOsrsMarkup(lines, color)) : null;
    for (let i = 0; i < lines.length; i++) {
        if (wrappedSegments) {
            const segs = wrappedSegments[i];
            lineSegments[i] = segs;
            let width = 0;
            for (const seg of segs) {
                if (seg.text === "\n") continue;
                if (seg.imgId !== undefined) {
                    const icon = resolveInlineImage(seg.imgId | 0);
                    if (icon) width += Math.max(0, icon.width | 0);
                    continue;
                }
                width += font.measure(seg.text) | 0;
            }
            lineWidths[i] = width;
        } else {
            lineSegments[i] = null;
            lineWidths[i] = font.measure(lines[i]) | 0;
        }
    }

    // x alignment can overflow widget width (e.g. runmode percent text in 116:30).
    const lineOffsetsRaw: number[] = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
        const tw = lineWidths[i] ?? 0;
        let txRaw = 0;
        // Java integer division truncates toward zero.
        if (xAlign === 1) txRaw = ((logicalW - tw) / 2) | 0;
        else if (xAlign === 2) txRaw = logicalW - tw;
        lineOffsetsRaw[i] = txRaw;
    }
    // AbstractFont.drawLines vertical alignment (multiline).
    // Java integer division truncates toward zero — replicate with `| 0`.
    const ascent = (font.maxAscent || font.ascent || 0) | 0;
    const descent = (font.maxDescent ?? 0) | 0;
    let baseY0 = ascent;
    let lineStep = resolvedLineHeight;
    if (yAlign === 1) {
        const space = logicalH - ascent - descent - resolvedLineHeight * (lines.length - 1);
        baseY0 = ascent + ((space / 2) | 0);
    } else if (yAlign === 2) {
        baseY0 = logicalH - descent - resolvedLineHeight * (lines.length - 1);
    } else if (yAlign === 3) {
        // Spread: the lines share the spare height; a single line is centred.
        const spread = spreadLinesVertically(logicalH, lines.length, resolvedLineHeight, ascent, descent);
        baseY0 = spread.firstBaseline;
        lineStep = spread.lineHeight;
    }
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const by = baseY0 + i * lineStep;
        const tx = lineOffsetsRaw[i] | 0;
        // Justified (x alignment 3): every line but the last is stretched to the full width by
        // widening its spaces; the last line stays left aligned.
        let justify: LineJustification | undefined;
        if (xAlign === 3 && i < lines.length - 1) {
            const space = lineJustificationSpace(line, logicalW, lineWidths[i] ?? 0);
            if (space > 0) {
                justify = { space, remainder: 0 };
                lineWidths[i] = logicalW;
            }
        }
        const segments = useMarkup
            ? (lineSegments[i] ?? parseOsrsMarkup(line, color))
            : [
                  {
                      text: line,
                      color,
                      shadow: -1,
                      underline: -1,
                      strikethrough: -1,
                  },
              ];
        drawBitmapSegmentsGL(
            glr,
            font,
            segments,
            tx,
            by,
            shadow,
            alpha,
            x | 0,
            y | 0,
            safeScaleX,
            safeScaleY,
            ascent,
            inlineImageResolver,
            justify,
        );
    }

    let left = Infinity;
    let right = -Infinity;
    for (let i = 0; i < lines.length; i++) {
        left = Math.min(left, lineOffsetsRaw[i] | 0);
        right = Math.max(right, (lineOffsetsRaw[i] | 0) + (lineWidths[i] ?? 0));
    }
    const top = baseY0 - ascent;
    const bottom = baseY0 + lineStep * (lines.length - 1) + descent;
    return {
        x: (x | 0) + left * safeScaleX,
        y: (y | 0) + top * safeScaleY,
        width: Math.max(0, right - left) * safeScaleX,
        height: Math.max(0, bottom - top) * safeScaleY,
    };
}

export function drawRichTextGL(
    glr: GLRenderer,
    fontLoader: FontLoader,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontId: number,
    defaultColor: number,
    xAlign: number = 0,
    yAlign: number = 0,
    shadow: boolean = false,
    highlightRegex?: RegExp,
    highlightColor?: number,
    renderScaleX: number = 1,
    renderScaleY: number = 1,
) {
    text = resolveTextTemplates(text);
    const font = fontLoader(fontId);
    if (!font) return;

    const safeScaleX = Number.isFinite(renderScaleX) && renderScaleX > 0 ? renderScaleX : 1;
    const safeScaleY = Number.isFinite(renderScaleY) && renderScaleY > 0 ? renderScaleY : 1;
    const logicalW = Math.max(1, Math.round(w / safeScaleX));
    const logicalH = Math.max(1, Math.round(h / safeScaleY));
    const parts: { text: string; color: number }[] = [];
    if (highlightRegex && highlightColor != null) {
        let idx = 0;
        let m: RegExpExecArray | null;
        const re = new RegExp(highlightRegex.source, highlightRegex.flags);
        while ((m = re.exec(text))) {
            const s = m.index;
            const e = s + m[0].length;
            if (e <= s) {
                re.lastIndex = e + 1;
                continue;
            }
            if (s > idx) parts.push({ text: text.slice(idx, s), color: defaultColor });
            parts.push({
                text: text.slice(s, e),
                color: highlightColor ?? defaultColor,
            });
            idx = e;
        }
        if (idx < text.length) {
            parts.push({ text: text.slice(idx), color: defaultColor });
        }
    } else {
        parts.push({ text, color: defaultColor });
    }

    // AbstractFont.drawLines vertical alignment (single-line case).
    const ascent = (font.maxAscent || font.ascent || 0) | 0;
    const descent = (font.maxDescent || 0) | 0;
    let by = ascent;
    if (yAlign === 1) by = ascent + (((logicalH - ascent - descent) / 2) | 0);
    else if (yAlign === 2) by = logicalH - descent;

    let totalWidth = 0;
    for (const p of parts) {
        totalWidth += font.measure(p.text) | 0;
    }

    let cx = 0;
    if (xAlign === 1) cx = ((logicalW - totalWidth) / 2) | 0;
    else if (xAlign === 2) cx = logicalW - totalWidth;

    for (const p of parts) {
        if (shadow) {
            drawBitmapRunGL(
                glr,
                font,
                p.text,
                cx + 1,
                by + 1,
                0x000000,
                1,
                x | 0,
                y | 0,
                safeScaleX,
                safeScaleY,
            );
        }
        drawBitmapRunGL(
            glr,
            font,
            p.text,
            cx,
            by,
            p.color,
            1,
            x | 0,
            y | 0,
            safeScaleX,
            safeScaleY,
        );
        cx += font.measure(p.text) | 0;
    }
}
