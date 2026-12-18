import type { ConfigGroupOptions, ConfigItemDef } from "../../../../runelite/client/config/ConfigItem";
import { subscribeHdpsConfigAvailability } from "./HdpsConfigAvailability";

export const hdpsConfigLayout = {
    assetsApplyLive: true,
    resetOnAssetImport: true,
    subscribeView: subscribeHdpsConfigAvailability,
    sections: {
        interface: { name: "Interface", position: 0, closedByDefault: true },
        models: { name: "Models & motion", position: 1, closedByDefault: true },
        world: { name: "World detail", position: 2, closedByDefault: true },
        lighting: { name: "Lighting & haze", position: 3, closedByDefault: true },
        sky: { name: "Skies", position: 4, closedByDefault: true },
    },
} satisfies ConfigGroupOptions;

export const hdpsConfigFields = {
    appearance: { section: "interface", position: 0, name: "Appearance", description: "Style the game interface with OSRS or 2010 artwork." },
    loginScreen: { section: "interface", position: 1, name: "HDPS login screen", description: "Use the scroll menu and live backgrounds." },
    itemIcons: { section: "interface", position: 2, name: "HDPS item visuals", description: "Use HDPS inventory icons and ground items." },
    playerModels: { section: "models", position: 0, name: "HDPS player models", description: "Replace player bodies, gear and chatheads." },
    npcModels: { section: "models", position: 1, name: "HDPS NPC models", description: "Replace NPC bodies and chatheads." },
    smoothAnimations: { section: "models", position: 2, name: "Smooth animations", description: "Smooth motion with HDPS or OSRS models." },
    worldModels: { section: "models", position: 3, name: "HDPS world", description: "Replace scenery and ground surfaces." },
    replacementAnimations: { section: "models", position: 4, name: "HDPS animation sets", description: "Use compatible animation and rig replacements." },
    customRenderDistance: { section: "world", position: 0, name: "Custom render distance",
        description: "Set a distance for HDPS when Distant World is inactive." },
    renderDistance: { section: "world", position: 1, name: "Render distance", units: "tiles",
        visibleWhen: { property: "customRenderDistance", value: true } },
    textures: { section: "world", position: 2, name: "HDPS textures", description: "Enable imported textures and the models that use them." },
    terrain: { section: "world", position: 3, name: "HDPS terrain", description: "Use imported ground colors, textures and scales.", requires: ["worldModels", "textures"] },
    water: { section: "world", position: 4, name: "Water effects", description: "Render waves, waterfalls and underwater effects.", requires: ["worldModels", "textures"] },
    smoothScenery: { section: "world", position: 5, name: "Smooth scenery", description: "Smooth the motion of animated scenery." },
    lighting: { section: "lighting", position: 0, name: "HDPS lighting", description: "Use the region’s ambient light and sunlight." },
    ambient: { section: "lighting", position: 1, name: "Ambient light", description: undefined, units: "%", requires: ["lighting"] },
    diffuse: { section: "lighting", position: 2, name: "Sunlight", description: undefined, units: "%", requires: ["lighting"] },
    reverseDiffuse: { section: "lighting", position: 3, name: "Back-face shade", description: undefined, units: "%", requires: ["lighting"] },
    fog: { section: "lighting", position: 4, name: "Distance haze", description: "Use the region’s haze color and density." },
    fogDensity: { section: "lighting", position: 5, name: "Haze density", description: undefined, units: "%", requires: ["fog"] },
    bloom: { section: "lighting", position: 6, name: "Bloom", description: "Add a glow around bright areas." },
    sky: { section: "sky", position: 0, name: "HDPS skies", description: "Draw the sky assigned to each region." },
    skyOverride: { section: "sky", position: 1, name: "Custom sky", description: "Choose a different sky where the region allows it.", requires: ["sky"] },
    skyId: { section: "sky", position: 2, name: "Sky preset", description: undefined, requires: ["sky", "skyOverride"] },
    skyForceDark: { section: "sky", position: 3, name: "Custom sky in dark areas", description: "Allow the chosen sky in areas with black fog.", requires: ["sky", "skyOverride"] },
} satisfies Record<string, Partial<ConfigItemDef>>;
