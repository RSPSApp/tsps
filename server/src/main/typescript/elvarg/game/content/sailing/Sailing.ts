import { GameConstants } from "../../GameConstants";
import { Mobile } from "../../entity/impl/Mobile";
import type { Player } from "../../entity/impl/player/Player";
import { Location } from "../../model/Location";
import type { Boat } from "./Boat";
import { BoatManager } from "./BoatManager";
import type { BoatDeckArea } from "./BoatDeckArea";
import type { BoatPlacement, BoatSpec } from "./BoatSpec";
import { baseParts, type BoatName, type GuestHop, type OwnedBoat } from "./SailingState";

/** OSRS lets a player own up to 5 boats (more slots unlock with Sailing level). */
const MAX_BOATS = 5;

/** A place boats moor: a port gangplank or an island mooring point. */
export interface SailingDock {
    id: string;
    /** A mooring point (an island) rather than a port: it isn't a "standard dock". */
    mooringPoint?: boolean;
    /** Where a boat docked here sits: fine position (1/128 tile) and angle. */
    mooring: BoatPlacement;
    /** Where a boat of a given type sits instead, when it differs (bigger hulls). */
    moorings?: Record<string, BoatPlacement>;
    /** Where a player steps ashore when disembarking here. */
    landing: { x: number; y: number; z: number };
    /** The gangplank or mooring point loc's tile. */
    gangplank?: { x: number; y: number; z: number };
    /** The port's name as a sentence uses it ("the Pandemonium", "Catherby"). */
    theName?: string;
}

/** Why a player left their boat, sent with the `sailing:left` event. */
export type LeaveReason = "disembark" | "sunk" | "logout" | "removed";

/**
 * Why a guest left another player's boat, sent with `sailing:guest-left`: they disembarked,
 * teleported (or died) off it, logged out, or the boat went with its owner ("evicted").
 */
export type GuestLeaveReason = "disembark" | "teleport" | "logout" | "evicted";

/** Why a player can't board another player's boat (content has the wording). */
export type GuestRefusal = "aboard" | "not-aboard" | "not-here" | "full";

/** How far from a dock's landing (a mooring point's own tile) a boat still counts as moored there, in tiles. */
const MOORED_RANGE = 15;
/** Where a guest lands on Limbo after hopping worlds off somebody else's boat: the walkable tile south of Junior Jim (ours). */
const LIMBO_LANDING = { x: 2018, y: 2666, z: 0 };
/** TSPS is one world; the client's World Switcher numbers its single/unlisted server world 1 (ours). */
const LIMBO_BOAT_WORLD = 1;
/** Limbo's island bounds, used to tell a logout on the island (the hop back) from one elsewhere. */
function onLimbo(location: Location): boolean {
    return location.getZ() === 0 && location.getX() >= 2008 && location.getX() <= 2036
        && location.getY() >= 2658 && location.getY() <= 2676;
}

type SailingEvent = "sailing:boarded" | "sailing:left" | "sailing:guest-boarded" | "sailing:guest-left" | "sailing:boat-sunk";

/** Lets content (the sidepanel, varbits) follow boarding and leaving without core knowing it. */
function emit(event: SailingEvent, payload: object): void {
    (require("../../../plugins/PluginManager") as typeof import("../../../plugins/PluginManager"))
        .PluginManager.emitCustomEvent(event, payload);
}

/** Takes someone off a deck through callArea, like every other leave: the deck's plugin context and its error guard. */
function leaveDeck(deck: BoatDeckArea, player: Player): void {
    (require("../../../plugins/PluginManager") as typeof import("../../../plugins/PluginManager"))
        .PluginManager.callArea(deck, "leave", player, false);
}

interface ActiveInstance {
    player: Player;
    owned: OwnedBoat;
}

/**
 * Every transition of a player's boats goes through here, so no path can leave a boat half
 * alive: boarding and disembarking at a dock, sinking on a teleport, Escape or death at sea,
 * recording the boat when its owner logs out and putting them back aboard on login, and
 * recovery by a shipwright.
 */
