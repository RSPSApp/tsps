import { Polygon } from "@runelite/awt/Shapes";
import { ClientState } from "../../game/ClientState";
import type { MinimapGeometry, SceneGeometry } from "../../game/scene/SceneGeometry";
import type { NPC } from "./Client";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import { Point } from "./Point";
import { LocalPoint } from "./coords/LocalPoint";
import type { WorldPoint } from "./coords/WorldPoint";
import { TOPLEVEL_WORLD_VIEW } from "./WorldView";

/** Local units a tile (RuneLite's Perspective.LOCAL_TILE_SIZE). */
export const LOCAL_TILE_SIZE = 128;

/** The engine state RuneLite's Perspective needs: the renderer's scene geometry and the minimap. */
export interface PerspectiveClient {
    sceneGeometry?: SceneGeometry;
    minimapGeometry?: MinimapGeometry;
    npcEcs?: { getEcsIdForServer(serverId: number): number | undefined; getWorldX(id: number): number; getWorldY(id: number): number; getLevel(id: number): number; getNpcTypeId(id: number): number };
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
function localToCanvas(client: PerspectiveClient, point: WorldPoint | LocalPoint, planeOrOffset: number, zOffset = 0): Point | null {
    const place = placeOf(point);
    if (!(point instanceof LocalPoint)) return project(client, place, planeOrOffset);
    return project(client, place && { ...place, plane: planeOrOffset }, zOffset);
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
    getCanvasTextLocation,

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
