import { PingGrapherPlugin } from "../../../game/plugins/pinggrapher/PingGrapherPlugin";
import { DistantWorldPlugin } from "../../../game/plugins/distantworld/DistantWorldPlugin";
import { CharactersPlugin } from "../../../game/plugins/characters/CharactersPlugin";
import { AnimationSmoothingConfig } from "../../../game/plugins/animationsmoothing/AnimationSmoothingConfig";
import { BugReportPlugin } from "../../../game/plugins/bugreport/BugReportPlugin";
import { DiagnosticsPlugin } from "../../../game/plugins/diagnostics/DiagnosticsPlugin";
import { VoiceChatPlugin } from "../../../game/plugins/voice/VoiceChatPlugin";
import { AnimationSmoothingPlugin } from "../../../game/plugins/animationsmoothing/AnimationSmoothingPlugin";
import { BankPlugin } from "../../../game/plugins/bank/BankPlugin";
import { BankTagsPlugin } from "../../../game/plugins/banktags/BankTagsPlugin";
import { ClueScrollPlugin } from "../../../game/plugins/cluescrolls/ClueScrollPlugin";
import { ChatNotificationsPlugin } from "../../../game/plugins/chatnotifications/ChatNotificationsPlugin";
import { ChatPastePlugin } from "../../../game/plugins/chatpaste/ChatPastePlugin";
import { ExitGuardPlugin } from "../../../game/plugins/exitguard/ExitGuardPlugin";
import { ChatFilterPlugin } from "../../../game/plugins/chatfilter/ChatFilterPlugin";
import { MouseHighlightPlugin } from "../../../game/plugins/mousehighlight/MouseHighlightPlugin";
import { RegenMeterPlugin } from "../../../game/plugins/regenmeter/RegenMeterPlugin";
import { RunEnergyPlugin } from "../../../game/plugins/runenergy/RunEnergyPlugin";
import { TimestampPlugin } from "../../../game/plugins/timestamp/TimestampPlugin";
import { TickCounterPlugin } from "../../../game/plugins/tickcounter/TickCounterPlugin";
import { WikiPlugin } from "../../../game/plugins/wiki/WikiPlugin";
import { CombatLevelPlugin } from "../../../game/plugins/combatlevel/CombatLevelPlugin";
import { CameraPlugin } from "../../../game/plugins/camera/CameraPlugin";
import { ImmersiveRoofsPlugin } from "../../../game/plugins/immersiveroofs/ImmersiveRoofsPlugin";
import { IsometricCameraPlugin } from "../../../game/plugins/isometric/IsometricCameraPlugin";
import { WasdCameraPlugin } from "../../../game/plugins/wasdcamera/WasdCameraPlugin";
import { KeyRemappingPlugin } from "../../../game/plugins/keyremapping/KeyRemappingPlugin";
import { QuestHelperPlugin } from "../../../game/plugins/questhelper/QuestHelperPlugin";
import { FirstPersonPlugin } from "../../../game/plugins/firstperson/FirstPersonPlugin";
import { TouchControlsPlugin } from "../../../game/plugins/touchcontrols/TouchControlsPlugin";
import { GameFrame317Plugin } from "../../../game/plugins/gameframe317/GameFrame317Plugin";
import { PortraitModePlugin } from "../../../game/plugins/portraitmode/PortraitModePlugin";
import { GpuPlugin } from "../../../game/plugins/gpu/GpuPlugin";
import { PerformancePlugin } from "../../../game/performance/PerformancePlugin";
import { ShaderFxPlugin } from "../../../game/plugins/shaderfx/ShaderFxPlugin";
import { RealWeatherPlugin } from "../../../game/plugins/realweather/RealWeatherPlugin";
import { GroundItemsConfig } from "../../../game/plugins/grounditems/GroundItemsConfig";
import { GroundItemsPlugin } from "../../../game/plugins/grounditems/GroundItemsPlugin";
import { GroundMarkerPlugin } from "../../../game/plugins/groundmarkers/GroundMarkerPlugin";
import { MultiLinesPlugin } from "../../../game/plugins/multilines/MultiLinesPlugin";
import { HdPlugin } from "../../../game/plugins/hd/HdPlugin";
import { IdleNotifierPlugin } from "../../../game/plugins/idlenotifier/IdleNotifierPlugin";
import { ImplingsPlugin } from "../../../game/plugins/implings/ImplingsPlugin";
import { InteractHighlightConfig } from "../../../game/plugins/interacthighlight/InteractHighlightConfig";
import { InteractHighlightPlugin } from "../../../game/plugins/interacthighlight/InteractHighlightPlugin";
import { InventoryTagsPlugin } from "../../../game/plugins/inventorytags/InventoryTagsPlugin";
import { RunePouchPlugin } from "../../../game/plugins/runepouch/RunePouchPlugin";
import { ItemStatsPlugin } from "../../../game/plugins/itemstats/ItemStatsPlugin";
import { ItemPricesPlugin } from "../../../game/plugins/itemprices/ItemPricesPlugin";
import { ItemRarityPlugin } from "../../../game/plugins/itemrarity/ItemRarityPlugin";
import { MenuSwapperPlugin } from "../../../game/plugins/menuswapper/MenuSwapperPlugin";
import { keepMenuSwapperForSavedSwaps } from "../../../game/plugins/menuswapper/migrateMenuSwapper";
import { DoorKickerPlugin } from "../../../game/plugins/doorkicker/DoorKickerPlugin";
import { MonsterExaminePlugin } from "../../../game/plugins/monsterexamine/MonsterExaminePlugin";
import { InventorySetupsPlugin } from "../../../game/plugins/inventorysetups/InventorySetupsPlugin";
import { LootTrackerPlugin } from "../../../game/plugins/loottracker/LootTrackerPlugin";
import { NotesConfig } from "../../../game/plugins/notes/NotesPlugin";
import { ObjectIndicatorsPlugin } from "../../../game/plugins/objectindicators/ObjectIndicatorsPlugin";
import { NpcIndicatorsPlugin } from "../../../game/plugins/npcindicators/NpcIndicatorsPlugin";
import { PlayerIndicatorsPlugin } from "../../../game/plugins/playerindicators/PlayerIndicatorsPlugin";
import { NotesPlugin } from "../../../game/plugins/notes/NotesPlugin";
import { StatusBarsPlugin } from "../../../game/plugins/statusbars/StatusBarsPlugin";
import { StretchedModePlugin } from "../../../game/plugins/stretchedmode/StretchedModePlugin";
import { PrayerPlugin } from "../../../game/plugins/tabreorder/PrayerPlugin";
import { FairyRingPlugin } from "../../../game/plugins/fairyring/FairyRingPlugin";
import { PuzzleSolverPlugin } from "../../../game/plugins/puzzlesolver/PuzzleSolverPlugin";
import { PestControlPlugin } from "../../../game/plugins/pestcontrol/PestControlPlugin";
import { SpellbookPlugin } from "../../../game/plugins/tabreorder/SpellbookPlugin";
import { TimersPlugin } from "../../../game/plugins/statustimer/TimersPlugin";
import { LegacyTileMarkersConfig } from "../../../game/plugins/tilemarkers/migrateTileMarkers";
import { TileMarkersPlugin } from "../../../game/plugins/tilemarkers/TileMarkersPlugin";
import { TilePacksPlugin } from "../../../game/plugins/tilepacks/TilePacksPlugin";
import { XpTrackerPlugin } from "../../../game/plugins/xptracker/XpTrackerPlugin";
import { XpGlobesPlugin } from "../../../game/plugins/xpglobes/XpGlobesPlugin";
import { CustomXpDropsPlugin } from "../../../game/plugins/customxpdrops/CustomXpDropsPlugin";
import { GuidePlugin } from "../../../game/plugins/optimalquestguide/GuidePlugin";
import { ShortestPathPlugin } from "../../../game/plugins/shortestpath/ShortestPathPlugin";
import { AgilityTrackerPlugin } from "../../../game/plugins/agilitytracker/AgilityTrackerPlugin";
import { GatheringTrackerPlugin } from "../../../game/plugins/gatheringtracker/GatheringTrackerPlugin";
import { SlayerTrackerPlugin } from "../../../game/plugins/slayertracker/SlayerTrackerPlugin";
import type { LegacyConfigMigration } from "../../impl/LegacyConfigMigration";
import { migrateGroundItemsConfig } from "../../../game/plugins/grounditems/migrateGroundItems";
import { TooltipPlugin } from "../ui/overlay/tooltip/TooltipOverlay";
import { OsrsTranslatePlugin } from "../../../game/plugins/osrstranslate/OsrsTranslatePlugin";
import { ConfigPlugin } from "./config/ConfigPlugin";
import type { PluginClass } from "./Plugin";