export class Sailing {
    /** Boarding a boat that is lost at sea: live shows it beside the shipwright icon. */
    public static readonly LOST_AT_SEA = "You cannot board your boat as it is lost at sea. You'll need to speak to a shipwright"
        + " to recover it. To find a shipwright, just look for the relevant icon on your map.";
    private static readonly types = new Map<string, BoatSpec>();
    private static readonly docks = new Map<string, SailingDock>();
    private static readonly instances = new Map<Boat, ActiveInstance>();
    /**
     * The boat each player last stepped off at a dock, left in the world where it was moored
     * (rsprox captures: its world entity stays after a Disembark, and is deleted when its owner
     * boards another boat). It is a boat with nobody aboard, not an instance: boarding builds
     * the boat again in the same place.
     */
    private static readonly moored = new Map<Player, { boat: Boat; owned: OwnedBoat; built: string }>();
    /** The player whose move Sailing itself is making, so it isn't taken for a teleport. */
    private static expectedMove: Mobile | null = null;
    private static initialized = false;
    private static specResolver?: (boat: OwnedBoat, base: BoatSpec) => BoatSpec;

    public static initialize(): void {
        if (Sailing.initialized) return;
        Sailing.initialized = true;
        Mobile.onBeforeTeleport((mobile, target) => Sailing.onTeleport(mobile, target));
        BoatManager.onAfterTick(() => Sailing.recordPositions());
        BoatManager.onAfterTick(() => Sailing.checkMoored());
    }

    public static registerBoatType(spec: BoatSpec): void {
        Sailing.types.set(spec.type, spec);
    }

    public static registerDock(dock: SailingDock): void {
        Sailing.docks.set(dock.id, dock);
    }

    public static getDock(id: string): SailingDock | undefined {
        return Sailing.docks.get(id);
    }

    /** Adds a boat docked at `dockId` in the player's next free slot. */
    public static giveBoat(
        player: Player,
        type: string,
        dockId: string,
        name: BoatName = [0, 0, 0],
    ): OwnedBoat | undefined {
        const state = player.getSailing();
        const spec = Sailing.types.get(type);
        if (!spec || !Sailing.docks.has(dockId) || state.boats.length >= MAX_BOATS) return undefined;
        let slot = 0;
        while (state.boats.some((boat) => boat.slot === slot)) slot++;
        const boat: OwnedBoat = {
            slot, type, name, hitpoints: 0, damage: 0, facilities: [],
            location: { kind: "docked", dock: dockId },
            cargo: [],
            parts: baseParts(),
        };
        state.boats.push(boat);
        state.boats.sort((a, b) => a.slot - b.slot);
        if (state.activeBoatSlot == null) state.activeBoatSlot = slot;
        return boat;
    }

    public static activeBoat(player: Player): OwnedBoat | undefined {
        const state = player.getSailing();
        return state.boats.find((boat) => boat.slot === state.activeBoatSlot);
    }

    /** Removes this exact owned record and its live deck, without refunds or sinking it. */
    public static removeOwnedBoat(player: Player, boat: OwnedBoat): boolean {
        const state = player.getSailing();
        const index = state.boats.indexOf(boat);
        if (index < 0) return false;
        state.boats.splice(index, 1);
        if (state.activeBoatSlot === boat.slot) state.activeBoatSlot = null;
        // Delayed cargo operations may retain this object after its saved record is gone.
        boat.cargo.length = 0;
        for (const [instance, active] of Sailing.instances) {
            if (active.player !== player || active.owned !== boat) continue;
            const ownerAboard = BoatManager.getDeck(instance)?.hasMember(player) === true;
            // Leaving puts any guests ashore first.
            Sailing.leave(player, instance, "removed");
            if (ownerAboard) Sailing.moveExpected(player, Sailing.returnLocation(player));
        }
        return true;
    }

    /** The player's own boat instance they are standing on, if any. */
    public static instanceAboard(player: Player): Boat | undefined {
        const boat = BoatManager.getBoatAboard(player);
        return boat && Sailing.instances.get(boat)?.player === player ? boat : undefined;
    }

