import { sceneScale } from "@runelite/client/ui/overlay/SceneOverlayText";
import { hintArrow } from "../../HintArrow";
import type { MinimapGeometry, SceneGeometry } from "../../scene/SceneGeometry";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";
import { argbToRgba, clickbox, locsOf, resolveStepTargets, type OverlaySource } from "./QuestHelperOverlays";
import type { HelperNpc, HelperStep, HelperTarget, ReadonlyClientSnapshot } from "./QuestHelperProtocol";

type Rgba = [number, number, number, number];
type Point = [number, number];
/** A world arrow's target point and how far above it the tip sits, in game pixels (scaled when drawn). */
export type ArrowTip = [x: number, y: number, lift: number];
type Rect = { x: number; y: number; w: number; h: number };
export type Line = { x1: number; y1: number; x2: number; y2: number };
export type ArrowPolygon = { points: Point[]; color: Rgba };

/** The settings the arrows read (QuestHelperConfig). */
export type ArrowSettings = { targetOverlayColor: number; showMiniMapArrow: boolean; haveMinimapArrowFlash: boolean; showWorldMapPoint: boolean };

/** DetailedQuestStep: currentRender counts game ticks modulo this; arrows show while it is below half. */
export const MAX_RENDER_SIZE = 4;
/** NpcStep.ARROW_SHIFT_Y: the world arrow's tip sits this far above the NPC's hull. */
const ARROW_SHIFT_Y = 15;
/** DirectionArrow.getMaxMinimapDrawDistance at the default minimap zoom (64 / 4.0). */
const MAX_MINIMAP_DRAW_DISTANCE = 16;
const BLACK: Rgba = [0, 0, 0, 1];
/** The loaded scene's width in tiles (LocalPoint.fromWorld is null outside it). */
const SCENE_SIZE = 104;

/** A line drawn with Java's BasicStroke(width): a rectangle with square caps. */
function stroke(line: Line, width: number, color: Rgba): ArrowPolygon {
    const dx = line.x2 - line.x1, dy = line.y2 - line.y1;
    const length = Math.hypot(dx, dy) || 1;
    const h = width / 2, ux = (dx / length) * h, uy = (dy / length) * h;
    const ax = line.x1 - ux, ay = line.y1 - uy, bx = line.x2 + ux, by = line.y2 + uy;
    return { color, points: [[ax - uy, ay + ux], [bx - uy, by + ux], [bx + uy, by - ux], [ax + uy, ay - ux]] };
}

/** DirectionArrow.drawWorldArrowHead: a triangle at the line's end, pointing along it. */
function head(line: Line, height: number, width: number, color: Rgba, scale: number): ArrowPolygon {
    const angle = Math.atan2(line.y2 - line.y1, line.x2 - line.x1) - Math.PI / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const corners: Point[] = [[0, 6 + height], [-6 - width, -1 - height], [6 + width, -1 - height]];
    return { color, points: corners.map(([x, y]) => [line.x2 + (x * cos - y * sin) * scale, line.y2 + (x * sin + y * cos) * scale]) };
}

/**
 * DirectionArrow.drawArrow: the line and head in black, then the line 3px thinner and the head
 * 2px smaller in the colour. Sizes are game pixels; `scale` is device pixels per game pixel.
 */
export function arrowPolygons(line: Line, color: Rgba, width: number, tipHeight: number, tipWidth: number, scale: number): ArrowPolygon[] {
    return [
        stroke(line, width * scale, BLACK), head(line, tipHeight, tipWidth, BLACK, scale),
        stroke(line, (width - 3) * scale, color), head(line, tipHeight - 2, tipWidth - 2, color, scale),
    ];
}

/** DirectionArrow.drawWorldArrow: a 13px arrow pointing down at (x, y). */
export function worldArrow(x: number, y: number, color: Rgba, scale: number): ArrowPolygon[] {
    return arrowPolygons({ x1: x, y1: y - 13 * scale, x2: x, y2: y }, color, 9, 4, 5, scale);
}

/** DirectionArrow.drawMinimapArrow. */
export function minimapArrow(line: Line, color: Rgba, scale: number): ArrowPolygon[] {
    return arrowPolygons(line, color, 6, 2, 2, scale);
}

/** renderMinimapArrowFromLocal: an arrow pointing down at a minimap point, 8px above it. */
export function aboveLine(x: number, y: number, scale: number): Line {
    return { x1: x, y1: y - 18 * scale, x2: x, y2: y - 8 * scale };
}

