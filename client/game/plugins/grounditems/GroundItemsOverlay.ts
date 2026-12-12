import { GameState } from "@runelite/api/GameState";
import { toRuneLiteGameState } from "../../../runelite/impl/GameStateMapping";
import { getServerTickPhaseNow } from "../../../network/serverConnection/timing";
import { type OverlayFont, overlayFont } from "@runelite/client/ui/overlay/OverlayFonts";
import {
    drawSceneText, SCENE_SCALE_ONE, type SceneFont, sceneFont, type SceneScale, sceneScale, sceneTextWidth,
} from "@runelite/client/ui/overlay/SceneOverlayText";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";
import type { GroundItemsPlugin, ItemBox } from "./GroundItemsPlugin";
import { tileKey } from "./GroundItemsPlugin";
import { type GroundItem, itemLabel } from "./groundItemRules";

type Rgba = [number, number, number, number];
type Point = [number, number];
type Rect = { x: number; y: number; w: number; h: number };

/** RuneLite's GroundItemsOverlay constants (local units and pixels). */
export const MAX_DISTANCE = 2500;
export const OFFSET_Z = 20;
export const STRING_GAP = 15;
export const RECTANGLE_SIZE = 8;
export const TIMER_OVERLAY_DIAMETER = 10;
const PUBLIC_TIMER_COLOR = 0xffffff00;
const PRIVATE_TIMER_COLOR = 0xff00ff00;
const RED = 0xffff0000;
const GREEN = 0xff00ff00;
/** ComponentConstants.STANDARD_BACKGROUND_COLOR and BackgroundComponent's borders. */
const BACKGROUND: Rgba = [70 / 255, 61 / 255, 50 / 255, 156 / 255];
const BACKGROUND_OUTSIDE: Rgba = [56 / 255, 48 / 255, 35 / 255, 1];
const BACKGROUND_INSIDE: Rgba = [90 / 255, 82 / 255, 69 / 255, 1];
const TILE_FILL: Rgba = [0, 0, 0, 50 / 255];
const BLACK: Rgba = [0, 0, 0, 1];
const WHITE: Rgba = [1, 1, 1, 1];

type Text = { text: string; x: number; y: number; color: number; outline: boolean };
type Box = { rect: Rect; color: number; filled: boolean; plus: boolean };
type Pie = { x: number; y: number; rx: number; ry: number; progress: number; color: number };
type Frame = {
    tiles: { points: Point[]; color: number }[];
    backgrounds: Rect[];
    boxes: Box[];
    pies: Pie[];
    texts: Text[];
    /** The dynamic overlay font the texts were laid out in. */
    font: OverlayFont;
    /** The interface's device scale the frame was laid out at: its text, gaps, boxes and pies. */
    scale: SceneScale;
    signature: string;
};

export function argbToRgba(argb: number): Rgba {
    return [((argb >>> 16) & 255) / 255, ((argb >>> 8) & 255) / 255, (argb & 255) / 255, ((argb >>> 24) & 255) / 255];
}

const contains = (r: Rect | undefined, x: number, y: number) => !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
/** The part of r inside clip (r itself without one); empty when they do not overlap. */
const clipTo = (r: Rect, clip: Rect | undefined): Rect => {
    if (!clip) return r;
    const x = Math.max(r.x, clip.x), y = Math.max(r.y, clip.y);
    const x1 = Math.min(r.x + r.w, clip.x + clip.w), y1 = Math.min(r.y + r.h, clip.y + clip.h);
    return { x, y, w: Math.max(0, x1 - x), h: Math.max(0, y1 - y) };
};

/**
 * RuneLite's GroundItemsOverlay, drawn in 2D over the scene and under interfaces: item labels
 * with prices, stacked 15 px apart per tile (further apart in a larger font), despawn timers (text or pie), highlighted tiles and
 * the hotkey mode's hidden/highlight boxes. Those pixels are interface pixels: the labels, their
 * gap, the boxes and the pies grow with Stretched Mode and Interface scaling (SceneOverlayText).
 */
