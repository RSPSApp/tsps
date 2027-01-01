import { rotateChunkX, rotateChunkY, unpackTemplateChunk } from "../../../common/instance/InstanceTypes";
import { ClientState } from "../../../game/ClientState";
import type { Scene } from "../Scene";
import type { WorldView } from "../WorldView";
import type { LocalPoint } from "./LocalPoint";
import { WorldArea } from "./WorldArea";

/** Tiles on a scene side (RuneLite's Constants.SCENE_SIZE). */
const SCENE_SIZE = 104;

const CHUNK_SIZE = 8;

/** Anything with a scene: the RuneLite `Client` (its main world), a world view or a scene. */
type HasScene = { getTopLevelWorldView(): WorldView } | WorldView | Scene;
type HasViews = { getWorldView(id: number): WorldView | null };

const sceneOf = (of: HasScene): WorldView | Scene => "getTopLevelWorldView" in of ? of.getTopLevelWorldView() : of;

/** RuneLite's REGION_MIRRORS: Prifddinas's real regions paired with their overworld map copies. */
const REGION_MIRRORS = [12894, 8755, 12895, 8756, 13150, 9011, 13151, 9012];

/** An absolute tile: x, y and plane (RuneLite's net.runelite.api.coords.WorldPoint). */
export class WorldPoint {
    constructor(
        readonly x: number,
        readonly y: number,
        readonly plane: number,
    ) {}

    getX(): number {
        return this.x;
    }

    getY(): number {
        return this.y;
    }

    getPlane(): number {
        return this.plane;
    }

    /** The 64x64 map region this tile is in (RuneLite's getRegionID). */
    getRegionID(): number {
        return ((this.x >> 6) << 8) | (this.y >> 6);
    }

    getRegionX(): number {
        return this.x & 63;
    }

    getRegionY(): number {
        return this.y & 63;
    }

    /** Chebyshev distance, or MAX_SAFE_INTEGER across planes (RuneLite's distanceTo). */
    distanceTo(other: WorldPoint | WorldArea): number {
        if (other instanceof WorldArea) return this.toWorldArea().distanceTo(other);
        if (other.plane !== this.plane) return Number.MAX_SAFE_INTEGER;
        return this.distanceTo2D(other);
    }

    isInArea(...areas: WorldArea[]): boolean {
        return areas.some((area) => area.contains(this));
    }

    isInArea2D(...areas: WorldArea[]): boolean {
        return areas.some((area) => area.contains2D(this));
    }

    distanceTo2D(other: WorldPoint): number {
        return Math.max(Math.abs(this.x - other.x), Math.abs(this.y - other.y));
    }

    dx(dx: number): WorldPoint {
        return new WorldPoint(this.x + dx, this.y, this.plane);
    }

    dy(dy: number): WorldPoint {
        return new WorldPoint(this.x, this.y + dy, this.plane);
    }

    dz(dz: number): WorldPoint {
        return new WorldPoint(this.x, this.y, this.plane + dz);
    }

    /** Just this tile. */
    toWorldArea(): WorldArea {
        return new WorldArea(this, 1, 1);
    }

    equals(other: WorldPoint | null | undefined): boolean {
        return !!other && other.x === this.x && other.y === this.y && other.plane === this.plane;
    }

    toString(): string {
        return `WorldPoint(x=${this.x}, y=${this.y}, plane=${this.plane})`;
    }

    /** Whether the tile is inside the loaded scene (RuneLite's isInScene: its local point exists). */
    isInScene(_client?: unknown): boolean {
        const baseX = ClientState.baseX, baseY = ClientState.baseY;
        return this.x >= baseX && this.x < baseX + SCENE_SIZE && this.y >= baseY && this.y < baseY + SCENE_SIZE;
    }

    static isInScene(of: HasScene, x: number, y: number): boolean {
        const scene = sceneOf(of);
        const [sizeX, sizeY] = "getSizeX" in scene ? [scene.getSizeX(), scene.getSizeY()] : [SCENE_SIZE, SCENE_SIZE];
        return x >= scene.getBaseX() && x < scene.getBaseX() + sizeX && y >= scene.getBaseY() && y < scene.getBaseY() + sizeY;
    }

