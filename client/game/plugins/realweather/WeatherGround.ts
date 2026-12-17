import { isKnownWaterTextureId } from "../../../common/world/WaterTextureIds";
import { actorTouchesSnow } from "../../../render/ActorVisibility";
import type { NpcGroundContact } from "../../../render/npc/NpcGroundContact";
import { OBJECT_TOP_RESOLUTION, WEATHER_FULL_SHELTER, WEATHER_SHELTER_RESOLUTION,
    type WeatherObjectTopData } from "../../../render/loader/WeatherObjectTopData";
import { Scene } from "../../../rs/scene/Scene";
import type { NpcEcs } from "../../ecs/NpcEcs";
import type { PlayerEcs } from "../../ecs/PlayerEcs";
import { TILE_FLAG_BRIDGE, TILE_FLAG_UNDER_ROOF } from "../../scene/TileRenderFlags";
import { resolveHdEnvironment } from "../hd/HdEnvironment";
import { HdGroundMaterial, hdGroundMaterial } from "../hd/HdGroundMaterials";
import { isOutdoorEnvironment, isRoofedTile, resolveWeatherArea, weatherPreviewPrecipitation,
    type AtmosphereFrame, type ShelterMap, type WeatherAreaHost } from "./WeatherAtmosphere";
import { climateAt, regionAllowsWeather, sourceWeatherPosition, type WeatherLocationHost } from "./WeatherClimate";
import { climateEligibility, WeatherClimateMask } from "./WeatherClimateMask";
import type { WeatherOptions } from "./WeatherConfig";
import { DEPOSIT_ALL, DEPOSIT_SAND, DEPOSIT_SNOW, WeatherGroundHistory, type GroundWeatherPeriod } from "./WeatherGroundHistory";
import { WeatherShelterField } from "./WeatherShelterField";

export const WEATHER_GROUND_SIZE = 96;
export const WEATHER_GROUND_PLANES = Scene.MAX_LEVELS;
export const WEATHER_DEPOSITION_LAYER = WEATHER_GROUND_SIZE * WEATHER_GROUND_PLANES;
export const WEATHER_SHELTER_MASK_LAYER = WEATHER_DEPOSITION_LAYER + WEATHER_GROUND_SIZE;
export const WEATHER_GROUND_HEIGHT = WEATHER_SHELTER_MASK_LAYER + WEATHER_GROUND_SIZE;
export const WEATHER_SURFACE_RESOLUTION = 4;
export const WEATHER_SURFACE_SIZE = WEATHER_GROUND_SIZE * WEATHER_SURFACE_RESOLUTION;
export const WEATHER_TRACK_RESOLUTION = 8;
export const WEATHER_TRACK_SIZE = WEATHER_GROUND_SIZE * WEATHER_TRACK_RESOLUTION;
export const WEATHER_TRACK_CHANNELS = 2;
export const WEATHER_OBJECT_SIZE = WEATHER_GROUND_SIZE * OBJECT_TOP_RESOLUTION;
export const WEATHER_INVALID_GROUND_HEIGHT = 16_384;
export const WEATHER_MAX_SNOW_DEPTH = 2;
export const WEATHER_LAND_COVERAGE = 128;

const MAX_TRACKED_SQUARES = 48;
const MAX_TRACK_PIXELS_PER_SQUARE = 12_288;
const REBUILD_INTERVAL_MS = 225;
const ATLAS_GRID = 8;
const ATLAS_RECENTER_DISTANCE = 12;
const ACTOR_INTERVAL_MS = 24;
const MAX_TRACK_ACTORS = 72;
const TRACK_RADIUS = 30;
const STEP_LENGTH = 0.47;
const FIRST_STEP_DISTANCE = 0.14;
const STEP_RADIUS = 0.43;
const DEEP_STEP_RADIUS = 0.57;
const SNOWFALL_RATE = 0.0145;
const THUNDERSNOW_DEPTH = 1.5;
const MAX_BANK_HEIGHT = 0.18;
const SAND_SETTLE_DISTANCE = 1.75;
const SAND_RADIUS = SAND_SETTLE_DISTANCE * WEATHER_SURFACE_RESOLUTION;
const MAX_OBJECT_DISTANCE = SAND_RADIUS ** 2;
const HEIGHT_UNITS = -Scene.UNITS_TILE_HEIGHT_BASIS / 128;
const TRACK_TEXELS_PER_TILE = WEATHER_TRACK_RESOLUTION ** 2;
const SURFACE_TEXELS_PER_TILE = WEATHER_SURFACE_RESOLUTION ** 2;
const TRACKS_PER_SURFACE = WEATHER_TRACK_RESOLUTION / WEATHER_SURFACE_RESOLUTION;
const MIN_COVERAGE = 1 / 255;
const MIN_WALKABLE_SNOW = 0.055;
const MAX_PLANE = 3;
const PLANE_COUNT = MAX_PLANE + 1;
const DEPOSITION_DATA_OFFSET = WEATHER_DEPOSITION_LAYER * WEATHER_GROUND_SIZE * 4;
const SHELTER_MASK_OFFSET = WEATHER_SHELTER_MASK_LAYER * WEATHER_GROUND_SIZE * 4;
const GROUND_PLANE_MASK = (1 << WEATHER_GROUND_PLANES) - 1;
const UNKNOWN_DEPOSITION = 255;
const NO_PERIODS: readonly GroundWeatherPeriod[] = [];

interface GroundProfile {
    readonly wet: number;
    readonly gloss: number;
    readonly snow: number;
    readonly drying: number;
}

const GRASS: GroundProfile = { wet: 0.68, gloss: 0.08, snow: 1, drying: 0.85 };
const SOIL: GroundProfile = { wet: 0.86, gloss: 0.13, snow: 1, drying: 0.74 };
const GRAVEL: GroundProfile = { ...SOIL, snow: 0.89 };
const SAND: GroundProfile = { wet: 0.64, gloss: 0.05, snow: 0.71, drying: 1.27 };
const ROUGH_STONE: GroundProfile = { wet: 0.91, gloss: 0.62, snow: 0.85, drying: 1 };
const PAVED_STONE: GroundProfile = { ...ROUGH_STONE, snow: 0.78 };
const POLISHED_STONE: GroundProfile = { wet: 1, gloss: 1, snow: 0.82, drying: 0.8 };
const WOOD: GroundProfile = { wet: 0.85, gloss: 0.43, snow: 0.86, drying: 1.15 };
const NATIVE_SNOW: GroundProfile = { wet: 0.42, gloss: 0.12, snow: 1, drying: 0.9 };

function groundProfile(material: HdGroundMaterial): GroundProfile {
    switch (material) {
        case HdGroundMaterial.GRASS: return GRASS;
        case HdGroundMaterial.DIRT: return SOIL;
        case HdGroundMaterial.GRAVEL: return GRAVEL;
        case HdGroundMaterial.SAND: return SAND;
        case HdGroundMaterial.WOOD: return WOOD;
        case HdGroundMaterial.STONE:
        case HdGroundMaterial.CONCRETE:
        case HdGroundMaterial.BRICK:
        case HdGroundMaterial.BRICK_BROWN:
        case HdGroundMaterial.SAND_BRICK: return PAVED_STONE;
        case HdGroundMaterial.MARBLE:
        case HdGroundMaterial.TILES:
        case HdGroundMaterial.WORN_TILES:
        case HdGroundMaterial.COBBLE:
        case HdGroundMaterial.PAVING: return POLISHED_STONE;
        case HdGroundMaterial.SNOW: return NATIVE_SNOW;
        default: return HdGroundMaterial[material] === "SNOW_DRIFT" ? NATIVE_SNOW : ROUGH_STONE;
    }
}

interface GroundMap extends ShelterMap {
    id: number;
    borderSize: number;
    heightMapSize: number;
    heightMapData: Int16Array;
    getLocalTileSpan(): number;
    tileOverlays?: Int16Array[][];
    weatherObjectTops?: WeatherObjectTopData;
}

interface ObjectSource {
    readonly data: WeatherObjectTopData;
    readonly x: number;
    readonly z: number;
}

interface GroundHost extends WeatherAreaHost {
    playerPosUni: ArrayLike<number>;
    frameSnowActors?: { players: ReadonlySet<number>; npcs: ReadonlyMap<number, NpcGroundContact> } | null;
    getPlayerRawPlane?(): number;
    osrsClient: NonNullable<WeatherAreaHost["osrsClient"]> & {
        loaderFactory?: {
            getOverlayTypeLoader(): { load(id: number): { textureId: number } | undefined };
        };
        clientPlugins?: {
            realWeather?(): (Pick<WeatherOptions, "previewWeather" | "weather" | "reducedEffects"> &
                Partial<Pick<WeatherOptions, "regionalLogic">>) | undefined;
            playerElevation?(serverId: number): number;
        };
        playerEcs?: Pick<PlayerEcs, "getAllActiveIndices" | "getServerIdForIndex" | "getWorldViewId"
            | "getIsHidden" | "getX" | "getY" | "getLevel">;
        npcEcs?: Pick<NpcEcs, "getServerId" | "getNpcTypeId" | "getWorldViewId"
            | "getWorldX" | "getWorldY" | "getLevel">;
    };
    mapManager: { worldEntityMapIds: ReadonlySet<number>; visibleMaps: readonly GroundMap[] };
}