/** The device rects each frame element paints, shared by draw() and coverage(). */
const TEXT_HEIGHT = 16;
const tileRect = (tile: Frame["tiles"][number]): Rect => bounds(tile.points, 2);
/** A 1 px line of RuneLite's at this scale, in whole device pixels. */
const lineWidth = (scale: SceneScale) => Math.max(1, Math.round(Math.min(scale.x, scale.y)));
const backgroundRect = (r: Rect, line: number): Rect => ({ x: r.x - 2 * line, y: r.y - 2 * line, w: r.w + 4 * line, h: r.h + 4 * line });
const boxRect = (box: Box, line: number): Rect => ({ x: box.rect.x - line, y: box.rect.y - line, w: box.rect.w + 3 * line, h: box.rect.h + 3 * line });
const pieRect = (pie: Pie, line: number): Rect =>
    ({ x: pie.x - pie.rx - line, y: pie.y - pie.ry - line, w: 2 * pie.rx + 2 * line, h: 2 * pie.ry + 2 * line });
/** The glyphs and their shadow or outline reach 4 px per 16pt below the baseline, so the padding scales. */
const textRect = (t: Text, width: number, font: SceneFont): Rect => {
    const h = TEXT_HEIGHT * font.scaleY;
    const padX = Math.max(6, Math.ceil(6 * font.scaleX)), padY = Math.max(6, Math.ceil(6 * font.scaleY));
    return { x: t.x - 2 * lineWidth(font.scene), y: t.y - h, w: width + padX, h: h + padY };
};

type LabelCacheEntry = { mode: string; quantity: number; gePrice: number; haPrice: number; text: string };

export class GroundItemsOverlay implements WidgetOverlay {
    readonly drawBelowWidgets = true;
    /** The frame signature() built, drawn (possibly more than once) by the following draw(). */
    private frame?: Frame;
    private readonly modelHeights = new Map<number, number>();
    /**
     * Each item's label as last formatted. The plugin rebuilds its items when the ground or the
     * prices change, so a stale entry falls away with its item; the mode and the numbers the text
     * reads are still checked, as the label is otherwise reformatted every frame for every item.
     */
    private readonly labels = new WeakMap<GroundItem, LabelCacheEntry>();
    /** The draw's font loader, for measuring labels while laying out the next frame. */
    private fontLoader?: WidgetOverlayDrawContext["fontLoader"];
    /**
     * The draw's interface scale (Stretched Mode, Interface scaling, a high-DPI screen), for
     * laying out the next frame: labels are laid out before the draw that has the context.
     */
    private scale: SceneScale = SCENE_SCALE_ONE;

    constructor(private readonly plugin: GroundItemsPlugin) {}

    signature(): string {
        this.frame = this.build();
        return this.frame.signature;
    }

    /**
     * Where the frame signature() built will draw, so a label that moved redraws its old and new
     * rects rather than the whole UI. Unknown until a draw has supplied the font.
     */
    coverage(): Rect[] | undefined {
        const frame = this.frame ?? (this.frame = this.build());
        if (frame.texts.length > 0 && !this.fontLoader?.(frame.font.id)) return undefined;
        const font = sceneFont(frame.font, frame.scale);
        const line = lineWidth(frame.scale);
        const rects: Rect[] = [];
        for (const tile of frame.tiles) rects.push(tileRect(tile));
        for (const r of frame.backgrounds) rects.push(backgroundRect(r, line));
        for (const box of frame.boxes) rects.push(boxRect(box, line));
        for (const pie of frame.pies) rects.push(pieRect(pie, line));
        for (const t of frame.texts) rects.push(textRect(t, sceneTextWidth(this.fontLoader!, font, t.text), font));
        return rects;
    }

