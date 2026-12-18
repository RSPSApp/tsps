import { GAUNTLET_ESCAPE_CRYSTAL } from "@runelite/api/gameval/ItemID";
import { FONT_PLAIN_12 } from "../../../ui/fonts";
import { drawSceneText, sceneFont, sceneScale } from "@runelite/client/ui/overlay/SceneOverlayText";
import type { WidgetOverlay, WidgetOverlayDrawContext, WorldMapOverlayContext } from "../ClientPluginManager";
import { argbToRgba } from "../npcindicators/NpcIndicatorsConfig";
import type { ShortestPathPlugin } from "./ShortestPathPlugin";
import { distanceBetween, unpackWorldPlane, unpackWorldX, unpackWorldY } from "./WorldPointUtil";

type Rgba = [number, number, number, number];
type Point = [number, number];
type Shape = { points: Point[]; fill?: Rgba; stroke?: Rgba; width?: number; closed?: boolean };
/** `lift` is a distance above the point in interface pixels, which grows with the interface scale. */
type Text = { text: string; x: number; y: number; lift?: number; color: number };
type SpriteMarker = {
    x: number;
    y: number;
    itemId: number;
    scale: number;
    fallbackPoints: Point[];
    fallbackFill: Rgba;
};
type Frame = { shapes: Shape[]; texts: Text[]; sprites?: SpriteMarker[]; pulsePhase?: number; signature: string };
type Rect = { x: number; y: number; w: number; h: number };

/** All 6 upstream Shortest Path v1.23.1 `TileStyle` values. */
export type OverlayTileStyle = "TILES" | "LINES" | "ARROW_LINE" | "TURN_MARKERS" | "TRACER" | "SPRITE_MARKERS";

/** Bank-pickup hint anchored to the bank visit transition tile (drawn once per bank visit). */
export type BankPickupHint = {
    readonly tile: number;
    readonly label: string;
};

type BankPickupPluginView = {
    getBankPickupHint?(): BankPickupHint | null | undefined;
};

/** How far from the player scene tiles are drawn (the loaded scene). */
const MAX_DRAW_DISTANCE = 52;
/** Upstream `PathTileOverlay.TRACER_STEP_MS`: milliseconds per tile step for the TRACER pulse. */
export const TRACER_STEP_MS = 200;
/** Upstream `PathTileOverlay.TRACER_WINDOW_TILES`: cap tracer walk to tiles near the player. */
export const TRACER_WINDOW_TILES = 60;
/** Upstream `PathTileOverlay.SPRITE_STRIDE`: bounded stride between sprite markers. */
export const SPRITE_STRIDE = 10;
/** Upstream `PathTileOverlay.SPRITE_ITEM_ID`: item sprite drawn in SPRITE_MARKERS mode. */
export const SPRITE_ITEM_ID = GAUNTLET_ESCAPE_CRYSTAL;
/** Upstream `PathTileOverlay.drawTeleportPulse`: full pulse cycle period in milliseconds. */
export const TELEPORT_PULSE_PERIOD_MS = 1400;
/** Upstream `PathTileOverlay.drawTeleportPulse`: number of staggered concentric rings. */
export const TELEPORT_PULSE_RINGS = 2;
/** Upstream `PathTileOverlay.drawTeleportPulse`: starting alpha (0..255) at phase 0. */
export const TELEPORT_PULSE_MAX_ALPHA = 170;
/** Upstream `PathTileOverlay.drawTeleportPulse`: stroke width in pixels (`new BasicStroke(2.2f)`). */
export const TELEPORT_PULSE_STROKE_WIDTH = 2.2;

export type TeleportPulseRing = {
    points: Point[];
    scale: number;
    alpha: number;
    phase: number;
    stroke: Rgba;
    width: number;
};

/**
 * Upstream `PathTileOverlay.drawTeleportPulseOnce`: finds the origin tile of the first
 * path edge whose transport has `type.isTeleport === true`.
 */
export function findFirstTeleportOrigin(
    path: readonly { packed: number; transport: number }[],
    transports: readonly { type?: { isTeleport?: boolean } }[],
): number | undefined {
    for (let i = 0; i < path.length - 1; i++) {
        const transportIndex = path[i + 1].transport;
        if (transportIndex >= 0 && transports[transportIndex]?.type?.isTeleport) {
            return path[i].packed;
        }
    }
    return undefined;
}

/**
 * Upstream `PathTileOverlay.drawTeleportPulse`: computes the two staggered expanding
 * diamond rings scaled around the projected tile quad's bounding-box center.
 */