/** Static core plugin list (RuneLite's `PluginManager.loadCorePlugins`). */
export const CORE_PLUGINS: ReadonlyArray<PluginClass> = [
    ConfigPlugin,
    VoiceChatPlugin,
    HdPlugin,
    FirstPersonPlugin,
    TouchControlsPlugin,
    PortraitModePlugin,
    GameFrame317Plugin,
    GroundItemsPlugin,
    LootTrackerPlugin,
    InventorySetupsPlugin,
    DoorKickerPlugin,
    InteractHighlightPlugin,
    GroundMarkerPlugin,
    MultiLinesPlugin,
    TileMarkersPlugin,
    TilePacksPlugin,
    MenuSwapperPlugin,
    // After Menu Swapper: its "Inventory tag" submenu joins the swapped menu.
    InventoryTagsPlugin,
    ItemStatsPlugin,
    ItemPricesPlugin,
    ItemRarityPlugin,
    RunePouchPlugin,
    BankTagsPlugin,
    // After Bank Tags: its tag tab title is set before the value joins it.
    BankPlugin,
    // After Bank Tags: it registers its "clue" tags with Bank Tags' TagManager.
    ClueScrollPlugin,
    CombatLevelPlugin,
    MonsterExaminePlugin,
    NotesPlugin,
    NpcIndicatorsPlugin,
    PlayerIndicatorsPlugin,
    ImplingsPlugin,
    ObjectIndicatorsPlugin,
    ChatNotificationsPlugin,
    ChatPastePlugin,
    // Not order-sensitive; it only ever intercepts the browser's own navigation.
    ExitGuardPlugin,
    TimestampPlugin,
    ChatFilterPlugin,
    // Rewrites drawn text only; after the chat plugins, whose chatbox callbacks it shares.
    OsrsTranslatePlugin,
    AnimationSmoothingPlugin,
    TimersPlugin,
    StatusBarsPlugin,
    RegenMeterPlugin,
    PingGrapherPlugin,
    RunEnergyPlugin,
    TickCounterPlugin,
    IdleNotifierPlugin,
    SpellbookPlugin,
    PrayerPlugin,
    PestControlPlugin,
    CharactersPlugin,
    FairyRingPlugin,
    PuzzleSolverPlugin,
    StretchedModePlugin,
    GpuPlugin,
    PerformancePlugin,
    DistantWorldPlugin,
    ShaderFxPlugin,
    RealWeatherPlugin,
    CameraPlugin,
    IsometricCameraPlugin,
    ImmersiveRoofsPlugin,
    WasdCameraPlugin,
    // After WASD Camera, which it switches off while it is on.
    KeyRemappingPlugin,
    QuestHelperPlugin,
    XpTrackerPlugin,
    XpGlobesPlugin,
    CustomXpDropsPlugin,
    AgilityTrackerPlugin,
    GatheringTrackerPlugin,
    SlayerTrackerPlugin,
    GuidePlugin,
    ShortestPathPlugin,
    // After VoiceChatPlugin: while voice chat holds the chatbox Report button, its clicks are voice's.
    BugReportPlugin,
    DiagnosticsPlugin,
    MouseHighlightPlugin,
    WikiPlugin,
    // Last: draws the tooltips the plugins above add (RuneLite's TooltipOverlay).
    TooltipPlugin,
];