    draw(context: WidgetOverlayDrawContext): Rect[] {
        const frame = this.frame ?? (this.frame = this.build());
        this.fontLoader = context.fontLoader;
        // The frame draws at the scale it was laid out at; a new scale lays out the next one.
        this.scale = sceneScale(context);
        const line = lineWidth(frame.scale);
        const glr = context.renderer as any;
        const rects: Rect[] = [];
        for (const tile of frame.tiles) {
            glr.drawPolygon?.(tile.points, TILE_FILL);
            glr.drawPolyline?.(tile.points, 2, argbToRgba(tile.color), true);
            rects.push(tileRect(tile));
        }
        for (const r of frame.backgrounds) {
            glr.drawRect?.(r.x, r.y, r.w, r.h, BACKGROUND);
            strokeRect(glr, { x: r.x - line, y: r.y - line, w: r.w + 2 * line, h: r.h + 2 * line }, BACKGROUND_OUTSIDE, line);
            strokeRect(glr, r, BACKGROUND_INSIDE, line);
            rects.push(backgroundRect(r, line));
        }
        for (const box of frame.boxes) {
            drawItemBox(glr, box, line);
            rects.push(boxRect(box, line));
        }
        for (const pie of frame.pies) {
            const color = argbToRgba(pie.color);
            if (pie.progress > 0) glr.drawPolygon?.(sector(pie.x, pie.y, pie.rx, pie.progress, pie.ry), color);
            glr.drawPolyline?.(circle(pie.x, pie.y, pie.rx, pie.ry), line, color, true);
            rects.push(pieRect(pie, line));
        }
        const font = sceneFont(frame.font, frame.scale);
        for (const t of frame.texts) {
            const w = sceneTextWidth(context.fontLoader, font, t.text);
            // The point is the text baseline, as Graphics.drawString takes it.
            drawSceneText(context, font, t.text, t.x, t.y, t.color & 0xffffff,
                { alpha: ((t.color >>> 24) & 255) / 255, outline: t.outline, width: w });
            rects.push(textRect(t, w, font));
        }
        return rects;
    }

    private label(item: GroundItem, priceMode: string): string {
        const cached = this.labels.get(item);
        if (
            cached &&
            cached.mode === priceMode &&
            cached.quantity === item.quantity &&
            cached.gePrice === item.gePrice &&
            cached.haPrice === item.haPrice
        ) {
            return cached.text;
        }
        const text = itemLabel(item, priceMode);
        this.labels.set(item, { mode: priceMode, quantity: item.quantity, gePrice: item.gePrice, haPrice: item.haPrice, text });
        return text;
    }