    /** Any live instance of this player's boat, aboard it or left while visiting a static ship. */
    public static instanceFor(player: Player): Boat | undefined {
        return Sailing.instanceAboard(player)
            ?? Array.from(Sailing.instances).find(([, active]) => active.player === player)?.[0];
    }

    /** The player whose boat a live instance is. */
    public static ownerOf(instance: Boat): Player | undefined {
        return Sailing.instances.get(instance)?.player;
    }

    /** The owned record a live instance was built from. */
    public static ownedOf(instance: Boat): OwnedBoat | undefined {
        return Sailing.instances.get(instance)?.owned;
    }

    /** Another player's boat the player is aboard as a guest, if any. */
    public static guestBoat(player: Player): Boat | undefined {
        const boat = BoatManager.getBoatAboard(player);
        const owner = boat && Sailing.instances.get(boat)?.player;
        return owner && owner !== player ? boat : undefined;
    }

    /** The players aboard a boat who aren't its owner. */
    public static guestsOf(instance: Boat): Player[] {
        const owner = Sailing.instances.get(instance)?.player;
        return (BoatManager.getDeck(instance)?.getPlayers() ?? []).filter((aboard) => aboard !== owner);
    }

    /** A guest who hopped worlds off another player's boat, while they are away from it. */
    public static guestHop(player: Player): GuestHop | undefined {
        return player.getSailing().guestHop;
    }

    /** Forgets the boat a guest hopped away from (they left Limbo another way). */
    public static clearGuestHop(player: Player): void {
        player.getSailing().guestHop = undefined;
    }

    /**
     * Why `guest` can't board `owner`'s boat at `dockId`, or null: the boat has to be moored
     * there with its owner aboard (a boat left moored has nobody aboard and takes no guests) and
     * hold fewer than `capacity` players, its owner included.
     */
    public static guestRefusal(guest: Player, owner: Player, dockId: string, capacity: number): GuestRefusal | null {
        if (BoatManager.getBoatAboard(guest) || Sailing.instanceFor(guest)) return "aboard";
        const instance = guest === owner ? undefined : Sailing.instanceAboard(owner);
        const active = instance && Sailing.instances.get(instance);
        if (!instance || !active) return "not-aboard";
        const dock = Sailing.docks.get(dockId);
        const deck = BoatManager.getDeck(instance);
        if (!dock || !deck || !BoatManager.getSpec(instance) || Sailing.lastPortOf(active.owned) !== dockId
            || !Sailing.mooredAt(instance, dock)) return "not-here";
        return deck.getPlayers().length >= capacity ? "full" : null;
    }

    /** Puts `guest` aboard `owner`'s boat at `dockId`. Returns why they can't, otherwise null. */
    public static boardAsGuest(guest: Player, owner: Player, dockId: string, capacity: number): GuestRefusal | null {
        const refusal = Sailing.guestRefusal(guest, owner, dockId, capacity);
        if (refusal) return refusal;
        const instance = Sailing.instanceAboard(owner)!;
        const active = Sailing.instances.get(instance)!;
        const dock = Sailing.docks.get(dockId)!;
        const deck = BoatManager.getDeck(instance)!;
        const spec = BoatManager.getSpec(instance)!;
        guest.getSailing().returnPoint = { ...dock.landing };
        guest.getSailing().guestHop = undefined;
        deck.enter(guest);
        Sailing.moveExpected(guest, new Location(
            instance.deckBaseX + spec.boardingTile.x, instance.deckBaseY + spec.boardingTile.y, 0));
        emit("sailing:guest-boarded", { player: guest, boat: instance, owner, owned: active.owned });
        return null;
    }

    /** Takes a guest off the boat they are visiting, onto `dockId`'s landing. */
    public static disembarkGuest(guest: Player, dockId: string): string | null {
        const dock = Sailing.docks.get(dockId);
        const instance = Sailing.guestBoat(guest);
        const owned = instance && Sailing.instances.get(instance)?.owned;
        // Only at the port the boat last docked at, as boarding is: a port the owner would need
        // the Sailing level to dock at can't be stepped onto from a boat that sailed past it.
        if (!dock || !instance || !owned || Sailing.lastPortOf(owned) !== dockId
            || !Sailing.mooredAt(instance, dock)) return "You can't disembark here.";
        guest.getSailing().returnPoint = { ...dock.landing };
        Sailing.removeGuest(guest, instance, "disembark");
        Sailing.moveExpected(guest, new Location(dock.landing.x, dock.landing.y, dock.landing.z));
        return null;
    }