/** DirectionArrow.getLine: from 55px to 65px out from the player, towards the destination. */
export function ringLine(player: Point, destination: Point, scale: number): Line {
    const angle = Math.atan2(destination[1] - player[1], player[0] - destination[0]);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return {
        x1: player[0] - cos * 55 * scale, y1: player[1] + sin * 55 * scale,
        x2: player[0] - cos * 65 * scale, y2: player[1] + sin * 65 * scale,
    };
}

/** The step's own target: what upstream's step class and defined point were (not marked tiles). */
function mainTarget(step: HelperStep): HelperTarget | undefined {
    return step.targets.find((t) => !t.marked && t.kind !== "widget");
}

const definedPoint = (target: HelperTarget | undefined) =>
    target && Number.isInteger(target.x) && Number.isInteger(target.y) && Number.isInteger(target.plane)
        ? { x: target.x!, y: target.y!, plane: target.plane! } : undefined;

/** client.getHintArrowNpc(): the NPC the game's own hint arrow points at. */
const hintedNpc = (npcs: readonly HelperNpc[]) => hintArrow.type === 1 && npcs.some((npc) => npc.index === hintArrow.npcId);

function npcCentre(client: any, npc: HelperNpc): Point {
    const ecs = client?.npcEcs;
    return ecs && typeof ecs.getWorldX === "function"
        ? [ecs.getWorldX(npc.ecsIndex) / 128, ecs.getWorldY(npc.ecsIndex) / 128]
        : [npc.x + 0.5, npc.y + 0.5];
}

function playerCentre(client: any, snapshot: ReadonlyClientSnapshot): Point {
    const ecs = client?.playerEcs;
    const index = ecs?.getIndexForServerId?.(client.controlledPlayerServerId);
    if (index !== undefined && index >= 0) return [ecs.getX(index) / 128, ecs.getY(index) / 128];
    return [snapshot.localPlayer.x + 0.5, snapshot.localPlayer.y + 0.5];
}

/** ObjectStep.closestObject: the step's object nearest the player, with its model points. */
function closestLoc(step: HelperStep, snapshot: ReadonlyClientSnapshot, geom: SceneGeometry) {
    const player = snapshot.localPlayer;
    let best: { tileX: number; tileY: number; points: ReadonlyArray<readonly [number, number, number]> } | undefined;
    let bestDistance = Infinity;
    for (const loc of locsOf(resolveStepTargets(step, snapshot).objects, geom)) {
        const distance = Math.hypot(loc.tileX - player.x, loc.tileY - player.y);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = { tileX: loc.tileX, tileY: loc.tileY, points: (geom.locModelPoints(loc) ?? []).flat() };
        }
    }
    return best;
}

/** Where the world arrows point, in device pixels, with each tip's lift in game pixels
 *  (QuestStep.renderArrow and its overrides). RuneLite draws in game pixels and stretches the frame,
 *  so the lift scales with the arrow. */
export function worldArrowTips(step: HelperStep, snapshot: ReadonlyClientSnapshot, geom: SceneGeometry, client: any): ArrowTip[] {
    const main = mainTarget(step);
    const plane = snapshot.plane;
    // Perspective.getCanvasTilePoly(client, point, 30): the middle of the tile raised 30 units.
    const tileCentre = (x: number, y: number): ArrowTip | undefined => {
        const xs: number[] = [], ys: number[] = [];
        for (const [cx, cy] of [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]) {
            const p = geom.worldToScreen(cx, geom.tileHeight(cx, cy, plane, x + 0.5, y + 0.5) - 30 / 128, cy);
            if (!p) return undefined;
            xs.push(p[0]); ys.push(p[1]);
        }
        return [Math.floor(Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) / 2), Math.floor(Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) / 2), 0];
    };
    // DetailedQuestStep.renderArrow: the defined point, unless the step hides its arrow.
    const detailed = (): ArrowTip[] => {
        const point = definedPoint(main);
        if (!point || step.hideWorldArrow || point.plane !== plane) return [];
        const tip = tileCentre(point.x, point.y);
        return tip ? [tip] : [];
    };
    const bounds = (points: Point[]) => {
        const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
        return { cx: Math.floor((Math.min(...xs) + Math.max(...xs)) / 2), minY: Math.min(...ys) };
    };
    const project = (points: ReadonlyArray<readonly [number, number, number]>) =>
        points.map(([x, h, y]) => geom.worldToScreen(x, h, y)).filter((p): p is readonly [number, number] => !!p).map((p) => [p[0], p[1]] as Point);
    switch (main?.kind) {
        case "npc": {
            const npcs = resolveStepTargets(step, snapshot).npcs;
            if (!npcs.length) return detailed();
            if (step.hideWorldArrow || hintedNpc(npcs)) return [];
            const hull = project(geom.npcModelPoints(npcs[0].ecsIndex, npcs[0].index) ?? []);
            if (hull.length < 3) return [];
            const b = bounds(hull);
            return [[b.cx, b.minY, ARROW_SHIFT_Y]];
        }
        case "object": {
            const loc = closestLoc(step, snapshot, geom);
            if (!loc || step.hideWorldArrow) return [];
            const box = loc.points.length ? clickbox(geom, loc.points) : undefined;
            if (!box) return [];
            const b = bounds(box);
            return [[b.cx, b.minY, 20]];
        }
        case "item":
            // ItemStep.renderArrow: every ground item of the step, whatever hideWorldArrow says.
            return resolveStepTargets(step, snapshot).items.map((item) => tileCentre(item.x, item.y)).filter((p): p is ArrowTip => !!p);
        default:
            return detailed();
    }
}

