import { CachePipeline } from "../../cache/CachePipeline";
import type { Mobile } from "../../entity/impl/Mobile";
import type { Player } from "../../entity/impl/player/Player";
import { packTemplateChunk } from "../../model/areas/impl/TemplatedInstanceArea";
import {
    encodeLocAddChange,
    encodeLocDel,
    encodeRebuildWorldEntity,
    encodeWorldEntityInfo,
    type WorldEntityPosition,
    type WorldEntitySpawn,
    type WorldEntityUpdate,
} from "../../../net/protocol/ClientProtocol";
import type { Boat } from "./Boat";
import { BoatManager } from "./BoatManager";
import { World } from "../../World";
import type { BoatDeckLoc } from "./BoatSpec";

/** How far from a viewer (their root tile, in tiles) a boat is shown. */
export const BOAT_VIEW_DISTANCE = 32;
/**
 * WORLDENTITY_INFO has a one-byte length. An update is at most 19 bytes and a spawn 25, so
 * capping the list at 8 boats (and 4 new ones a tick) keeps it under 255.
 */
const MAX_BOATS_IN_VIEW = 8;
const MAX_NEW_BOATS_PER_TICK = 4;

interface ViewerState {
    /** The session these boats were sent to: a new one (a player taken over) has none of them. */
    session: unknown;
    /** Boats the client has, in the client's order. */
    order: number[];
    /** The boat sent for each entity index (an index is reused once its boat is gone). */
    boats: Map<number, Boat>;
    /** The position each boat was last sent at. */
    positions: Map<number, WorldEntityPosition>;
    /** How many of each boat's deck loc changes the client has. */
    locChanges: Map<number, number>;
    /** Each boat's teleport count when last sent: a newer one is sent as a jump (update type 3). */
    teleports: Map<number, number>;
}

/**
 * Keeps each player's client in step with the boats around them, like NPC sync: a boat that
 * comes into range is built (its deck scene, then the spawn, then its deck locs), a boat in
 * range is moved, and one that leaves range is removed.
 */
export class WorldEntitySync {
    private static readonly viewers = new WeakMap<object, ViewerState>();

