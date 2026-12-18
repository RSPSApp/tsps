import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import { HDOS_ENVIRONMENT_DEFAULTS } from "./HdpsEnvironmentDefaults";
import type { VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import type { LoadedCache } from "../../../Caches";
import type { HdpsLoginTrack } from "./HdpsLoginCamera";

/** Native cR's default brightness multiplies the environment's ambient coefficient. */
export const HDPS_NATIVE_BRIGHTNESS = 0.8;
const DEFAULT_ENVIRONMENT: VisualEnvironment = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: -1,
    sun: [...HDOS_ENVIRONMENT_DEFAULTS.sun] };
const SOUTHERN_ENVIRONMENT: VisualEnvironment = {
    ...DEFAULT_ENVIRONMENT,
    lightColor: 0xeae9e2,
    ambient: 1.1,
    diffuse: 1.2,
    negativeDiffuse: 1.1,
    fogColor: 0xb2cacd,
    fogDepthScale: 0.85,
};
const lookups = new WeakMap<VisualAssetBundle, Map<number, VisualEnvironment>>();
const current = new WeakMap<LoadedCache, VisualEnvironment>();
type ReadEnvironment = (regionId: number) => VisualEnvironment | undefined;
const nativeSources = new WeakMap<LoadedCache, ReadEnvironment>();
const titleSuns = new WeakMap<LoadedCache, { track: HdpsLoginTrack; sun: VisualEnvironment["sun"] }>();

export function setHdpsEnvironmentSource(cache: LoadedCache, read?: ReadEnvironment): void {
    if (nativeSources.get(cache) !== read) titleSuns.delete(cache);
    if (read) nativeSources.set(cache, read);
    else nativeSources.delete(cache);
}

export function hdpsRgb(rgb: number): [number, number, number] {
    return [(rgb >>> 16 & 255) / 255, (rgb >>> 8 & 255) / 255, (rgb & 255) / 255];
}

/** Compatibility export for callers that need a default before the native pack is available. */
export const HDPS_DAYLIGHT = {
    sun: HDOS_ENVIRONMENT_DEFAULTS.sun,
    ambient: [HDOS_ENVIRONMENT_DEFAULTS.ambient * HDPS_NATIVE_BRIGHTNESS,
        HDOS_ENVIRONMENT_DEFAULTS.ambient * HDPS_NATIVE_BRIGHTNESS, HDOS_ENVIRONMENT_DEFAULTS.ambient * HDPS_NATIVE_BRIGHTNESS],
    diffuse: [HDOS_ENVIRONMENT_DEFAULTS.diffuse, HDOS_ENVIRONMENT_DEFAULTS.diffuse, HDOS_ENVIRONMENT_DEFAULTS.diffuse],
    fog: hdpsRgb(HDOS_ENVIRONMENT_DEFAULTS.fogColor),
} as const;

type RegionHost = { instanceActive?: boolean; instanceTemplateChunks?: number[][][] | null;
    instanceRegionX?: number; instanceRegionY?: number };

/** Instanced scenery keeps the environment of the template chunk that supplied it. */
export function hdpsEnvironmentRegion(host: RegionHost, x: number, z: number): number {
    const tileX = Math.floor(x), tileZ = Math.floor(z);
    if (host.instanceActive && host.instanceTemplateChunks) {
        const cx = (tileX >> 3) - ((host.instanceRegionX ?? 0) - 6);
        const cz = (tileZ >> 3) - ((host.instanceRegionY ?? 0) - 6);
        for (const plane of host.instanceTemplateChunks) {
            const packed = plane?.[cx]?.[cz] ?? -1;
            if (packed === -1) continue;
            return ((((packed >> 14) & 1023) >> 3) << 8) | (((packed >> 3) & 2047) >> 3);
        }
    }
    return ((tileX >> 6) << 8) | (tileZ >> 6);
}

function readHdpsEnvironment(cache: LoadedCache | undefined, regionId: number): VisualEnvironment {
    const bundle = cache?.visualAssets as (VisualAssetBundle & { environments?: VisualEnvironment[] }) | undefined;
    let lookup = bundle && lookups.get(bundle);
    if (bundle && !lookup) {
        lookup = new Map((bundle.environments ?? []).map(row => [row.regionId, row]));
        lookups.set(bundle, lookup);
    }
    const authored = (cache && nativeSources.get(cache)?.(regionId)) ?? lookup?.get(regionId);
    const regionZ = regionId & 255;
    // NW.p uses FC9.o's southern profile for missing or black fog in this band.
    return regionZ >= 33 && regionZ <= 44 && (!authored || authored.fogColor === 0)
        ? SOUTHERN_ENVIRONMENT : authored ?? DEFAULT_ENVIRONMENT;
}

export function hdpsEnvironmentAt(cache: LoadedCache | undefined, regionId: number): VisualEnvironment {
    const environment = readHdpsEnvironment(cache, regionId);
    if (cache) current.set(cache, environment);
    return environment;
}

/** F6C.k selects the sun from the first chunk of the native preview scene window. */
export function hdpsPreviewSun(cache: LoadedCache | undefined, x: number, z: number): VisualEnvironment["sun"] {
    const firstChunkX = Math.max(0, Math.floor(x / 8) - 6);
    const firstChunkZ = Math.max(0, Math.floor(z / 8) - 6);
    return readHdpsEnvironment(cache, ((firstChunkX >> 3) << 8) | (firstChunkZ >> 3)).sun;
}

/** F6C.k latches the title sun at rebuild time, with the local camera at the new scene origin. */
export function hdpsTitleSun(cache: LoadedCache | undefined, track: HdpsLoginTrack): VisualEnvironment["sun"] {
    if (!cache) return DEFAULT_ENVIRONMENT.sun;
    const saved = titleSuns.get(cache);
    if (saved?.track === track) return saved.sun;
    const [, x, z] = track.center;
    const sun: VisualEnvironment["sun"] = [...hdpsPreviewSun(cache, x, z)];
    titleSuns.set(cache, { track, sun });
    return sun;
}

/** The sky hook follows the same imported environment as the preceding scene frame. */
export function hdpsSkyColor(cache?: LoadedCache): readonly [number, number, number] {
    return hdpsRgb((cache && current.get(cache) || DEFAULT_ENVIRONMENT).fogColor);
}

/** BM.Z and FTN.M use model units; the browser's shader positions are in tiles. */
export function hdpsNativeFog(environment: Pick<VisualEnvironment, "fogDepthScale" | "fogDistance">, distance: number): {
    start: number; end: number; density: number; gradient: number;
} {
    let chunks = Math.max(1, distance / 8);
    if (environment.fogDistance > 0) chunks = Math.min(chunks, environment.fogDistance);
    if (chunks < 3) chunks = 1.5 + chunks * 0.5;
    const end = Math.max(1, chunks * 8 - 4);
    const start = Math.max(0, end - 8);
    const depth = Math.max(0, Math.min(1, environment.fogDepthScale));
    if (depth >= 1) return { start, end, density: 0, gradient: 1 };
    const range = chunks / 3 + depth / 0.16 / 4;
    const curve = Math.exp(1.1 * Math.pow(depth, 2.7));
    return { start, end, density: 128 / (1700 * range * curve), gradient: 4.5 / range * curve };
}