export function computeTeleportPulseRings(
    poly: readonly Point[],
    nowMs: number,
    baseArgb: number,
): TeleportPulseRing[] {
    if (poly.length === 0) return [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of poly) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const [red, green, blue] = argbToRgba(baseArgb >>> 0);
    const t = Math.max(0, nowMs);
    const rings: TeleportPulseRing[] = [];
    for (let r = 0; r < TELEPORT_PULSE_RINGS; r++) {
        const phase = (((t + (r * TELEPORT_PULSE_PERIOD_MS) / TELEPORT_PULSE_RINGS) % TELEPORT_PULSE_PERIOD_MS)
            + TELEPORT_PULSE_PERIOD_MS) % TELEPORT_PULSE_PERIOD_MS / TELEPORT_PULSE_PERIOD_MS;
        const scale = 1.0 + phase * 2.6;
        const alphaByte = Math.round(TELEPORT_PULSE_MAX_ALPHA * (1.0 - phase));
        if (alphaByte <= 0) continue;
        const alpha = alphaByte / 255;
        const points: Point[] = poly.map(([vx, vy]) => [
            cx + (vx - cx) * scale,
            cy + (vy - cy) * scale,
        ]);
        rings.push({
            points,
            scale,
            alpha,
            phase,
            stroke: [red, green, blue, alpha],
            width: TELEPORT_PULSE_STROKE_WIDTH,
        });
    }
    return rings;
}

/** An ARGB colour with its alpha halved, as PathTileOverlay draws path tiles. */
function halfAlpha(argb: number): number {
    return ((((argb >>> 24) >>> 1) << 24) | (argb & 0xffffff)) >>> 0;
}

/**
 * Upstream `PathTileOverlay.directionChanges`: true when the step vector changes between
 * `(previous -> current)` and `(current -> next)`.
 */
export function directionChanges(previous: number, current: number, next: number): boolean {
    const dx1 = unpackWorldX(current) - unpackWorldX(previous);
    const dy1 = unpackWorldY(current) - unpackWorldY(previous);
    const dx2 = unpackWorldX(next) - unpackWorldX(current);
    const dy2 = unpackWorldY(next) - unpackWorldY(current);
    return dx1 !== dx2 || dy1 !== dy2;
}

/**
 * Upstream `ArrowHead.draw`: triangular arrowhead pointing from `(x1, y1)` towards `(x2, y2)`
 * with its tip at `(x2, y2)` and length/base width `size`.
 */
export function arrowHeadPolygon(x1: number, y1: number, x2: number, y2: number, size: number): Point[] | undefined {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6 || size <= 0) return undefined;
    const ux = dx / len;
    const uy = dy / len;
    const half = size / 2;
    return [
        [x2, y2],
        [x2 - size * ux - half * uy, y2 - size * uy + half * ux],
        [x2 - size * ux + half * uy, y2 - size * uy - half * ux],
    ];
}

/** Approximates a circle centered at `(cx, cy)` with `radius` as a closed polygon. */
export function circlePolygon(cx: number, cy: number, radius: number, segments = 16): Point[] {
    const pts: Point[] = [];
    for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    }
    return pts;
}

/**
 * Upstream `PathTileOverlay` tracer phase: walks `min(pathLength, TRACER_WINDOW_TILES)`
 * on a monotonic wall-clock clock at `TRACER_STEP_MS` per tile.
 */
export function computeTracerIndex(pathLength: number, nowMs: number): number {
    if (pathLength <= 0) return 0;
    const windowSize = Math.min(pathLength, TRACER_WINDOW_TILES);
    const step = Math.floor(Math.max(0, nowMs) / TRACER_STEP_MS);
    return step % windowSize;
}

/** Public URL for the upstream world map target marker (`game/plugins/shortestpath/assets/marker.png`). */
export function shortestPathMarkerUrl(): string {
    const base = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
    return `${base}/shortestpath/marker.png`;
}

let cachedMarkerCanvas: HTMLCanvasElement | null = null;
let markerRequested = false;

/** Lazily loads `/shortestpath/marker.png` once as a canvas ready for `GLRenderer`. */
function getTargetMarkerCanvas(): HTMLCanvasElement | null {
    if (cachedMarkerCanvas) return cachedMarkerCanvas;
    if (markerRequested || typeof Image === "undefined" || typeof document === "undefined") return null;
    markerRequested = true;
    const image = new Image();
    image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth || image.width;
        canvas.height = image.naturalHeight || image.height;
        canvas.getContext("2d")?.drawImage(image, 0, 0);
        cachedMarkerCanvas = canvas;
    };
    image.src = shortestPathMarkerUrl();
    return null;
}

/** Test seam to inject or clear the loaded world map target marker canvas. */
export function setTargetMarkerCanvasForTest(canvas: HTMLCanvasElement | null): void {
    cachedMarkerCanvas = canvas;
    markerRequested = canvas !== null;
}

export type OffMinimapArrow = {
    x: number;
    y: number;
    angle: number;
    points: Point[];
};

/** Directional triangle anchored at `(x, y)` pointing along `angle` (radians). */
export function buildMinimapArrowPolygon(x: number, y: number, angle: number, scale = 1): Point[] {
    const dx = Math.cos(angle) * scale;
    const dy = Math.sin(angle) * scale;
    return [
        [x + dx * 5, y + dy * 5],
        [x - dx * 3 - dy * 3, y - dy * 3 + dx * 3],
        [x - dx * 3 + dy * 3, y - dy * 3 - dx * 3],
    ];
}