    /** The tile at a scene tile. */
    static fromScene(of: HasScene, x: number, y: number, plane: number): WorldPoint {
        const scene = sceneOf(of);
        return new WorldPoint(x + scene.getBaseX(), y + scene.getBaseY(), plane);
    }

    /** The tile a local point is on, on its world view's plane or on the plane given. */
    static fromLocal(client: HasViews, point: LocalPoint): WorldPoint;
    static fromLocal(of: HasScene, x: number, y: number, plane: number): WorldPoint;
    static fromLocal(of: HasViews | HasScene, at: LocalPoint | number, y = 0, plane = 0): WorldPoint {
        if (typeof at === "number") return WorldPoint.fromScene(of as HasScene, at >> 7, y >> 7, plane);
        const view = (of as HasViews).getWorldView(at.getWorldView())!;
        return WorldPoint.fromScene(view, at.getSceneX(), at.getSceneY(), view.getPlane());
    }

    /** As `fromLocal`, but in an instance the tile it is a copy of. */
    static fromLocalInstance(client: HasViews, point: LocalPoint, plane?: number): WorldPoint;
    static fromLocalInstance(scene: Scene, point: LocalPoint, plane: number): WorldPoint;
    static fromLocalInstance(of: HasViews | Scene, point: LocalPoint, plane?: number): WorldPoint {
        const scene = "getWorldView" in of ? of.getWorldView(point.getWorldView())! : of;
        const level = plane ?? (scene as WorldView).getPlane();
        const x = point.getSceneX(), y = point.getSceneY();
        if (!scene.isInstance()) return WorldPoint.fromScene(scene, x, y, level);
        const chunk = unpackTemplateChunk(scene.getInstanceTemplateChunks()[level]?.[x >> 3]?.[y >> 3] ?? -1);
        const back = -chunk.rotation & 3;
        return new WorldPoint(chunk.chunkX * CHUNK_SIZE + rotateChunkX(x & 7, y & 7, back),
            chunk.chunkY * CHUNK_SIZE + rotateChunkY(x & 7, y & 7, back), chunk.plane);
    }

    /** Where the scene shows a tile: every copy of it in an instance, else the tile itself, or nothing. */
    static toLocalInstance(of: HasScene, point: WorldPoint): WorldPoint[] {
        const scene = sceneOf(of);
        if (!scene.isInstance()) {
            return ("contains" in scene ? scene.contains(point) : WorldPoint.isInScene(scene, point.x, point.y)) ? [point] : [];
        }
        const found: WorldPoint[] = [];
        scene.getInstanceTemplateChunks().forEach((columns, plane) => columns.forEach((column, chunkX) => column.forEach((packed, chunkY) => {
            const chunk = unpackTemplateChunk(packed);
            if (chunk.plane !== point.plane || chunk.chunkX !== point.x >> 3 || chunk.chunkY !== point.y >> 3) return;
            found.push(WorldPoint.fromScene(scene, chunkX * CHUNK_SIZE + rotateChunkX(point.x & 7, point.y & 7, chunk.rotation),
                chunkY * CHUNK_SIZE + rotateChunkY(point.x & 7, point.y & 7, chunk.rotation), plane));
        })));
        return found;
    }

    /** The tile at an offset inside a 64x64 map region (RuneLite's fromRegion). */
    static fromRegion(regionId: number, regionX: number, regionY: number, plane: number): WorldPoint {
        return new WorldPoint(((regionId >>> 8) << 6) + regionX, ((regionId & 0xff) << 6) + regionY, plane);
    }

    /**
     * RuneLite's getMirrorPoint: the same tile in the paired Prifddinas region (the real city and
     * its overworld map copy are mirrors). `toOverworld` converts from the real region to the map
     * copy; a tile outside the mirrored regions is returned unchanged.
     */
    static getMirrorPoint(point: WorldPoint, toOverworld: boolean): WorldPoint {
        const region = point.getRegionID();
        for (let i = 0; i < REGION_MIRRORS.length; i += 2) {
            const real = REGION_MIRRORS[i], overworld = REGION_MIRRORS[i + 1];
            if (region === (toOverworld ? real : overworld)) {
                return WorldPoint.fromRegion(toOverworld ? overworld : real, point.getRegionX(), point.getRegionY(), point.plane);
            }
        }
        return point;
    }
}
