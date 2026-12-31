import type { Tile } from "@runelite/api/Tile";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "@runelite/api/WorldView";
import { ClientState } from "../../game/ClientState";
import type { MapManager, MapSquare } from "../../game/MapManager";
import type { OsrsClient } from "../../game/OsrsClient";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import { actorsOf } from "./Actors";
import { TileImpl } from "./TileImpl";
import { type ObjectKind, objectKind, placedSize, TileObjectImpl } from "./TileObjectImpl";

const PLANES = 4;

/** The loc index both renderers keep on a map square. */
type LocSquare = MapSquare & {
    tileLocOffsetsByLevel?: ArrayLike<number>[];
    tileLocIdsByLevel?: ArrayLike<number>[];
    tileLocTypeRotByLevel?: ArrayLike<number>[];
    locDataChangedListeners?: Set<() => void>;
};

/** What stood on a square: `offsets[plane][y * span + x]` is where the tile's locs start in `ids` and `typeRots`. */
type Locs = { offsets: readonly ArrayLike<number>[]; ids: readonly ArrayLike<number>[]; typeRots: readonly ArrayLike<number>[] };
const NO_LOCS: Locs = { offsets: [], ids: [], typeRots: [] };

type Loc = { plane: number; tile: number; id: number; typeRot: number };
/** An object that came to its tile, or left it. */
export type ObjectChange = { spawned: boolean; tile: Tile; object: TileObjectImpl };
/** The part of the world a view shows: its corner and its size. */
type Window = { x: number; y: number; sizeX: number; sizeY: number };

const isIn = (window: Window | undefined, x: number, y: number, sizeX = 1, sizeY = 1): boolean =>
    window !== undefined && x >= window.x && y >= window.y && x + sizeX <= window.x + window.sizeX && y + sizeY <= window.y + window.sizeY;

const same = (a: Loc, b: Loc): boolean => a.id === b.id && a.typeRot === b.typeRot;
const tileKey = (x: number, y: number): number => x * 0x8000 + y;

/** A map square in the scene, or a boat's deck, with the objects plugins got from it. */
class Square {
    readonly baseX: number;
    readonly baseY: number;
    readonly span: number;
    locs: Locs;
    /** A boat's deck: all of it is always in its scene. */
    readonly deck?: Window;
    /** By plane, the locs larger than a tile under each world tile they cover. Built when first asked for. */
    private large: Array<Map<number, Loc[]> | undefined> = [];

    constructor(
        private readonly client: OsrsClient,
        readonly view: WorldView,
        readonly map: LocSquare,
        private readonly objects = new Map<string, TileObjectImpl>(),
    ) {
        this.baseX = map.getRenderBaseTileX?.() ?? map.mapX * 64;
        this.baseY = map.getRenderBaseTileY?.() ?? map.mapY * 64;
        this.span = map.getLocalTileSpan?.() ?? 64;
        this.locs = this.read();
        if (!view.isTopLevel()) this.deck = windowOf(view);
    }

    /** This square after the renderer built it again: what stayed on it is the same object. */
    rebuiltAs(map: LocSquare): Square | undefined {
        const next = new Square(this.client, this.view, map, this.objects);
        return next.baseX === this.baseX && next.baseY === this.baseY && next.span === this.span ? next : undefined;
    }

    get hasObjects(): boolean {
        return this.objects.size > 0;
    }

    /** The renderer replaces the arrays of a plane, but keeps (and refills) the list of planes. */
    private read(): Locs {
        const { tileLocOffsetsByLevel = [], tileLocIdsByLevel = [], tileLocTypeRotByLevel = [] } = this.map;
        return { offsets: [...tileLocOffsetsByLevel], ids: [...tileLocIdsByLevel], typeRots: [...tileLocTypeRotByLevel] };
    }

    /** Takes the new locs over and returns the old ones. */
    refresh(): Locs {
        const old = this.locs;
        this.locs = this.read();
        this.large = [];
        return old;
    }

    private worldX(tile: number): number {
        return this.baseX + tile % this.span;
    }

    private worldY(tile: number): number {
        return this.baseY + Math.floor(tile / this.span);
    }

    private size({ id, typeRot }: Loc): readonly [number, number] {
        return placedSize(this.client, id, typeRot & 0x3f, (typeRot >> 6) & 3);
    }

    /** The game places nothing that reaches out of the scene. */
    isPlaced(loc: Loc, window: Window | undefined): boolean {
        return isIn(window, this.worldX(loc.tile), this.worldY(loc.tile), ...this.size(loc));
    }

    static at({ offsets, ids, typeRots }: Locs, plane: number, tile: number): Loc[] {
        const out: Loc[] = [];
        const end = offsets[plane]?.[tile + 1] ?? 0;
        for (let i = offsets[plane]?.[tile] ?? 0; i < end; i++) out.push({ plane, tile, id: ids[plane][i], typeRot: typeRots[plane][i] });
        return out;
    }