/**
 * Pure circle-edge projection helper: if `(targetX, targetY)` lies outside `radius - padding`
 * from `(centerX, centerY)`, clamps it to the edge along the ray and sets `edge: true`.
 */
export function projectOffCircleEdge(
    centerX: number,
    centerY: number,
    radius: number,
    targetX: number,
    targetY: number,
    padding = 6,
): { x: number; y: number; edge: boolean; angle: number } {
    const dx = targetX - centerX;
    const dy = targetY - centerY;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const effectiveRadius = Math.max(0, radius - padding);
    if (dist <= effectiveRadius) {
        return { x: targetX, y: targetY, edge: false, angle };
    }
    const ratio = effectiveRadius / dist;
    return {
        x: centerX + dx * ratio,
        y: centerY + dy * ratio,
        edge: true,
        angle,
    };
}

/**
 * Finds the first off-minimap waypoint on `plane` and returns the directional edge arrow
 * pointing toward it. Returns `undefined` when all waypoints lie inside the minimap circle.
 */
export function computeOffMinimapArrow(
    waypoints: readonly { x: number; y: number; plane: number }[],
    plane: number,
    minimap: {
        scale?: number;
        worldToMinimap?(x: number, y: number): readonly [number, number] | undefined;
        projectMarker?(x: number, y: number, padding?: number): { x: number; y: number; edge: boolean; angle: number } | undefined;
    },
): OffMinimapArrow | undefined {
    if (!minimap.projectMarker) return undefined;
    const scale = Math.max(1, minimap.scale ?? 1);
    const padding = 6 * scale;
    for (const tile of waypoints) {
        if (tile.plane !== plane) continue;
        const projected = minimap.projectMarker(tile.x + 0.5, tile.y + 0.5, padding);
        if (!projected || !projected.edge) continue;
        return {
            x: projected.x,
            y: projected.y,
            angle: projected.angle,
            points: buildMinimapArrowPolygon(projected.x, projected.y, projected.angle, scale),
        };
    }
    return undefined;
}

function signatureOf(frame: Frame): string {
    const sprites = frame.sprites ?? [];
    if (frame.shapes.length + frame.texts.length + sprites.length === 0) return "";
    return JSON.stringify([
        frame.shapes.map((s) => [s.points.map(([x, y]) => [Math.round(x), Math.round(y)]), s.fill, s.stroke, s.width]),
        frame.texts.map((t) => [t.text, Math.round(t.x), Math.round(t.y), t.color, t.lift ?? 0]),
        sprites.length > 0 ? sprites.map((sp) => [Math.round(sp.x), Math.round(sp.y), sp.itemId, sp.scale]) : undefined,
        frame.pulsePhase,
    ]);
}

function drawFrame(context: WidgetOverlayDrawContext, frame: Frame): Rect[] {
    const glr = context.renderer as any;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const grow = (x: number, y: number, pad: number) => {
        minX = Math.min(minX, x - pad); minY = Math.min(minY, y - pad);
        maxX = Math.max(maxX, x + pad); maxY = Math.max(maxY, y + pad);
    };
    for (const shape of frame.shapes) {
        if (shape.fill) glr.drawPolygon?.(shape.points, shape.fill);
        if (shape.stroke) glr.drawPolyline?.(shape.points, shape.width ?? 1, shape.stroke, shape.closed ?? true);
        for (const [x, y] of shape.points) grow(x, y, shape.width ?? 1);
    }
    for (const sp of frame.sprites ?? []) {
        const canvas = context.itemImage?.(sp.itemId, 1, 0);
        if (canvas && typeof glr.createTextureFromCanvas === "function" && typeof glr.drawTexture === "function") {
            const tex = glr.createTextureFromCanvas(`shortestpath:item:${sp.itemId}`, canvas);
            const w = (tex.w || canvas.width) * sp.scale;
            const h = (tex.h || canvas.height) * sp.scale;
            const x = sp.x - w / 2;
            const y = sp.y - h / 2;
            glr.drawTexture(tex, x, y, w, h);
            grow(x, y, 0);
            grow(x + w, y + h, 0);
        } else {
            glr.drawPolygon?.(sp.fallbackPoints, sp.fallbackFill);
            for (const [x, y] of sp.fallbackPoints) grow(x, y, 1);
        }
    }
    const scale = sceneScale(context);
    const font = sceneFont({ id: FONT_PLAIN_12, scale: 1 }, scale);
    for (const t of frame.texts) {
        const r = drawSceneText(context, font, t.text, t.x, t.y - (t.lift ?? 0) * scale.y, t.color & 0xffffff, { center: true });
        grow(r.x, r.y, 0);
        grow(r.x + r.w, r.y + r.h, 0);
    }
    return Number.isFinite(minX) ? [{ x: minX, y: minY, w: maxX - minX, h: maxY - minY }] : [];
}

abstract class FrameOverlay implements WidgetOverlay {
    private frame?: Frame;
    constructor(protected readonly plugin: ShortestPathPlugin) {}

