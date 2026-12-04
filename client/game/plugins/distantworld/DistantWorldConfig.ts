import { ConfigGroup, ConfigItem, ConfigSection } from "@runelite/client/config/ConfigItem";
import { isHandheldDevice } from "../../../common/utils/DeviceUtil";
import { DEFAULT_FOG_HEIGHT_TILES, MAX_FOG_HEIGHT_TILES } from "../ScenePresentation";
import { MAX_DISTANT_SPAWNS } from "./DistantWorldState";
import { FOG_DISTANCE_PRESETS, FOG_RATE_PRESETS, NPC_DENSITY_PRESETS, NPC_DISTANCE_PRESETS, VIEW_DISTANCE_PRESETS,
    type NpcDensity } from "./DistantWorldPresets";

export const MAX_RENDER_DISTANCE = 1024;
const tileRange = { min: VIEW_DISTANCE_PRESETS.Vanilla, max: MAX_RENDER_DISTANCE };
const npcTileRange = { min: NPC_DISTANCE_PRESETS.Vanilla, max: MAX_RENDER_DISTANCE };
const fpsRange = { min: 10, max: 240 };

export const fogModes = { Automatic: "automatic", Custom: "custom", Off: "off" } as const;
export type FogMode = typeof fogModes[keyof typeof fogModes];
export const performanceModes = { Automatic: "automatic", Custom: "custom", Off: "off" } as const;
export type PerformanceMode = typeof performanceModes[keyof typeof performanceModes];

export const scalingOptions = {
    distance: { toggle: "scaleTerrain", floor: "terrainFloor", minimum: VIEW_DISTANCE_PRESETS.Vanilla },
    npcDistance: { toggle: "scaleNpcDistance", floor: "npcDistanceFloor", minimum: 0 },
    npcLimit: { toggle: "scaleNpcCount", floor: "npcCountFloor", minimum: 0 },
} as const;