interface GroundRegion {
    x: number;
    z: number;
    span: number;
    sand: Float32Array;
    objectSnow: Float32Array;
    eligibility: Uint8Array;
    wet: Float32Array;
    snow: Float32Array;
    sampledAt: Float64Array;
    settlementAt: Float64Array;
    tracks: Map<number, number>;
    trackCountByTile: Uint16Array;
}

interface SnowTransfer {
    region: GroundRegion;
    cell: number;
    before: number;
    weight: number;
}

interface TrackUpload {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface ActorSteps {
    x: number;
    z: number;
    plane: number;
    now: number;
    epoch: number;
    untilStep: number;
    step: number;
    seed: number;
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const byte = (amount: number) => Math.round(clamp(amount) * 255);
const snowByte = (depth: number) => byte(depth / WEATHER_MAX_SNOW_DEPTH);

function smooth(amount: number): number {
    const t = clamp(amount);
    return t * t * (3 - 2 * t);
}

// The scenery distance field stores bounded, squared distances.
const snowRefillExposure = new Float64Array(MAX_OBJECT_DISTANCE + 1);
const sandExposure = new Float64Array(MAX_OBJECT_DISTANCE + 1);
for (let squared = 0; squared <= MAX_OBJECT_DISTANCE; squared++) {
    const distance = Math.sqrt(squared) / WEATHER_SURFACE_RESOLUTION;
    const shelter = 1 - smooth(distance / 1.35);
    snowRefillExposure[squared] = 0.30 + 1.25 * shelter * shelter;
    sandExposure[squared] = 1 - smooth(distance / SAND_SETTLE_DISTANCE);
}

function snowDepthFor(kind: WeatherOptions["previewWeather"]): number {
    if (kind === "Blizzard") return WEATHER_MAX_SNOW_DEPTH;
    if (kind === "Thundersnow") return THUNDERSNOW_DEPTH;
    return 1;
}

function snowSampleForTrack(column: number, row: number): number {
    return Math.floor(row / TRACKS_PER_SURFACE) * WEATHER_SURFACE_RESOLUTION + Math.floor(column / TRACKS_PER_SURFACE);
}

function addPrecipitation(retained: number, capacity: number, fall: number): number {
    return retained + Math.max(0, capacity - retained) * fall;
}

function settlePrecipitationPeriod(old: number, capacity: number, fallRate: number, lossRate: number,
    retain: number, seconds: number): number {
    const retained = old * retain;
    if (fallRate === 0 || retained >= capacity) return retained;
    if (seconds <= 1) return addPrecipitation(retained, capacity, -Math.expm1(-fallRate * seconds));
    // During catch-up, drying or melting acts on earlier precipitation in the same period.
    const time = old > capacity ? seconds - Math.log(old / capacity) / lossRate : seconds;
    const rate = fallRate + lossRate;
    const initial = Math.min(old, capacity);
    return initial + (capacity * fallRate / rate - initial) * -Math.expm1(-rate * time);
}

function weatherScope(x: number, z: number): string {
    return `${Math.floor(x / 512)}:${Math.floor(z / 512)}`;
}

export function weatherGroundRunoff(weather: AtmosphereFrame): number {
    const heavyRain = weather.kind === "Storm" || weather.kind === "Thunderstorm" || weather.kind === "Hurricane";
    return weather.surface && heavyRain ? weather.rain : 0;
}

/** Rounded falloff with zero slope at both the centre and the edge. */
function snowPressure(square: number): number {
    return square < 1 ? (1 - square) ** 2 * (1 + 2 * square) : 0;
}

function stepNoise(seed: number, step: number): number {
    const hash = Math.imul(seed ^ Math.imul(step + 1, 0x9e3779b9), 0x85ebca6b);
    return ((hash ^ (hash >>> 15)) >>> 0) / 0x100000000;
}

function groundRegion(x: number, z: number, span: number): GroundRegion {
    const tileCount = span ** 2;
    return {
        x, z, span,
        sand: new Float32Array(tileCount),
        objectSnow: new Float32Array(tileCount),
        eligibility: new Uint8Array(tileCount).fill(UNKNOWN_DEPOSITION),
        wet: new Float32Array(tileCount),
        snow: new Float32Array(tileCount * SURFACE_TEXELS_PER_TILE),
        sampledAt: new Float64Array(tileCount).fill(-Infinity),
        settlementAt: new Float64Array(tileCount).fill(-Infinity),
        tracks: new Map(),
        trackCountByTile: new Uint16Array(tileCount),
    };
}

/** Material and height data published together after a full pass over the visible regions. */
class GroundAtlas {
    /** Height corners for each source plane, deposition, then roof footprints. */
    readonly data = new Float32Array(WEATHER_GROUND_SIZE * WEATHER_GROUND_HEIGHT * 4).fill(WEATHER_INVALID_GROUND_HEIGHT);
    /** UNORM wetness, snow depth, gloss and land coverage (sand occupies the upper half of alpha). */
    readonly coverage = new Uint8Array(WEATHER_SURFACE_SIZE ** 2 * 4);
    objectSand = 0;
    sandActive = false;
    activeSnow = false;
    activeDeepSnow = false;
    hasWeather = false;
    readonly tileRegions: (GroundRegion | undefined)[] = new Array(WEATHER_GROUND_SIZE ** 2);
    readonly tileIndices = new Uint32Array(WEATHER_GROUND_SIZE ** 2);
    readonly tilePlanes = new Uint8Array(WEATHER_GROUND_SIZE ** 2);
}

/** Weather on exposed terrain, with local accumulation and tracks that survive map streaming. */
export class WeatherGround {
    private readonly walls = new Uint16Array(WEATHER_GROUND_SIZE ** 2 * WEATHER_GROUND_PLANES);
    /** Retained fraction and fresh snowfall on bare ground, shared with footprints. */
    private readonly snowRetention = new Float32Array(WEATHER_GROUND_SIZE ** 2);
    private readonly snowRefill = new Float32Array(WEATHER_GROUND_SIZE ** 2 * SURFACE_TEXELS_PER_TILE);
    private atlas = new GroundAtlas();
    private spare?: GroundAtlas;
    private build?: Generator<number, void>;
    private readonly tracksBeforeStep = new Map<GroundRegion, Map<number, number>>();
    private lastFrame = -Infinity;

    get data() { return this.atlas.data; }
    get coverage() { return this.atlas.coverage; }
    get objectSand() { return this.atlas.objectSand; }
    get sandActive() { return this.atlas.sandActive; }

    readonly shelter = new WeatherShelterField(WEATHER_GROUND_SIZE, WEATHER_GROUND_PLANES);
    readonly climate = new WeatherClimateMask();
    /** Higher-resolution UNORM channels for removed and banked snow. */
    readonly trackMask = new Uint8Array(WEATHER_TRACK_SIZE ** 2 * WEATHER_TRACK_CHANNELS);
    trackRevision = 0;
    trackUpload: TrackUpload = { x: 0, y: 0, width: 0, height: 0 };
    /** Y, horizontal slopes and signed exposure confidence for static scenery. */
    readonly objectTops = new Float32Array(WEATHER_OBJECT_SIZE ** 2 * 4);
    objectSnow = 0;
    objectWetness = 0;
    objectTopsActive = false;
    objectRevision = 0;
    originX = 0;
    originZ = 0;
    private lastBuild = -Infinity;
    private regionalLogic = true;
    private climatePlane = -1;
    private instanceTemplates: WeatherLocationHost["instanceTemplateChunks"];
    private instanceRegionX?: number;
    private instanceRegionY?: number;
    private lastActorSample = -Infinity;
    private readonly dirtyTrackTiles = new Set<number>();
    private readonly paintedTrackTiles = new Set<number>();
    private readonly regions = new Map<string, GroundRegion>();
    private readonly history = new WeatherGroundHistory(REBUILD_INTERVAL_MS * 3);
    private readonly objectDistance = new Uint8Array(WEATHER_SURFACE_SIZE ** 2).fill(MAX_OBJECT_DISTANCE);
    private readonly horizontalDistance = new Uint8Array(WEATHER_SURFACE_SIZE ** 2);
    private readonly tileObjectDistance = new Uint8Array(WEATHER_GROUND_SIZE ** 2).fill(MAX_OBJECT_DISTANCE);
    private groundDistanceRevision = -1;
    private readonly waterOverlays = new Map<number, boolean>();
    private readonly steps = new Map<string, ActorSteps>();
    private objectSources: ObjectSource[] = [];
    private actorEpoch = 0;