/** The minimap arrows (QuestStep.renderMinimapArrow and its overrides), in device pixels. */
export function minimapArrowLines(step: HelperStep, snapshot: ReadonlyClientSnapshot, minimap: MinimapGeometry, geom: SceneGeometry | undefined, client: any): Line[] {
    const main = mainTarget(step);
    // renderMapArrows returns without a map point, which only a defined point makes.
    const point = definedPoint(main);
    if (!point) return [];
    const scale = minimap.scale;
    const player = snapshot.localPlayer;
    const centre = playerCentre(client, snapshot);
    const far = (x: number, y: number, plane: number) => plane !== player.plane || Math.max(Math.abs(x - player.x), Math.abs(y - player.y)) >= MAX_MINIMAP_DRAW_DISTANCE;
    // QuestPerspective.getMinimapPoint: no ring arrow when only one of the player and the target is on
    // the world map's surface (say, a dungeon target seen from above ground)...
    const area = client?.worldMapState?.currentArea ?? client?.worldMapState?.mainArea;
    const onSurface = (x: number, y: number): boolean | undefined => area?.containsPosition?.(x, y);
    // createMinimapDirectionArrow: on a ring around the player, towards the destination.
    const ring = (x: number, y: number): Line[] => {
        if (onSurface(player.x, player.y) !== onSurface(x, y)) return [];
        const dx = x - player.x, dy = y - player.y, max = Math.max(Math.abs(dx), Math.abs(dy));
        // ...nor when the target is straight above or below the player (maxDistance == 0).
        if (!max) return [];
        const from = minimap.worldToMinimap(centre[0], centre[1]);
        const toward = minimap.worldToMinimap(centre[0] + (dx / max) * 2, centre[1] + (dy / max) * 2);
        return from && toward ? [ringLine([from[0], from[1]], [toward[0], toward[1]], scale)] : [];
    };
    // renderMinimapArrowFromLocal: over the point when it is near, else on the ring.
    const fromLocal = (fineX: number, fineY: number, tileX: number, tileY: number, plane: number): Line[] => {
        if (far(tileX, tileY, plane)) return ring(tileX, tileY);
        const p = minimap.worldToMinimap(fineX, fineY);
        return p ? [aboveLine(p[0], p[1], scale)] : [];
    };
    // DetailedQuestStep.renderMinimapArrow: the defined point if it is in the scene, else on the ring when far.
    const detailed = (): Line[] => {
        const inScene = point.plane === snapshot.plane && point.x - snapshot.baseX >= 0 && point.x - snapshot.baseX < SCENE_SIZE && point.y - snapshot.baseY >= 0 && point.y - snapshot.baseY < SCENE_SIZE;
        if (inScene) return fromLocal(point.x + 0.5, point.y + 0.5, point.x, point.y, point.plane);
        return far(point.x, point.y, point.plane) ? ring(point.x, point.y) : [];
    };
    if (main!.kind === "npc") {
        const npcs = resolveStepTargets(step, snapshot).npcs;
        if (hintedNpc(npcs)) return [];
        if (npcs.length) {
            const [x, y] = npcCentre(client, npcs[0]);
            const p = minimap.worldToMinimap(x, y);
            if (p) return [aboveLine(p[0], p[1], scale)];
        }
        return detailed();
    }
    if (main!.kind === "object" && geom) {
        const loc = closestLoc(step, snapshot, geom);
        if (loc) {
            const xs = loc.points.map((p) => p[0]), ys = loc.points.map((p) => p[2]);
            const x = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : loc.tileX + 0.5;
            const y = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : loc.tileY + 0.5;
            // Upstream measures the 16-tile distance from the object's centre, not its south-west tile.
            return fromLocal(x, y, Math.floor(x), Math.floor(y), snapshot.plane);
        }
    }
    return detailed();
}

