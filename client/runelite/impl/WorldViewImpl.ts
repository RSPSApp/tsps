import type { NPC, Player } from "@runelite/api/Client";
import type { LocalPoint } from "@runelite/api/coords/LocalPoint";
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { type IndexedObjectSet, type WorldView, TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import { ClientState } from "../../game/ClientState";
import type { OsrsClient } from "../../game/OsrsClient";
import type { Actors } from "./Actors";

const SCENE_SIZE = 104;

/** The main scene (-1), read live from the last player sync and region load, or a boat's. */
export class WorldViewImpl implements WorldView {
    constructor(
        private readonly client: OsrsClient,
        private readonly actors: Actors,
        private readonly id: number,
    ) {}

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
        return this.isTopLevel() ? SCENE_SIZE : this.boat()?.sizeX ?? 0;
    }

    getSizeY(): number {
        return this.isTopLevel() ? SCENE_SIZE : this.boat()?.sizeY ?? 0;
    }

    contains(point: WorldPoint | LocalPoint): boolean {
        if ("worldView" in point) {
            return point.worldView === this.id && point.x >= 0 && point.y >= 0
                && point.x < this.getSizeX() * 128 && point.y < this.getSizeY() * 128;
        }
        const x = point.x - this.getBaseX(), y = point.y - this.getBaseY();
        return point.plane === this.getPlane() && x >= 0 && y >= 0 && x < this.getSizeX() && y < this.getSizeY();
    }

    npcs(): IndexedObjectSet<NPC> {
        return this.view(this.actors.allNpcs(), (index) => this.actors.npc(index));
    }

    players(): IndexedObjectSet<Player> {
        return this.view(this.actors.allPlayers(), (index) => this.actors.player(index));
    }

    private view<T extends NPC | Player>(all: readonly T[], byIndex: (index: number) => T | null): IndexedObjectSet<T> {
        const here = (actor: T | null): actor is T => actor?.getWorldView() === this;
        return {
            byIndex: (index) => {
                const actor = byIndex(index);
                return here(actor) ? actor : null;
            },
            [Symbol.iterator]: () => all.filter(here)[Symbol.iterator](),
        };
    }
}
