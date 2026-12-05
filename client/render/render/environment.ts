import { type HdEnvironment, resolveHdEnvironmentForArea, resolveHdEnvironmentForRegion } from "../../game/plugins/hd/HdEnvironment";
import { resolveHdSkyArea, type HdSkyAreaHost, type HdSkyAreaOptions } from "../../game/plugins/hd/HdSkyAreas";
import type { HdOptions } from "../../game/plugins/hd/HdConfig";
import { resolveHdSeason, resolveHdSeasonalEnvironment, type HdSeasonOptions } from "../../game/plugins/hd/HdSeasons";
import { sceneAtmosphereEnabled } from "../RenderDistancePolicy";
import type { WebGLOsrsRendererHost } from "./hostInterface";

/** What the environment lookup reads; both renderer backends satisfy it. */
export type EnvironmentHost = Pick<
    WebGLOsrsRendererHost,
    "instanceActive" | "instanceTemplateChunks" | "instanceRegionX" | "instanceRegionY"
>;

/** How far the sky moves toward a new area's colour each frame. */
const SKY_BLEND_PER_FRAME = 0.15;

/**
 * The map region whose environment applies to a tile. In an instance that is the region its
 * template chunk was copied from (as 117HD does): a Gauntlet room sits at allocated tiles far
 * outside the map, but it is region 7512's room and takes the Gauntlet's colours.
 */
export function environmentRegionAt(host: EnvironmentHost, tileX: number, tileY: number): number {
    const x = Math.floor(tileX);
    const y = Math.floor(tileY);
    const chunks = host.instanceActive ? host.instanceTemplateChunks : null;
    if (chunks) {
        const chunkX = (x >> 3) - (host.instanceRegionX - 6);
        const chunkY = (y >> 3) - (host.instanceRegionY - 6);
        for (const plane of chunks) {
            const packed = plane?.[chunkX]?.[chunkY] ?? -1;
            if (packed === -1) continue;
            const sourceChunkX = (packed >> 14) & 0x3ff;
            const sourceChunkY = (packed >> 3) & 0x7ff;
            return ((sourceChunkX >> 3) << 8) | (sourceChunkY >> 3);
        }
    }
    return ((x >> 6) << 8) | (y >> 6);
}

type EnvironmentLookupHost = EnvironmentHost & {
    getPlayerRawPlane?(): number;
    osrsClient?: NonNullable<HdSkyAreaHost["osrsClient"]> & {
        getCameraTargetPosition?(): { level: number } | undefined;
        clientPlugins?: { hdSettings?(): Readonly<HdSeasonOptions & HdSkyAreaOptions> | undefined };
    };
};

/** The view coordinates can follow another actor while the local player is on a different floor. */
export function environmentViewPlane(host: Pick<EnvironmentLookupHost, "osrsClient" | "getPlayerRawPlane">): number {
    return host.osrsClient?.getCameraTargetPosition?.()?.level ?? host.getPlayerRawPlane?.() ?? 0;
}

export function environmentAt(host: EnvironmentLookupHost, tileX: number, tileY: number): HdEnvironment {
    const region = environmentRegionAt(host, tileX, tileY);
    const settings = host.osrsClient?.clientPlugins?.hdSettings?.();
    if (!settings) return resolveHdEnvironmentForRegion(region);
    const area = resolveHdSkyArea(host, tileX, tileY, environmentViewPlane(host), settings);
    return resolveHdSeasonalEnvironment(resolveHdEnvironmentForArea(area, region), resolveHdSeason(settings));
}

const HD_SKY_COLORS = {
    DEFAULT: [185 / 255, 214 / 255, 1],
    OSRS: [0, 0, 0],
    HD2008: [200 / 255, 192 / 255, 169 / 255],
};

export function environmentSkyColor(environment: HdEnvironment, hd?: Readonly<HdOptions>): readonly number[] {
    if (!hd?.defaultSkyColor || hd.defaultSkyColor === "RUNELITE") return environment.fogColor;
    const authored = environment.hasFogColorOverride ?? (environment.name !== "default" && environment.name !== "OVERWORLD");
    if (authored && (!hd.overrideSky || environment.allowSkyOverride === false)) return environment.fogColor;
    return HD_SKY_COLORS[hd.defaultSkyColor];
}

const NATIVE_VOID = [0, 0, 0];

/** The area's sky colour while a plugin draws an atmosphere; the native black void otherwise. */
export function skyColorTarget(
    host: EnvironmentHost,
    plugins: (Parameters<typeof sceneAtmosphereEnabled>[0] & { hdSettings?(): Readonly<HdOptions> | undefined; sceneSkyColor?(): readonly [number, number, number] | undefined }) | undefined,
    tileX: number, tileY: number,
): readonly number[] {
    const override = plugins?.sceneSkyColor?.();
    if (override) return override;
    if (!sceneAtmosphereEnabled(plugins)) return NATIVE_VOID;
    return environmentSkyColor(environmentAt(host, tileX, tileY), plugins?.hdSettings?.());
}

/**
 * The void (clear colour) and fog tint follow the area's environment, unless a colour was
 * picked in the dev panel. Changes blend over a few frames rather than snapping.
 */
export function updateSkyColor(host: WebGLOsrsRendererHost): void {
    if (host.skyColorOverride) return;
    const target = skyColorTarget(host, host.osrsClient?.clientPlugins, host.playerPosUni[0], host.playerPosUni[1]);
    for (let i = 0; i < 3; i++) {
        const delta = target[i] - host.skyColor[i];
        host.skyColor[i] = Math.abs(delta) < 1 / 512 ? target[i] : host.skyColor[i] + delta * SKY_BLEND_PER_FRAME;
    }
}