    private build(): Frame {
        const frame: Frame = {
            tiles: [], backgrounds: [], boxes: [], pies: [], texts: [], font: overlayFont("dynamic"), scale: this.scale, signature: "",
        };
        const plugin = this.plugin;
        if (!plugin.isStarted()) return frame;
        const client: any = plugin.getClient();
        if (toRuneLiteGameState(client?.gameState) !== GameState.LOGGED_IN) return frame;
        const scene = client.sceneGeometry;
        const player = plugin.playerTile();
        if (!scene || !player) return frame;
        const config = plugin.config;
        const hotkey = plugin.hotKeyPressed;
        const mode = config.itemHighlightMode();
        const dontShowOverlay = (mode === "MENU" || mode === "NONE" || plugin.hideAll) && !hotkey;
        const highlightTiles = config.highlightTiles() === true;
        if (dontShowOverlay && !highlightTiles) {
            this.clearBoxes();
            return frame;
        }
        const priceMode = config.priceDisplayMode();
        const timers = config.groundItemTimers();
        const outline = config.textOutline() === true;
        const showHighlightedOnly = config.showHighlightedOnly() === true;
        // Everything RuneLite measures in pixels here is in interface pixels: `ui` device pixels each.
        const ui = frame.scale;
        const px = (n: number) => Math.round(n * ui.x);
        const py = (n: number) => Math.round(n * ui.y);
        const sceneText = sceneFont(frame.font, ui);
        const font = this.fontLoader?.(frame.font.id);
        const measure = (text: string) => sceneTextWidth(() => font, sceneText, text, 6);
        const stringHeight = Math.max(1, Math.round((font ? (font.maxAscent | 0) + (font.maxDescent | 0) : 12) * sceneText.scaleY));
        // RuneLite keeps 15 px whatever the font, so a larger one would draw labels over each other.
        const stringGap = Math.round(STRING_GAP * ui.y * Math.max(1, frame.font.scale));
        const boxW = px(RECTANGLE_SIZE), boxH = py(RECTANGLE_SIZE);
        const pieW = px(TIMER_OVERLAY_DIAMETER), pieH = py(TIMER_OVERLAY_DIAMETER);
        const [mouseX, mouseY] = plugin.input.mouse;
        // The labels are clipped to the scene viewport (WidgetsOverlay), so the mouse picks
        // nothing outside it: not over the fixed-mode frame, nor the pillarboxes beside it.
        const viewport = sceneViewport(client);
        const mouseInScene = !viewport || contains(viewport, mouseX, mouseY);
        const timing = getServerTickPhaseNow();
        const nowTick = timing.tick + Math.max(0, Math.min(0.999, timing.phase || 0));
        const tickMs = Math.max(1, timing.tickMs | 0);

        let items = [...plugin.groundItems().values()];
        const offsets = new Map<string, number>();
        const itemOffsets = new Map<string, number>();
        let top: GroundItem | undefined;
        if (hotkey) {
            for (const item of items) {
                const tile = tileKey(item.tile.x, item.tile.y, item.tile.level);
                const offset = offsets.has(tile) ? offsets.get(tile)! + 1 : 0;
                offsets.set(tile, offset);
                itemOffsets.set(item.key, offset);
                if (top) continue;
                for (const box of [plugin.textBox, plugin.hiddenBox, plugin.highlightBox]) {
                    if (mouseInScene && box && box.item.key === item.key && contains(box, mouseX, mouseY)) {
                        top = item;
                        break;
                    }
                }
            }
            if (top) items = [...items.filter((i) => i !== top), top];
            offsets.clear();
        }
        this.clearBoxes();

        const layerHeights = new Map<string, number>();
        for (const item of items) {
            if (item.tile.level !== player.level) continue;
            const dx = item.tile.x * 128 + 64 - player.fineX;
            const dy = item.tile.y * 128 + 64 - player.fineY;
            if (Math.hypot(dx, dy) > MAX_DISTANCE || !plugin.displaysOwnership(item)) continue;
            const e = plugin.evaluate(item);
            if (e.highlighted === undefined && !hotkey) {
                if (e.hidden || showHighlightedOnly) continue;
            }
            const color = e.color;
            const tile = tileKey(item.tile.x, item.tile.y, item.tile.level);
            let layerHeight = layerHeights.get(tile);
            if (layerHeight === undefined) layerHeights.set(tile, (layerHeight = this.itemLayerHeight(items, item)));
            const cx = item.tile.x + 0.5;
            const cy = item.tile.y + 0.5;
            const ground = scene.tileHeight(cx, cy, item.tile.level);

            if (highlightTiles) {
                const points = tilePoly(scene, item.tile.x, item.tile.y, item.tile.level, layerHeight);
                if (points) frame.tiles.push({ points, color });
            }
            if (dontShowOverlay) continue;

            const text = this.label(item, priceMode);
            const p = scene.worldToScreen(cx, ground - (layerHeight + OFFSET_Z) / 128, cy);
            if (!p) continue;
            const textWidth = measure(text);
            const offset = hotkey
                ? itemOffsets.get(item.key) ?? 0
                : (offsets.set(tile, offsets.has(tile) ? offsets.get(tile)! + 1 : 0), offsets.get(tile)!);
            const textX = Math.round(p[0] - textWidth / 2);
            const textY = Math.round(p[1]) - stringGap * offset;

            if (hotkey) {
                const itemBounds: Rect = { x: textX - px(2), y: textY - stringHeight - py(2), w: textWidth + 2 * px(2), h: stringHeight + 2 * py(2) };
                const hiddenRect: Rect = {
                    x: itemBounds.x + itemBounds.w + px(2),
                    y: textY - Math.trunc((boxH + stringHeight) / 2),
                    w: boxW,
                    h: boxH,
                };
                const highlightRect: Rect = { ...hiddenRect, x: hiddenRect.x + boxW + px(2) };
                const inBox = mouseInScene && contains(itemBounds, mouseX, mouseY);
                const inHidden = mouseInScene && contains(hiddenRect, mouseX, mouseY);
                const inHighlight = mouseInScene && contains(highlightRect, mouseX, mouseY);
                // Only the part inside the viewport is drawn, so only that part takes clicks.
                if (inBox) plugin.textBox = { ...clipTo(itemBounds, viewport), item } as ItemBox;
                else if (inHidden) plugin.hiddenBox = { ...clipTo(hiddenRect, viewport), item } as ItemBox;
                else if (inHighlight) plugin.highlightBox = { ...clipTo(highlightRect, viewport), item } as ItemBox;
                const isTop = top === item;
                if (isTop && (inBox || inHidden || inHighlight)) frame.backgrounds.push(itemBounds);
                frame.boxes.push({ rect: hiddenRect, color: isTop && inHidden ? RED : color, filled: e.hidden, plus: false });
                frame.boxes.push({ rect: highlightRect, color: isTop && inHighlight ? GREEN : color, filled: e.highlighted !== undefined, plus: true });
            }

            const despawn = item.despawnTick;
            const remainingTicks = despawn !== undefined ? despawn - nowTick : undefined;
            const timerColor = remainingTicks !== undefined && remainingTicks > 0
                ? (item.isPrivate || (item.visibleTick !== undefined && item.visibleTick > nowTick) ? PRIVATE_TIMER_COLOR : PUBLIC_TIMER_COLOR)
                : undefined;
            if (timers === "PIE") {
                // Left of the text, so it is drawn with the hotkey boxes too.
                const spawn = item.spawnTick;
                if (timerColor !== undefined && spawn !== undefined && despawn! > spawn) {
                    const percent = (nowTick - spawn) / (despawn! - spawn);
                    frame.pies.push({
                        x: textX - pieW,
                        y: textY - pieH / 2,
                        rx: pieW / 2,
                        ry: pieH / 2,
                        progress: Math.max(0, Math.min(1, 1 - percent)),
                        color: timerColor,
                    });
                }
            } else if ((timers === "SECONDS" || timers === "TICKS") && timerColor !== undefined) {
                const ms = remainingTicks! * tickMs;
                const timerText = timers === "SECONDS" ? ` - ${(ms / 1000).toFixed(1)}` : ` - ${Math.trunc(ms / 600)}`;
                // Its own colour, after the label (left out of the centring, which would jitter).
                frame.texts.push({ text: timerText, x: textX + textWidth, y: textY, color: timerColor, outline });
            }
            frame.texts.push({ text, x: textX, y: textY, color, outline });
        }

        const empty = frame.tiles.length + frame.texts.length + frame.boxes.length + frame.pies.length === 0;
        frame.signature = empty
            ? ""
            : JSON.stringify([
                frame.tiles.map((t) => [t.color, t.points.map(([x, y]) => [Math.round(x), Math.round(y)])]),
                frame.texts.map((t) => [t.text, t.x, t.y, t.color, t.outline]),
                frame.boxes.map((b) => [b.rect.x, b.rect.y, b.color, b.filled]),
                frame.pies.map((p) => [Math.round(p.x), Math.round(p.y), Math.round(p.progress * 100), p.color]),
                frame.backgrounds.map((r) => [r.x, r.y, r.w]),
                [ui.x, ui.y],
                [frame.font.id, frame.font.scale],
            ]);
        return frame;
    }

