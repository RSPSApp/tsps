import type { CollisionData } from "@runelite/api/CollisionData";
import type { Tile } from "@runelite/api/Tile";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "@runelite/api/WorldView";
import { ClientState } from "../../game/ClientState";
import type { MapManager, MapSquare } from "../../game/MapManager";
import type { OsrsClient } from "../../game/OsrsClient";
import type { LocAnimated } from "../../render/loc/LocAnimated";
import { animatedLocAt } from "../../render/loc/animatedLocs";
import { resolveHeightSamplePlaneForLocal } from "../../game/scene/PlaneResolver";
import type { SceneLoc } from "../../game/scene/SceneGeometry";
import type { TileFlagMapSquare } from "../../game/scene/TileRenderFlags";
import { Scene as EngineScene } from "../../rs/scene/Scene";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import { actorsOf } from "./Actors";
import { CollisionFlag } from "../../common/CollisionFlag";
import { GroundItems } from "./GroundItems";
import { HiddenObjects } from "./HiddenObjects";
import { PaintedObjects } from "./PaintedObjects";
import { TileImpl } from "./TileImpl";
import { type ObjectKind, objectKind, placedSize, TileObjectImpl } from "./TileObjectImpl";

const PLANES = 4;
/** The local units a step of the height map is. */
const HEIGHT_STEP = EngineScene.UNITS_TILE_HEIGHT_BASIS;
/** How many tiles around the scene are drawn too. */
const PADDING = 40;
/** The renderers mark the tiles actors stand on, which the game's own client doesn't. */
const ACTORS = CollisionFlag.BLOCK_NPCS | CollisionFlag.BLOCK_PLAYERS;
/** A tile whose ground isn't loaded. */
const NOT_LOADED = CollisionFlag.OBJECT_ROUTE_BLOCKER;
/** The main scene's edge, which the game keeps closed: one tile south and west, five north and east. */
const EDGE = 0xffffff;