    /**
     * Why the player can't board their boat at `dockId` (the boat in `slot`, or with none given
     * the one moored here), or null. Live's message boxes: a boat docked at another port names
     * that port, a sunk one is lost at sea.
     */
    public static boardRefusal(player: Player, dockId: string, slot?: number): string | null {
        if (BoatManager.getBoatAboard(player)) return "You're already on a boat.";
        if (!Sailing.docks.has(dockId)) return "You can't board a boat here.";
        if (slot !== undefined) {
            const chosen = player.getSailing().boats.find((boat) => boat.slot === slot);
            return chosen && Sailing.dockedHere(chosen, dockId) ? null : "You can't choose that boat at the moment.";
        }
        if (Sailing.boatToBoard(player, dockId)) return null;
        return Sailing.elsewhereRefusal(Sailing.activeBoat(player) ?? player.getSailing().boats[0]);
    }

    /**
     * Why the player can't board the boat they were last on at `dockId` (Board-previous), or null.
     * Another of their boats moored there isn't boarded in its place.
     */
    public static previousBoatRefusal(player: Player, dockId: string): string | null {
        if (BoatManager.getBoatAboard(player)) return "You're already on a boat.";
        const boat = Sailing.activeBoat(player);
        return boat && Sailing.dockedHere(boat, dockId) ? null : Sailing.elsewhereRefusal(boat);
    }

    /** Where a boat that isn't at this dock is, as live's refusals say it. */
    private static elsewhereRefusal(boat: OwnedBoat | undefined): string {
        if (boat?.location.kind === "sunk") return Sailing.LOST_AT_SEA;
        const elsewhere = boat?.location.kind === "docked" ? Sailing.docks.get(boat.location.dock) : undefined;
        if (elsewhere) return `You cannot board your boat as it is currently docked at ${elsewhere.theName ?? elsewhere.id}.`;
        return "There isn't a boat here for you to board.";
    }

    private static dockedHere(boat: OwnedBoat, dockId: string): boolean {
        return boat.location.kind === "docked" && boat.location.dock === dockId;
    }

    /** The player's boat moored at `dockId`, their active one first. */
    private static boatToBoard(player: Player, dockId: string): OwnedBoat | undefined {
        return [Sailing.activeBoat(player), ...player.getSailing().boats]
            .find((candidate) => candidate && Sailing.dockedHere(candidate, dockId));
    }

    /**
     * Boards the player's boat moored at `dockId`. Returns a message to show when they can't
     * (boardRefusal), otherwise null.
     */
    public static board(player: Player, dockId: string, slot?: number): string | null {
        const refusal = Sailing.boardRefusal(player, dockId, slot);
        if (refusal) return refusal;
        const dock = Sailing.docks.get(dockId)!;
        const boat = slot !== undefined
            ? player.getSailing().boats.find((candidate) => candidate.slot === slot)!
            : Sailing.boatToBoard(player, dockId)!;
        const at = boat.location.kind === "docked" ? boat.location.at : undefined;
        if (!Sailing.embark(player, boat, at ?? dock.moorings?.[boat.type] ?? dock.mooring, dockId)) {
            return "There's no room at sea right now.";
        }
        Sailing.dockedAt(player, dock);
        return null;
    }

    /**
     * Docks the boat the player is aboard at `dockId` (its buoy): the player stays aboard, the
     * boat counts as this port's, and the port is where they return if they abandon it.
     */
    public static dock(player: Player, dockId: string): string | null {
        const dock = Sailing.docks.get(dockId);
        const instance = Sailing.instanceAboard(player);
        const boat = Sailing.activeBoat(player);
        if (!dock || !instance || !boat) return "You can't dock here.";
        boat.location = Sailing.atSea(instance, dockId);
        Sailing.dockedAt(player, dock, true);
        Sailing.returnGuestsTo(instance, dock);
        return null;
    }

