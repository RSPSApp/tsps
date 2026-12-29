import { Location } from "../Location";
import { Mobile } from "../../entity/impl/Mobile";
import type { NPC } from "../../entity/impl/npc/NPC";
import { Area } from "./Area";
import { groundLocation } from "../../GroundLocation";
import { Wilderness } from "../../content/wilderness/Wilderness";
import { PluginManager } from "../../../plugins/PluginManager";
import { WORLD_ZONE_BOUNDARIES } from "../../definition/WorldDefinition";

/** singleway_plus_indicator: the singles-plus icon. */
const SINGLES_PLUS_VARBIT = 5961;

export class AreaManager {
    public static areas: Area[] = [];
    private static readonly AREA_INDEX_BUCKET_SIZE = 64;
    private static readonly MAX_INDEXED_BUCKETS = 1024;
    private static readonly areaHints = new WeakMap<Mobile, AreaHint>();
    private static areaSearchIndex: AreaSearchIndexState | null = null;
    /** The players whose client shows the singles-plus icon. */
    private static readonly singlesPlusShown = new WeakSet<Mobile>();
    /**
     * Processes areas for the given character.
     *
     * @param c
     */
    public static process(c: Mobile): void {
        let position = c.getLocation();
        let hintX = position.getX();
        let hintY = position.getY();
        let hintZ = position.getZ();
        let area = c.getArea();
        const hint = AreaManager.areaHints.get(c);

        let previousArea: Area | null = null;
        let boundaryIndex = -1;
        let resolved: AreaSearchResult | null = null;

        if (area != null) {
            boundaryIndex = AreaManager.findBoundaryIndex(position, area, hint != null && hint.area === area ? hint.boundaryIndex : -1);
            if (boundaryIndex !== -1
                && (hint == null || hint.area !== area
                    || hint.x !== hintX || hint.y !== hintY || hint.z !== hintZ)
                && AreaManager.areas.includes(area)) {
                // Moving inside a broad area can enter a higher-priority overlapping area.
                resolved = AreaManager.getWithBoundaryIndex(position);
                if (resolved.area !== area) boundaryIndex = -1;
            }
            if (boundaryIndex === -1) {
                PluginManager.callArea(area, "leave", c, false);
                previousArea = area;
                area = null;
            }
        }

        if (area == null) {
            if (resolved != null) {
                area = resolved.area;
                boundaryIndex = resolved.boundaryIndex;
            } else if (hint != null
                && hint.area == null
                && hint.x === hintX
                && hint.y === hintY
                && hint.z === hintZ) {
                area = null;
            } else {
                resolved = AreaManager.getWithBoundaryIndex(position);
                area = resolved.area;
                boundaryIndex = resolved.boundaryIndex;
            }
            if (area != null) {
                PluginManager.callArea(area, "enter", c);
            }
        }

        // Handle processing..
        if (area != null) {
            // Record the area first: process() may move the actor into another area
            // (Pest Control), which is only detectable against what was recorded.
            c.setArea(area);
            const processedArea = area;
            // Before process too: the Wilderness PvP layout (script 386) reads the icon's varbit.
            AreaManager.syncCombatIcons(c);
            PluginManager.callArea(area, "process", c);
            if (c.getArea() !== processedArea) {
                area = c.getArea();
                const currentPosition = c.getLocation();
                boundaryIndex = area == null
                    ? -1
                    : AreaManager.findBoundaryIndex(currentPosition, area);
                hintX = currentPosition.getX();
                hintY = currentPosition.getY();
                hintZ = currentPosition.getZ();
            }
        }

        // Update area..
        c.setArea(area);
        // Again after process, which may have moved the actor, and with the area left behind: the icons go off this tick.
        AreaManager.syncCombatIcons(c);
        // A process() teleport within the same area still needs a priority lookup next tick.
        AreaManager.areaHints.set(c, {
            area,
            boundaryIndex,
            x: hintX,
            y: hintY,
            z: hintZ,
        });

    }

    /**
     * An NPC that left the world is in no area any more. Asks every area, not only the NPC's own: a pet
     * brought to its owner is moved to their area without leaving the one it was in.
     */
    public static forgetNpc(npc: NPC): void {
        for (const area of AreaManager.areas) {
            area.forgetNpc(npc);
        }
    }