    get active(): boolean {
        return this.atlas.hasWeather;
    }

    hasSandHistory(now: number): boolean {
        return this.atlas.sandActive || this.history.hasSand(now);
    }

    update(renderer: GroundHost, weather: AtmosphereFrame, now: number): boolean {
        const playerX = renderer.playerPosUni[0], playerZ = renderer.playerPosUni[1];
        if (!Number.isFinite(playerX + playerZ)) return false;
        const halfSize = WEATHER_GROUND_SIZE / 2;
        // Keep the physical atlas in place while the player stays inside its centre.
        // Crossing a snap line should not rebuild scenery or upload its texture twice.
        const keepOrigin = Number.isFinite(this.lastBuild) &&
            Math.max(Math.abs(playerX - this.originX - halfSize), Math.abs(playerZ - this.originZ - halfSize)) <= ATLAS_RECENTER_DISTANCE;
        const originX = keepOrigin ? this.originX : Math.round(playerX / ATLAS_GRID) * ATLAS_GRID - halfSize;
        const originZ = keepOrigin ? this.originZ : Math.round(playerZ / ATLAS_GRID) * ATLAS_GRID - halfSize;
        const recentered = originX !== this.originX || originZ !== this.originZ;
        const settings = renderer.osrsClient.clientPlugins?.realWeather?.();
        const regionalLogic = settings?.regionalLogic !== false;
        const changedRegionalLogic = regionalLogic !== this.regionalLogic;
        const plane = renderer.getPlayerRawPlane?.() ?? 0;
        const templates = renderer.instanceActive ? renderer.instanceTemplateChunks : null;
        const changedClimateSource = this.instanceTemplates !== templates || (renderer.instanceActive &&
            (this.climatePlane !== plane || this.instanceRegionX !== renderer.instanceRegionX ||
                this.instanceRegionY !== renderer.instanceRegionY));
        const rebuild = recentered || changedRegionalLogic || changedClimateSource || now - this.lastBuild >= REBUILD_INTERVAL_MS;
        const wasActive = this.atlas.hasWeather;
        const rain = weather.surface ? weather.rain : 0;
        const dust = weather.surface && weather.kind === "Sandstorm" ? weather.dust : 0;
        // Ordinary frames advance the same weather observation a few map rows at a time.
        // A recenter or a long gap needs a complete atlas immediately.
        const frameMs = now - this.lastFrame;
        const synchronous = recentered || changedClimateSource || changedRegionalLogic || frameMs >= REBUILD_INTERVAL_MS;
        this.lastFrame = now;
        let published = false;
        if (this.build && synchronous) {
            // Settled regions already carry per-tile timestamps. Catch the rest up from their
            // own observations on the new pass, without finishing an atlas we cannot display.
            const current = this.atlas;
            this.atlas = this.spare!;
            this.refreshTrackTiles(this.regions.values(), this.lastBuild);
            this.atlas = current;
            this.build = undefined;
            this.tracksBeforeStep.clear();
        } else if (this.build) {
            published = this.advanceBuild(frameMs);
        }
        if (!this.build && rebuild) {
            const elapsed = Number.isFinite(this.lastBuild) ? Math.max(0, (now - this.lastBuild) / 1000) : REBUILD_INTERVAL_MS / 1000;
            const scope = renderer.instanceActive ? "instance" : weatherScope(playerX, playerZ);
            const preview = settings?.previewWeather ?? "Automatic";
            const manual = preview !== "Automatic";
            let previewBlocked = false;
            if (manual && regionalLogic) {
                const [sourceX, sourceZ] = sourceWeatherPosition(renderer, playerX, playerZ, plane);
                previewBlocked = !regionAllowsWeather(climateAt("", sourceX, sourceZ).name, preview);
            }
            const unseenPreview = manual && settings?.weather && (!weather.surface || previewBlocked)
                ? weatherPreviewPrecipitation(preview) : undefined;
            const strength = settings?.reducedEffects ? 0.45 : 1;
            const snowfall = weather.surface &&
                weatherPreviewPrecipitation(weather.kind).snow > 0 ? weather.snow : 0;
            const snow = Math.max(snowfall, (unseenPreview?.snow ?? 0) * strength);
            const snowDepth = Math.max(snowDepthFor(preview), snowDepthFor(weather.kind));
            const temperature = unseenPreview?.snow ? Math.min(-1, weather.temperature) : weather.temperature;
            this.history.observe(scope, manual, {
                rain: unseenPreview && !weather.surface ? unseenPreview.rain * strength : rain,
                snow,
                dust: unseenPreview && preview === "Sandstorm" ? (unseenPreview.dust ?? 0) * strength : dust,
                snowDepth,
                temperature,
                regionalLogic,
            }, now, weather.groundForecastEnd, settings?.weather);
            if (changedClimateSource) {
                this.instanceTemplates = templates;
                this.climatePlane = plane;
                this.instanceRegionX = renderer.instanceRegionX;
                this.instanceRegionY = renderer.instanceRegionY;
                for (const state of this.regions.values()) state.eligibility.fill(UNKNOWN_DEPOSITION);
            }
            this.regionalLogic = regionalLogic;
            this.originX = originX;
            this.originZ = originZ;
            this.lastBuild = now;
            const objectMelt = (0.0015 + Math.max(0, temperature) * 0.004 + rain * 0.075) * elapsed;
            const observed = Math.min(elapsed, REBUILD_INTERVAL_MS * 3 / 1000);
            this.objectSnow = addPrecipitation(this.objectSnow * Math.exp(-objectMelt), 0.94 * snowDepth,
                1 - Math.exp(-snow * observed * SNOWFALL_RATE / snowDepth));
            this.objectWetness *= Math.exp(-(0.015 + Math.max(0, weather.temperature) * 0.0011) * elapsed);
            this.objectWetness += (0.91 - this.objectWetness) * (1 - Math.exp(-rain * observed * 0.37));
            const objectsHaveWeather = Math.max(this.objectSnow, this.objectWetness) >= MIN_COVERAGE;
            if (!wasActive && !objectsHaveWeather && !this.history.hasPrecipitation(now) && this.regions.size === 0) return false;

            this.climate.update(renderer, originX, originZ, WEATHER_GROUND_SIZE, regionalLogic, plane);
            this.rebuildObjectTops(renderer, recentered);
            if (this.groundDistanceRevision !== this.objectRevision && (this.history.hasSolidPrecipitation(now) || this.atlas.sandActive)) {
                this.rebuildObjectDistance();
            }
            this.build = this.buildAtlas(renderer, { ...weather }, now, scope, objectsHaveWeather);
            if (!published || synchronous) published = this.advanceBuild(synchronous ? Infinity : frameMs);
        }

        const trackActors = this.atlas.activeSnow && renderer.frameSnowActors !== null;
        if (trackActors && now - this.lastActorSample >= ACTOR_INTERVAL_MS) {
            this.lastActorSample = now;
            this.trackActors(renderer, now, playerX, playerZ);
        } else if (!trackActors) {
            this.steps.clear();
        }
        if (this.dirtyTrackTiles.size) this.publishTracks();
        return published && (this.atlas.hasWeather || wasActive);
    }

    /** A complete atlas stays available to both renderers and to footsteps between slices. */
    private advanceBuild(frameMs: number): boolean {
        const current = this.atlas;
        this.atlas = this.spare ?? new GroundAtlas();
        this.spare = current;
        const deadline = performance.now() + 2;
        // At lower refresh rates process proportionately more cells per frame, so a busy
        // renderer still observes continuous snowfall instead of recording a gap in history.
        const minimumCells = WEATHER_GROUND_SIZE ** 2 * frameMs / REBUILD_INTERVAL_MS;
        let cells = 0;
        do {
            const slice = this.build!.next();
            if (slice.done) {
                this.build = undefined;
                this.tracksBeforeStep.clear();
                return true;
            }
            cells += slice.value;
        } while (cells < minimumCells || performance.now() < deadline);
        this.spare = this.atlas;
        this.atlas = current;
        return false;
    }

    private *buildAtlas(
        renderer: GroundHost, weather: AtmosphereFrame, now: number, scope: string, objectsHaveWeather: boolean,
    ): Generator<number, void> {
        const atlas = this.atlas;
        atlas.data.fill(WEATHER_INVALID_GROUND_HEIGHT, 0, DEPOSITION_DATA_OFFSET);
        atlas.data.fill(0, DEPOSITION_DATA_OFFSET);
        this.walls.fill(0);
        atlas.coverage.fill(0);
        atlas.tileRegions.fill(undefined);
        atlas.hasWeather = atlas.activeSnow = atlas.activeDeepSnow = atlas.sandActive = false;
        atlas.objectSand = 0;
        const visible = yield* this.rebuild(renderer, weather, now, scope);
        this.shelter.update({ data: atlas.data, walls: this.walls, deposits: DEPOSITION_DATA_OFFSET,
            roofs: SHELTER_MASK_OFFSET, originX: this.originX, originZ: this.originZ });
        atlas.sandActive ||= this.objectTopsActive && atlas.objectSand >= MIN_COVERAGE;
        this.refreshTrackTiles(visible, now);
        atlas.hasWeather ||= this.objectTopsActive && objectsHaveWeather;
    }