    /**
     * Takes the player off their boat at `dockId`, which docks it there (if it wasn't), where it
     * is: boarding here again puts it back in the same place.
     */
    public static disembark(player: Player, dockId: string): string | null {
        const dock = Sailing.docks.get(dockId);
        const instance = Sailing.instanceAboard(player);
        const boat = Sailing.activeBoat(player);
        if (!dock || !instance || !boat) return "You can't disembark here.";
        const { fineX, fineY, level, angle } = instance;
        boat.location = { kind: "docked", dock: dockId, at: { fineX, fineY, level, angle } };
        Sailing.dockedAt(player, dock, true);
        Sailing.returnGuestsTo(instance, dock);
        Sailing.leave(player, instance, "disembark");
        Sailing.moveExpected(player, new Location(dock.landing.x, dock.landing.y, dock.landing.z));
        Sailing.moor(player, boat);
        return null;
    }

    /** The boat the player left at a dock, while it is shown there. */
    public static mooredBoat(player: Player): Boat | undefined {
        return Sailing.moored.get(player)?.boat;
    }

    /** Leaves a docked boat in the world where it is moored, for its owner to see. */
    private static moor(player: Player, owned: OwnedBoat): void {
        Sailing.clearMoored(player);
        const spec = Sailing.specFor(owned);
        const at = owned.location.kind === "docked" ? owned.location.at : undefined;
        const boat = spec && at && BoatManager.spawn(-1, spec, at);
        if (!boat) return;
        // Ours: rsprox captures show the owner's view only, so nobody else is shown it.
        boat.mooredFor = player.getIndex();
        Sailing.moored.set(player, { boat, owned, built: Sailing.builtAs(owned) });
    }

    /** What a boat is built from: a moored boat is rebuilt when this changes (the shipyard). */
    private static builtAs(owned: OwnedBoat): string {
        return JSON.stringify([owned.type, owned.parts, owned.facilities]);
    }

    private static clearMoored(player: Player): void {
        const entry = Sailing.moored.get(player);
        if (!entry) return;
        Sailing.moored.delete(player);
        BoatManager.dispose(entry.boat);
    }

    /**
     * Takes a moored boat out of the world once it is no longer docked where it stands: the
     * boat was recovered, summoned, sold, rebuilt or sunk. (Logging out clears it itself.)
     */
    private static checkMoored(): void {
        for (const [player, { boat, owned, built }] of Array.from(Sailing.moored)) {
            const at = owned.location.kind === "docked" ? owned.location.at : undefined;
            const here = at && at.fineX === boat.fineX && at.fineY === boat.fineY && at.level === boat.level;
            if (!here || player.getIndex() !== boat.mooredFor
                || !player.getSailing().boats.includes(owned)) Sailing.clearMoored(player);
            // A part or facility changed ashore: show the boat as it is now.
            else if (built !== Sailing.builtAs(owned)) Sailing.moor(player, owned);
        }
    }

    /** Whether the boat the player is aboard is close enough to `dockId` to step ashore there. */
    public static boatNearDock(player: Player, dockId: string, instance = Sailing.instanceAboard(player)): boolean {
        const dock = Sailing.docks.get(dockId);
        return !!dock && !!instance && Sailing.mooredAt(instance, dock);
    }

    /** The helm's Escape: the boat sinks and the player returns to their last dock or buoy. */
    public static escape(player: Player): void {
        const instance = Sailing.instanceAboard(player);
        if (!instance) return;
        Sailing.sink(player, instance);
        Sailing.moveExpected(player, Sailing.returnLocation(player));
    }

    /** Forced relocation removes a visitor without moving or disposing the host's boat. */
    public static ejectGuest(guest: Player, destination: Location): boolean {
        const instance = Sailing.guestBoat(guest);
        if (!instance) return false;
        guest.getSailing().returnPoint = { x: destination.getX(), y: destination.getY(), z: destination.getZ() };
        Sailing.removeGuest(guest, instance, "teleport");
        Sailing.moveExpected(guest, destination);
        return true;
    }