    /** The only place the multi-combat (varbit 4605) and singles-plus icons are set; each is sent only on a change. */
    private static syncCombatIcons(c: Mobile): void {
        if (!c.isPlayer()) return;
        const player = c.getAsPlayer();
        // Singles-plus first, as live sends them (rsprox 452, onto the Wilderness Agility Course).
        const singlesPlus = AreaManager.inSinglesPlus(c);
        if (singlesPlus !== AreaManager.singlesPlusShown.has(c)) {
            if (singlesPlus) AreaManager.singlesPlusShown.add(c);
            else AreaManager.singlesPlusShown.delete(c);
            player.getPacketSender().sendVarbit(SINGLES_PLUS_VARBIT, singlesPlus ? 1 : 0);
        }
        const multiIcon = AreaManager.inMulti(c) ? 1 : 0;
        if (player.getMultiIcon() != multiIcon) {
            player.setMultiIcon(multiIcon);
        }
    }

    public static inMulti(c: Mobile): boolean {
        const ground = groundLocation(c);
        if (ground) {
            return AreaManager.get(ground)?.isMulti() === true || Wilderness.isMulti(ground.getX(), ground.getY(), ground.getZ());
        }
        if (c.getArea()?.isMulti()) {
            return true;
        }
        const location = c.getLocation();
        return Wilderness.isMulti(location.getX(), location.getY(), location.getZ());
    }

    /** Singles-plus combat: the actor's area says so, or a world.json "singles-plus" zone covers it. Never in multi. */
    public static inSinglesPlus(c: Mobile): boolean {
        if (c.getArea()?.isSinglesPlus?.() !== true) {
            const location = c.getLocation();
            if (!WORLD_ZONE_BOUNDARIES["singles-plus"].some((boundary) => boundary.inside(location))) return false;
        }
        return !AreaManager.inMulti(c);
    }

    /**
     * Gets a {@link Area} based on a given {@link Location}.
     *
     * @param position
     * @return
     */
    public static get(position: Location): Area | null {
        return AreaManager.getWithBoundaryIndex(position).area;
    }

    private static getWithBoundaryIndex(position: Location): AreaSearchResult {
        const candidates = AreaManager.getCandidateBoundaries(position);
        for (const candidate of candidates) {
            if (AreaManager.boundaryMatches(position, candidate.area, candidate.boundaryIndex)) {
                return {
                    area: candidate.area,
                    boundaryIndex: candidate.boundaryIndex,
                };
            }
        }
        return { area: null, boundaryIndex: -1 };
    }

    /**
     * Checks if a position is inside of an area's boundaries.
     *
     * @param position
     * @return
     */
    public static inside(position: Location, area: Area): boolean {
        return AreaManager.findBoundaryIndex(position, area) !== -1;
    }

    private static findBoundaryIndex(position: Location, area: Area, hintBoundaryIndex: number = -1): number {
        const boundaries = area.getBoundaries();
        if (boundaries == null || boundaries.length === 0) {
            return -1;
        }

        if (AreaManager.boundaryMatches(position, area, hintBoundaryIndex)) {
            return hintBoundaryIndex;
        }

        for (let index = 0; index < boundaries.length; index++) {
            if (index !== hintBoundaryIndex && AreaManager.boundaryMatches(position, area, index)) {
                return index;
            }
        }
        return -1;
    }

    private static boundaryMatches(position: Location, area: Area, boundaryIndex: number): boolean {
        const boundaries = area.getBoundaries();
        if (
            boundaries == null
            || boundaryIndex < 0
            || boundaryIndex >= boundaries.length
        ) {
            return false;
        }
        return boundaries[boundaryIndex].inside(position);
    }

    private static getCandidateBoundaries(position: Location): IndexedBoundaryRef[] {
        const state = AreaManager.ensureAreaSearchIndex();
        if (state.bucketed.size === 0) {
            return state.fallback;
        }

        const bucketKey = AreaManager.getAreaBucketKey(
            position.getX(),
            position.getY(),
            position.getZ(),
        );
        const bucketCandidates = state.bucketed.get(bucketKey);

        if (!bucketCandidates || bucketCandidates.length === 0) {
            return state.fallback;
        }

        if (state.fallback.length === 0) {
            return bucketCandidates;
        }

        return AreaManager.mergeIndexedBoundaryRefs(bucketCandidates, state.fallback);
    }