    /**
     * The packets to send this tick, before player sync, or none if nothing changed. `viewer` names the client they go to: the
     * player's own, or a second one watching the same player (a frame tap that joined mid-session, PlayerSession.flushTapStream).
     */
    public static flush(player: Player, viewer: object = player): Buffer[] {
        let state = WorldEntitySync.viewers.get(viewer);
        const session = player.getSession?.();
        if (!state || state.session !== session) {
            state = { session, order: [], boats: new Map(), positions: new Map(), locChanges: new Map(), teleports: new Map() };
            WorldEntitySync.viewers.set(viewer, state);
        }
        const visible = WorldEntitySync.boatsInView(player);
        const visibleIds = new Set(visible.map((boat) => boat.entityIndex));

        const updates: WorldEntityUpdate[] = [];
        const kept: number[] = [];
        /** Deck locs changed (facilities built or removed) on boats the client already has. */
        const changedLocs: Buffer[] = [];
        for (const entityIndex of state.order) {
            const boat = BoatManager.getBoat(entityIndex);
            if (!boat || boat !== state.boats.get(entityIndex) || !visibleIds.has(entityIndex)) {
                updates.push({ updateType: 0 });
                state.boats.delete(entityIndex);
                state.positions.delete(entityIndex);
                state.locChanges.delete(entityIndex);
                state.teleports.delete(entityIndex);
                continue;
            }
            kept.push(entityIndex);
            const { count, changes } = BoatManager.deckLocChanges(boat, state.locChanges.get(entityIndex) ?? 0);
            state.locChanges.set(entityIndex, count);
            changedLocs.push(...changes.map((loc) => WorldEntitySync.encodeDeckLoc(boat, loc)));
            const position = WorldEntitySync.positionOf(boat);
            const last = state.positions.get(entityIndex)!;
            const delta = {
                x: position.x - last.x,
                y: 0,
                z: position.z - last.z,
                orientation: position.orientation - last.orientation,
            };
            if (boat.teleportCount !== (state.teleports.get(entityIndex) ?? 0)) {
                // A teleport: the client places the boat there at once instead of sailing it over.
                updates.push({ updateType: 3, delta });
                state.positions.set(entityIndex, position);
                state.teleports.set(entityIndex, boat.teleportCount);
            } else if (delta.x === 0 && delta.z === 0 && delta.orientation === 0) {
                updates.push({ updateType: 1 });
            } else {
                updates.push({ updateType: 2, delta });
                state.positions.set(entityIndex, position);
            }
        }

        const packets: Buffer[] = [];
        const spawns: WorldEntitySpawn[] = [];
        const locs: Buffer[] = [];
        const room = Math.min(MAX_NEW_BOATS_PER_TICK, MAX_BOATS_IN_VIEW - kept.length);
        for (const boat of visible) {
            if (spawns.length >= room) break;
            // An index despawned this tick can't be respawned in the same packet.
            if (state.order.includes(boat.entityIndex)) continue;
            const position = WorldEntitySync.positionOf(boat);
            packets.push(WorldEntitySync.encodeScene(boat));
            spawns.push({
                entityIndex: boat.entityIndex,
                sizeX: boat.sizeX,
                sizeZ: boat.sizeZ,
                configId: boat.configId,
                drawMode: WorldEntitySync.drawModeOf(player, boat),
                position,
            });
            state.boats.set(boat.entityIndex, boat);
            state.positions.set(boat.entityIndex, position);
            state.locChanges.set(boat.entityIndex, BoatManager.deckLocChanges(boat).count);
            state.teleports.set(boat.entityIndex, boat.teleportCount);
            locs.push(...WorldEntitySync.encodeDeckLocs(boat));
        }

        const changed = spawns.length > 0 || updates.some((update) => update.updateType !== 1);
        state.order = [...kept, ...spawns.map((spawn) => spawn.entityIndex)];
        if (!changed) return [...packets, ...changedLocs];
        packets.push(encodeWorldEntityInfo(updates, spawns), ...locs, ...changedLocs);
        return packets;
    }

    /**
     * Whether a viewer's client can be sent an actor: one on a boat's deck only once the client
     * has that boat. The client places a deck actor from its boat's deck, so without the boat it
     * has nowhere to put it (the gateway put it beside the viewer: Gurtob and Ros ashore at the
     * chompy hunting grounds, #6599, seen from further than BOAT_VIEW_DISTANCE). `viewer` is the client, as in flush: a
     * frame tap's stream has boats of its own.
     */
    public static showsActor(viewer: object, actor: Mobile): boolean {
        const boat = BoatManager.getBoatAboard(actor);
        return !boat || WorldEntitySync.viewers.get(viewer)?.boats.get(boat.entityIndex) === boat;
    }

    /** Every player whose client has this boat: who live sends its deck's animations and its shots (rsprox 235/1016 tick 17257). */
    public static viewersOf(boat: Boat): Player[] {
        const viewers: Player[] = [];
        World.forEachNetworkPlayer((player) => {
            if (WorldEntitySync.viewers.get(player)?.boats.get(boat.entityIndex) === boat) viewers.push(player);
        });
        return viewers;
    }

    /** Whether any boat is in the player's view (an idle bot's sync is skipped only with none: BotPlayerSession). */
    public static anyInView(player: Player): boolean {
        return WorldEntitySync.boatsInView(player).length > 0;
    }

    /** Boats near the player's root tile, nearest first, with the one they're on always shown. */
    public static boatsInView(player: Player): Boat[] {
        const root = BoatManager.rootLocation(player);
        const aboard = BoatManager.getBoatAboard(player);
        const distance = (boat: Boat) =>
            Math.max(Math.abs(boat.tileX - root.getX()), Math.abs(boat.tileY - root.getY()));
        return BoatManager.all()
            .filter((boat) => boat === aboard
                || (boat.level === root.getZ() && distance(boat) <= BOAT_VIEW_DISTANCE
                    && BoatManager.canSeeBoat(player, boat)))
            .sort((a, b) => (a === aboard ? -1 : b === aboard ? 1 : distance(a) - distance(b)))
            .slice(0, MAX_BOATS_IN_VIEW);
    }

