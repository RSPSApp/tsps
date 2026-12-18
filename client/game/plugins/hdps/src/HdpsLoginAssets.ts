import { BitmapFont } from "../../../../rs/font/BitmapFont";
import { SpriteLoader } from "../../../../rs/sprite/SpriteLoader";
import type { VisualFileReader } from "../../../../common/cache/VisualFile";
import type { LoginRendererHost, RenderContext } from "../../../login/renderer/host";

export interface HdpsLoginSprite {
    image: CanvasImageSource;
    width: number;
    height: number;
    close?(): void;
}

const LOGO_ID = 498;
const LOGO_WIDTH = 360;
const LOGO_HEIGHT = 123;
const VOLUME_TRACK = [1252, 1254, 1254, 1254, 1254, 1254, 1255] as const;
const VOLUME_MARKER = 1253;
// Native interface 744 draws the input backing under two caps and a tiled center.
const INPUT_BACK = 884;
const INPUT_CAP = 1397;
const INPUT_MIDDLE = 1398;
export const HDPS_LOGIN_INPUT_WIDTH = 184;
export const HDPS_LOGIN_INPUT_HEIGHT = 34;

export function hasHdpsLoginInputSprites(sprites: ReadonlyMap<number, HdpsLoginSprite>): boolean {
    return [INPUT_BACK, INPUT_CAP, INPUT_MIDDLE].every(id => sprites.has(id));
}
export const HDPS_VOLUME_STEP_WIDTH = 22;
export const HDPS_VOLUME_TRACK_HEIGHT = 28;

/** Native interface 744 components 265–271 and their movable volume marker. */
export function drawHdpsLoginVolume(ctx: RenderContext, sprites: ReadonlyMap<number, HdpsLoginSprite>, center: number, y: number, level: number): boolean {
    if (!sprites.has(VOLUME_MARKER) || VOLUME_TRACK.some(id => !sprites.has(id))) return false;
    const x = center - VOLUME_TRACK.length * HDPS_VOLUME_STEP_WIDTH / 2;
    const draw = (id: number, index: number) => {
        const sprite = sprites.get(id)!;
        ctx.drawImage(sprite.image, x + index * HDPS_VOLUME_STEP_WIDTH, y, HDPS_VOLUME_STEP_WIDTH, HDPS_VOLUME_TRACK_HEIGHT);
    };
    VOLUME_TRACK.forEach(draw);
    draw(VOLUME_MARKER, 1 + level);
    return true;
}

/** Native interface744's wider scroll132. Dimensions and mirroring come from its sprite children. */
export const HDPS_LOGIN_SCROLL = [
    { id: 1396, x: 30, y: -20, width: 138, height: 100, centerY: true, tile: true },
    { id: 1395, x: -104, y: -20, width: 138, height: 100, centerY: true, tile: true },
    { id: 1396, x: 104, y: -20, width: 135, height: 100, centerY: true, tile: true },
    { id: 1394, x: 0, y: 0, width: 172, height: 40, flipX: true, tile: true },
    { id: 1393, x: -150, y: 0, width: 130, height: 40 },
    { id: 1393, x: 150, y: 0, width: 130, height: 40, flipX: true },
    { id: 1394, x: 0, y: 43, width: 172, height: 40, bottom: true, flipY: true },
    { id: 1393, x: -150, y: 43, width: 130, height: 40, bottom: true, flipY: true },
    { id: 1393, x: 150, y: 43, width: 130, height: 40, bottom: true, flipX: true, flipY: true, tile: true },
] as const;

