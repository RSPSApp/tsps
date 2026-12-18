import { ConfigGroup, ConfigItem } from "../../../../runelite/client/config/ConfigItem";
import type { ConfigManager } from "../../../../runelite/client/config/ConfigManager";

import { hdpsConfigFields as fields, hdpsConfigLayout } from "./HdpsConfigLayout";
import { hdpsConfigAvailability } from "./HdpsConfigAvailability";

const appearances = { OSRS: "osrs", Year2010: "2010" } as const;
export type HdpsAppearance = typeof appearances[keyof typeof appearances];
const externalFogActive = () => hdpsConfigAvailability()?.externalFog === true;
const externalFogReason = "Distant World is setting the scene fog.";
const requiresAssets = {
    disabled: () => hdpsConfigAvailability()?.assets === false,
    disabledReason: "Requires the HDPS asset pack.",
};

export const HDPS_RENDER_DISTANCE_RANGE = { min: 25, max: 160 };

export const HdpsConfig = ConfigGroup("hdps", {
    appearance: ConfigItem<HdpsAppearance>({ ...fields.appearance, ...requiresAssets, default: "2010", enum: appearances,
        enumLabels: { Year2010: "2010" },
        enumOptionUnavailable: name => name === "Year2010" && hdpsConfigAvailability()?.themes.has("2010") === false
            ? "requires updated assets" : undefined }),
    loginScreen: ConfigItem({ ...fields.loginScreen, ...requiresAssets, default: true }),
    itemIcons: ConfigItem({ ...fields.itemIcons, ...requiresAssets, default: true }),
    playerModels: ConfigItem({ ...fields.playerModels, ...requiresAssets, default: true }),
    npcModels: ConfigItem({ ...fields.npcModels, ...requiresAssets, default: true }),
    smoothAnimations: ConfigItem({ ...fields.smoothAnimations, default: true }),
    worldModels: ConfigItem({ ...fields.worldModels, ...requiresAssets, default: true }),
    replacementAnimations: ConfigItem({ ...fields.replacementAnimations, ...requiresAssets, default: true }),
    models: ConfigItem({ name: "HD models", default: true, hidden: true }),
    customRenderDistance: ConfigItem({ ...fields.customRenderDistance, default: true }),
    renderDistance: ConfigItem({ ...fields.renderDistance, default: 64, range: HDPS_RENDER_DISTANCE_RANGE }),
    textures: ConfigItem({ ...fields.textures, ...requiresAssets, default: true }),
    terrain: ConfigItem({ ...fields.terrain, ...requiresAssets, default: true }),
    water: ConfigItem({ ...fields.water, ...requiresAssets, default: true }),
    smoothScenery: ConfigItem({ ...fields.smoothScenery, default: true }),
    lighting: ConfigItem({ ...fields.lighting, default: true }),
    ambient: ConfigItem({ ...fields.ambient, default: 100, range: { min: 0, max: 200 } }),
    diffuse: ConfigItem({ ...fields.diffuse, default: 100, range: { min: 0, max: 200 } }),
    reverseDiffuse: ConfigItem({ ...fields.reverseDiffuse, default: 100, range: { min: 0, max: 100 } }),
    fog: ConfigItem({ ...fields.fog, default: true, disabled: externalFogActive, disabledReason: externalFogReason }),
    fogDensity: ConfigItem({ ...fields.fogDensity, default: 100, range: { min: 0, max: 100 },
        disabled: externalFogActive, disabledReason: externalFogReason }),
    bloom: ConfigItem({ ...fields.bloom, default: true, disabled: () => hdpsConfigAvailability()?.webgpu === false,
        disabledReason: "Bloom requires the WebGPU renderer." }),
    sky: ConfigItem({ ...fields.sky, default: true }),
    skyOverride: ConfigItem({ ...fields.skyOverride, ...requiresAssets, default: false }),
    skyId: ConfigItem({ ...fields.skyId, ...requiresAssets, default: 51, enum: { Sky51: 51, Sky100: 100, Sky115: 115, Sky126: 126 },
        enumLabels: { Sky51: "Blue sky", Sky100: "Sky 100", Sky115: "Sky 115", Sky126: "Sky 126" } }),
    skyForceDark: ConfigItem({ ...fields.skyForceDark, ...requiresAssets, default: false }),
}, hdpsConfigLayout);

export function migrateHdpsInterfaceChoice(manager: Pick<ConfigManager, "getConfiguration" | "setConfiguration" | "unsetConfiguration">): void {
    const group = HdpsConfig.group;
    const saved = manager.getConfiguration(group, "appearance");
    const legacy = manager.getConfiguration(group, "interfaceTheme");
    const active = manager.getConfiguration(group, "activeUiTheme");
    if (saved !== undefined && saved !== "OSRS" && saved !== "Year2010") {
        const use2010 = saved === "2010" || ["Off", "off", "Year2009", "2009"].includes(saved) ||
            (["Custom", "custom"].includes(saved) && active !== "OSRS" && active !== "osrs");
        manager.setConfiguration(group, "appearance", use2010 ? "Year2010" : "OSRS");
    } else if (saved === undefined && legacy === "true") {
        manager.setConfiguration(group, "appearance", "Year2010");
    }
    if (legacy !== undefined) manager.unsetConfiguration(group, "interfaceTheme");
    if (active !== undefined) manager.unsetConfiguration(group, "activeUiTheme");
}

export function migrateHdpsModelChoices(manager: Pick<ConfigManager, "getConfiguration" | "setConfiguration">): void {
    const legacy = manager.getConfiguration(HdpsConfig.group, "models");
    if (legacy === undefined) return;
    for (const key of ["npcModels", "playerModels", "worldModels", "itemIcons"]) {
        if (manager.getConfiguration(HdpsConfig.group, key) === undefined) manager.setConfiguration(HdpsConfig.group, key, legacy);
    }
}

export interface HdpsOptions {
    sky?: boolean;
    skyOverride?: boolean;
    skyId?: number;
    skyForceDark?: boolean;
    water?: boolean;
    lighting: boolean;
    fog: boolean;
    ambient: number;
    diffuse: number;
    reverseDiffuse: number;
    fogDensity: number;
    bloom: boolean;
    smoothAnimations: boolean;
    smoothScenery: boolean;
}

export function percent(value: number, maximum: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(maximum, value)) / 100 : 0;
}
