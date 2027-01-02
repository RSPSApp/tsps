import { Point } from "@runelite/api/Point";
import { DynamicObject } from "@runelite/api/DynamicObject";
import { Perspective } from "@runelite/api/Perspective";
import { ObjectRenderable, type Renderable } from "@runelite/api/Renderable";
import type { DecorativeObject, GameObject, GroundObject, TileObject, WallObject } from "@runelite/api/TileObject";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "@runelite/api/WorldView";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Polygon } from "@runelite/awt/Shapes";
import type { OsrsClient } from "../../game/OsrsClient";
import type { SceneLoc } from "../../game/scene/SceneGeometry";
import { LocModelType } from "../../rs/config/loctype/LocModelType";
import { defaultLocSequence } from "../../render/loc/animatedLocs";
import type { LocAnimated } from "../../render/loc/LocAnimated";
import { projectedHull } from "./convexHull";
import { ModelImpl } from "./ModelImpl";
import { scenesOf } from "./Scenes";

export type ObjectKind = "wall" | "decoration" | "game" | "ground";

/** The kind of object a loc's shape makes. */
export function objectKind(shape: number): ObjectKind {
    if (shape <= LocModelType.WALL_RECT_CORNER) return "wall";
    if (shape >= LocModelType.WALL_DECORATION_INSIDE && shape <= LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE) return "decoration";
    return shape === LocModelType.FLOOR_DECORATION ? "ground" : "game";
}

/** A loc's tiles as it is placed. Only the two normal shapes can be larger than one tile. */
export function placedSize(client: OsrsClient, id: number, shape: number, rotation: number): readonly [number, number] {
    if (shape !== LocModelType.NORMAL && shape !== LocModelType.NORMAL_DIAGIONAL) return [1, 1];
    const type = client.locTypeLoader?.load(id);
    const size = [Math.max(1, type?.sizeX ?? 1), Math.max(1, type?.sizeY ?? 1)] as const;
    return rotation & 1 ? [size[1], size[0]] : size;
}

/** Everything an object can be asked for. `makeObject` gives each kind only its own part. */
export class TileObjectImpl implements TileObject, GameObject, WallObject, DecorativeObject, GroundObject {
    readonly kind: ObjectKind;
    private readonly size: readonly [number, number];

    constructor(
        private readonly client: OsrsClient,
        private readonly view: WorldView,
        /** Where it is, in world tiles. */
        readonly loc: Readonly<SceneLoc>,
        /** Its animation in the scene that is up now. */
        private readonly animated: (drawnId: number) => LocAnimated | undefined,
    ) {
        this.kind = objectKind(loc.shape);
        this.size = placedSize(client, loc.id, loc.shape, loc.rotation);
    }

    /** The id of the view it is in. */
    get worldView(): number {
        return this.view.getId();
    }

    getHash(): bigint {
        const { x, y } = this.getSceneMinLocation();
        const inert = this.client.locTypeLoader?.load(this.loc.id)?.isInteractive === 0;
        return BigInt(this.view.getId() & 0xfff) << 52n | BigInt(this.loc.id) << 20n | (inert ? 1n << 19n : 0n) | 2n << 16n
            | BigInt(this.loc.plane) << 14n | BigInt(y & 127) << 7n | BigInt(x & 127);
    }

    getId(): number {
        return this.loc.id;
    }

    getPlane(): number {
        return this.loc.plane;
    }

    getWorldView(): WorldView {
        return this.view;
    }

    getX(): number {
        return (this.loc.tileX - this.view.getBaseX()) * 128 + this.size[0] * 64;
    }

    getY(): number {
        return (this.loc.tileY - this.view.getBaseY()) * 128 + this.size[1] * 64;
    }

    getZ(): number {
        return Perspective.getTileHeight(this.client, this.getLocalLocation(), this.loc.plane);
    }

    getLocalLocation(): LocalPoint {
        return new LocalPoint(this.getX(), this.getY(), this.view.getId());
    }

    getWorldLocation(): WorldPoint {
        return new WorldPoint(this.loc.tileX + ((this.size[0] - 1) >> 1), this.loc.tileY + ((this.size[1] - 1) >> 1), this.loc.plane);
    }