/** Native interface 744 uses the narrower scroll 131 for the welcome menu and credentials. */
const HDPS_NARROW_SCROLL = [
    { id: 1396, x: 36, y: -20, width: 138, height: 112, centerY: true, tile: true },
    { id: 1395, x: -50, y: -20, width: 110, height: 112, centerY: true, tile: true },
    { id: 1394, x: 0, y: 0, width: 130, height: 40, flipX: true, tile: true },
    { id: 1393, x: -80, y: 0, width: 130, height: 40 },
    { id: 1393, x: 80, y: 0, width: 130, height: 40, flipX: true },
    { id: 1394, x: 0, y: 42, width: 130, height: 40, bottom: true, flipY: true },
    { id: 1393, x: -80, y: 42, width: 130, height: 40, bottom: true, flipY: true },
    { id: 1393, x: 80, y: 42, width: 130, height: 40, bottom: true, flipX: true, flipY: true, tile: true },
] as const;
const SCROLL_HEIGHT = 380;

export function hdpsLoginScrollTop(host: LoginRendererHost): number {
    return Math.floor((host.SCENE_HEIGHT - SCROLL_HEIGHT) / 2) + 70;
}

export function readNativeUiFont(read: VisualFileReader, archive: number): BitmapFont {
    const metrics = read({ cache: "hdps", index: 13, archive, file: 0 });
    // Native unkerned fonts prefix the advances with version and flags. The
    // shared font decoder needs only the 256 advances and the baseline.
    if (metrics.length !== 263 || metrics[0] !== 0 || metrics[1] !== 0) {
        throw new Error(`Unsupported title font metrics in archive ${archive}`);
    }
    const sprites = read({ cache: "hdps", index: 8, archive, file: 0 });
    return BitmapFont.fromSpriteData(sprites, metrics.subarray(2, 259));
}

export async function decodeNativeUiSprite(data: Int8Array): Promise<HdpsLoginSprite> {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xf0 && bytes[3] === 0x0b) {
        // Native Qk strips this four-byte marker and treats these PNGs as 2x assets.
        const image = await createImageBitmap(new Blob([bytes.slice(4)], { type: "image/png" }));
        return { image, width: image.width / 2, height: image.height / 2, close: () => image.close() };
    }
    try {
        SpriteLoader.load(data);
        const width = SpriteLoader.width, height = SpriteLoader.height;
        if (!width || !height || width > 2048 || height > 2048 || !SpriteLoader.pixels?.[0] || !SpriteLoader.palette) {
            throw new Error("Unsupported native login sprite");
        }
        const image = new OffscreenCanvas(width, height), context = image.getContext("2d")!;
        const rgba = context.createImageData(width, height);
        const pixels = SpriteLoader.pixels[0], alpha = SpriteLoader.alphas?.[0], palette = SpriteLoader.palette;
        const subWidth = SpriteLoader.widths![0], subHeight = SpriteLoader.heights![0];
        const offsetX = SpriteLoader.xOffsets![0], offsetY = SpriteLoader.yOffsets![0];
        for (let y = 0; y < subHeight; y++) for (let x = 0; x < subWidth; x++) {
            const at = y * subWidth + x, color = palette[pixels[at]], offset = ((y + offsetY) * width + x + offsetX) * 4;
            rgba.data[offset] = color >>> 16; rgba.data[offset + 1] = (color >>> 8) & 255; rgba.data[offset + 2] = color & 255;
            rgba.data[offset + 3] = alpha ? alpha[at] : pixels[at] === 0 ? 0 : 255;
        }
        context.putImageData(rgba, 0, 0);
        return { image, width, height };
    } finally { SpriteLoader.reset(); }
}

export async function loadHdpsLoginSprites(read: VisualFileReader, signal?: AbortSignal): Promise<Map<number, HdpsLoginSprite>> {
    const result = new Map<number, HdpsLoginSprite>();
    try {
        for (const id of [1393, 1394, 1395, 1396, LOGO_ID]) {
            signal?.throwIfAborted();
            result.set(id, await decodeNativeUiSprite(read({ cache: "hdps", index: 8, archive: id, file: 0 })));
        }
        for (const id of [1252, 1253, 1254, 1255, INPUT_BACK, INPUT_CAP, INPUT_MIDDLE]) {
            signal?.throwIfAborted();
            try { result.set(id, await decodeNativeUiSprite(read({ cache: "hdps", index: 8, archive: id, file: 0 }))); }
            catch { /* Older partial packs may omit title controls. */ }
        }
        return result;
    } catch (error) {
        for (const image of result.values()) image.close?.();
        throw error;
    }
}