    private rebuildObjectTops(renderer: GroundHost, recentered: boolean): void {
        const { worldEntityMapIds, visibleMaps } = renderer.mapManager;
        const scale = OBJECT_TOP_RESOLUTION, extent = WEATHER_OBJECT_SIZE;
        const inputs = visibleMaps.flatMap(map => {
            const data = map.weatherObjectTops;
            if (!data || (!data.cells.length && !data.sceneryEdges?.length) || worldEntityMapIds.has(map.id)) return [];
            const x = Math.round((map.getRenderBaseWorldX() - this.originX) * scale);
            const z = Math.round((map.getRenderBaseWorldY() - this.originZ) * scale);
            if (x >= extent || z >= extent || x + data.width <= 0 || z + data.width <= 0) return [];
            return [{ data, x, z }];
        });
        if (!recentered && inputs.length === this.objectSources.length &&
            inputs.every(({ data, x, z }, i) => {
                const source = this.objectSources[i];
                return source.data === data && source.x === x && source.z === z;
            })) return;
        this.objectSources = inputs;
        this.objectTops.fill(0);
        this.objectRevision++;
        this.objectTopsActive = false;
        for (const { data, x, z } of inputs) {
            const { cells, samples, width } = data;
            for (let i = 0; i < cells.length; i++) {
                const cell = cells[i];
                const col = x + cell % width, row = z + Math.floor(cell / width);
                if (col < 0 || col >= extent || row < 0 || row >= extent) continue;
                const dst = (row * extent + col) * 4, src = i * 4;
                if (this.objectTops[dst + 3] !== 0 && this.objectTops[dst] < samples[src]) continue;
                this.objectTops[dst] = samples[src];
                this.objectTops[dst + 1] = samples[src + 1];
                this.objectTops[dst + 2] = samples[src + 2];
                this.objectTops[dst + 3] = samples[src + 3];
                this.objectTopsActive = true;
            }
        }
    }

    private rebuildObjectDistance(): void {
        const extent = WEATHER_SURFACE_SIZE;
        const scale = WEATHER_SURFACE_RESOLUTION;
        const resolutions = OBJECT_TOP_RESOLUTION / WEATHER_SURFACE_RESOLUTION;
        const distance = this.objectDistance;
        const horizontal = this.horizontalDistance;
        const tileDistance = this.tileObjectDistance;
        this.groundDistanceRevision = this.objectRevision;
        distance.fill(MAX_OBJECT_DISTANCE);
        tileDistance.fill(MAX_OBJECT_DISTANCE);
        if (this.objectSources.length === 0) return;

        // Seed the distance field with the projected edges of solid scenery. Ignore water columns.
        horizontal.fill(MAX_OBJECT_DISTANCE);
        for (const { data, x, z } of this.objectSources) {
            for (const cell of data.sceneryEdges ?? []) {
                const column = x + cell % data.width, row = z + Math.floor(cell / data.width);
                if (column >= 0 && column < WEATHER_OBJECT_SIZE && row >= 0 && row < WEATHER_OBJECT_SIZE) {
                    horizontal[Math.floor(row / resolutions) * extent + Math.floor(column / resolutions)] = 0;
                }
            }
        }
        // Only the winning column can seed the field when multiple squares overlap.
        if (this.objectTopsActive) {
            const tops = this.objectTops;
            for (let z = 0; z < WEATHER_OBJECT_SIZE; z++) {
                const topRow = z * WEATHER_OBJECT_SIZE * 4;
                const row = Math.floor(z / resolutions) * extent;
                for (let x = 0; x < WEATHER_OBJECT_SIZE; x++) {
                    if (tops[topRow + x * 4 + 3] >= 0.20) horizontal[row + Math.floor(x / resolutions)] = 0;
                }
            }
        }
        for (let z = 0; z < extent; z++) {
            const row = z * extent;
            let steps = SAND_RADIUS;
            for (let x = 0; x < extent; x++) {
                steps = horizontal[row + x] === 0 ? 0 : Math.min(steps + 1, SAND_RADIUS);
                horizontal[row + x] = steps ** 2;
            }
            steps = SAND_RADIUS;
            for (let x = extent - 1; x >= 0; x--) {
                steps = horizontal[row + x] === 0 ? 0 : Math.min(steps + 1, SAND_RADIUS);
                horizontal[row + x] = Math.min(horizontal[row + x], steps ** 2);
            }
        }
        // Each row contributes its horizontal distance plus a squared vertical distance.
        // Keep only rows that can be closest, with the point where each takes over.
        const rows = new Uint16Array(extent);
        const starts = new Float64Array(extent);
        for (let x = 0; x < extent; x++) {
            let last = -1;
            for (let z = 0; z < extent; z++) {
                const value = horizontal[z * extent + x];
                if (value >= MAX_OBJECT_DISTANCE) continue;
                let start = -Infinity;
                while (last >= 0) {
                    const previous = rows[last];
                    start = (value + z ** 2 - horizontal[previous * extent + x] - previous ** 2) / (2 * (z - previous));
                    if (start > starts[last]) break;
                    last--;
                }
                rows[++last] = z;
                starts[last] = last === 0 ? -Infinity : start;
            }
            if (last < 0) continue;
            let active = 0;
            for (let z = 0; z < extent; z++) {
                while (active < last && starts[active + 1] < z) active++;
                const other = rows[active];
                const squared = horizontal[other * extent + x] + (z - other) ** 2;
                if (squared < MAX_OBJECT_DISTANCE) {
                    distance[z * extent + x] = squared;
                    const tile = Math.floor(z / scale) * WEATHER_GROUND_SIZE + Math.floor(x / scale);
                    tileDistance[tile] = Math.min(tileDistance[tile], squared);
                }
            }
        }
    }

    private *rebuild(renderer: GroundHost, weather: AtmosphereFrame, now: number, playerScope: string): Generator<number, GroundRegion[]> {
        const { worldEntityMapIds, visibleMaps } = renderer.mapManager;
        const cameraPlane = renderer.getPlayerRawPlane?.() ?? 0;
        const visible: GroundRegion[] = [];
        const maps = visibleMaps.filter(map => !worldEntityMapIds.has(map.id) && map.heightMapData?.length);
        const playerX = renderer.playerPosUni[0], playerZ = renderer.playerPosUni[1];
        for (const map of maps) {
            const offsetX = Math.floor(map.getRenderBaseWorldX()) - this.originX;
            const offsetZ = Math.floor(map.getRenderBaseWorldY()) - this.originZ;
            const span = map.getLocalTileSpan();
            const startX = Math.max(0, -offsetX), endX = Math.min(span, WEATHER_GROUND_SIZE - offsetX);
            const startZ = Math.max(0, -offsetZ), endZ = Math.min(span, WEATHER_GROUND_SIZE - offsetZ);
            if (startX >= endX || startZ >= endZ) continue;

            const worldX = offsetX + this.originX, worldZ = offsetZ + this.originZ;
            const playerMap = playerX >= worldX && playerX < worldX + span && playerZ >= worldZ && playerZ < worldZ + span;
            const centerX = worldX + span * 0.5, centerZ = worldZ + span * 0.5;
            const scope = renderer.instanceActive ? playerScope : weatherScope(centerX, centerZ);
            const environment = resolveHdEnvironment(centerX, centerZ).name;
            const outdoor = playerMap || renderer.instanceActive ? weather.surface : isOutdoorEnvironment(
                environment, centerZ, resolveWeatherArea(renderer, centerX, centerZ, cameraPlane),
            );
            if (!outdoor) continue;
            const periodsByEligibility = Array.from({ length: DEPOSIT_ALL + 1 }, () => new Map<number, GroundWeatherPeriod[]>());
            const weatherSince = (since: number, eligibility: number) => {
                const periodsByTime = periodsByEligibility[eligibility];
                let periods = periodsByTime.get(since);
                if (!periods) {
                    periods = this.history.periods(scope, since, now, weather, eligibility);
                    periodsByTime.set(since, periods);
                }
                return periods;
            };
            const key = `${worldX}:${worldZ}:${span}`;
            const region = this.regions.get(key);
            if (!region && !weatherSince(-Infinity, DEPOSIT_ALL).some(({ rain, snow, dust }) =>
                Math.max(rain, snow, dust) >= 0.001)) continue;
            const state = region ?? groundRegion(worldX, worldZ, span);
            this.regions.delete(key);
            this.regions.set(key, state);
            visible.push(state);
            for (let z = startZ; z < endZ; z++) {
                for (let x = startX; x < endX; x++) {
                    const tile = (z + offsetZ) * WEATHER_GROUND_SIZE + x + offsetX;
                    if (this.atlas.tileRegions[tile]) continue;
                    const localIndex = z * span + x;
                    let eligibility = state.eligibility[localIndex];
                    if (eligibility === UNKNOWN_DEPOSITION) {
                        const [sourceX, sourceZ] = sourceWeatherPosition(renderer, worldX + x, worldZ + z, this.climatePlane);
                        eligibility = climateEligibility(sourceX, sourceZ);
                        state.eligibility[localIndex] = eligibility;
                    }
                    const allowed = this.regionalLogic ? eligibility : DEPOSIT_ALL;
                    this.settleScenery(state, tile, localIndex, now, weatherSince(state.settlementAt[localIndex], eligibility), allowed);
                    const exposed = this.writeTerrain(renderer, map, tile, localIndex, x, z);
                    const flags = this.atlas.data[DEPOSITION_DATA_OFFSET + tile * 4 + 2];
                    const eaves = ((flags >> 2) & GROUND_PLANE_MASK) & ~(flags >> (2 + WEATHER_GROUND_PLANES));
                    const settling = exposed | eaves;
                    if (settling === 0) continue;
                    // All exposed planes draw buildup. Tracks belong to the active world plane.
                    const plane = (settling & (1 << cameraPlane)) !== 0 ? cameraPlane : 31 - Math.clz32(settling);
                    this.atlas.data[DEPOSITION_DATA_OFFSET + tile * 4 + 3] = exposed | (plane << WEATHER_GROUND_PLANES);
                    const overlay = map.tileOverlays?.[plane]?.[x + map.borderSize]?.[z + map.borderSize] ?? 0;
                    const profile = groundProfile(this.material(map, plane, x, z, overlay));
                    this.settleTile(map, state, tile, localIndex, plane, x, z, profile,
                        now, weatherSince(state.sampledAt[localIndex], eligibility), (allowed & DEPOSIT_SNOW) !== 0,
                        weather.wind, weather.windDirection);
                }
                yield endX - startX;
            }
        }
        while (this.regions.size > MAX_TRACKED_SQUARES) this.regions.delete(this.regions.keys().next().value!);
        return visible;
    }