    /**
     * Why a shipwright at `dockId` can't recover the boat in `slot` (sunk, or docked at another
     * port), or null. The texts are the boat selection interface's own (cache scripts).
     */
    public static recoverRefusal(player: Player, slot: number, dockId: string): string | null {
        const boat = player.getSailing().boats.find((candidate) => candidate.slot === slot);
        if (!boat || !Sailing.docks.has(dockId) || boat.location.kind === "at_sea") {
            return "You can't choose that boat at the moment.";
        }
        if (boat.location.kind === "docked" && boat.location.dock === dockId) {
            return "That boat is already at the nearby dock. There's no need to recover it.";
        }
        return null;
    }

    /** Brings the boat in `slot` to `dockId`; the shipwright takes the fee. */
    public static recover(player: Player, slot: number, dockId: string): string | null {
        const refusal = Sailing.recoverRefusal(player, slot, dockId);
        if (refusal) return refusal;
        const boat = player.getSailing().boats.find((candidate) => candidate.slot === slot)!;
        boat.location = { kind: "docked", dock: dockId };
        boat.damage = 0;
        return null;
    }

    /** Keeps the saved position of each boat at sea current, so a save mid-voyage restores it. */
    private static recordPositions(): void {
        for (const [instance, { player, owned }] of Sailing.instances) {
            if (player.getSailing().boats.includes(owned)) owned.location = Sailing.atSea(instance, Sailing.lastPortOf(owned));
        }
    }

    /** The port a boat last docked at, for a boat at sea or docked. */
    public static lastPortOf(boat: OwnedBoat): string | undefined {
        return boat.location.kind === "sunk" ? undefined : boat.location.dock;
    }

    /**
     * Logging out at sea keeps the boat at sea: its position is recorded and the player's saved
     * position becomes their return point, in case the boat can't be restored.
     */
    public static onLogout(player: Player): void {
        Sailing.clearMoored(player);
        const state = player.getSailing();
        // A guest hopping worlds off somebody else's boat lands on Limbo on the new world
        // (Wiki: Limbo). TSPS's World Switcher reaches a server as a logout, so that logout is
        // the hop; the boat's world, owner and entity index are kept for the way back (ours).
        const visited = Sailing.guestBoat(player);
        if (visited) {
            state.guestHop = {
                world: LIMBO_BOAT_WORLD,
                owner: Sailing.ownerOf(visited)?.getUsername() ?? "",
                boat: visited.entityIndex,
                landed: false,
            };
            Sailing.removeGuest(player, visited, "logout");
            player.setLocation(new Location(LIMBO_LANDING.x, LIMBO_LANDING.y, LIMBO_LANDING.z));
        } else if (state.guestHop && (!state.guestHop.landed || !onLimbo(player.getLocation()))) {
            // Leaving Limbo another way (or a stale save off the island) ends the boat hop.
            state.guestHop = undefined;
        }
        // A player visiting a static ship has stepped off their own boat's deck without
        // disposing it; log that boat out too so it cannot leak an instance.
        const instance = Sailing.instanceFor(player);
        if (!instance) return;
        const boat = Sailing.activeBoat(player);
        if (boat) boat.location = Sailing.atSea(instance, Sailing.lastPortOf(boat));
        Sailing.leave(player, instance, "logout");
        player.setLocation(Sailing.returnLocation(player));
    }

    /**
     * The hop back to the boat's world: TSPS's one server is that world, so if the boat the
     * guest left is still at sea with its owner, they stand on its deck again. Otherwise they
     * stay on Limbo (ours).
     */
    private static rejoinGuest(player: Player, hop: GuestHop): boolean {
        if (!hop.owner) return false;
        const { World } = require("../../World") as typeof import("../../World");
        let owner: Player | undefined;
        const wanted = hop.owner.toLowerCase();
        for (const candidate of World.getPlayers()) {
            if (candidate.getUsername?.()?.toLowerCase() === wanted) {
                owner = candidate;
                break;
            }
        }
        const instance = owner && Sailing.instanceAboard(owner);
        const active = instance && Sailing.instances.get(instance);
        const spec = instance && BoatManager.getSpec(instance);
        const deck = instance && BoatManager.getDeck(instance);
        if (!instance || instance.entityIndex !== hop.boat || !active || !spec || !deck
            || deck.getPlayers().includes(player)) return false;
        deck.enter(player);
        Sailing.moveExpected(player, new Location(
            instance.deckBaseX + spec.boardingTile.x, instance.deckBaseY + spec.boardingTile.y, 0));
        emit("sailing:guest-boarded", { player, boat: instance, owner: active.player, owned: active.owned });
        player.getSailing().guestHop = undefined;
        return true;
    }

