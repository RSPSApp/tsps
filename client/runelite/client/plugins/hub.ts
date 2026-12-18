import catalogue from "../../../game/plugins/hub-catalogue.json";
import revision from "../../../game/plugins/hub-revision.json";
import { fetchHubRelease, type ListingDetails } from "./hubRelease";
import { CONFIG_PREFIX } from "../config/ConfigManager";
import { defaultConfigStorage } from "../config/ConfigStorage";
import { Plugin, type PluginClass } from "./Plugin";

// The reviewed client snapshot remains available when GitHub is unreachable.
const loaders: Record<string, () => Promise<PluginClass>> = {
    "voice-chat": () => import(/* webpackChunkName: "plugin-voice-chat" */ "../../../game/plugins/voice/VoiceChatPlugin").then(m => m.VoiceChatPlugin),
    "hd": () => import(/* webpackChunkName: "plugin-hd" */ "../../../game/plugins/hd/HdPlugin").then(m => m.HdPlugin),
    "first-person": () => import(/* webpackChunkName: "plugin-first-person" */ "../../../game/plugins/firstperson/FirstPersonPlugin").then(m => m.FirstPersonPlugin),
    "touch-controls": () => import(/* webpackChunkName: "plugin-touch-controls" */ "../../../game/plugins/touchcontrols/TouchControlsPlugin").then(m => m.TouchControlsPlugin),
    "portrait-mode": () => import(/* webpackChunkName: "plugin-portrait-mode" */ "../../../game/plugins/portraitmode/PortraitModePlugin").then(m => m.PortraitModePlugin),
    "game-frame317": () => import(/* webpackChunkName: "plugin-game-frame317" */ "../../../game/plugins/gameframe317/GameFrame317Plugin").then(m => m.GameFrame317Plugin),
    "ground-items": () => import(/* webpackChunkName: "plugin-ground-items" */ "../../../game/plugins/grounditems/GroundItemsPlugin").then(m => m.GroundItemsPlugin),
    "loot-tracker": () => import(/* webpackChunkName: "plugin-loot-tracker" */ "../../../game/plugins/loottracker/LootTrackerPlugin").then(m => m.LootTrackerPlugin),
    "inventory-setups": () => import(/* webpackChunkName: "plugin-inventory-setups" */ "../../../game/plugins/inventorysetups/InventorySetupsPlugin").then(m => m.InventorySetupsPlugin),
    "door-kicker": () => import(/* webpackChunkName: "plugin-door-kicker" */ "../../../game/plugins/doorkicker/DoorKickerPlugin").then(m => m.DoorKickerPlugin),
    "interact-highlight": () => import(/* webpackChunkName: "plugin-interact-highlight" */ "../../../game/plugins/interacthighlight/InteractHighlightPlugin").then(m => m.InteractHighlightPlugin),
    "ground-marker": () => import(/* webpackChunkName: "plugin-ground-marker" */ "../../../game/plugins/groundmarkers/GroundMarkerPlugin").then(m => m.GroundMarkerPlugin),
    "multi-lines": () => import(/* webpackChunkName: "plugin-multi-lines" */ "../../../game/plugins/multilines/MultiLinesPlugin").then(m => m.MultiLinesPlugin),
    "tile-markers": () => import(/* webpackChunkName: "plugin-tile-markers" */ "../../../game/plugins/tilemarkers/TileMarkersPlugin").then(m => m.TileMarkersPlugin),
    "tile-packs": () => import(/* webpackChunkName: "plugin-tile-packs" */ "../../../game/plugins/tilepacks/TilePacksPlugin").then(m => m.TilePacksPlugin),
    "menu-swapper": () => import(/* webpackChunkName: "plugin-menu-swapper" */ "../../../game/plugins/menuswapper/MenuSwapperPlugin").then(m => m.MenuSwapperPlugin),
    "inventory-tags": () => import(/* webpackChunkName: "plugin-inventory-tags" */ "../../../game/plugins/inventorytags/InventoryTagsPlugin").then(m => m.InventoryTagsPlugin),
    "item-stats": () => import(/* webpackChunkName: "plugin-item-stats" */ "../../../game/plugins/itemstats/ItemStatsPlugin").then(m => m.ItemStatsPlugin),
    "item-prices": () => import(/* webpackChunkName: "plugin-item-prices" */ "../../../game/plugins/itemprices/ItemPricesPlugin").then(m => m.ItemPricesPlugin),
    "item-rarity": () => import(/* webpackChunkName: "plugin-item-rarity" */ "../../../game/plugins/itemrarity/ItemRarityPlugin").then(m => m.ItemRarityPlugin),
    "rune-pouch": () => import(/* webpackChunkName: "plugin-rune-pouch" */ "../../../game/plugins/runepouch/RunePouchPlugin").then(m => m.RunePouchPlugin),
    "bank-tags": () => import(/* webpackChunkName: "plugin-bank-tags" */ "../../../game/plugins/banktags/BankTagsPlugin").then(m => m.BankTagsPlugin),
    "bank": () => import(/* webpackChunkName: "plugin-bank" */ "../../../game/plugins/bank/BankPlugin").then(m => m.BankPlugin),
    "clue-scroll": () => import(/* webpackChunkName: "plugin-clue-scroll" */ "../../../game/plugins/cluescrolls/ClueScrollPlugin").then(m => m.ClueScrollPlugin),
    "combat-level": () => import(/* webpackChunkName: "plugin-combat-level" */ "../../../game/plugins/combatlevel/CombatLevelPlugin").then(m => m.CombatLevelPlugin),
    "monster-examine": () => import(/* webpackChunkName: "plugin-monster-examine" */ "../../../game/plugins/monsterexamine/MonsterExaminePlugin").then(m => m.MonsterExaminePlugin),
    "notes": () => import(/* webpackChunkName: "plugin-notes" */ "../../../game/plugins/notes/NotesPlugin").then(m => m.NotesPlugin),
    "npc-indicators": () => import(/* webpackChunkName: "plugin-npc-indicators" */ "../../../game/plugins/npcindicators/NpcIndicatorsPlugin").then(m => m.NpcIndicatorsPlugin),
    "player-indicators": () => import(/* webpackChunkName: "plugin-player-indicators" */ "../../../game/plugins/playerindicators/PlayerIndicatorsPlugin").then(m => m.PlayerIndicatorsPlugin),
    "implings": () => import(/* webpackChunkName: "plugin-implings" */ "../../../game/plugins/implings/ImplingsPlugin").then(m => m.ImplingsPlugin),
    "object-indicators": () => import(/* webpackChunkName: "plugin-object-indicators" */ "../../../game/plugins/objectindicators/ObjectIndicatorsPlugin").then(m => m.ObjectIndicatorsPlugin),
    "chat-notifications": () => import(/* webpackChunkName: "plugin-chat-notifications" */ "../../../game/plugins/chatnotifications/ChatNotificationsPlugin").then(m => m.ChatNotificationsPlugin),
    "chat-paste": () => import(/* webpackChunkName: "plugin-chat-paste" */ "../../../game/plugins/chatpaste/ChatPastePlugin").then(m => m.ChatPastePlugin),
    "exit-guard": () => import(/* webpackChunkName: "plugin-exit-guard" */ "../../../game/plugins/exitguard/ExitGuardPlugin").then(m => m.ExitGuardPlugin),
    "timestamp": () => import(/* webpackChunkName: "plugin-timestamp" */ "../../../game/plugins/timestamp/TimestampPlugin").then(m => m.TimestampPlugin),
    "chat-filter": () => import(/* webpackChunkName: "plugin-chat-filter" */ "../../../game/plugins/chatfilter/ChatFilterPlugin").then(m => m.ChatFilterPlugin),
    "osrs-translate": () => import(/* webpackChunkName: "plugin-osrs-translate" */ "../../../game/plugins/osrstranslate/OsrsTranslatePlugin").then(m => m.OsrsTranslatePlugin),
    "animation-smoothing": () => import(/* webpackChunkName: "plugin-animation-smoothing" */ "../../../game/plugins/animationsmoothing/AnimationSmoothingPlugin").then(m => m.AnimationSmoothingPlugin),
    "timers": () => import(/* webpackChunkName: "plugin-timers" */ "../../../game/plugins/statustimer/TimersPlugin").then(m => m.TimersPlugin),
    "status-bars": () => import(/* webpackChunkName: "plugin-status-bars" */ "../../../game/plugins/statusbars/StatusBarsPlugin").then(m => m.StatusBarsPlugin),
    "regen-meter": () => import(/* webpackChunkName: "plugin-regen-meter" */ "../../../game/plugins/regenmeter/RegenMeterPlugin").then(m => m.RegenMeterPlugin),
    "ping-grapher": () => import(/* webpackChunkName: "plugin-ping-grapher" */ "../../../game/plugins/pinggrapher/PingGrapherPlugin").then(m => m.PingGrapherPlugin),
    "run-energy": () => import(/* webpackChunkName: "plugin-run-energy" */ "../../../game/plugins/runenergy/RunEnergyPlugin").then(m => m.RunEnergyPlugin),
    "tick-counter": () => import(/* webpackChunkName: "plugin-tick-counter" */ "../../../game/plugins/tickcounter/TickCounterPlugin").then(m => m.TickCounterPlugin),
    "idle-notifier": () => import(/* webpackChunkName: "plugin-idle-notifier" */ "../../../game/plugins/idlenotifier/IdleNotifierPlugin").then(m => m.IdleNotifierPlugin),
    "spellbook": () => import(/* webpackChunkName: "plugin-spellbook" */ "../../../game/plugins/spellbook/SpellbookPlugin").then(m => m.SpellbookPlugin),
    "prayer": () => import(/* webpackChunkName: "plugin-prayer" */ "../../../game/plugins/prayer/PrayerPlugin").then(m => m.PrayerPlugin),
    "pest-control": () => import(/* webpackChunkName: "plugin-pest-control" */ "../../../game/plugins/pestcontrol/PestControlPlugin").then(m => m.PestControlPlugin),
    "fairy-ring": () => import(/* webpackChunkName: "plugin-fairy-ring" */ "../../../game/plugins/fairyring/FairyRingPlugin").then(m => m.FairyRingPlugin),
    "puzzle-solver": () => import(/* webpackChunkName: "plugin-puzzle-solver" */ "../../../game/plugins/puzzlesolver/PuzzleSolverPlugin").then(m => m.PuzzleSolverPlugin),
    "stretched-mode": () => import(/* webpackChunkName: "plugin-stretched-mode" */ "../../../game/plugins/stretchedmode/StretchedModePlugin").then(m => m.StretchedModePlugin),
    "gpu": () => import(/* webpackChunkName: "plugin-gpu" */ "../../../game/plugins/gpu/GpuPlugin").then(m => m.GpuPlugin),
    "distant-world": () => import(/* webpackChunkName: "plugin-distant-world" */ "../../../game/plugins/distantworld/DistantWorldPlugin").then(m => m.DistantWorldPlugin),
    "shader-fx": () => import(/* webpackChunkName: "plugin-shader-fx" */ "../../../game/plugins/shaderfx/ShaderFxPlugin").then(m => m.ShaderFxPlugin),
    "real-weather": () => import(/* webpackChunkName: "plugin-real-weather" */ "../../../game/plugins/realweather/RealWeatherPlugin").then(m => m.RealWeatherPlugin),
    "camera": () => import(/* webpackChunkName: "plugin-camera" */ "../../../game/plugins/camera/CameraPlugin").then(m => m.CameraPlugin),
    "immersive-roofs": () => import(/* webpackChunkName: "plugin-immersive-roofs" */ "../../../game/plugins/immersiveroofs/ImmersiveRoofsPlugin").then(m => m.ImmersiveRoofsPlugin),
    "wasd-camera": () => import(/* webpackChunkName: "plugin-wasd-camera" */ "../../../game/plugins/wasdcamera/WasdCameraPlugin").then(m => m.WasdCameraPlugin),
    "key-remapping": () => import(/* webpackChunkName: "plugin-key-remapping" */ "../../../game/plugins/keyremapping/KeyRemappingPlugin").then(m => m.KeyRemappingPlugin),
    "quest-helper": () => import(/* webpackChunkName: "plugin-quest-helper" */ "../../../game/plugins/questhelper/QuestHelperPlugin").then(m => m.QuestHelperPlugin),
    "xp-tracker": () => import(/* webpackChunkName: "plugin-xp-tracker" */ "../../../game/plugins/xptracker/XpTrackerPlugin").then(m => m.XpTrackerPlugin),
    "xp-globes": () => import(/* webpackChunkName: "plugin-xp-globes" */ "../../../game/plugins/xpglobes/XpGlobesPlugin").then(m => m.XpGlobesPlugin),
    "custom-xp-drops": () => import(/* webpackChunkName: "plugin-custom-xp-drops" */ "../../../game/plugins/customxpdrops/CustomXpDropsPlugin").then(m => m.CustomXpDropsPlugin),
    "agility-tracker": () => import(/* webpackChunkName: "plugin-agility-tracker" */ "../../../game/plugins/agilitytracker/AgilityTrackerPlugin").then(m => m.AgilityTrackerPlugin),
    "gathering-tracker": () => import(/* webpackChunkName: "plugin-gathering-tracker" */ "../../../game/plugins/gatheringtracker/GatheringTrackerPlugin").then(m => m.GatheringTrackerPlugin),
    "slayer-tracker": () => import(/* webpackChunkName: "plugin-slayer-tracker" */ "../../../game/plugins/slayertracker/SlayerTrackerPlugin").then(m => m.SlayerTrackerPlugin),
    "shortest-path": () => import(/* webpackChunkName: "plugin-shortest-path" */ "../../../game/plugins/shortestpath/ShortestPathPlugin").then(m => m.ShortestPathPlugin),
    "bug-report": () => import(/* webpackChunkName: "plugin-bug-report" */ "../../../game/plugins/bugreport/BugReportPlugin").then(m => m.BugReportPlugin),
    "mouse-highlight": () => import(/* webpackChunkName: "plugin-mouse-highlight" */ "../../../game/plugins/mousehighlight/MouseHighlightPlugin").then(m => m.MouseHighlightPlugin),
    "wiki": () => import(/* webpackChunkName: "plugin-wiki" */ "../../../game/plugins/wiki/WikiPlugin").then(m => m.WikiPlugin),
    "optimal-quest-guide": () => import(/* webpackChunkName: "plugin-optimal-quest-guide" */ "../../../game/plugins/optimalquestguide/GuidePlugin").then(m => m.GuidePlugin),
    "isometric-camera": () => import(/* webpackChunkName: "plugin-isometric-camera" */ "../../../game/plugins/isometric/IsometricCameraPlugin").then(m => m.IsometricCameraPlugin),
    "anti-drag": () => import(/* webpackChunkName: "plugin-anti-drag" */ "../../../game/plugins/antidrag/AntiDragPlugin").then(m => m.AntiDragPlugin),
    "entity-hider": () => import(/* webpackChunkName: "plugin-entity-hider" */ "../../../game/plugins/entityhider/EntityHiderPlugin").then(m => m.EntityHiderPlugin),
    "sailing": () => import(/* webpackChunkName: "plugin-sailing" */ "../../../game/plugins/sailing/SailingPlugin").then(m => m.SailingPlugin),
    "guardians-of-the-rift-helper": () => import(/* webpackChunkName: "plugin-guardians-of-the-rift-helper" */ "../../../game/plugins/guardiansoftherift/GuardiansOfTheRiftPlugin").then(m => m.GuardiansOfTheRiftPlugin),
    "tombs-of-amascut": () => import(/* webpackChunkName: "plugin-tombs-of-amascut" */ "../../../game/plugins/toa/TombsOfAmascutPlugin").then(m => m.TombsOfAmascutPlugin),
    "the-gauntlet": () => import(/* webpackChunkName: "plugin-the-gauntlet" */ "../../../game/plugins/gauntlet/GauntletPlugin").then(m => m.GauntletPlugin),
    "zulrah-helper": () => import(/* webpackChunkName: "plugin-zulrah-helper" */ "../../../game/plugins/zulrah/ZulrahPlugin").then(m => m.ZulrahPlugin),
    "mahogany-homes": () => import(/* webpackChunkName: "plugin-mahogany-homes" */ "../../../game/plugins/mahoganyhomes/MahoganyHomesPlugin").then(m => m.MahoganyHomesPlugin),
    "tempoross": () => import(/* webpackChunkName: "plugin-tempoross" */ "../../../game/plugins/tempoross/TemporossPlugin").then(m => m.TemporossPlugin),
    "easy-giantsfoundry": () => import(/* webpackChunkName: "plugin-easy-giantsfoundry" */ "../../../game/plugins/giantsfoundry/GiantsFoundryPlugin").then(m => m.GiantsFoundryPlugin),
    "mastering-mixology": () => import(/* webpackChunkName: "plugin-mastering-mixology" */ "../../../game/plugins/masteringmixology/MasteringMixologyPlugin").then(m => m.MasteringMixologyPlugin),
    "wilderness-player-alarm": () => import(/* webpackChunkName: "plugin-wilderness-player-alarm" */ "../../../game/plugins/wildernessplayeralarm/WildernessPlayerAlarmPlugin").then(m => m.WildernessPlayerAlarmPlugin),
};

