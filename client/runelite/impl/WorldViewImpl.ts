import type { CollisionData } from "@runelite/api/CollisionData";
import type { NPC, Player } from "@runelite/api/Client";
import type { GraphicsObject } from "@runelite/api/GraphicsObject";
import type { Scene } from "@runelite/api/Scene";
import type { Tile } from "@runelite/api/Tile";
import type { WorldEntity } from "@runelite/api/WorldEntity";
import type { LocalPoint } from "@runelite/api/coords/LocalPoint";
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { type IndexedObjectSet, type WorldView, TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import { ClientState } from "../../game/ClientState";
import type { OsrsClient } from "../../game/OsrsClient";
import { isClientSpotAnim } from "../../render/gfx/clientGraphics";
import type { Actors } from "./Actors";
import { graphicsObjectOf, graphicsOf } from "./GraphicsObjectImpl";
import { SceneImpl } from "./SceneImpl";
import { scenesOf } from "./Scenes";
import { placedBoats, worldEntityOf } from "./WorldEntityImpl";

const SCENE_SIZE = 104;
const CHUNK = 8;
/** The chunk of a boat's 13x13 scene its deck starts at. */
const DECK_CHUNK = 6;

const objectSet = <T>(stream: () => T[], byIndex: (index: number) => T | null): IndexedObjectSet<T> =>
    ({ byIndex, stream, [Symbol.iterator]: () => stream()[Symbol.iterator]() });

/** The main scene, read live from the last player sync and region load, or a boat's. */
export class WorldViewImpl implements WorldView {
    private readonly scene: Scene;

    constructor(
        private readonly client: OsrsClient,
        private readonly actors: Actors,
        private readonly id: number,
    ) {
        this.scene = new SceneImpl(scenesOf(client), this);
    }

    private boat() {
        return this.isTopLevel() ? undefined : this.client.worldViewManager?.getWorldView(this.id);
    }

    getId(): number {
        return this.id;
    }

    isTopLevel(): boolean {
        return this.id === TOPLEVEL_WORLD_VIEW;
    }

    getPlane(): number {
        return this.isTopLevel() ? ClientState.plane | 0 : this.boat()?.plane ?? 0;
    }

    getBaseX(): number {
        return this.isTopLevel() ? ClientState.baseX | 0 : (this.boat()?.regionX ?? 0) * 8;
    }

    getBaseY(): number {
        return this.isTopLevel() ? ClientState.baseY | 0 : (this.boat()?.regionY ?? 0) * 8;
    }

    getSizeX(): number {
        return this.isTopLevel() ? SCENE_SIZE : this.boat()?.sizeXEntity ?? 0;
    }

    getSizeY(): number {
        return this.isTopLevel() ? SCENE_SIZE : this.boat()?.sizeZEntity ?? 0;
    }

    contains(point: WorldPoint | LocalPoint): boolean {
        if ("worldView" in point) {
            return point.worldView === this.id && point.x >= 0 && point.y >= 0
                && point.x < this.getSizeX() * 128 && point.y < this.getSizeY() * 128;
        }
        const x = point.x - this.getBaseX(), y = point.y - this.getBaseY();
        return point.plane === this.getPlane() && x >= 0 && y >= 0 && x < this.getSizeX() && y < this.getSizeY();
    }

    getScene(): Scene {
        return this.scene;
    }

    getCollisionMaps(): CollisionData[] {
        return scenesOf(this.client).collision(this);
    }

    getSelectedSceneTile(): Tile | null {
        const { client } = this;
        const at = client.menuOpen ? client.menuTile : this.tileUnderMouse();
        if (!at) return null;
        const x = at.tileX - this.getBaseX(), y = at.tileY - this.getBaseY();
        return this.scene.getTiles()[at.plane ?? this.getPlane()]?.[x]?.[y] ?? null;
    }

    private tileUnderMouse() {
        const { inputManager: input, camera, sceneGeometry } = this.client;
        if (!input || input.isPointerLock() || !camera.containsScreenPoint(input.mouseX, input.mouseY)) return undefined;
        return sceneGeometry?.tileAt(input.mouseX, input.mouseY);
    }

    isInstance(): boolean {
        return this.isTopLevel() ? ClientState.inInstance : this.boat() !== undefined;
    }

    getMapRegions(): number[] {
        const regions = new Set<number>();
        if (this.isInstance()) {
            for (const chunk of this.getInstanceTemplateChunks().flat(2)) {
                if (chunk >= 0) regions.add(((chunk >> 14 & 0x3ff) >> 3) << 8 | (chunk >> 3 & 0x7ff) >> 3);
            }
            return [...regions];
        }
        const x = this.getBaseX(), y = this.getBaseY();
        for (let regionX = x >> 6; regionX <= (x + this.getSizeX() - 1) >> 6; regionX++) {
            for (let regionY = y >> 6; regionY <= (y + this.getSizeY() - 1) >> 6; regionY++) regions.add(regionX << 8 | regionY);
        }
        return [...regions];
    }

    getInstanceTemplateChunks(): number[][][] {
        if (this.isTopLevel()) return ClientState.instanceTemplateChunks ?? [];
        // The packet's grid has the deck in the middle of a full scene; the view starts at the deck.
        const width = Math.ceil(this.getSizeX() / CHUNK), height = Math.ceil(this.getSizeY() / CHUNK);
        return (this.boat()?.templateChunks ?? []).map((plane) =>
            plane.slice(DECK_CHUNK, DECK_CHUNK + width).map((column) => column.slice(DECK_CHUNK, DECK_CHUNK + height)));
    }

    npcs(): IndexedObjectSet<NPC> {
        return this.view(this.actors.allNpcs(), (index) => this.actors.npc(index));
    }

    players(): IndexedObjectSet<Player> {
        return this.view(this.actors.allPlayers(), (index) => this.actors.player(index));
    }

    worldEntities(): IndexedObjectSet<WorldEntity> {
        return this.boats((id) => worldEntityOf(this.client, this.client.worldViewManager.getWorldEntity(id)!));
    }

    worldViews(): IndexedObjectSet<WorldView> {
        return this.boats((id) => this.actors.worldView(id));
    }

    private boats<T>(make: (id: number) => T): IndexedObjectSet<T> {
        const ids = this.isTopLevel() ? [...placedBoats(this.client).keys()] : [];
        return objectSet(() => ids.map(make), (index) => (ids.includes(index) ? make(index) : null));
    }

    getGraphicsObjects(): GraphicsObject[] {
        const manager = graphicsOf(this.client);
        return (manager?.tileGraphics() ?? [])
            .filter((graphic) => !isClientSpotAnim(graphic.spotId))
            .map((graphic) => graphicsObjectOf(this.client, manager!, graphic))
            .filter((graphic) => graphic.getWorldView() === this);
    }

    private view<T extends NPC | Player>(all: readonly T[], byIndex: (index: number) => T | null): IndexedObjectSet<T> {
        const here = (actor: T | null): actor is T => actor?.getWorldView() === this;
        return objectSet(() => all.filter(here), (index) => {
            const actor = byIndex(index);
            return here(actor) ? actor : null;
        });
    }
}