    /** Puts a player who logged out at sea back aboard their boat, or a hopped guest back on Limbo or the boat. */
    public static onLogin(player: Player): void {
        const state = player.getSailing();
        const hop = state.guestHop;
        if (hop) {
            if (!hop.landed) {
                player.setLocation(new Location(LIMBO_LANDING.x, LIMBO_LANDING.y, LIMBO_LANDING.z));
                hop.landed = true;
                return;
            }
            if (!onLimbo(player.getLocation())) {
                state.guestHop = undefined;
            } else if (Sailing.rejoinGuest(player, hop)) {
                return;
            }
        }
        const boat = Sailing.activeBoat(player);
        if (boat?.location.kind === "at_sea") {
            const { fineX, fineY, level, angle, dock } = boat.location;
            if (Sailing.embark(player, boat, { fineX, fineY, level, angle }, dock)) return;
        }
        // A save from a deck with no boat to go back to (such as sailing data lost in a crash).
        const location = player.getLocation();
        if (BoatManager.isDeckTile(location.getX(), location.getY())) {
            player.setLocation(Sailing.returnLocation(player));
        }
    }

    /** Spawns the boat at `placement` and puts the player on its deck. */
    /**
     * Builds a boat's spec from its owned parts. Content registers it (boat parts live in the
     * cache and plugin data); without one a boat is built as its type's base spec.
     */
    public static setSpecResolver(resolver: (boat: OwnedBoat, base: BoatSpec) => BoatSpec): void {
        Sailing.specResolver = resolver;
    }

    /** The spec an owned boat is built from: its type's, with its own parts. */
    public static specFor(boat: OwnedBoat): BoatSpec | undefined {
        const base = Sailing.types.get(boat.type);
        return base && (Sailing.specResolver ? Sailing.specResolver(boat, base) : base);
    }

    /** Records a dock as the player's last (and return point), as boarding or docking there does. */
    private static dockedAt(player: Player, dock: SailingDock, moored = false): void {
        const state = player.getSailing();
        state.returnPoint = { ...dock.landing };
        state.lastDock = dock.id;
        if (dock.mooringPoint) state.lastMooringPoint = dock.id;
        else state.lastStandardDock = dock.id;
        if (moored) {
            const history = state.mooredDocks ??= [];
            if (!history.includes(dock.id)) history.push(dock.id);
        }
    }

    private static embark(player: Player, boat: OwnedBoat, placement: BoatPlacement, dockId?: string): boolean {
        const spec = Sailing.specFor(boat);
        const instance = spec && BoatManager.spawn(player.getIndex(), spec, placement);
        if (!spec || !instance) return false;
        // Boarding any boat takes the one left at a dock out of the world (rsprox: the Skiff's
        // world entity is deleted on the tick its owner chooses the Sloop to board).
        Sailing.clearMoored(player);
        player.getSailing().guestHop = undefined;
        Sailing.instances.set(instance, { player, owned: boat });
        player.getSailing().activeBoatSlot = boat.slot;
        boat.location = Sailing.atSea(instance, dockId);
        BoatManager.getDeck(instance)!.enter(player);
        Sailing.moveExpected(player, new Location(
            instance.deckBaseX + spec.boardingTile.x, instance.deckBaseY + spec.boardingTile.y, 0));
        emit("sailing:boarded", { player, boat: instance, owned: boat });
        return true;
    }

