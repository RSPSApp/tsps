
import { SharedAppearances } from "../net/SharedAppearances";
import { Server } from '../Server';
import { MobileList } from '../game/entity/impl/MobileList'
import { ItemOnGround } from './entity/impl/grounditem/ItemOnGround';
import { ItemOnGroundManager } from './entity/impl/grounditem/ItemOnGroundManager';
import { NPC } from './entity/impl/npc/NPC';
import { CoordinateState } from './entity/impl/npc/NPCMovementCoordinator';
import { GameObject } from './entity/impl/object/GameObject';
import { MapObjects } from './entity/impl/object/MapObjects';
import { RemovedObjectList } from './entity/impl/object/RemovedObjectList';
import { Player } from './entity/impl/player/Player';
import { Graphic } from './model/Graphic';
import { Location } from './model/Location';
import { AreaManager } from './model/areas/AreaManager';
import { TaskManager } from './task/TaskManager';
import { GameConstants } from '../game/GameConstants'
import { Misc } from '../util/Misc';
import { TreeMap } from 'treemap'
import { PluginManager } from '../plugins/PluginManager';
import { ServerPerf } from '../util/ServerPerf';
import { CrossFloor } from "./CrossFloor";
import { RemoteView, type ViewTile } from "./RemoteView";
import { ActiveRegionIndex, ActiveRegionSnapshot } from './ActiveRegionIndex';
import { ShopManager } from './model/container/shop/ShopManager';
import { BoatManager } from "./content/sailing/BoatManager";
import { WorldEntitySync } from "./content/sailing/WorldEntitySync";
import type { Mobile } from "./entity/impl/Mobile";
import { HitQueue } from './content/combat/hit/HitQueue';
import { NpcSpawnDefinitionLoader } from './definition/loader/impl/NpcSpawnDefinitionLoader';

const ATTR_SKIP_PERSISTENCE = "bot-skip-persistence";

export class World {
    // 2048 leaves headroom above the 2000-bot stress-test mode (see
    // StressTestBots.plugin.js) plus real players; protocol player-index
    // encoding uses 16 bits, so this is nowhere near the wire limit.
    private static readonly MAX_PLAYERS = 2048;
    // As OSRS: NPC indices are 16 bits on the wire (npc info), with 0xffff ending the list, so
    // indices run 1-65534. The map's own spawns alone are over 30,000.
    private static readonly MAX_NPCS = 65534;
    private static readonly IDLE_BOT_PROCESS_STRIDE = 2;
    private static readonly BOT_PROCESS_LOD_CHUNK_SIZE_TILES = 32;
    private static readonly BOT_PROCESS_LOD_NEAR_DISTANCE_TILES = 15;
    private static readonly BOT_PROCESS_LOD_MEDIUM_DISTANCE_TILES = 48;
    private static readonly BOT_PROCESS_LOD_NEAR_STRIDE = 1;
    private static readonly BOT_PROCESS_LOD_MEDIUM_STRIDE = 2;
    private static readonly BOT_PROCESS_LOD_FAR_STRIDE = 12;
    private static readonly UPDATE_BUCKET_RADIUS = 2;
    private static players: MobileList<Player> = new MobileList<Player>(
        World.MAX_PLAYERS,
        (player) => World.registerPlayerPosition(player),
        (player) => World.unregisterPlayerPosition(player)
    );
    // TODO: Wire player bot storage back in when bot support is restored.
    private static playerBots: Map<string, any> = new Map<string, any>();
    private static npcs: MobileList<NPC> = new MobileList<NPC>(
        World.MAX_NPCS,
        // The owner index and the areas' lists follow the list itself, so every way in and out (the
        // queues, PluginManager.removeNpc's direct removal, a rolled-back add) keeps them exact.
        (npc) => { World.registerNpcPosition(npc); NPC.indexOwner(npc); },
        (npc) => { World.unregisterNpcPosition(npc); NPC.forgetOwner(npc); AreaManager.forgetNpc(npc); },
        // A removed NPC's index waits for the cycle's updates before another NPC can take it.
        { holdFreedSlots: true }
    );
    private static items: ItemOnGround[] = [];
    private static playerArray: Player[] = []
    private static activeNpcsForUpdate: NPC[] = [];
    /** Whether a region woke since activeNpcsForUpdate was made: it is made again when it is next read, not once per crossing. */
    private static activeNpcsStale = false;
    private static npcsAddedSinceLastCollection = new Set<NPC>();
    private static combatActiveNpcs = new Set<NPC>();
    private static playerTileOccupants: Map<string, Player[]> = new Map();
    private static npcTileOccupants: Map<string, NPC[]> = new Map();
    /**
     * OSRS's NPC flag is one bit a tile, not a count of who stands there (osrs-docs: Entity
     * Collision): an NPC stepping on sets it, and stepping off clears it even under another NPC
     * still standing there; a player stepping off clears it too. A tile an NPC stands on stops
     * other NPCs only while its flag is up, which is how NPCs come to stack. The tiles an NPC
     * stands on whose flag has been cleared since it stepped on them; it raises them again by trying to
     * move (World.raiseNpcFlags). rsprox (TzHaar-Ket-Rak, Yt-HurKot chasing a player running through them): 27 of 29
     * stacks formed on a tile the player had just crossed, the rest on one an NPC had just left.
     */
    private static clearedNpcFlags: WeakMap<NPC, Set<string>> = new WeakMap();
    private static npcRegionOccupants: Map<string, Set<NPC>> = new Map();
    private static activeRegionIndex: ActiveRegionIndex = new ActiveRegionIndex(1);
    private static realPlayerObserverBuckets: Map<string, Array<{ x: number; y: number; z: number }>> = new Map();
    private static realPlayerObserverCount = 0;
    private static playerUpdateBuckets: Map<string, Player[]> = new Map();
    private static npcUpdateBuckets: Map<string, NPC[]> = new Map();
    /**
     * Stress runs only: include bots in visibility work so the O(players^2) local
     * player/npc maintenance is actually exercised. Bots still receive no packets -
     * this separates "whose view is computed" from "who gets written to".
     */
    private static stressBotUpdatesCache?: boolean;
    /**
     * Read lazily, not as a static initialiser: Server.ts imports World before it
     * parses argv, so a load-time read would always see the flag unset.
     */
    private static get STRESS_BOT_UPDATES(): boolean {
        return (World.stressBotUpdatesCache ??= process.env.STRESS_TEST_BOT_UPDATES === "1");
    }
    private static playerProcessOrder: Player[] = [];
    private static nextPlayerOrderShuffleCycle = 0;

    /**
     * The collection of active {@link GameObject}s..
     */
    private static objects: GameObject[] = [];

    /**
     * The collection of removed {@link GameObject}s..
     */
    private static removedObjects: RemovedObjectList = new RemovedObjectList();

    /**
     * The collection of {@link Players}s waiting to be added to the game.
     */
    private static addPlayerQueue = new Array<Player>();

    /**
     * The collection of {@link Players}s waiting to be removed from the game.
     */
    private static removePlayerQueue = new Array<Player>();
    /** Logout button presses waiting for the next tick to answer them. */
    private static logoutRequests = new Set<Player>();

    /**
     * The collection of {@link Players}s waiting to be added to the game.
     */
    public static addNPCQueue = new Array<NPC>();

    /**
     * The collection of {@link Players}s waiting to be removed from the game.
     */
    private static removeNPCQueue = new Array<NPC>();

    private static processCycle = 0;
    /** How long nobody has been near a map square before its scenery is packed again. */
    private static readonly MAP_QUIET_MS = 5 * 60 * 1000;
    /** When a player was last in or next to a map square, by region id. */
    private static readonly mapNearPlayerAt = new Map<number, number>();

    public players = new MobileList<Player>(0);
    public npcs = new MobileList<NPC>(0);
    public playerBots = new Map<string, any>();
    public items = new Array<ItemOnGround>();
    public objects = new Array<GameObject>();
    public removedObjects = new Set<GameObject>();
    public addPlayerQueue = new Array<Player>();
    public removePlayerQueue = new Array<Player>();
    public addNPCQueue = new Array<NPC>();
    public removeNPCQueue = new Array<NPC>();

    public static getPlayerById(id: number): Player | undefined {
        return this.playerArray.find(player => player.id === id);
    }

    /**
     * The list slot a name was last found in, by the name as it was asked for. Scripts, plugins and panels look players
     * up by name many times a tick, and going through everyone online for it, formatting each name, cost
     * more the more players there were. An entry counts only while whoever stands in that slot has the
     * same username, so logging out, a reused slot and a rename need no upkeep here, and it holds no player.
     */
    private static foundByName = new Map<string, { index: number; username: string }>();
    private static readonly MAX_FOUND_NAMES = 16384;

    public static getPlayerByName(username: string): Player | undefined {
        const found = this.foundByName.get(username);
        if (found) {
            const player = this.players.get(found.index);
            if (player?.getUsername() === found.username) return player;
            this.foundByName.delete(username);
        }
        const name = Misc.formatNameForProtocol(username);
        const player = this.players.search(p => p && p.getUsername && Misc.formatNameForProtocol(p.getUsername()) === name);
        if (player && player.getIndex) {
            if (this.foundByName.size >= this.MAX_FOUND_NAMES) this.foundByName.clear();
            this.foundByName.set(username, { index: player.getIndex(), username: player.getUsername() });
        }
        return player;
    }