    signature(): string {
        this.frame = this.build();
        return this.frame.signature;
    }

    draw(context: WidgetOverlayDrawContext): Rect[] {
        const frame = this.frame ?? this.build();
        this.frame = undefined;
        return drawFrame(context, frame);
    }

    private build(): Frame {
        const frame: Frame = { shapes: [], texts: [], sprites: [], signature: "" };
        if (this.plugin.isStarted() && this.plugin.isLoggedIn()) this.fill(frame);
        frame.signature = signatureOf(frame);
        return frame;
    }

    protected abstract fill(frame: Frame): void;
}

/** The label upstream shows at a transport's tile: its display info, else its menu option and target. */
export function transportLabel(plugin: ShortestPathPlugin, index: number): string | undefined {
    const transport = plugin.transports[index];
    if (!transport) return undefined;
    if (transport.displayInfo) return transport.displayInfo;
    if (transport.objectInfo) return transport.objectInfo.replace(/\s+-?\d+$/, "");
    return undefined;
}

/**
 * PathTileOverlay (ABOVE_SCENE): renders all 6 upstream `TileStyle` modes
 * (`TILES`, `LINES`, `ARROW_LINE`, `TURN_MARKERS`, `TRACER`, `SPRITE_MARKERS`),
 * transport hints, the tile counter, unreachable text, and the debug views.
 */
export class PathTileOverlay extends FrameOverlay {
    readonly drawBelowWidgets = true;
    private readonly now: () => number;

    constructor(plugin: ShortestPathPlugin, options?: { now?: () => number }) {
        super(plugin);
        this.now = options?.now ?? (() => performance.now());
    }