const items = {
    distance: ConfigItem<number>({ name: "Render distance", description: "Maximum distance for terrain and scenery. The active distance can adjust to performance.",
        range: tileRange, units: "tiles", default: VIEW_DISTANCE_PRESETS.Far, section: "advanced", position: 1 }),
    fogMode: ConfigItem<FogMode>({ name: "Fog mode", enum: fogModes, default: "automatic", section: "fog", position: 1 }),
    fogDistance: ConfigItem<number>({ name: "Fog distance",
        description: "Where fog reaches full density, as a share of the active view distance.",
        enum: FOG_DISTANCE_PRESETS, default: FOG_DISTANCE_PRESETS.Distant, section: "fog", position: 2 }),
    fogRate: ConfigItem<number>({ name: "Fog fade rate",
        description: "How much distance fog takes to fade from clear to full density.",
        enum: FOG_RATE_PRESETS, default: FOG_RATE_PRESETS.Sharp, section: "fog", position: 3 }),
    fogStart: ConfigItem({ name: "Start distance", description: "Distance where custom fog begins.",
        range: { min: 0, max: MAX_RENDER_DISTANCE - 1 }, units: "tiles", default: 192, section: "fog", position: 4 }),
    fogEnd: ConfigItem({ name: "Full density distance", description: "Distance where custom fog fully obscures scenery.",
        range: { min: 1, max: MAX_RENDER_DISTANCE }, units: "tiles", default: 384, section: "fog", position: 5 }),
    fogHeight: ConfigItem({ name: "Fog height", description: "Height above the player's ground. Set to 0 for unlimited height.",
        range: { min: 0, max: MAX_FOG_HEIGHT_TILES }, units: "tiles", default: DEFAULT_FOG_HEIGHT_TILES, section: "fog", position: 6 }),
    npcs: ConfigItem({ name: "Show distant NPC previews", description: "Animate previews of known spawn locations outside the live NPC update range.",
        default: true, section: "npcs", position: 1 }),
    npcDistance: ConfigItem<number>({ name: "NPC render distance", description: "Maximum distance for NPC previews, up to the active terrain distance.",
        range: npcTileRange, units: "tiles", default: NPC_DISTANCE_PRESETS.Farther, section: "advanced", position: 2 }),
    npcDensity: ConfigItem<NpcDensity>({ name: "NPC density", description: "Controls how many nearby copies of the same NPC are shown.",
        enum: NPC_DENSITY_PRESETS, default: "full", section: "npcs", position: 2 }),
    deferredActions: ConfigItem({ name: "Interact on arrival", description: "After walking to a preview, use the selected action if a matching live NPC is available.",
        default: false, section: "npcs", position: 3 }),
    performanceMode: ConfigItem<PerformanceMode>({ name: "Performance mode", enum: performanceModes,
        description: "Automatic scales all three settings. Custom lets you choose what scales. Off keeps your requested values.",
        default: "automatic", section: "performance", position: 1 }),
    targetFps: ConfigItem({ name: "Target FPS", description: "A sustained dip below the target trims NPC previews.",
        range: fpsRange, default: 59, section: "performance", position: 2 }),
    minimumFps: ConfigItem({ name: "Minimum FPS", description: "Below the minimum, reduce NPC previews first, then terrain. Restore settings as FPS recovers.",
        range: fpsRange, default: 31, section: "performance", position: 3 }),
    scaleTerrain: ConfigItem({ name: "Scale terrain distance", default: true, section: "scaling", position: 1 }),
    terrainFloor: ConfigItem<number>({ name: "Terrain distance floor", range: tileRange, units: "tiles", default: VIEW_DISTANCE_PRESETS.Vanilla, section: "scaling", position: 2 }),
    scaleNpcDistance: ConfigItem({ name: "Scale NPC distance", default: true, section: "scaling", position: 3 }),
    npcDistanceFloor: ConfigItem({ name: "NPC distance floor", range: { min: 0, max: MAX_RENDER_DISTANCE },
        units: "tiles", default: 0, section: "scaling", position: 4 }),
    scaleNpcCount: ConfigItem({ name: "Scale NPC density", default: true, section: "scaling", position: 5 }),
    npcCountFloor: ConfigItem({ name: "Preview count floor", description: "Retain at least this many eligible previews from your chosen density when automatic quality lowers it.",
        range: { min: 0, max: MAX_DISTANT_SPAWNS },
        default: 0, section: "scaling", position: 6 }),
    npcLimit: ConfigItem({ name: "Preview count limit", description: "Maximum number of distant NPC previews to draw at once.",
        range: { min: 16, max: MAX_DISTANT_SPAWNS }, default: 256, section: "advanced", position: 3 }),
    memoryBudget: ConfigItem({ name: "Geometry budget", description: "Pause automatic increases to terrain distance at this geometry memory usage.",
        range: { min: 64, max: 2048 }, units: "MiB", default: isHandheldDevice ? 128 : 512, section: "advanced", position: 4 }),
    showRange: ConfigItem({ name: "Outline live NPC range", description: "Draw the boundary where the server sends live NPC updates.",
        default: false, section: "advanced", position: 5 }),
};

export const DistantWorldConfig = {
    ...ConfigGroup("distantworld", items, { sections: {
        fog: ConfigSection({ name: "Fog", position: 2 }),
        npcs: ConfigSection({ name: "Distant NPCs", position: 4 }),
        performance: ConfigSection({ name: "Performance", position: 5, closedByDefault: true }),
        scaling: ConfigSection({ name: "Custom scaling", position: 6, closedByDefault: true }),
        advanced: ConfigSection({ name: "Advanced", position: 7, closedByDefault: true }),
    } }),
    items,
};

export type DistantWorldConfigKey = keyof typeof items;
export type DistantWorldNumberKey = Exclude<{
    [K in DistantWorldConfigKey]: typeof items[K]["default"] extends number ? K : never;
}[DistantWorldConfigKey], "fogDistance" | "fogRate">;

export function clampDistantWorldNumber(key: DistantWorldNumberKey, value: number): number {
    const { range = {}, default: fallback } = items[key];
    return Number.isFinite(value) ? Math.min(range.max ?? Infinity, Math.max(range.min ?? -Infinity, Math.round(value))) : fallback;
}