    getCanvasLocation(zOffset = 0): Point | null {
        return Perspective.localToCanvas(this.client, this.getLocalLocation(), this.loc.plane, zOffset);
    }

    getCanvasTilePoly(): Polygon | null {
        return Perspective.getCanvasTileAreaPoly(this.client, this.getLocalLocation(), this.size[0], this.size[1], this.loc.plane, 0);
    }

    getCanvasTextLocation(graphics: Graphics2D, text: string, zOffset: number): Point | null {
        return Perspective.getCanvasTextLocation(this.client, graphics, this.getLocalLocation(), text, zOffset);
    }

    getMinimapLocation(): Point | null {
        return Perspective.localToMinimap(this.client, this.getLocalLocation());
    }

    getClickbox(): Polygon | null {
        return this.hull(...this.models());
    }

    getOpOverride(index: number): string | null {
        return this.client.locOpOverrideAt(this.loc.tileX, this.loc.tileY, this.loc.id, index) ?? null;
    }

    isOpShown(index: number): boolean {
        const flags = this.client.locOpFlagsAt(this.loc.tileX, this.loc.tileY, this.loc.id);
        return flags === undefined || (flags & (1 << index)) !== 0;
    }

    sizeX(): number {
        return this.size[0];
    }

    sizeY(): number {
        return this.size[1];
    }

    getRenderable(): Renderable {
        const { locTypeLoader: loader, varManager } = this.client;
        const type = loader.load(this.loc.id);
        const playing = (): number => {
            const drawn = type.transforms ? type.transform(varManager, loader) : type;
            const animated = this.animated(drawn?.id ?? type.id);
            if (animated) return animated.seqType?.id ?? -1;
            // Its square is still being built.
            const own = drawn ? defaultLocSequence(drawn) : -1;
            return own >= 0 ? own : defaultLocSequence(type);
        };
        const model = (): ModelImpl | null => {
            const first = this.client.sceneGeometry?.locModels?.(this.loc)?.[0];
            const form = type.transforms ? type.transform(varManager, loader)?.id ?? type.id : type.id;
            return first ? new ModelImpl(first, false, false, () => scenesOf(this.client).painted.colorsOf(this.loc, form, first)) : null;
        };
        return type.transforms || defaultLocSequence(type) >= 0 || playing() >= 0 ? new DynamicObject(playing, model) : new ObjectRenderable(model);
    }

    getSceneMinLocation(): Point {
        return new Point(this.loc.tileX - this.view.getBaseX(), this.loc.tileY - this.view.getBaseY());
    }

    getSceneMaxLocation(): Point {
        const { x, y } = this.getSceneMinLocation();
        return new Point(x + this.size[0] - 1, y + this.size[1] - 1);
    }

    getConfig(): number {
        return this.loc.rotation << 6 | this.loc.shape;
    }

    getOrientation(): number {
        return this.getModelOrientation() + this.loc.rotation * 512;
    }

    /** What the scene turns the model by on top of its rotation: only the diagonal shape has any. */
    getModelOrientation(): number {
        return this.loc.shape === LocModelType.NORMAL_DIAGIONAL ? 256 : 0;
    }

    getOrientationA(): number {
        const { shape, rotation } = this.loc;
        return shape === LocModelType.WALL_TRI_CORNER || shape === LocModelType.WALL_RECT_CORNER ? 16 << rotation : 1 << rotation;
    }

    getOrientationB(): number {
        return this.loc.shape === LocModelType.WALL_CORNER ? 1 << ((this.loc.rotation + 1) & 3) : 0;
    }

    getConvexHull(): Polygon | null {
        return this.hull(this.models()[0]);
    }

    getConvexHull2(): Polygon | null {
        return this.hull(this.models()[1]);
    }

    /** Its models as triangles in the main scene. A boat's deck has no place there. */
    private models(): ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> {
        return this.view.getId() === TOPLEVEL_WORLD_VIEW ? this.client.sceneGeometry?.locModelPoints(this.loc) ?? [] : [];
    }

    private hull(...models: Array<ReadonlyArray<readonly [number, number, number]> | undefined>): Polygon | null {
        return projectedHull(this.client, models.flatMap((model) => model ?? []));
    }
}
