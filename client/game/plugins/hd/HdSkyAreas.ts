import { rotateChunkX, rotateChunkY, unpackTemplateChunk } from "../../../common/instance/InstanceTypes";
import type { EnvironmentHost } from "../../../render/render/environment";
import type { HdSkyArea } from "./HdSky";
import type { HdEnvironment } from "./HdEnvironment";
import rawAreas from "./skyAreas.json";

// Authored AABBs and predicate order from 117HD/RLHD at 828a758e. Regenerate with
// scripts/hd/import-sky-data.py. See public/images/water/LICENSE-117HD.txt.
export type HdTileBounds = readonly [minX: number, minZ: number, maxX: number, maxZ: number, minPlane: number, maxPlane: number];

export function hdTileInsideBounds([left, bottom, right, top, low, high]: HdTileBounds, x: number, z: number, plane: number): boolean {
    return left <= x && x <= right && bottom <= z && z <= top && low <= plane && plane <= high;
}
const compare = {
    "==": (a: number, b: number) => a === b,
    "!=": (a: number, b: number) => a !== b,
    "<=": (a: number, b: number) => a <= b,
    ">=": (a: number, b: number) => a >= b,
    "<": (a: number, b: number) => a < b,
    ">": (a: number, b: number) => a > b,
};
type Condition = readonly [kind: "bit" | "varp", id: number, operator: keyof typeof compare, value: number];
export interface HdResolvedSkyArea extends HdSkyArea {
    name?: string;
    isOverworld?: boolean;
    environment?: Partial<HdEnvironment>;
}
interface SkyZone extends HdResolvedSkyArea {
    name: string;
    bounds: HdTileBounds[];
    pohTheme?: boolean;
    legacyTob?: boolean;
    conditions?: Condition[];
}
interface Variables {
    getVarbit(id: number): number;
    getVarp(id: number): number | undefined;
}
export interface HdSkyAreaOptions {
    pohThemeEnvironments?: boolean;
    legacyTobEnvironment?: boolean;
}

export type HdSkyAreaHost = EnvironmentHost & { osrsClient?: { varManager?: Variables } };
const areas = rawAreas as unknown as readonly SkyZone[];
const candidatesByRegion = new Map<number, readonly SkyZone[]>();
const indoorSky: HdSkyArea = { hasSky: false };

function candidatesAt(x: number, z: number): readonly SkyZone[] {
    const regionKey = ((x >> 6) << 16) + (z >> 6);
    let candidates = candidatesByRegion.get(regionKey);
    if (!candidates) {
        const minX = x & ~63, minZ = z & ~63;
        candidates = areas.filter(area => area.bounds.some(([left, bottom, right, top]) =>
            left <= minX + 63 && right >= minX && bottom <= minZ + 63 && top >= minZ));
        candidatesByRegion.set(regionKey, candidates);
    }
    return candidates;
}

/** Look up the authored sky at a world tile or at the copied source tile of an instance. */
export function resolveHdSkyArea(host: Partial<HdSkyAreaHost>, worldX: number, worldZ: number, worldPlane: number,
    options?: HdSkyAreaOptions): HdResolvedSkyArea {
    let x = Math.floor(worldX), z = Math.floor(worldZ), plane = worldPlane;
    if (host.instanceActive) {
        if (host.instanceRegionX === undefined || host.instanceRegionY === undefined) return indoorSky;
        const cx = (x >> 3) - (host.instanceRegionX - 6);
        const cz = (z >> 3) - (host.instanceRegionY - 6);
        // Match the renderable top/bridge plane first, then fall back to a populated lower plane.
        let packed = host.instanceTemplateChunks?.[plane]?.[cx]?.[cz] ?? -1;
        if (packed === -1) {
            for (let p = plane - 1; p >= 0 && packed === -1; p--) {
                packed = host.instanceTemplateChunks?.[p]?.[cx]?.[cz] ?? -1;
            }
        }
        if (packed === -1) return indoorSky;
        const source = unpackTemplateChunk(packed);
        const rotation = (4 - source.rotation) & 3;
        const offsetX = rotateChunkX(x & 7, z & 7, rotation);
        const offsetZ = rotateChunkY(x & 7, z & 7, rotation);
        x = source.chunkX * 8 + offsetX;
        z = source.chunkY * 8 + offsetZ;
        plane = source.plane;
    }
    const vars = host.osrsClient?.varManager;
    for (const zone of candidatesAt(x, z)) {
        if (zone.pohTheme && options?.pohThemeEnvironments === false) continue;
        if (zone.legacyTob && options?.legacyTobEnvironment !== true) continue;
        if (!zone.bounds.some(bounds => hdTileInsideBounds(bounds, x, z, plane))) continue;
        if (zone.conditions && (!vars || !zone.conditions.every(([kind, id, operator, value]) =>
            compare[operator]((kind === "bit" ? vars.getVarbit(id) : vars.getVarp(id)) ?? 0, value)))) continue;
        return zone;
    }
    // The upstream OVERWORLD AABBs are explicit. Unmatched map coordinates use
    // Environment.DEFAULT, including underground rooms below the mainland.
    return indoorSky;
}
