import type { NPC } from "./entity/impl/npc/NPC";
import type { Mobile } from "./entity/impl/Mobile";
import type { Player } from "./entity/impl/player/Player";
import { BoatManager } from "./content/sailing/BoatManager";
import { NpcSpawnDefinitionLoader } from "./definition/loader/impl/NpcSpawnDefinitionLoader";
import { Location } from "./model/Location";

export interface ViewTile { x: number; y: number; z: number }

type WorldAccess = {
    getNpcs(): Iterable<NPC | undefined>;
    getNpcsNear(location: Location, distance: number, area: any): Iterable<NPC>;
    getPlayers(): { forEach(callback: (player: Player) => void): void };
};

/** The NPC packet can't place one further than this from the tile it counts from. */
const MAX_NPC_OFFSET = 120, MAX_NPCS = 255, MAX_PLAYERS = 250, NEW_PLAYERS_PER_TICK = 25;

/**
 * Places where somebody sees without being there.
 *
 * A lookout keeps the world around its tiles awake: NPCs walk and fight there although no player is near. A player who
 * looks from afar is sent the NPCs and players near their eyes in place of what is around them, with the camera's tile
 * as the packets' origin. The client side is a plugin's own camera (docs/custom-content.md, "Views").
 */
export class RemoteView {
    /** How far eyes see, in tiles: as a player sees NPCs, but as a circle, so that the edge can be drawn. */
    static readonly SIGHT = 15;

    private static readonly lookouts: (() => Iterable<ViewTile> | undefined)[] = [];
    private static readonly views = new WeakMap<Player, { at: ViewTile; eyes: ViewTile[] }>();
    private static places: ViewTile[] = [];
    private static known = "";

    /** `where()` gives the tiles to keep awake now. It is asked every tick, so it must be cheap. */
    static addLookouts(where: () => Iterable<ViewTile> | undefined): void {
        RemoteView.lookouts.push(where);
    }

    /** From now on the player's view is at `at` and shows what is near one of `eyes`. Call it again when either changes. */
    static look(player: Player, at: ViewTile, eyes: ViewTile[]): void {
        RemoteView.views.set(player, { at, eyes });
    }

    static stopLooking(player: Player): boolean {
        return RemoteView.views.delete(player);
    }

    /** The tile this player looks at, or undefined when they see from where they are. */
    static of(player: Player): ViewTile | undefined {
        return RemoteView.views.get(player)?.at;
    }

    static active(): readonly ViewTile[] {
        return RemoteView.places;
    }

    /** Asks the lookouts again and spawns the NPCs around new places. True when another part of the world has to wake. */
    static refresh(): boolean {
        if (RemoteView.lookouts.length === 0) return false;
        const places: ViewTile[] = [];
        for (const where of RemoteView.lookouts) {
            try {
                places.push(...(where() ?? []));
            } catch (error) {
                console.error("[remote-view] A lookout failed", error);
            }
        }
        RemoteView.places = places;
        const now = [...new Set(places.map(({ x, y, z }) => `${x >> 3},${y >> 3},${z}`))].sort().join(";");
        if (now === RemoteView.known) return false;
        RemoteView.known = now;
        for (const { x, y, z } of places) NpcSpawnDefinitionLoader.activateNear(new Location(x, y, z), RemoteView.SIGHT);
        return true;
    }

    /** Fills the player's local NPCs with what their eyes see: aboard, their own deck's NPCs too. */
    static updateLocalNpcs(player: Player, world: WorldAccess): void {
        const { at, eyes } = RemoteView.views.get(player)!;
        const area = RemoteView.areaOf(player), boat = RemoteView.boatOf(player), found = new Set<NPC>();
        for (const npc of world.getNpcs()) {
            const other = npc && RemoteView.boatOf(npc);
            if (other && (other === boat || (RemoteView.areaOf(npc) === area && RemoteView.sees(eyes, BoatManager.rootLocation(npc))))) found.add(npc);
        }
        for (const eye of eyes) {
            if (eye.z !== at.z) continue;
            for (const npc of world.getNpcsNear(new Location(eye.x, eye.y, eye.z), RemoteView.SIGHT, area)) {
                const location = npc.getLocation();
                if (npc.isNeedsPlacement() || !npc.canBeObservedBy(player)) continue;
                if (RemoteView.offset(location, at) <= MAX_NPC_OFFSET && RemoteView.sees([eye], location)) found.add(npc);
            }
        }
        const nearest = [...found].sort((a, b) =>
            RemoteView.offset(BoatManager.rootLocation(a), at) - RemoteView.offset(BoatManager.rootLocation(b), at)).slice(0, MAX_NPCS);
        RemoteView.fill(player.getLocalNpcs(), nearest, MAX_NPCS);
    }

    static updateLocalPlayers(player: Player, world: WorldAccess): void {
        const { at, eyes } = RemoteView.views.get(player)!;
        const area = RemoteView.areaOf(player), boat = RemoteView.boatOf(player), found: Player[] = [];
        world.getPlayers().forEach((other) => {
            if (!other || other === player || other.isNeedsPlacement() || RemoteView.areaOf(other) !== area) return;
            const location = BoatManager.rootLocation(other);
            if ((boat && RemoteView.boatOf(other) === boat) || (location.getZ() === at.z && RemoteView.sees(eyes, location))) found.push(other);
        });
        RemoteView.fill(player.getLocalPlayers(), found, MAX_PLAYERS, NEW_PLAYERS_PER_TICK);
    }

    private static sees(eyes: ViewTile[], location: Location): boolean {
        return eyes.some(({ x, y, z }) => z === location.getZ() && Math.hypot(location.getX() - x, location.getY() - y) <= RemoteView.SIGHT);
    }

    private static offset(location: Location, at: ViewTile): number {
        return Math.max(Math.abs(location.getX() - at.x), Math.abs(location.getY() - at.y));
    }

    private static boatOf(mobile: Mobile): unknown {
        return BoatManager.getBoatAboard(mobile) ?? null;
    }

    private static areaOf(mobile: Mobile): unknown {
        return BoatManager.syncArea(mobile) ?? null;
    }

    /** Who was in the list keeps the place, as the sync state counts on the order. */
    private static fill<T>(list: T[], wanted: T[], most: number, fresh = Infinity): void {
        const wants = new Set(wanted), kept = list.filter((one) => wants.has(one)), had = new Set(kept);
        const added = wanted.filter((one) => !had.has(one)).slice(0, Math.max(0, Math.min(fresh, most - kept.length)));
        list.splice(0, list.length, ...kept, ...added);
    }
}
