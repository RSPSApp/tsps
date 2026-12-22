import { ConfigGroup, ConfigItem, ConfigSection, type ConfigItemDef, type ConfigOf } from "@runelite/client/config/ConfigItem";
import { DEFAULT_FOG_HEIGHT_TILES, MAX_FOG_HEIGHT_TILES } from "../ScenePresentation";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import type { WidgetUiScalingMode } from "../../../widgets/gl/uiScaling";
import type { HdShadingMode } from "./HdModelShading";

// Section order and storage keys follow 117HD/RLHD 828a758.
const general = "generalSettings";
const shadows = "shadowSettings";
const lighting = "lightingSettings";
const daylight = "daylightCycleSettings";
const brightness = "brightnessSettings";
const environment = "environmentSettings";
const miscellaneous = "miscellaneousSettings";
const legacy = "legacySettings";
const experimental = "experimentalSettings";
const technical = "technicalSettings";

export type HdFogDepthMode = "NONE" | "DYNAMIC" | "USER_DEFINED";
export type HdCpuUsageLimit = "MAX" | "HIGH" | "MEDIUM" | "LOW" | "MINIMAL";
export type HdSceneScalingMode = "NEAREST" | "LINEAR";
export type HdTextureResolution = "RES_128" | "RES_256";
export type HdSeasonalTheme = "AUTOMATIC" | "SUMMER" | "AUTUMN" | "WINTER";
export type HdSeasonalHemisphere = "NORTHERN" | "SOUTHERN";
export type HdAntiAliasingMode = "DISABLED" | "FXAA" | "MSAA_2" | "MSAA_4" | "MSAA_8" | "MSAA_16";
export type HdDefaultSkyColor = "DEFAULT" | "RUNELITE" | "OSRS" | "HD2008";
export type HdShadowMode = "OFF" | "FAST" | "DETAILED";
export type HdVanillaShadowMode = "SHOW" | "SHOW_IN_PVM" | "PREFER_IN_PVM";
export const HD_VANILLA_SHADOW_MODES = { SHOW: 0, SHOW_IN_PVM: 1, PREFER_IN_PVM: 2 } as const;
export const HD_SHADOW_FILTERING = {
    NEAREST: 0, SMOOTH_LOW: 1, SMOOTH_HIGH: 2, DITHERED_LOW: 3, DITHERED_HIGH: 4, PIXELATED: 5, PCSS: 6,
} as const;
export type HdDynamicLights = "NONE" | "FEW" | "SOME" | "MANY";
export type HdTiledLighting = "DEFAULT" | "ENABLED" | "DISABLED";
export type HdGroundBlending = "ON" | "TEXTURES_ONLY" | "OFF";
export type HdInfernalCape = "HD" | "LEGACY" | "VANILLA";
export type HdColorBlindness = "NONE" | "PROTANOPE" | "DEUTERANOPE" | "TRITANOPE";
export type HdColorFilter = "NONE" | "GREYSCALE" | "SEPIA" | "HIGH_CONTRAST" | "CARTOON"
    | "INVERT_COLORS" | "BLACK_AND_WHITE" | "CEL_SHADING";

const cycleModes = {
    OFF: "off", DEFAULT: "default", REAL_TIME: "real_time", CUSTOM: "custom", DAWN: "dawn",
    SUNRISE: "sunrise", DAY: "day", SUNSET: "sunset", DUSK: "dusk", NIGHT: "night",
} as const;
const starModes = { OFF: "off", REALISTIC: "realistic", ARTISTIC: "artistic", STATIC: "static" } as const;
const moonBehaviors = { DISABLED: "disabled", REALISTIC: "realistic", MIRRORED: "mirrored", STATIC: "static" } as const;
const moonPhases = {
    DYNAMIC: "dynamic", FULL_MOON: "full_moon", WANING_GIBBOUS: "waning_gibbous",
    THIRD_QUARTER: "third_quarter", WANING_CRESCENT: "waning_crescent", NEW_MOON: "new_moon",
    WAXING_CRESCENT: "waxing_crescent", FIRST_QUARTER: "first_quarter", WAXING_GIBBOUS: "waxing_gibbous",
} as const;