    private settleScenery(region: GroundRegion, tile: number, local: number, now: number,
        periods: readonly GroundWeatherPeriod[], allowed: number): void {
        const snowAllowed = (allowed & DEPOSIT_SNOW) !== 0;
        const sandAllowed = (allowed & DEPOSIT_SAND) !== 0;
        let snow = snowAllowed ? region.objectSnow[local] : 0;
        let sand = sandAllowed ? region.sand[local] : 0;
        for (const period of periods) {
            if (snowAllowed) {
                snow = settlePrecipitationPeriod(snow, 0.94 * period.snowDepth, period.snow * SNOWFALL_RATE / period.snowDepth,
                    period.meltRate, period.retain, period.seconds);
            }
            if (sandAllowed) sand = sand * period.sandRetain + period.sandFall;
        }
        region.objectSnow[local] = snow;
        region.sand[local] = sand;
        region.settlementAt[local] = now;
        const i = DEPOSITION_DATA_OFFSET + tile * 4;
        this.atlas.data[i] = snow;
        this.atlas.data[i + 1] = sand;
        this.atlas.data[i + 2] = allowed;
        this.atlas.objectSand = Math.max(this.atlas.objectSand, sand);
        this.atlas.hasWeather ||= this.objectTopsActive && Math.max(snow, sand) >= MIN_COVERAGE;
    }

    private material(map: GroundMap, plane: number, x: number, z: number, overlay: number): HdGroundMaterial {
        const assigned = map.getGroundMaterial?.(plane, x, z) ?? HdGroundMaterial.NONE;
        if (assigned !== HdGroundMaterial.NONE) return assigned;
        if (overlay > 0) {
            const fallback = hdGroundMaterial(overlay, true, 0);
            return fallback === HdGroundMaterial.NONE ? HdGroundMaterial.ROCK : fallback;
        }
        // Ground-plane height and scene depth still identify untextured soil on tiles
        // without an HD recipe.
        return plane === 0 ? HdGroundMaterial.DIRT : HdGroundMaterial.NONE;
    }

    private writeTerrain(renderer: GroundHost, map: GroundMap, tile: number, local: number, x: number, z: number): number {
        const tops = map.weatherObjectTops;
        const surfaces = tops?.terrainSurfacePlanes?.[local];
        const tilesPerPlane = map.getLocalTileSpan() ** 2;
        const physicalRoofs = tops?.terrainRoofCoverage;
        const sceneryRoofs = tops?.sceneryRoofCoverage;
        const hasRoofGeometry = physicalRoofs !== undefined && sceneryRoofs !== undefined;
        const partial = tops?.terrainPartialPlanes?.[local] ?? 0;
        const nonBlocking = surfaces === undefined ? partial : partial | ~surfaces;
        let upperRoof = 0, sheltered = 0, exposed = 0, indoors = 0;
        for (let plane = MAX_PLANE; plane >= 0; plane--) {
            const index = plane * tilesPerPlane + local;
            if (plane < MAX_PLANE) upperRoof |= physicalRoofs?.[index + tilesPerPlane] ?? 0;
            this.walls[tile * 4 + plane] = tops?.terrainWallCoverage?.[index] ?? 0;
            const bit = 1 << plane;
            if (surfaces !== undefined && (surfaces & bit) === 0) continue;
            const overlay = map.tileOverlays?.[plane]?.[x + map.borderSize]?.[z + map.borderSize] ?? 0;
            const material = this.material(map, plane, x, z, overlay);
            if ((material === HdGroundMaterial.NONE && surfaces === undefined) || material === HdGroundMaterial.CARPET) continue;
            if (this.isWater(renderer, overlay) && !tops?.terrainWaterTiles[index]) continue;
            const flag = map.getTileRenderFlag?.(plane, x, z)
                ?? map.tileRenderFlags?.[plane]?.[x + map.borderSize]?.[z + map.borderSize] ?? 0;
            const flagged = hasRoofGeometry ? (flag & TILE_FLAG_UNDER_ROOF) !== 0 : isRoofedTile(map, x, z, plane, nonBlocking);
            // Roof visibility can also flag an open platform. With geometry loaded,
            // the flag only corroborates a ceiling. Raised decks shade the floor as eaves.
            const ceiling = upperRoof | (sceneryRoofs?.[index] ?? 0);
            const overhang = tops?.sceneryOverhangCoverage?.[index] ?? 0;
            const fallback = !hasRoofGeometry && flagged && (ceiling | overhang) === 0 ? WEATHER_FULL_SHELTER : 0;
            const cover = ceiling | overhang | fallback;
            this.writeHeights(map, tile, plane, x, z);
            // A partial storey can be entirely in the footprint of another partial storey.
            const footprint = physicalRoofs?.[index] || WEATHER_FULL_SHELTER;
            if ((footprint & ~cover) !== 0) exposed |= bit;
            if (cover === 0) continue;
            this.atlas.data[SHELTER_MASK_OFFSET + tile * 4 + plane] = cover;
            sheltered |= bit;
            // Partial projections include eaves and exposed corners even on a tile
            // flagged for roof visibility. Let walls and outdoor access split them.
            if (flagged && (ceiling | fallback) === WEATHER_FULL_SHELTER) indoors |= bit;
        }
        // The two deposit permission bits are followed by covered and indoor plane masks.
        this.atlas.data[DEPOSITION_DATA_OFFSET + tile * 4 + 2] += (sheltered | (indoors << WEATHER_GROUND_PLANES)) << 2;
        return exposed;
    }

    private writeHeights(map: GroundMap, tile: number, plane: number, x: number, z: number): void {
        const { heightMapData: heights, heightMapSize: size, borderSize: border } = map;
        const ix = x + border, iz = z + border;
        const left = plane * size ** 2 + iz * size + ix;
        const right = ix < size - 1 ? left + 1 : left;
        const down = iz < size - 1 ? size : 0;
        const i = (tile + plane * WEATHER_GROUND_SIZE ** 2) * 4;
        this.atlas.data[i] = heights[left] * HEIGHT_UNITS;
        this.atlas.data[i + 1] = heights[right] * HEIGHT_UNITS;
        this.atlas.data[i + 2] = heights[left + down] * HEIGHT_UNITS;
        this.atlas.data[i + 3] = heights[right + down] * HEIGHT_UNITS;
    }