// Presence means installed. The value is the initial switch.
const starterPlugins = new Map([
    ["game-frame317", true], ["ground-marker", true], ["npc-indicators", true], ["clue-scroll", true],
    ["menu-swapper", false], ["gpu", false], ["hd", false], ["tile-markers", false],
    ["ground-items", false], ["idle-notifier", false],
    ["anti-drag", false], ["entity-hider", false],
]);

export const hubDetails = new Map<string, ListingDetails>(catalogue.plugins.map(p => [p.configKey, p]));
export let hubRevision = revision;
export let packageBase: string | undefined;

function listing(item: ListingDetails, load: () => Promise<PluginClass>): PluginClass {
    return class Listing extends Plugin {
        static descriptor = {
            name: item.name,
            description: item.description,
            configKey: item.configKey,
            tags: item.tags,
            enabledByDefault: starterPlugins.get(item.id) ?? false,
        };
        static installedByDefault = starterPlugins.has(item.id);
        static hasConfig = item.hasConfig;
        static requiresRendererInit = item.id === "hd";
        static load = load;
    };
}

export const HUB_PLUGINS: PluginClass[] = catalogue.plugins.map(item => listing(item, loaders[item.id]));

async function refreshCatalogue(): Promise<void> {
    try {
        const release = await fetchHubRelease();
        const classes = release.plugins.map(item => listing(item, async () => {
            try {
                return await release.load(item);
            } catch (error) {
                const fallback = loaders[item.id];
                if (release.preview || !fallback) throw error;
                console.warn("Using bundled plugin", item.id, error);
                return fallback();
            }
        }));
        HUB_PLUGINS.splice(0, HUB_PLUGINS.length, ...classes);
        hubDetails.clear();
        for (const item of release.plugins) hubDetails.set(item.configKey, item);
        hubRevision = release.revision ?? revision;
        packageBase = release.base;
    } catch (error) {
        console.warn("Using bundled plugin catalogue", error);
    }
}

// Load saved implementations in parallel, then construct them in catalogue order.
// Renderer and input hooks need to be available during client construction.
export async function prepareHubPlugins(): Promise<void> {
    await refreshCatalogue();
    const storage = defaultConfigStorage();
    await Promise.all(HUB_PLUGINS.map(async listing => {
        try {
            const key = listing.descriptor.configKey!;
            const saved = storage.getItem(CONFIG_PREFIX + "runelite." + key);
            if (saved === null ? !listing.descriptor.enabledByDefault : saved !== "true") return;
            listing.implementation = await listing.load!();
            listing.config = listing.implementation.config;
        } catch {
            // The manager retries on startup and exposes failures in Configuration.
        }
    }));
}