    private static ensureAreaSearchIndex(): AreaSearchIndexState {
        let boundaryCount = 0;
        for (const area of AreaManager.areas) {
            boundaryCount += area.getBoundaries()?.length ?? 0;
        }

        if (
            AreaManager.areaSearchIndex != null
            && AreaManager.areaSearchIndex.areaCount === AreaManager.areas.length
            && AreaManager.areaSearchIndex.boundaryCount === boundaryCount
        ) {
            return AreaManager.areaSearchIndex;
        }

        const bucketed = new Map<string, IndexedBoundaryRef[]>();
        const fallback: IndexedBoundaryRef[] = [];

        for (let areaOrder = 0; areaOrder < AreaManager.areas.length; areaOrder++) {
            const area = AreaManager.areas[areaOrder];
            const boundaries = area.getBoundaries();
            if (boundaries == null || boundaries.length === 0) {
                continue;
            }

            for (let boundaryIndex = 0; boundaryIndex < boundaries.length; boundaryIndex++) {
                const boundary = boundaries[boundaryIndex];
                const entry: IndexedBoundaryRef = { area, boundaryIndex, areaOrder };

                const minX = boundary.getX?.();
                const maxX = boundary.getX2?.();
                const minY = boundary.getY?.();
                const maxY = boundary.getY2?.();
                const z = boundary.height;

                if (
                    !Number.isFinite(minX)
                    || !Number.isFinite(maxX)
                    || !Number.isFinite(minY)
                    || !Number.isFinite(maxY)
                    || !Number.isFinite(z)
                ) {
                    fallback.push(entry);
                    continue;
                }

                const minBucketX = AreaManager.toAreaBucketCoordinate(minX);
                const maxBucketX = AreaManager.toAreaBucketCoordinate(maxX);
                const minBucketY = AreaManager.toAreaBucketCoordinate(minY);
                const maxBucketY = AreaManager.toAreaBucketCoordinate(maxY);
                // A map-wide boundary (a PvP world's zone) would fill ~65k buckets per plane;
                // one rectangle test on the fallback path is cheaper than indexing it.
                if ((maxBucketX - minBucketX + 1) * (maxBucketY - minBucketY + 1) > AreaManager.MAX_INDEXED_BUCKETS) {
                    fallback.push(entry);
                    continue;
                }

                for (let bucketX = minBucketX; bucketX <= maxBucketX; bucketX++) {
                    for (let bucketY = minBucketY; bucketY <= maxBucketY; bucketY++) {
                        const key = AreaManager.getAreaBucketKey(bucketX, bucketY, z, true);
                        let entries = bucketed.get(key);
                        if (entries == null) {
                            entries = [];
                            bucketed.set(key, entries);
                        }
                        entries.push(entry);
                    }
                }
            }
        }

        AreaManager.areaSearchIndex = {
            areaCount: AreaManager.areas.length,
            boundaryCount,
            bucketed,
            fallback,
        };
        return AreaManager.areaSearchIndex;
    }

    private static toAreaBucketCoordinate(value: number): number {
        return Math.trunc(value / AreaManager.AREA_INDEX_BUCKET_SIZE);
    }

    private static getAreaBucketKey(x: number, y: number, z: number, preBucketed: boolean = false): string {
        const bucketX = preBucketed ? x : AreaManager.toAreaBucketCoordinate(x);
        const bucketY = preBucketed ? y : AreaManager.toAreaBucketCoordinate(y);
        return `${z}:${bucketX}:${bucketY}`;
    }

    private static mergeIndexedBoundaryRefs(
        primary: IndexedBoundaryRef[],
        secondary: IndexedBoundaryRef[],
    ): IndexedBoundaryRef[] {
        const merged: IndexedBoundaryRef[] = [];
        let i = 0;
        let j = 0;

        while (i < primary.length && j < secondary.length) {
            if (primary[i].areaOrder <= secondary[j].areaOrder) {
                merged.push(primary[i++]);
            } else {
                merged.push(secondary[j++]);
            }
        }

        while (i < primary.length) {
            merged.push(primary[i++]);
        }

        while (j < secondary.length) {
            merged.push(secondary[j++]);
        }

        return merged;
    }
}

type AreaSearchResult = {
    area: Area | null;
    boundaryIndex: number;
};

type AreaHint = {
    area: Area | null;
    boundaryIndex: number;
    x: number;
    y: number;
    z: number;
};

type IndexedBoundaryRef = {
    area: Area;
    boundaryIndex: number;
    areaOrder: number;
};

type AreaSearchIndexState = {
    areaCount: number;
    boundaryCount: number;
    bucketed: Map<string, IndexedBoundaryRef[]>;
    fallback: IndexedBoundaryRef[];
};