    private clearBoxes(): void {
        this.plugin.textBox = this.plugin.hiddenBox = this.plugin.highlightBox = undefined;
    }

    /** The tile's item layer height: the tallest item model there (local units). */
    private itemLayerHeight(items: GroundItem[], at: GroundItem): number {
        let height = 0;
        for (const item of items) {
            if (item.tile.x !== at.tile.x || item.tile.y !== at.tile.y || item.tile.level !== at.tile.level) continue;
            height = Math.max(height, this.modelHeight(item.id));
        }
        return height;
    }

    private modelHeight(id: number): number {
        const cached = this.modelHeights.get(id);
        if (cached !== undefined) return cached;
        let height = 0;
        try {
            const client: any = this.plugin.getClient();
            const obj = client.objTypeLoader?.load?.(id);
            const model = obj && obj.model >= 0 ? client.modelLoader?.getModel?.(obj.model) : undefined;
            const ys: ArrayLike<number> | undefined = model?.verticesY;
            if (ys && model.verticesCount !== undefined) {
                let minY = 0;
                for (let i = 0; i < (model.verticesCount | 0); i++) if (ys[i] < minY) minY = ys[i];
                height = Math.round((-minY * (obj.resizeY ?? 128)) / 128);
            }
        } catch {}
        this.modelHeights.set(id, height);
        return height;
    }
}

