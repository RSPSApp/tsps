/** A boat's place in fine units (1/128 tile) and its angle. */
export interface BoatAt {
    fineX: number;
    fineY: number;
    level: number;
    angle: number;
}

/** Where an owned boat is. */
export type BoatLocation =
    /**
     * Moored at a dock (a port or mooring point): where it was left when its owner disembarked
     * there, or the dock's mooring (a new or recovered boat).
     */
    | { kind: "docked"; dock: string; at?: BoatAt }
    /**
     * Out at sea with its owner, who logged out aboard; restored when they log in. `dock` is the
     * port it last docked at (its `port` varbit, and where it returns if abandoned).
     */
    | { kind: "at_sea"; fineX: number; fineY: number; level: number; angle: number; dock?: string }
    /** Lost after a teleport, Escape or death at sea; a shipwright must recover it. */
    | { kind: "sunk" };

/**
 * A guest hopping worlds off somebody else's boat: the world its boat was on, which boat it
 * was (owner and entity index), and whether they have landed on Limbo yet.
 */
export interface GuestHop {
    /** The world the boat was on. TSPS serves one world, numbered 1 (ours). */
    world: number;
    /** The boat owner's username, to find their boat on the hop back. */
    owner: string;
    /** The boat's entity index in that world. */
    boat: number;
    /** True once the guest has landed on Limbo; a later logout is the hop back. */
    landed?: boolean;
}

/** One slot of a boat's cargo hold. */
export interface CargoSlot {
    id: number;
    amount: number;
}

/** A boat's name: three word numbers (1-based, 0 = none) into cache db rows 8545-8547. */
export type BoatName = [number, number, number];

/** A boat's core parts, as tiers (0 = the base tier) into its type's part lists in the cache. */
export interface BoatParts {
    hull: number;
    keel: number;
    sails: number;
    helm: number;
    /** A painted trim: its position in the type's trim list. Unset, the trim follows the hull. */
    trim?: number;
    /** The sail pattern: its position in the type's sail pattern list. Unset, the sail is plain. */
    sailPattern?: number;
    /** The flag flown (1-3), and whether the eternal brazier is built (1); unset when none. */
    flag?: number;
    brazier?: number;
}

export function baseParts(): BoatParts {
    return { hull: 0, keel: 0, sails: 0, helm: 0 };
}

export interface OwnedBoat {
    slot: number;
    type: string;
    name: BoatName;
    hitpoints: number;
    /** Damage taken since the boat was last recovered: its hitpoints are its parts' maximum less this. */
    damage: number;
    /** A built wind or gale catcher: switched on, the wind motes it holds, and how many pay full XP. */
    windCatcherOn?: boolean;
    windMotes?: number;
    windMotesOwed?: number;
    /** A built anchor that is down: the boat can't move until it's raised. */
    anchorDown?: boolean;
    /** A built crystal extractor: switched on, and whether a crystal mote waits to be harvested. */
    crystalExtractorOn?: boolean;
    crystalMote?: boolean;
    facilities: number[];
    /** Per hotspot, what its facility holds (the hotspot's `extra_data` varbit): a keg's drink. 0 = nothing. */
    hotspotData?: number[];
    location: BoatLocation;
    /** The cargo hold, by slot; `null` is an empty slot. */
    cargo: (CargoSlot | null)[];
    /** The core parts built on this boat (upgraded or downgraded at a shipyard). */
    parts: BoatParts;
}

export interface SailingState {
    boats: OwnedBoat[];
    /** The boat the player is aboard, or last set sail in. */
    activeBoatSlot: number | null;
    /** Where Escape sends the player: the last gangplank, mooring point or buoy used. */
    returnPoint: { x: number; y: number; z: number } | null;
    /** Tools compartment slots holding their tool; shared by all of the player's boats. */
    tools: number[];
    /** Parts of a stored multi-part tool (diving gear) that are not in the compartment; absent when none. */
    missingToolParts?: number[];
    /** The dock the player last docked at, and the last that was a port (not a mooring point). */
    lastDock: string | null;
    lastStandardDock: string | null;
    /** The last mooring point the player docked at; absent until they dock at one. */
    lastMooringPoint?: string | null;
    /** Docks at which this player has actually moored; absent on older saves. */
    mooredDocks?: string[];
    /** A guest who hopped worlds off another player's boat, until they land on Limbo and hop back. */
    guestHop?: GuestHop;
}