function drawPolygons(context: WidgetOverlayDrawContext, polygons: readonly ArrowPolygon[]): Rect[] {
    const glr: any = context.renderer;
    const rects: Rect[] = [];
    for (const polygon of polygons) {
        glr.drawPolygon?.(polygon.points, polygon.color);
        const xs = polygon.points.map((p) => p[0]), ys = polygon.points.map((p) => p[1]);
        const x = Math.floor(Math.min(...xs)) - 1, y = Math.floor(Math.min(...ys)) - 1;
        rects.push({ x, y, w: Math.ceil(Math.max(...xs)) + 1 - x, h: Math.ceil(Math.max(...ys)) + 1 - y });
    }
    return rects;
}

const signatureOf = (values: unknown[], color: number) => (values.length ? JSON.stringify([values, color]) : "");

/**
 * QuestHelperWorldArrowOverlay (ABOVE_SCENE): the flashing arrow over the step's target, shown
 * for two game ticks out of four.
 */
export class QuestHelperWorldArrowOverlay implements WidgetOverlay {
    readonly drawBelowWidgets = true;
    private tips?: ArrowTip[];

    constructor(private readonly source: OverlaySource, private readonly settings: () => ArrowSettings, private readonly render: () => number) {}

    private build(): ArrowTip[] {
        const step = this.source.step(), snapshot = this.source.snapshot(), client = this.source.client();
        const geom: SceneGeometry | undefined = client?.sceneGeometry;
        if (!this.source.active() || !step || !snapshot || !geom || !this.settings().showMiniMapArrow) return [];
        if (this.render() >= MAX_RENDER_SIZE / 2) return [];
        return worldArrowTips(step, snapshot, geom, client);
    }

    signature(): string {
        this.tips = this.build();
        return signatureOf(this.tips.map(([x, y, lift]) => [Math.round(x), Math.round(y), lift]), this.settings().targetOverlayColor);
    }

    draw(context: WidgetOverlayDrawContext): Rect[] {
        const tips = this.tips ?? this.build();
        this.tips = undefined;
        const color = argbToRgba(this.settings().targetOverlayColor);
        const scale = sceneScale(context);
        return drawPolygons(context, tips.flatMap(([x, y, lift]) => worldArrow(x, y - lift * scale.y, color, scale.x)));
    }
}

/**
 * QuestHelperMinimapOverlay (ALWAYS_ON_TOP): the minimap arrow over the target, or on a ring
 * round the player when it is far. It flashes with the world arrow unless haveMinimapArrowFlash is off.
 */
export class QuestHelperMinimapArrowOverlay implements WidgetOverlay {
    private lines?: Line[];

    constructor(private readonly source: OverlaySource, private readonly settings: () => ArrowSettings, private readonly render: () => number) {}

    private build(): Line[] {
        const step = this.source.step(), snapshot = this.source.snapshot(), client = this.source.client();
        const minimap: MinimapGeometry | undefined = client?.minimapGeometry;
        const s = this.settings();
        if (!this.source.active() || !step || !snapshot || !minimap || !s.showMiniMapArrow || !s.showWorldMapPoint) return [];
        if (performance.now() - minimap.drawnAt >= 500) return [];
        if (this.render() >= MAX_RENDER_SIZE / 2 && s.haveMinimapArrowFlash) return [];
        return minimapArrowLines(step, snapshot, minimap, client?.sceneGeometry, client);
    }

    signature(): string {
        this.lines = this.build();
        return signatureOf(this.lines.map((l) => [l.x1, l.y1, l.x2, l.y2].map(Math.round)), this.settings().targetOverlayColor);
    }

    draw(context: WidgetOverlayDrawContext): Rect[] {
        const lines = this.lines ?? this.build();
        this.lines = undefined;
        const color = argbToRgba(this.settings().targetOverlayColor);
        const scale = this.source.client()?.minimapGeometry?.scale ?? 1;
        return drawPolygons(context, lines.flatMap((line) => minimapArrow(line, color, scale)));
    }
}