/** The loc index both renderers keep on a map square. */
type LocSquare = MapSquare & Partial<TileFlagMapSquare> & {
    tileLocOffsetsByLevel?: ArrayLike<number>[];
    tileLocIdsByLevel?: ArrayLike<number>[];
    tileLocTypeRotByLevel?: ArrayLike<number>[];
    locDataChangedListeners?: Set<() => void>;
    getCollisionFlag?(level: number, localX: number, localY: number): number;
    heightMapData?: Int16Array;
    /** Of a side, with `borderSize` tiles of the next square on each. */
    heightMapSize?: number;
    borderSize?: number;
    locsAnimated?: readonly LocAnimated[];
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
    private objects = new Map<string, TileObjectImpl>();
    /** A boat's deck: all of it is always in its scene. */
    readonly deck?: Window;
    /** By plane, the locs larger than a tile under each world tile they cover. Built when first asked for. */
    private large: Array<Map<number, Loc[]> | undefined> = [];

    constructor(
        private readonly client: OsrsClient,
        private readonly scenes: Scenes,
        readonly view: WorldView,
        readonly map: LocSquare,
    ) {
        this.baseX = map.getRenderBaseTileX?.() ?? map.mapX * 64;
        this.baseY = map.getRenderBaseTileY?.() ?? map.mapY * 64;
        this.span = map.getLocalTileSpan?.() ?? 64;
        this.locs = this.read();
        if (!view.isTopLevel()) this.deck = windowOf(view);
    }

    /** The part of the world it draws. A renderer that builds a square again gives it a new map. */
    get key(): string {
        return `${this.view.getId()}:${this.baseX}:${this.baseY}:${this.span}`;
    }

    /** Takes over what plugins hold of the same square before it was built again: what stayed is the same object. */
    adopt(before: Square): void {
        this.objects = before.objects;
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

    /** The same in world tiles. */
    place({ plane, tile, id, typeRot }: Loc): SceneLoc {
        return { id, plane, tileX: this.worldX(tile), tileY: this.worldY(tile), shape: typeRot & 0x3f, rotation: (typeRot >> 6) & 3 };
    }

    object(at: Loc): TileObjectImpl {
        const key = `${at.plane}:${at.tile}:${at.id}:${at.typeRot}`;
        let object = this.objects.get(key);
        if (!object) {
            const loc = this.place(at);
            // The square can be built again while a plugin holds the object, so the scenes find the one that is up.
            object = new TileObjectImpl(this.client, this.view, loc, (drawnId) => this.scenes.animated(loc, drawnId));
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

    /** The locs whose south-west tile this is, then the larger ones that only reach over it, also from the next square. */
    over(plane: number, x: number, y: number): Loc[] {
        const localX = x - this.baseX, localY = y - this.baseY;
        if (localX < 0 || localY < 0) return [];
        const own = localX < this.span && localY < this.span ? localY * this.span + localX : -1;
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

    /** How high what supports items on a tile is, or undefined for a tile of another square. */
    surfaceHeight(plane: number, x: number, y: number): number | undefined {
        const localX = x - this.baseX, localY = y - this.baseY;
        if (localX < 0 || localY < 0 || localX >= this.span || localY >= this.span) return undefined;
        return this.map.getObjSurfaceHeight?.(resolveHeightSamplePlaneForLocal(this.map as TileFlagMapSquare, plane, localX, localY), localX, localY) ?? 0;
    }

    animated({ id, plane, tileX, tileY, shape, rotation }: SceneLoc, drawnId: number): LocAnimated | undefined {
        const localX = tileX - this.baseX, localY = tileY - this.baseY;
        if (localX < 0 || localY < 0 || localX >= this.span || localY >= this.span) return undefined;
        // By the size on the map, also when the form it draws has another.
        const [sizeX, sizeY] = placedSize(this.client, id, shape, rotation);
        return animatedLocAt(this.map, id, plane, localX * 128 + sizeX * 64, localY * 128 + sizeY * 64, drawnId);
    }

    /** Writes the flags of its tiles that the window shows. */
    collision(plane: number, window: Window, flags: readonly Int32Array[]): void {
        const endX = Math.min(this.baseX + this.span, window.x + window.sizeX), endY = Math.min(this.baseY + this.span, window.y + window.sizeY);
        for (let x = Math.max(this.baseX, window.x); x < endX; x++) {
            for (let y = Math.max(this.baseY, window.y); y < endY; y++) {
                flags[x - window.x][y - window.y] = (this.map.getCollisionFlag?.(plane, x - this.baseX, y - this.baseY) ?? NOT_LOADED) & ~ACTORS;
            }
        }
    }

    /** Writes the flags of its tiles and the heights of their corners that the window shows. */
    ground(window: Window, { settings, heights }: Ground): void {
        const { heightMapData: data, heightMapSize: size = 0, borderSize: border = 0 } = this.map;
        for (let localX = Math.max(0, window.x - this.baseX); localX <= this.span; localX++) {
            const x = this.baseX + localX - window.x;
            if (x > window.sizeX) break;
            for (let localY = Math.max(0, window.y - this.baseY); localY <= this.span; localY++) {
                const y = this.baseY + localY - window.y;
                if (y > window.sizeY) break;
                const isTile = localX < this.span && localY < this.span && x < window.sizeX && y < window.sizeY;
                for (let plane = 0; plane < PLANES; plane++) {
                    if (isTile) settings[plane][x][y] = this.map.getTileRenderFlag?.(plane, localX, localY) ?? 0;
                    const at = (localY + border) * size + localX + border;
                    if (data && localX + border < size && localY + border < size) heights[plane][x][y] = -data[plane * size * size + at] * HEIGHT_STEP;
                }
            }
        }
    }

    change(scenes: Scenes, spawned: boolean, loc: Loc): ObjectChange {
        return { spawned, tile: scenes.tile(this.view, loc.plane, this.worldX(loc.tile), this.worldY(loc.tile)), object: this.object(loc) };
    }
}

const windowOf = (view: WorldView): Window => ({ x: view.getBaseX(), y: view.getBaseY(), sizeX: view.getSizeX(), sizeY: view.getSizeY() });

/** Where objects around the scene show. An instance or a boat has none there. */
const paddedWindow = (view: WorldView): Window => {
    const window = windowOf(view), padding = view.isInstance() ? 0 : PADDING;
    return { x: window.x - padding, y: window.y - padding, sizeX: window.sizeX + 2 * padding, sizeY: window.sizeY + 2 * padding };
};

/** By plane and column, as RuneLite has them. */
type Ground = { settings: Uint8Array[][]; heights: Int32Array[][] };

type Tiles = { baseX: number; baseY: number; tiles: Tile[][][] };

class Collision implements CollisionData {
    private flags: Int32Array[] = [];
    private filled = "";

    constructor(
        private readonly scenes: Scenes,
        private readonly view: WorldView,
        private readonly plane: number,
    ) {}

    getFlags(): readonly Int32Array[] {
        const window = windowOf(this.view), { sizeX, sizeY } = window;
        const now = `${this.scenes.squaresVersion()}:${window.x}:${window.y}:${sizeX}:${sizeY}`;
        if (now === this.filled) return this.flags;
        this.filled = now;
        if (this.flags.length !== sizeX || this.flags[0]?.length !== sizeY) this.flags = Array.from({ length: sizeX }, () => new Int32Array(sizeY));
        for (const column of this.flags) column.fill(NOT_LOADED);
        this.scenes.fillCollision(this.view, this.plane, window, this.flags);
        // A chunk an instance leaves empty stays as not loaded.
        if (this.view.isInstance()) {
            const chunks = this.view.getInstanceTemplateChunks()[this.plane];
            this.flags.forEach((column, x) => column.forEach((flag, y) => {
                if (chunks?.[x >> 3]?.[y >> 3] === -1) column[y] = flag | NOT_LOADED;
            }));
        }
        if (this.view.isTopLevel()) {
            this.flags.forEach((column, x) => {
                if (x < 1 || x >= sizeX - 5) column.fill(EDGE);
                else column.fill(EDGE, 0, 1).fill(EDGE, sizeY - 5);
            });
        }
        return this.flags;
    }
}

/** The tiles, objects and ground items of every world view, read from the map squares the renderer has loaded. */
export class Scenes {
    private readonly squares = new Map<MapSquare, { square: Square; changed: () => void }>();
    /** By key, the squares that went since the last `update()`. */
    private readonly gone = new Map<string, Square>();
    private readonly tilesByView = new Map<number, Tiles>();
    private extended?: { scene: Tile[][][]; tiles: Tile[][][] };
    private readonly groundByView = new Map<number, Ground & { of: string }>();
    private readonly collisionByView = new Map<number, CollisionData[]>();
    /** Goes up with every square that comes, goes or changes. */
    private version = 0;
    private bound?: MapManager<MapSquare>;
    /** What the main world showed when it was last looked at; undefined while no scene is up. */
    private main?: Window;
    /** Told of each object that came or went. */
    listener?: (change: ObjectChange) => void;
    /** Whether anybody wants to be told now. */
    isWanted = (): boolean => false;
    /** Told when the main scene came, before its objects are, and when it goes. */
    mainListener?: (up: boolean) => void;
    readonly items?: GroundItems;
    readonly hidden = new HiddenObjects();
    readonly painted = new PaintedObjects();
    /** Set while a plugin has the scene loaded again. */
    isReloading = false;
    /** Told when a plugin asks for that. */
    reloadListener?: () => void;

    constructor(private readonly client: OsrsClient) {
        if (client.groundItems) this.items = new GroundItems(client.groundItems, this);
    }

    /** Whether a main scene is up, and where the server last put it. */
    isUp(): boolean {
        return this.main !== undefined && this.main.x === ClientState.baseX && this.main.y === ClientState.baseY;
    }

    /** The view with this world tile in its scene: a boat's deck lies elsewhere in the world than the boat. */
    viewAt(x: number, y: number): WorldView | undefined {
        for (const { id } of this.client.worldViewManager ?? []) {
            const view = actorsOf(this.client).worldView(id);
            if (!view.isTopLevel() && isIn(windowOf(view), x, y)) return view;
        }
        return isIn(this.main, x, y) ? actorsOf(this.client).worldView(TOPLEVEL_WORLD_VIEW) : undefined;
    }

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
        // Unset from a logout or a lost connection until the next login has placed the player.
        if (!ClientState.scenePositionReady) {
            this.takeDown();
            return;
        }
        this.reportGone();
        this.moveMain();
    }

    private reportGone(): void {
        const gone = [...this.gone.values()];
        this.gone.clear();
        for (const square of gone) {
            // A boat that sailed off takes its deck along without a word, as in RuneLite.
            const { deck } = square;
            if (deck && !this.client.worldViewManager?.getWorldView(square.view.getId())) {
                this.forgetChanges(({ tileX, tileY }) => !isIn(deck, tileX, tileY));
                continue;
            }
            this.report(square, square.locs, NO_LOCS, this.shown(square), undefined);
        }
    }

    private moveMain(): void {
        const old = this.main, { isReloading } = this;
        if (old?.x === ClientState.baseX && old.y === ClientState.baseY) return;
        this.main = windowOf(actorsOf(this.client).worldView(TOPLEVEL_WORLD_VIEW));
        if (!old) this.mainListener?.(true);
        for (const { square } of this.squares.values()) {
            if (!square.deck) this.report(square, square.locs, square.locs, old, this.main);
            else if (isReloading) this.report(square, NO_LOCS, square.locs, undefined, square.deck);
        }
        this.items?.sync();
    }

    /**
     * Forgets the main scene without a word, as RuneLite does: plugins clear their lists when the
     * game state says LOADING. All of it is new at the next `update()`. The boats' decks are only
     * part of it when a plugin asked.
     */
    takeDown(): void {
        if (this.main) this.mainListener?.(false);
        this.main = undefined;
        this.gone.clear();
        this.items?.forget();
        const decks: Window[] = [];
        for (const { square } of this.squares.values()) {
            if (square.deck && !this.isReloading) decks.push(square.deck);
            else square.forgetAll();
        }
        this.forgetChanges(({ tileX, tileY }) => decks.some((deck) => isIn(deck, tileX, tileY)));
    }

    /** What plugins did to objects, but for those to `keep`. */
    private forgetChanges(keep: (loc: SceneLoc) => boolean): void {
        this.hidden.clear(keep);
        this.painted.clear(keep);
    }

    /** Forgets every scene and posts all of it again at the next client tick, as RuneLite does for a plugin that sets LOADING. */
    reload(): void {
        if (!this.main) return;
        this.isReloading = true;
        this.reloadListener?.();
    }

    /** Takes an object out of the scene, which plugins see as a despawn. It still blocks the way. */
    remove(object: TileObjectImpl): void {
        const view = object.getWorldView(), { plane, tileX, tileY } = object.loc;
        // What lies around the scene spawns when it comes in. One that is gone already is nobody's: another like it can have come since.
        if (!isIn(windowOf(view), tileX, tileY) || !this.objects(view, plane, tileX, tileY, object.kind).includes(object)) return;
        this.hidden.remove(object.loc);
        if (this.isWanted()) this.listener?.({ spawned: false, tile: this.tile(view, plane, tileX, tileY), object });
    }

    private readonly onAdded = (map: MapSquare, replaced?: MapSquare): void => {
        if (replaced) this.onRemoved(replaced);
        const boat = this.client.worldViewManager?.getWorldViewByOverlayMapId(getMapSquareId(map.mapX, map.mapY));
        const square = new Square(this.client, this, actorsOf(this.client).worldView(boat?.id ?? TOPLEVEL_WORLD_VIEW), map);
        const changed = (): void => {
            this.version++;
            this.report(square, square.refresh(), square.locs, this.shown(square), this.shown(square));
        };
        this.version++;
        square.map.locDataChangedListeners?.add(changed);
        this.squares.set(map, { square, changed });
        const before = this.gone.get(square.key);
        this.gone.delete(square.key);
        if (before) square.adopt(before);
        this.report(square, before?.locs ?? NO_LOCS, square.locs, this.shown(square), this.shown(square));
    };

    /**
     * Not reported yet: a renderer that builds a square or a whole instance again can take the old
     * one away first, and only what differs then came or went.
     */
    private readonly onRemoved = (map: MapSquare): void => {
        const known = this.squares.get(map);
        if (!known) return;
        this.squares.delete(map);
        this.version++;
        known.square.map.locDataChangedListeners?.delete(known.changed);
        this.gone.set(known.square.key, known.square);
    };

    private shown(square: Square): Window | undefined {
        return square.deck ?? this.main;
    }

    /** Works out what a change took from and put on each tile, and tells the listener. */
    private report(square: Square, old: Locs, now: Locs, oldWindow: Window | undefined, window: Window | undefined): void {
        const wanted = this.isWanted();
        // Nobody listens and nobody holds an object of this square.
        if (!wanted && !square.hasObjects) return;
        const went: Loc[] = [], came: Loc[] = [];
        for (let plane = 0; plane < PLANES; plane++) {
            const before = old.offsets[plane], after = now.offsets[plane];
            const tiles = Math.max(before?.length ?? 1, after?.length ?? 1) - 1;
            for (let tile = 0; tile < tiles; tile++) {
                const had = before?.[tile] !== before?.[tile + 1], has = after?.[tile] !== after?.[tile + 1];
                if (!had && !has) continue;
                const were = had ? Square.at(old, plane, tile).filter((loc) => square.isPlaced(loc, oldWindow)) : [];
                const are = has ? Square.at(now, plane, tile).filter((loc) => square.isPlaced(loc, window)) : [];
                went.push(...were.filter((loc) => !are.some((other) => same(loc, other))));
                if (wanted) came.push(...are.filter((loc) => !were.some((other) => same(loc, other))));
            }
        }
        // Told when all of it is in place, so a handler that looks at the scene finds the new one.
        const changes = !wanted ? [] : [
            ...went.filter((loc) => !this.hidden.isRemoved(square.place(loc))).map((loc) => square.change(this, false, loc)),
            ...came.map((loc) => square.change(this, true, loc)),
        ];
        for (const loc of went) {
            square.forget(loc);
            this.hidden.forget(square.place(loc));
            this.painted.forget(square.place(loc));
        }
        for (const change of changes) {
            // A handler can have taken out one that is still to be told.
            if (!change.spawned || !this.hidden.isRemoved(change.object.loc)) this.listener?.(change);
        }
    }

    /** Every object in a view's scene, once. */
    present(view: WorldView): ObjectChange[] {
        this.bind();
        // The scene as it was last told of, so what comes with the next scene isn't told of twice.
        const window = view.isTopLevel() ? this.main : windowOf(view), out: ObjectChange[] = [];
        for (const { square } of this.squares.values()) {
            if (square.view !== view) continue;
            for (let plane = 0; plane < PLANES; plane++) {
                const tiles = (square.locs.offsets[plane]?.length ?? 1) - 1;
                for (let tile = 0; tile < tiles; tile++) {
                    for (const loc of Square.at(square.locs, plane, tile)) {
                        if (square.isPlaced(loc, window) && !this.hidden.isRemoved(square.place(loc))) out.push(square.change(this, true, loc));
                    }
                }
            }
        }
        return out;
    }

    /** The objects of one kind on a tile, the ones with their corner there first. */
    objects(view: WorldView, plane: number, x: number, y: number, kind: ObjectKind): TileObjectImpl[] {
        this.bind();
        const out: TileObjectImpl[] = [], scene = windowOf(view);
        const window = isIn(scene, x, y) ? scene : paddedWindow(view);
        for (const { square } of this.squares.values()) {
            if (square.view !== view) continue;
            for (const loc of square.over(plane, x, y)) {
                if (objectKind(loc.typeRot & 0x3f) !== kind || !square.isPlaced(loc, window) || this.hidden.isRemoved(square.place(loc))) continue;
                out.push(square.object(loc));
            }
        }
        return out;
    }

    animated(loc: SceneLoc, drawnId: number): LocAnimated | undefined {
        this.bind();
        for (const { square } of this.squares.values()) {
            const animated = square.animated(loc, drawnId);
            if (animated) return animated;
        }
        return undefined;
    }

    /** How high above the ground a tile's items lie. */
    surfaceHeight(view: WorldView, plane: number, x: number, y: number): number {
        this.bind();
        for (const { square } of this.squares.values()) {
            const height = square.view === view ? square.surfaceHeight(plane, x, y) : undefined;
            if (height !== undefined) return height;
        }
        return 0;
    }

    collision(view: WorldView): CollisionData[] {
        let maps = this.collisionByView.get(view.getId());
        if (!maps) this.collisionByView.set(view.getId(), maps = Array.from({ length: PLANES }, (_, plane) => new Collision(this, view, plane)));
        return maps;
    }

    squaresVersion(): number {
        this.bind();
        return this.version;
    }

    fillCollision(view: WorldView, plane: number, window: Window, flags: readonly Int32Array[]): void {
        for (const { square } of this.squares.values()) if (square.view === view) square.collision(plane, window, flags);
    }

    tiles(view: WorldView): Tile[][][] {
        const baseX = view.getBaseX(), baseY = view.getBaseY(), sizeX = view.getSizeX(), sizeY = view.getSizeY();
        let known = this.tilesByView.get(view.getId());
        if (!known || known.baseX !== baseX || known.baseY !== baseY || known.tiles[0].length !== sizeX || known.tiles[0][0]?.length !== sizeY) {
            const row = (plane: number, x: number) => Array.from({ length: sizeY }, (_, y) => new TileImpl(this, view, plane, baseX + x, baseY + y));
            known = {
                baseX, baseY,
                tiles: Array.from({ length: PLANES }, (_, plane) => Array.from({ length: sizeX }, (__, x) => row(plane, x))),
            };
            this.tilesByView.set(view.getId(), known);
        }
        return known.tiles;
    }

    /** The tiles of the scene itself are the same ones. */
    extendedTiles(view: WorldView): Tile[][][] {
        const tiles = this.tiles(view);
        if (!view.isTopLevel()) return tiles;
        if (this.extended?.scene !== tiles) {
            const baseX = view.getBaseX() - PADDING, baseY = view.getBaseY() - PADDING, sizeX = view.getSizeX() + 2 * PADDING, sizeY = view.getSizeY() + 2 * PADDING;
            const row = (plane: number, x: number) => Array.from({ length: sizeY }, (_, y) =>
                tiles[plane][x - PADDING]?.[y - PADDING] ?? new TileImpl(this, view, plane, baseX + x, baseY + y));
            this.extended = { scene: tiles, tiles: tiles.map((_, plane) => Array.from({ length: sizeX }, (__, x) => row(plane, x))) };
        }
        return this.extended.tiles;
    }

    /** The flags and heights of the tiles of `extendedTiles()`. */
    ground(view: WorldView): Ground {
        const padding = view.isTopLevel() ? PADDING : 0, scene = windowOf(view);
        const window = { x: scene.x - padding, y: scene.y - padding, sizeX: scene.sizeX + 2 * padding, sizeY: scene.sizeY + 2 * padding };
        const of = `${this.squaresVersion()}:${window.x}:${window.y}:${window.sizeX}:${window.sizeY}`;
        let known = this.groundByView.get(view.getId());
        if (known?.of !== of) {
            const planes = <T>(columns: number, column: () => T): T[][] => Array.from({ length: PLANES }, () => Array.from({ length: columns }, column));
            known = {
                of,
                settings: planes(window.sizeX, () => new Uint8Array(window.sizeY)),
                heights: planes(window.sizeX + 1, () => new Int32Array(window.sizeY + 1)),
            };
            for (const { square } of this.squares.values()) if (square.view === view) square.ground(window, known);
            this.groundByView.set(view.getId(), known);
        }
        return known;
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