    private static sink(player: Player, instance: Boat): void {
        const boat = Sailing.activeBoat(player);
        if (boat) boat.location = { kind: "sunk" };
        Sailing.leave(player, instance, "sunk");
        // What the hold carried goes down with it (Wiki, Sailing → Death & Capsizing: a death at
        // sea, a capsize or a teleport from the boat loses courier crates, bounty items, salvage
        // and trawling fish and keeps supplies). The cargo plugin owns that drop and tells port
        // tasks what left, so a lost courier crate stops being counted as taken and can be
        // collected again — the same routine every other loss path (capsize, Summon Boat, the
        // cape, a shipwright's recovery) calls.
        if (boat) emit("sailing:boat-sunk", { player, boat });
    }

    /**
     * Whether a boat is close enough to a dock to step between them: measured from a port's
     * landing, and from a mooring point itself, since its landing is further inland.
     */
    private static mooredAt(instance: Boat, dock: SailingDock): boolean {
        const tile = instance.worldTile();
        const from = dock.mooringPoint && dock.gangplank ? dock.gangplank : dock.landing;
        return Math.max(Math.abs(tile.x - from.x), Math.abs(tile.y - from.y)) <= MOORED_RANGE;
    }

    /** Docking moves where the boat's guests go back to, as it does for its owner. */
    private static returnGuestsTo(instance: Boat, dock: SailingDock): void {
        for (const guest of Sailing.guestsOf(instance)) guest.getSailing().returnPoint = { ...dock.landing };
    }

    /** Takes a guest off a deck; the caller moves them (they may already be on their way). */
    private static removeGuest(guest: Player, instance: Boat, reason: GuestLeaveReason): void {
        const atHelm = instance.helmPlayerId === guest.getIndex();
        if (atHelm) instance.helmPlayerId = undefined;
        const deck = BoatManager.getDeck(instance);
        if (deck?.hasMember(guest)) leaveDeck(deck, guest);
        emit("sailing:guest-left", { player: guest, boat: instance, reason, atHelm });
    }

    /**
     * Takes the player off the deck and removes the boat from the sea. A boat isn't sailed
     * without its owner aboard, so anyone visiting is put ashore at their return point first.
     * (A Disembark then leaves an empty boat at the mooring: see `moor`.)
     */
    private static leave(player: Player, instance: Boat, reason: LeaveReason): void {
        for (const guest of Sailing.guestsOf(instance)) {
            Sailing.removeGuest(guest, instance, "evicted");
            Sailing.moveExpected(guest, Sailing.returnLocation(guest));
        }
        Sailing.instances.delete(instance);
        const atHelm = instance.helmPlayerId === player.getIndex();
        if (atHelm) instance.helmPlayerId = undefined;
        const deck = BoatManager.getDeck(instance);
        if (deck?.hasMember(player)) leaveDeck(deck, player);
        BoatManager.dispose(instance);
        emit("sailing:left", { player, boat: instance, reason, atHelm });
    }

    private static onTeleport(mobile: Mobile, target: Location): void {
        if (mobile === Sailing.expectedMove || !mobile.isPlayer()) return;
        const player = mobile.getAsPlayer() as Player;
        // A guest teleporting off someone's boat just leaves it.
        const visited = Sailing.guestBoat(player);
        if (visited) {
            if (!visited.containsDeckTile(target.getX(), target.getY())) Sailing.removeGuest(player, visited, "teleport");
            return;
        }
        const instance = Sailing.instanceAboard(player);
        if (!instance || instance.containsDeckTile(target.getX(), target.getY())) return;
        // Teleporting off the boat at sea sinks it.
        Sailing.sink(player, instance);
    }

    private static moveExpected(player: Player, target: Location): void {
        Sailing.expectedMove = player;
        try {
            player.moveTo(target);
        } finally {
            Sailing.expectedMove = null;
        }
    }

    public static returnLocation(player: Player): Location {
        const point = player.getSailing().returnPoint;
        return point ? new Location(point.x, point.y, point.z) : GameConstants.DEFAULT_LOCATION.clone();
    }

    private static atSea(instance: Boat, dock?: string): OwnedBoat["location"] {
        const at = { fineX: instance.fineX, fineY: instance.fineY, level: instance.level, angle: instance.angle };
        return dock ? { kind: "at_sea", ...at, dock } : { kind: "at_sea", ...at };
    }
}