    /**
     * How the client draws a boat among the rest (OSRS worldentity_info `priority`): 2 the viewer's
     * own, 1 another player's, which is flattened while it lies over anyone or another boat, and 0
     * a ship that is nobody's. In the recordings the player's own hull always has 2 (275 of 275
     * boats they stood on) and a hull with only others aboard 1 (37 of 37).
     */
    public static drawModeOf(viewer: Player, boat: Boat): number {
        if (boat.drawMode !== undefined) return boat.drawMode;
        const owner = boat.mooredFor ?? boat.ownerPlayerId;
        if (owner < 0) return 0;
        return owner === viewer.getIndex?.() ? 2 : 1;
    }

    private static positionOf(boat: Boat): WorldEntityPosition {
        return { x: boat.fineX, y: 0, z: boat.fineY, orientation: boat.angle };
    }

    /**
     * The deck scene: the boat's template zones (8x8 tiles each, a sloop's are 1x2) copied into
     * a 13x13 scene from its centre chunk.
     */
    private static encodeScene(boat: Boat): Buffer {
        const spec = BoatManager.getSpec(boat)!;
        const chunks = Array.from({ length: 4 }, () =>
            Array.from({ length: 13 }, () => new Array<number>(13).fill(-1)));
        for (let plane = 0; plane < 4; plane++) {
            for (let zoneX = 0; zoneX < Math.ceil(spec.sizeX / 8); zoneX++) {
                for (let zoneY = 0; zoneY < Math.ceil(spec.sizeZ / 8); zoneY++) {
                    chunks[plane][6 + zoneX][6 + zoneY] = packTemplateChunk({
                        sourceChunkX: spec.templateChunkX + zoneX,
                        sourceChunkY: spec.templateChunkY + zoneY,
                        sourcePlane: plane,
                        rotation: 0,
                    });
                }
            }
        }
        const regionId = ((spec.templateChunkX >> 3) << 8) | (spec.templateChunkY >> 3);
        return encodeRebuildWorldEntity(
            boat.entityIndex, boat.configId, boat.sizeX, boat.sizeZ,
            boat.deckRegionX, boat.deckRegionY, chunks, [CachePipeline.getXtea(regionId)],
        );
    }

    /** The deck locs a client that has just been sent the deck scene still needs, as they are now. */
    private static encodeDeckLocs(boat: Boat): Buffer[] {
        const spec = BoatManager.getSpec(boat)!;
        if (!boat.static) return spec.locs.map((loc) => WorldEntitySync.encodeDeckLoc(boat, loc));
        // A static ship's template already draws its own locs; only its explicit dynamic
        // additions/overrides are sent, and the tiles changed since it spawned.
        const slot = (loc: BoatDeckLoc) => `${loc.level},${loc.x},${loc.y},${loc.shape}`;
        const sent = new Map<string, BoatDeckLoc>();
        for (const loc of [...spec.syncLocs ?? [], ...BoatManager.deckLocChanges(boat).changes]) sent.set(slot(loc), loc);
        for (const loc of spec.locs) if (sent.has(slot(loc))) sent.set(slot(loc), loc);
        return Array.from(sent.values(), (loc) => WorldEntitySync.encodeDeckLoc(boat, loc));
    }

    private static encodeDeckLoc(boat: Boat, loc: BoatDeckLoc): Buffer {
        if (loc.removed) return encodeLocDel(boat.deckBaseX + loc.x, boat.deckBaseY + loc.y, loc.level, loc.shape, loc.rotation);
        return encodeLocAddChange(loc.id, boat.deckBaseX + loc.x, boat.deckBaseY + loc.y, loc.level, loc.shape, loc.rotation, loc.opFlags);
    }
}