    private settleTile(
        map: GroundMap, region: GroundRegion, tile: number, local: number, plane: number, x: number, z: number,
        profile: GroundProfile, now: number, periods: readonly GroundWeatherPeriod[], snowAllowed: boolean,
        wind: number, windDirection: readonly [number, number],
    ): void {
        const { heightMapData: heights, heightMapSize: size, borderSize: border } = map;
        const ix = x + border, iz = z + border;
        const layer = plane * size ** 2;
        const left = layer + iz * size + ix;
        const right = ix < size - 1 ? left + 1 : left;
        const down = iz < size - 1 ? size : 0;
        const a = heights[left] * HEIGHT_UNITS, b = heights[right] * HEIGHT_UNITS;
        const c = heights[left + down] * HEIGHT_UNITS, d = heights[right + down] * HEIGHT_UNITS;
        if (!Number.isFinite(a + b + c + d)) return;

        const dx = (b + d - a - c) * 0.5;
        const dz = (c + d - a - b) * 0.5;
        const slope = Math.hypot(dx, dz);
        const windSlope = clamp((dx * windDirection[0] + dz * windDirection[1]) * 0.2, -0.25, 0.25);
        const ridge = (a + b + c + d) * 0.25;
        const below = layer + Math.max(0, iz - 1) * size;
        const above = layer + Math.min(size - 1, iz + 2) * size;
        const nearX = Math.max(0, ix - 1), farX = Math.min(size - 1, ix + 2);
        const ring = (heights[below + nearX] + heights[below + farX]
            + heights[above + nearX] + heights[above + farX]) * HEIGHT_UNITS * 0.25;
        const basin = clamp((ridge - ring) * 0.28, -0.12, 0.22);

        region.sampledAt[local] = now;
        const snowCapacity = profile.snow * clamp((0.46 + 0.54 / (1 + slope * slope * 0.65))
            * (0.97 + basin + windSlope * wind), 0.24, 1);
        const fineX = (tile % WEATHER_GROUND_SIZE) * WEATHER_SURFACE_RESOLUTION;
        const fineZ = Math.floor(tile / WEATHER_GROUND_SIZE) * WEATHER_SURFACE_RESOLUTION;
        const baseFallRate = SNOWFALL_RATE * (1 + basin * 0.35);
        const sand = region.sand[local] >= MIN_COVERAGE && this.tileObjectDistance[tile] < MAX_OBJECT_DISTANCE ? region.sand[local] : 0;
        const tracked = region.trackCountByTile[local] > 0;
        let melting = 0, maximumSnow = 0, retain = 1;
        const runoff = Math.min(1, slope) * profile.gloss;
        const wetCapacity = profile.wet * (1 - runoff * 0.4);
        let wetness = region.wet[local], meltWetness = 0;
        for (const weather of periods) {
            retain *= weather.retain;
            const dryingRate = weather.dryRate * profile.drying * (1 + runoff);
            const drying = Math.exp(-weather.seconds * dryingRate);
            wetness = weather.seconds <= 1
                ? addPrecipitation(wetness * drying, wetCapacity, weather.rainFall)
                : settlePrecipitationPeriod(wetness, wetCapacity, weather.rainRate, dryingRate, drying, weather.seconds);
            meltWetness *= drying;
            meltWetness += (1 - weather.retain) * 0.45 / SURFACE_TEXELS_PER_TILE;
        }

        // A wall can cut across this tile. Sample the collection rate at each point independently.
        const xDrift = dx * 0.16 / WEATHER_SURFACE_RESOLUTION;
        const zDrift = dz * 0.16 / WEATHER_SURFACE_RESOLUTION;
        const startDrift = 1 - (xDrift + zDrift) * (WEATHER_SURFACE_RESOLUTION - 1) * 0.5;
        const localSnow = local * SURFACE_TEXELS_PER_TILE;
        const localRefill = tile * SURFACE_TEXELS_PER_TILE;
        const snowPeriods = snowAllowed ? periods : NO_PERIODS;
        // Flat, unobstructed samples with the same starting depth have identical histories.
        const uniformExposure = xDrift === 0 && zDrift === 0 && this.tileObjectDistance[tile] === MAX_OBJECT_DISTANCE;
        // During a normal observation, identical exposure gives exactly the same fall fraction
        // even when adjacent samples have different slopes, capacities or starting depths.
        const short = snowPeriods.length === 1 && snowPeriods[0].seconds <= 1 ? snowPeriods[0] : undefined;
        const stepRate = short ? baseFallRate * short.snow / short.snowDepth : 0;
        let lastExposure = -1, stepFall = 0;
        let lastDepth = -1, lastSettled = 0, lastRefill = 0;
        for (let row = 0; row < WEATHER_SURFACE_RESOLUTION; row++) {
            let drift = startDrift + zDrift * row;
            const start = (fineZ + row) * WEATHER_SURFACE_SIZE + fineX;
            for (let column = 0; column < WEATHER_SURFACE_RESOLUTION; column++) {
                const sample = start + column;
                const index = row * WEATHER_SURFACE_RESOLUTION + column;
                const distance = this.objectDistance[sample];
                let settled = snowAllowed ? region.snow[localSnow + index] : 0, refill = 0;
                melting += settled * meltWetness;
                if (uniformExposure && settled === lastDepth) {
                    settled = lastSettled;
                    refill = lastRefill;
                } else {
                    lastDepth = settled;
                    // The first snow holds at obstructions. Fresh snow grips the powder already in open areas.
                    const baseCapacity = snowCapacity * clamp(drift, 0.68, 1.22);
                    const refillExposure = snowRefillExposure[distance];
                    if (short) {
                        const capacity = baseCapacity * short.snowDepth;
                        const grip = smooth((settled / capacity - 0.08) / 0.23);
                        const exposure = Math.max(refillExposure, 0.30 + 0.70 * grip);
                        if (exposure !== lastExposure) {
                            lastExposure = exposure;
                            stepFall = -Math.expm1(-stepRate * exposure * short.seconds);
                        }
                        settled = addPrecipitation(settled * short.retain, capacity, stepFall);
                        if (tracked) refill = capacity * (exposure === refillExposure ? stepFall :
                            -Math.expm1(-stepRate * refillExposure * short.seconds));
                    } else {
                        for (const weather of snowPeriods) {
                            const capacity = baseCapacity * weather.snowDepth;
                            const fallRate = baseFallRate * weather.snow / weather.snowDepth;
                            let grip = smooth((settled / capacity - 0.08) / 0.23);
                            if (fallRate > 0 && weather.seconds > 1 && grip < 1 && refillExposure < 1) {
                                const middle = settlePrecipitationPeriod(settled, capacity, fallRate * Math.max(refillExposure, 0.30 + 0.70 * grip),
                                    weather.meltRate, Math.sqrt(weather.retain), weather.seconds * 0.5);
                                grip = smooth((middle / capacity - 0.08) / 0.23);
                            }
                            const exposure = Math.max(refillExposure, 0.30 + 0.70 * grip);
                            settled = settlePrecipitationPeriod(settled, capacity, fallRate * exposure, weather.meltRate, weather.retain, weather.seconds);
                            if (tracked) {
                                refill = refill * weather.retain +
                                    settlePrecipitationPeriod(0, capacity, fallRate * refillExposure, weather.meltRate, weather.retain, weather.seconds);
                            }
                        }
                    }
                    lastSettled = settled;
                    lastRefill = refill;
                }
                region.snow[localSnow + index] = settled;
                this.snowRefill[localRefill + index] = refill;
                maximumSnow = Math.max(maximumSnow, settled);
                this.atlas.coverage[sample * 4 + 1] = snowByte(settled);
                const grains = Math.round(sand * sandExposure[distance] * (255 - WEATHER_LAND_COVERAGE));
                this.atlas.sandActive ||= grains > 0;
                this.atlas.coverage[sample * 4 + 3] = WEATHER_LAND_COVERAGE + grains;
                drift += xDrift;
            }
        }

        const wetted = clamp(wetness + melting);
        region.wet[local] = wetted;

        this.atlas.tileRegions[tile] = region;
        this.atlas.tileIndices[tile] = local;
        this.snowRetention[tile] = snowAllowed ? retain : 0;
        if (wetted < MIN_COVERAGE && maximumSnow < MIN_COVERAGE && sand === 0) return;

        this.atlas.hasWeather = true;
        this.atlas.activeSnow ||= maximumSnow >= MIN_WALKABLE_SNOW;
        this.atlas.activeDeepSnow ||= maximumSnow >= 0.90;
        const bridge = (map.getTileRenderFlag?.(1, x, z) ?? 0) & TILE_FLAG_BRIDGE;
        this.atlas.tilePlanes[tile] = (1 << plane) | (bridge && plane > 0 ? 1 << (plane - 1) : 0);

        const wet = byte(wetted), gloss = byte(profile.gloss * (1 - 0.6 * runoff));
        for (let row = 0; row < WEATHER_SURFACE_RESOLUTION; row++) {
            const start = (fineZ + row) * WEATHER_SURFACE_SIZE + fineX;
            for (let column = 0; column < WEATHER_SURFACE_RESOLUTION; column++) {
                const cell = (start + column) * 4;
                this.atlas.coverage[cell] = wet;
                this.atlas.coverage[cell + 2] = gloss;
            }
        }
    }