const items = {
    drawDistance: ConfigItem({
        name: "Draw distance",
        description: "How far to draw the world from the camera. Distant World controls this while enabled.",
        section: general, position: 1, units: " tiles", range: { min: 25, max: 184 }, default: 50,
    }),
    detailDistance: ConfigItem({
        name: "Detail distance",
        description: "How far to keep full scenery detail.",
        section: general, position: 2, units: " tiles", range: { min: 25, max: 184 }, default: 70,
    }),
    expandedMapLoadingChunks: ConfigItem({
        name: "Extended map loading",
        description: "How many extra chunks to load outside the visible scene. Higher values use more memory.",
        section: general, position: 3, units: " chunks", range: { min: 0, max: 5 }, default: 3,
    }),
    hideUnrelatedAreas: ConfigItem({
        name: "Hide unrelated areas",
        description: "Hide separate rooms and landscapes that share the current map but belong to another area.",
        section: general, position: 4, default: true,
    }),
    antiAliasingMode: ConfigItem<HdAntiAliasingMode>({
        name: "Anti-aliasing",
        description: "Smooths jagged edges in the world. The available MSAA level depends on the renderer and your hardware.",
        section: general, position: 5,
        enum: { DISABLED: "DISABLED", FXAA: "FXAA", MSAA_2: "MSAA_2", MSAA_4: "MSAA_4", MSAA_8: "MSAA_8", MSAA_16: "MSAA_16" },
        enumLabels: { DISABLED: "Disabled", FXAA: "FXAA", MSAA_2: "MSAA x2", MSAA_4: "MSAA x4", MSAA_8: "MSAA x8", MSAA_16: "MSAA x16" },
        default: "MSAA_8",
    }),
    sceneResolutionScale: ConfigItem({
        name: "Game resolution",
        description: "Sets the 3D scene resolution as a share of the canvas. Device limits may lower it. The interface stays at its own resolution.",
        section: general, position: 6, units: "%", range: { min: 1, max: 200 }, default: 100,
    }),
    sceneScalingMode: ConfigItem<HdSceneScalingMode>({
        name: "Game scaling mode", description: "Controls how the 3D image is sampled at a different resolution.",
        section: general, position: 7,
        enum: { NEAREST: "NEAREST", LINEAR: "LINEAR" }, enumLabels: { NEAREST: "Nearest", LINEAR: "Bilinear" },
        default: "LINEAR",
    }),
    uiScalingMode: ConfigItem<WidgetUiScalingMode>({
        name: "UI scaling mode", description: "Controls how the stretched interface samples sprites and bitmap fonts.",
        section: general, position: 8,
        enum: { NEAREST: "NEAREST", LINEAR: "LINEAR", MITCHELL: "MITCHELL", CATMULL_ROM: "CATMULL_ROM", XBR: "XBR", HYBRID: "HYBRID" },
        enumLabels: { NEAREST: "Nearest", LINEAR: "Bilinear", MITCHELL: "Mitchell", CATMULL_ROM: "Catmull-Rom", XBR: "xBR", HYBRID: "Hybrid" },
        default: "HYBRID",
    }),
    anisotropicFilteringLevel: ConfigItem({
        name: "Anisotropic filtering",
        description: "Keeps textures sharp at an angle. Set to 0 for pixelated textures without mipmaps.",
        section: general, position: 9, units: "x", range: { min: 0, max: 16 }, default: 16,
    }),
    normalMapping: ConfigItem({
        name: "Normal mapping", description: "Gives textured surfaces finer detail when lit.",
        section: general, position: 10, default: true,
    }),
    parallaxOcclusionMapping: ConfigItem({
        keyName: "parallaxOcclusionMappingToggle",
        name: "Parallax occlusion mapping", description: "Adds apparent depth to some textured surfaces.",
        section: general, position: 11, default: true,
    }),
    unlockFps: ConfigItem({
        name: "Unlock FPS",
        description: "Allows the world to draw beyond 50 FPS, up to your browser's refresh rate.",
        section: general, position: 12, default: true,
    }),
    fpsTarget: ConfigItem({
        name: "FPS target",
        description: "Caps the frame rate with Unlock FPS enabled. Set to 0 to follow your browser's refresh rate.",
        section: general, position: 14, units: " FPS", range: { min: 0, max: 999 }, default: 60,
    }),
    colorBlindness: ConfigItem<HdColorBlindness>({
        keyName: "colorBlindMode", name: "Color blindness",
        description: "Makes colors easier to distinguish for the selected type of color blindness.",
        section: general, position: 15,
        enum: { NONE: "NONE", PROTANOPE: "PROTANOPE", DEUTERANOPE: "DEUTERANOPE", TRITANOPE: "TRITANOPE" },
        enumLabels: { NONE: "None", PROTANOPE: "Protanopia", DEUTERANOPE: "Deuteranopia", TRITANOPE: "Tritanopia" },
        default: "NONE",
    }),
    colorBlindnessIntensity: ConfigItem({
        name: "Blindness intensity", description: "Controls the strength of the color blindness adjustment.",
        section: general, position: 16, units: "%", range: { min: 0, max: 100 }, default: 100,
    }),
    saturation: ConfigItem({
        keyName: "fSaturation", name: "Saturation", description: "Controls color intensity in the world.",
        section: general, position: 17, units: "%", range: { min: -500, max: 500 }, default: 100,
    }),
    contrast: ConfigItem({
        keyName: "fContrast", name: "Contrast", description: "Controls the difference between light and dark in the world.",
        section: general, position: 18, units: "%", range: { min: -500, max: 500 }, default: 100,
    }),
    brightness: ConfigItem({
        keyName: "screenBrightness", name: "Brightness", description: "Controls the brightness of the world without changing the interface. Use legacy brightness overrides this control.",
        section: brightness, position: 0, units: "%", range: { min: 25, max: 400 }, default: 100,
    }),

    darkAreaBrightness: ConfigItem({
        name: "Indoor brightness", description: "Scales lighting in enclosed and underground areas. 100% preserves the original atmosphere.",
        section: brightness, position: 3, units: "%", range: { min: 0, max: 400 }, default: 100,
    }),
    ambientBrightness: ConfigItem({
        name: "Ambient light", description: "Scales the diffuse background light on terrain, NPCs and scenery.",
        section: brightness, position: 4, units: "%", range: { min: 0, max: 400 }, default: 100,
    }),
    minimumAmbientLight: ConfigItem({
        name: "Minimum ambient light", description: "Adds neutral fill when a scene is too dark. 0 allows complete darkness.",
        section: brightness, position: 5, units: "%", range: { min: 0, max: 100 }, default: 0,
    }),
    directionalBrightness: ConfigItem({
        name: "Directional light", description: "Scales sunlight, moonlight and authored directional light independently of ambient light.",
        section: brightness, position: 6, units: "%", range: { min: 0, max: 400 }, default: 100,
    }),
    objectLightStrength: ConfigItem({
        name: "World light strength", description: "Scales emitted light from torches, lamps and other scenery lights.",
        section: brightness, position: 7, units: "%", range: { min: 0, max: 400 }, default: 100,
    }),
    objectLightRange: ConfigItem({
        name: "World light range", description: "Scales how far light from scenery sources reaches.",
        section: brightness, position: 8, units: "%", range: { min: 25, max: 300 }, default: 100,
    }),
    playerLight: ConfigItem({
        name: "Player light", description: "Adds a local light that follows your character, even when scenery lights are disabled.",
        section: brightness, position: 9, default: false,
    }),
    playerLightStrength: ConfigItem({
        name: "Player light strength", description: "Controls how brightly your character lights up nearby surfaces.",
        section: brightness, position: 10, units: "%", range: { min: 0, max: 500 }, default: 100,
    }),
    playerLightRange: ConfigItem({
        name: "Player light range", description: "The distance at which your character's light reaches zero.",
        section: brightness, position: 11, units: " tiles", range: { min: 1, max: 24 }, default: 8,
    }),
    playerLightFadeStart: ConfigItem({
        name: "Player light fade start", description: "The share of the range where light begins to fade. 0% fades throughout the radius.",
        section: brightness, position: 12, units: "%", range: { min: 0, max: 95 }, default: 0,
    }),

    shadowMode: ConfigItem<HdShadowMode>({
        name: "Shadow mode", description: "Controls dynamic shadows. Detailed includes texture transparency.",
        section: shadows, position: 1,
        enum: { OFF: "OFF", FAST: "FAST", DETAILED: "DETAILED" },
        enumLabels: { OFF: "Off", FAST: "Fast", DETAILED: "Detailed" }, default: "DETAILED",
    }),
    shadowResolution: ConfigItem<number>({
        name: "Shadow quality", description: "Higher resolutions give sharper shadows and use more graphics memory.",
        section: shadows, position: 2,
        enum: { RES_1024: 1024, RES_2048: 2048, RES_4096: 4096, RES_8192: 8192 },
        enumLabels: { RES_1024: "Low (1K)", RES_2048: "Medium (2K)", RES_4096: "High (4K)", RES_8192: "Ultra (8K)" },
        default: 2048,
    }),
    shadowFiltering: ConfigItem<number>({
        name: "Shadow filtering", description: "Changes the softness and sampling pattern at shadow edges.",
        section: shadows, position: 3, enum: HD_SHADOW_FILTERING,
        enumLabels: { NEAREST: "Nearest", SMOOTH_LOW: "Smooth low", SMOOTH_HIGH: "Smooth high",
            DITHERED_LOW: "Dithered low", DITHERED_HIGH: "Dithered high", PIXELATED: "Pixelated", PCSS: "Soft shadows" },
        default: HD_SHADOW_FILTERING.SMOOTH_HIGH,
    }),
    shadowTransparency: ConfigItem({
        keyName: "enableShadowTransparency", name: "Shadow transparency",
        description: "Lets translucent surfaces cast partial shadows in Detailed mode.",
        section: shadows, position: 4, default: true,
    }),
    roofShadows: ConfigItem({
        keyName: "experimentalRoofShadows", name: "Roof shadows", description: "Lets hidden roofs cast shadows.",
        section: shadows, position: 5, default: true,
    }),
    terrainShadows: ConfigItem({
        name: "Terrain shadows", description: "Lets terrain cast shadows on the world.",
        section: shadows, position: 6, default: true,
    }),
    conservativeShadowCulling: ConfigItem({
        keyName: "expandShadowDraw", name: "Remove shadow pop-in",
        description: "Includes loaded scenery outside the view in the shadow pass.",
        section: shadows, position: 7, default: false,
    }),
    vanillaShadowMode: ConfigItem<HdVanillaShadowMode>({
        name: "Vanilla shadows",
        description: "Choose when to show shadows built into models. Prefer in PvM also turns off HD shadows for the same effects.",
        section: shadows, position: 8,
        enum: { SHOW: "SHOW", SHOW_IN_PVM: "SHOW_IN_PVM", PREFER_IN_PVM: "PREFER_IN_PVM" },
        enumLabels: { SHOW: "Always show", SHOW_IN_PVM: "Show in PvM", PREFER_IN_PVM: "Prefer in PvM" },
        default: "SHOW_IN_PVM",
    }),
    dynamicLights: ConfigItem<HdDynamicLights>({
        name: "Lights", description: "Limits the number of dynamic lights drawn at once.",
        section: lighting, position: 0,
        enum: { NONE: "NONE", FEW: "FEW", SOME: "SOME", MANY: "MANY" },
        enumLabels: { NONE: "Disabled", FEW: "Few", SOME: "Some", MANY: "Many" }, default: "SOME",
    }),
    objectLights: ConfigItem({
        name: "Object lights", description: "Adds light to objects such as lamps and fires.",
        section: lighting, position: 1, default: true,
    }),
    npcLights: ConfigItem({
        name: "NPC lights", description: "Adds light to some NPCs.",
        section: lighting, position: 1, default: true,
    }),
    petLights: ConfigItem({
        name: "Pet lights", description: "Adds light to pets and followers.",
        section: lighting, position: 2, default: true,
    }),
    thrallLights: ConfigItem({
        name: "Thrall lights", description: "Adds light to thralls.",
        section: lighting, position: 3, default: true,
    }),
    spotanimLights: ConfigItem({
        name: "Animation lights", description: "Adds light to spells and other effects.",
        section: lighting, position: 4, default: true,
    }),
    projectileLights: ConfigItem({
        name: "Projectile lights", description: "Adds light to some projectiles.",
        section: lighting, position: 5, default: true,
    }),
    waterSpecularReflections: ConfigItem({
        keyName: "waterSpecularReflection",
        name: "Water sun & moon reflections", description: "Reflects sunlight and moonlight on water.",
        section: lighting, position: 6, default: true,
    }),
    underwaterCaustics: ConfigItem({
        name: "Underwater caustics", description: "Draws moving patterns of sunlight below the water.",
        section: lighting, position: 7, default: true,
    }),

    daylightCycle: ConfigItem<(typeof cycleModes)[keyof typeof cycleModes]>({
        name: "Cycle mode",
        description: "Default follows the shared one-hour cycle. Real-time follows the sun and moon at your coordinates.",
        section: daylight, position: 0, enum: cycleModes,
        enumLabels: {
            OFF: "Off", DEFAULT: "Default", REAL_TIME: "Real-time", CUSTOM: "Custom", DAWN: "Dawn",
            SUNRISE: "Sunrise", DAY: "Day", SUNSET: "Sunset", DUSK: "Dusk", NIGHT: "Night",
        },
        default: "default",
    }),
    nightBrightness: ConfigItem({
        name: "Night brightness", description: "Brightens areas with a daylight cycle at night. Use Indoor brightness for caves, or enable Night adaptation everywhere. Set to 0 for natural moonlight.",
        section: brightness, position: 1, units: "%", range: { min: 0, max: 300 }, default: 100,
    }),
    stars: ConfigItem<(typeof starModes)[keyof typeof starModes]>({
        name: "Stars", description: "Choose how the stars move across the sky.",
        section: daylight, position: 2, enum: starModes,
        enumLabels: { OFF: "Off", REALISTIC: "Realistic", ARTISTIC: "Artistic", STATIC: "Static" }, default: "realistic",
    }),
    nebulae: ConfigItem({
        name: "Nebulae", description: "Shows clouds of cosmic dust in the night sky.",
        section: daylight, position: 3, default: true,
    }),
    moonBehavior: ConfigItem<(typeof moonBehaviors)[keyof typeof moonBehaviors]>({
        name: "Moon behavior", description: "Choose how the moon moves across the sky.",
        section: daylight, position: 4, enum: moonBehaviors,
        enumLabels: { DISABLED: "Disabled", REALISTIC: "Realistic orbit", MIRRORED: "Mirror the sun", STATIC: "Static" },
        default: "realistic",
    }),
    moonPhase: ConfigItem<(typeof moonPhases)[keyof typeof moonPhases]>({
        name: "Moon phase", description: "Changes with the orbit in Dynamic mode. Choose a phase to hold it fixed.",
        section: daylight, position: 5, enum: moonPhases,
        enumLabels: {
            DYNAMIC: "Dynamic", FULL_MOON: "Full moon", WANING_GIBBOUS: "Waning gibbous", THIRD_QUARTER: "Third quarter",
            WANING_CRESCENT: "Waning crescent", NEW_MOON: "New moon", WAXING_CRESCENT: "Waxing crescent",
            FIRST_QUARTER: "First quarter", WAXING_GIBBOUS: "Waxing gibbous",
        },
        default: "dynamic",
    }),
    customCycleDurationMinutes: ConfigItem({
        name: "Custom cycle duration", description: "How long one full day lasts in Custom mode.",
        section: daylight, position: 6, units: " min", range: { min: 1 }, default: 60,
    }),
    latitudeDegrees: ConfigItem({
        name: "Real-time latitude", description: "Used in Real-time and Custom modes. Negative values are south of the equator.",
        section: daylight, position: 7, units: "°", step: 0.0001, range: { min: -90, max: 90 }, default: 41,
    }),
    longitudeDegrees: ConfigItem({
        name: "Real-time longitude", description: "Used in Real-time and Custom modes. Negative values are west of Greenwich.",
        section: daylight, position: 8, units: "°", step: 0.0001, range: { min: -180, max: 180 }, default: -74,
    }),

    seasonalTheme: ConfigItem<HdSeasonalTheme>({
        name: "Seasonal theme", description: "Chooses summer, autumn or winter. Automatic follows the calendar.",
        section: environment, position: 0,
        enum: { AUTOMATIC: "AUTOMATIC", SUMMER: "SUMMER", AUTUMN: "AUTUMN", WINTER: "WINTER" },
        enumLabels: { AUTOMATIC: "Automatic", SUMMER: "Summer", AUTUMN: "Autumn", WINTER: "Winter" },
        default: "AUTOMATIC",
    }),
    seasonalHemisphere: ConfigItem<HdSeasonalHemisphere>({
        name: "Seasonal hemisphere", description: "Chooses which hemisphere's calendar Automatic uses.",
        section: environment, position: 1,
        enum: { NORTHERN: "NORTHERN", SOUTHERN: "SOUTHERN" },
        enumLabels: { NORTHERN: "Northern", SOUTHERN: "Southern" }, default: "NORTHERN",
    }),
    seasonalFoliage: ConfigItem({
        name: "Seasonal foliage", description: "Changes the color of tree leaves with the selected season.",
        section: environment, position: 2, default: true,
    }),
    fogDepthMode: ConfigItem<HdFogDepthMode>({
        name: "Fog depth mode",
        description: "Dynamic uses the area's fog depth. Static uses the value below. Distant World controls distance fog while enabled.",
        section: environment, position: 3,
        enum: { NONE: "NONE", DYNAMIC: "DYNAMIC", USER_DEFINED: "USER_DEFINED" },
        enumLabels: { NONE: "None", DYNAMIC: "Dynamic", USER_DEFINED: "Static" }, default: "DYNAMIC",
    }),
    fogDepth: ConfigItem({
        name: "Static fog depth", description: "Sets the density and reach of distance haze in Static mode. Zero disables it.",
        section: environment, position: 4, range: { min: 0, max: 100 }, default: 5,
    }),
    fogHeight: ConfigItem({
        name: "Fog height", description: "Height of the fog ring above the player's ground. Set to 0 for unlimited height. Distant World controls this while enabled.",
        section: environment, position: 4.5, units: " tiles", range: { min: 0, max: MAX_FOG_HEIGHT_TILES }, default: DEFAULT_FOG_HEIGHT_TILES,
    }),
    surfaceFog: ConfigItem({
        keyName: "groundFog", name: "Ground fog", description: "Shows mist close to the ground in areas that support it.",
        section: environment, position: 5, default: true,
    }),
    defaultSkyColor: ConfigItem<HdDefaultSkyColor>({
        name: "Default sky", description: "Sets the background color in areas without their own sky. RuneLite Skybox uses the GPU sky color.",
        section: environment, position: 6,
        enum: { DEFAULT: "DEFAULT", RUNELITE: "RUNELITE", OSRS: "OSRS", HD2008: "HD2008" },
        enumLabels: { DEFAULT: "117 HD Blue", RUNELITE: "RuneLite Skybox", OSRS: "Old School Black", HD2008: "2008 HD Tan" },
        default: "DEFAULT",
    }),
    overrideSky: ConfigItem({
        name: "Override sky color", description: "Uses the selected default sky color in all areas.",
        section: environment, position: 7, default: false,
    }),
    modelTextures: ConfigItem({
        keyName: "objectTextures", name: "Model textures", description: "Applies HD textures to models.",
        section: environment, position: 8, default: true,
    }),
    groundTextures: ConfigItem({
        name: "Ground textures", description: "Applies HD textures to the ground.",
        section: environment, position: 9, default: true,
    }),
    groundBlending: ConfigItem<HdGroundBlending>({
        keyName: "groundBlendingv2", name: "Ground blending",
        description: "Smooths natural ground where surfaces meet, including diagonal paths. Textures only keeps the original ground colors.",
        section: environment, position: 11,
        enum: { ON: "ON", TEXTURES_ONLY: "TEXTURES_ONLY", OFF: "OFF" },
        enumLabels: { ON: "On", TEXTURES_ONLY: "Textures only", OFF: "Off" }, default: "ON",
    }),
    windDisplacement: ConfigItem({
        name: "Wind displacement", description: "Sways grass, leaves and other scenery that reacts to wind.",
        section: environment, position: 12, default: true,
    }),
    characterDisplacement: ConfigItem({
        name: "Character displacement", description: "Lets nearby players and NPCs bend grass and other soft vegetation.",
        section: environment, position: 13, default: true,
    }),
    hideVanillaWaterEffects: ConfigItem({
        name: "Hide vanilla water ripples", description: "Hides the painted ripples around objects floating in water.",
        section: environment, position: 16, default: true,
    }),
    textureResolution: ConfigItem<HdTextureResolution>({
        name: "Texture resolution", description: "Texture size for 117 HD materials.",
        section: environment, position: 10,
        enum: { RES_128: "RES_128", RES_256: "RES_256" },
        enumLabels: { RES_128: "128 px", RES_256: "256 px" }, default: "RES_256",
    }),
    pohThemeEnvironments: ConfigItem({
        name: "Player-owned house themes", description: "Applies the sky profile for the house style.",
        section: environment, position: 17, default: true,
    }),
    recolorGroundObjects: ConfigItem({
        name: "Color-matched ground objects", description: "Recolors grass and other small ground objects to match the tile's color.",
        section: environment, position: 18, default: true,
    }),
    grass: ConfigItem({
        name: "Grass", description: "Draws swaying grass blades near the player. WebGPU only.",
        section: environment, position: 20, default: true,
    }),

    cpuUsageLimit: ConfigItem<HdCpuUsageLimit>({
        name: "CPU usage", description: "Limits simultaneous map loads while streaming the world.",
        section: miscellaneous, position: -100,
        enum: { MAX: "MAX", HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW", MINIMAL: "MINIMAL" },
        enumLabels: { MAX: "Max", HIGH: "High", MEDIUM: "Medium", LOW: "Low", MINIMAL: "Minimal" },
        default: "MAX",
    }),
    powerSaving: ConfigItem({
        name: "Reduce CPU when unfocused",
        description: "Caps rendering at 30 FPS and reduces terrain loading after 15 seconds without focus.",
        section: miscellaneous, position: -99, default: false,
    }),
    infernalCape: ConfigItem<HdInfernalCape>({
        name: "Infernal cape", description: "Selects the 117 HD, legacy or original game texture.",
        section: miscellaneous, position: -98,
        enum: { HD: "HD", LEGACY: "LEGACY", VANILLA: "VANILLA" },
        enumLabels: { HD: "117 HD", LEGACY: "Legacy", VANILLA: "Vanilla" },
        default: "HD",
    }),
    vanillaColorBanding: ConfigItem({
        name: "Vanilla color banding", description: "Restores the stepped brightness of the original game's colors.",
        section: miscellaneous, position: -97, default: false,
    }),
    lowMemoryMode: ConfigItem({
        name: "Low memory mode",
        description: "Loads terrain one square at a time and skips extra HD map padding and offscreen preloads.",
        section: miscellaneous, position: -96, default: false,
    }),
    zoneStreaming: ConfigItem({
        keyName: "experimentalZoneStreaming",
        name: "Zone streaming",
        description: "Shows nearby terrain while the rest loads. Off waits for the visible scene to finish.",
        section: miscellaneous, position: 10, default: true,
    }),
    colorFilter: ConfigItem<HdColorFilter>({
        name: "Color filter", description: "Applies a color effect to the world.",
        section: miscellaneous, position: 6,
        enum: {
            NONE: "NONE", GREYSCALE: "GREYSCALE", SEPIA: "SEPIA", HIGH_CONTRAST: "HIGH_CONTRAST", CARTOON: "CARTOON",
            INVERT_COLORS: "INVERT_COLORS", BLACK_AND_WHITE: "BLACK_AND_WHITE", CEL_SHADING: "CEL_SHADING",
        },
        enumLabels: {
            NONE: "None", GREYSCALE: "Greyscale", SEPIA: "Sepia", HIGH_CONTRAST: "High contrast", CARTOON: "Cartoon",
            INVERT_COLORS: "Invert colors", BLACK_AND_WHITE: "Black and white", CEL_SHADING: "Cel shading",
        },
        default: "NONE",
    }),
    removeVertexSnapping: ConfigItem({
        name: "Remove vertex snapping",
        description: "Keeps sub-unit vertex positions in character, graphic, and projectile animations.",
        section: miscellaneous, position: 7, default: true,
    }),
    fillGapsInTerrain: ConfigItem({
        name: "Fill gaps in terrain",
        description: "Covers holes in the ground around ladders and trapdoors when Hide unrelated areas is enabled.",
        section: miscellaneous, position: 8, default: true,
    }),
    flatShading: ConfigItem({
        name: "Flat shading", description: "Uses the angle of each face for lighting, giving models and terrain a low-poly look.",
        section: miscellaneous, position: 11, default: false,
    }),
    wireframe: ConfigItem({
        name: "Wireframe", description: "Shows the edges of individual triangles in the scene. Applies after reloading the client.",
        section: miscellaneous, position: 12, default: false,
    }),
    glareIntensity: ConfigItem({
        name: "Glare intensity", description: "Changes the glow around the sun and moon and their reflections on water.",
        section: miscellaneous, position: 9, units: "%", range: { min: 0, max: 100 }, default: 100,
    }),
    hdr: ConfigItem({
        name: "HDR", description: "Compresses bright highlights with filmic tone mapping. WebGPU only.",
        section: miscellaneous, position: 20, default: true,
    }),
    bloom: ConfigItem({
        name: "Bloom", description: "Adds glow around bright lights and highlights. WebGPU only.",
        section: miscellaneous, position: 21, default: true,
    }),
    ambientOcclusion: ConfigItem({
        name: "Ambient occlusion", description: "Adds soft shadowing where objects meet the ground and in corners. WebGPU only.",
        section: miscellaneous, position: 22, default: true,
    }),
    depthAwareAo: ConfigItem({
        name: "Depth-aware AO", description: "Keeps ambient occlusion from bleeding across object edges. WebGPU only.",
        section: miscellaneous, position: 23, default: true,
    }),
    depthOfField: ConfigItem({
        name: "Depth of field", description: "Softens distant objects when the camera zooms in. WebGPU only.",
        section: miscellaneous, position: 24, default: true,
    }),

    useLegacyBrightness: ConfigItem({
        name: "Use legacy brightness", description: "Adjusts the strength of ambient light and sunlight using Legacy brightness.",
        section: legacy, position: -99, default: false,
    }),
    legacyBrightness: ConfigItem({
        keyName: "brightness2", name: "Legacy brightness", description: "Controls the strength of ambient light and sunlight. 20 is the default.",
        section: legacy, position: -98, range: { min: 1, max: 50 }, default: 20,
    }),
    shadowDistance: ConfigItem<number>({
        name: "Legacy shadow distance", description: "Sets how far dynamic shadows reach. Shorter distances improve shadow detail.",
        section: legacy, position: -97, units: " tiles",
        enum: {
            DISTANCE_20: 20, DISTANCE_30: 30, DISTANCE_40: 40, DISTANCE_50: 50,
            DISTANCE_60: 60, DISTANCE_70: 70, DISTANCE_80: 80, DISTANCE_90: 90,
        },
        enumLabels: {
            DISTANCE_20: "20", DISTANCE_30: "30", DISTANCE_40: "40", DISTANCE_50: "50",
            DISTANCE_60: "60", DISTANCE_70: "70", DISTANCE_80: "80", DISTANCE_90: "90",
        },
        default: 50,
    }),
    legacyTobEnvironment: ConfigItem({
        name: "Legacy Theatre of Blood", description: "Uses the original bluer 117 HD sky profile in Theatre of Blood.",
        section: legacy, default: false,
    }),
    legacyTzHaarReskin: ConfigItem({
        keyName: "tzhaarHD", name: "Legacy TzHaar city reskin",
        description: "Recolors Mor Ul Rek's scenery to resemble its 2008 HD appearance.",
        section: legacy, default: false,
    }),
    legacyGreyColors: ConfigItem({
        keyName: "reduceOverExposure",
        name: "Legacy gray colors", description: "Restores the old brightness cap that makes very bright model colors look gray.",
        section: legacy, default: false,
    }),
    disableEnvironmentalLighting: ConfigItem({
        keyName: "legacyDisableEnvironmentalLighting", name: "Disable environmental lighting",
        description: "Uses overworld lighting in most areas. Regional fog and shadow angles still apply.",
        section: legacy, default: false,
    }),
    legacyLightning: ConfigItem({
        name: "Legacy lightning", description: "Shows the original 117 HD lightning flashes in areas such as Barrows and the deep Wilderness.",
        section: legacy, default: false,
    }),
    preserveVanillaNormals: ConfigItem({
        keyName: "experimentalPreserveVanillaNormals", name: "Preserve vanilla normals",
        description: "Uses the game's vertex normals on flat-shaded character faces when available.",
        section: experimental, position: -1, default: false,
    }),
    shadingMode: ConfigItem<HdShadingMode>({
        keyName: "experimentalShadingMode", name: "Shading mode",
        description: "117 HD softens the game's baked model shading. Vanilla keeps it. None and Experimental use unlit model colors.",
        section: experimental, enum: { DEFAULT: "DEFAULT", VANILLA: "VANILLA", NONE: "NONE", UNLIT: "UNLIT" },
        enumLabels: { DEFAULT: "117 HD", VANILLA: "Vanilla", NONE: "None", UNLIT: "Experimental" }, default: "DEFAULT",
    }),
    decoupleSkyAndWaterColor: ConfigItem({
        keyName: "experimentalDecoupleWaterFromSkyColor", name: "Decouple water from sky color",
        description: "Keeps the default blue water lighting when the sky color changes.",
        section: experimental, position: 2, default: false,
    }),
    nightAdaptationEverywhere: ConfigItem({
        keyName: "experimentalNightAdaptationEverywhere",
        name: "Night adaptation everywhere", description: "Also applies Night brightness in areas without a daylight cycle.",
        section: brightness, position: 2, default: false,
    }),
    tiledLighting: ConfigItem<HdTiledLighting>({
        name: "Tiled lighting", description: "Lets nearby tiles use their own lights when many lights are visible. Automatic is off on low-end devices.",
        section: technical, position: 0,
        enum: { DEFAULT: "DEFAULT", ENABLED: "ENABLED", DISABLED: "DISABLED" },
        enumLabels: { DEFAULT: "Automatic", ENABLED: "Enabled", DISABLED: "Disabled" }, default: "DEFAULT",
    }),
    asyncModelProcessing: ConfigItem({
        name: "Multithreaded model processing",
        description: "Uses web workers to build animated NPC meshes in WebGPU. Turn it off to build those meshes on the main thread.",
        section: technical, position: 5, default: true,
    }),
    replaceVanillaSkyboxes: ConfigItem({
        name: "Replace vanilla skyboxes", description: "Uses 117 HD's background in areas that replace the game's skybox model.",
        section: technical, position: 10, default: true,
    }),
};

export const HdConfig = {
    ...ConfigGroup("hd", items, {
        sections: {
            [general]: ConfigSection({ name: "General", position: 0, closedByDefault: true }),
            [shadows]: ConfigSection({ name: "Shadows", position: 1, closedByDefault: true }),
            [lighting]: ConfigSection({ name: "Lighting", position: 2, closedByDefault: true }),
            [brightness]: ConfigSection({ name: "Brightness", position: 3, closedByDefault: false }),
            [daylight]: ConfigSection({ name: "Day & night", position: 4, closedByDefault: false }),
            [environment]: ConfigSection({ name: "Environment", position: 5, closedByDefault: true }),
            [miscellaneous]: ConfigSection({ name: "Miscellaneous", position: 6, closedByDefault: true }),
            [legacy]: ConfigSection({ name: "Legacy", position: 7, closedByDefault: true }),
            [experimental]: ConfigSection({ name: "Experimental", position: 8, closedByDefault: true }),
            [technical]: ConfigSection({ name: "Technical", position: 9, closedByDefault: true }),
        },
    }),
    items,
};

type HdConfigAccessors = ConfigOf<typeof HdConfig>;
export type HdOptions = { [K in keyof HdConfigAccessors]: ReturnType<HdConfigAccessors[K]> };

const sampleCounts: Partial<Record<HdAntiAliasingMode, number>> = { MSAA_2: 2, MSAA_4: 4, MSAA_8: 8, MSAA_16: 16 };

export function hdMsaaSamples(mode: HdAntiAliasingMode): number {
    return sampleCounts[mode] ?? 0;
}

/** Preserve explicitly saved choices when converting the original port's settings. */
export function migrateHdConfig(manager: ConfigManager): void {
    const group = HdConfig.group;
    const aa = manager.getConfiguration(group, "antiAliasing");
    if (aa !== undefined) {
        if (manager.getConfiguration(group, "antiAliasingMode") === undefined) {
            manager.setConfigValue(HdConfig, "antiAliasingMode", aa === "true" ? "FXAA" : "DISABLED");
        }
        manager.unsetConfiguration(group, "antiAliasing");
    }
    const filtering = manager.getConfiguration(group, "textureFiltering");
    if (filtering !== undefined) {
        if (manager.getConfiguration(group, "anisotropicFilteringLevel") === undefined) {
            manager.setConfigValue(HdConfig, "anisotropicFilteringLevel", filtering === "true" ? 8 : 0);
        }
        manager.unsetConfiguration(group, "textureFiltering");
    }
    const blending = manager.getConfiguration(group, "groundBlending");
    if (blending !== undefined) {
        if (manager.getConfiguration(group, "groundBlendingv2") === undefined) {
            manager.setConfigValue(HdConfig, "groundBlending", blending === "false" ? "TEXTURES_ONLY" : "ON");
        }
        manager.unsetConfiguration(group, "groundBlending");
    }
    const mist = manager.getConfiguration(group, "surfaceFog");
    if (mist !== undefined) {
        if (manager.getConfiguration(group, "groundFog") === undefined) {
            manager.setConfigValue(HdConfig, "surfaceFog", mist === "true");
        }
        manager.unsetConfiguration(group, "surfaceFog");
    }
    const legacyGreyColors = manager.getConfiguration(group, "legacyGreyColors");
    if (legacyGreyColors !== undefined) {
        if (manager.getConfiguration(group, "reduceOverExposure") === undefined) {
            manager.setConfigValue(HdConfig, "legacyGreyColors", legacyGreyColors === "true");
        }
        manager.unsetConfiguration(group, "legacyGreyColors");
    }
}

function normalizeOption(item: ConfigItemDef, value: unknown): unknown {
    if (item.enum) return Object.values(item.enum).includes(value) ? value : item.default;
    if (typeof value !== "number") return value;
    const { min = -Infinity, max = Infinity } = item.range ?? {};
    return Math.min(max, Math.max(min, Number.isInteger(item.step ?? 1) ? Math.round(value) : value));
}

/** Snapshot validated settings after config changes so rendering avoids storage reads. */
export function readHdOptions(config: HdConfigAccessors): HdOptions {
    return Object.fromEntries(
        (Object.keys(items) as Array<keyof typeof items>).map(key =>
            [key, normalizeOption(items[key], config[key]())]),
    ) as HdOptions;
}