    protected fill(frame: Frame): void {
        const plugin = this.plugin;
        const scene = plugin.getClient().sceneGeometry;
        const player = plugin.playerTile();
        if (!scene || !player) return;
        const plane = player.plane;
        const near = (x: number, y: number) => Math.max(Math.abs(x - player.x), Math.abs(y - player.y)) < MAX_DRAW_DISTANCE;
        const project = (x: number, y: number, anchorX = x, anchorY = y): Point | undefined => {
            const p = scene.worldToScreen(x, scene.tileHeight(x, y, plane, anchorX, anchorY), y);
            return p ? [p[0], p[1]] : undefined;
        };
        const tilePoly = (x: number, y: number): Point[] | undefined => {
            const poly: Point[] = [];
            for (const [cx, cy] of [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as const) {
                const p = project(cx, cy, x + 0.5, y + 0.5);
                if (!p) return undefined;
                poly.push(p);
            }
            return poly;
        };
        // A world point's scene tiles on the player's plane.
        const sceneTiles = (packed: number) => plugin.toLocalInstance(packed).filter((t) => t.plane === plane && near(t.x, t.y));

        if (plugin.setting("drawCollisionMap") && plugin.debugMap) {
            const map = plugin.debugMap;
            const fill = argbToRgba(Number(plugin.setting("colourCollisionMap")) >>> 0);
            for (let x = player.x - 15; x <= player.x + 15; x++) {
                for (let y = player.y - 15; y <= player.y + 15; y++) {
                    const world = plugin.toWorld(x, y, plane);
                    if (!map.isBlocked(unpackWorldX(world), unpackWorldY(world), unpackWorldPlane(world))) continue;
                    const poly = tilePoly(x, y);
                    if (poly) frame.shapes.push({ points: poly, fill });
                }
            }
        }

        if (plugin.setting("drawTransports")) {
            for (const [index, transport] of plugin.transports.entries()) {
                if (transport.origin === -1 || transport.type.isTeleport) continue;
                for (const a of sceneTiles(transport.origin)) {
                    const pa = project(a.x + 0.5, a.y + 0.5);
                    const b = plugin.toLocalInstance(transport.destination).find((t) => near(t.x, t.y));
                    const pb = b ? project(b.x + 0.5, b.y + 0.5) : undefined;
                    if (pa && pb) {
                        frame.shapes.push({ points: [pa, pb], stroke: plugin.usableTransports.has(index) ? [1, 1, 1, 1] : [1, 0.78, 0, 1], width: 1, closed: false });
                    }
                    const poly = tilePoly(a.x, a.y);
                    if (poly) frame.shapes.push({ points: poly, fill: argbToRgba(Number(plugin.setting("colourTransports")) >>> 0) });
                }
            }
        }

        const search = plugin.activeSearch;
        if (!search || !plugin.setting("drawTiles")) return;
        const path = search.path;
        const pathArgb = plugin.pathColor();
        const fullColor = argbToRgba(pathArgb);
        const color = argbToRgba(halfAlpha(pathArgb));
        const textColor = Number(plugin.setting("colourText")) >>> 0;
        const textRgba = argbToRgba(textColor);
        const style = String(plugin.setting("pathStyle") ?? "TILES");
        const counter = String(plugin.setting("showTileCounter"));
        const step = Math.max(1, Number(plugin.setting("tileCounterStep")) || 1);
        const showInfo = !!plugin.setting("showTransportInfo") && plugin.isDone() && !plugin.isPathUnreachable();
        const rawBankPickupHint = showInfo
            ? (plugin as unknown as BankPickupPluginView).getBankPickupHint?.()
            : null;
        const bankPickupHint =
            rawBankPickupHint && rawBankPickupHint.label ? rawBankPickupHint : null;
        const showBankPickupWithTransport = !!plugin.setting("showBankPickupInfo");

        const pushCounter = (index: number, center: Point | undefined) => {
            if (!center || counter === "DISABLED") return;
            if (index % step !== 0 && index !== path.length - 1) return;
            const n = counter === "REMAINING" ? path.length - index - 1 : index;
            if (step > 1 && n === 0) return;
            frame.texts.push({ text: String(n), x: center[0], y: center[1], color: textColor });
        };

        const pushTransportInfo = (index: number, tiles: { x: number; y: number; plane: number }[]) => {
            const next = path[index + 1];
            if (!showInfo || !next || next.transport < 0) return;
            const isBankPickupTile = bankPickupHint !== null && path[index].packed === bankPickupHint.tile;
            if (isBankPickupTile && !showBankPickupWithTransport) return;
            const label = transportLabel(plugin, next.transport);
            const tile = tiles[0];
            const c = tile ? project(tile.x + 0.5, tile.y + 0.5) : undefined;
            if (label && c) {
                frame.texts.push({
                    text: label,
                    x: c[0],
                    y: c[1],
                    lift: isBankPickupTile ? 28 : 14,
                    color: textColor,
                });
            }
        };

        if (style === "LINES" || style === "ARROW_LINE") {
            const arrows = style === "ARROW_LINE";
            for (let i = 0; i < path.length; i++) {
                const tiles = sceneTiles(path[i].packed);
                for (const tile of tiles) {
                    const a = project(tile.x + 0.5, tile.y + 0.5);
                    const next = path[i + 1];
                    const to = next ? sceneTiles(next.packed)[0] : undefined;
                    const b = to ? project(to.x + 0.5, to.y + 0.5) : undefined;
                    if (a && b) {
                        frame.shapes.push({ points: [a, b], stroke: color, width: 2, closed: false });
                        const head = arrows && (
                            i + 1 === path.length - 1
                            || directionChanges(path[i].packed, next.packed, path[i + 2].packed)
                        );
                        if (head) {
                            const poly = arrowHeadPolygon(a[0], a[1], b[0], b[1], 12);
                            if (poly) frame.shapes.push({ points: poly, fill: color });
                        }
                    }
                    pushCounter(i, a);
                }
                pushTransportInfo(i, tiles);
            }
        } else if (style === "TURN_MARKERS") {
            for (let i = 0; i < path.length; i++) {
                const tiles = sceneTiles(path[i].packed);
                const isTurn = i === 0
                    || i === path.length - 1
                    || directionChanges(path[i - 1].packed, path[i].packed, path[i + 1].packed)
                    || (path[i + 1]?.transport ?? -1) >= 0;
                if (isTurn) {
                    for (const tile of tiles) {
                        const poly = tilePoly(tile.x, tile.y);
                        if (poly) frame.shapes.push({ points: poly, fill: color });
                        const here = project(tile.x + 0.5, tile.y + 0.5);
                        if (here) {
                            if (i + 1 < path.length) {
                                const nextTile = sceneTiles(path[i + 1].packed)[0];
                                const nextPt = nextTile ? project(nextTile.x + 0.5, nextTile.y + 0.5) : undefined;
                                const head = nextPt ? arrowHeadPolygon(here[0], here[1], nextPt[0], nextPt[1], 8) : undefined;
                                if (head) frame.shapes.push({ points: head, fill: textRgba });
                            } else {
                                frame.shapes.push({ points: circlePolygon(here[0], here[1], 5), stroke: textRgba, width: 1.5, closed: true });
                            }
                        }
                        pushCounter(i, here);
                    }
                }
                pushTransportInfo(i, tiles);
            }
        } else if (style === "TRACER") {
            // Faint polyline under the moving marker so the full route stays readable.
            const tracerLineColor = argbToRgba(halfAlpha(halfAlpha(pathArgb)));
            for (let i = 0; i < path.length; i++) {
                const tiles = sceneTiles(path[i].packed);
                for (const tile of tiles) {
                    const a = project(tile.x + 0.5, tile.y + 0.5);
                    const next = path[i + 1];
                    const to = next ? sceneTiles(next.packed)[0] : undefined;
                    const b = to ? project(to.x + 0.5, to.y + 0.5) : undefined;
                    if (a && b) {
                        frame.shapes.push({ points: [a, b], stroke: tracerLineColor, width: 2, closed: false });
                    }
                    pushCounter(i, a);
                }
                pushTransportInfo(i, tiles);
            }
            if (path.length > 0) {
                const tracerIndex = computeTracerIndex(path.length, this.now());
                const tracerTile = sceneTiles(path[tracerIndex].packed)[0];
                const current = tracerTile ? project(tracerTile.x + 0.5, tracerTile.y + 0.5) : undefined;
                if (current) {
                    frame.shapes.push({ points: circlePolygon(current[0], current[1], 6), fill: fullColor });
                    if (tracerIndex + 1 < path.length) {
                        const nextTile = sceneTiles(path[tracerIndex + 1].packed)[0];
                        const nextPt = nextTile ? project(nextTile.x + 0.5, nextTile.y + 0.5) : undefined;
                        const head = nextPt ? arrowHeadPolygon(current[0], current[1], nextPt[0], nextPt[1], 10) : undefined;
                        if (head) frame.shapes.push({ points: head, fill: fullColor });
                    }
                }
            }
        } else if (style === "SPRITE_MARKERS") {
            const sprites = (frame.sprites ??= []);
            for (let i = 0; i < path.length; i++) {
                const tiles = sceneTiles(path[i].packed);
                const isMarker = i % SPRITE_STRIDE === 0 || i === path.length - 1;
                if (isMarker) {
                    const isDestination = i === path.length - 1;
                    for (const tile of tiles) {
                        const center = project(tile.x + 0.5, tile.y + 0.5);
                        if (center) {
                            sprites.push({
                                x: center[0],
                                y: center[1],
                                itemId: SPRITE_ITEM_ID,
                                scale: isDestination ? 1.5 : 1,
                                fallbackPoints: circlePolygon(center[0], center[1], isDestination ? 6 : 4, 8),
                                fallbackFill: fullColor,
                            });
                            if (isDestination) {
                                frame.shapes.push({
                                    points: circlePolygon(center[0], center[1], 10),
                                    stroke: textRgba,
                                    width: 1.5,
                                    closed: true,
                                });
                            }
                            pushCounter(i, center);
                        }
                    }
                }
                pushTransportInfo(i, tiles);
            }
        } else {
            // Default: TILES
            for (let i = 0; i < path.length; i++) {
                const tiles = sceneTiles(path[i].packed);
                for (const tile of tiles) {
                    const poly = tilePoly(tile.x, tile.y);
                    if (poly) frame.shapes.push({ points: poly, fill: color });
                    pushCounter(i, project(tile.x + 0.5, tile.y + 0.5));
                }
                pushTransportInfo(i, tiles);
            }
        }

        // Upstream commit 7132de3: draw the bank pick-up label ONCE per bank visit even when
        // multiple path steps (pre-bank CARRIED + post-bank BANKED) sit on the bank tile.
        if (bankPickupHint) {
            const bankTile = sceneTiles(bankPickupHint.tile)[0];
            const center = bankTile ? project(bankTile.x + 0.5, bankTile.y + 0.5) : undefined;
            if (center) {
                frame.texts.push({
                    text: bankPickupHint.label,
                    x: center[0],
                    y: center[1],
                    lift: 14,
                    color: textColor,
                });
            }
        }

        // Upstream drawTeleportPulseOnce: pulsing diamond rings on the origin tile of the first teleport edge.
        if (plugin.setting("showTeleportPulse") && plugin.isDone() && !plugin.isPathUnreachable()) {
            const teleportOrigin = findFirstTeleportOrigin(path, plugin.transports);
            if (teleportOrigin !== undefined) {
                const nowMs = this.now();
                const pulseArgb = Number(plugin.setting("colourTeleportPulse") ?? 0xffffaa00) >>> 0;
                let drewPulse = false;
                for (const tile of sceneTiles(teleportOrigin)) {
                    const poly = tilePoly(tile.x, tile.y);
                    if (!poly) continue;
                    for (const ring of computeTeleportPulseRings(poly, nowMs, pulseArgb)) {
                        frame.shapes.push({
                            points: ring.points,
                            stroke: ring.stroke,
                            width: ring.width,
                            closed: true,
                        });
                        drewPulse = true;
                    }
                }
                if (drewPulse) {
                    frame.pulsePhase = Math.floor(Math.max(0, nowMs)) % TELEPORT_PULSE_PERIOD_MS;
                }
            }
        }

        // drawUnreachedTargets: the targets the path doesn't end on, in the calculating colour.
        const end = path.length > 0 ? path[path.length - 1].packed : undefined;
        const calculating = argbToRgba(halfAlpha(Number(plugin.setting("colourPathCalculating")) >>> 0));
        for (const target of search.targets) {
            if (end === undefined || target === end) continue;
            for (const tile of sceneTiles(target)) {
                const poly = tilePoly(tile.x, tile.y);
                if (poly) frame.shapes.push({ points: poly, fill: calculating });
            }
        }

        if (plugin.isPathUnreachable() && plugin.setting("showUnreachableText")) {
            const c = project(player.x + 0.5, player.y + 0.5);
            if (c) frame.texts.push({ text: String(plugin.setting("unreachableText")), x: c[0], y: c[1], lift: 20, color: textColor });
        }
    }
}

/**
 * PathMinimapOverlay (ABOVE_WIDGETS): each path tile on the player's plane as a filled square,
 * plus an off-minimap directional arrow at the edge pointing toward the next off-minimap waypoint/target.
 */
export class PathMinimapOverlay extends FrameOverlay {
    private readonly now: () => number;