    private trackActors(renderer: GroundHost, now: number, centerX: number, centerZ: number): void {
        const { playerEcs: players, npcEcs: npcs } = renderer.osrsClient;
        const submitted = renderer.frameSnowActors;
        const cameraPlane = submitted ? renderer.getPlayerRawPlane?.() : undefined;
        this.actorEpoch++;
        let count = 0;
        const record = (key: string, x: number, z: number, plane: number, contact?: NpcGroundContact) => {
            if (count >= MAX_TRACK_ACTORS || !Number.isFinite(x + z) || plane < 0 || plane > MAX_PLANE ||
                (cameraPlane !== undefined && plane !== cameraPlane) ||
                (x - centerX) ** 2 + (z - centerZ) ** 2 > TRACK_RADIUS ** 2) return;
            count++;
            this.trackActor(key, x, z, plane, now, contact);
        };
        if (players) {
            for (const id of submitted?.players ?? players.getAllActiveIndices()) {
                if (players.getWorldViewId(id) >= 0 || players.getIsHidden(id)) continue;
                const serverId = players.getServerIdForIndex(id);
                if (!actorTouchesSnow(0, renderer.osrsClient.clientPlugins?.playerElevation?.(serverId ?? -1) ?? 0)) continue;
                record(`player:${id}:${serverId}`, players.getX(id) / 128,
                    players.getY(id) / 128, players.getLevel(id));
            }
        }
        if (npcs && submitted) {
            for (const [id, contact] of submitted.npcs) {
                if (npcs.getWorldViewId(id) >= 0) continue;
                record(`npc:${id}:${npcs.getServerId(id)}:${npcs.getNpcTypeId(id)}`, npcs.getWorldX(id) / 128,
                    npcs.getWorldY(id) / 128, npcs.getLevel(id), contact);
            }
        }
        for (const [key, steps] of this.steps) {
            if (steps.epoch !== this.actorEpoch) this.steps.delete(key);
        }
    }

    private trackActor(key: string, x: number, z: number, plane: number, now: number,
        contact?: NpcGroundContact): void {
        // Use a compact impression for low or long-bodied models. The track texture
        // resolves a small animal's impression, but not its individual toes.
        const sole = !contact || (contact.height >= 115 && contact.height >= 1.8 * contact.length);
        const size = contact
            ? clamp(Math.max(contact.height / 195, Math.sqrt(contact.width / 120)), 0.55, 1.55)
            : 1;
        const stride = Math.max(0.75, size);
        const prior = this.steps.get(key);
        const dt = prior ? (now - prior.now) / 1000 : 0;
        const dx = prior ? x - prior.x : 0, dz = prior ? z - prior.z : 0;
        const distance = Math.hypot(dx, dz);
        if (!prior || prior.plane !== plane || dt <= 0 || dt > 0.45 || distance > Math.max(0.32, dt * 11)) {
            let seed = 0;
            for (let i = 0; i < key.length; i++) seed = Math.imul(seed, 31) + key.charCodeAt(i);
            this.steps.set(key, { x, z, plane, now, epoch: this.actorEpoch,
                untilStep: FIRST_STEP_DISTANCE * stride, step: 0, seed });
            return;
        }
        if (distance > 0) {
            const ux = dx / distance, uz = dz / distance;
            while (prior.untilStep <= distance) {
                const step = prior.step++;
                const variation = stepNoise(prior.seed, step);
                const side = sole ? (step % 2 === 0 ? -1 : 1) * (0.10 + 0.034 * variation) : (variation - 0.5) * 0.16;
                this.stamp(prior.x + ux * prior.untilStep - uz * side * size,
                    prior.z + uz * prior.untilStep + ux * side * size, ux, uz, side, variation, plane, size, sole);
                prior.untilStep += (STEP_LENGTH + (variation - 0.5) * 0.13) * stride;
            }
            prior.untilStep -= distance;
        }
        prior.x = x;
        prior.z = z;
        prior.now = now;
        prior.epoch = this.actorEpoch;
    }

    private stamp(x: number, z: number, ux: number, uz: number, footSide: number,
        variation: number, plane: number, size: number, humanSole: boolean): void {
        const scale = WEATHER_TRACK_RESOLUTION;
        const cx = x - this.originX, cz = z - this.originZ;
        const radius = (this.atlas.activeDeepSnow ? DEEP_STEP_RADIUS : STEP_RADIUS) * size;
        const firstColumn = Math.max(0, Math.floor((cx - radius) * scale));
        const lastColumn = Math.min(WEATHER_TRACK_SIZE - 1, Math.floor((cx + radius) * scale));
        const firstRow = Math.max(0, Math.floor((cz - radius) * scale));
        const lastRow = Math.min(WEATHER_TRACK_SIZE - 1, Math.floor((cz + radius) * scale));
        const trough: SnowTransfer[] = [], deposits: SnowTransfer[] = [];
        let removed = 0, depositRoom = 0;
        const toeAngle = humanSole ? footSide * (0.9 + variation) : 0;
        const length = humanSole ? 0.22 + variation * 0.048 : 0.22 + variation * 0.025;
        const width = humanSole ? 0.13 + variation * 0.030 : 0.20 + variation * 0.025;
        const weightScale = Math.min(1, size ** 1.35);
        const radiusSquared = (radius / size) ** 2;
        for (let row = firstRow; row <= lastRow; row++) {
            for (let column = firstColumn; column <= lastColumn; column++) {
                const dx = (column + 0.5) / scale - cx, dz = (row + 0.5) / scale - cz;
                const along = (dx * ux + dz * uz) / size, side = (dz * ux - dx * uz) / size;
                if (along * along + side * side >= radiusSquared) continue;
                const tile = Math.floor(row / scale) * WEATHER_GROUND_SIZE + Math.floor(column / scale);
                const region = this.atlas.tileRegions[tile];
                if (!region || (this.atlas.tilePlanes[tile] & (1 << plane)) === 0) continue;
                const floor = this.atlas.data[DEPOSITION_DATA_OFFSET + tile * 4 + 3] >> WEATHER_GROUND_PLANES;
                if (this.trackUnderRoof(tile, floor, column, row) || this.trackOverWater(tile, floor, column, row)) continue;
                const local = this.atlas.tileIndices[tile];
                const localColumn = column % scale, localRow = row % scale;
                const sample = snowSampleForTrack(localColumn, localRow);
                const snow = region.snow[local * SURFACE_TEXELS_PER_TILE + sample];
                if (snow < MIN_WALKABLE_SNOW) continue;
                const powderDepth = smooth((snow - MIN_WALKABLE_SNOW) / 0.25);
                const deep = clamp((snow - 0.90) / 0.63);
                if (deep === 0 && along * along + side * side >= STEP_RADIUS ** 2) continue;
                const pixel = localRow * scale + localColumn;
                const cell = (local * TRACK_TEXELS_PER_TILE + pixel) * PLANE_COUNT + plane;
                const before = region.tracks.get(cell) ?? 0;
                const lengthwise = along + side * toeAngle;
                const crosswise = side - along * toeAngle;
                const sole = (lengthwise / length) ** 2 + (crosswise / (width + 0.028 * deep)) ** 2;
                // In deep powder the foot starts pushing snow back before the sole lands.
                const drag = ((lengthwise + 0.16) / 0.32) ** 2 + (crosswise / 0.13) ** 2;
                const pressure = weightScale * (snowPressure(sole) * (0.38 + 0.18 * variation + deep * 0.13)
                    + snowPressure(drag) * deep * (humanSole ? 0.38 : 0.26));
                if (pressure > 0.025) {
                    const weight = before + snow * pressure * powderDepth;
                    if (weight <= 0) continue;
                    trough.push({ region, cell, before, weight });
                    removed += weight;
                } else if (before >= 0) {
                    // Most loose powder falls beside the toe and outer edge of the impression.
                    const powder = humanSole
                        ? ((along - 0.08 - variation * 0.08) / 0.29) ** 2 +
                            ((side - footSide * (1.35 + variation)) / 0.22) ** 2
                        : (along / 0.33) ** 2 + (side / 0.32) ** 2;
                    const weight = snowPressure(powder) * (MAX_BANK_HEIGHT + 0.16 * deep - before);
                    if (weight <= 0) continue;
                    deposits.push({ region, cell, before, weight });
                    depositRoom += weight;
                }
            }
        }
        const mass = Math.min(removed, depositRoom);
        if (mass <= MIN_COVERAGE) return;
        this.transferSnow(trough, -mass / removed);
        this.transferSnow(deposits, mass / depositRoom);
    }

