import type { MapManager, MapSquare } from "../MapManager";
import { WorldEntity } from "./WorldEntity";
import { WorldView } from "./WorldView";

export class WorldViewManager {
    readonly entityLoadedListeners = new Set<(entity: WorldEntity) => void>();
    readonly entityUnloadedListeners = new Set<(entity: WorldEntity) => void>();
    readonly viewLoadedListeners = new Set<(view: WorldView) => void>();
    readonly viewUnloadedListeners = new Set<(view: WorldView) => void>();

    primaryWorldView: WorldView | null = null;
    /** ECS ids of the NPCs drawn flat under a boat this frame (WorldEntityOverlap). */
    readonly flattenedNpcs = new Set<number>();
    private readonly worldViews: Map<number, WorldView> = new Map();
    private readonly worldEntities: Map<number, WorldEntity> = new Map();

    createPrimaryWorldView(sizeX: number, sizeY: number): WorldView {
        const view = new WorldView(-1, sizeX, sizeY);
        this.primaryWorldView = view;
        this.worldViews.set(-1, view);
        for (const listener of this.viewLoadedListeners) listener(view);
        return view;
    }

    createWorldView(
        id: number,
        sizeX: number,
        sizeY: number,
        opts: ConstructorParameters<typeof WorldView>[3] = {},
        /** Reuse an entity from a scene being rebuilt, keeping its synced position. */
        existingEntity?: WorldEntity,
    ): WorldView {
        const view = new WorldView(id, sizeX, sizeY, opts);
        this.worldViews.set(id, view);

        const entity = existingEntity ?? new WorldEntity(id);
        entity.ownerWorldViewId = -1;
        entity.configId = opts.configId ?? -1;
        this.worldEntities.set(id, entity);
        if (!existingEntity) for (const listener of this.entityLoadedListeners) listener(entity);

        for (const listener of this.viewLoadedListeners) listener(view);
        return view;
    }

    removeWorldView(id: number): void {
        const view = this.worldViews.get(id);
        if (view) for (const listener of this.viewUnloadedListeners) listener(view);
        const entity = this.worldEntities.get(id);
        if (entity) for (const listener of this.entityUnloadedListeners) listener(entity);
        this.worldViews.delete(id);
        this.worldEntities.delete(id);
    }

    getWorldView(id: number): WorldView | undefined {
        return this.worldViews.get(id);
    }

    getWorldViewByOverlayMapId(mapId: number): WorldView | undefined {
        for (const [id, view] of this.worldViews) {
            if (id === -1) continue;
            if ((view.overlayMapId | 0) === (mapId | 0)) {
                return view;
            }
        }
        return undefined;
    }

    getWorldEntity(entityIndex: number): WorldEntity | undefined {
        return this.worldEntities.get(entityIndex);
    }

    /** Whether a world view is a boat drawn flat this frame, so nobody and nothing on it shows. */
    isFlattened(worldViewId: number): boolean {
        return worldViewId >= 0 && this.worldEntities.get(worldViewId)?.flattened === true;
    }

    /** `isFlattened`, for the map square a boat's deck is drawn as. */
    isFlattenedMap(mapId: number): boolean {
        return this.getWorldEntityByMap(mapId)?.flattened === true;
    }

    /** The boat whose deck is drawn as this map square. */
    getWorldEntityByMap(mapId: number): WorldEntity | undefined {
        for (const entity of this.worldEntities.values()) {
            if (this.worldViews.get(entity.worldViewId)?.overlayMapId === mapId) return entity;
        }
        return undefined;
    }

    findWorldViewAt(tileX: number, tileY: number): WorldView | undefined {
        for (const [id, view] of this.worldViews) {
            if (id === -1) continue;
            if (view.containsTile(tileX, tileY)) {
                return view;
            }
        }
        return this.primaryWorldView ?? undefined;
    }

    /** Whether a tile lies in a world entity's own scene (such as a boat deck). */
    isWorldEntityTile(tileX: number, tileY: number): boolean {
        for (const [id, view] of this.worldViews) {
            if (id !== -1 && view.containsTile(tileX, tileY)) return true;
        }
        return false;
    }

    getOverlayMapSquare<T extends MapSquare>(
        entityIndex: number,
        mapManager: MapManager<T>,
    ): T | undefined {
        const view = this.worldViews.get(entityIndex);
        if (!view || view.isTopLevel()) return undefined;
        return mapManager.mapSquares.get(view.overlayMapId);
    }

    addNpcToWorldView(worldViewId: number, npcEcsId: number): void {
        const view = this.worldViews.get(worldViewId);
        if (view) view.npcIds.add(npcEcsId);
    }

    removeNpcFromWorldView(worldViewId: number, npcEcsId: number): void {
        const view = this.worldViews.get(worldViewId);
        if (view) view.npcIds.delete(npcEcsId);
    }

    addPlayerToWorldView(worldViewId: number, playerEcsId: number): void {
        const view = this.worldViews.get(worldViewId);
        if (view) view.playerIds.add(playerEcsId);
    }

    removePlayerFromWorldView(worldViewId: number, playerEcsId: number): void {
        const view = this.worldViews.get(worldViewId);
        if (view) view.playerIds.delete(playerEcsId);
    }

    /**
     * Moves every world entity to where it is at client cycle `cycle`, with its fraction
     * (OsrsClient.getFrameCycle). Both parts have to come from that one clock: with the fraction of
     * another, a boat jumps back and forth along its course by up to a cycle's distance.
     */
    interpolateEntities(cycle: number): void {
        const wholeCycle = Math.floor(cycle);
        for (const entity of this.worldEntities.values()) {
            entity.interpolatePath(wholeCycle, cycle - wholeCycle);
        }
    }

    clear(): void {
        for (const [id] of this.worldViews) {
            if (id !== -1) {
                this.removeWorldView(id);
            }
        }
    }

    [Symbol.iterator](): IterableIterator<WorldView> {
        return this.worldViews.values();
    }
}