/** Interface 744 component 130 uses center-plus-proportional Y alignment. */
export function drawHdpsLoginLogo(host: LoginRendererHost, ctx: RenderContext, sprites: ReadonlyMap<number, HdpsLoginSprite>): void {
    const logo = sprites.get(LOGO_ID);
    if (!logo || host.showClientLogo === false || host.containerWidth <= 0 || host.containerHeight <= 0) return;
    const width = Math.min(LOGO_WIDTH, host.containerWidth);
    const height = width * LOGO_HEIGHT / LOGO_WIDTH;
    const x = host.containerX + Math.floor((host.containerWidth - width) / 2);
    const y = Math.floor((host.containerHeight - height) / 2) + Math.floor(-6181 * host.containerHeight / 16384);
    ctx.drawImage(logo.image, x, y, width, height);
}

function drawLoginPiece(ctx: RenderContext, sprite: HdpsLoginSprite, x: number, y: number, width: number, height: number,
    tiled: boolean, flipX: boolean, flipY: boolean): void {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    const drawWidth = tiled ? sprite.width : width, drawHeight = tiled ? sprite.height : height;
    for (let dy = 0; dy < height; dy += drawHeight) {
        for (let dx = 0; dx < width; dx += drawWidth) {
            ctx.save(); ctx.translate(x + dx + (flipX ? drawWidth : 0), y + dy + (flipY ? drawHeight : 0));
            ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
            ctx.drawImage(sprite.image, 0, 0, drawWidth, drawHeight); ctx.restore();
        }
    }
    ctx.restore();
}

/** Native interface 744 components 336–339 and 342–345. */
export function drawHdpsLoginInput(ctx: RenderContext, sprites: ReadonlyMap<number, HdpsLoginSprite>, center: number, y: number,
    password: boolean): void {
    drawLoginPiece(ctx, sprites.get(INPUT_BACK)!, center - 71, y + (password ? 9 : 7), 142, password ? 20 : 22, true, false, false);
    const cap = sprites.get(INPUT_CAP)!;
    drawLoginPiece(ctx, cap, center - HDPS_LOGIN_INPUT_WIDTH / 2, y, 66, HDPS_LOGIN_INPUT_HEIGHT, false, false, false);
    drawLoginPiece(ctx, sprites.get(INPUT_MIDDLE)!, center - 26, y, 52, HDPS_LOGIN_INPUT_HEIGHT, true, false, false);
    drawLoginPiece(ctx, cap, center + 26, y, 66, HDPS_LOGIN_INPUT_HEIGHT, false, true, false);
}

/** Draw the native pieces in their authored logical units, including repeated parchment. */
export function drawHdpsLoginScroll(host: LoginRendererHost, ctx: RenderContext, sprites: ReadonlyMap<number, HdpsLoginSprite>, narrow = false): boolean {
    if ([1393, 1394, 1395, 1396].some(id => !sprites.has(id))) return false;
    const top = hdpsLoginScrollTop(host);
    for (const row of narrow ? HDPS_NARROW_SCROLL : HDPS_LOGIN_SCROLL) {
        const sprite = sprites.get(row.id)!;
        const height = "centerY" in row ? SCROLL_HEIGHT - row.height : row.height;
        const x = Math.floor(host.loginBoxCenter - row.width / 2) + row.x;
        const y = top + ("centerY" in row ? Math.floor((SCROLL_HEIGHT - height) / 2) + row.y :
            "bottom" in row ? SCROLL_HEIGHT - row.height - row.y : row.y);
        drawLoginPiece(ctx, sprite, x, y, row.width, height, "tile" in row && row.tile,
            "flipX" in row && row.flipX, "flipY" in row && row.flipY);
    }
    return true;
}