/** Legacy `osrs.plugin.*.v1` localStorage blobs to fold into rl.config. */
export const LEGACY_CONFIG_MIGRATIONS: ReadonlyArray<LegacyConfigMigration> = [
    {
        name: "grounditems",
        legacyKey: "osrs.plugin.ground_items.v1",
        config: GroundItemsConfig,
        fieldMap: { rightClickHidden: "deprioritizeHiddenItems", despawnTimerMode: "groundItemTimers" },
        enabledKey: "grounditemsplugin",
        migrate: migrateGroundItemsConfig,
    },
    {
        name: "interacthighlight",
        legacyKey: "osrs.plugin.interact_highlight.v1",
        config: InteractHighlightConfig,
        enabledKey: "interacthighlightplugin",
    },
    {
        name: "tilemarkers",
        legacyKey: "osrs.plugin.tile_markers.v1",
        // Into the old keys; migrateTileMarkersConfig then moves them to Tile Indicators'.
        config: LegacyTileMarkersConfig,
        enabledKey: "tilemarkersplugin",
    },
    {
        name: "animationsmoothing",
        config: AnimationSmoothingConfig,
        legacyKey: "osrs.plugin.animation_smoothing.v1",
        enabledKey: "animationsmoothingplugin",
    },
    {
        name: "attacktimer",
        legacyKey: "osrs.plugin.attack_timer.v1",
        enabledKey: "attacktimerplugin",
    },
    {
        name: "vengeancetimer",
        legacyKey: "osrs.plugin.vengeance_timer.v1",
        enabledKey: "vengeancetimerplugin",
    },
    {
        name: "poisontimer",
        legacyKey: "osrs.plugin.poison_timer.v1",
        enabledKey: "poisontimerplugin",
    },
    {
        name: "freezetimer",
        legacyKey: "osrs.plugin.freeze_timer.v1",
        enabledKey: "freezetimerplugin",
    },
    {
        name: "hd",
        legacyKey: "xrsps.plugin.hd.enabled",
        enabledKey: "hdplugin",
    },
    {
        name: "menuswapper",
        legacyKey: "osrs.plugin.menu_swapper.v1",
        enabledKey: "menuentryswapper",
        migrate: keepMenuSwapperForSavedSwaps,
    },
    {
        name: "notes",
        legacyKey: "osrs.plugin.notes.v1",
        config: NotesConfig,
        enabledKey: "notesplugin",
        ignore: ["notes"],
    },
    {
        name: "notes-sidebar",
        legacyKey: "osrs.sidebar.notes",
        config: NotesConfig,
        rawStringAs: "notes",
    },
];