    object({ plane, tile, id, typeRot }: Loc): TileObjectImpl {
        const key = `${plane}:${tile}:${id}:${typeRot}`;
        let object = this.objects.get(key);
        if (!object) {
            object = new TileObjectImpl(this.client, this.view, {
                id, plane, tileX: this.worldX(tile), tileY: this.worldY(tile), shape: typeRot & 0x3f, rotation: (typeRot >> 6) & 3,
            });
            this.objects.set(key, object);
        }
        return object;
    }

    /** Lets go of an object that despawned: the next one like it is another object. */
    forget({ plane, tile, id, typeRot }: Loc): void {
        this.objects.delete(`${plane}:${tile}:${id}:${typeRot}`);
    }

    forgetAll(): void {
        this.objects.clear();
    }

    /** The locs whose south-west tile this is, then the larger ones that only reach over it. */
    over(plane: number, x: number, y: number): Loc[] {
        const localX = x - this.baseX, localY = y - this.baseY;
        const own = localX >= 0 && localY >= 0 && localX < this.span && localY < this.span ? localY * this.span + localX : -1;
        const here = own < 0 ? [] : Square.at(this.locs, plane, own);
        const large = (this.large[plane] ??= this.findLarge(plane)).get(tileKey(x, y));
        return large ? [...here, ...large] : here;
    }

    private findLarge(plane: number): Map<number, Loc[]> {
        const large = new Map<number, Loc[]>();
        const tiles = (this.locs.offsets[plane]?.length ?? 1) - 1;
        for (let tile = 0; tile < tiles; tile++) {
            if (this.locs.offsets[plane][tile] === this.locs.offsets[plane][tile + 1]) continue;
            for (const loc of Square.at(this.locs, plane, tile)) {
                const [sizeX, sizeY] = this.size(loc);
                for (let dx = 0; dx < sizeX; dx++) {
                    for (let dy = 0; dy < sizeY; dy++) {
                        if (dx === 0 && dy === 0) continue;
                        const key = tileKey(this.worldX(tile) + dx, this.worldY(tile) + dy);
                        const at = large.get(key);
                        if (at) at.push(loc);
                        else large.set(key, [loc]);
                    }
                }
            }
        }
        return large;
    }

    change(scenes: Scenes, spawned: boolean, loc: Loc): ObjectChange {
        return { spawned, tile: scenes.tile(this.view, loc.plane, this.worldX(loc.tile), this.worldY(loc.tile)), object: this.object(loc) };
    }
}

const windowOf = (view: WorldView): Window => ({ x: view.getBaseX(), y: view.getBaseY(), sizeX: view.getSizeX(), sizeY: view.getSizeY() });

type Tiles = { baseX: number; baseY: number; tiles: Tile[][][] };

/** The tiles and objects of every world view, read from the map squares the renderer has loaded. */
export class Scenes {
    private readonly squares = new Map<MapSquare, { square: Square; changed: () => void }>();
    private readonly tilesByView = new Map<number, Tiles>();
    private bound?: MapManager<MapSquare>;
    /** What the main world showed when it was last looked at; undefined while no scene is up. */
    private main?: Window;
    /** Told of each object that came or went. */
    listener?: (change: ObjectChange) => void;
    /** Whether anybody wants to be told now. */
    isWanted = (): boolean => false;

    constructor(private readonly client: OsrsClient) {}

    /** Follows the renderer, which can be another one after a switch between WebGL and WebGPU. */
    private bind(): void {
        const manager = this.client.renderer?.mapManager as MapManager<MapSquare> | undefined;
        if (manager === this.bound) return;
        this.bound?.mapAddedListeners.delete(this.onAdded);
        this.bound?.mapRemovedListeners.delete(this.onRemoved);
        for (const map of [...this.squares.keys()]) this.onRemoved(map);
        this.bound = manager;
        if (!manager) return;
        for (const map of manager.mapSquares.values()) this.onAdded(map);
        manager.mapAddedListeners.add(this.onAdded);
        manager.mapRemovedListeners.add(this.onRemoved);
    }

    /** Moves the main scene to where the server's last region load put it, or takes it down after a logout. */
    update(): void {
        this.bind();
        this.moveMain();
    }

    private moveMain(): void {
        const old = this.main;
        // Unset from a logout or a lost connection until the next login has placed the player.
        if (!ClientState.scenePositionReady) {
            if (old) this.takeDown();
            return;
        }
        if (old?.x === ClientState.baseX && old.y === ClientState.baseY) return;
        this.main = windowOf(actorsOf(this.client).worldView(TOPLEVEL_WORLD_VIEW));
        for (const { square } of this.squares.values()) {
            if (!square.deck) this.report(square, square.locs, square.locs, old, this.main);
        }
    }

    /**
     * Forgets the main scene without a word, as RuneLite does: plugins clear their lists when the
     * game state says LOADING. All of it is new at the next `update()`.
     */
    takeDown(): void {
        this.main = undefined;
        for (const { square } of this.squares.values()) if (!square.deck) square.forgetAll();
    }