    public static isPlayerSessionConnected(player: Player): boolean {
        if (!player) {
            return false;
        }
        const channel: any = player.getSession?.()?.getChannel?.();
        if (!channel) {
            return false;
        }
        if (typeof channel.readyState === "number") {
            // ws WebSocket: 1 = OPEN
            return channel.readyState === 1;
        }
        if (typeof channel.connected === "boolean") {
            // socket.io Socket
            return channel.connected;
        }
        return true;
    }

    public static forEachNetworkPlayer(consumer: (player: Player) => void): void {
        if (typeof consumer !== "function") {
            return;
        }
        World.players.forEach((player) => {
            if (!World.shouldRunNetworkUpdates(player)) {
                return;
            }
            consumer(player);
        });
        World.observers.forEach(consumer);
    }

    public static getNetworkPlayerCount(): number {
        let count = 0;
        World.forEachNetworkPlayer(() => count++);
        return count - World.observers.size;
    }

    /** The slot no player gets (they are handed out lowest first): what an observer's own client stream calls itself. */
    public static readonly OBSERVER_INDEX = World.MAX_PLAYERS - 1;
    /**
     * Viewers without a character (an area recording): sent what a player standing there is sent, and they keep the place awake
     * as a player does, but nobody is there. Not in `players`, so no plugin, NPC or player meets them.
     */
    private static readonly observers = new Set<Player>();

    public static addObserver(observer: Player): void {
        observer.setIndex(World.OBSERVER_INDEX);
        World.observers.add(observer);
        NpcSpawnDefinitionLoader.activateNear(observer.getLocation(), observer.getNpcViewDistance());
        World.wakeRegions();
    }

    public static removeObserver(observer: Player): void {
        if (World.observers.delete(observer)) World.wakeRegions();
    }

    /** Every observer with `location` in its area. */
    public static forEachObserver(location: Location, consumer: (observer: Player) => void): void {
        World.observers.forEach((observer) => {
            if (World.observes(observer, location)) consumer(observer);
        });
    }

    /** Whether `viewer` is an observer with `location` in its area: an effect there reaches it however far from its middle. */
    public static observes(viewer: Player, location: Location): boolean {
        return World.observers.has(viewer) && location.isWithinDistance(viewer.getLocation(), viewer.getNpcViewDistance());
    }

    /**
    * Broadcasts a message to all players in the game.
    *
    * @param message
    *            The message to broadcast.
    */
    public static sendMessage(message: string) {
        World.forEachNetworkPlayer((player) =>
            player.sendMessage(message)
        );
    }

    /**
    * Broadcasts a message to all staff-members in the game.
    *
    * @param message
    *            The message to broadcast.
    */
    public static sendStaffMessage(message: string) {
        World.forEachNetworkPlayer((player) => {
            if (player.isStaff()) {
                player.sendMessage(message);
            }
        });
    }

    /**
    * Saves all players in the game.
    */
    /** Saves every online player (except those marked to skip persistence), recording `reason`. */
    public static savePlayers(reason: string = "save") {
        let saved = 0;
        let failed = 0;
        this.players.forEach(player => {
            if (!player) {
                return;
            }
            if (player.getAttribute?.(ATTR_SKIP_PERSISTENCE) === true) {
                return;
            }
            try {
                GameConstants.PLAYER_PERSISTENCE.cancelRequestedSave(player);
                GameConstants.PLAYER_PERSISTENCE.save(player, reason);
                saved++;
            } catch (err) {
                failed++;
                console.error(`[world] Failed to save player ${player.getUsername?.() ?? "unknown"}`, err);
            }
        });
        if (saved > 0 || failed > 0) {
            console.info(`[world] savePlayers queued: saved=${saved}, failed=${failed}`);
        }
        return { saved, failed };
    }

    public static getPlayers(): MobileList<Player> {
        return this.players;
    }

    public static getProcessCycle(): number {
        return this.processCycle;
    }

    public static getNpcs(): MobileList<NPC> {
        return this.npcs;
    }

    public static getActiveNpcsForUpdate(): NPC[] {
        return World.currentActiveNpcs();
    }

    private static currentActiveNpcs(): NPC[] {
        if (World.activeNpcsStale) World.recollectActiveNpcs();
        return World.activeNpcsForUpdate;
    }

    private static recollectActiveNpcs(): void {
        World.activeNpcsStale = false;
        World.activeNpcsForUpdate = World.collectActiveNpcsForUpdate();
    }

    public static markNpcCombatActive(npc: NPC, active: boolean): void {
        if (!npc) return;
        if (active) World.combatActiveNpcs.add(npc);
        else World.combatActiveNpcs.delete(npc);
    }

    public static getActiveRegionSnapshot(): ActiveRegionSnapshot {
        return World.activeRegionIndex.getSnapshot();
    }

    public static isLocationActive(location: Location): boolean {
        return World.activeRegionIndex.isLocationActive(location.getX(), location.getY(), location.getZ());
    }

    public static markActiveRegionsDirty(): void {
        World.refreshActiveRegions();
    }

    private static getRegionKey(x: number, y: number, z: number): string {
        return `${z}:${x >> 6}:${y >> 6}`;
    }

    private static getUpdateBucketKey(x: number, y: number, z: number): string {
        return `${z}:${x >> 3}:${y >> 3}`;
    }

    private static getNpcTileKey(x: number, y: number, z: number): string {
        return `${z}:${x}:${y}`;
    }

    private static addPlayerToTileOccupants(player: Player, location: Location | null | undefined): void {
        if (!player || !location) return;
        const key = World.getNpcTileKey(location.getX(), location.getY(), location.getZ());
        const bucket = World.playerTileOccupants.get(key);
        if (bucket) {
            if (!bucket.includes(player)) bucket.push(player);
        } else {
            World.playerTileOccupants.set(key, [player]);
        }
    }

    private static removePlayerFromTileOccupants(player: Player, location: Location | null | undefined): void {
        if (!player || !location) return;
        const key = World.getNpcTileKey(location.getX(), location.getY(), location.getZ());
        const bucket = World.playerTileOccupants.get(key)?.filter((candidate) => candidate !== player);
        if (!bucket?.length) World.playerTileOccupants.delete(key);
        else World.playerTileOccupants.set(key, bucket);
        // Players remove the ordinary NPC flag on departure, even if an NPC spawned
        // beneath them after arrival. Physical occupancy and Full blocking stay intact.
        World.clearNpcFlag(key, player.getPrivateArea?.() ?? null);
    }

    public static registerPlayerPosition(player: Player, location: Location | null | undefined = player?.getLocation?.()): void {
        if (location) NpcSpawnDefinitionLoader.activateNear(location, player.getNpcViewDistance?.());
        World.addPlayerToTileOccupants(player, location);
    }

    public static unregisterPlayerPosition(player: Player, location: Location | null | undefined = player?.getLocation?.()): void {
        World.removePlayerFromTileOccupants(player, location);
    }

    public static onPlayerMoved(
        player: Player,
        previousLocation: Location | null | undefined,
        nextLocation: Location | null | undefined
    ): void {
        if (!player || !previousLocation || !nextLocation || previousLocation.equals(nextLocation)) return;
        const teleportSerial = player.getTeleportSerial();
        player.claimTileOccupancy?.();
        // Only the tile left: arriving lowers nothing (docs/entity-collision.md, "Players").
        World.removePlayerFromTileOccupants(player, previousLocation);
        World.addPlayerToTileOccupants(player, nextLocation);
        if ((previousLocation.getX() >> 6) !== (nextLocation.getX() >> 6)
            || (previousLocation.getY() >> 6) !== (nextLocation.getY() >> 6)
            || previousLocation.getZ() !== nextLocation.getZ()) {
            NpcSpawnDefinitionLoader.activateNear(nextLocation, player.getNpcViewDistance?.());
            // A bot an administrator drives wakes the regions around it, as a player does.
            if ((player.isUnwatchedBot?.() ?? player.isPlayerBot?.()) !== true) {
                World.refreshActiveRegions();
                World.activeNpcsStale = true;
            }
            PluginManager.emitPlayerMapSquareChange({ player, previous: previousLocation, location: nextLocation });
        }
        // Existing map-square hooks can move the player recursively. That move already emits its
        // own notification; never publish the stale outer destination as the current location.
        if (player.isRegistered() && player.getLocation().equals(nextLocation)
            && player.getTeleportSerial() === teleportSerial) {
            PluginManager.emitPlayerLocationChange({
                player, previous: previousLocation.clone(), location: nextLocation.clone(),
            });
        }
    }

    public static onPlayerAreaChanged(player: Player, previousPrivateArea: any): void {
        const location = player.getLocation();
        const key = World.getNpcTileKey(location.getX(), location.getY(), location.getZ());
        // Changing instances is a departure and arrival even without changing coordinates.
        World.clearNpcFlag(key, previousPrivateArea);
        World.clearNpcFlag(key, player.getPrivateArea() ?? null);
    }

