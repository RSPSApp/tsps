import { Polygon, type Shape, Shapes } from "@runelite/awt/Shapes";
import { ClientState } from "../../game/ClientState";
import type { MinimapGeometry, SceneGeometry } from "../../game/scene/SceneGeometry";
import { convexHull } from "../impl/convexHull";
import { type Box, clipToConvex, rectangleUnion } from "../impl/rectangleUnion";
import type { NPC } from "./Client";
import type { Model } from "./Model";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { Point } from "./Point";
import { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "./WorldView";

/** Local units a tile (RuneLite's Perspective.LOCAL_TILE_SIZE). */
export const LOCAL_TILE_SIZE = 128;
/** What `modelToCanvas` gives for a point behind the camera (Java's Integer.MIN_VALUE). */
export const BEHIND_CAMERA = -0x80000000;
/** How far around a model's faces a click still hits it, in pixels. */
const CLICK_MARGIN = 5;

/** The engine state RuneLite's Perspective needs: the renderer's scene geometry and the minimap. */
export interface PerspectiveClient {
    sceneGeometry?: SceneGeometry;
    minimapGeometry?: MinimapGeometry;
    npcEcs?: { getEcsIdForServer(serverId: number): number | undefined; getWorldX(id: number): number; getWorldY(id: number): number; getLevel(id: number): number; getNpcTypeId(id: number): number };
    camera?: { viewportXOffset: number; viewportYOffset: number; viewportWidth: number; viewportHeight: number };
    npcTypeLoader?: { load(id: number): { size?: number } | undefined };
}

const toPoint = (p: readonly [number, number] | undefined): Point | null => (p ? new Point(p[0], p[1]) : null);

/** A place on the main scene in fractional world tiles. */
type Place = { x: number; y: number; plane: number };

/** A tile's centre, or a LocalPoint as it is, on the player's plane. Points on a boat have no place here. */
function placeOf(point: WorldPoint | LocalPoint): Place | null {
    if (!(point instanceof LocalPoint)) return { x: point.getX() + 0.5, y: point.getY() + 0.5, plane: point.getPlane() };
    if (point.worldView !== TOPLEVEL_WORLD_VIEW) return null;
    return { x: ClientState.baseX + point.x / LOCAL_TILE_SIZE, y: ClientState.baseY + point.y / LOCAL_TILE_SIZE, plane: ClientState.plane };
}

function project(client: PerspectiveClient, place: Place | null, zOffset: number): Point | null {
    const scene = client.sceneGeometry;
    if (!scene || !place) return null;
    // Scene heights are tiles, negative upwards; RuneLite's zOffset is in local units above the ground.
    const height = scene.tileHeight(place.x, place.y, place.plane) - zOffset / LOCAL_TILE_SIZE;
    return toPoint(scene.worldToScreen(place.x, height, place.y));
}

/** A size x size (or size x sizeY) tile area from its south-west corner. */
function areaPoly(client: PerspectiveClient, x: number, y: number, plane: number, size: number, sizeY = size, zOffset = 0): Polygon | null {
    const scene = client.sceneGeometry;
    if (!scene) return null;
    const corners: Array<[number, number]> = [[x, y], [x + size, y], [x + size, y + sizeY], [x, y + sizeY]];
    const out: Array<[number, number]> = [];
    for (const [cx, cy] of corners) {
        const p = scene.worldToScreen(cx, scene.tileHeight(cx, cy, plane) - zOffset / LOCAL_TILE_SIZE, cy);
        if (!p) return null;
        out.push([p[0], p[1]]);
    }
    return new Polygon(out);
}

/** A size x size tile area centred on a local point, as RuneLite measures it. */
function localAreaPoly(client: PerspectiveClient, point: LocalPoint, size: number): Polygon | null {
    const place = placeOf(point);
    return place && areaPoly(client, place.x - size / 2, place.y - size / 2, place.plane, size);
}

/** The tile's four corners on the canvas, or null off-screen. */
function getCanvasTilePoly(client: PerspectiveClient, point: LocalPoint): Polygon | null;
function getCanvasTilePoly(client: PerspectiveClient, point: WorldPoint, size?: number): Polygon | null;
function getCanvasTilePoly(client: PerspectiveClient, point: WorldPoint | LocalPoint, size = 1): Polygon | null {
    if (point instanceof LocalPoint) return localAreaPoly(client, point, 1);
    return areaPoly(client, point.getX(), point.getY(), point.getPlane(), size);
}

/** A size x size tile area: centred on a local point, or from its south-west world tile. */
function getCanvasTileAreaPoly(client: PerspectiveClient, point: LocalPoint, size: number): Polygon | null;
function getCanvasTileAreaPoly(client: PerspectiveClient, x: number, y: number, plane: number, size: number): Polygon | null;
function getCanvasTileAreaPoly(client: PerspectiveClient, point: LocalPoint, sizeX: number, sizeY: number, plane: number, zOffset: number): Polygon | null;
function getCanvasTileAreaPoly(client: PerspectiveClient, at: LocalPoint | number, sizeOrY: number, planeOrSizeY = 0, sizeOrPlane = 1, zOffset = 0): Polygon | null {
    if (typeof at === "number") return areaPoly(client, at, sizeOrY, planeOrSizeY, sizeOrPlane);
    if (planeOrSizeY === 0) return localAreaPoly(client, at, sizeOrY);
    const place = placeOf(at);
    return place && areaPoly(client, place.x - sizeOrY / 2, place.y - planeOrSizeY / 2, sizeOrPlane, sizeOrY, planeOrSizeY, zOffset);
}

/** The canvas point of a local point, or above a world tile's centre, `zOffset` local units up. */
function localToCanvas(client: PerspectiveClient, point: LocalPoint, plane: number, zOffset?: number): Point | null;
function localToCanvas(client: PerspectiveClient, point: WorldPoint, zOffset: number): Point | null;
/** The canvas point of local x, y and height (negative upwards). */
function localToCanvas(client: PerspectiveClient, x: number, y: number, z: number): Point | null;
function localToCanvas(client: PerspectiveClient, point: WorldPoint | LocalPoint | number, planeOrOffset: number, zOffset = 0): Point | null {
    if (typeof point === "number") return localToScreen(client, point, planeOrOffset, zOffset);
    const place = placeOf(point);
    if (!(point instanceof LocalPoint)) return project(client, place, planeOrOffset);
    return project(client, place && { ...place, plane: planeOrOffset }, zOffset);
}

function localToScreen(client: PerspectiveClient, x: number, y: number, z: number): Point | null {
    return toPoint(client.sceneGeometry?.worldToScreen(
        ClientState.baseX + x / LOCAL_TILE_SIZE, z / LOCAL_TILE_SIZE, ClientState.baseY + y / LOCAL_TILE_SIZE));
}

/** Arrays as a model has them, and those the canvas points go in. */
type Coordinates = ArrayLike<number>;
type CanvasPoints = { [index: number]: number };
type ModelPlace = [
    count: number, localX: number, localY: number, localZ: number, orientation: number,
    x3d: Coordinates, y3d: Coordinates, z3d: Coordinates, x2d: CanvasPoints, y2d: CanvasPoints,
];

/**
 * Where the first `count` points of a model are on the canvas, rounded, written into `x2d` and
 * `y2d`. Here Y is north and Z height, so pass `getVerticesX()`, `getVerticesZ()`, `getVerticesY()`.
 * A point behind the camera or on a boat's deck gives `BEHIND_CAMERA`.
 */
function modelToCanvas(client: PerspectiveClient, ...place: ModelPlace): void;
function modelToCanvas(client: PerspectiveClient, view: WorldView, ...place: ModelPlace): void;
function modelToCanvas(client: PerspectiveClient, ...args: ModelPlace | [WorldView, ...ModelPlace]): void {
    const view = typeof args[0] === "number" ? null : args[0];
    const [count, localX, localY, localZ, orientation, x3d, y3d, z3d, x2d, y2d] = (view ? args.slice(1) : args) as ModelPlace;
    const shown = !view || view.isTopLevel();
    const angle = orientation * Math.PI / 1024, sin = Math.sin(angle), cos = Math.cos(angle);
    for (let i = 0; i < count; i++) {
        const at = shown ? localToScreen(client, localX + x3d[i] * cos + y3d[i] * sin, localY + y3d[i] * cos - x3d[i] * sin, localZ + z3d[i]) : null;
        x2d[i] = at ? Math.round(at.x) : BEHIND_CAMERA;
        y2d[i] = at ? Math.round(at.y) : BEHIND_CAMERA;
    }
}

/** The corners of a model's box on the canvas, as one shape. */
function boxOnCanvas(client: PerspectiveClient, view: WorldView, model: Model, orientation: number, x: number, y: number, z: number): Polygon | null {
    const box = model.getAABB(orientation);
    const ends = (centre: number, extreme: number) => [centre - extreme, centre + extreme];
    const xs: number[] = [], ys: number[] = [], zs: number[] = [], x2d: number[] = [], y2d: number[] = [];
    for (const cornerX of ends(box.getCenterX(), box.getExtremeX())) {
        for (const cornerY of ends(box.getCenterZ(), box.getExtremeZ())) {
            for (const cornerZ of ends(box.getCenterY(), box.getExtremeY())) {
                xs.push(cornerX);
                ys.push(cornerY);
                zs.push(cornerZ);
            }
        }
    }
    modelToCanvas(client, view, 8, x, y, z, 0, xs, ys, zs, x2d, y2d);
    return convexHull(x2d.flatMap((at, i) => at === BEHIND_CAMERA ? [] : [[at, y2d[i]] as const]));
}

/** What surrounds each face that is drawn, on the canvas. */
function faceBoxes(client: PerspectiveClient, view: WorldView, model: Model, orientation: number, x: number, y: number, z: number): Box[] {
    const x2d: number[] = [], y2d: number[] = [];
    modelToCanvas(client, view, model.getVerticesCount(), x, y, z, orientation, model.getVerticesX(), model.getVerticesZ(), model.getVerticesY(), x2d, y2d);
    const { viewportXOffset: left = 0, viewportYOffset: top = 0, viewportWidth = Infinity, viewportHeight = Infinity } = client.camera ?? {};
    const first = model.getFaceIndices1(), second = model.getFaceIndices2(), third = model.getFaceIndices3(), colors = model.getFaceColors3();
    const boxes: Box[] = [];
    for (let face = 0; face < model.getFaceCount(); face++) {
        if (colors?.[face] === -2) continue;
        const a = first[face], b = second[face], c = third[face];
        const west = Math.min(x2d[a], x2d[b], x2d[c]);
        if (west === BEHIND_CAMERA) continue;
        const box: Box = [
            west - CLICK_MARGIN, Math.min(y2d[a], y2d[b], y2d[c]) - CLICK_MARGIN,
            Math.max(x2d[a], x2d[b], x2d[c]) + CLICK_MARGIN, Math.max(y2d[a], y2d[b], y2d[c]) + CLICK_MARGIN,
        ];
        if (box[2] >= left && box[0] <= left + viewportWidth && box[3] >= top && box[1] <= top + viewportHeight) boxes.push(box);
    }
    return boxes;
}

/** Where text's baseline starts so it is centred above a point. */
function getCanvasTextLocation(client: PerspectiveClient, graphics: Graphics2D, point: LocalPoint, text: string, zOffset: number): Point | null;
function getCanvasTextLocation(client: PerspectiveClient, point: WorldPoint, textWidth: number, zOffset: number): Point | null;
function getCanvasTextLocation(
    client: PerspectiveClient,
    ...args: [Graphics2D, LocalPoint, string, number] | [WorldPoint, number, number]
): Point | null {
    const [point, width, zOffset] = args.length === 4
        ? [args[1], args[0].getFontMetrics().stringWidth(args[2]), args[3]] as const
        : args;
    const p = project(client, placeOf(point), zOffset);
    return p ? new Point(p.x - Math.trunc(width / 2), p.y) : null;
}

/**
 * RuneLite's Perspective: tiles to canvas pixels through the active renderer. Methods take
 * RuneLite's LocalPoint, or a WorldPoint in the shorter forms plugins here already use.
 */
export const Perspective = {
    getCanvasTilePoly,
    getCanvasTileAreaPoly,
    localToCanvas,
    modelToCanvas,
    getCanvasTextLocation,

    /**
     * Where a click hits a model that stands at local x, y and height z: around its faces, but inside
     * its box. Null without a model or when none of it is in view. Part of it can lie outside the canvas.
     */
    getClickbox(client: PerspectiveClient, view: WorldView, model: Model | null, orientation: number, x: number, y: number, z: number): Shape | null {
        const box = model && boxOnCanvas(client, view, model, orientation, x, y, z);
        if (!box || model.useBoundingBox()) return box;
        const faces = faceBoxes(client, view, model, orientation, x, y, z);
        if (!faces.length) return null;
        return new Shapes(rectangleUnion(faces).flatMap((outline) => clipToConvex(outline, box) ?? []));
    },

    /**
     * The height an actor stands at: the highest ground under a square of `footprintSize` local
     * units around the point, or under the point alone for 0 (`Actor.getFootprintSize()`).
     */
    getFootprintTileHeight(client: PerspectiveClient, point: LocalPoint, plane: number, footprintSize: number): number {
        const scene = client.sceneGeometry, place = placeOf(point);
        if (!scene?.actorTileHeight || !place) return 0;
        const ground = scene.actorTileHeight;
        // All of it on the level the middle is on, also where a bridge ends beside it.
        const heightAt = (x: number, y: number): number =>
            Math.trunc(ground(ClientState.baseX + x / LOCAL_TILE_SIZE, ClientState.baseY + y / LOCAL_TILE_SIZE, plane, place.x, place.y) * LOCAL_TILE_SIZE);
        const half = Math.trunc(footprintSize / 2);
        const sides = (at: number): number[] => {
            const out = [at - half, at + half];
            for (let corner = (Math.floor((at - half) / LOCAL_TILE_SIZE) + 1) * LOCAL_TILE_SIZE; corner <= at + half; corner += LOCAL_TILE_SIZE) out.push(corner);
            return out;
        };
        const heights = [heightAt(point.x, point.y)];
        if (half > 0) for (const x of sides(point.x)) for (const y of sides(point.y)) heights.push(heightAt(x, y));
        return Math.min(...heights);
    },

    /** The ground's height in local units, negative upwards; 0 when the scene is not drawn yet. */
    getTileHeight(client: PerspectiveClient, point: LocalPoint, plane: number): number {
        const place = placeOf(point);
        const height = place && client.sceneGeometry?.tileHeight(place.x, place.y, plane);
        return height ? Math.trunc(height * LOCAL_TILE_SIZE) : 0;
    },

    /** Where an image's top left goes so it is centred above a point. */
    getCanvasImageLocation(client: PerspectiveClient, point: WorldPoint | LocalPoint, image: { width: number; height: number }, zOffset: number): Point | null {
        const p = project(client, placeOf(point), zOffset);
        return p ? new Point(p.x - Math.trunc(image.width / 2), p.y - Math.trunc(image.height / 2)) : null;
    },

    /** An NPC's tile polygon from its live position and size (Actor.getCanvasTilePoly). */
    getActorTilePoly(client: PerspectiveClient, actor: NPC): Polygon | null {
        const scene = client.sceneGeometry;
        const npcs = client.npcEcs;
        if (!scene || !npcs) return null;
        const ecsId = npcs.getEcsIdForServer(actor.getIndex());
        if (ecsId === undefined) return null;
        const size = Math.max(1, client.npcTypeLoader?.load(npcs.getNpcTypeId(ecsId) | 0)?.size ?? 1);
        const cx = npcs.getWorldX(ecsId) / LOCAL_TILE_SIZE, cy = npcs.getWorldY(ecsId) / LOCAL_TILE_SIZE;
        return areaPoly(client, cx - size / 2, cy - size / 2, npcs.getLevel(ecsId) | 0, size);
    },

    /** Where an image goes above an NPC (Actor.getCanvasImageLocation). */
    getActorImageLocation(client: PerspectiveClient, actor: NPC, image: { width: number; height: number }, zOffset: number): Point | null {
        const scene = client.sceneGeometry;
        const npcs = client.npcEcs;
        if (!scene || !npcs) return null;
        const ecsId = npcs.getEcsIdForServer(actor.getIndex());
        if (ecsId === undefined) return null;
        const cx = npcs.getWorldX(ecsId) / LOCAL_TILE_SIZE, cy = npcs.getWorldY(ecsId) / LOCAL_TILE_SIZE;
        const plane = npcs.getLevel(ecsId) | 0;
        const p = toPoint(scene.worldToScreen(cx, scene.tileHeight(cx, cy, plane) - zOffset / LOCAL_TILE_SIZE, cy));
        return p ? new Point(p.x - Math.trunc(image.width / 2), p.y - Math.trunc(image.height / 2)) : null;
    },

    /** The point (a world tile's centre) on the minimap, or null when the minimap is hidden or the point is beyond it. */
    localToMinimap(client: PerspectiveClient, point: WorldPoint | LocalPoint): Point | null {
        const minimap = client.minimapGeometry;
        const place = placeOf(point);
        if (!minimap || !place || minimap.plane !== ClientState.plane) return null;
        return toPoint(minimap.worldToMinimap(place.x, place.y));
    },
};