    constructor(plugin: ShortestPathPlugin, options?: { now?: () => number }) {
        super(plugin);
        this.now = options?.now ?? (() => performance.now());
    }

    protected fill(frame: Frame): void {
        const plugin = this.plugin;
        const search = plugin.activeSearch;
        const minimap = plugin.getClient().minimapGeometry;
        const player = plugin.playerTile();
        if (!search || !minimap || !player || !plugin.setting("drawMinimap")) return;
        if (this.now() - minimap.drawnAt >= 500 || minimap.plane !== player.plane) return;

        const waypoints: { x: number; y: number; plane: number }[] = [];
        const square = (packed: number, rgba: Rgba, trackWaypoint: boolean) => {
            for (const tile of plugin.toLocalInstance(packed)) {
                if (tile.plane !== player.plane) continue;
                if (trackWaypoint) waypoints.push(tile);
                const poly: Point[] = [];
                let visible = true;
                for (const [cx, cy] of [[tile.x, tile.y], [tile.x, tile.y + 1], [tile.x + 1, tile.y + 1], [tile.x + 1, tile.y]] as const) {
                    const p = minimap.worldToMinimap(cx, cy);
                    if (!p) {
                        visible = false;
                        break;
                    }
                    poly.push([p[0], p[1]]);
                }
                if (visible) frame.shapes.push({ points: poly, fill: rgba });
            }
        };
        const color = argbToRgba(plugin.pathColor());
        for (const step of search.path) square(step.packed, color, true);
        const end = search.path.length > 0 ? search.path[search.path.length - 1].packed : undefined;
        const calculating = argbToRgba(Number(plugin.setting("colourPathCalculating")) >>> 0);
        for (const target of search.targets) {
            if (end !== undefined && target !== end) square(target, calculating, true);
            else if (end === undefined) {
                for (const tile of plugin.toLocalInstance(target)) {
                    if (tile.plane === player.plane) waypoints.push(tile);
                }
            }
        }

        const arrow = computeOffMinimapArrow(waypoints, player.plane, minimap);
        if (arrow) {
            frame.shapes.push({
                points: arrow.points,
                fill: color,
                stroke: [0, 0, 0, 1],
                width: 1.5,
                closed: true,
            });
        }
    }
}

/** Clips a segment to a rect (Liang-Barsky); undefined when it lies outside. */
function clipSegment(ax: number, ay: number, bx: number, by: number, r: { x: number; y: number; w: number; h: number }): [Point, Point] | undefined {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const edges: [number, number][] = [[-dx, ax - r.x], [dx, r.x + r.w - ax], [-dy, ay - r.y], [dy, r.y + r.h - ay]];
    for (const [p, q] of edges) {
        if (p === 0) {
            if (q < 0) return undefined;
            continue;
        }
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
        if (t0 > t1) return undefined;
    }
    return [[ax + t0 * dx, ay + t0 * dy], [ax + t1 * dx, ay + t1 * dy]];
}

/**
 * PathMapOverlay: each path tile as a tile-sized square in the path colour (or compressed
 * directional arrow segments when `pathStyle === "ARROW_LINE"`), a dashed line across each
 * transport jump, unreached targets in the calculating colour, and upstream's `marker.png`
 * target marker (falling back to a diamond outline while loading or in headless tests).
 */
export function drawWorldMapPath(plugin: ShortestPathPlugin, context: WorldMapOverlayContext): void {
    const glr = context.renderer as any;
    const bounds = context.bounds;
    const w = Math.max(2, context.pixelsPerTileX);
    const h = Math.max(2, context.pixelsPerTileY);
    const tileRect = (packed: number) => {
        const p = context.worldToScreen(unpackWorldX(packed), unpackWorldY(packed), unpackWorldPlane(packed));
        return p ? { x: p.x, y: p.y - context.pixelsPerTileY, cx: p.x + context.pixelsPerTileX / 2, cy: p.y - context.pixelsPerTileY / 2 } : undefined;
    };
    const fillTile = (packed: number, rgba: Rgba) => {
        const r = tileRect(packed);
        if (!r) return;
        const x0 = Math.max(bounds.x, r.cx - w / 2), y0 = Math.max(bounds.y, r.cy - h / 2);
        const x1 = Math.min(bounds.x + bounds.w, r.cx + w / 2), y1 = Math.min(bounds.y + bounds.h, r.cy + h / 2);
        if (x1 > x0 && y1 > y0) glr.drawRect(x0, y0, x1 - x0, y1 - y0, rgba);
    };
    const dashed = (from: number, to: number, rgba: Rgba, arrowHead = false) => {
        const a = tileRect(from), b = tileRect(to);
        if (!a || !b) return;
        const length = Math.hypot(b.cx - a.cx, b.cy - a.cy);
        for (let s = 0; s < length; s += 18) {
            const e = Math.min(length, s + 9);
            const segment = clipSegment(a.cx + (b.cx - a.cx) * s / length, a.cy + (b.cy - a.cy) * s / length,
                a.cx + (b.cx - a.cx) * e / length, a.cy + (b.cy - a.cy) * e / length, bounds);
            if (segment) glr.drawPolyline(segment, 1, rgba, false);
        }
        if (arrowHead && length >= 10) {
            const clipped = clipSegment(a.cx, a.cy, b.cx, b.cy, bounds);
            if (clipped) {
                const head = arrowHeadPolygon(clipped[0][0], clipped[0][1], clipped[1][0], clipped[1][1], 7);
                if (head) glr.drawPolygon?.(head, rgba);
            }
        }
    };

    if (plugin.setting("drawTransports")) {
        for (const [index, transport] of plugin.transports.entries()) {
            if (transport.origin === -1 || transport.type.isTeleport) continue;
            const a = tileRect(transport.origin), b = tileRect(transport.destination);
            if (!a || !b) continue;
            const segment = clipSegment(a.cx, a.cy, b.cx, b.cy, bounds);
            if (segment) glr.drawPolyline(segment, 1, plugin.usableTransports.has(index) ? [1, 1, 1, 1] : [1, 0.78, 0, 1], false);
        }
    }

    const search = plugin.activeSearch;
    if (!search) return;
    const color = argbToRgba(plugin.pathColor());
    const path = search.path;
    const style = String(plugin.setting("pathStyle") ?? "TILES");

    if (style === "ARROW_LINE" && path.length > 1) {
        let i = 0;
        while (i < path.length - 1) {
            const from = path[i].packed;
            const next = path[i + 1].packed;
            if (distanceBetween(from, next) > 1) {
                dashed(from, next, color, true);
                i++;
                continue;
            }
            const dx = unpackWorldX(next) - unpackWorldX(from);
            const dy = unpackWorldY(next) - unpackWorldY(from);
            let j = i + 1;
            while (j < path.length - 1) {
                const a = path[j].packed;
                const b = path[j + 1].packed;
                if (
                    distanceBetween(a, b) > 1
                    || unpackWorldX(b) - unpackWorldX(a) !== dx
                    || unpackWorldY(b) - unpackWorldY(a) !== dy
                ) {
                    break;
                }
                j++;
            }
            const r1 = tileRect(from);
            const r2 = tileRect(path[j].packed);
            if (r1 && r2) {
                const segment = clipSegment(r1.cx, r1.cy, r2.cx, r2.cy, bounds);
                if (segment) {
                    glr.drawPolyline(segment, 2, color, false);
                    if (Math.hypot(segment[1][0] - segment[0][0], segment[1][1] - segment[0][1]) >= 10) {
                        const head = arrowHeadPolygon(segment[0][0], segment[0][1], segment[1][0], segment[1][1], 7);
                        if (head) glr.drawPolygon?.(head, color);
                    }
                }
            }
            i = j;
        }
    } else {
        for (let i = 0; i < path.length; i++) {
            const point = path[i].packed;
            if (i > 0 && distanceBetween(point, path[i - 1].packed) > 1) dashed(path[i - 1].packed, point, color);
            fillTile(point, color);
        }
    }

    const end = path.length > 0 ? path[path.length - 1].packed : undefined;
    const calculating = argbToRgba(Number(plugin.setting("colourPathCalculating")) >>> 0);
    const marker = getTargetMarkerCanvas();
    const canDrawMarkerTexture = !!marker
        && typeof glr.createTextureFromCanvas === "function"
        && typeof glr.drawTexture === "function";

    for (const target of search.targets) {
        if (end !== undefined && target !== end) fillTile(target, calculating);
        const r = tileRect(target);
        if (!r) continue;
        if (canDrawMarkerTexture) {
            if (r.cx >= bounds.x && r.cy >= bounds.y && r.cx <= bounds.x + bounds.w && r.cy <= bounds.y + bounds.h) {
                const tex = glr.createTextureFromCanvas("shortestpath:marker", marker);
                const mw = tex.w || marker.width || 37;
                const mh = tex.h || marker.height || 37;
                glr.drawTexture(tex, Math.round(r.cx - mw / 2), Math.round(r.cy - mh / 2), mw, mh);
            }
        } else {
            // Fallback target marker: diamond outline while marker.png loads or in headless tests.
            const size = Math.max(6, w * 1.5);
            const diamond: Point[] = [[r.cx, r.cy - size], [r.cx + size, r.cy], [r.cx, r.cy + size], [r.cx - size, r.cy]];
            if (diamond.every(([x, y]) => x >= bounds.x && y >= bounds.y && x <= bounds.x + bounds.w && y <= bounds.y + bounds.h)) {
                glr.drawPolyline(diamond, 2, color, true);
            }
        }
    }
}