    private trackUnderRoof(tile: number, plane: number, column: number, row: number): boolean {
        const roof = this.shelter.hard[tile * 4 + plane];
        if (roof === 0) return false;
        const scale = WEATHER_SHELTER_RESOLUTION / WEATHER_TRACK_RESOLUTION;
        const x = Math.floor(((column % WEATHER_TRACK_RESOLUTION) + 0.5) * scale);
        const z = Math.floor(((row % WEATHER_TRACK_RESOLUTION) + 0.5) * scale);
        return (roof & (1 << (z * WEATHER_SHELTER_RESOLUTION + x))) !== 0;
    }

    private trackOverWater(tile: number, plane: number, column: number, row: number): boolean {
        if (!this.objectTopsActive) return false;
        const scale = WEATHER_TRACK_RESOLUTION;
        const x = Math.floor((column + 0.5) * OBJECT_TOP_RESOLUTION / scale);
        const z = Math.floor((row + 0.5) * OBJECT_TOP_RESOLUTION / scale);
        const sample = (z * WEATHER_OBJECT_SIZE + x) * 4;
        if (this.objectTops[sample + 3] >= 0) return false;
        const i = (tile + plane * WEATHER_GROUND_SIZE ** 2) * 4;
        const fx = (column % scale + 0.5) / scale, fz = (row % scale + 0.5) / scale;
        const a = this.atlas.data[i], b = this.atlas.data[i + 1], c = this.atlas.data[i + 2], d = this.atlas.data[i + 3];
        const near = a + (b - a) * fx, far = c + (d - c) * fx;
        return Math.abs(this.objectTops[sample] - (near + (far - near) * fz)) < 0.30;
    }

    private transferSnow(samples: readonly SnowTransfer[], scale: number): void {
        const cellsPerTile = PLANE_COUNT * TRACK_TEXELS_PER_TILE;
        for (const { region, cell, before, weight } of samples) {
            if (this.build) {
                let prior = this.tracksBeforeStep.get(region);
                if (!prior) this.tracksBeforeStep.set(region, prior = new Map());
                if (!prior.has(cell)) prior.set(cell, before);
            }
            const local = Math.floor(cell / cellsPerTile);
            if (!region.tracks.delete(cell)) region.trackCountByTile[local]++;
            region.tracks.set(cell, before + weight * scale);
            this.markTrackTile(region, local);
            if (region.tracks.size > MAX_TRACK_PIXELS_PER_SQUARE) {
                const evicted = region.tracks.keys().next().value!;
                region.tracks.delete(evicted);
                const evictedTile = Math.floor(evicted / cellsPerTile);
                region.trackCountByTile[evictedTile]--;
                this.markTrackTile(region, evictedTile);
            }
        }
    }

    private markTrackTile(region: GroundRegion, local: number): void {
        const x = region.x - this.originX + local % region.span;
        const z = region.z - this.originZ + Math.floor(local / region.span);
        if (x >= 0 && x < WEATHER_GROUND_SIZE && z >= 0 && z < WEATHER_GROUND_SIZE) {
            this.dirtyTrackTiles.add(z * WEATHER_GROUND_SIZE + x);
        }
    }

    private refreshTrackTiles(visible: Iterable<GroundRegion>, now: number): void {
        for (const tile of this.paintedTrackTiles) this.dirtyTrackTiles.add(tile);
        for (const region of visible) {
            for (const [cell, depth] of region.tracks) {
                const local = Math.floor(cell / (PLANE_COUNT * TRACK_TEXELS_PER_TILE));
                if (region.sampledAt[local] !== now) continue;
                const x = region.x - this.originX + local % region.span;
                const z = region.z - this.originZ + Math.floor(local / region.span);
                if (x < 0 || x >= WEATHER_GROUND_SIZE || z < 0 || z >= WEATHER_GROUND_SIZE) continue;
                const tile = z * WEATHER_GROUND_SIZE + x;
                if (this.atlas.tileRegions[tile] !== region) continue;
                const pixel = Math.floor(cell / PLANE_COUNT) % TRACK_TEXELS_PER_TILE;
                const sample = snowSampleForTrack(pixel % WEATHER_TRACK_RESOLUTION, Math.floor(pixel / WEATHER_TRACK_RESOLUTION));
                // Powder fills the depression independently of the snow around it.
                // Steps stamped after this observation do not refill retroactively.
                const prior = this.tracksBeforeStep.get(region)?.get(cell) ?? depth;
                const remaining = Math.max(0, Math.abs(prior) * this.snowRetention[tile]
                    - this.snowRefill[tile * SURFACE_TEXELS_PER_TILE + sample]);
                const updated = depth - prior + Math.sign(prior) * remaining;
                if (snowByte(Math.abs(updated)) === 0) {
                    region.tracks.delete(cell);
                    region.trackCountByTile[local]--;
                } else {
                    region.tracks.set(cell, updated);
                    if (this.atlas.activeSnow) this.dirtyTrackTiles.add(tile);
                }
            }
        }
    }

    private publishTracks(): void {
        const scale = WEATHER_TRACK_RESOLUTION;
        let minX = WEATHER_TRACK_SIZE, minZ = WEATHER_TRACK_SIZE, maxX = -1, maxZ = -1;
        for (const tile of this.dirtyTrackTiles) {
            const region = this.atlas.activeSnow ? this.atlas.tileRegions[tile] : undefined;
            const local = this.atlas.tileIndices[tile];
            const planes = this.atlas.tilePlanes[tile];
            const floor = this.atlas.data[DEPOSITION_DATA_OFFSET + tile * 4 + 3] >> WEATHER_GROUND_PLANES;
            const localSnow = local * SURFACE_TEXELS_PER_TILE;
            const startX = (tile % WEATHER_GROUND_SIZE) * scale;
            const startZ = Math.floor(tile / WEATHER_GROUND_SIZE) * scale;
            let painted = false;
            for (let row = 0; row < scale; row++) {
                const z = startZ + row;
                for (let column = 0; column < scale; column++) {
                    const x = startX + column;
                    let displacement = 0;
                    const sample = snowSampleForTrack(column, row);
                    if (region && region.snow[localSnow + sample] >= MIN_WALKABLE_SNOW &&
                        !this.trackUnderRoof(tile, floor, x, z) && !this.trackOverWater(tile, floor, x, z)) {
                        const cell = (local * TRACK_TEXELS_PER_TILE + row * scale + column) * PLANE_COUNT;
                        for (let plane = 0; plane < PLANE_COUNT; plane++) {
                            if ((planes & (1 << plane)) === 0) continue;
                            const depth = region.tracks.get(cell + plane) ?? 0;
                            if (Math.abs(depth) > Math.abs(displacement)) displacement = depth;
                        }
                    }
                    const removed = snowByte(-displacement), banked = snowByte(displacement);
                    painted ||= removed > 0 || banked > 0;
                    const index = (z * WEATHER_TRACK_SIZE + x) * WEATHER_TRACK_CHANNELS;
                    if (this.trackMask[index] === removed && this.trackMask[index + 1] === banked) continue;
                    this.trackMask[index] = removed;
                    this.trackMask[index + 1] = banked;
                    minX = Math.min(minX, x);
                    minZ = Math.min(minZ, z);
                    maxX = Math.max(maxX, x);
                    maxZ = Math.max(maxZ, z);
                }
            }
            if (painted) this.paintedTrackTiles.add(tile);
            else this.paintedTrackTiles.delete(tile);
        }
        this.dirtyTrackTiles.clear();
        if (maxX < 0) return;
        this.trackUpload = { x: minX, y: minZ, width: maxX - minX + 1, height: maxZ - minZ + 1 };
        this.trackRevision++;
    }

    private isWater(renderer: GroundHost, overlay: number): boolean {
        if (overlay < 1) return false;
        const cached = this.waterOverlays.get(overlay);
        if (cached !== undefined) return cached;
        const floor = renderer.osrsClient.loaderFactory?.getOverlayTypeLoader().load(overlay - 1);
        const water = floor !== undefined && isKnownWaterTextureId(floor.textureId);
        this.waterOverlays.set(overlay, water);
        return water;
    }

    reset(): void {
        this.build = undefined;
        this.spare = undefined;
        this.tracksBeforeStep.clear();
        this.lastFrame = -Infinity;
        this.regions.clear();
        this.history.clear();
        this.waterOverlays.clear();
        this.steps.clear();
        this.objectSources = [];
        this.objectTops.fill(0);
        this.objectSnow = 0;
        this.objectWetness = 0;
        this.atlas.objectSand = 0;
        this.objectTopsActive = false;
        this.objectDistance.fill(MAX_OBJECT_DISTANCE);
        this.tileObjectDistance.fill(MAX_OBJECT_DISTANCE);
        this.objectRevision++;
        this.atlas.tileRegions.fill(undefined);
        this.lastBuild = -Infinity;
        this.lastActorSample = -Infinity;
        this.atlas.activeSnow = false;
        this.atlas.activeDeepSnow = false;
        this.atlas.sandActive = false;
        // Leave hasWeather set until update() reports the cleared textures.
    }
}