    private readonly onAdded = (map: MapSquare, replaced?: MapSquare): void => {
        this.moveMain();
        const boat = this.client.worldViewManager?.getWorldViewByOverlayMapId(getMapSquareId(map.mapX, map.mapY));
        const view = actorsOf(this.client).worldView(boat?.id ?? TOPLEVEL_WORLD_VIEW);
        const before = replaced && this.squares.get(replaced)?.square;
        const rebuilt = before?.view === view ? before.rebuiltAs(map) : undefined;
        if (before && rebuilt) this.unfollow(before);
        else if (replaced) this.onRemoved(replaced);
        const square = rebuilt ?? new Square(this.client, view, map);
        const changed = (): void => this.report(square, square.refresh(), square.locs, this.shown(square), this.shown(square));
        square.map.locDataChangedListeners?.add(changed);
        this.squares.set(map, { square, changed });
        this.report(square, before && rebuilt ? before.locs : NO_LOCS, square.locs, this.shown(square), this.shown(square));
    };

    private readonly onRemoved = (map: MapSquare): void => {
        const square = this.squares.get(map)?.square;
        if (!square) return;
        this.unfollow(square);
        this.report(square, square.locs, NO_LOCS, this.shown(square), undefined);
    };

    private unfollow({ map }: Square): void {
        map.locDataChangedListeners?.delete(this.squares.get(map)!.changed);
        this.squares.delete(map);
    }

    private shown(square: Square): Window | undefined {
        return square.deck ?? this.main;
    }

    /** Works out what a change took from and put on each tile, and tells the listener. */
    private report(square: Square, old: Locs, now: Locs, oldWindow: Window | undefined, window: Window | undefined): void {
        const wanted = this.isWanted();
        // Nobody listens and nobody holds an object of this square.
        if (!wanted && !square.hasObjects) return;
        const changes: ObjectChange[] = [];
        const gone: Loc[] = [];
        for (let plane = 0; plane < PLANES; plane++) {
            const before = old.offsets[plane], after = now.offsets[plane];
            const tiles = Math.max(before?.length ?? 1, after?.length ?? 1) - 1;
            for (let tile = 0; tile < tiles; tile++) {
                const had = before?.[tile] !== before?.[tile + 1], has = after?.[tile] !== after?.[tile + 1];
                if (!had && !has) continue;
                const were = had ? Square.at(old, plane, tile).filter((loc) => square.isPlaced(loc, oldWindow)) : [];
                const are = has ? Square.at(now, plane, tile).filter((loc) => square.isPlaced(loc, window)) : [];
                for (const loc of were) {
                    if (are.some((other) => same(loc, other))) continue;
                    gone.push(loc);
                    if (wanted) changes.push(square.change(this, false, loc));
                }
                if (!wanted) continue;
                for (const loc of are) if (!were.some((other) => same(loc, other))) changes.push(square.change(this, true, loc));
            }
        }
        // Told when all of it is in place, so a handler that looks at the scene finds the new one.
        for (const loc of gone) square.forget(loc);
        for (const change of changes) this.listener?.(change);
    }

    /** The objects of one kind on a tile, the ones with their corner there first. */
    objects(view: WorldView, plane: number, x: number, y: number, kind: ObjectKind): TileObjectImpl[] {
        this.bind();
        const out: TileObjectImpl[] = [];
        for (const { square } of this.squares.values()) {
            if (square.view !== view) continue;
            const window = square.deck ?? windowOf(view);
            for (const loc of square.over(plane, x, y)) {
                if (objectKind(loc.typeRot & 0x3f) === kind && square.isPlaced(loc, window)) out.push(square.object(loc));
            }
        }
        return out;
    }

    tiles(view: WorldView): Tile[][][] {
        const baseX = view.getBaseX(), baseY = view.getBaseY(), sizeX = view.getSizeX(), sizeY = view.getSizeY();
        let known = this.tilesByView.get(view.getId());
        if (!known || known.baseX !== baseX || known.baseY !== baseY || known.tiles[0].length !== sizeX) {
            const row = (plane: number, x: number) => Array.from({ length: sizeY }, (_, y) => new TileImpl(this, view, plane, baseX + x, baseY + y));
            known = {
                baseX, baseY,
                tiles: Array.from({ length: PLANES }, (_, plane) => Array.from({ length: sizeX }, (__, x) => row(plane, x))),
            };
            this.tilesByView.set(view.getId(), known);
        }
        return known.tiles;
    }

    /** A tile of the scene's, or a new one for a place it no longer covers. */
    tile(view: WorldView, plane: number, x: number, y: number): Tile {
        return this.tiles(view)[plane][x - view.getBaseX()]?.[y - view.getBaseY()] ?? new TileImpl(this, view, plane, x, y);
    }
}

const scenesByClient = new WeakMap<OsrsClient, Scenes>();

export function scenesOf(client: OsrsClient): Scenes {
    let scenes = scenesByClient.get(client);
    if (!scenes) scenesByClient.set(client, scenes = new Scenes(client));
    return scenes;
}