/** The scene viewport in canvas device pixels, as worldToScreen and the mouse are, when the renderer can say. */
function sceneViewport(client: any): Rect | undefined {
    const renderer = client?.renderer;
    const v = renderer?.getSceneViewportClipRect?.() ?? renderer?.getSceneViewportWidgetRect?.();
    return v && v.width > 0 && v.height > 0 ? { x: v.x, y: v.y, w: v.width, h: v.height } : undefined;
}

/** Perspective.getCanvasTilePoly: the tile's corners, raised by zOffset (local units). */
function tilePoly(scene: any, x: number, y: number, level: number, zOffset: number): Point[] | undefined {
    const out: Point[] = [];
    for (const [cx, cy] of [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as const) {
        const p = scene.worldToScreen(cx, scene.tileHeight(cx, cy, level, x + 0.5, y + 0.5) - zOffset / 128, cy);
        if (!p) return undefined;
        out.push([p[0], p[1]]);
    }
    return out;
}

function bounds(points: Point[], pad: number): Rect {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

function strokeRect(glr: any, r: Rect, color: Rgba, line = 1): void {
    const x0 = r.x + line / 2;
    const y0 = r.y + line / 2;
    glr.drawPolyline?.([[x0, y0], [x0 + r.w, y0], [x0 + r.w, y0 + r.h], [x0, y0 + r.h]], line, color, true);
}

/** drawRectangle: a shadowed box, filled when the item is in that list, with a minus or a plus. */
function drawItemBox(glr: any, box: Box, line = 1): void {
    const r = box.rect;
    strokeRect(glr, { x: r.x + line, y: r.y + line, w: r.w, h: r.h }, BLACK, line);
    const color = argbToRgba(box.color);
    strokeRect(glr, r, color, line);
    if (box.filled) glr.drawRect?.(r.x, r.y, r.w, r.h, color);
    const midY = r.y + Math.trunc(r.h / 2) + line / 2;
    glr.drawPolyline?.([[r.x + 2 * line, midY], [r.x + r.w - line, midY]], line, WHITE, false);
    if (box.plus) {
        const midX = r.x + Math.trunc(r.w / 2) + line / 2;
        glr.drawPolyline?.([[midX, r.y + 2 * line], [midX, r.y + r.h - line]], line, WHITE, false);
    }
}

function circle(x: number, y: number, rx: number, ry = rx): Point[] {
    const points: Point[] = [];
    for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        points.push([x + Math.cos(a) * rx, y + Math.sin(a) * ry]);
    }
    return points;
}

/** ProgressPieComponent's arc: from 12 o'clock, anticlockwise, the given fraction of a turn. */
export function sector(x: number, y: number, r: number, progress: number, ry = r): Point[] {
    const points: Point[] = [[x, y]];
    const steps = Math.max(2, Math.ceil(progress * 24));
    for (let i = 0; i <= steps; i++) {
        const a = Math.PI / 2 + (i / steps) * progress * Math.PI * 2;
        points.push([x + Math.cos(a) * r, y - Math.sin(a) * ry]);
    }
    return points;
}