    public static isPlayerOccupyingTile(
        location: Location | null | undefined,
        ignoredPlayer: Player | null = null,
        size = 1,
        privateArea?: any,
        // NPC movement only: a player who has not moved since logging in does not block NPCs yet
        // (live; LostCity PLAYER_OCC). Other callers (a rolling block, arena placement) still
        // see every player standing there.
        blockingNpcsOnly = false,
        /** A step's source: tiles its footprint already covers are skipped (World.coversTile). */
        from: Location | null = null,
        /** A moving NPC only its owner sees: players who cannot see it do not stop it (World.seenTogether). */
        mover: NPC | null = null
    ): boolean {
        if (!location) return false;
        for (let x = 0; x < Math.max(1, size); x++) {
            for (let y = 0; y < Math.max(1, size); y++) {
                if (World.coversTile(from, size, location.getX() + x, location.getY() + y, location.getZ())) continue;
                const key = World.getNpcTileKey(location.getX() + x, location.getY() + y, location.getZ());
                if (World.playerTileOccupants.get(key)?.some((player) => player && player !== ignoredPlayer &&
                    (privateArea === undefined || player.getPrivateArea() === privateArea) &&
                    (!blockingNpcsOnly || player.isOccupyingTile?.() !== false) &&
                    // A personal NPC walks past players who cannot see it, and through its owner (a quest dog leading the way)
                    // unless it is fighting them: a chase ends beside its target (docs/entity-collision.md, "Personal NPCs").
                    (!mover || (mover.canBeObservedBy(player) && !(mover.isOwnerOnly?.() && mover.getOwner() === player &&
                        mover.getCombat().getTarget() !== player))))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static getBotProcessObserverBucketKey(x: number, y: number, z: number): string {
        return `${z}:${Math.floor(x / World.BOT_PROCESS_LOD_CHUNK_SIZE_TILES)}:${Math.floor(y / World.BOT_PROCESS_LOD_CHUNK_SIZE_TILES)}`;
    }

    private static addNpcToTileOccupants(npc: NPC, location: Location | null | undefined): void {
        if (!npc || !location) {
            return;
        }
        const size = Math.max(1, npc.getSize());
        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
                const key = World.getNpcTileKey(location.getX() + x, location.getY() + y, location.getZ());
                const bucket = World.npcTileOccupants.get(key);
                if (bucket) {
                    if (!bucket.includes(npc)) bucket.push(npc);
                } else {
                    World.npcTileOccupants.set(key, [npc]);
                }
                // Stepping on raises the tile's flag.
                World.clearedNpcFlags.get(npc)?.delete(key);
            }
        }
    }

    /**
     * Lowers the NPC flag on a tile (World.clearedNpcFlags): the NPCs standing there in `privateArea`
     * stop blocking other NPCs there until they move or try to. NPCs that hold none (NPC.holdsNpcFlag)
     * never raise or lower it.
     */
    private static clearNpcFlag(key: string, privateArea: any, leaving: NPC | null = null): void {
        // Only an NPC that holds the flag can lower it: a pet never raises it, and a hidden NPC
        // is out of the world and blocks nothing.
        if (leaving && (!leaving.holdsNpcFlag() || !leaving.isVisible())) return;
        for (const npc of World.npcTileOccupants.get(key) ?? []) {
            if (npc === leaving || !npc.holdsNpcFlag() || (npc.getPrivateArea() ?? null) !== (privateArea ?? null)) continue;
            // An NPC no one sees together with this one never stood in its way, so it lowers nothing (World.seenTogether).
            if (leaving && !World.seenTogether(leaving, npc)) continue;
            let cleared = World.clearedNpcFlags.get(npc);
            if (!cleared) World.clearedNpcFlags.set(npc, cleared = new Set());
            cleared.add(key);
        }
    }

    /**
     * An NPC stepping off a tile a player stands on lowers the player's hold on it as well: other
     * NPCs walk onto the player until the player next moves (docs/entity-collision.md, "Players").
     */
    private static clearPlayerFlag(key: string, leaving: NPC): void {
        if (!leaving.holdsNpcFlag() || !leaving.isVisible()) return;
        const privateArea = leaving.getPrivateArea() ?? null;
        for (const player of World.playerTileOccupants.get(key) ?? []) {
            // A player who cannot see the NPC (another player's personal spawn) keeps their hold.
            if ((player.getPrivateArea?.() ?? null) === privateArea && leaving.canBeObservedBy(player)) player.deferTileOccupancy?.();
        }
    }

    /**
     * Raises the NPC flag again on every tile the NPC stands on. An NPC with somewhere to go does
     * this each tick, moved or not, so one held in a stack keeps its tile shut while one standing
     * idle in it leaves it open (docs/entity-collision.md, "Stacking").
     */
    public static raiseNpcFlags(npc: NPC): void {
        World.clearedNpcFlags.get(npc)?.clear();
    }

    private static removeNpcFromTileOccupants(npc: NPC, location: Location | null | undefined): void {
        if (!npc || !location) {
            return;
        }
        const size = Math.max(1, npc.getSize());
        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
                const key = World.getNpcTileKey(location.getX() + x, location.getY() + y, location.getZ());
                const nextBucket = World.npcTileOccupants.get(key)?.filter((candidate) => candidate !== npc);
                if (!nextBucket?.length) World.npcTileOccupants.delete(key);
                else {
                    World.npcTileOccupants.set(key, nextBucket);
                    // Stepping off lowers the flag, even under an NPC still standing there.
                    World.clearNpcFlag(key, npc.getPrivateArea() ?? null, npc);
                }
                World.clearPlayerFlag(key, npc);
                World.clearedNpcFlags.get(npc)?.delete(key);
            }
        }
    }

    private static addNpcToRegionOccupants(npc: NPC, location: Location | null | undefined): void {
        if (!npc || !location) {
            return;
        }
        const key = World.getRegionKey(location.getX(), location.getY(), location.getZ());
        const bucket = World.npcRegionOccupants.get(key);
        if (bucket) {
            bucket.add(npc);
        } else {
            World.npcRegionOccupants.set(key, new Set([npc]));
        }
    }

    private static removeNpcFromRegionOccupants(npc: NPC, location: Location | null | undefined): void {
        if (!npc || !location) {
            return;
        }
        const key = World.getRegionKey(location.getX(), location.getY(), location.getZ());
        const bucket = World.npcRegionOccupants.get(key);
        if (!bucket) {
            return;
        }
        bucket.delete(npc);
        if (bucket.size === 0) {
            World.npcRegionOccupants.delete(key);
        }
    }

    public static registerNpcPosition(npc: NPC, location: Location | null | undefined = npc?.getLocation?.()): void {
        World.addNpcToTileOccupants(npc, location);
        World.addNpcToRegionOccupants(npc, location);
        World.npcsAddedSinceLastCollection.add(npc);
    }

    public static unregisterNpcPosition(npc: NPC, location: Location | null | undefined = npc?.getLocation?.()): void {
        World.removeNpcFromTileOccupants(npc, location);
        World.removeNpcFromRegionOccupants(npc, location);
        World.npcsAddedSinceLastCollection.delete(npc);
    }

    public static onNpcMoved(
        npc: NPC,
        previousLocation: Location | null | undefined,
        nextLocation: Location | null | undefined
    ): void {
        if (!npc || !previousLocation || !nextLocation) {
            return;
        }
        if (previousLocation.equals(nextLocation)) {
            return;
        }
        World.removeNpcFromTileOccupants(npc, previousLocation);
        World.addNpcToTileOccupants(npc, nextLocation);
        if (World.getRegionKey(previousLocation.getX(), previousLocation.getY(), previousLocation.getZ()) !==
            World.getRegionKey(nextLocation.getX(), nextLocation.getY(), nextLocation.getZ())) {
            World.removeNpcFromRegionOccupants(npc, previousLocation);
            World.addNpcToRegionOccupants(npc, nextLocation);
        }
    }

    /**
     * Whether some player sees both NPCs, so they can stand in each other's way. A personal spawn
     * (ownerOnly: a quest's own stray dog, guard or scene actor) is out of the world for everyone but
     * its owner, so it neither stops nor is stopped by another player's personal spawns: forty
     * players' own dogs on one street used to queue behind each other and none could walk (A Ruff
     * Situation, 2026-12-22). A shared NPC and a personal one still collide: the owner sees both.
     */
    public static seenTogether(a: NPC, b: NPC): boolean {
        if (a.isOwnerOnly?.() && !b.canBeObservedBy(a.getOwner())) return false;
        if (b.isOwnerOnly?.() && !a.canBeObservedBy(b.getOwner())) return false;
        return true;
    }