export function emptySailingState(): SailingState {
    return { boats: [], activeBoatSlot: null, returnPoint: null, tools: [], lastDock: null, lastStandardDock: null };
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function normalizeAt(raw: any): BoatAt | undefined {
    return finite(raw?.fineX) && finite(raw?.fineY) && finite(raw?.angle)
        ? { fineX: raw.fineX, fineY: raw.fineY, level: finite(raw.level) ? raw.level : 0, angle: raw.angle }
        : undefined;
}

function normalizeLocation(raw: any): BoatLocation {
    if (raw?.kind === "docked" && typeof raw.dock === "string") {
        const at = normalizeAt(raw.at);
        return at ? { kind: "docked", dock: raw.dock, at } : { kind: "docked", dock: raw.dock };
    }
    const atSea = raw?.kind === "at_sea" ? normalizeAt(raw) : undefined;
    if (atSea) {
        return typeof raw.dock === "string" ? { kind: "at_sea", ...atSea, dock: raw.dock } : { kind: "at_sea", ...atSea };
    }
    return { kind: "sunk" };
}

function normalizeName(raw: unknown): BoatName {
    const words = Array.isArray(raw) ? raw : [];
    const word = (index: number) => Number.isInteger(words[index]) && words[index] >= 0 && words[index] <= 255 ? words[index] : 0;
    return [word(0), word(1), word(2)];
}

function normalizeParts(raw: any): BoatParts {
    const tier = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 6 ? value as number : 0;
    const parts: BoatParts = { hull: tier(raw?.hull), keel: tier(raw?.keel), sails: tier(raw?.sails), helm: tier(raw?.helm) };
    const cosmetic = (value: unknown, min: number, max: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
    // A trim below 7 is a hull tier's own "No trim": unset, so it follows the hull.
    if (cosmetic(raw?.trim, 7, 255)) parts.trim = raw.trim;
    if (cosmetic(raw?.sailPattern, 1, 63)) parts.sailPattern = raw.sailPattern;
    if (cosmetic(raw?.flag, 1, 255)) parts.flag = raw.flag;
    if (cosmetic(raw?.brazier, 1, 1)) parts.brazier = raw.brazier;
    return parts;
}

function normalizeCargo(raw: unknown): (CargoSlot | null)[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((slot) => Number.isInteger(slot?.id) && slot.id >= 0 && Number.isInteger(slot?.amount) && slot.amount > 0
        ? { id: slot.id, amount: slot.amount }
        : null);
}

function normalizeHotspotData(raw: unknown): { hotspotData?: number[] } {
    if (!Array.isArray(raw)) return {};
    const data = raw.map((value) => Number.isInteger(value) && value > 0 ? value : 0);
    return data.some((value) => value > 0) ? { hotspotData: data } : {};
}

/** Reads a saved sailing state, dropping anything malformed. Missing state is empty. */
export function normalizeSailingState(raw: any): SailingState {
    if (!raw || typeof raw !== "object") return emptySailingState();
    const boats: OwnedBoat[] = [];
    for (const boat of Array.isArray(raw.boats) ? raw.boats : []) {
        if (!Number.isInteger(boat?.slot) || typeof boat.type !== "string") continue;
        if (boats.some((existing) => existing.slot === boat.slot)) continue;
        boats.push({
            slot: boat.slot,
            type: boat.type,
            name: normalizeName(boat.name),
            hitpoints: finite(boat.hitpoints) ? boat.hitpoints : 0,
            damage: finite(boat.damage) && boat.damage > 0 ? boat.damage : 0,
            ...(boat.windCatcherOn === true && { windCatcherOn: true }),
            ...(finite(boat.windMotes) && boat.windMotes > 0 && { windMotes: boat.windMotes }),
            ...(finite(boat.windMotesOwed) && boat.windMotesOwed > 0 && { windMotesOwed: boat.windMotesOwed }),
            ...(boat.anchorDown === true && { anchorDown: true }),
            ...(boat.crystalExtractorOn === true && { crystalExtractorOn: true }),
            ...(boat.crystalMote === true && { crystalMote: true }),
            facilities: Array.isArray(boat.facilities) ? boat.facilities.filter(Number.isInteger) : [],
            ...(normalizeHotspotData(boat.hotspotData)),
            location: normalizeLocation(boat.location),
            cargo: normalizeCargo(boat.cargo),
            parts: normalizeParts(boat.parts),
        });
    }
    const active = boats.some((boat) => boat.slot === raw.activeBoatSlot) ? raw.activeBoatSlot : null;
    const point = raw.returnPoint;
    const returnPoint = finite(point?.x) && finite(point?.y) && finite(point?.z)
        ? { x: point.x, y: point.y, z: point.z }
        : null;
    const tools = Array.isArray(raw.tools) ? [...new Set<number>(raw.tools.filter(Number.isInteger))] : [];
    const missingToolParts = Array.isArray(raw.missingToolParts)
        ? [...new Set<number>(raw.missingToolParts.filter(Number.isInteger))]
        : [];
    const dockId = (value: unknown) => (typeof value === "string" ? value : null);
    const mooredDocks = Array.isArray(raw.mooredDocks)
        ? [...new Set<string>(raw.mooredDocks.filter((id: unknown): id is string => typeof id === "string" && id.length > 0))]
        : [];
    const hop = raw.guestHop;
    const guestHop: GuestHop | undefined = hop && Number.isInteger(hop.world) && hop.world > 0
        && typeof hop.owner === "string" && hop.owner.length > 0
        && Number.isInteger(hop.boat) && hop.boat >= 0
        ? { world: hop.world, owner: hop.owner, boat: hop.boat, ...(hop.landed === true && { landed: true }) }
        : undefined;
    return {
        boats, activeBoatSlot: active, returnPoint, tools,
        ...(missingToolParts.length > 0 && { missingToolParts }),
        lastDock: dockId(raw.lastDock), lastStandardDock: dockId(raw.lastStandardDock),
        ...(typeof raw.lastMooringPoint === "string" && { lastMooringPoint: raw.lastMooringPoint }),
        ...(mooredDocks.length > 0 && { mooredDocks }),
        ...(guestHop && { guestHop }),
    };
}