    /**
     * Pets stay spatially indexed for visibility and lifecycle, but never hold a tile. For movement
     * (`byFlag`) neither does any other NPC without the NPC flag (NPC.holdsNpcFlag), unless it
     * holds the full flag.
     */
    public static isNpcOccupyingTile(
        location: Location | null | undefined,
        ignoredNpc: NPC | null = null,
        size = 1,
        privateArea?: any,
        /** Movement's question: only NPCs whose flag on the tile is still up (World.clearedNpcFlags). */
        byFlag = false,
        /** A step's source: tiles its footprint already covers are skipped (World.coversTile). */
        from: Location | null = null
    ): boolean {
        if (!location) {
            return false;
        }
        for (let x = 0; x < Math.max(1, size); x++) {
            for (let y = 0; y < Math.max(1, size); y++) {
                if (World.coversTile(from, size, location.getX() + x, location.getY() + y, location.getZ())) continue;
                const key = World.getNpcTileKey(location.getX() + x, location.getY() + y, location.getZ());
                // A hidden NPC (setVisible(false): burrowed, vanished, swapped out for another) is out of
                // the world for players, so it holds no tile: a woken Observatory guard has to walk back
                // onto the post the hidden sleeping guard keeps.
                if (World.npcTileOccupants.get(key)?.some((npc) => npc && npc !== ignoredNpc && !npc.isPet() &&
                    // Movement reads flags; anything else (placing a barricade) asks who stands there.
                    (!byFlag || npc.holdsNpcFlag() || npc.blocksPlayers()) && npc.isVisible() &&
                    // The full flag (barricades, pyramid blocks) is separate from the NPC flag and
                    // still blocks NPCs once the NPC flag is lowered (osrs-docs: Entity Collision).
                    !(byFlag && !npc.blocksPlayers() && World.clearedNpcFlags.get(npc)?.has(key)) &&
                    (privateArea === undefined || npc.getPrivateArea() === privateArea) &&
                    (!byFlag || !ignoredNpc || World.seenTogether(ignoredNpc, npc)))) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Whether a `size` footprint at `from` covers the tile. The NPC flag is a bit in the same
     * collision map as walls (osrs-docs: Entity Collision), and a step reads that map only on the
     * tiles the footprint enters: the leading column or row, and the corner on a diagonal
     * (RegionManager.canMove). Reading the whole next footprint froze two large NPCs stacked on one
     * tile, since every step either tried still overlapped the other (issue 6116).
     */
    private static coversTile(from: Location | null, size: number, x: number, y: number, z: number): boolean {
        if (!from || from.getZ() !== z) return false;
        const span = Math.max(1, size);
        return x >= from.getX() && x < from.getX() + span && y >= from.getY() && y < from.getY() + span;
    }

    /** Whether an NPC with the "full" flag (NPC.BLOCKS_PLAYERS_FLAG) covers any tile of the footprint. */
    public static isPlayerBlockingNpcOnTile(
        location: Location | null | undefined,
        size = 1,
        privateArea?: any
    ): boolean {
        if (!location) {
            return false;
        }
        for (let x = 0; x < Math.max(1, size); x++) {
            for (let y = 0; y < Math.max(1, size); y++) {
                const key = World.getNpcTileKey(location.getX() + x, location.getY() + y, location.getZ());
                if (World.npcTileOccupants.get(key)?.some((npc) => npc && npc.blocksPlayers() &&
                    npc.isVisible() &&
                    (privateArea === undefined || npc.getPrivateArea() === privateArea))) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Whether an NPC that stops shots covers the tile. `actors` are the shot's own shooter and
     * target, which do not stop it.
     */
    public static isProjectileBlockingNpcOnTile(
        x: number, y: number, z: number, privateArea: any,
        actors: ReadonlyArray<Mobile | null | undefined> = [],
    ): boolean {
        return World.npcTileOccupants.get(World.getNpcTileKey(x, y, z))?.some((npc) =>
            npc.blocksProjectiles() && npc.getPrivateArea() === (privateArea ?? null)
            && !actors.includes(npc)) ?? false;
    }

    private static addToUpdateBucket<T extends Mobile>(
        buckets: Map<string, T[]>,
        entity: T
    ): void {
        // An actor on a boat deck is found where the boat is in the main world.
        const loc = BoatManager.rootLocation(entity);
        const key = World.getUpdateBucketKey(loc.getX(), loc.getY(), loc.getZ());
        const bucket = buckets.get(key);
        if (bucket) {
            bucket.push(entity);
            return;
        }
        buckets.set(key, [entity]);
    }

    private static rebuildUpdateBuckets(): void {
        // Player turns and NPC mechanics can register actors after the mechanics snapshot.
        // Include them in this tick's normal sync, without giving them an extra AI turn or
        // rescanning every occupied region. Deregistration removes pending actors.
        if (World.npcsAddedSinceLastCollection.size > 0) {
            const active = new Set(World.currentActiveNpcs());
            for (const npc of World.npcsAddedSinceLastCollection) {
                const location = BoatManager.rootLocation(npc);
                if (npc.isRegistered() && (!GameConstants.PROCESS_NPCS_BY_ACTIVE_REGIONS ||
                    World.activeRegionIndex.isLocationActive(location.getX(), location.getY(), location.getZ()))) {
                    active.add(npc);
                }
            }
            World.activeNpcsForUpdate = Array.from(active).sort((a, b) => a.getIndex() - b.getIndex());
            World.npcsAddedSinceLastCollection.clear();
        }
        World.npcUpdateBuckets.clear();
        World.playerUpdateBuckets.clear();
        World.players.forEach((player) => {
            if (!player) {
                return;
            }
            World.addToUpdateBucket(World.playerUpdateBuckets, player);
        });
        for (const npc of World.currentActiveNpcs()) {
            if (!npc || !npc.isVisible?.()) {
                continue;
            }
            World.addToUpdateBucket(World.npcUpdateBuckets, npc);
        }
    }

    private static collectActiveNpcsForUpdate(): NPC[] {
        if (!GameConstants.PROCESS_NPCS_BY_ACTIVE_REGIONS) {
            const allNpcs: NPC[] = [];
            World.npcs.forEach((npc) => allNpcs.push(npc));
            return allNpcs;
        }

        const activeNpcs = new Set<NPC>();
        for (const key of World.activeRegionIndex.getActiveRegionKeys()) {
            const bucket = World.npcRegionOccupants.get(key);
            if (bucket) {
                for (const npc of bucket) activeNpcs.add(npc);
            }
        }
        // A boat's deck lies away from the main world: its crew (a ship's NPCs, a Barracuda Trial's
        // master) is active, and seen, wherever the boat is active at sea.
        for (const boat of BoatManager.all()) {
            if (!World.activeRegionIndex.isLocationActive(boat.tileX, boat.tileY, boat.level)) continue;
            for (const npc of BoatManager.getDeck(boat)?.getNpcs() ?? []) activeNpcs.add(npc);
        }
        // Finish mechanics that began while the NPC's region was active.
        for (const npc of World.activeNpcsForUpdate) {
            const definition = npc.getDefinition?.();
            if (npc.isRegistered() && (
                npc.getInteractingMobile() != null ||
                npc.isDyingFunction?.() ||
                npc.getCombat().hasPendingWork() ||
                npc.getMovementQueue().hasPendingWork() ||
                npc.getTimers().hasActive() ||
                npc.getMovementCoordinator().getCoordinateState() !== CoordinateState.HOME ||
                (definition != null && npc.getHitpoints() < definition.getHitpoints())
            )) {
                activeNpcs.add(npc);
            }
        }
        for (const npc of World.combatActiveNpcs) {
            if (npc.isRegistered() &&
                (npc.getCombat().hasPendingWork() || npc.getMovementQueue().hasPendingWork())) {
                activeNpcs.add(npc);
            }
            else World.combatActiveNpcs.delete(npc);
        }
        // Always process every online player's active follower pet even if its previous region went
        // inactive (e.g. after teleporting away alone or leaving a barred area).
        World.players.forEach((player) => {
            const pet = player?.getAttribute?.("pets:current") as NPC | undefined;
            if (pet && pet.isRegistered()) {
                activeNpcs.add(pet);
            }
        });
        return Array.from(activeNpcs).sort((a, b) => a.getIndex() - b.getIndex());
    }

    private static processNpcMechanics(npcs: NPC[]): void {
        for (const npc of npcs) {
            try {
                npc.process();
            } catch (e) {
                console.error(e);
            }
        }
    }

    private static rebuildRealPlayerObserverBuckets(): void {
        World.realPlayerObserverBuckets.clear();
        World.realPlayerObserverCount = 0;
        World.players.forEach((candidate) => {
            if (!candidate) {
                return;
            }
            if (World.STRESS_BOT_UPDATES && candidate.isPlayerBot?.() === true) {
                // counted as an observer so LOD strides and bucket sizing match real load
            } else if ((candidate.isPlayerBot?.() === true && !candidate.getSession().hasNetworkClient()) || !World.isPlayerSessionConnected(candidate)) {
                return;
            }
            const location = candidate.getLocation?.();
            if (!location) {
                return;
            }
            const observer = {
                x: location.getX(),
                y: location.getY(),
                z: location.getZ(),
            };
            const key = World.getBotProcessObserverBucketKey(
                observer.x,
                observer.y,
                observer.z
            );
            const bucket = World.realPlayerObserverBuckets.get(key);
            if (bucket) {
                bucket.push(observer);
            } else {
                World.realPlayerObserverBuckets.set(key, [observer]);
            }
            World.realPlayerObserverCount++;
        });
    }

    /**
     * Walks buckets nearest-first and stops once `budget` candidates are collected.
     * The old version materialised every bucket in radius, sorted the lot by index,
     * and then used at most MAX_NEW_LOCAL_PLAYERS_PER_CYCLE of them - so in a crowd
     * almost all of that work was discarded. Nearest-first also means a capped list
     * holds the closest actors rather than the lowest-indexed ones.
     */
    private static collectFromBuckets<T>(
        buckets: Map<string, T[]>,
        location: Location,
        radius: number = World.UPDATE_BUCKET_RADIUS,
        budget: number = Number.MAX_SAFE_INTEGER,
        include?: (entry: T) => boolean
    ): T[] {
        const results: T[] = [];
        if (budget <= 0) {
            return results;
        }
        const baseChunkX = location.getX() >> 3;
        const baseChunkY = location.getY() >> 3;
        const z = location.getZ();
        for (let ring = 0; ring <= radius; ring++) {
            for (let dx = -ring; dx <= ring; dx++) {
                for (let dy = -ring; dy <= ring; dy++) {
                    // Only the newly-reached edge of this ring; inner tiles already ran.
                    if (ring !== 0 && Math.abs(dx) !== ring && Math.abs(dy) !== ring) {
                        continue;
                    }
                    const bucket = buckets.get(`${z}:${baseChunkX + dx}:${baseChunkY + dy}`);
                    if (!bucket || bucket.length === 0) {
                        continue;
                    }
                    for (const entry of bucket) {
                        if (include && !include(entry)) continue;
                        results.push(entry);
                        if (results.length >= budget) {
                            return results;
                        }
                    }
                }
            }
        }
        return results;
    }

    public static getBucketNearbyPlayersForUpdate(player: Player): Player[] {
        // No sort: consumers treat the list as unordered, and nearest-first
        // collection is a better tie-break than lowest index when the cap bites.
        const viewDistance = player.getViewDistance();
        const privateArea = BoatManager.syncArea(player);
        const origin = BoatManager.rootLocation(player);
        const radius = Math.max(0, Math.ceil(viewDistance / 8));
        const budget = World.MAX_LOCAL_PLAYERS + World.MAX_NEW_LOCAL_PLAYERS_PER_CYCLE;
        const found: Player[] = [];
        const planes = CrossFloor.includesOtherPlanes(origin.getZ()) ? [origin.getZ(), ...[0, 1, 2, 3].filter(z => z !== origin.getZ())] : [origin.getZ()];
        for (const z of planes) {
            found.push(...World.collectFromBuckets(World.playerUpdateBuckets,
                new Location(origin.getX(), origin.getY(), z), radius, budget - found.length,
                candidate => World.getPlayers().get(candidate.getIndex()) === candidate && BoatManager.syncArea(candidate) === privateArea));
        }
        return found;
    }

    public static getNearbyPlayersForUpdate(player: Player): Player[] {
        return World.getBucketNearbyPlayersForUpdate(player);
    }

    /**
     * Registered, visible NPCs within `radius` tiles (Chebyshev) of `location` on its plane, from
     * the region index of every NPC. Unlike getNearbyNpcsForUpdate, which only sees NPCs in
     * regions active around real players, this works anywhere (bots far from players).
     */
    public static getNpcsNear(location: Location, radius: number, privateArea: any = null): NPC[] {
        const found: NPC[] = [];
        const x = location.getX();
        const y = location.getY();
        const z = location.getZ();
        for (let regionX = (x - radius) >> 6; regionX <= (x + radius) >> 6; regionX++) {
            for (let regionY = (y - radius) >> 6; regionY <= (y + radius) >> 6; regionY++) {
                for (const npc of World.npcRegionOccupants.get(`${z}:${regionX}:${regionY}`) ?? []) {
                    const at = npc.getLocation();
                    if (!npc.isRegistered() || !npc.isVisible() || npc.getPrivateArea() !== privateArea) continue;
                    if (Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= radius) found.push(npc);
                }
            }
        }
        return found;
    }

    public static getNearbyNpcsForUpdate(player: Player): NPC[] {
        const radius = Math.max(World.UPDATE_BUCKET_RADIUS, Math.ceil(World.npcViewDistance(player) / 8));
        const origin = BoatManager.rootLocation(player);
        const originPlane = origin.getZ();
        const nearby = World.collectFromBuckets(World.npcUpdateBuckets, origin, radius);
        if (CrossFloor.includesOtherPlanes(originPlane)) {
            for (let plane = 0; plane < 4; plane++) {
                if (plane === originPlane) continue;
                const location = new Location(origin.getX(), origin.getY(), plane);
                for (const npc of World.collectFromBuckets(World.npcUpdateBuckets, location, radius)) {
                    nearby.push(npc);
                }
            }
        }
        if (nearby.length < 2) return nearby;

        // Hunter also reads these buckets between rebuilds, so an NPC's current plane
        // can differ from its bucket's plane. Resolve it once per candidate.
        const otherPlanes: NPC[] = [];
        let samePlaneCount = 0;
        for (const npc of nearby) {
            if (BoatManager.rootLocation(npc).getZ() === originPlane) {
                nearby[samePlaneCount++] = npc;
            } else {
                otherPlanes.push(npc);
            }
        }
        nearby.length = samePlaneCount;
        const byIndex = (a: NPC, b: NPC) => a.getIndex() - b.getIndex();
        nearby.sort(byIndex);
        otherPlanes.sort(byIndex);
        for (const npc of otherPlanes) nearby.push(npc);
        return nearby;
    }

    private static readonly localPlayerScratch = new Set<number>();
    private static readonly MAX_LOCAL_PLAYERS = 255;
    private static readonly MAX_NEW_LOCAL_PLAYERS_PER_CYCLE = 25;
    public static readonly MAX_LOCAL_NPCS = 255;

    // Maintains player.getLocalPlayers() - the per-tick sync path (PlayerSession.flushClient)
    // reads this list directly to know who to include in the player's view.
    private static updateLocalPlayers(player: Player): void {
        if (RemoteView.of(player)) return RemoteView.updateLocalPlayers(player, World);
        const localPlayers = player.getLocalPlayers();
        // Measured in the main world, so people aboard boats and ashore see each other.
        const origin = BoatManager.rootLocation(player);
        const privateArea = BoatManager.syncArea(player);
        const viewDistance = player.getViewDistance();
        const seen = World.localPlayerScratch;
        seen.clear();

        // Compact in place rather than filter()+push(...spread), which allocated two
        // arrays per player per cycle.
        let write = 0;
        for (let read = 0; read < localPlayers.length; read++) {
            const local = localPlayers[read];
            if (
                write < World.MAX_LOCAL_PLAYERS &&
                local !== player &&
                !seen.has(local.getIndex()) &&
                World.getPlayers().get(local.getIndex()) === local &&
                CrossFloor.visible(origin, BoatManager.rootLocation(local), viewDistance) &&
                !local.isNeedsPlacement() &&
                BoatManager.syncArea(local) === privateArea &&
                BoatManager.canSeeAboard(player, local)
            ) {
                localPlayers[write++] = local;
                seen.add(local.getIndex());
            }
        }
        localPlayers.length = write;

        let added = 0;
        for (const candidate of World.getNearbyPlayersForUpdate(player)) {
            if (localPlayers.length >= World.MAX_LOCAL_PLAYERS || added >= World.MAX_NEW_LOCAL_PLAYERS_PER_CYCLE) break;
            if (!candidate || candidate === player || seen.has(candidate.getIndex())) continue;
            if (!CrossFloor.visible(origin, BoatManager.rootLocation(candidate), viewDistance)) continue;
            if (BoatManager.syncArea(candidate) !== privateArea) continue;
            if (!BoatManager.canSeeAboard(player, candidate)) continue;
            localPlayers.push(candidate);
            seen.add(candidate.getIndex());
            added++;
        }

        player.resizeViewDistance(localPlayers.length);
    }

    // Maintains player.getLocalNpcs() - the per-tick sync path (PlayerSession.flushClient)
    // reads this list directly to know which NPCs to include in the player's view.
    /**
     * A teleported NPC stays in view the tick it moves when that tick's update has to reach the
     * client with it: an exact move (its glide), a fade (its fade in where it lands) or a telejump
     * (NPC.telejump: it snaps there in place); otherwise it is dropped and added back the next
     * tick, and the update would be lost.
     */
    private static staysInViewWhenPlaced(npc: NPC): boolean {
        return npc.getExactMove?.() != null || npc.getTransparency?.() != null || npc.isTelejumping?.() === true;
    }

    /** How far the player sees NPCs (15 unless an area widens it). */
    private static npcViewDistance(player: Player): number {
        return player.getNpcViewDistance?.() ?? 15;
    }

    private static updateLocalNpcs(player: Player, nearbyNpcs: NPC[]): void {
        if (RemoteView.of(player)) return RemoteView.updateLocalNpcs(player, World);
        const localNpcs = player.getLocalNpcs();
        const viewDistance = World.npcViewDistance(player);
        const origin = BoatManager.rootLocation(player);
        const privateArea = BoatManager.syncArea(player);
        // Live sends the NPCs aboard a ship with the ship and keeps them as long as the client has it, however
        // far off (rsprox 907, 948 and 3863: each world entity has an NPC list of its own).
        const boats = new Set(WorldEntitySync.boatsInView(player));
        const inView = (npc: NPC): boolean => {
            const boat = BoatManager.getBoatAboard(npc);
            return boat ? boats.has(boat) : CrossFloor.visible(origin, npc.getLocation(), viewDistance);
        };
        const localIndexes = new Set<number>();
        for (let index = 0; index < localNpcs.length;) {
            const npc = localNpcs[index];
            if (
                index < World.MAX_LOCAL_NPCS &&
                !localIndexes.has(npc.getIndex()) &&
                World.getNpcs().get(npc.getIndex()) === npc &&
                npc.isRegistered() &&
                npc.isVisible() &&
                inView(npc) &&
                (!npc.isNeedsPlacement() || World.staysInViewWhenPlaced(npc)) &&
                BoatManager.syncArea(npc) === privateArea &&
                BoatManager.canSeeAboard(player, npc) &&
                (npc.canBeObservedBy?.(player) ?? (!npc.isOwnerOnly?.() || npc.getOwner?.() === player))
            ) {
                localIndexes.add(npc.getIndex());
                index++;
            } else {
                localNpcs.splice(index, 1);
            }
        }

        // Keep the owner's active pet in their local NPC list even when normal candidate
        // scans are noisy, to avoid a "spawned but invisible" pet.
        const currentPet = player.getAttribute("pets:current") as NPC | undefined;
        if (currentPet != null && !localIndexes.has(currentPet.getIndex()) &&
            World.getNpcs().get(currentPet.getIndex()) === currentPet &&
            currentPet.isRegistered() && currentPet.isVisible() &&
            currentPet.getOwner() === player &&
            (!currentPet.isNeedsPlacement() || World.staysInViewWhenPlaced(currentPet)) &&
            BoatManager.syncArea(currentPet) === privateArea &&
            BoatManager.canSeeAboard(player, currentPet) &&
            inView(currentPet)) {
            if (localNpcs.length === World.MAX_LOCAL_NPCS) {
                localIndexes.delete(localNpcs.pop()!.getIndex());
            }
            localNpcs.push(currentPet);
            localIndexes.add(currentPet.getIndex());
        }

        const aboard = Array.from(boats, (boat) => BoatManager.getDeck(boat)?.getNpcs() ?? []);
        for (const npc of nearbyNpcs.concat(...aboard)) {
            if (localNpcs.length >= World.MAX_LOCAL_NPCS) break;
            if (npc == null || localIndexes.has(npc.getIndex()) || !npc.isVisible()) continue;
            if (!npc.isRegistered() || World.getNpcs().get(npc.getIndex()) !== npc) continue;
            if (npc.isNeedsPlacement() && !World.staysInViewWhenPlaced(npc)) continue;
            if (BoatManager.syncArea(npc) !== privateArea) continue;
            if (!BoatManager.canSeeAboard(player, npc)) continue;
            if (!(npc.canBeObservedBy?.(player) ?? (!npc.isOwnerOnly?.() || npc.getOwner?.() === player))) continue;
            if (!inView(npc)) continue;
            localNpcs.push(npc);
            localIndexes.add(npc.getIndex());
        }
    }

    /** The map square each owned boat was in last tick, by entity index. */
    private static boatSquares = new Map<number, number>();

    /**
     * A player on a deck keeps the sea under their boat awake (refreshActiveRegions' root), but
     * their own tile on the deck never changes: a boat sailing (or teleported) into another map
     * square wakes the regions around its new spot, so the NPCs there (a charting duck) move.
     */
    private static refreshRegionsUnderBoats(): void {
        let changed = false;
        const seen = new Set<number>();
        for (const boat of BoatManager.all()) {
            if (boat.static) continue;
            seen.add(boat.entityIndex);
            const square = ((boat.tileX >> 6) << 16) | (boat.tileY >> 6);
            if (World.boatSquares.get(boat.entityIndex) !== square) {
                World.boatSquares.set(boat.entityIndex, square);
                changed = true;
            }
        }
        for (const index of [...World.boatSquares.keys()]) if (!seen.has(index)) World.boatSquares.delete(index);
        if (changed) {
            World.refreshActiveRegions();
            World.activeNpcsStale = true;
        }
    }

    /** Wakes the regions of everyone who keeps one awake, and their NPCs: when a bot starts being watched (its frame tap), as at login. */
    public static wakeRegions(): void {
        World.refreshActiveRegions();
        World.activeNpcsStale = true;
    }

    public static refreshActiveRegions(): void {
        const snapshot = World.activeRegionIndex.update(
            [...World.players, ...World.observers],
            // A player held in the world after a disconnect still keeps their region awake.
            (player) => World.observers.has(player) || World.shouldRunNetworkUpdates(player) || World.removePlayerQueue.includes(player),
            World.processCycle,
            Date.now(),
            (player) => (BoatManager.getBoatAboard(player) ? BoatManager.rootLocation(player) : undefined),
            CrossFloor.enabled(),
            RemoteView.active()
        );
        PluginManager.emitActiveRegionsUpdated(snapshot);
    }

    /** Whose local player/npc view is maintained. Delivery is a separate question. */
    private static shouldRunVisibilityUpdates(player: Player): boolean {
        if (!player) return false;
        if (World.STRESS_BOT_UPDATES && player.isPlayerBot?.() === true) return true;
        return World.shouldRunNetworkUpdates(player);
    }

    private static forEachVisibilityPlayer(consumer: (player: Player) => void): void {
        World.players.forEach((player) => {
            if (World.shouldRunVisibilityUpdates(player)) consumer(player);
        });
        World.observers.forEach(consumer);
    }

    private static shouldRunNetworkUpdates(player: Player): boolean {
        if (!player) {
            return false;
        }
        // A bot nothing observes (no client, no SDK mirror) needs no world update packets.
        // Keeping them out of update-recipient loops avoids O(players^2) visibility work.
        if (player.isPlayerBot?.() === true && !player.getSession().isObserved()) {
            return false;
        }
        if (!World.isPlayerSessionConnected(player)) {
            return false;
        }
        return true;
    }

    private static shouldProcessBotPlayerThisTick(
        player: Player,
        cycle: number
    ): boolean {
        if (!player || player.isPlayerBot?.() !== true || player.getSession().hasNetworkClient()) {
            return true;
        }

        // Its plan asks for every turn (`fullSpeed`), idle and with nobody near too.
        if (player.botRule?.("fullSpeed")) return true;
        if (player.getArea?.()?.runsEveryTurnForBots?.() === true) return true;

        if (player.getForceMovement?.() != null) {
            return true;
        }

        if (player.getCombat?.().hasPendingWork?.() || player.getMovementQueue?.().hasPendingWork?.()) {
            return true;
        }
        if (player.getTimers?.().hasActive?.()) return true;
        // Clicks a server bot's SDK queued run on its next turn, as a client's would.
        if (player.getSession().hasPendingTurnInput?.()) return true;

        const index = Number(player.getIndex?.() ?? 0);
        const stride = World.resolveBotProcessStride(player);
        return ((cycle + index) % stride) === 0;
    }

    private static orderedPlayersForCycle(cycle: number): Player[] {
        const current: Player[] = [];
        World.players.forEach((player) => current.push(player));
        const registered = new Set(current);
        World.playerProcessOrder = World.playerProcessOrder.filter((player) => registered.has(player));
        const ordered = new Set(World.playerProcessOrder);
        for (const player of current) {
            if (!ordered.has(player)) World.playerProcessOrder.push(player);
        }

        if (World.nextPlayerOrderShuffleCycle === 0 || cycle >= World.nextPlayerOrderShuffleCycle) {
            World.shufflePlayerProcessOrder();
            World.nextPlayerOrderShuffleCycle = cycle + 100 + Math.floor(Math.random() * 51);
        }
        return World.playerProcessOrder;
    }

    /**
     * Fisher-Yates over the process order, except that duelling players keep their
     * slots. Both fighters must see stable relative priority for the length of a
     * duel, so a reshuffle must not flip who lands first mid-fight.
     */
    private static shufflePlayerProcessOrder(): void {
        const order = World.playerProcessOrder;
        const movable: number[] = [];
        for (let index = 0; index < order.length; index++) {
            if (order[index]?.getDueling?.()?.inDuel?.() !== true) movable.push(index);
        }
        for (let i = movable.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const a = movable[i];
            const b = movable[j];
            [order[a], order[b]] = [order[b], order[a]];
        }
    }

    private static resolveBotProcessStride(player: Player): number {
        if (!player) {
            return 1;
        }
        if (World.isBotInteractingWithRealPlayer(player)) {
            return World.BOT_PROCESS_LOD_NEAR_STRIDE;
        }
        if (World.realPlayerObserverCount === 0) {
            return World.BOT_PROCESS_LOD_FAR_STRIDE;
        }

        const location = player.getLocation?.();
        if (!location) {
            return World.BOT_PROCESS_LOD_FAR_STRIDE;
        }

        const x = location.getX();
        const y = location.getY();
        const z = location.getZ();
        let bestChebyshevDistance = Number.POSITIVE_INFINITY;
        const chunkSize = World.BOT_PROCESS_LOD_CHUNK_SIZE_TILES;
        const baseChunkX = Math.floor(x / chunkSize);
        const baseChunkY = Math.floor(y / chunkSize);
        const chunkRadius = Math.max(
            1,
            Math.ceil(World.BOT_PROCESS_LOD_MEDIUM_DISTANCE_TILES / chunkSize)
        );

        for (let dx = -chunkRadius; dx <= chunkRadius; dx++) {
            for (let dy = -chunkRadius; dy <= chunkRadius; dy++) {
                const bucket = World.realPlayerObserverBuckets.get(
                    `${z}:${baseChunkX + dx}:${baseChunkY + dy}`
                );
                if (!bucket || bucket.length === 0) {
                    continue;
                }
                for (const observer of bucket) {
                    const distance = Math.max(
                        Math.abs(observer.x - x),
                        Math.abs(observer.y - y)
                    );
                    if (distance < bestChebyshevDistance) {
                        bestChebyshevDistance = distance;
                    }
                    if (bestChebyshevDistance <= World.BOT_PROCESS_LOD_NEAR_DISTANCE_TILES) {
                        return World.BOT_PROCESS_LOD_NEAR_STRIDE;
                    }
                }
            }
        }

        if (bestChebyshevDistance <= World.BOT_PROCESS_LOD_MEDIUM_DISTANCE_TILES) {
            return World.BOT_PROCESS_LOD_MEDIUM_STRIDE;
        }

        return Math.max(World.IDLE_BOT_PROCESS_STRIDE, World.BOT_PROCESS_LOD_FAR_STRIDE);
    }

    private static isRealNetworkPlayer(player: Player | null | undefined): boolean {
        if (!player || (player.isPlayerBot?.() === true && !player.getSession().hasNetworkClient())) {
            return false;
        }
        return World.isPlayerSessionConnected(player);
    }

    private static isBotInteractingWithRealPlayer(player: Player): boolean {
        if (!player || player.isPlayerBot?.() !== true) {
            return false;
        }

        const combat = player.getCombat?.();
        const related = [
            player.getInteractingMobile?.(),
            player.getFollowing?.(),
            player.getCombatFollowing?.(),
            combat?.getTarget?.(),
            combat?.getAttacker?.(),
        ];

        for (const entity of related) {
            if (!entity || entity.isPlayer?.() !== true) {
                continue;
            }
            const other = entity.getAsPlayer?.();
            if (World.isRealNetworkPlayer(other)) {
                return true;
            }
        }

        return false;
    }

    public static getPlayerBots(): TreeMap<string, any> {
        // TODO: Re-enable player bot map once bot lifecycle is implemented again.
        return this.playerBots;
    }

    public static getItems(): ItemOnGround[] {
        return this.items;
    }

    public static getObjects(): GameObject[] {
        return this.objects;
    }

    public static getRemovedObjects(): RemovedObjectList {
        return this.removedObjects;
    }

    public static getAddPlayerQueue(): Player[] {
        return this.addPlayerQueue;
    }

    /** Queues a logout button press for the next tick. */
    public static queueLogoutRequest(player: Player): void {
        World.logoutRequests.add(player);
    }

    private static answerLogoutRequest(player: Player): void {
        if (World.removePlayerQueue.includes(player) || !World.isPlayerSessionConnected(player)) return;
        const refusal = PluginManager.emitCanLogout(player) ?? player.logoutRefusal();
        if (refusal !== null) {
            // An empty one refuses in silence (PluginCanLogoutEvent.reason).
            if (refusal) player.getSession().refuseLogout(refusal);
            return;
        }
        // Content may hold the logout back ("logout:delay", Deadman's 7-second timer); it queues the request again when due.
        const delay = { player, delayed: false };
        PluginManager.emitCustomEvent("logout:delay", delay);
        if (delay.delayed === true) return;
        player.setDisconnectSource("logout");
        World.removePlayerQueue.push(player);
        player.getSession().logout();
    }

    /** Whether a queued player leaves this tick. An update skips the combat hold, not a death still taking the player's items or paying them. */
    public static canRemoveNow(player: Player): boolean {
        return Server.isUpdating() ? player.heldToSettle?.() !== true : player.readyToLeaveWorld();
    }

    /**
     * Logs a player out and takes them out of the world in this call, whatever would keep them in it (a fight, a death,
     * rewards due). They do nothing more: the rest of their turn and of their input is dropped. All they own stays with
     * them: nothing goes on the floor, and "player:removing-now" `{ player }` comes first, for an activity that holds
     * items of two players at once (a stake) to call it off and give each their own back.
     */
    public static removeNow(player: Player): void {
        player.requestLogout();
        player.setRemovingNow();
        PluginManager.emitCustomEvent("player:removing-now", { player });
        World.removePlayerQueue.splice(World.removePlayerQueue.indexOf(player), 1);
        World.deregister(player);
        World.refreshActiveRegions();
    }

    private static deregister(player: Player): void {
        // A socket closing after its player already left queues them again.
        if (player.isRegistered()) {
            // "player:leaving-world" { player }: first of all, while the instance they leave, if any, still stands.
            PluginManager.emitCustomEvent("player:leaving-world", { player });
            player.leaveAreaBehind?.();
            PluginManager.emitPlayerDisconnect({
                player,
                username: player.getUsername(),
                source: player.getDisconnectSource() ?? "removed",
            });
        } else {
            // Logged out while still in line to enter: they must not come in after this.
            const waiting = World.addPlayerQueue.indexOf(player);
            if (waiting >= 0) World.addPlayerQueue.splice(waiting, 1);
        }
        try {
            World.players.remove(player);
        } catch (e) {
            // A removal hook (logout/save) threw: the player is already deregistered,
            // so keep the tick alive and leave the failure observable.
            console.error(`[world] Failed to remove player ${player.getUsername?.() ?? "unknown"}`, e);
        }
    }

    public static getRemovePlayerQueue(): Player[] {
        return this.removePlayerQueue;
    }

    public static getAddNPCQueue(): NPC[] {
        return this.addNPCQueue;
    }

    public static getRemoveNPCQueue(): NPC[] {
        return this.removeNPCQueue;
    }

    /** The registered NPCs `owner` owns (an index, not a scan of every NPC). */
    public static getNpcsOwnedBy(owner: Player | null | undefined): NPC[] {
        return NPC.ownedBy(owner);
    }

    public findSpawnedObject(id: number, loc: Location): GameObject | undefined {
        return World.objects.find(i => i.getId() === id && i.getLocation().equals(loc));
    }

    public static findCacheObject(player: Player, id: number, loc: Location): GameObject {
        return MapObjects.getPrivateArea(player, id, loc);
    }


    public static sendLocalGraphics(id: number, position: Location): void {
        World.forEachNetworkPlayer((player) => {
            if (player.getLocation().isWithinDistance(position, 32) || World.observes(player, position)) {
                player.getPacketSender().sendGraphic(new Graphic(id), position);
            }
        });
    }



    public getPlayerByName(username: string): Player | undefined {
        return World.players.search(p => p != null && p.getUsername().toLowerCase() === username.toLowerCase());
    }

    public sendMessage(message: string) {
        World.forEachNetworkPlayer((player) =>
            player.sendMessage(message)
        );
    }

    public sendStaffMessage(message: string): void {
        World.forEachNetworkPlayer((player) => {
            if (player.isStaff()) {
                player.sendMessage(message);
            }
        });
    }

    public savePlayers() {
        World.players.forEach((p) => {
            if (p && p.getAttribute?.(ATTR_SKIP_PERSISTENCE) !== true) {
                GameConstants.PLAYER_PERSISTENCE.save(p);
            }
        });
    }

    /**
     * Every player counts, watched or not: what one is doing (mining a rock) holds on to the very object it was clicked on.
     */
    private static repackQuietMap(): void {
        const now = Date.now();
        // On every tick, before packing: someone who has just arrived may click an object beside them at once.
        const marked = new Set<number>();
        const near = (at: { getX(): number; getY(): number }) => {
            const x = at.getX() >> 6, y = at.getY() >> 6;
            if (marked.has(x << 8 | y)) return;
            marked.add(x << 8 | y);
            for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) World.mapNearPlayerAt.set((x + dx) << 8 | y + dy, now);
        };
        for (const player of [...World.players, ...World.observers]) {
            const at = player?.getLocation();
            if (!at) continue;
            near(at);
            if (BoatManager.getBoatAboard(player)) near(BoatManager.rootLocation(player));
        }
        MapObjects.mapObjects.repackQuiet((regionId) => now - (World.mapNearPlayerAt.get(regionId) ?? 0) > World.MAP_QUIET_MS);
    }

    public static process() {
        World.processCycle = (World.processCycle + 1) & 0x7fffffff;
        const timed = <T>(phase: string, fn: () => T): T =>
            ServerPerf.measurePhase(`world.${phase}`, fn);

        // Process all active {@link Task}s..
        timed("task_manager", () => {
            try {
                TaskManager.process();
            } catch (e) {
                console.error("[World] TaskManager.process failure", e);
            }
        });

        // Process all ground items..
        timed("ground_items", () => {
            try {
                ItemOnGroundManager.process();
            } catch (e) {
                console.error("[World] ItemOnGroundManager.process failure", e);
            }
        });

        // Map tiles that were read and that nobody is near any more go back to their packed form..
        timed("map_objects", World.repackQuietMap);

        // Add pending players..
        timed("queue_add_players", () => {
            let activeRegionsChanged = false;
            let botsLeft = GameConstants.BOT_LOGINS_PER_TICK;
            for (let i = 0; i < GameConstants.QUEUED_LOOP_THRESHOLD; i++) {
                // A bot's login costs several times an ordinary turn: the rest keep their places for the next tick.
                if (World.addPlayerQueue[0]?.isPlayerBot?.() === true && botsLeft-- === 0)
                    break;
                let player = World.addPlayerQueue.shift();
                if (!player)
                    break;
                // Logged out while still in line: taken out with this tick's logouts, below.
                if (World.removePlayerQueue.includes(player))
                    continue;
                // Kick any copies before adding the new player
                let existingPlayer = World.getPlayerByName(player.username);
                if (existingPlayer) {
                    existingPlayer.requestLogout();
                    // A player keeps their place until their death, or a kill of theirs, is settled.
                    if (existingPlayer.heldToSettle?.() === true) {
                        player.getSession()?.logout();
                        continue;
                    }
                }
                // Bots must not be dropped by a host-imposed human player cap: they
                // share the list but never take a human slot.
                NpcSpawnDefinitionLoader.activateNear(player.getLocation(), player.getNpcViewDistance());
                // NPCs walk through a player who has not moved since logging in.
                player.deferTileOccupancy?.();
                World.players.add(player, player.isPlayerBot?.() === true);
                if (
                    (player.isUnwatchedBot?.() ?? player.isPlayerBot?.()) !== true &&
                    World.isPlayerSessionConnected(player)
                ) {
                    activeRegionsChanged = true;
                }
            }
            if (activeRegionsChanged) {
                World.refreshActiveRegions();
            }
        });

        // Logout button presses are answered on the tick, as in live OSRS.
        timed("logout_requests", () => {
            for (const player of World.logoutRequests) World.answerLogoutRequest(player);
            World.logoutRequests.clear();
        });

        // Deregister queued players. A player hit in combat stays in the world after
        // their connection is gone until combat ends or the hold runs out, and a dying one
        // until the death is finished, or one with rewards due until they have them.
        timed("queue_remove_players", () => {
            let amount = 0;
            let activeRegionsChanged = false;
            for (let index = World.removePlayerQueue.length - 1; index >= 0; index--) {
                if (amount >= GameConstants.QUEUED_LOOP_THRESHOLD) {
                    break;
                }
                const player = World.removePlayerQueue[index];
                if (!player) {
                    World.removePlayerQueue.splice(index, 1);
                    continue;
                }
                if (World.canRemoveNow(player)) {
                    if (player.isPlayerBot?.() !== true) {
                        activeRegionsChanged = true;
                    }
                    World.deregister(player);
                    World.removePlayerQueue.splice(index, 1);
                }
                amount++;
            }
            if (activeRegionsChanged) {
                World.refreshActiveRegions();
            }
        });
        // Add pending Npcs..
        timed("queue_add_npcs", () => {
            // Adds that failed only because every free index is still held this cycle: they go back on
            // the queue after this pass and get an index once reset_npcs releases them.
            const waiting: NPC[] = [];
            for (let i = 0; i < GameConstants.QUEUED_LOOP_THRESHOLD; i++) {
                let npc = World.addNPCQueue.shift();
                if (!npc)
                    break;
                const added = World.npcs.add(npc);
                if (!added && !npc.isRegistered() && World.npcs.waitingOnHeldSlots()) {
                    waiting.push(npc);
                    continue;
                }
                if (!added) {
                    console.warn("[world:npc] add_queue_failed", {
                        npcId: typeof npc.getId === "function" ? npc.getId() : null,
                        npcIndex: typeof npc.getIndex === "function" ? npc.getIndex() : null,
                        registered: typeof npc.isRegistered === "function" ? npc.isRegistered() : null,
                        worldNpcCount: World.npcs.sizeReturn(),
                        worldNpcCapacity: World.npcs.capacityReturn(),
                        addNpcQueueSize: World.addNPCQueue.length,
                    });
                    continue;
                }
                if (typeof npc.isPet === "function" && npc.isPet()) {
                    const owner: any = typeof npc.getOwner === "function" ? npc.getOwner() : null;
                    const ownerName = owner && typeof owner.getUsername === "function"
                        ? owner.getUsername()
                        : null;
                    console.info("[world:npc] add_queue_pet", {
                        owner: ownerName,
                        npcId: typeof npc.getId === "function" ? npc.getId() : null,
                        npcIndex: typeof npc.getIndex === "function" ? npc.getIndex() : null,
                        addNpcQueueSize: World.addNPCQueue.length,
                    });
                }
            }
            if (waiting.length) World.addNPCQueue.unshift(...waiting);
        });

        // Removing pending npcs..
        timed("queue_remove_npcs", () => {
            for (let i = 0; i < GameConstants.QUEUED_LOOP_THRESHOLD; i++) {
                let npc = World.removeNPCQueue.shift();
                if (!npc)
                    break;
                const wasRegistered =
                    typeof npc.isRegistered === "function" ? npc.isRegistered() : null;
                const indexBefore = typeof npc.getIndex === "function" ? npc.getIndex() : null;
                try {
                    World.npcs.remove(npc);
                } catch (e) {
                    // Same contract as players: a throwing removal hook must not abort the tick.
                    console.error("[world] Failed to remove npc", indexBefore, e);
                }
                if (typeof npc.isPet === "function" && npc.isPet()) {
                    const owner: any = typeof npc.getOwner === "function" ? npc.getOwner() : null;
                    const ownerName = owner && typeof owner.getUsername === "function"
                        ? owner.getUsername()
                        : null;
                    console.info("[world:npc] remove_queue_pet", {
                        owner: ownerName,
                        npcId: typeof npc.getId === "function" ? npc.getId() : null,
                        npcIndex: indexBefore,
                        wasRegistered,
                        nowRegistered:
                            typeof npc.isRegistered === "function" ? npc.isRegistered() : null,
                        removeNpcQueueSize: World.removeNPCQueue.length,
                    });
                } else if (wasRegistered === false) {
                    console.warn("[world:npc] remove_queue_unregistered", {
                        npcId: typeof npc.getId === "function" ? npc.getId() : null,
                        npcIndex: indexBefore,
                        removeNpcQueueSize: World.removeNPCQueue.length,
                    });
                }
            }
        });

        for (const player of World.players) NpcSpawnDefinitionLoader.activateNear(BoatManager.rootLocation(player), player.getNpcViewDistance());
        World.rebuildRealPlayerObserverBuckets();
        timed("process_npcs", () => {
            // One pass per cycle: the collection scans every occupied bucket,
            // allocates a Set and sorts. Newly registered actors join sync below,
            // but their first mechanics turn waits until the next cycle.
            World.recollectActiveNpcs();
            World.npcsAddedSinceLastCollection.clear();
            World.processNpcMechanics(World.activeNpcsForUpdate);
        });

        timed("process_players", () => {
            const cycle = World.processCycle;
            for (const player of World.orderedPlayersForCycle(cycle)) {
                try {
                    // One can leave the world during another's turn, or their own (removeNow).
                    if (player.hasLeftWorld?.()) continue;
                    if (World.shouldProcessBotPlayerThisTick(player, cycle)) {
                        player.process();
                        if (player.hasLeftWorld?.()) continue;
                        ShopManager.processPlayer(player);
                    }
                    // Every tick for bots too, idle ones included: plugins see areas entered and count ticks here.
                    PluginManager.emitPlayerProcess({ player });
                } catch (e) {
                    console.error(e);
                    player.requestLogout();
                }
            }
        });

        // Boats move after their passengers, before sync sees anyone's position.
        timed("move_boats", () => {
            BoatManager.tick();
            World.refreshRegionsUnderBoats();
            const places: ViewTile[] = [];
            PluginManager.emitCustomEvent("world:collect-lookouts", { places });
            if (RemoteView.refresh(places)) World.wakeRegions();
        });

        // Owners that did not take a turn this cycle (bot stride) still need their
        // walk-to interactions ticked, or the interaction hangs until they do.
        timed("walk_to_sweep", () => TaskManager.processRemainingWalkTo());

        // Sweep for anyone who did not take a turn this cycle: inactive NPCs and
        // bots skipped by the process stride. Entities that did take a turn drained
        // at the top of it and are no-ops here.
        timed("combat_hits", () => {
            HitQueue.processAll(World.processCycle);
        });

        timed("rebuild_update_buckets", () => {
            World.rebuildUpdateBuckets();
        });

        timed("update_players_npcs", () => {
            World.forEachVisibilityPlayer((player) => {
                try {
                    const nearbyNpcs = timed("collect_nearby_npcs", () =>
                        World.getNearbyNpcsForUpdate(player)
                    );
                    timed("update_local_players", () => World.updateLocalPlayers(player));
                    timed("update_local_npcs", () => World.updateLocalNpcs(player, nearbyNpcs));
                } catch (e) {
                    console.error("[World] Player/NPC updating failure", e);
                    player.requestLogout();
                }
            });
        });

        timed("flush_network_players", () => SharedAppearances.during(() => {
            World.players.forEach((player) => {
                try {
                    if (World.shouldRunNetworkUpdates(player)) {
                        player.getSession().flush(World.processCycle);
                    }
                } catch (e) {
                    console.log(e);
                    player.requestLogout();
                }
            });
            World.observers.forEach((observer) => {
                try {
                    observer.getSession().flush(World.processCycle);
                } catch (e) {
                    console.log(e);
                    World.removeObserver(observer);
                }
            });
        }));
        timed("reset_player_updates", () => {
            // A bot can appear before its human observer in the player list. Keep
            // its flags until every observer has built this tick's sync frame.
            World.players.forEach((player) => {
                try {
                    player.resetUpdating();
                } catch (e) {
                    console.log(e);
                    player.requestLogout();
                }
            });
        });

        timed("reset_npcs", () => {
            for (const npc of World.currentActiveNpcs()) {
                try {
                    npc.resetUpdating();
                } catch (e) {
                    console.log(e);
                }
            }
            // Every observer has now been sent this cycle's removals; their indices are free again.
            World.npcs.releaseHeldSlots();
        });
    }

}
