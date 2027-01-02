import { clientNow } from "../common/utils/ClientClock";
import { replayRequested } from "../replay/ReplayUrl";
import { interfacePreload } from "../widgets/custom/InterfacePreload";
import { waitForAssets } from "../custom/PluginAssets";
import { recorder } from "../common/debug/FrameRecorder";
import { ObjStackability } from "../rs/config/objtype/ObjStackability";
import { toggleDisplayFps } from "./performance/DisplayFps";
import {
    DEFAULT_BACKGROUND_FPS,
    DEFAULT_FOREGROUND_FPS,
    DEVICE_OPTION_AFK_MINUTES,
    DEVICE_OPTION_BACKGROUND_FPS,
    DEVICE_OPTION_FOREGROUND_FPS,
    DEVICE_OPTION_FULLSCREEN,
    DEVICE_OPTION_VIEW_DISTANCE,
    applyTouchGameOption,
    chooseViewDistance,
    foregroundFpsCap,
    forgetSavedLoginDefaults,
    fullscreenChange,
    loadSavedAfkMinutes,
    loadSavedBackgroundFps,
    loadSavedForegroundFps,
    loadSavedFullscreen,
    saveAfkMinutes,
    saveFullscreen,
    saveBackgroundFps,
    saveForegroundFps,
    viewDistanceChosen,
} from "./settings/allSettingsClient";
import { GearTextureLoader } from "../custom/items/GearTextureLoader";
import { subscribePluginMessages } from '../network/serverConnection/domain/pluginMessages';
import { receiveActorVisual } from '../render/gfx/ActorVisuals';
import { AGILITY_HELPER_HIGHLIGHT_OBSTACLES_ENABLED, HELPER_AGILITY_HIGHLIGHTED_COURSE } from "@runelite/api/gameval/VarbitID";
import { retainedInventory, stopInventoryTransmit } from "./sync/InventoryStopTransmit";
import { openClientUrl } from "../common/openUrl";
import { applyNpcSpecificEffect } from "./sync/NpcSpecificEffects";
import { applyGlobalNpcHeadIcons, applyNpcSpecificHeadIcon } from "./sync/NpcHeadIcons";
import { createNpcEcs, type NpcGraphicsEcs } from "./ecs/createNpcEcs";
import { initializeWidgetItemModel } from "../widgets/WidgetItemModel";
import { LISTENED_CLAN_TYPE, OWN_CLAN_TYPE } from "../common/social/Clans";
import { setClanMotifEnumLoader, setLocalClanOutfit } from "../common/social/ClanMotif";
import type { MinimapGeometry, SceneGeometry } from "./scene/SceneGeometry";
import { type MinimapFloor, MinimapFloorStore } from "./scene/MinimapFloorStore";
import type { IndexedSprite } from "../rs/sprite/IndexedSprite";
import { vec3 } from "gl-matrix";
import { closeOpenModal, hasOpenModal } from "./widgets/input/widgetKeyboardInput";
import { getNpcMenuActions } from "./menu/WorldMenuBuilder";
import { handleCommandShortcut } from "./chat/commandShortcuts";
import { handleChatIconsPluginMessage, redrawChatInputLine } from "./chat/liveChatIcons";

import { directionToDelta } from "../common/Direction";
import { ChatMessageType } from "../common/chat/ChatMessageType";
import type { ProjectileLaunch } from "../common/projectiles/ProjectileLaunch";
import { buildSelectedSpellPayload } from "../common/spells/selectedSpellPayload";
import {
    INTERFACE_ACHIEVEMENT_DIARY_ID,
    INTERFACE_QUEST_LIST_ID,
    SIDE_JOURNAL_GROUP_ID,
} from "../common/ui/sideJournal";
import {
    isIos,
    isMobileChatKeyboardFocused,
    isMobileMode,
    isTouchDevice,
    tooltipsEnabledByDefault,
} from "../common/utils/DeviceUtil";
import { clamp } from "../common/utils/MathUtil";
import { MINIMAP_STATE } from "../runelite/api/gameval/VarbitID";
import {
    BLUE_FIRE,
    FIRE,
    GREEN_FIRE,
    RED_FIRE,
    TRAIL_PURPLE_FIRE,
    TRAIL_WHITE_FIRE,
} from "../runelite/api/gameval/ObjectID";
import {
    TRANSMIT_VARPS,
    VARBIT_LEAGUE_MAGIC_MASTERY,
    VARBIT_LEAGUE_MELEE_MASTERY,
    VARBIT_LEAGUE_RANGED_MASTERY,
    VARBIT_LEAGUE_RELIC_1,
    VARBIT_LEAGUE_RELIC_2,
    VARBIT_LEAGUE_RELIC_3,
    VARBIT_LEAGUE_RELIC_4,
    VARBIT_LEAGUE_RELIC_5,
    VARBIT_LEAGUE_RELIC_6,
    VARBIT_LEAGUE_RELIC_7,
    VARBIT_LEAGUE_RELIC_8,
    VARBIT_ROOF_REMOVAL,
    VARBIT_ACTIVE_SPELLBOOK,
    VARBIT_FOLLOWEROPS_DEPRIORITISED,
    VARBIT_HOTKEY_CANNOT_CLOSE_SIDEPANEL,
    VARBIT_KEYBINDING_ESC_TO_CLOSE,
    VARP_SETTINGS_MOBILE_4,
    VARP_NPC_HIGHLIGHT_SETTINGS,
    VARP_TILE_HIGHLIGHT_SETTINGS,
    VARP_DESKTOP_TILE_HIGHLIGHT_SETTINGS,
    VARBIT_CAMERA_ZOOM_MOUSE_DISABLED,
    VARBIT_MINIMENU_LONG_PRESS,
    VARBIT_MOUSECAM_DISABLED,
    VARBIT_WORLDSWITCHER_DISABLE_CONFIRMATION,
    VARBIT_STAMINA_ACTIVE,
    VARC_ACTIVE_TAB,
    VARP_AREA_SOUNDS_VOLUME,
    VARP_ATTACK_STYLE,
    VARP_MAP_FLAGS_CACHED,
    VARP_MASTER_VOLUME,
    VARP_MOUSE_BUTTONS,
    VARP_MUSIC_VOLUME,
    VARP_OPTION_ATTACK_PRIORITY_NPC,
    VARP_OPTION_ATTACK_PRIORITY_PLAYER,
    VARP_OPTION_RUN,
    VARP_SOUND_EFFECTS_VOLUME,
} from "../common/vars";

import {
    getDefaultServerAddress,
    getDefaultServerName,
    getDefaultServerSecure,
    isDebugIdEnabled,
    isMapEditorUrl,
} from "../config/clientEnv";
import {
    type BankServerUpdate,
    getClientCycle,
    getCurrentTick,
    getServerTickPhaseNow,
    isServerConnected,
    sendFriendsChatAction,
    sendGroundItemAction,
    sendIfTriggerOpLocal,
    sendInventoryMove,
    sendInventoryUse,
    sendInventoryUseOn,
    sendNpcOption,
    sendPlayerOption,
    sendVarpTransmit,
    sendWidgetAction,
    sendWidgetClose,
    setClientCycleProvider,
    subscribeAnim,
    subscribeBank,
    subscribeChatMessages,
    subscribeCollectionLog,
    subscribeCombat,
    subscribeDisconnect,
    subscribeGroundItems,
    subscribeClans,
    subscribeFriendsChat,
    subscribeHandshake,
    subscribeInventory,
    subscribeNotifications,
    subscribeNpcInfo,
    subscribeNpcSpecificEffects,
    subscribePlayJingle,
    subscribePlaySong,
    subscribePlayerSync,
    subscribeMovementPosition,
    sendMovementInput,
    subscribeRebuildNormal,
    subscribeRebuildRegion,
    subscribeRebuildWorldEntity,
    subscribeReconnectFailed,
    subscribeRunEnergy,
    subscribeServerPath,
    subscribeShop,
    subscribeSkills,
    subscribeSound,
    subscribeSpellResults,
    subscribeSpot,
    subscribeTick,
    subscribeTrade,
    subscribeWelcome,
    subscribeWidgetEvents,
    subscribeWorldEntityInfo,
} from "../network/ServerConnection";
import type { WorldEntityInfoPayload } from "../network/ServerConnection";
import { onClientPreferencesChangedElsewhere } from "./preferences";
import { sendSetHeading } from "../network/serverConnection/outgoing/movement";
import type {
    CollectionLogServerPayload,
    HitsplatServerPayload,
    InventoryServerUpdate,
    NpcInfoPayload,
    ShopWindowState,
    SpellResultPayload,
    SpotAnimationPayload,
    TradeWindowState,
    WidgetActionClientPayload,
} from "../network/ServerConnection";
import {
    sendEmote as netSendEmote,
    sendBankCustomQuantity,
    LOGIN_FLAG_RECONNECT,
    LOGIN_FLAG_REMEMBER,
    LOGIN_FLAG_SESSION,
    LOGIN_FLAG_TOKEN,
    disposeServerConnection,
    forgetRememberedLogin,
    getSessionLoginFlags,
    sendHandshake,
    sendLogin,
    sendInteractStop,
    sendLogout,
    sendResumeNameDialog,
    sendResumeStringDialog,
    sendTradeAccept,
    sendTradeConfirmAccept,
    sendTradeConfirmDecline,
    sendTradeDecline,
    sendTradeOffer,
    sendTradeRemove,
    subscribeLogoutResponse,
    suppressReconnection,
} from "../network/ServerConnection";
import {
    getLastUrl,
    registerAnimDebugProvider,
    setServerUrl,
    subscribeProjectiles,
} from "../network/ServerConnection";
import { ClientPacketId, createPacket, queuePacket, flushPackets } from "../network/packet";
import { WebGLMapSquare } from "../render/WebGLMapSquare";
import { withSeatedActions } from "../content/Seats";
import { withClientSpotAnims } from "../render/gfx/clientGraphics";
import type { MinimapIcon } from "../render/loader/SdMapData";
import { type NpcInstance, npcOwnerMapId } from "../render/npc/NpcRenderTemplate";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { SoundEffectLoader } from "../rs/audio/SoundEffectLoader";
import { audioDecoder } from "./audio/AudioDecoder";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { ConfigType } from "../rs/cache/ConfigType";
import { IndexType } from "../rs/cache/IndexType";
import { CacheLoaderFactory, getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { getPlayerTypeInfo } from "../rs/chat/PlayerType";
import { BasTypeLoader } from "../rs/config/bastype/BasTypeLoader";
import { DbRepository } from "../rs/config/db/DbRepository";
import { IdkTypeLoader } from "../rs/config/idktype/IdkTypeLoader";
import { LocTypeLoader } from "../rs/config/loctype/LocTypeLoader";
import {
    ArchiveMapElementTypeLoader,
    type MapElementTypeLoader,
} from "../rs/config/meltype/MapElementTypeLoader";
import type { NpcType } from "../rs/config/npctype/NpcType";
import { NpcTypeLoader } from "../rs/config/npctype/NpcTypeLoader";
import { ObjModelLoader } from "../rs/config/objtype/ObjModelLoader";
import { ObjTypeLoader, PostProcessedObjTypeLoader } from "../rs/config/objtype/ObjTypeLoader";
import { EquipToDisplaySlot, EquipmentSlot } from "../rs/config/player/Equipment";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { uploadForumAvatar } from "./ForumAvatar";
import type { SeqSoundEffect, SeqType } from "../rs/config/seqtype/SeqType";
import { SeqTypeLoader } from "../rs/config/seqtype/SeqTypeLoader";
import { SpotAnimTypeLoader } from "../rs/config/spotanimtype/SpotAnimTypeLoader";
import { VarManager } from "../rs/config/vartype/VarManager";
import { chatHistory, isOverheadChatFiltered } from "../rs/cs2/ChatHistory";
import { addExaminePriceLine, EXAMINE_PRICE_ALCH_VARBIT, EXAMINE_PRICE_GE_VARBIT } from "./examinePrice";
import { itemExamineText } from "./itemExamine";
import { alchemyValues, guidePrice, itemPricesPending } from "../network/serverConnection/domain/itemPrices";
import { FriendLoginUpdates, friendLoginNoticesShown } from "./chat/FriendLoginUpdates";
import { Cs2Vm, ScriptArgMagic, type ScriptEvent, createScriptEvent } from "../rs/cs2/Cs2Vm";
import { minMenuSnapshot } from "../rs/cs2/minimenu";
import { orderSocialSnapshot } from "../rs/cs2/SocialSort";
import { openChatboxSearch, setSpawnSearch } from "../rs/cs2/spawnSearch";
import { Opcodes as Cs2Opcodes } from "../rs/cs2/Opcodes";
import { BitmapFont } from "../rs/font/BitmapFont";
import { breakTextLines } from "../rs/font/breakTextLines";
import { resolveTextTemplates } from "../rs/font/textTemplates";
import { encodeInteractionIndex } from "../rs/interaction/InteractionIndex";
import { Inventory, InventorySlotInput } from "../rs/inventory/Inventory";
import type { InventorySlot } from "../rs/inventory/Inventory";
import {
    MapFileIndex,
    getMapIndexFromTile,
    getMapPlaneId,
    getMapSquareId,
} from "../rs/map/MapFileIndex";
import { WorldMapState } from "../rs/map/WorldMapArea";
import { SeqFrameLoader } from "../rs/model/seq/SeqFrameLoader";
import type { SkeletalSeqLoader } from "../rs/model/skeletal/SkeletalSeqLoader";
import { SkillId } from "../rs/skill/skills";
import { TextureLoader } from "../rs/texture/TextureLoader";
import { faceAngleRs } from "../rs/utils/rotation";
import { npcAddedRotation } from "./utils/rotation";
import { getOsrsInterfaceScalingPercent, setOsrsInterfaceScalingPercent } from "../ui/UiScale";
import { isMobileClient } from "../rs/cs2/ClientType";
import {
    DEVICE_OPTION_SCREEN_BRIGHTNESS,
    gammaFromScreenBrightness,
    loadScreenBrightness,
    normalizeScreenBrightness,
    saveScreenBrightness,
    applyPaletteBrightness,
    WorkerPaletteSync,
} from "../ui/ScreenBrightness";
import {
    setHelmSteeringHandler,
    setNpcExamineIdResolver,
    setSpellSelectionClearHandler,
    setSpellSelectionResolver,
} from "../ui/menu/MenuAction";
import { type SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { MenuOpcode, MenuState } from "../ui/menu/MenuState";
import { isDropTarget, isWidgetUseTarget } from "../widgets/WidgetFlags";
import { markWidgetInteractionDirty } from "../widgets/WidgetInteraction";
import { clearModelFlags } from "../widgets/modelFlags";
import { WidgetManager } from "../widgets/WidgetManager";
import { WidgetSessionManager } from "../widgets/WidgetSessionManager";
import { runWidgetJsOp, setAction } from "../widgets/custom/dynamicWidgets";
import { LOGOUT_GROUP, LOGOUT_TAB, LOGOUT_WORLD_SWITCHER_UID, MEMBERSHIP_NOTICE_WORLD_UID, WORLDSWITCHER_GROUP, WorldSwitcher } from "./worldswitcher/WorldSwitcher";
import { isCurrentServer } from "./worldswitcher/worldList";
import { readLocalStorageItem, writeLocalStorageItem } from "../common/utils/localStorage";
import { openWidgetMenuAt } from "../widgets/gl/ui-input";
import { cleanupInterfaceClickTargets, cleanupWidgetClickTarget, keepCancelSelectionTarget } from "../widgets/gl/widgets-gl";
import { layoutWidgets } from "../widgets/layout/WidgetLayout";
import { sanitizeText } from "../widgets/menu/utils";
import { Js5RangeClient } from "../rs/cache/js5/Js5RangeClient";
import { isJs5CoordinatorMessage } from "../rs/cache/js5/Js5Coordinator";
import { PresenceBitset } from "../rs/cache/js5/PresenceBitset";
import { SparseMemoryStore } from "../rs/cache/store/SparseMemoryStore";
import { CacheList, LoadedCache, getSparsePersistence, startSparsePrefetch } from "./Caches";
import { Camera, CameraView, ProjectionType } from "./Camera";
import {
    ClientState,
    DEFAULT_SCREEN_HEIGHT,
    DEFAULT_SCREEN_WIDTH,
    MOUSE_CROSS_YELLOW,
} from "./ClientState";
import { type ChatRequest, chatRequestOption, chatRequestSlot } from "./chatRequests";
import { GameRenderer } from "./GameRenderer";
import { OsrsRendererType, createRenderer } from "./GameRenderers";
import { InputManager } from "./InputManager";
import { MapManager } from "./MapManager";
import { PlayerAnimController } from "./PlayerAnimController";
import {
    type TransmitCycles,
    getTransmitCycles,
    isTransmitProcessingNeeded,
    markChatTransmit,
    markClanChannelTransmit,
    markClanSettingsTransmit,
    markClanTransmit,
    markFriendTransmit,
    markInvTransmit,
    markStockTransmit,
    markMiscTransmit,
    markStatTransmit,
    markVarTransmit,
    markWidgetsLoaded,
    resetTransmitCycles,
    resetTransmitDirtyFlags,
} from "./TransmitCycles";
import { AudioVarpController } from "./audio/AudioVarpController";
import { MusicSystem } from "./audio/MusicSystem";
import { AmbientSoundCollector } from "./audio/AmbientSoundCollector";
import { type SequenceSoundContext, SoundEffectSystem } from "./audio/SoundEffectSystem";
import { ChatTextMetrics } from "./chat/ChatTextMetrics";
import { cancelTouchDrag, touchDragAt } from "./widgets/input/widgetTouchDrag";
import { MobileChatKeyboard } from "./chat/MobileChatKeyboard";
import { KeyboardButtonProbe } from "./chat/keyboardButtonProbe";
import { keyboardMenuEntryAt } from "./chat/keyboardMenuTarget";
import { closeMenuForLongPress, isOffOpenMenu } from "../widgets/gl/choose-option";
import { keyboardTapKindAt, pendingKeyboardTapFor, type KeyboardTapKind } from "./chat/keyboardTap";
import { collectInputWidgetsAtPoint } from "./widgets/interaction/widgetClickProbe";
import { isChatboxClickThroughActive } from "./widgets/interaction/chatboxClickThrough";
import { CombatOptionsController } from "./combat/CombatOptionsController";
import { HitsplatFlushController } from "./combat/HitsplatFlushController";
import { ClientScriptLoader } from "./cs2/ClientScriptLoader";
import type { GroundItemsServerPayload } from "../network/serverConnection/types/messages";
import { ClientGroundItemStack, GroundItemStore } from "./data/ground/GroundItemStore";
import { PlayerEcs } from "./ecs/PlayerEcs";
import { ModelHighlightManager } from "./highlights/ModelHighlightManager";
import { EntityOverlayManager } from "./highlights/EntityOverlayManager";
import { retireNpcHighlight, syncNpcHighlightName } from "./highlights/npcHighlightDraw";
import { clientOwnedOps } from "./menu/ClientOwnedOps";
import { TileHighlightManager } from "./highlights/TileHighlightManager";
import { TileTriggers } from "./highlights/TileTriggers";
import { PlayerInteractionSystem } from "./interactions/PlayerInteractionSystem";
import { IProjectileManager } from "./interfaces/IProjectileManager";
import {
    GameState,
    type LoginAction,
    LoginActions,
    LoginErrorCode,
    LoginIndex,
    LoginRenderer,
    LoginState,
    isLoginMusicState,
    shouldFadeOutLoginMusicForTransition,
    shouldStartScheduledLoginMusic,
} from "./login";
import { takeUrlLogin } from "./login/urlLogin";
import { NpcMovementSync } from "./movement/NpcMovementSync";
import { ContinuousMovement, type ContinuousMovementRefusal } from "./movement/ContinuousMovement";
import { PlayerMovementSync } from "./movement/PlayerMovementSync";
import { NpcInstanceFlushController } from "./npc/NpcInstanceFlushController";
import { ClientPluginManager } from "./plugins/ClientPluginManager";
import { followedPlace, raisedDeck } from "../content/Hooks";
import { FreeCamera } from "./camera/FreeCamera";
import { setCombatLevel } from "../content/CombatLevel";
import { rowsOf } from "../content/PluginContent";
import { createHelmSteeringDeps, handleTileClick, headingIndexToward, isHeadingTile, steerToHeading } from "./sailing/HelmSteering";
import { headingIndicator } from "./sailing/HeadingIndicator";
import { retryOnMissingGroup } from "../rs/cache/js5/retryOnMissingGroup";
import type { GraphicsDefaults } from "../rs/config/defaults/GraphicsDefaults";
import { interactionModes } from "./InteractionModes";
import { npcOpsVisibility } from "./NpcOpsVisibility";
import { groundObjOpsVisibility } from "./GroundObjOpsVisibility";
import { RuneLite } from "../runelite/client/RuneLite";
import { applyActorUpdate, notifyActorGraphic, notifyActorHitsplat, notifyActorHealth } from "./ActorEventHooks";
import { dispatchMenuAction } from "../ui/menu/menuEvents";
import { setMenuTransform } from "../ui/menu/menuTransforms";
import { ResolveTilePlaneFn } from "./scene/PlaneResolver";
import {
    createSelectedSpellOnGroundItemPacket,
    createSelectedSpellOnLocPacket,
    createSelectedSpellOnNpcPacket,
    createSelectedSpellOnPlayerPacket,
    createSelectedSpellOnWidgetPacket,
} from "./selectedSpellPackets";
import { createBrowserSidebarPersistence } from "./sidebar/BrowserSidebarPersistence";
import { SidebarStore } from "./sidebar/SidebarStore";
import {
    GameStateMachine,
    LoadingRequirement,
    LoadingTracker,
    type StateTransition,
} from "./state";
import { initPlayerSyncHuffman } from "./sync/HuffmanProvider";
import { NpcUpdateDecoder } from "./sync/NpcUpdateDecoder";
import { baseNpcTypeId, registerNpcModelOverride } from "../custom/npcs/NpcModelOverrideRegistry";
import type { NpcModelOverride, NpcTypeCustomisation } from "../custom/npcs/NpcModelOverrideRegistry";
import { applyNpcExactMove } from "./sync/NpcExactMove";
import { applyNpcFaceTile } from "./sync/NpcFaceTile";
import { PlayerSyncManager } from "./sync/PlayerSyncManager";
import type { PlayerSpotAnimationEvent } from "./sync/PlayerSyncTypes";
import { resolveTradeActionQuantity } from "./trade/TradeActionQuantity";
import { clampPlane } from "./utils/PlaneUtil";
import { VarcPersistence } from "./vars/VarcPersistence";
import {
    STANDARD_GAMEFRAME_ROOT,
    isCloseOnOutsideClickModalTarget,
    loadGameframePaneRedirect,
    setRootKeepingModalSize,
} from "./widgets/gameframePanes";
import { NotificationDisplay } from "./widgets/NotificationDisplay";
import { PlayerDesignController } from "./widgets/PlayerDesignController";
import { SpellSelectionController } from "./widgets/SpellSelectionController";
import { applyWildernessHudLayout } from "./widgets/WildernessHud";
import { fitAllSettingsBesideSidePanel } from "./widgets/MobileHudLayout";
import {
    type SelectedSpellInfo,
    type SpellSelectionState,
    WidgetActionRouter,
} from "./widgets/WidgetActionRouter";
import { WidgetInputController } from "./widgets/WidgetInputController";
import { WidgetInteractionController } from "./widgets/WidgetInteractionController";
import { WidgetTransmitProcessor } from "./widgets/WidgetTransmitProcessor";
import { CustomInterfaceRuntime } from "../widgets/custom/CustomInterfaceRuntime";
import { PendingInterfaceUpdates } from "../widgets/custom/PendingInterfaceUpdates";
import { HeldWidgetProperties } from "../widgets/HeldWidgetProperties";
import { clearCustomInterfaces, getCustomInterface, setCustomInterface } from "../common/gamemode/GamemodeContentStore";
import {
    fetchInterfaceDefinition,
    fetchContent,
} from "../network/serverConnection/contentApi";
import { resolveActionWidget, resolveWidgetIdentifiers, inferWidgetOpId, triggeredOpPayload } from "./widgets/widgetActionPayload";
import { isPauseButtonWidget, setMenuObjTypeLookup } from "../widgets/menu/utils";
import { INVENTORY } from "../runelite/api/gameval/InterfaceID";
import { RenderDataWorkerPool } from "./worker/RenderDataWorkerPool";
import { WorldMapController, type WorldMapRenderedIcon } from "./worldMap/WorldMapController";
import type { PluginWorldMapPointEntry, RenderedWorldMapPoint } from "@runelite/client/ui/overlay/worldmap/worldMapLayout";
import type { WorldMapViewport } from "./worldMap/WorldMapTypes";
import { WorldViewManager } from "./worldview/WorldViewManager";
import { keybindingTabFor } from "./keybindingTabs";

const DEVICE_OPTION_INTERFACE_SCALING = 27;

// Escape selects the inventory side panel separately; it is not exposed as a
// configurable keybinding, so it stays hardcoded.
const ESCAPE_TAB_SHORTCUT = 3;

// Enum IDs consumed by the stock tab-switch script (914), per game-frame layout.
const TAB_SWITCH_SCRIPT = 914;
// The side-panel switch script 914 calls: (display enum, tab, the open tab's key closes it, 0).
const TAB_OPEN_SCRIPT = 71;
const AGILITY_OBSTACLE_HIGHLIGHTS_SCRIPT = 5167;
/** Varc MESLAYERMODE (VarClientID): the chatbox input mode. */
const VARC_MESLAYERMODE = 5;
/** Script 2068 (toplevel_keypress): in these chatbox input modes Esc does nothing to the side panel. */
const ESC_IGNORED_MESLAYER_MODES: ReadonlySet<number> = new Set([11, 14, 17, 18]);
/** Script 1205: dismisses an open pop-up (enum_1310's list), returning whether one was there. */
const ESC_POPUP_DISMISS_SCRIPT = 1205;
/** toplevel_osrs_stretch:floater (161:18), where the world map and floating panels mount. */
const FLOATER_CHILD = 18;
/** Server-set widget properties held while their cache interface is not loaded. */
const HELD_WIDGET_ACTIONS: ReadonlySet<string> = new Set([
    "set_text", "set_actions", "set_hidden", "set_model", "set_angle", "set_colour", "set_position", "set_item",
    "set_npc_head", "set_animation", "set_player_head", "set_rotate_speed",
]);
const DEFAULT_ROOT_INTERFACE = 161;
const DEFAULT_DISPLAY_ENUM = 1130;
const DISPLAY_ENUM_BY_ROOT_INTERFACE: Readonly<Record<number, number>> = {
    [DEFAULT_ROOT_INTERFACE]: DEFAULT_DISPLAY_ENUM,
    165: 1132,
    548: 1129,
    164: 1131,
};

// The browser scenery budget can exceed the OSRS simulation scene window.
const MIN_RENDER_DISTANCE = 25;
const MAX_RENDER_DISTANCE = 160;
const DEFAULT_RENDER_DISTANCE = MIN_RENDER_DISTANCE;
const DEFAULT_FPS_LIMIT = 240;
const MOBILE_MAX_RESIDENT_MAPS = 48;
const MAP_SQUARE_SIZE_TILES = 64;
const MAP_SQUARE_CENTER_TO_EDGE_TILES = 32;
const MAX_DEFAULT_MAP_RADIUS = 7;

function deriveMapRadiusFromRenderDistance(renderDistanceTiles: number): number {
    const d = Math.max(0, renderDistanceTiles | 0);
    const r = Math.ceil((d + MAP_SQUARE_CENTER_TO_EDGE_TILES) / MAP_SQUARE_SIZE_TILES);
    return Math.max(0, Math.min(MAX_DEFAULT_MAP_RADIUS, r | 0));
}

function deriveLodDistanceFromRenderDistance(renderDistanceTiles: number): number {
    // Tile-based threshold: keep nearby tiles in full detail.
    return Math.max(0, (renderDistanceTiles | 0) - 2);
}

function clampRenderDistance(value: number): number {
    return clamp(value | 0, MIN_RENDER_DISTANCE, MAX_RENDER_DISTANCE);
}

// Fallback non-scene-base map streaming defaults (used before first authoritative scene base).
// 0 = 1 map, 1 = 3x3, 2 = 5x5.
const DEFAULT_MAP_RADIUS = deriveMapRadiusFromRenderDistance(DEFAULT_RENDER_DISTANCE);
const DEFAULT_LOD_DISTANCE = deriveLodDistanceFromRenderDistance(DEFAULT_RENDER_DISTANCE);

const VARBIT_ACCOUNT_TYPE = 1777;
const VARBIT_POPOUT_OPEN = 13090;
const VARBIT_POPOUT_PANEL_DESKTOP_DISABLED = 13982;
/** The varp holding popout_panel_mobile_enabled (13981) and popout_panel_desktop_disabled (13982). */
const VARP_POPOUT_PANEL_SETTINGS = 3417;
/** Cache script 3938 lays the popout panel out for the mobile toplevel (via 909 and 5355). */
const SCRIPT_MOBILE_POPOUT_LAYOUT = 3938;
/** The popout interface (728) root, mounted at toplevel_osm:popout (601:131). */
const POPOUT_ROOT_UID = (728 << 16) | 0;
const MOBILE_ROOT_INTERFACE_ID = 601;
/** Login bootstrap: script 876 runs 7431 (SETTAPTODROP) and closes the side tab (`varc 171 = -1`). */
const SCRIPT_LOGIN_BOOTSTRAP = 876;
/**
 * Cache script 2359: SETTAPTODROP from varbit 16111, rebuild inventory 149, then the
 * red inventory overlay (2386). All Settings row 413 and the tap-to-drop hotkey already
 * invoke it; a server-only varbit 16111 update does not, and 876 does not hide the overlay
 * after closing the tab.
 */
const SCRIPT_MOBILE_TAP_TO_DROP_REFRESH = 2359;
/** Script 7583 flips tagging varbit 11518 and redraws the slot; it does not install Tag. 7581 does. */
const SCRIPT_NPC_TAGGING_REFRESH = 7581;
/** Script 7587 installs or removes Mark tile from varbit 16112. It returns at once on desktop. */
const SCRIPT_TILE_HIGHLIGHT_REFRESH = 7587;
/** Script 6681 does the same on desktop, from varbit 12342 (All Settings row 112). */
const SCRIPT_DESKTOP_TILE_HIGHLIGHT_REFRESH = 6681;
/** Script 7468 sets the minimenu block modes from the player's own filters, as at login. */
const SCRIPT_MINIMENU_SETTINGS = 7468;
/** Script 6684 rebuilds NPC highlight colour and flags from varbit 14168. */
const SCRIPT_NPC_HIGHLIGHT_STYLE = 6684;
const VARC_CHATBOX_SELECTED_TAB = 41;
/** VarClientID.OSM_CHATBOX_DISABLED: the mobile chatbox is toggled off. */
const VARC_OSM_CHATBOX_DISABLED = 1220;
const ACCOUNT_TYPE_MAIN = 0;
const SCRIPT_HIGHLIGHT_SCREEN_COMPONENT = 2463;
const SCRIPT_HIGHLIGHT_TEXTBOX_DEFAULT = 2465;
// Chatbox search: its title says whether this one is a spawn search, and 138 closes it.
const SCRIPT_CHATBOX_SEARCH = 750;
const SCRIPT_CHATBOX_SEARCH_CLOSE = 138;

// Use shared OSRS rotation scale

/** The account type (an Ironman mode), and the enum of its chat icon tags ("<img=N>"). */
const ACCOUNT_TYPE_VARBIT = 1777;
const ACCOUNT_TYPE_ICON_ENUM = 1894;

/** toplevel_osrs_stretch's pane for the logout tab (161:86), where the World Switcher opens. */
const LOGOUT_TAB_PANE_UID = (161 << 16) | 86;
/** chatbox:chatmodal (162:568), where a dialogue mounts, and the options dialogue (chatmenu, 219). */
const CHATBOX_MODAL_UID = (162 << 16) | 568;
const CHATMENU_GROUP = 219;
const CHATMENU_OPTIONS_UID = (CHATMENU_GROUP << 16) | 1;
/** chatmodal_unclamp: the chatbox modal takes the size of the dialogue in it. */
const VARBIT_CHATMODAL_UNCLAMP = 10670;
/** What the server runs to show an options dialogue: reset the chatbox's background, then fill the options. */
const SCRIPT_CHATBOX_RESET_BACKGROUND = 2379;
const SCRIPT_CHATMENU_OPTIONS = 58;
/** The varp the World Switcher's scripts watch (its sort column and favourites). */
const VARP_WORLDSWITCHER = 477;
/** The varp of "World Switcher confirmation" (varbit 4100 is its bit 26), as the world keeps it. */
const VARP_WORLDSWITCHER_CONFIRMATION = 3075;

const PLAYER_MADE_FIRES = new Set([
    FIRE,
    RED_FIRE,
    GREEN_FIRE,
    BLUE_FIRE,
    TRAIL_WHITE_FIRE,
    TRAIL_PURPLE_FIRE,
]);
const BURNING_LOG_MESH_TIMEOUT_MS = 2000;

type BurningLogMesh = {
    stack: ClientGroundItemStack;
    locId: number;
    shape: number;
    rotation: number;
    expiresAt: number;
};

/** Redraw only a widget's own box when a visual-only change is safe to clip, else its root. */
function invalidateWidgetContent(manager: WidgetManager | undefined, w: any, source?: string): void {
    if (!manager || !w) return;
    const contentManager = manager as any;
    if (typeof contentManager.invalidateWidgetContent === "function") {
        contentManager.invalidateWidgetContent(w, source);
    } else {
        manager.invalidateWidgetRender(w, source);
    }
}

// Taken before anything loads, so the address is clean even when loading fails.
let urlLogin = takeUrlLogin();

export class OsrsClient {
    private static readonly CLIENT_TICK_MS = 20;
    // Maximum amount of client-tick backlog (in ms) we will attempt to simulate.
    // This avoids multi-second/minute "catch-up" after sleep/throttling while still allowing
    // the client tick loop to keep NPC/player step queues drained during normal background
    // timer clamping (commonly ~1000ms intervals).
    private static readonly MAX_CLIENT_TICK_BACKLOG_MS = 2000;
    // Keep a conservative upper bound per slice to avoid long main-thread stalls if the tab is
    // throttled/suspended and then resumes with a large tick debt.
    // /perf: cap catch-up to avoid huge tick bursts after background-tab timer throttling.
    // The official client never tries to "fast forward" thousands of 20ms cycles in one go.
    private static readonly MAX_CLIENT_TICKS_PER_SLICE = 50;

    /** Load the editor only for its opt-in URL. */
    private loadEditModePlugin(): void {
        this.editorLaunching = true;
        document.body.classList.add("map-editor-launching");
        void import("./plugins/editmode/install")
            .then(({ installEditMode }) => {
                installEditMode(this);
            })
            .catch((err) => {
                this.editorLaunching = false;
                document.body.classList.remove("map-editor-launching");
                console.log("[edit-mode-plugin] failed to load", err);
            });
    }

    /** Plugin markers on the world map (Quest Helper's step, RuneLite points via the WorldMapPointManager); the world map draws them. */
    pluginWorldMapPoints?: PluginWorldMapPointEntry[];
    inputManager: InputManager = new InputManager();
    camera: Camera = new Camera(3242, -26, 3202, 245, 1862);

    renderer: GameRenderer;

    cs2Vm!: Cs2Vm;
    fontCache: Map<number, BitmapFont> = new Map();

    private readonly resolvePlayerPlane: ResolveTilePlaneFn = (_tileX, _tileY, plane) =>
        clampPlane(plane);

    // Cache (optional until initCache is called)
    loadedCache?: LoadedCache;
    cacheSystem!: CacheSystem;
    /** On-demand cache group fetcher; set when the cache was loaded sparsely. */
    js5?: Js5RangeClient;
    private js5Coordinator?: BroadcastChannel;
    private js5SweepTimer?: ReturnType<typeof setInterval>;
    private unsubscribeDat2Chunks?: () => void;
    loaderFactory!: CacheLoaderFactory;
    widgetManager!: WidgetManager;
    widgetSessionManager!: WidgetSessionManager;

    textureLoader!: TextureLoader;
    seqTypeLoader!: SeqTypeLoader;
    seqFrameLoader!: SeqFrameLoader;
    skeletalSeqLoader?: SkeletalSeqLoader;
    worldEntityTypeLoader?: import("../rs/config/worldentitytype/WorldEntityTypeLoader").WorldEntityTypeLoader;
    readonly worldViewManager: WorldViewManager = new WorldViewManager();
    spotAnimTypeLoader!: SpotAnimTypeLoader;

    locTypeLoader!: LocTypeLoader;
    mapElementTypeLoader?: MapElementTypeLoader;
    objTypeLoader!: ObjTypeLoader;
    objModelLoader!: ObjModelLoader;
    npcTypeLoader!: NpcTypeLoader;
    soundEffectLoader?: SoundEffectLoader;
    soundEffectSystem?: SoundEffectSystem;
    /** Scenery's looping sounds; each renderer passes it the maps it shows, once per frame. */
    readonly ambientSounds = new AmbientSoundCollector(
        () => this.soundEffectSystem,
        () => this.locTypeLoader,
        () => this.varManager,
    );
    musicSystem?: MusicSystem;

    // Master volume multiplier (0-1, from deviceoption 19)
    // Individual volumes are multiplied by this value
    masterVolume: number = 1;
    // Track individual volume levels (0-1) before master multiplier
    // Default values match enum_981 lookups for varp default of 100 (full volume)
    private _musicVolume: number = 1.0; // enum_981(100) = 100
    _sfxVolume: number = 1.0; // enum_981(100) = 100
    _ambientVolume: number = 1.0; // enum_981(100) = 100

    // Client/Game/Device options storage (for clientoption/gameoption/deviceoption CS2 opcodes)
    // These store engine-level settings like audio volume, brightness, etc.
    clientOptions: Map<number, number> = new Map();
    gameOptions: Map<number, number> = new Map();
    private readonly loginDefaultsForgotten = forgetSavedLoginDefaults();
    // Device option 6 (screen brightness) starts from the saved setting, so the Settings slider
    // shows it.
    deviceOptions: Map<number, number> = new Map([
        [DEVICE_OPTION_SCREEN_BRIGHTNESS, loadScreenBrightness()],
        [DEVICE_OPTION_FOREGROUND_FPS, loadSavedForegroundFps() || DEFAULT_FOREGROUND_FPS],
        [DEVICE_OPTION_BACKGROUND_FPS, loadSavedBackgroundFps() || DEFAULT_BACKGROUND_FPS],
        [DEVICE_OPTION_AFK_MINUTES, loadSavedAfkMinutes()],
        [DEVICE_OPTION_FULLSCREEN, loadSavedFullscreen()],
    ]);
    /** Max background FPS. Undefined keeps the hidden-tab cap of 30. 0 is Unlimited. */
    backgroundFpsLimit?: number;
    /** The palette starts at the saved brightness too, before the first icon is drawn. */
    private readonly paletteSeeded = applyPaletteBrightness(gammaFromScreenBrightness(loadScreenBrightness()));
    /** Minimap and world map tiles are drawn in the map workers, which keep their own palette. */
    private readonly workerPalette = new WorkerPaletteSync(
        (gamma) => this.workerPool.setPaletteBrightness(gamma),
        () => {
            this.clearMinimapImageUrls();
            this.clearWorldMapImages();
        },
    );

    // Client-side gameplay/UI preferences that affect input semantics.
    // Exposed for UI semantics (e.g., tap-to-drop, left-click menu). Shift-click drop is
    // ClientState.shiftClickDrop.
    settings: {
        leftClickOpensMenu: boolean;
        tapToDrop: boolean;
        /** "Scroll wheel can change zoom distance": false while varbit 6357 is set. */
        scrollWheelZoomEnabled: boolean;
    } = {
        leftClickOpensMenu: false,
        tapToDrop: false,
        scrollWheelZoomEnabled: true,
    };
    minimenuBlockModes: number[] = [];
    minimenuOrderEdit: boolean = false;
    minimenuScrollEnabled: boolean = false;

    basTypeLoader!: BasTypeLoader;
    idkTypeLoader!: IdkTypeLoader;

    varManager!: VarManager;
    private readonly varcPersistence: VarcPersistence;

    // Transmit cycles for engine-level event gating
    // See TransmitCycles.ts for documentation on how OSRS gates transmit handlers
    // IMPORTANT: Use getTransmitCycles() to get the global singleton, not createTransmitCycles()!
    // This ensures CLIENTCLOCK opcode and OsrsClient use the same cycleCntr.
    transmitCycles: TransmitCycles = getTransmitCycles();

    // Local player name (from server handshake)
    localPlayerName: string = "";
    localPlayerIsAdmin: boolean = false;
    /** From the login handshake; false = free-to-play world (read by cs1 and MAP_MEMBERS). */
    isMembersWorld: boolean = true;
    private localChatNameIcons: number[] = [];
    private localChatNamePrefix: string = "";
    /** Request lines (trade, challenge, load-out share) by sender: who sent it, what answers it. */
    private readonly chatRequestsByName = new Map<string, ChatRequest>();
    private accountTypeVarbitAvailable?: boolean;

    // ========== Game State ==========
    /** Centralized game state machine */
    readonly stateMachine: GameStateMachine = new GameStateMachine();

    /** Loading requirement tracker for login transitions */
    readonly loadingTracker: LoadingTracker = new LoadingTracker();

    /** Which sidebar panel is open; the buttons are `runeLite.clientToolbar`'s. */
    readonly sidebar: SidebarStore;
    readonly runeLite: RuneLite;
    readonly clientPlugins: ClientPluginManager = new ClientPluginManager();
    readonly modelHighlightManager = new ModelHighlightManager();
    readonly entityOverlayManager = new EntityOverlayManager();
    private highlightedAgilityCourse: number | undefined;
    readonly tileHighlightManager: TileHighlightManager = new TileHighlightManager();
    private readonly tileTriggers = new TileTriggers(this);

    /** Current game state (getter for backwards compatibility) */
    get gameState(): GameState {
        return this.stateMachine.getState();
    }

    // ========== Login System (Instance-based) ==========
    /** Login screen state */
    loginState: LoginState = new LoginState();
    /** Login screen renderer */
    loginRenderer: LoginRenderer = new LoginRenderer();
    /** The World Switcher in the side panel (game/worldswitcher). */
    readonly worldSwitcher: WorldSwitcher = this.createWorldSwitcher();
    /** The logout tab as the server mounted it, kept while the World Switcher is in its pane. */
    private logoutTabMount: any;
    /** The answer to the question the client itself is asking in the chatbox, while it asks. */
    private chatboxQuestion: ((option: number) => void) | undefined;

    mapFileIndex!: MapFileIndex;

    // Model loader for building runtime models (used by player pipeline)
    modelLoader!: import("../rs/model/ModelLoader").ModelLoader;

    isNewTextureAnim: boolean = false;

    // Settings

    // Browser scenery budget in tiles; HD supports up to 160, standard rendering 90.
    renderDistance: number = DEFAULT_RENDER_DISTANCE;
    editorRenderDistance?: number;
    // Map square radius around player to keep loaded (0 = 1 map, 1 = 3x3 grid, 2 = 5x5 grid)
    mapRadius: number = DEFAULT_MAP_RADIUS;
    // OSRS top-level map loader expanded loading level (0..5), 8-tile steps.
    expandedMapLoading: number = 0;
    // Tile distance threshold for switching to LOD geometry.
    lodDistance: number = DEFAULT_LOD_DISTANCE;

    targetFps: number = DEFAULT_FPS_LIMIT;
    mobileEffectiveResolutionScale: number = 1;

    tooltips: boolean = tooltipsEnabledByDefault;
    /**
     * Minimap zoom value (CS2 `minimap_getzoom` / `minimap_setzoom`).
     * OSRS stores the value in the 2..8 range and wheel input moves it by 0.25.
     */
    minimapZoom: number = 4;
    minimapZoomEnabled: boolean = false;
    minimapIconZoomLimit: number = 2;
    /**
     * Runtime flag controlled by CS2 (SETSHOWMOUSEOVERTEXT) to toggle mouseover text display.
     * Default true.
     */
    showMouseOverText: boolean = true;

    /**
     * Mouse camera enabled/disabled (set by the MOUSECAM opcode and varbit 4134).
     * When false, the middle mouse button doesn't turn the camera.
     */
    get mouseCamEnabled(): boolean {
        return this.inputManager.mouseCamEnabled;
    }

    set mouseCamEnabled(enabled: boolean) {
        this.inputManager.mouseCamEnabled = enabled;
        if (!enabled) this.inputManager.mouseWheelDown = false;
    }

    /**
     * Render local player model in the 3D scene (set by RENDERSELF opcode).
     * Default true per OSRS reference.
     */
    renderSelf: boolean = true;

    /** `::displayfps`: shows or hides the frame-rate readout (kept as the Display FPS setting). */
    toggleDisplayFps(): void {
        toggleDisplayFps(this.runeLite.configManager);
    }

    /** True while the first-person plugin renders the local player's arms and equipment. */
    firstPersonArmsVisible: boolean = false;

    /**
     * Mobile feedback ripple effect enabled (set by SETFEEDBACKSPRITE).
     * When true, shows ripple/circle effect on click instead of cross.
     */
    feedbackShowRipple: boolean = false;

    /**
     * Mobile feedback popup text enabled (set by SETFEEDBACKSHOWPOPUPTEXT).
     * When true, shows popup text on action feedback (mobile only).
     */
    feedbackShowPopupText: boolean = false;

    // Track last server-aligned cast spot start tick per player to sync projectile release
    private lastCastSpotStartCycleByPlayer: Map<number, number> = new Map();
    // Track last active spot animation id per player for telemetry parity
    private lastSpotGraphicByPlayer: Map<number, number> = new Map();
    /**
     * Examine "ID:" labels on menu targets (also gates null-name world entries).
     * On in development; disable with REACT_APP_DISABLE_DEBUG_ID=true at build time.
     */
    debugId: boolean = isDebugIdEnabled();

    // State

    menuOpen: boolean = false;
    menuOpenedFrame: number = 0;
    menuJustClosed: boolean = false; // Set when menu closes, cleared after one frame to skip input
    menuKeyboardIndex?: number;
    menuKeyboardSelect: boolean = false;
    menuX: number = -1;
    menuY: number = -1;
    menuTile?: { tileX: number; tileY: number; plane?: number };
    menuEntries: OsrsMenuEntry[] = [];
    // When a right-click (pinned) Choose Option menu is opened, capture the entries
    // at that moment so the list remains stable even if targets move while open.
    menuPinnedEntries?: OsrsMenuEntry[];
    // Track a version counter so cached GL menu entries can detect context changes.
    menuPinnedEntriesVersion: number = 0;
    // Cached GL-friendly entries built when the menu is pinned; reused across frames.
    menuFrozenSimpleEntries?: SimpleMenuEntry[];
    menuFrozenSimpleEntriesVersion: number = 0;
    menuActiveSimpleEntries: SimpleMenuEntry[] = [];
    /** A click-through chat line's options, shown above the world menu opened on `frame`. */
    menuChatLineEntries: { frame: number; entries: SimpleMenuEntry[] } | undefined;
    menuState: MenuState = new MenuState();

    debugText?: string;

    // Hovered tile state (for devoverlay label)
    hoveredTile?: { tileX: number; tileY: number; plane?: number };
    /** RuneLite's getSelectedSceneTile: the tile under the mouse, as Walk here picks it each frame. */
    selectedSceneTile?: { tileX: number; tileY: number; plane?: number };
    hoveredTileScreen?: { x: number; y: number };

    runMode: boolean = true; // Start as run mode to match orb's visual state because run is enabled by default on first login.
    private runEnergyPercent: number = 100; // Run energy 0-100, synced from server
    private runEnergyUnits: number = 10000; // Run energy 0-10000, used by CS2 RUNENERGY opcode
    private playerWeight: number = 0; // Player weight in kg, used by CS2 RUNWEIGHT_VISIBLE opcode
    private specialEnergyPercent: number = 100;
    private specialAttackEnabled: boolean = false;
    /** Flag to prevent varp changes from server sync being sent back to server */
    private _serverVarpSync: boolean = false;

    // Feature toggles
    hoverOverlayEnabled: boolean = false;

    editorLaunching = false;
    editorCameraInput?: (deltaTime: number) => boolean;

    /**
     * Renders the world instead of the login screen while logged out, streaming
     * map squares around the camera rather than a player. Driven by the dev-only
     * edit mode plugin; the render loop reads it every frame.
     */
    scenePreviewEnabled: boolean = false;
    scenePreviewLoadingStartedAt?: number;

    // DevTools: show object id labels per tile
    showObjectTileIds: boolean = false;
    // DevTools: walkable collision devoverlay
    showCollisionOverlay: boolean = false;
    collisionOverlayRadius: number = 12;
    collisionOverlayMode: "tiles" | "edges" | "both" = "tiles";
    // DevTools: show server path waypoints overlay
    showServerPathOverlay: boolean = true;
    private serverPathWaypoints?: { x: number; y: number }[];

    getServerPathWaypoints(): { x: number; y: number }[] | undefined {
        return this.serverPathWaypoints ? this.serverPathWaypoints.slice() : undefined;
    }

    /**
     * Removes waypoints from the front of the path that the player has already walked.
     * Called each tick to keep the debug overlay in sync with player position.
     * Handles running (2 tiles/tick) by finding the player's position in the path
     * and removing all waypoints up to and including it.
     */
    private pruneWalkedWaypoints(): void {
        if (!this.serverPathWaypoints || this.serverPathWaypoints.length === 0) return;
        const serverId = this.controlledPlayerServerId | 0;
        if (!(serverId >= 0)) return;
        const state = this.playerMovementSync?.getState?.(serverId);
        if (!state) return;
        const px = state.tileX | 0;
        const py = state.tileY | 0;
        // Find the furthest waypoint the player has reached (handles running/skipping tiles)
        let removeUpTo = -1;
        for (let i = 0; i < this.serverPathWaypoints.length; i++) {
            const wp = this.serverPathWaypoints[i];
            if ((wp.x | 0) === px && (wp.y | 0) === py) {
                removeUpTo = i;
            }
        }
        // Remove all waypoints up to and including the one the player is on
        if (removeUpTo >= 0) {
            this.serverPathWaypoints.splice(0, removeUpTo + 1);
        }
        // Clear the array reference if empty so overlay knows path is done
        if (this.serverPathWaypoints.length === 0) {
            this.serverPathWaypoints = undefined;
        }
    }

    // Custom world labels rendered as UI overlays (e.g., named markers)
    customLabels: { x: number; y: number; text: string }[] = [];
    customLabelScreens: { x: number; y: number; text: string }[] = [];

    groundItems: GroundItemStore = new GroundItemStore();

    // Pending widget action for input dialogs (Withdraw-X, Deposit-X, etc.)
    // When a CS2 script opens an input dialog, the widget action is deferred until dialog completion
    private pendingInputDialogAction: {
        payload: any;
        option: string;
    } | null = null;
    /** Trade Offer-X/Remove-X action awaiting a native chatbox count dialog. */
    private pendingTradeQuantityAction: {
        action: "offer" | "remove";
        slot: number;
        itemId: number;
        maximum: number;
    } | null = null;

    /** Render-facing state for the native-looking Offer-X/Remove-X chat overlay. */
    isTradeQuantityInputActive(): boolean {
        return this.pendingTradeQuantityAction !== null && this.cs2Vm.inputDialogType > 0;
    }

    isWidgetTextInputActive(): boolean {
        return (this.cs2Vm?.inputDialogType ?? 0) > 1 || this.pendingInputDialogAction !== null ||
            this.pendingTradeQuantityAction !== null || this.customInterfaces?.isSearchFocused() === true;
    }
    // Mobile soft-keyboard bridge.
    private mobileChatKeyboard!: MobileChatKeyboard;
    private playerDesign!: PlayerDesignController;
    private customInterfaces!: CustomInterfaceRuntime;
    private combatOptions!: CombatOptionsController;
    private worldMap!: WorldMapController;
    private widgetInteraction!: WidgetInteractionController;
    private widgetInputController!: WidgetInputController;
    private spellSelectionController!: SpellSelectionController;
    private widgetActionRouter!: WidgetActionRouter;
    private widgetTransmitProcessor!: WidgetTransmitProcessor;
    private audioVarp!: AudioVarpController;
    private notificationDisplay!: NotificationDisplay;

    get dragSourceWidget(): any {
        return this.widgetInteraction?.dragSourceWidget ?? null;
    }
    getWidgetInteractionState(): WidgetInteractionController | undefined { return this.widgetInteraction; }

    set dragSourceWidget(value: any) {
        if (this.widgetInteraction) {
            this.widgetInteraction.dragSourceWidget = value;
        }
    }

    // Script event queues (like OSRS's 3-tier priority system)
    private scriptEvents: ScriptEvent[] = []; // Normal priority
    private scriptEvents2: ScriptEvent[] = []; // Low priority (onTimer)
    private scriptEvents3: ScriptEvent[] = []; // Medium priority (onRelease, onMouseLeave)

    // Client tick loop (20ms cycles). This must continue even when rendering is throttled
    // (e.g., alt-tab / background) so movement queues do not overflow and desync.
    private clientTickLoopRunning: boolean = false;
    private clientTickTimer?: ReturnType<typeof setTimeout>;
    private clientTickLastNowMs: number = 0;
    private clientTickAccumulatedMs: number = 0;
    private loginMusicStartTimer?: ReturnType<typeof setTimeout>;

    // Appearance is server-driven; no client defaults.

    // ECS stores
    npcEcs: NpcGraphicsEcs = createNpcEcs(() => this.renderer, serverId => this.npcHeadIcons.delete(serverId));
    /** The active renderer's scene geometry, for plugins drawing over the scene in 2D. */
    sceneGeometry?: SceneGeometry;
    /** The minimap as last drawn, for plugins marking it. */
    minimapGeometry?: MinimapGeometry;
    /**
     * The rate this player's Hitpoints XP is paid at (the world's times a league's), sent by the
     * server's Hitpoints XP Rate plugin. A Hitpoints gain divided by it is the OSRS-rate gain.
     */
    hitpointsXpRate = 1;
    /**
     * Hitpoints XP the server paid without the rates since the XP drops last read it (a league
     * relic's bonus), which a predicted hit leaves out.
     */
    hitpointsXpUnmultiplied = 0;
    playerEcs: PlayerEcs = new PlayerEcs();
    private continuousMovement?: ContinuousMovement;
    playerAnimController!: PlayerAnimController;
    npcMovementSync!: NpcMovementSync;
    playerMovementSync!: PlayerMovementSync;
    private lastNpcDecodeBase?: { tileX: number; tileY: number; level: number };
    private lastPlayerSyncLocalIndex: number = -1;
    // Client-side interaction controller (facing, follow/trade state)
    playerInteractionSystem: PlayerInteractionSystem = new PlayerInteractionSystem(this);
    // Movement is always server-authoritative (OSRS-like)
    // Server-assigned ID of the player we control
    controlledPlayerServerId: number = -1;
    /** Whether a tile click steers the boat (heading interaction mode at a helm). */
    isHeadingTile: (tileX: number, tileY: number) => boolean = () => false;
    /** Steers the boat to a heading (0-15) clicked on the minimap. */
    steerToHeading: (heading: number) => void = () => {};
    /**
     * OSRS's cam_target: what the follow camera, the scene's centre and the sound listener follow
     * instead of the local player (a spectator's view of a tile or of another player), until
     * cam_reset. A player out of view falls back to the local player.
     */
    cameraTarget:
        | { x: number; y: number; level: number; glide?: { fromX: number; fromY: number; start: number; cycles: number } }
        | { playerServerId: number }
        | { npcServerId: number }
        | { worldEntityIndex: number }
        | undefined;

    /** The camera that the player moves about by itself. */
    readonly freeCamera = new FreeCamera(this);

    /** What the camera looks at in 1/128 tiles (tile centres), or undefined to follow the local player. `height` in tiles, where that isn't the ground. */
    getCameraTargetPosition(): { x: number; y: number; level: number; height?: number } | undefined {
        return this.freeCamera.place() ?? this.getSpectatedPosition();
    }

    /** What the camera follows when the player doesn't move it about: its target, or the local player. */
    getFollowedPosition(): { x: number; y: number; level: number } | undefined {
        return this.getSpectatedPosition() ?? this.positionOf({ playerServerId: this.controlledPlayerServerId });
    }

    /** The camera target's position, or undefined without one. */
    getSpectatedPosition(): { x: number; y: number; level: number } | undefined {
        // Without one of the game, that of a plugin (content/Hooks.ts).
        return this.cameraTarget ? this.positionOf(this.cameraTarget) : followedPlace();
    }

    private positionOf(target: NonNullable<OsrsClient["cameraTarget"]>): { x: number; y: number; level: number } | undefined {
        if ("playerServerId" in target) {
            const index = this.playerEcs.getIndexForServerId(target.playerServerId);
            if (index === undefined) return undefined;
            const x = this.playerEcs.getX(index) | 0;
            const y = this.playerEcs.getY(index) | 0;
            // A player on a boat stands in deck coordinates: where the deck is drawn.
            const worldViewId = this.playerEcs.getWorldViewId?.(index) ?? -1;
            const drawn = worldViewId >= 0
                ? (this.renderer as { projectDeckToWorld?: (entity: number, fineX: number, fineY: number) => { x: number; y: number } | undefined } | undefined)
                    ?.projectDeckToWorld?.(worldViewId, x, y)
                : undefined;
            return { x: Math.round(drawn?.x ?? x), y: Math.round(drawn?.y ?? y), level: this.playerEcs.getLevel(index) | 0 };
        }
        // An NPC (a cutscene's roaming camera NPC), where it's drawn.
        if ("npcServerId" in target) {
            const ecsId = this.npcEcs.getEcsIdForServer?.(target.npcServerId);
            if (ecsId === undefined || ecsId < 0) return undefined;
            const mapId = this.npcEcs.getMapId(ecsId) | 0;
            return {
                x: ((mapId >> 8) << 13) + (this.npcEcs.getX(ecsId) | 0),
                y: ((mapId & 0xff) << 13) + (this.npcEcs.getY(ecsId) | 0),
                level: this.npcEcs.getLevel(ecsId) | 0,
            };
        }
        // A world entity (a boat), where it's drawn.
        if ("worldEntityIndex" in target) {
            const entity = this.worldViewManager.getWorldEntity(target.worldEntityIndex);
            if (!entity) return undefined;
            // The boat the player is aboard (live's camera at the helm): on the player's own floor,
            // so the deck isn't taken for an upper floor.
            const index = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
            const aboard = index !== undefined && (this.playerEcs.getWorldViewId?.(index) ?? -1) === target.worldEntityIndex;
            const level = aboard ? this.playerEcs.getLevel(index!) | 0 : 0;
            return { x: entity.position.x, y: entity.position.z, level };
        }
        const x = target.x * 128 + 64;
        const y = target.y * 128 + 64;
        const glide = target.glide;
        if (!glide || glide.cycles <= 0) return { x, y, level: target.level };
        const t = Math.min(1, Math.max(0, (getClientCycle() - glide.start) / glide.cycles));
        return { x: Math.round(glide.fromX + (x - glide.fromX) * t), y: Math.round(glide.fromY + (y - glide.fromY) * t), level: target.level };
    }
    /** Per-tick active world entity IDs — maintained by WORLDENTITY_INFO packets. */
    activeWorldEntityIds: readonly number[] = [];
    /**
     * Boats despawned in the same update as a new one spawned where they were (a part swapped or
     * a facility built replaces the boat, as live does): each stays drawn until its replacement's
     * deck is built, so the boat doesn't vanish while the new deck loads.
     */
    private readonly replacedWorldEntities = new Map<number, { replacements: number[]; until: number }>();

    // Server-provided animation sequences for the controlled player (idle/walk/run/crawl + optional directional/turn)
    serverPlayerSeqs?: {
        idle?: number;
        walk?: number;
        walkBack?: number;
        walkLeft?: number;
        walkRight?: number;
        turnLeft?: number;
        turnRight?: number;
        run?: number;
        runBack?: number;
        runLeft?: number;
        runRight?: number;
        crawl?: number;
        crawlBack?: number;
        crawlLeft?: number;
        crawlRight?: number;
    };

    combatWeaponCategory: number = 0;
    combatWeaponItemId: number = -1;

    // Track last server-provided local appearance to avoid redundant rebuilds
    private _lastLocalAppearanceKey?: string;

    inventory: Inventory = new Inventory();
    equipment: Inventory = new Inventory(14); // Equipment has 14 slots
    /** Bank container inventory (ID 95) - indexed 0..1409 for CS2 bankmain_build */
    bankInventory: Inventory = new Inventory(1410);
    /** The bank's last contents for plugins: follows bankInventory but keeps them past a stop-transmit. */
    readonly lastKnownBank: Inventory = retainedInventory(this.bankInventory);
    /** Collection log inventory (ID 620) - stores obtained items for CS2 inv_total queries */
    collectionInventory: Inventory = new Inventory(2048);
    /** Shop stock inventory (ID 516) - stores shop items for CS2 inv queries */
    shopInventory: Inventory = new Inventory(300);
    /** Your offered trade items (inventory ID 90 in the cache scripts). */
    tradeOfferInventory: Inventory = new Inventory(28);
    /** The other player's offered items use OSRS's inventory-other offset. */
    tradeOtherOfferInventory: Inventory = new Inventory(28);
    /**
     * Ids of the extra inventories (beyond inv/worn/bank) the server has actually sent. The CS2 VM
     * map is seeded with empty trade/shop/collection inventories at startup, so presence in that
     * map alone does not mean the server sent one; the RuneLite facade reads this set instead.
     */
    // Trade, shop and collection inventories arrive through their own handlers and are never added here, so getItemContainer returns null for those ids.
    readonly serverSentInventoryIds = new Set<number>();
    private tradeState?: TradeWindowState;
    private inventorySeededFromServer: boolean = false;
    private readonly pendingInventoryMovePredictions: Array<{
        before: string;
        after: string;
    }> = [];

    // Track last layout dimensions to avoid re-running layout every frame
    private _lastLayoutWidth: number = 0;
    private _lastLayoutHeight: number = 0;
    private _lastLayoutRootInterface: number = -1;

    // Cap how many object URLs we retain in-memory to prevent growth over time.
    // Cap how many generated minimap object URLs we retain in-memory to prevent growth over time.
    static readonly MAX_MINIMAP_URLS = 128;
    static readonly MAX_MINIMAP_URLS_MOBILE = 64;
    minimapImageUrls: Map<number, string> = new Map();
    readonly minimapFloors = new MinimapFloorStore(isTouchDevice ? 64 : 128);
    private mapSceneSprites?: IndexedSprite[];
    private mapScenesRetryAt = 0;
    private minimapImageAccess: Map<number, number> = new Map();

    cameraSpeed: number = 1;
    /** Ignore the server's camera shake (the Camera plugin's "Disable camera shake"). */
    cameraShakeDisabled: boolean = false;

    // Camera behavior
    // When true, disables free-cam and keeps camera focused on Player[0]
    followPlayerCamera: boolean = true;
    // OSRS `camFollowHeight` (world units): height offset from tile height for camera focal Y.
    // Set via CAM_SETFOLLOWHEIGHT/CAM_GETFOLLOWHEIGHT opcodes.
    camFollowHeight: number = 50;
    // Hide-roofs toggle: when true, every plane above the player's plane is hidden.
    // When false, roofs are only removed while the player/camera is inside a building.
    roofsHidden: boolean = true;
    /** Last value of the bit-packed spellbook varbit (base var 439). */
    private lastActiveSpellbook?: number;

    setRoofsHidden(roofsHidden: boolean): void {
        if (this.roofsHidden === roofsHidden) {
            return;
        }
        this.roofsHidden = roofsHidden;
        console.log(`[OsrsClient] Roofs hidden: ${roofsHidden}`);

        if (this.renderer) {
            this.renderer.invalidateRoofState();
            this.widgetManager?.invalidateAll();
        }
    }

    private unsubscribeWidgetEvents?: () => void;
    private pendingInterfaceUpdates = new PendingInterfaceUpdates();
    private pendingInterfaceOpens = new Map<number, { groupId: number }>();
    /**
     * Server sub-interfaces keyed by their standard (161) target uid. OSRS
     * moves these onto the new gameframe's components when the layout changes;
     * keeping the list lets a set_root rebuild the whole frame.
     */
    private readonly serverSubInterfaces = new Map<number, { payload: any }>();
    private readonly gameframePaneRedirects = new Map<
        number,
        Map<number, number> | undefined
    >();
    private handleWidgetPayload?: (payload: any) => void;
    private heldWidgetProperties = new HeldWidgetProperties();
    private unsubscribeNpcInfo?: () => void;
    private unsubscribeNpcSpecificEffects?: () => void;
    private unsubscribeCombat?: () => void;
    private unsubscribePlayerSync?: () => void;
    private unsubscribeSpot?: () => void;
    private unsubscribeSound?: () => void;
    private unsubscribePlaySong?: () => void;
    private unsubscribePlayJingle?: () => void;
    private unsubscribeSpellResults?: () => void;
    private unsubscribePathDebug?: () => void;
    private unsubscribeGroundItems?: () => void;
    private groundItemMeshesPending = false;
    private removedLogs?: ClientGroundItemStack[];
    private readonly burningLogMeshes = new Map<number, BurningLogMesh>();
    private unsubscribeChatMessages?: () => void;
    private unsubscribeFriendsChat?: () => void;
    private readonly friendLoginUpdates = new FriendLoginUpdates();
    private unsubscribeClans?: () => void;
    private unsubscribeSkills?: () => void;
    private unsubscribeRunEnergy?: () => void;
    private unsubscribeNotifications?: () => void;
    private readonly serverSubscriptions: Array<() => void> = [];

    private trackServerSubscription(unsubscribe: () => void): void {
        this.serverSubscriptions.push(unsubscribe);
    }

    private passingOver = false;

    /**
     * While a replay jumps, the ticks it passes over are never seen: the models of their players and ground items are not built.
     * At its end those of who and what is there then are.
     */
    setPassingOver(passingOver: boolean): void {
        if (this.passingOver === passingOver) return;
        this.passingOver = passingOver;
        if (passingOver) return;
        for (const index of this.playerEcs.getAllActiveIndices()) this.buildPlayerModel(index);
        if (this.groundItemMeshesPending) this.refreshGroundItemMeshes();
    }

    private buildPlayerModel(ecsIndex: number): void {
        try {
            this.playerEcs.ensureBaseForIndex(ecsIndex, {
                idkTypeLoader: this.idkTypeLoader,
                objTypeLoader: this.objTypeLoader,
                modelLoader: this.modelLoader,
                textureLoader: this.textureLoader,
                npcTypeLoader: undefined,
                seqTypeLoader: this.seqTypeLoader,
                seqFrameLoader: this.seqFrameLoader,
                skeletalSeqLoader: this.skeletalSeqLoader,
                varManager: this.varManager,
                basTypeLoader: this.basTypeLoader,
            });
        } catch (err) {
            console.warn("[OsrsClient] ensureBaseForIndex failed", err);
        }
    }

    private refreshGroundItemMeshes(): void {
        if (this.passingOver) {
            this.groundItemMeshesPending = true;
            return;
        }
        this.groundItemMeshesPending =
            (this.renderer as any)?.updateGroundItemMeshes?.(this.getGroundItemMeshStacks()) === true;
    }

    private applyGroundItemUpdate(payload: GroundItemsServerPayload): void {
        if (payload?.kind === "delta") {
            for (const stackId of payload.removes ?? []) {
                const stack = this.groundItems.getStackById(stackId);
                if (!stack || !this.objTypeLoader?.load(stack.itemId)?.groundActions?.includes("Light")) continue;
                if (!this.removedLogs) {
                    this.removedLogs = [];
                    // The server sends the consumed log and its fire in one socket message.
                    // Pair them before changing the mesh, while applying store mutations immediately.
                    queueMicrotask(() => {
                        this.removedLogs = undefined;
                        this.refreshGroundItemMeshes();
                    });
                }
                this.removedLogs.push(stack);
            }
        } else {
            if (this.removedLogs) this.removedLogs.length = 0;
            this.burningLogMeshes.clear();
        }
        this.groundItems.update(payload);
        if (!this.removedLogs) this.refreshGroundItemMeshes();
    }

    private pruneBurningLogMeshes(): boolean {
        if (this.burningLogMeshes.size === 0) return false;
        const now = performance.now();
        let changed = false;
        for (const [stackId, { stack, locId, shape, rotation, expiresAt }] of this.burningLogMeshes) {
            const { x, y, level } = stack.tile;
            const fireReady = this.sceneGeometry?.locsAtTile(x, y, level).some(
                (loc) => loc.id === locId && loc.shape === shape && loc.rotation === rotation,
            );
            if (fireReady || now >= expiresAt || this.groundItems.getStackById(stackId)) {
                this.burningLogMeshes.delete(stackId);
                changed = true;
            }
        }
        return changed;
    }

    /** Before WebGL draws, drop any held log whose replacement is in the built scene. */
    updateGroundItemMeshHandoffs(): void {
        if (this.pruneBurningLogMeshes()) this.refreshGroundItemMeshes();
    }

    private editorGroundItemPreview: ClientGroundItemStack[] = [];

    setEditorGroundItemPreview(stacks: ClientGroundItemStack[]): void {
        this.editorGroundItemPreview = stacks;
        this.refreshGroundItemMeshes();
    }

    /** Mesh input only. Menus, labels and plugins continue to read the ground item store. */
    getGroundItemMeshStacks(): ClientGroundItemStack[] {
        this.pruneBurningLogMeshes();
        const stacks = this.groundItems.getDrawnStacks();
        for (const { stack } of this.burningLogMeshes.values()) stacks.push(stack);
        for (const preview of this.editorGroundItemPreview) {
            if (!this.groundItems.getStacksAt(preview.tile.x, preview.tile.y, preview.tile.level)
                .some((stack) => stack.itemId === preview.itemId)) stacks.push(preview);
        }
        return stacks;
    }

    private updateBurningLogMesh(
        tile: { x: number; y: number },
        level: number,
        shape: number,
        locId?: number,
        rotation?: number,
    ): void {
        for (const mesh of this.burningLogMeshes.values()) {
            const { x, y, level: logLevel } = mesh.stack.tile;
            if (x !== tile.x || y !== tile.y || logLevel !== level || mesh.shape !== shape) continue;
            if (mesh.locId !== locId || mesh.rotation !== rotation) mesh.expiresAt = 0;
        }
        const logs = this.removedLogs;
        if (!logs || locId === undefined || rotation === undefined || !PLAYER_MADE_FIRES.has(locId)) return;
        const index = logs.findIndex(
            ({ tile: log }) => log.x === tile.x && log.y === tile.y && log.level === level,
        );
        if (index < 0) return;
        const [stack] = logs.splice(index, 1);
        this.burningLogMeshes.set(stack.id, {
            stack,
            locId,
            shape,
            rotation,
            // A stalled map rebuild must not leave a stale item mesh indefinitely.
            expiresAt: performance.now() + BURNING_LOG_MESH_TIMEOUT_MS,
        });
    }
    // Skills data from server - maps skill ID to {currentLevel, baseLevel, xp}
    private skillsMap: Map<number, { currentLevel: number; baseLevel: number; xp: number }> =
        new Map();
    private playerSyncManager!: PlayerSyncManager;
    private npcUpdateDecoder: NpcUpdateDecoder = new NpcUpdateDecoder();
    private readonly hitsplatFlush: HitsplatFlushController;
    private readonly clientScripts: ClientScriptLoader;
    /** Widget onLoad scripts awaiting a not-yet-streamed cache group. */
    private readonly pendingScriptRetries = new Set<string>();
    private scriptRetryGeneration = 0;
    private readonly chatTextMetrics: ChatTextMetrics;
    private readonly npcInstances: NpcInstanceFlushController;
    /** Overhead icons the server set on NPCs, by server index (they override the type's own). */
    readonly npcHeadIcons = new Map<number, Array<{ archiveId: number; spriteId: number }>>();
    /** Server NPC id -> synthetic render type id for its model and type customisations. */
    private readonly npcModelOverrides = new Map<number, number>();
    /** Server NPC id -> its model customisation (slot swaps, enrage legs). */
    private readonly npcSlotOverrides = new Map<number, NpcModelOverride[]>();
    /** Server NPC id -> its type customisation (models, recolours, name, level: an Echo boss). */
    private readonly npcTypeCustomisations = new Map<number, NpcTypeCustomisation>();

    /** The icon the cache's chat scripts show for the account type (varbit 1777), or -1. */
    private getAccountTypeChatIcon(): number {
        try {
            const accountType = this.varManager.getVarbit(ACCOUNT_TYPE_VARBIT) | 0;
            const enumType = this.loaderFactory?.getEnumTypeLoader()?.load(ACCOUNT_TYPE_ICON_ENUM);
            const index = enumType?.keys?.indexOf(accountType) ?? -1;
            const tag = index >= 0 ? enumType?.stringValues?.[index] : undefined;
            const match = /^<img=(\d+)>$/i.exec(tag ?? "");
            return match ? Number(match[1]) : -1;
        } catch {
            return -1;
        }
    }

    private resolveChatPlayerNameForScript(_scriptId: number): string {
        let baseName = this.localPlayerName ?? "";
        const handshakeName = baseName;
        try {
            const serverId = this.controlledPlayerServerId | 0;
            if (serverId >= 0) {
                const ecsIndex = this.playerEcs.getIndexForServerId(serverId);
                if (ecsIndex !== undefined) {
                    const ecsName = this.playerEcs.getName(ecsIndex);
                    if (typeof ecsName === "string" && ecsName.length > 0) {
                        const handshakeHasIconPrefix = /^<img=\d+>/i.test(handshakeName);
                        const ecsHasIconPrefix = /^<img=\d+>/i.test(ecsName);
                        // Preserve handshake crowns when ECS sync carries a plain display name.
                        baseName =
                            handshakeHasIconPrefix && !ecsHasIconPrefix ? handshakeName : ecsName;
                    }
                }
            }
        } catch {}
        // The chatbox name line (script 223) puts the account type's icon (enum 1894 by varbit
        // 1777, an Ironman's helmet) before chat_playername itself: leave that one out here, or
        // it showed twice once the login sent it as a chat icon.
        const accountTypeIcon = this.getAccountTypeChatIcon();
        const iconPrefix = this.localChatNameIcons
            .filter((icon) => Number.isFinite(icon) && (icon | 0) >= 0 && (icon | 0) !== accountTypeIcon)
            .map((icon) => `<img=${icon | 0}>`)
            .join("");
        const textPrefix = this.localChatNamePrefix || "";
        if (iconPrefix.length === 0 && textPrefix.length === 0) {
            return baseName;
        }
        // Deduplicate leading icon tags when base name already carries crowns from appearance sync.
        const strippedBase = String(baseName).replace(/^(?:<img=\d+>)+/gi, "");
        return `${iconPrefix}${textPrefix}${strippedBase}`;
    }

    constructor(
        readonly workerPool: RenderDataWorkerPool,
        readonly cacheList: CacheList,
        rendererType: OsrsRendererType,
        cache?: LoadedCache,
    ) {
        ClientState.isWorldEntityTile = (tileX, tileY) =>
            this.worldViewManager.isWorldEntityTile(tileX, tileY);
        document.addEventListener(
            "keydown",
            (event) => {
                // A keybind setting waiting for its key takes any key, F-keys included.
                if ((event.target as HTMLElement | null)?.dataset?.capturesKeys) return;
                const left = this.inputManager.offerKey(event);
                if (left === "nothing") event.stopImmediatePropagation();
                // Its character, if that is left, is typed once the canvas gets the event.
                if (left === "nothing" || left === "character") return;
                if (handleCommandShortcut(event, this.isLoggedIn())) return;
                // Capture build-menu chat before tab shortcuts, plugin handlers,
                // or focus on a non-input component can swallow the event.
                const constructionOpen = this.widgetManager?.rootInterface === 458 ||
                    [...(this.widgetManager?.interfaceParents.values() ?? [])]
                        .some((parent) => parent.group === 458);
                // A phone's text field takes letters and Backspace itself: they go where its caret is.
                const editsField = !!(event.target as HTMLElement | null)?.dataset?.mobileChatInput &&
                    (event.key.length === 1 || event.key === "Backspace");
                if (this.isLoggedIn() && constructionOpen && !editsField &&
                    (event.key.length === 1 || ["Enter", "Backspace", "Escape", "Tab", "PageUp", "PageDown"].includes(event.key))) {
                    this.inputManager.onKeyDown(event, true);
                    this.widgetInputController.handleConstructionKeyboardInput();
                    event.stopImmediatePropagation();
                    return;
                }
                // With Key Remapping on, the game's keys come back through onRemappedHotkey.
                if (!this.inputManager.remapsBeforeHotkeys(event)) this.handleHotkeys(event);
            },
            true,
        );
        this.bindFullscreen();
        this.inputManager.onRemappedHotkey = (event) => this.handleHotkeys(event);
        this.bindFreeCameraKeys();
        this.inputManager.onIdleLogout = () => {
            if (this.isLoggedIn()) this.performLogout();
        };
        this.varcPersistence = new VarcPersistence({
            getVarManager: () => this.varManager,
        });
        this.hitsplatFlush = new HitsplatFlushController({
            getRenderer: () => this.renderer,
        });
        this.clientScripts = new ClientScriptLoader({
            getCacheSystem: () => this.cacheSystem,
            getArchivedScript: (id) => this.loaderFactory?.getArchivedFile?.("script", id),
        });
        this.chatTextMetrics = new ChatTextMetrics({
            getCacheSystem: () => this.cacheSystem,
        });
        this.npcInstances = new NpcInstanceFlushController({
            getRenderer: () => this.renderer,
            workerPool: this.workerPool,
            getSeqTypeLoader: () => this.seqTypeLoader,
            getSeqFrameLoader: () => this.seqFrameLoader,
            getNpcTypeLoader: () => this.npcTypeLoader,
            getBasTypeLoader: () => this.basTypeLoader,
        });
        this.varcPersistence.bindPageLifecycle();
        setSpellSelectionClearHandler(() => this.clearSelectedSpell());
        setSpellSelectionResolver((selection) =>
            this.resolveSpellSelectionFromWidget(
                undefined,
                selection.widgetId,
                selection.childIndex,
                selection.itemId,
            ),
        );
        setNpcExamineIdResolver((serverId) => this.resolveNpcExamineTypeId(serverId));
        const helmSteering = createHelmSteeringDeps(this, (heading) => {
            sendSetHeading(heading);
            headingIndicator.onHeadingSet(heading, performance.now());
        });
        setHelmSteeringHandler((worldX, worldY) => {
            // From a raised deck with an arrow the click is that of a walk, and it leaves the yellow arrow of a heading too.
            const entity = helmSteering.getLocalWorldViewId();
            const from = raisedDeck(entity)?.row.arrow ? helmSteering.getWorldEntity(entity)?.position : undefined;
            const heading = from && headingIndexToward(from.x, from.z, worldX * 128 + 64, worldY * 128 + 64);
            if (heading !== undefined) headingIndicator.onHeadingSet(heading, performance.now());
            return handleTileClick(helmSteering, worldX, worldY);
        });
        this.isHeadingTile = (tileX, tileY) => isHeadingTile(helmSteering, tileX, tileY);
        this.steerToHeading = (heading) => steerToHeading(helmSteering, heading);
        const globalState = globalThis as typeof globalThis & {
            DEBUG_PROJECTILES?: boolean;
            DEBUG_PROJECTILES_VERBOSE?: boolean;
            DEBUG_PROJECTILES_TRAJ?: boolean;
            DEBUG_HITSPLATS?: boolean;
            osrsRenderer?: GameRenderer;
            osrsClient?: OsrsClient;
        };
        // Debug logging stays opt-in; set these globals to true when tracing combat visuals.
        try {
            globalState.DEBUG_PROJECTILES = false;
            globalState.DEBUG_PROJECTILES_VERBOSE = false;
            globalState.DEBUG_PROJECTILES_TRAJ = false;
            globalState.DEBUG_HITSPLATS = false;
        } catch {}
        this.renderer = createRenderer(rendererType, this);
        try {
            const mapManager = this.renderer.mapManager;
            mapManager.onMapAdded = (mapX, mapY) => {
                const mapId = getMapSquareId(mapX | 0, mapY | 0);
                // Always re-mark for NPC refresh when a map is (re)loaded.
                // A door/loc reload can replace the map after a previous NPC
                // flush already linked entities, leaving newly created cache
                // NPCs unlinked and invisible.
                this.npcInstances.markMapPendingReload(mapId | 0);
                this.npcInstances.scheduleFlush();
            };
            mapManager.onCurrentMapChanged = (_mapX, _mapY, _mapRadius) => {
                this.applyMobileMapCacheBudget(_mapRadius | 0);
                if (this.npcInstances.mapsPendingReload.size > 0) {
                    this.npcInstances.scheduleFlush();
                }
            };
        } catch (error) {
            console.log("[OsrsClient] Failed to bind map manager callbacks", { error });
        }
        // Expose renderer globally for diagnostics
        try {
            globalState.osrsRenderer = this.renderer;
            globalState.osrsClient = this;
        } catch {}
        try {
            setClientCycleProvider(() => {
                // Never ahead of the cycles that have run.
                return Math.min(this.playerEcs.getClientCycle() + 0.999, this.getFrameCycle());
            });
        } catch {}
        try {
            registerAnimDebugProvider(() => {
                const id = this.controlledPlayerServerId | 0;
                try {
                    const seq = this.playerAnimController.getSequenceState(id);
                    const idx = this.playerEcs.getIndexForServerId(id);
                    let currentSeq: number | undefined;
                    if (idx !== undefined) currentSeq = this.playerEcs.getAnimSeqId(idx);
                    return { controlledId: id, seq: seq ? { ...seq } : undefined, currentSeq };
                } catch {
                    return { controlledId: id };
                }
            });
        } catch {}
        this.applyDisplayDefaults();
        this.sidebar = new SidebarStore(createBrowserSidebarPersistence("osrs.sidebar.v1"));
        // Boots the RuneLite-shaped runtime: config, event bus, plugin manager,
        // core plugins (constructed inside the injector, enabled ones started).
        // Edit mode loads none, so the editor runs without their per-frame work.
        const editMode = isMapEditorUrl();
        this.runeLite = RuneLite.start(this, !editMode);
        this.loginRenderer.loginStretch = () => this.clientPlugins.loginStretch();
        // Menus are built in pure modules (ui/menu, widgets/menu); they reach the plugins here.
        setMenuTransform((entries, context) =>
            this.clientPlugins.transformMenuEntries(entries, context),
        );
        setMenuObjTypeLookup((itemId) => this.objTypeLoader?.load(itemId));
        // An inventory item's top entry follows Shift (shift-click drop), and the mouseover text
        // reads it from the drawn inventory, so redraw it when Shift changes under a still mouse.
        this.inputManager.onShiftChanged = () => {
            const widgetManager = this.widgetManager;
            if (!widgetManager?.isGroupLoaded(INVENTORY)) return;
            widgetManager.invalidateWidgetRender(widgetManager.getGroupRoot(INVENTORY), "shift");
        };
        if (editMode) {
            document.title = "Edit Mode - RSPS.app";
            this.loadEditModePlugin();
        }
        // If cache is provided, initialize immediately
        // Otherwise, OsrsClient stays in DOWNLOADING state until initCache() is called
        if (cache) {
            this.initCache(cache);
        }
    }

    /** Visible cache type for an NPC examine, including transforms and custom type aliases. */
    resolveNpcExamineTypeId(serverId: number): number | undefined {
        const normalizedServerId = serverId | 0;
        if (normalizedServerId < 0) {
            return undefined;
        }
        const ecsId = this.npcEcs.getEcsIdForServer(normalizedServerId);
        if (ecsId === undefined) {
            return undefined;
        }
        // A customised NPC (an Echo boss, Araxxor's enrage) renders a synthetic type: the server
        // knows only the cache type it stands for.
        const baseTypeId = baseNpcTypeId(this.npcEcs.getNpcTypeId(ecsId) | 0);
        if (baseTypeId < 0) {
            return undefined;
        }
        let npcType = this.npcTypeLoader.load(baseTypeId);
        if (!npcType) {
            return undefined;
        }
        if (npcType.transforms) {
            const transformed = npcType.transform(this.varManager, this.npcTypeLoader);
            if (transformed) {
                npcType = transformed;
            }
        }
        return npcType.id | 0;
    }

    /**
     * Set download progress for cache download phase.
     * Updates loginState which is reflected in the login overlay.
     */
    setDownloadProgress(current: number, total: number, label?: string): void {
        this.loginState.downloadCurrent = current;
        this.loginState.downloadTotal = total;
        if (label !== undefined) {
            this.loginState.downloadLabel = label;
        }
    }

    /**
     * Initialize cache-dependent components.
     * Called after initCache() completes.
     */

    private initChatControllers(): void {
        this.mobileChatKeyboard = new MobileChatKeyboard({
            inputManager: this.inputManager,
            varManager: this.varManager,
            getSearchText: () => this.customInterfaces?.getSearchText(),
        });
    }

    private initCombatOptionsController(): void {
        this.combatOptions = new CombatOptionsController({
            getVarManager: () => this.varManager,
            playerEcs: this.playerEcs,
            getControlledPlayerServerId: () => this.controlledPlayerServerId,
            getCombatWeaponCategory: () => this.combatWeaponCategory,
        });
    }

    private initWorldMapController(): void {
        this.worldMap = new WorldMapController({
            getCacheSystem: () => this.cacheSystem,
            getLoaderFactory: () => this.loaderFactory,
            getLocTypeLoader: () => this.locTypeLoader,
            getMapElementTypeLoader: () => this.mapElementTypeLoader,
            getTextureLoader: () => this.textureLoader,
            getVarManager: () => this.varManager,
            getWorkerPool: () => this.workerPool,
            getWidgetManager: () => this.widgetManager,
            getCs2Vm: () => this.cs2Vm,
            getRenderer: () => this.renderer,
            getMinimapImageKey: (mapX, mapY, level) => this.getMinimapImageKey(mapX, mapY, level),
            loadClientScriptIfExists: (scriptId) => this.clientScripts.loadIfExists(scriptId),
            getPluginMenuEntries: (point) => this.clientPlugins.worldMapMenuEntries(point),
            clearHostRenderCaches: () => {
                const host = this as any;
                delete host.__worldMapVisibleTileCache;
                host.__worldMapElementCache?.clear?.();
                host.__worldMapLabelMetricsCache?.clear?.();
            },
        });
    }

    private initPlayerDesignController(): void {
        this.playerDesign = new PlayerDesignController({
            getIdkTypeLoader: () => this.idkTypeLoader,
            getObjTypeLoader: () => this.objTypeLoader,
            getModelLoader: () => this.modelLoader,
            getTextureLoader: () => this.textureLoader,
            getSeqTypeLoader: () => this.seqTypeLoader,
            getSeqFrameLoader: () => this.seqFrameLoader,
            getBasTypeLoader: () => this.basTypeLoader,
            getSkeletalSeqLoader: () => this.skeletalSeqLoader,
            getVarManager: () => this.varManager,
            widgetManager: this.widgetManager,
            playerEcs: this.playerEcs,
            getControlledPlayerServerId: () => this.controlledPlayerServerId,
        });
    }

    /** Cache pane-redirect table for a gameframe root, loaded once per root. */
    private getGameframePaneRedirect(root: number): Map<number, number> | undefined {
        if (!this.gameframePaneRedirects.has(root)) {
            this.gameframePaneRedirects.set(
                root,
                loadGameframePaneRedirect(this.loaderFactory.getEnumTypeLoader(), root),
            );
        }
        return this.gameframePaneRedirects.get(root);
    }

    /**
     * Server mounts target standard (161) children. Translate onto the active
     * gameframe root; -1 means the component has no equivalent in this layout
     * (e.g. the buff bar in fixed mode) and the mount is dropped.
     */
    mapGameframeTargetUid(uid: number, root = this.widgetManager?.rootInterface ?? STANDARD_GAMEFRAME_ROOT): number {
        if (root === STANDARD_GAMEFRAME_ROOT) return uid;
        if (((uid >>> 16) & 0xffff) !== STANDARD_GAMEFRAME_ROOT) return uid;
        const redirect = this.getGameframePaneRedirect(root);
        if (!redirect) return uid;
        const mapped = redirect.get(uid & 0xffff);
        if (mapped === undefined || mapped < 0) return -1;
        return ((root << 16) | (mapped & 0xffff)) | 0;
    }

    /** The server addresses the fourteen side tabs using the standard layout. */
    sideTabGroup(slot: number): number | undefined {
        const uid = this.mapGameframeTargetUid((STANDARD_GAMEFRAME_ROOT << 16) | (76 + slot));
        return this.widgetManager?.interfaceParents.get(uid)?.group;
    }

    /** True while the server has a sub-interface mounted at this standard (161) target. */
    public hasServerSubInterface(standardTargetUid: number): boolean {
        return this.serverSubInterfaces.has(standardTargetUid | 0);
    }

    /**
     * Main and side modals close when a world click lands outside the mounted
     * interface; chatbox modals (dialogues) and overlays do not.
     */
    private isCloseOnOutsideClickTarget(standardTargetUid: number, type: number): boolean {
        return isCloseOnOutsideClickModalTarget(standardTargetUid, type);
    }

    /** Whether a click outside a modal should send the global IF_CLOSE. */
    public hasCloseOnOutsideClickModal(): boolean {
        if (!this.widgetManager) return false;
        let close = false;
        for (const parent of this.widgetManager.interfaceParents.values()) {
            if (!parent.closeOnOutsideClick) continue;
            // The server's world-action path closes transient modals alongside a persistent panel.
            const definition = getCustomInterface(parent.group);
            if (definition?.lifecycle?.persistOnWorldInteraction === true) return false;
            close = true;
        }
        return close;
    }

    /**
     * Mounts a sub-interface and runs everything the open packet asked for. `remount` mounts
     * an open again after a root change, which the server does not resend the contents of.
     */
    private mountSubInterface(payload: any, remount = false): void {
        if (!this.widgetManager) {
            return;
        }
        const standardTargetUid = Number(payload.targetUid) | 0;
        // Whatever mounts in the chatbox takes the place of a question the client is asking.
        if (standardTargetUid === CHATBOX_MODAL_UID) this.forgetChatboxQuestion();
        // Keep the server address even when this layout has no corresponding pane.
        this.serverSubInterfaces.set(standardTargetUid, { payload: { ...payload } });
        const targetUid = this.mapGameframeTargetUid(standardTargetUid);
        if (targetUid < 0) {
            console.log(
                `[OsrsClient] group ${payload.groupId} has no target in gameframe ${this.widgetManager.rootInterface}; skipped`,
            );
            return;
        }
        if (!this.widgetManager.getGroup(payload.groupId | 0)) {
            console.error(
                `[OsrsClient] group ${payload.groupId} could not be loaded; nothing was mounted`,
            );
            return;
        }
        this.widgetManager.openSubInterface(
            targetUid,
            payload.groupId,
            payload.type,
            this.isCloseOnOutsideClickTarget(standardTargetUid, payload.type),
        );
        this.cs2Vm.clearHandlerCaches();
        markWidgetsLoaded();
        // PlayerDesign (679) starts each open from the live appearance, so an abandoned or
        // unconfirmed editing session is not carried into the next open.
        if ((payload.groupId | 0) === 679) this.playerDesign?.clear?.();
        if (Array.isArray(payload.postScripts) && this.cs2Vm) {
            for (const ps of payload.postScripts) {
                const scriptId = ps?.scriptId | 0;
                const args = ps?.args || [];
                this.runWidgetScopedClientScript(targetUid, scriptId, args, "post");
            }
        }
        this.triggerInitialVarTransmitForGroup(payload.groupId);
        if (Array.isArray(payload.hiddenUids)) {
            for (const rawUid of payload.hiddenUids) {
                const uid = Number(rawUid) | 0;
                const w = this.widgetManager.getWidgetByUid(uid);
                if (!w) continue;
                if (w.hidden === true && w.isHidden === true) continue;
                w.isHidden = true;
                w.hidden = true;
                this.widgetManager.invalidateWidgetRender(w);
            }
        }
        if (this.loginState.hideWorldList && (payload.groupId === LOGOUT_GROUP || payload.groupId === MEMBERSHIP_NOTICE_WORLD_UID >>> 16)) {
            this.updateWorldListButtons();
        }
        this.customInterfaces.onInterfaceOpened(payload.groupId | 0, remount);
    }

    /**
     * A property for a cache interface that is not loaded yet waits for it to load (see
     * HeldWidgetProperties); true when the payload was held.
     */
    private holdForUnloadedGroup(payload: any): boolean {
        if (!HELD_WIDGET_ACTIONS.has(payload?.action) || !this.widgetManager) return false;
        const uid = Number(payload.uid) | 0;
        if (this.widgetManager.getWidgetByUid(uid) || this.widgetManager.isGroupLoaded(uid >>> 16)) return false;
        this.heldWidgetProperties.hold(payload);
        return true;
    }

    private cancelPendingInterfaceOpen(targetUid: number): void {
        const pending = this.pendingInterfaceOpens.get(targetUid | 0);
        if (!pending) return;
        this.pendingInterfaceOpens.delete(targetUid | 0);
        if (![...this.pendingInterfaceOpens.values()].some((entry) => entry.groupId === pending.groupId)) {
            this.pendingInterfaceUpdates.cancel(pending.groupId);
        }
    }

    private initCustomInterfaces(): void {
        this.customInterfaces = new CustomInterfaceRuntime({
            widgetManager: this.widgetManager,
            getPointer: () => this.menuOpen || this.inputManager.mouseX < 0 || this.inputManager.mouseY < 0
                ? undefined : { x: this.inputManager.mouseX, y: this.inputManager.mouseY },
            getCacheSystem: () => this.cacheSystem,
            examineItem: (itemId) => { this.examineWidgetItem({ itemId, itemQuantity: 1 }); },
            showInfo: (text) => this.addGameMessage(text),
            runWidgetScopedClientScript: (widgetUid, scriptId, args, phase) =>
                this.runWidgetScopedClientScript(widgetUid, scriptId, args, phase),
            fetchContent,
        });
    }

    private initWidgetInteractionController(): void {
        this.widgetInteraction = new WidgetInteractionController({
            getWidgetManager: () => this.widgetManager,
            getInputManager: () => this.inputManager,
            getRendererCanvas: () => this.renderer?.canvas,
            getChatRequestsByName: () => this.chatRequestsByName,
            isChatboxClickThrough: () => this.isChatboxClickThrough(),
        });
    }

    /** Whether the transparent chatbox's message area lets clicks through to the world. */
    isChatboxClickThrough(): boolean {
        const varManager = this.varManager;
        const widgetManager = this.widgetManager;
        if (!varManager || !widgetManager) return false;
        return isChatboxClickThroughActive(
            (id) => varManager.getVarbit(id),
            (uid) => widgetManager.getWidgetByUid(uid),
        );
    }

    private initSpellSelectionController(): void {
        this.spellSelectionController = new SpellSelectionController({
            getWidgetManager: () => this.widgetManager,
            getObjTypeLoader: () => this.objTypeLoader,
            getCs2Vm: () => this.cs2Vm,
            executeScriptListener: (widget, listener, eventContext) =>
                this.executeScriptListener(widget, listener, eventContext),
        });
    }

    private initWidgetInputController(): void {
        this.widgetInputController = new WidgetInputController({
            getInputManager: () => this.inputManager,
            getWidgetManager: () => this.widgetManager,
            getWidgetInteraction: () => this.widgetInteraction,
            getTransmitCycles: () => this.transmitCycles,
            getRenderer: () => this.renderer,
            getCs2Vm: () => this.cs2Vm,
            getVarManager: () => this.varManager,
            getWorldMap: () => this.worldMap,
            getItemDragDelay: keys => this.clientPlugins.itemDragDelay(keys),
            getChatKeyboard: () => this.mobileChatKeyboard,
            getCustomInterfaces: () => this.customInterfaces,
            getPlayerDesign: () => this.playerDesign,
            getObjTypeLoader: () => this.objTypeLoader,
            getLeftClickOpensMenu: () => this.settings.leftClickOpensMenu,
            openWidgetMenuAt: (canvasX, canvasY) => openWidgetMenuAt(this.renderer, canvasX, canvasY),
            getInventory: () => this.inventory,
            getMinimapZoomEnabled: () => this.minimapZoomEnabled,
            getMenuOpen: () => this.menuOpen,
            getMenuJustClosed: () => this.menuJustClosed,
            setMenuJustClosed: (value) => {
                this.menuJustClosed = value;
            },
            applyMinimapWheelZoom: (notches) => this.applyMinimapWheelZoom(notches),
            executeScriptListener: (widget, listener, eventContext) =>
                this.executeScriptListener(widget, listener, eventContext),
            handleWidgetAction: (event) => this.handleWidgetAction(event),
            // A left click runs a button's own script before anything else is asked, and the
            // World Switcher's buttons are answered in place of theirs (WorldSwitcher.ts).
            handlePluginWidgetAction: (event) =>
                this.clientPlugins.handleWidgetAction(event) || this.worldSwitcher?.handleSwitcherAction(event) === true,
            handleTradeWidgetAction: (widget, event, groupId, childId) =>
                this.handleTradeWidgetAction(widget, event, groupId, childId),
            handleInventorySlotMove: (from, to) => this.handleInventorySlotMove(from, to),
            handlePluginWidgetDrag: (source, target) =>
                this.clientPlugins.onWidgetDragComplete({ source, target }),
            buildWidgetActionPayload: (event) =>
                this.widgetActionRouter.buildWidgetActionPayload(event) ?? null,
            resolveTransmitFlagWidget: (eventWidget, payload) =>
                this.widgetActionRouter.resolveTransmitFlagWidget(eventWidget, payload),
            getSpellSelection: () => this.spellSelectionController,
            getPendingInputDialogAction: () => this.pendingInputDialogAction,
            setPendingInputDialogAction: (action) => {
                this.pendingInputDialogAction = action;
            },
            getPendingTradeQuantityAction: () => this.pendingTradeQuantityAction,
            setPendingTradeQuantityAction: (action) => {
                this.pendingTradeQuantityAction = action;
            },
        });
    }

    private initWidgetActionRouter(): void {
        this.widgetActionRouter = new WidgetActionRouter({
            getWidgetManager: () => this.widgetManager,
            getCs2Vm: () => this.cs2Vm,
            getVarManager: () => this.varManager,
            getInventory: () => this.inventory,
            getInputManager: () => this.inputManager,
            getWidgetInteraction: () => this.widgetInteraction,
            getCustomInterfaces: () => this.customInterfaces,
            getPlayerDesign: () => this.playerDesign,
            getTradeState: () => this.tradeState,
            getTradeOfferInventory: () => this.tradeOfferInventory,
            clearSelectedSpell: () => this.spellSelectionController.clearSelectedSpell(),
            setSelectedSpell: (spell, sourceWidget) =>
                this.spellSelectionController.setSelectedSpell(spell, sourceWidget),
            normalizeSelectedSpellState: () =>
                this.spellSelectionController.normalizeSelectedSpellState(),
            resolveSpellSelectionFromWidget: (widget, widgetUid, childId, itemId) =>
                this.spellSelectionController.resolveSpellSelectionFromWidget(
                    widget,
                    widgetUid,
                    childId,
                    itemId,
                ),
            getWidgetTargetMask: (widget) =>
                this.spellSelectionController.getWidgetTargetMask(widget),
            executeScriptListener: (widget, listener, eventContext) =>
                this.executeScriptListener(widget, listener, eventContext),
            getPendingInputDialogAction: () => this.pendingInputDialogAction,
            setPendingInputDialogAction: (action) => {
                this.pendingInputDialogAction = action;
            },
            setPendingTradeQuantityAction: (action) => {
                this.pendingTradeQuantityAction = action;
            },
            examineWidgetItem: (widget) => this.examineWidgetItem(widget),
        });
    }

    private closeServerSubInterface(standardTargetUid: number): void {
        if (standardTargetUid === CHATBOX_MODAL_UID) this.forgetChatboxQuestion();
        this.cancelPendingInterfaceOpen(standardTargetUid);
        this.serverSubInterfaces.delete(standardTargetUid);
        const targetUid = this.mapGameframeTargetUid(standardTargetUid);
        if (targetUid >= 0) {
            console.log(
                `[OsrsClient] Server closing sub-interface at widget ${targetUid} (ESC or close button)`,
            );

            const closingParent = this.widgetManager?.getSubInterface(targetUid);
            const closingGroupId = closingParent?.group ?? -1;

            console.log(`[OsrsClient] Closing group ID: ${closingGroupId}`);

            if (this.widgetManager) {
                this.widgetManager.closeSubInterface(targetUid);
                this.cs2Vm.clearHandlerCaches();
                if (this.widgetManager.meslayerContinueWidget) {
                    this.widgetManager.invalidateWidgetRender(
                        this.widgetManager.meslayerContinueWidget,
                    );
                    this.widgetManager.meslayerContinueWidget = null;
                }
            }
        }
    }

    private initWidgetTransmitProcessor(): void {
        this.widgetTransmitProcessor = new WidgetTransmitProcessor({
            getWidgetManager: () => this.widgetManager,
            getTransmitCycles: () => this.transmitCycles,
            getCs2Vm: () => this.cs2Vm,
            queueScriptEvent: (event, priority) =>
                this.queueScriptEvent(event, (priority ?? 0) as 0 | 1 | 2),
            executeScriptListener: (widget, listener) =>
                this.executeScriptListener(widget, listener),
            isSceneHeld: () => this.renderer?.sceneFrameHold?.isHolding === true,
        });
    }

    private initAudioVarpController(): void {
        this.audioVarp = new AudioVarpController({
            getMusicSystem: () => this.musicSystem,
            getSoundEffectSystem: () => this.soundEffectSystem,
            getRenderer: () => this.renderer,
            getMasterVolume: () => this.masterVolume,
            setMasterVolume: (value) => {
                this.masterVolume = value;
            },
            getMusicVolume: () => this._musicVolume,
            setMusicVolume: (value) => {
                this._musicVolume = value;
            },
            getSfxVolume: () => this._sfxVolume,
            setSfxVolume: (value) => {
                this._sfxVolume = value;
            },
            getAmbientVolume: () => this._ambientVolume,
            setAmbientVolume: (value) => {
                this._ambientVolume = value;
            },
        });
    }

    private initNotificationDisplay(): void {
        this.notificationDisplay = new NotificationDisplay({
            getWidgetManager: () => this.widgetManager,
            getCs2Vm: () => this.cs2Vm,
            triggerInitialVarTransmitForGroup: (groupId) =>
                this.widgetTransmitProcessor.triggerInitialVarTransmitForGroup(groupId),
        });
    }

    private initCacheDependent(): void {
        this.widgetManager.osrsClient = this;
        // CS2 VM context with canvas/viewport state
        const self = this;
        // Create inventories map for CS2 VM
        const inventoriesMap = new Map<number, Inventory>();
        inventoriesMap.set(93, this.inventory); // Backpack
        inventoriesMap.set(94, this.equipment); // Equipment
        inventoriesMap.set(95, this.bankInventory); // Bank
        inventoriesMap.set(90, this.tradeOfferInventory); // Your trade offer
        inventoriesMap.set(90 + 32768, this.tradeOtherOfferInventory); // Other trade offer
        inventoriesMap.set(516, this.shopInventory); // Shop stock
        inventoriesMap.set(620, this.collectionInventory); // collection_transmit

        this.cs2Vm = new Cs2Vm({
            widgetManager: this.widgetManager,
            varManager: this.varManager,
            objTypeLoader: this.objTypeLoader,
            inventories: inventoriesMap,
            // Initialize empty social lists (will be populated by server)
            friendList: [],
            ignoreList: [],
            clanMembers: [],
            clanName: "",
            clanOwner: "",
            clanRank: 0,
            friendsChatMinKick: 0,
            sendFriendsChatAction,
            invTypeLoader: this.loaderFactory.getInvTypeLoader(),
            paramTypeLoader: this.loaderFactory.getParamTypeLoader(),
            enumTypeLoader: this.loaderFactory.getEnumTypeLoader(),
            structTypeLoader: this.loaderFactory.getStructTypeLoader(),
            npcTypeLoader: this.npcTypeLoader,
            locTypeLoader: this.locTypeLoader,
            mapElementTypeLoader: this.mapElementTypeLoader,
            dbRepository: new DbRepository(this.cacheSystem, () => this.loaderFactory.getArchivedDbRows?.()),
            // Stat functions - read from skillsMap populated by server
            getStatLevel: (skillId: number) => {
                const skill = self.skillsMap.get(skillId);
                return skill?.currentLevel ?? 1;
            },
            getStatBase: (skillId: number) => {
                const skill = self.skillsMap.get(skillId);
                return skill?.baseLevel ?? 1;
            },
            getStatXp: (skillId: number) => {
                const skill = self.skillsMap.get(skillId);
                return skill?.xp ?? 0;
            },
            getStatBoosted: (skillId: number) => {
                // Boosted level = current level (which may be boosted/drained)
                const skill = self.skillsMap.get(skillId);
                return skill?.currentLevel ?? skill?.baseLevel ?? 1;
            },
            getPlayerGender: () => {
                // Get local player's gender from appearance (0 = male, 1 = female)
                const idx = self.playerEcs.getIndexForServerId(self.controlledPlayerServerId);
                if (idx === undefined || idx < 0) return 0;
                return self.playerEcs.getAppearance(idx)?.gender ?? 0;
            },
            getPlayerPronouns: () => {
                const idx = self.playerEcs.getIndexForServerId(self.controlledPlayerServerId);
                return idx === undefined || idx < 0 ? -1 : self.playerEcs.getAppearance(idx)?.pronouns ?? -1;
            },
            getMinimapZoom: () => {
                return self.minimapZoom;
            },
            setMinimapZoom: (zoom: number) => {
                if (!self.minimapZoomEnabled) return;
                self.minimapZoom = Math.max(2, Math.min(8, zoom));
            },
            setMinimapZoomable: (enabled: boolean) => {
                self.minimapZoomEnabled = enabled;
                self.minimapZoom = 4;
            },
            setMinimapIconZoomLimit: (limit: number) => {
                self.minimapIconZoomLimit = limit | 0;
            },
            worldMapState: this.worldMap.worldMapState,
            getRunEnergy: () => {
                // Return 0-10000 units as expected by CS2 opcodes
                return self.runEnergyUnits;
            },
            getIdleTimerRemainingMs: () => {
                return self.inputManager.getIdleLogoutRemainingMs();
            },
            requestLogout: () => {
                self.performLogout();
            },
            worldList: self.worldSwitcher?.worldList,
            sendIfClose: () => {
                const pkt = createPacket(ClientPacketId.IF_CLOSE);
                queuePacket(pkt);
            },
            sendWidgetOp: (widget, opIndex) => {
                const payload = triggeredOpPayload(self.widgetManager, widget, opIndex);
                if (payload) sendWidgetAction(payload);
            },
            getWeight: () => {
                // Return player weight in kg for RUNWEIGHT_VISIBLE opcode
                return self.playerWeight;
            },
            // Player position getters for COORD opcode
            getPlayerPlane: () => {
                return ClientState.plane;
            },
            getBaseX: () => {
                return ClientState.baseX;
            },
            getBaseY: () => {
                return ClientState.baseY;
            },
            getPlayerLocalX: () => {
                // Get local player's fine X position and convert to tile coordinate
                const idx = self.playerEcs.getIndexForServerId(self.controlledPlayerServerId);
                if (idx === undefined || idx < 0) return 0;
                return (self.playerEcs.getX(idx) >> 7) | 0;
            },
            getPlayerLocalY: () => {
                // Get local player's fine Y position and convert to tile coordinate
                const idx = self.playerEcs.getIndexForServerId(self.controlledPlayerServerId);
                if (idx === undefined || idx < 0) return 0;
                return (self.playerEcs.getY(idx) >> 7) | 0;
            },
            loadScript: (id: number) => {
                return self.clientScripts.load(id);
            },
            onScriptFinished: (scriptId: number) => {
                applyWildernessHudLayout(self.widgetManager, self.varManager, scriptId);
            },
            clientRevision: 235,
            // Canvas dimensions as defined by the renderer's current UI layout space.
            get canvasWidth() {
                return self.widgetManager?.canvasWidth || DEFAULT_SCREEN_WIDTH;
            },
            get canvasHeight() {
                return self.widgetManager?.canvasHeight || DEFAULT_SCREEN_HEIGHT;
            },
            windowMode: 2, // Resizable mode
            viewportZoom: 256,
            viewportFov: 256,
            getViewportZoomRange: () => {
                return self.camera.getViewportZoomRange();
            },
            setViewportZoomRange: (min: number, max: number) => {
                self.camera.setViewportZoomRange(min, max);
            },
            getViewportFovValues: () => {
                return self.camera.getViewportFovValues();
            },
            setViewportFovValues: (low: number, high: number) => {
                self.camera.setViewportFovValues(low, high);
            },
            setWindowMode: (mode) => {
                this.cs2Vm.context.windowMode = mode;
            },
            setViewportClampFov: (fovClampMin, fovClampMax, zoomClampMin, zoomClampMax) => {
                this.camera.setClampFov(fovClampMin, fovClampMax, zoomClampMin, zoomClampMax);
            },
            setDragSource: (widget) => this.widgetInteraction.pickUp(widget),
            getTextWidth: (text: string, fontId: number) => {
                if (!this.fontCache.has(fontId)) {
                    const font = BitmapFont.tryLoad(this.cacheSystem, fontId);
                    if (font) {
                        this.fontCache.set(fontId, font);
                    }
                }
                const font = this.fontCache.get(fontId);
                return this.chatTextMetrics.measureTextWidthOsrsMarkup(text, font);
            },
            getTextHeight: (fontId: number) => {
                // Return full visual line height (maxAscent + maxDescent)
                // This is what PARAHEIGHT needs for calculating total text height
                if (!this.fontCache.has(fontId)) {
                    const font = BitmapFont.tryLoad(this.cacheSystem, fontId);
                    if (font) {
                        this.fontCache.set(fontId, font);
                    }
                }
                const font = this.fontCache.get(fontId);
                if (font) {
                    // Full visual height of the font
                    return font.maxAscent + font.maxDescent || font.ascent || 12;
                }
                return 12;
            },
            splitTextLines: (text: string, fontId: number, maxWidth: number) => {
                // Load font if needed
                if (!this.fontCache.has(fontId)) {
                    const font = BitmapFont.tryLoad(this.cacheSystem, fontId);
                    if (font) {
                        this.fontCache.set(fontId, font);
                    }
                }
                const font = this.fontCache.get(fontId);
                // OSRS's own line breaking (see breakTextLines). A newline character never
                // occurs in the game's text; ours may carry one, and it reads as <br>.
                return breakTextLines(resolveTextTemplates(text).replace(/\n/g, "<br>"), maxWidth, {
                    advance: (ch) => (font ? font.advances[ch] || font.widths[ch] || 0 : 6),
                    kerning: (prev, ch) => font?.kerning?.[(prev << 8) + ch] || 0,
                    iconWidth: (id) =>
                        id >= 0 ? this.chatTextMetrics.measureTextWidthOsrsMarkup(`<img=${id}>`, font) : undefined,
                });
            },
            // Local player name - accessed dynamically as it arrives via handshake after cs2Vm creation
            get localPlayerName() {
                return self.localPlayerName;
            },
            resolveChatPlayerName: (scriptId: number) =>
                self.resolveChatPlayerNameForScript(scriptId | 0),
            openUrl: openClientUrl,
            sendPlayerOption: (playerName: string, option: number) => {
                const normalizedName = playerName.trim().toLowerCase();
                const request = self.chatRequestsByName.get(normalizedName);
                const requestSlot = request ? chatRequestSlot(request.option) : undefined;
                if (request && requestSlot !== undefined) {
                    // A request line's accept answers with the option it asks for (Trade, or the
                    // Challenge / Load-outs the server labelled), whatever value the script passes.
                    sendPlayerOption(request.playerId, requestSlot);
                    return;
                }
                const index = self.playerEcs.findIndexByName(playerName);
                const serverId =
                    index === undefined ? undefined : self.playerEcs.getServerIdForIndex(index);
                if (serverId !== undefined && option >= 1 && option <= 8) {
                    sendPlayerOption(serverId, option);
                }
            },
            openMobileTab: (interfaceId: number) => {
                console.log(`[Cs2Vm] CLIENT_SET_SIDE_PANEL interfaceId=${interfaceId}`);
                // Map interface ID to mobile tab index (0-13)
                // Based on standard OSRS mobile layout order
                const map: Record<number, number> = {
                    593: 0, // Combat Options
                    320: 1, // Skills (Stats)
                    [SIDE_JOURNAL_GROUP_ID]: 2, // Quest List
                    149: 3, // Inventory
                    85: 4, // Worn Equipment
                    541: 5, // Prayer
                    218: 6, // Magic
                    // 7: Clan Chat?
                    259: 8, // Friends List
                    432: 9, // Ignore List
                    239: 10, // Settings
                    429: 11, // Emotes
                    261: 12, // Music Player
                    182: 13, // Logout
                };
                const idx = map[interfaceId];

                if (idx !== undefined) {
                    try {
                        const canvas = self.renderer?.canvas as any;
                        if (canvas) {
                            const ui = (canvas.__ui = canvas.__ui || {});
                            ui.mobile = ui.mobile || {};
                            ui.mobile.activeIndex = idx;
                        }
                    } catch (e) {
                        console.warn("[Cs2Vm] Failed to open mobile tab", e);
                    }
                }
            },
            // Input manager for keyboard state queries (KEYHELD, KEYPRESSED)
            inputManager: {
                isKeyHeld: (osrsKeyCode: number) => self.inputManager.isKeyHeld(osrsKeyCode),
                wasKeyPressed: (osrsKeyCode: number) =>
                    self.inputManager.wasKeyPressed(osrsKeyCode),
            },
            // Audio playback for CS2 SOUND_SONG opcode
            // Music fade params: trackId, outDelay, outDur, inDelay, inDur
            playSong: (
                songId: number,
                fadeOutDelay: number,
                fadeOutDuration: number,
                fadeInDelay: number,
                fadeInDuration: number,
            ) => {
                if (self.musicSystem && songId >= 0) {
                    self.musicSystem.playSong(
                        songId,
                        fadeOutDelay,
                        fadeOutDuration,
                        fadeInDelay,
                        fadeInDuration,
                    );
                }
            },
            // Audio playback for CS2 SOUND_JINGLE opcode
            // jingles interrupt music, then music resumes
            playJingle: (jingleId: number, delay: number) => {
                if (self.musicSystem && jingleId >= 0) {
                    self.musicSystem.playJingle(jingleId, delay);
                }
            },
            // Extended music control (opcodes 3220-3222)
            // MUSIC_STOP (3220): Stop/fade current music
            stopMusic: (fadeOutDelay: number, fadeOutDuration: number) => {
                if (self.musicSystem) {
                    self.musicSystem.stopMusic(fadeOutDelay, fadeOutDuration);
                }
            },
            // MUSIC_DUAL (3221): Preload two tracks for crossfade
            playDualTracks: (
                track1: number,
                track2: number,
                fadeOutDelay: number,
                fadeOutDuration: number,
                fadeInDelay: number,
                fadeInDuration: number,
            ) => {
                if (self.musicSystem) {
                    self.musicSystem.playDualTracks(
                        track1,
                        track2,
                        fadeOutDelay,
                        fadeOutDuration,
                        fadeInDelay,
                        fadeInDuration,
                    );
                }
            },
            // MUSIC_CROSSFADE (3222): Crossfade between the two loaded tracks
            crossfadeTracks: (
                fadeOutDelay: number,
                fadeOutDuration: number,
                fadeInDelay: number,
                fadeInDuration: number,
            ) => {
                if (self.musicSystem) {
                    self.musicSystem.crossfadeTracks(
                        fadeOutDelay,
                        fadeOutDuration,
                        fadeInDelay,
                        fadeInDuration,
                    );
                }
            },
            // Sound effect playback for CS2 SOUND_SYNTH opcode
            playSoundEffect: (soundId: number, delay: number, loops: number) => {
                if (self.soundEffectSystem && soundId >= 0) {
                    self.soundEffectSystem.playSoundEffect(soundId, {
                        loops,
                        delayMs: delay * 20, // CS2 delay is in client cycles (20ms)
                    });
                }
            },
            // === Direct Volume Control (setvolumemusic, setvolumesounds, setvolumeareasounds) ===
            // These take volume 0-127 directly
            setMusicVolume: (volume: number) => {
                self.gameOptions.set(0, volume); // Store for getMusicVolume
                if (self.musicSystem) {
                    const vol = Math.max(0, Math.min(1, volume / 127));
                    self.musicSystem.setVolume(vol);
                }
            },
            getMusicVolume: (): number => {
                return self.gameOptions.get(0) ?? 0;
            },
            setSoundVolume: (volume: number) => {
                self.gameOptions.set(1, volume);
                if (self.soundEffectSystem) {
                    const vol = Math.max(0, Math.min(1, volume / 127));
                    self.soundEffectSystem.setVolume(vol);
                }
            },
            getSoundVolume: (): number => {
                return self.gameOptions.get(1) ?? 0;
            },
            setAreaSoundVolume: (volume: number) => {
                self.gameOptions.set(2, volume);
                if (self.soundEffectSystem) {
                    const vol = Math.max(0, Math.min(1, volume / 127));
                    self.soundEffectSystem.setAmbientVolume(vol);
                }
            },
            getAreaSoundVolume: (): number => {
                return self.gameOptions.get(2) ?? 0;
            },
            // === Client option get/set ===
            getClientOption: (optionId: number): number => {
                return self.clientOptions.get(optionId) ?? 0;
            },
            setClientOption: (optionId: number, value: number) => {
                console.log(`[clientoption_set] optionId=${optionId}, value=${value}`);
                self.clientOptions.set(optionId, value);
            },
            configureTileHighlight: (
                slot: number,
                colorRgb: number | undefined,
                thickness: number,
                alphaPercent: number,
                flags: number,
            ) => {
                self.tileHighlightManager.configure(slot, colorRgb, thickness, alphaPercent, flags);
            },
            setTileHighlight: (coordPacked: number, slot: number, group: number) => {
                self.tileHighlightManager.set(coordPacked, slot, group);
            },
            removeTileHighlight: (coordPacked: number, slot: number, group: number) => {
                self.tileHighlightManager.remove(coordPacked, slot, group);
            },
            clearTileHighlights: (slot: number) => {
                self.tileHighlightManager.clear(slot);
            },
            hasTileHighlight: (coordPacked: number, slot: number, group: number) => {
                return self.tileHighlightManager.has(coordPacked, slot, group);
            },
            // === Game option get/set - controls audio volume and other settings ===
            // Audio option IDs are defined by CS2 constants in this revision:
            // ^gameoption_midi_volume = 7 (music)
            // ^gameoption_wave_volume = 8 (sound effects)
            // ^gameoption_ambient_volume = 9 (area sounds)
            // Values passed are enum_981 outputs (0-100 non-linear curve).
            getGameOption: (optionId: number): number => {
                return self.gameOptions.get(optionId) ?? 0;
            },
            setGameOption: (optionId: number, value: number) => {
                self.gameOptions.set(optionId, value);
                applyTouchGameOption(self.inputManager, optionId, value);

                // Modern OSRS: CS2 scripts call gameoption_set with values from enum_981 lookup
                // enum_981 maps percentage (0-100 varp) → 0-100 output (non-linear curve)
                // Java client then scales: music=value*255/100, sfx/area=value*127/100
                // Individual volumes are stored and multiplied by masterVolume
                //
                // Helper to apply volume change
                const applyMusicVolume = (val: number) => {
                    // Java: var6 = Math.round((float)(var5 * 255) / 100.0F)
                    const scaled = Math.round((val * 255) / 100);
                    const musicVol = Math.max(0, Math.min(1, scaled / 255));
                    self._musicVolume = musicVol;
                    if (self.musicSystem) {
                        self.musicSystem.setVolume(musicVol * self.masterVolume);
                    }
                };
                const applySfxVolume = (val: number) => {
                    const scaled = Math.round((val * 127) / 100);
                    const sfxVol = Math.max(0, Math.min(1, scaled / 127));
                    self._sfxVolume = sfxVol;
                    if (self.soundEffectSystem) {
                        self.soundEffectSystem.setVolume(sfxVol * self.masterVolume);
                    }
                };
                const applyAmbientVolume = (val: number) => {
                    const scaled = Math.round((val * 127) / 100);
                    const ambientVol = Math.max(0, Math.min(1, scaled / 127));
                    self._ambientVolume = ambientVol;
                    if (self.soundEffectSystem) {
                        self.soundEffectSystem.setAmbientVolume(ambientVol * self.masterVolume);
                    }
                };

                switch (optionId) {
                    case 7: // Music volume (^gameoption_midi_volume)
                        applyMusicVolume(value);
                        break;
                    case 8: // Sound effects volume (^gameoption_wave_volume)
                        applySfxVolume(value);
                        break;
                    case 9: // Area sounds volume (^gameoption_ambient_volume)
                        applyAmbientVolume(value);
                        break;
                }
            },
            // === Device option get/set - controls brightness, fps limit, master volume, etc. ===
            // Option ID 19 = master_volume (enhanced client)
            getDeviceOption: (optionId: number): number => {
                if (optionId === DEVICE_OPTION_INTERFACE_SCALING) {
                    return getOsrsInterfaceScalingPercent(isMobileClient(self.widgetManager?.rootInterface) || self.varManager?.getVarbit(6352) === 1);
                }
                return self.deviceOptions.get(optionId) ?? 0;
            },
            setDeviceOption: (optionId: number, value: number) => {
                const storedValue = value;
                self.deviceOptions.set(optionId, storedValue);
                // The mobile client saves its interface scale separately from the desktop one.
                const mobileClient = isMobileClient(self.widgetManager?.rootInterface) ||
                    self.varManager?.getVarbit(6352) === 1;
                // Handle specific device options
                switch (optionId) {
                    case 19: // Master volume (enhanced client, 0-100 from enum_981)
                        // Master volume acts as a multiplier for all audio
                        // When master is 0, all audio should be muted
                        const masterVol = Math.max(0, Math.min(1, storedValue / 100));
                        self.masterVolume = masterVol;
                        self.audioVarp.applyMasterVolume();
                        break;
                    case DEVICE_OPTION_INTERFACE_SCALING:
                        self.audioVarp.applyInterfaceScalingPercentDeviceOption(storedValue, mobileClient);
                        break;
                    case DEVICE_OPTION_SCREEN_BRIGHTNESS:
                        self.applyScreenBrightness(storedValue);
                        break;
                    case DEVICE_OPTION_FOREGROUND_FPS:
                        self.applyForegroundFps(storedValue);
                        break;
                    case DEVICE_OPTION_VIEW_DISTANCE:
                        if (viewDistanceChosen(self.cs2Vm.runningScriptIds())) {
                            chooseViewDistance(self.runeLite.configManager, storedValue);
                        }
                        break;
                    case DEVICE_OPTION_AFK_MINUTES:
                        self.inputManager.setIdleLogoutMinutes(storedValue);
                        saveAfkMinutes(storedValue);
                        break;
                    case DEVICE_OPTION_BACKGROUND_FPS:
                        self.applyBackgroundFps(storedValue);
                        break;
                    case DEVICE_OPTION_FULLSCREEN:
                        saveFullscreen(storedValue);
                        self.applyFullscreen(storedValue);
                        break;
                }
            },
            // Callback when a sub-interface is opened via IF_OPENSUB
            // This triggers initial onVarTransmit handlers for the interface
            onSubInterfaceOpened: (groupId: number) => {
                self.triggerInitialVarTransmitForGroup(groupId);
                markWidgetsLoaded();
            },
            // Callback for cc_resume_pausebutton / if_resume_pausebutton
            // Sends RESUME_PAUSEBUTTON packet to server for dialog continuation
            sendResumePauseButton: (widgetUid: number, childIndex: number) => {
                // The client's own question (the World Switcher's) is answered here.
                if (self.chatboxQuestion && (widgetUid | 0) === CHATMENU_OPTIONS_UID) {
                    self.chatboxQuestion(childIndex - 1);
                    return;
                }
                let w = self.widgetManager?.getWidgetByUid(widgetUid);
                if (
                    w &&
                    childIndex >= 0 &&
                    Array.isArray((w as any).children) &&
                    (w as any).children[childIndex]
                ) {
                    w = (w as any).children[childIndex] as any;
                }
                if (self.widgetManager && !self.widgetManager.canSendResumePauseButton(w ?? null)) {
                    return;
                }

                const pkt = createPacket(ClientPacketId.RESUME_PAUSEBUTTON);
                pkt.packetBuffer.writeShortAddLE(childIndex); // childIndex
                pkt.packetBuffer.writeInt(widgetUid); // widgetId
                queuePacket(pkt);
                // Set meslayerContinueWidget to show "Please wait..."
                if (w && self.widgetManager) {
                    self.widgetManager.meslayerContinueWidget = w;
                    self.widgetManager.invalidateWidgetRender(w);
                }
            },
            onIfTriggerOpLocal: (
                widgetUid: number,
                childIndex: number,
                itemId: number,
                opcodeParam: number,
                args: any[],
            ) => {
                sendIfTriggerOpLocal(widgetUid, childIndex, itemId, opcodeParam, args);
            },
            // Callback for notification display (NOTIFICATIONS_SENDLOCAL opcode)
            // Invokes script 3343 (notification_display_init) with title, body, and color
            onNotificationDisplay: (title: string, body: string, color: number) => {
                const NOTIFICATION_DISPLAY_INIT = 3343;
                try {
                    // Debug: log notifications as they are displayed (helps verify server/task events)
                    try {
                        const t = String(title ?? "");
                        const b = String(body ?? "")
                            .replace(/<br\s*\/?>/gi, "\n")
                            .replace(/\r/g, "");
                        const preview = b.length > 200 ? `${b.slice(0, 200)}…` : b;
                        console.log(
                            `[Notification] display title=\"${t}\" color=0x${(color >>> 0).toString(
                                16,
                            )} body=\"${preview}\"`,
                        );
                    } catch {}

                    // notification_display must be mounted into the toplevel "notifications"
                    // component (e.g., toplevel_osrs_stretch:notifications) before running scripts.
                    self.notificationDisplay.ensureNotificationDisplayMounted();

                    const script = self.cs2Vm?.context?.loadScript?.(NOTIFICATION_DISPLAY_INIT);
                    if (script) {
                        // Script signature: (string title, string body, int colour)
                        self.cs2Vm.run(script, [color], [title, body]);
                    }
                } catch (err) {
                    console.error(`[Notification] display failed:`, err);
                }
            },
        });

        this.runeLite?.bindScriptSources();

        this.serverSubscriptions.push(onClientPreferencesChangedElsewhere(() => {
            // Another tab signed in or out: the Play screen shows the account it would log in to.
            // A form the player opened here stays.
            const { loginIndex } = this.loginState;
            if (loginIndex === LoginIndex.WELCOME || loginIndex === LoginIndex.WELCOME_DISPLAY_NAME) {
                this.loginState.showRememberedLogin();
            }
        }));

        this.initCustomInterfaces();
        this.initWidgetInteractionController();
        this.initSpellSelectionController();
        this.initAudioVarpController();
        this.initChatControllers();
        this.initPlayerDesignController();
        this.initWidgetActionRouter();
        this.initWidgetInputController();
        this.initWidgetTransmitProcessor();
        this.initNotificationDisplay();
        this.cs2Vm.context.showMobileKeyboard = (text) => this.mobileChatKeyboard.show(text);
        this.cs2Vm.context.hideMobileKeyboard = () => this.mobileChatKeyboard.hide();
        // iOS permits keyboard focus in a user activation before the frame loop runs the script.
        const keyboardButtons = new KeyboardButtonProbe((id) => this.cs2Vm.context.loadScript(id));
        const keyboardTapAt = (x: number, y: number): KeyboardTapKind | undefined => {
            const widgetManager = this.widgetManager;
            if (!this.isLoggedIn() || !widgetManager) return undefined;
            return keyboardTapKindAt(
                collectInputWidgetsAtPoint(widgetManager, x, y),
                keyboardButtons,
                (uid) => widgetManager.isEffectivelyHidden(uid),
            );
        };
        this.inputManager.onCanvasTouchStart = (x, y) => {
            if (!this.isLoggedIn() || this.menuOpen || (this.renderer.canvas as any)?.__ui?.menu?.open) return false;
            return touchDragAt(collectInputWidgetsAtPoint(this.widgetManager, x, y), this.widgetManager);
        };
        this.inputManager.onCanvasTouchCancel = () => cancelTouchDrag(this.widgetInteraction, this.cs2Vm);
        // Safari 27 opens the keyboard only for a focus made inside the tap's click, not its
        // touchend. Keeping the default lets the browser deliver that click for keyboard taps.
        let pendingKeyboardTap: "button" | "chat" | "menu" | undefined;
        if (isIos) {
            this.inputManager.onCanvasTapKeepsDefault = (x, y) => {
                const menuOpen =
                    this.menuOpen || (this.renderer.canvas as any)?.__ui?.menu?.open;
                const kind = menuOpen ? undefined : keyboardTapAt(x, y);
                const menu = keyboardMenuEntryAt(this.renderer.canvas, x, y);
                const toggleWillClose = this.mobileChatKeyboard.toggleWillClose;
                pendingKeyboardTap = pendingKeyboardTapFor(kind, toggleWillClose);
                // The main chat button's "Start chatting" row runs the same toggle as the button,
                // so it must not keep a click that would reopen what the row just closed.
                if (pendingKeyboardTap === undefined && kind === undefined && menu
                    && !(menu === "toggle" && toggleWillClose)) {
                    pendingKeyboardTap = "menu";
                }
                return pendingKeyboardTap !== undefined;
            };
            this.inputManager.onCanvasTapClick = () => {
                const kind = pendingKeyboardTap;
                pendingKeyboardTap = undefined;
                if (!kind) return;
                this.mobileChatKeyboard.showFromGesture();
            };
        }
        this.inputManager.keepsTouchHover = () =>
            this.menuOpen || !!(this.renderer?.canvas as any)?.__ui?.menu?.open;
        // The menu is laid out on the canvas the widgets are drawn to, which holds the input scale.
        const menuCanvas = (): HTMLCanvasElement | undefined =>
            (this.renderer as any)?.getWidgetsGLCanvas?.() ?? this.renderer.canvas;
        this.inputManager.onCanvasTouchLongPress = (x, y) =>
            closeMenuForLongPress(menuCanvas(), x, y, this.closeMenu);
        this.inputManager.onCanvasTouchTap = (x, y) => {
            // This tap only closes the menu.
            if (isOffOpenMenu(menuCanvas(), x, y)) return;
            switch (keyboardTapAt(x, y)) {
                case "button":
                    this.mobileChatKeyboard.show();
                    return;
                case "chat":
                    this.mobileChatKeyboard.showFromGesture();
                    return;
            }
        };

        // Wire up the deferred callbacks - triggers queued var changes after script execution
        this.cs2Vm.onVarpChange = (varpId) => {
            // Mark var cycle with specific varp ID - handlers fire during processWidgetTransmits()
            markVarTransmit(varpId);
        };
        // Varc changes do not directly drive onMiscTransmit.
        // Misc transmit is driven by engine state updates (run energy, weight, reboot, etc.).
        this.cs2Vm.onVarcChange = null;
        // Wire up input dialog completion callback - sends dialog result to server
        this.cs2Vm.onInputDialogComplete = (type, value) => {
            console.log(`[InputDialog] Complete: type=${type}, value=${value}`);
            if (type === "count") {
                const raw = typeof value === "number" ? value : parseInt(String(value), 10) || 0;
                const amount = Number.isFinite(raw)
                    ? Math.max(-2147483648, Math.min(2147483647, raw | 0))
                    : 0;
                const tradeQuantity = this.pendingTradeQuantityAction;
                if (tradeQuantity) {
                    this.pendingTradeQuantityAction = null;
                    const quantity = Math.min(tradeQuantity.maximum, Math.max(1, amount));
                    if (tradeQuantity.action === "offer") {
                        sendTradeOffer(tradeQuantity.slot, tradeQuantity.itemId, quantity);
                    } else {
                        sendTradeRemove(tradeQuantity.slot, tradeQuantity.itemId, quantity);
                    }
                    return;
                }
                sendBankCustomQuantity(amount);
            } else if (type === "name" || type === "obj") {
                const text = String(value ?? "");
                sendResumeNameDialog(text);
                console.log(`[InputDialog] Name dialog submitted: "${text}"`);
            } else if (type === "string") {
                const text = String(value ?? "");
                sendResumeStringDialog(text);
                console.log(`[InputDialog] String dialog submitted: "${text}"`);
            }
        };

        // IMPORTANT (): Cache-loaded listener arrays are in the form [scriptId, ...args].
        // These must be executed via runScriptEvent/executeScriptListener so the VM can split args
        // correctly and substitute magic values. Do NOT pass the scriptId as a normal int arg.
        this.widgetManager.onLoadListener = (_scriptId, widget) => {
            if (Array.isArray(widget?.onLoad)) this.executeWidgetOnLoad(widget, widget.onLoad);
        };

        this.widgetManager.onResizeListener = (_scriptId, widget) => {
            if (Array.isArray(widget?.onResize))
                this.executeScriptListener(widget, widget.onResize);
        };

        // Invoker for runtime-set onResize handlers (set via IF_SETONRESIZE / CC_SETONRESIZE)
        this.widgetManager.onResizeInvoker = (widget) => {
            this.cs2Vm.invokeEventHandler(widget, "onResize");
        };

        // Invoker for runtime-set onLoad handlers (set via IF_SETONLOAD / CC_SETONLOAD)
        this.widgetManager.onLoadInvoker = (widget) => {
            this.cs2Vm.invokeEventHandler(widget, "onLoad");
        };

        // Invoker for runtime-set onSubChange handlers (set via IF_SETONSUBCHANGE / CC_SETONSUBCHANGE)
        // Critical for OSRS tab icons: when sub-interfaces are mounted, toplevel_subchange runs
        // which calls toplevel_sidebuttons_enable to show/hide tab icons based on if_hassub
        this.widgetManager.onSubChangeInvoker = (widget) => {
            this.cs2Vm.invokeEventHandler(widget, "onSubChange");
        };

        this.widgetManager.onDialogAbortInvoker = (widget) => {
            this.cs2Vm.invokeEventHandler(widget, "onDialogAbort");
        };

        // Cache-loaded onSubChange handler arrays (Object[] in Java).
        // Critical for tab visibility/highlight logic (toplevel_subchange is cache-defined).
        this.widgetManager.onSubChangeListener = (_scriptId, widget) => {
            if (Array.isArray(widget?.onSubChange))
                this.executeScriptListener(widget, widget.onSubChange);
        };

        // Clean up click targets when interfaces close to prevent stale/ghost click regions
        this.widgetManager.onInterfaceClose = (groupId) => {
            this.widgetInputController.onInterfaceClosed(groupId);
            this.customInterfaces.onInterfaceClosed(groupId);
            // The click registry is on the WidgetsOverlay's GL canvas, not the main game canvas
            const glCanvas = (this.renderer as any)?.getWidgetsGLCanvas?.();
            if (glCanvas) {
                cleanupInterfaceClickTargets(glCanvas, groupId);
            }
        };
        // Deleted dynamic widgets never draw again, so nothing else drops their click targets.
        this.widgetManager.onWidgetUnregistered = (uid) => {
            const glCanvas = (this.renderer as any)?.getWidgetsGLCanvas?.();
            if (glCanvas) cleanupWidgetClickTarget(glCanvas, uid);
        };
        this.widgetManager.onWidgetRebuildKept = (before, after) => {
            const glCanvas = (this.renderer as any)?.getWidgetsGLCanvas?.();
            if (glCanvas) keepCancelSelectionTarget(glCanvas, before, after);
        };

        this.playerAnimController = new PlayerAnimController(
            this.playerEcs,
            this.seqTypeLoader,
            this.seqFrameLoader,
            (serverId, index, seqType, frame) =>
                this.handleSeqFrameSounds(seqType, frame, {
                    position: {
                        x: this.playerEcs.getX(index) | 0,
                        y: this.playerEcs.getY(index) | 0,
                        z: (this.playerEcs.getLevel(index) | 0) * 128,
                    },
                    isLocalPlayer: serverId === (this.controlledPlayerServerId | 0),
                    source: { player: serverId },
                }),
        );
        // PlayerEcs needs SeqType metadata for OSRS-parity movement blocking (sequenceDelay/priority checks).
        this.playerEcs.setSeqTypeLoader?.(this.seqTypeLoader);
        this.npcEcs.setSeqTypeLoader?.(this.seqTypeLoader);
        this.playerMovementSync = new PlayerMovementSync(
            this.playerEcs,
            this.playerAnimController,
            this.resolvePlayerPlane,
            this.npcEcs,
            this.seqTypeLoader,
            // A run step is rebuilt with the client's route finder. On a boat deck (its own scene,
            // no main-world collision) the deck counts as open floor: the server has already
            // checked the run against the deck, so only the step between two deck tiles is drawn.
            (plane: number, x: number, y: number) =>
                ClientState.isWorldEntityTile(x, y) ? 0 : this.renderer.getCollisionFlagAt(plane, x, y),
            {
                projectDeckToWorld: (entityIndex, fineX, fineY) =>
                    (this.renderer as { projectDeckToWorld?: (entityIndex: number, fineX: number, fineY: number) => { x: number; y: number } | undefined } | undefined)
                        ?.projectDeckToWorld?.(entityIndex, fineX, fineY),
                orientationOf: (entityIndex) => this.worldViewManager.getWorldEntity(entityIndex)?.position.orientation,
            },
        );
        this.continuousMovement = new ContinuousMovement(this.playerEcs, () => this.controlledPlayerServerId,
            sendMovementInput, (plane, x, y) => this.renderer.getCollisionFlagAt(plane, x, y), this.resolvePlayerPlane);
        this.playerSyncManager = new PlayerSyncManager({
            ecs: this.playerEcs,
            movementSync: this.playerMovementSync,
            animController: this.playerAnimController,
            npcEcs: this.npcEcs,
            onSpotAnimation: (event) => {
                try {
                    // Keep cast-spot timing parity when player spot animations come from
                    // binary player sync update blocks instead of standalone `spot` messages.
                    try {
                        const sid = event.serverId | 0;
                        const spotId = event.spotId | 0;
                        if (spotId >= 0) {
                            this.lastCastSpotStartCycleByPlayer.set(sid, event.startCycle | 0);
                            this.lastSpotGraphicByPlayer.set(sid, spotId);
                        } else {
                            this.lastCastSpotStartCycleByPlayer.delete(sid);
                            this.lastSpotGraphicByPlayer.delete(sid);
                        }
                    } catch {}
                    this.renderer?.registerSpotAnimation(event);
                    notifyActorGraphic({ type: "player", serverId: event.serverId, graphic: event.spotId });
                } catch (err) {
                    console.warn("[OsrsClient] registerSpotAnimation failed", err);
                }
            },
            onHitsplat: (payload) => {
                if ((globalThis as any)?.DEBUG_HITSPLATS) {
                    try {
                        console.log(
                            `[hitsplat] ${payload.targetType} ${payload.targetId} damage=${
                                payload.damage
                            } serverTick=${payload.tick} clientTick=${getCurrentTick()}`,
                            payload,
                        );
                    } catch {}
                }
                notifyActorHitsplat(payload);
                if (this.renderer) this.renderer.registerHitsplat(payload as any);
                else this.hitsplatFlush.queueHitsplat(payload as any);
            },
            onHealthBar: (payload) => {
                this.clientPlugins.onHealthBar({ type: "player", ...payload });
                notifyActorHealth({ type: "player", ...payload });
                try {
                    if (this.renderer) {
                        (this.renderer as any).registerPlayerHealthBarUpdate?.(payload);
                    } else {
                        this.hitsplatFlush.queuePlayerHealthBar(payload as any);
                    }
                } catch (err) {
                    console.warn("[OsrsClient] registerPlayerHealthBarUpdate failed", err);
                }
            },
            onPublicChat: ({ serverId, text, playerType, modIcon, autoChat }) => {
                try {
                    const ecsIndex = this.playerEcs.getIndexForServerId(serverId | 0);
                    const fromName =
                        ecsIndex === undefined ? "" : (this.playerEcs.getName(ecsIndex) ?? "");
                    const icon =
                        typeof modIcon === "number" && modIcon >= 0 ? `<img=${modIcon | 0}>` : "";
                    const sender = `${icon}${fromName}`;
                    const typeInfo = getPlayerTypeInfo(playerType ?? 0);
                    const privileged = typeInfo?.isPrivileged === true;
                    const isAuto = autoChat === true;
                    const messageType = privileged ? (isAuto ? 91 : 1) : isAuto ? 90 : 2;
                    // public chat (player sync block) populates chat history so
                    // `onChatTransmit` listeners (chatbox scripts) behave correctly.
                    chatHistory.addMessage(messageType, text, sender, "");
                    // Mark chat cycle instead of directly triggering handlers.
                    // Use markChatTransmit() which handles timing when async events arrive
                    // after processWidgetTransmits has already run this tick.
                    markChatTransmit();
                } catch {}
            },
            overheadChatText: (serverId, text) => {
                const isLocal = (serverId | 0) === (this.controlledPlayerServerId | 0);
                // No text means nothing is drawn over the player.
                if (isOverheadChatFiltered(this.cs2Vm?.messageFilter, text, isLocal)) return "";
                const ecsIndex = this.playerEcs.getIndexForServerId(serverId | 0);
                const name = ecsIndex === undefined ? "" : (this.playerEcs.getName(ecsIndex) ?? "");
                return this.clientPlugins.overheadChatText(name, text);
            },
            resolveTilePlane: this.resolvePlayerPlane,
            onInteractionIndex: (serverId, interactionIndex) => {
                if ((serverId | 0) === (this.controlledPlayerServerId | 0)) {
                    this.playerInteractionSystem.syncServerInteraction(interactionIndex);
                }
            },
            onAppearanceUpdate: (serverId, data) => {
                try {
                    this.applyBitstreamAppearance(serverId, data);
                } catch (err) {
                    console.warn("[OsrsClient] appearance update failed", err);
                }
            },
            onWorldViewAssignment: (ecsIndex, worldViewId) => {
                if (worldViewId >= 0) {
                    this.worldViewManager.addPlayerToWorldView(worldViewId, ecsIndex);
                }
            },
        });
        this.npcMovementSync = new NpcMovementSync(this.npcEcs);
        this.widgetSessionManager = new WidgetSessionManager();
        const handleWidgetPayload = (payload: any) => {
            if (this.pendingInterfaceUpdates.defer(payload)) {
                return;
            }
            if (this.holdForUnloadedGroup(payload)) {
                return;
            }
            if (payload.action !== "set_text" && (payload as any).uid !== 10616865) {
                console.log("[OsrsClient] widget event", payload);
            }
            if (payload?.action === "close") {
                console.log("[OsrsClient] Server closing widget", payload.groupId);
                if ((payload.groupId | 0) === 12) {
                    const cfg: any = (globalThis as any).__cs2Trace;
                    if (cfg && cfg.enabled === true) {
                        cfg.enabled = false;
                        console.log("[CS2] trace disabled (bank close)");
                    }
                }
                this.widgetSessionManager.forceClose(payload.groupId);
            } else if (payload?.action === "open") {
                const hadEntry = this.widgetSessionManager.isOpen(payload.groupId);
                const acknowledged = this.widgetSessionManager.acknowledgeOpen(payload.groupId, {
                    modal: payload.modal,
                    triggerOpen: false,
                });
                if (!hadEntry && !acknowledged) {
                    // Server-initiated open with no existing session entry
                    // Create a session entry to handle server-opened widgets (like bank)
                    console.log(
                        "[OsrsClient] creating session for server-initiated widget open",
                        payload.groupId,
                    );
                    this.widgetSessionManager.open(payload.groupId, {
                        modal: payload.modal ?? false,
                        close: (reason) => {
                            console.log(
                                "[OsrsClient] closing server-initiated widget",
                                payload.groupId,
                                reason,
                            );
                            // Notify server when user closes the widget
                            if (reason === "user") {
                                sendWidgetClose(payload.groupId);
                            }
                        },
                    });
                }
            } else if (payload?.action === "set_root") {
                console.log("[OsrsClient] Server setting root interface", payload.groupId);
                if (this.widgetManager) {
                    const previousMounts = [...this.serverSubInterfaces];
                    const previousRoot = this.widgetManager.rootInterface;
                    const gameframes = [161, 164, 165, 548, 601];
                    const transfers = gameframes.includes(previousRoot) && gameframes.includes(payload.groupId)
                        ? new Map<number, number>() : undefined;
                    const transferredTargets = new Set<number>();
                    if (transfers) {
                        const parents = this.widgetManager.interfaceParents;
                        // Nested mounts keep their component address when their containing pane moves.
                        for (const [target] of parents) {
                            if ((target >>> 16) !== previousRoot) transfers.set(target, target);
                        }
                        for (const [standardTargetUid, entry] of previousMounts) {
                            const source = this.mapGameframeTargetUid(standardTargetUid, previousRoot);
                            const target = this.mapGameframeTargetUid(standardTargetUid, payload.groupId);
                            if (source >= 0 && target >= 0 &&
                                this.widgetManager.getSubInterface(source)?.group === entry.payload.groupId) {
                                transfers.set(source, target);
                                transferredTargets.add(standardTargetUid);
                            }
                        }
                        // ...but not when that pane is dropped: a mount inside it closes with it (and is
                        // announced as closed), however deep, instead of staying mounted out of sight.
                        for (let pruned = true; pruned;) {
                            pruned = false;
                            const keptGroups = new Set([...transfers.keys()].map((target) => parents.get(target)?.group));
                            for (const source of [...transfers.keys()]) {
                                if ((source >>> 16) === previousRoot || keptGroups.has(source >>> 16)) continue;
                                transfers.delete(source);
                                transferredTargets.delete(source);
                                pruned = true;
                            }
                        }
                    }
                    // Set varc 170 (display mode) based on the root interface
                    // Enum 185 maps: 0->1137 (161 widgets), 1->1101, 2->1067, 3->1175, 4->1293
                    // For interface 161/165, use mode 0 since Enum 1137 has interface 161 tab widgets
                    if (this.varManager) {
                        let displayMode = 0;
                        if (payload.groupId === 161 || payload.groupId === 165) {
                            displayMode = 0; // 161 = resizable, 165 = fullscreen - both use Enum 1137
                        } else if (payload.groupId === 548) {
                            displayMode = 0; // Fixed mode also uses Enum 1137
                        } else if (payload.groupId === 164) {
                            displayMode = 1; // Resizable classic
                        } else if (payload.groupId === 601) {
                            displayMode = 3; // Mobile
                        }
                        this.varManager.setVarcInt(170, displayMode);
                        console.log(`[OsrsClient] Set varc 170 (display mode) = ${displayMode}`);
                        // Initialize varc 171 (selected tab index) to 3 (inventory) if not already set
                        // This matches toplevel_init behavior: if (%varcint171 <= 0) { %varcint171 = 3; }
                        const currentTab = this.varManager.getVarcInt(171);
                        if (currentTab === undefined || currentTab <= 0) {
                            this.varManager.setVarcInt(171, 3);
                            console.log(`[OsrsClient] Set varc 171 (selected tab) = 3 (inventory)`);
                        }
                        if (payload.groupId !== 601) {
                            // The custom desktop sidebar lives outside the canvas, so disable the
                            // cache popout panel reservation that would otherwise shrink gameframe.
                            this.varManager.setVarbit(VARBIT_POPOUT_PANEL_DESKTOP_DISABLED, 1);
                            this.varManager.setVarbit(VARBIT_POPOUT_OPEN, 0);
                        }
                    }
                    setRootKeepingModalSize(this.widgetManager, this.varManager, payload.groupId, transfers,
                        transferredTargets);
                    this.widgetInputController.invalidateHoverCache();
                    // PERF: Clear CS2 handler caches when switching root interfaces
                    // This prevents memory leaks from stale cached widget references
                    this.cs2Vm.clearHandlerCaches();
                    // Transfers preserve widgets and listeners, without replaying onLoad,
                    // postScripts or the original hidden state. Only bootstrap opens and
                    // panes previously absent from the layout need initialization.
                    for (const [standardTargetUid, entry] of previousMounts) {
                        if (transferredTargets.has(standardTargetUid)) continue;
                        // A nested mount comes back with its pane (opened before it), not into an unmounted one.
                        const container = (standardTargetUid >>> 16) & 0xffff;
                        if (!gameframes.includes(container) &&
                            this.widgetManager.getContainerUidForGroup(container) === undefined) continue;
                        this.mountSubInterface({
                            ...entry.payload,
                            targetUid: standardTargetUid,
                        }, true);
                    }
                    // Trigger initial onVarTransmit for root interface widgets
                    this.triggerInitialVarTransmitForGroup(payload.groupId);
                    // Mark widgets loaded for transmit processing optimization
                    markWidgetsLoaded();
                    // Changing between the mobile and a desktop layout: Mark tile and the blocked
                    // Walk here belong to the layout that set them.
                    if (transfers && (previousRoot === MOBILE_ROOT_INTERFACE_ID) !==
                        (payload.groupId === MOBILE_ROOT_INTERFACE_ID)) {
                        this.scheduleMobileHotkeyFeatureRefresh();
                    }

                    // notification_display (660) is mounted into the toplevel
                    // "notifications" component (toplevel_*:notifications), and its visibility
                    // is controlled by CS2 scripts (3343-3348), not by hiding the root widget.
                    // IMPORTANT: Do not mount immediately. The cache default state of 660 contains
                    // placeholder widgets, and OSRS does not show them. We mount on-demand when a
                    // notification is actually displayed (onNotificationDisplay).
                }
            } else if (payload?.action === "open_sub") {
                this.widgetTransmitProcessor.onServerOpen(
                    this.mapGameframeTargetUid(Number(payload.targetUid) | 0),
                    payload.groupId | 0,
                );
                console.log(
                    `[OsrsClient] Server opening sub-interface: group ${
                        payload.groupId
                    } into widget ${payload.targetUid} (0x${(payload.targetUid | 0).toString(16)})`,
                );
                // Apply varps/varbits BEFORE opening the interface so scripts can read them.
                if (this.varManager) {
                    this._serverVarpSync = true;
                    try {
                        if (payload.varps) {
                            for (const [id, value] of Object.entries(payload.varps)) {
                                console.log(`[OsrsClient] Setting varp ${id} = ${value}`);
                                this.varManager.setServerVarp(Number(id), Number(value));
                            }
                        }
                        if (payload.varbits) {
                            for (const [id, value] of Object.entries(payload.varbits)) {
                                console.log(`[OsrsClient] Setting varbit ${id} = ${value}`);
                                this.varManager.setServerVarbit(Number(id), Number(value));
                            }
                        }
                    } finally {
                        this._serverVarpSync = false;
                    }
                }

                // Execute preScripts BEFORE mounting the interface.
                if (Array.isArray(payload.preScripts) && this.cs2Vm) {
                    for (const ps of payload.preScripts) {
                        const scriptId = ps?.scriptId | 0;
                        const args = ps?.args || [];
                        this.runWidgetScopedClientScript(payload.targetUid, scriptId, args, "pre");
                    }
                }
                if (this.widgetManager) {
                    if (this.widgetManager.getGroup(payload.groupId | 0)) {
                        this.mountSubInterface(payload);
                    } else {
                        // A server-defined interface the client has not seen yet: fetch its
                        // definition, then mount. Updates for it that arrive in the meantime
                        // (its contents, sent with the open) are held and applied once its
                        // widgets exist.
                        const pendingGroupId = payload.groupId | 0;
                        const pendingTargetUid = payload.targetUid | 0;
                        const pendingOpen = { groupId: pendingGroupId };
                        this.pendingInterfaceOpens.set(pendingTargetUid, pendingOpen);
                        this.pendingInterfaceUpdates.open(pendingGroupId);
                        void fetchInterfaceDefinition(pendingGroupId).then((definition) => {
                            if (this.pendingInterfaceOpens.get(pendingTargetUid) !== pendingOpen) {
                                return;
                            }
                            this.pendingInterfaceOpens.delete(pendingTargetUid);
                            if (!definition || !setCustomInterface(definition)) {
                                console.error(
                                    `[OsrsClient] cannot open group ${pendingGroupId}: it is not in the cache and has no server definition`,
                                );
                                this.pendingInterfaceUpdates.cancel(pendingGroupId);
                                return;
                            }
                            this.mountSubInterface(payload);
                            // The interface's contents were sent with the open; apply them
                            // now that its widgets exist.
                            this.pendingInterfaceUpdates.flush(pendingGroupId, (queued) =>
                                this.handleWidgetPayload?.(queued),
                            );
                        });
                    }
                }
            } else if (payload?.action === "trigger_ondialogabort") {
                this.widgetManager?.triggerOnDialogAbort();
            } else if (payload?.action === "close_sub") {
                const closingUid = this.mapGameframeTargetUid(Number(payload.targetUid) | 0);
                const close = () => this.closeServerSubInterface(Number(payload.targetUid) | 0);
                if (!this.widgetTransmitProcessor.holdServerClose(closingUid, close)) close();
            } else if (payload?.action === "set_text") {
                const uid = Number(payload.uid) | 0;
                const text = typeof payload.text === "string" ? payload.text : String(payload.text);
                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w) {
                    if (typeof payload.serverOwned === "boolean") {
                        this.widgetManager.setServerOwnedWidget(uid, payload.serverOwned);
                    }
                    if (!this.customInterfaces.handleSetText(uid, text)) {
                        w.text = text;
                        markWidgetInteractionDirty(w);
                        invalidateWidgetContent(this.widgetManager, w, "server-set-text");
                    }
                }
            } else if (payload?.action === "set_actions") {
                const w = this.widgetManager?.getWidgetByUid(Number(payload.uid) | 0);
                if (w && Array.isArray(payload.actions)) {
                    w.actions = payload.actions.slice(0, 32).map((action: unknown) => String(action ?? ""));
                    markWidgetInteractionDirty(w);
                    invalidateWidgetContent(this.widgetManager, w, "server-set-actions");
                }
            } else if (payload?.action === "set_hidden") {
                const uid = Number(payload.uid) | 0;
                const hidden = !!payload.hidden;
                if (this.customInterfaces.handleSetHidden?.(uid, hidden)) return;
                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w && this.widgetManager && (w.hidden !== hidden || w.isHidden !== hidden)) {
                    w.isHidden = hidden;
                    w.hidden = hidden;

                    // hiding does not affect layout, showing can (we skip layout while hidden).
                    if (hidden) {
                        this.widgetManager.invalidateWidgetRender(w, "server-set-hidden");
                    } else {
                        this.widgetManager.invalidateWidget(w, "server-set-hidden");
                        // When a previously hidden interface becomes visible,
                        // pending transmit handlers (var/inv/stat) must be processed even if no new
                        // events occurred this tick.
                        markWidgetsLoaded();
                    }
                }
            } else if (payload?.action === "set_model") {
                const w = this.widgetManager?.getWidgetByUid(Number(payload.uid) | 0);
                if (w) {
                    clearModelFlags(w);
                    w.modelType = 1;
                    w.modelId = Number(payload.modelId) | 0;
                    w.itemId = -1;
                    w.itemQuantity = 0;
                    invalidateWidgetContent(this.widgetManager, w, "server-set-model");
                }
            } else if (payload?.action === "set_angle") {
                // IF_SETANGLE: as the cs2 op, the model's x and y angles and zoom.
                const w = this.widgetManager?.getWidgetByUid(Number(payload.uid) | 0);
                if (w) {
                    w.modelAngleX = w.rotationX = Number(payload.angleX) | 0;
                    w.modelAngleY = w.rotationY = Number(payload.angleY) | 0;
                    w.modelZoom = Number(payload.zoom) | 0;
                    invalidateWidgetContent(this.widgetManager, w, "server-set-angle");
                }
            } else if (payload?.action === "set_rotate_speed") {
                // IF_SETROTATESPEED: yaw speed in the high short, x speed in the low, per cycle.
                const w = this.widgetManager?.getWidgetByUid(Number(payload.uid) | 0);
                if (w) {
                    w.modelRotationSpeed = (((Number(payload.speedY) | 0) & 0xffff) << 16) | ((Number(payload.speedX) | 0) & 0xffff);
                    invalidateWidgetContent(this.widgetManager, w, "server-set-rotate-speed");
                }
            } else if (payload?.action === "set_colour") {
                // IF_SETCOLOUR: as the cs2 op, the colour of text and rectangles alike.
                const w = this.widgetManager?.getWidgetByUid(Number(payload.uid) | 0);
                const colour = Number(payload.colour) | 0;
                if (w && w.color !== colour) {
                    w.textColor = colour;
                    w.color = colour;
                    invalidateWidgetContent(this.widgetManager, w, "server-set-colour");
                }
            } else if (payload?.action === "set_position") {
                // IF_SETPOSITION: as the cs2 op, move within the parent and keep the modes.
                const w = this.widgetManager?.getWidgetByUid(Number(payload.uid) | 0);
                if (w) {
                    w.rawX = Number(payload.x) | 0;
                    w.rawY = Number(payload.y) | 0;
                    if (w.xPositionMode === 0) w.x = w.rawX;
                    if (w.yPositionMode === 0) w.y = w.rawY;
                    this.widgetManager.invalidateWidget(w, "server-set-position");
                }
            } else if (payload?.action === "set_item") {
                const uid = Number(payload.uid) | 0;
                const itemId = Number(payload.itemId) | 0;
                const quantityRaw = payload.quantity;
                const quantity =
                    typeof quantityRaw === "number" && Number.isFinite(quantityRaw)
                        ? Math.max(1, quantityRaw | 0)
                        : 1;

                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w) {
                    const existingType = Number((w as any).type) | 0;
                    const normalizedItemId = itemId >= 0 ? itemId : -1;
                    const normalizedQuantity = normalizedItemId >= 0 ? quantity : 0;

                    if (existingType === 5) {
                        (w as any).itemId = normalizedItemId;
                        (w as any).itemQuantity = normalizedQuantity;
                        if (typeof (w as any).itemQuantityMode !== "number") {
                            (w as any).itemQuantityMode = 2;
                        }
                        markWidgetInteractionDirty(w);
                        invalidateWidgetContent(this.widgetManager, w, "server-set-item");
                    } else if (normalizedItemId < 0) {
                        (w as any).itemId = -1;
                        (w as any).itemQuantity = 0;
                        (w as any).modelId = -1;
                        markWidgetInteractionDirty(w);
                        invalidateWidgetContent(this.widgetManager, w, "server-set-item");
                    } else {
                        let obj = this.objTypeLoader?.load?.(normalizedItemId);
                        // For stackable items (coins, etc.), get the correct model
                        // based on quantity using countObj/countCo arrays.
                        // The server sends the amountOrZoom value which determines the model.
                        if (
                            obj &&
                            typeof (obj as any).getCountObj === "function" &&
                            this.objTypeLoader
                        ) {
                            obj = (obj as any).getCountObj(this.objTypeLoader, quantity);
                        }
                        const modelId =
                            typeof (obj as any)?.model === "number" && (obj as any).model >= 0
                                ? ((obj as any).model as number) | 0
                                : Math.max(0, normalizedItemId | 0);
                        (w as any).type = 6;
                        (w as any).modelId = modelId;
                        (w as any).itemId = normalizedItemId;
                        (w as any).itemQuantity = quantity;
                        (w as any).modelOrthog = true;
                        if (obj) initializeWidgetItemModel(w, obj);
                        markWidgetInteractionDirty(w);
                        invalidateWidgetContent(this.widgetManager, w, "server-set-item");
                    }
                }
            } else if (payload?.action === "set_npc_head") {
                const uid = Number(payload.uid) | 0;
                const npcId = Number(payload.npcId) | 0;
                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w) {
                    (w as any).type = 6;
                    (w as any).modelType = 2;
                    (w as any).modelId = npcId;
                    (w as any).isNpcChathead = npcId >= 0;
                    (w as any).npcTypeId = npcId >= 0 ? npcId : undefined;
                    (w as any).isPlayerChathead = false;
                    (w as any).isPlayerModel = false;
                    (w as any).playerAppearance = undefined;
                    invalidateWidgetContent(this.widgetManager, w, "server-set-npc-head");
                }
            } else if (payload?.action === "set_animation") {
                const uid = Number(payload.uid) | 0;
                const animationId = Number(payload.animationId) | 0;
                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w) {
                    (w as any).animationId = animationId;
                    (w as any).sequenceId = animationId;
                    invalidateWidgetContent(this.widgetManager, w, "server-set-animation");
                }
            } else if (payload?.action === "set_player_head") {
                const uid = Number(payload.uid) | 0;
                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w) {
                    const idx = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
                    const appearance =
                        idx !== undefined ? this.playerEcs.getAppearance(idx) : undefined;
                    (w as any).type = 6;
                    (w as any).modelType = 3;
                    (w as any).modelId = -1;
                    (w as any).isNpcChathead = false;
                    (w as any).npcTypeId = undefined;
                    (w as any).isPlayerChathead = true;
                    (w as any).isPlayerModel = false;
                    (w as any).playerAppearance = appearance
                        ? {
                              gender: appearance.gender,
                              npcTransformationId: appearance.npcTransformationId,
                              colors: Array.from(appearance.colors ?? []),
                              kits: Array.from(appearance.kits ?? []),
                              equip: Array.from(appearance.equip ?? []),
                          }
                        : undefined;
                    invalidateWidgetContent(this.widgetManager, w, "server-set-player-head");
                }
            } else if (payload?.action === "set_flags") {
                // Set widget flags override (enables/disables click permissions)
                const uid = Number(payload.uid) | 0;
                const flags = Number(payload.flags) | 0;
                const w = this.widgetManager?.getWidgetByUid(uid);
                if (w && this.widgetManager) {
                    this.widgetManager.setWidgetFlagsOverride(w, flags);
                    markWidgetInteractionDirty(w);
                    invalidateWidgetContent(this.widgetManager, w, "flags");
                }
            } else if (payload?.action === "set_flags_range") {
                // IF_SETEVENTS packet - sets flags for a range of child indices.
                // Stores flags with keys:
                //   key = (uid << 32) | childIndex for each childIndex in [from, to]
                // Dynamic children (CC_CREATE) have id=parentUid and childIndex from the script.
                // When getWidgetFlags is called on a dynamic child, it looks up (child.id << 32) | child.childIndex.
                const uid = Number(payload.uid) | 0;
                // -1 may arrive as 65535 (0xFFFF) due to unsigned transmission.
                // Static widgets use childIndex=-1, so normalize 65535 back to -1.
                let fromSlot = Number(payload.fromSlot) | 0;
                let toSlot = Number(payload.toSlot) | 0;
                if (fromSlot === 65535) fromSlot = -1;
                if (toSlot === 65535) toSlot = -1;
                const flags = Number(payload.flags) | 0;
                // IF_SETEVENTS_V2 adds a transmit mask for ops 1-32.
                const opMask = payload.opMask === undefined ? undefined : Number(payload.opMask) | 0;
                if (this.widgetManager) {
                    const parent = this.widgetManager.getWidgetByUid(uid);
                    const children = Array.isArray((parent as any)?.children)
                        ? ((parent as any).children as any[])
                        : [];
                    // Set flags for each childIndex in the range [fromSlot, toSlot]
                    // The uid becomes the 'id' component of the key (matches dynamic child's id field)
                    for (let childIndex = fromSlot; childIndex <= toSlot; childIndex++) {
                        this.widgetManager.setWidgetFlagsByKey(uid, childIndex, flags, opMask);
                        const child = childIndex >= 0 ? children[childIndex] : parent;
                        if (child) {
                            markWidgetInteractionDirty(child);
                            invalidateWidgetContent(this.widgetManager, child, "flags-range");
                        }
                    }
                    if (parent) {
                        markWidgetInteractionDirty(parent);
                        invalidateWidgetContent(this.widgetManager, parent, "flags-range");
                    }
                }
            } else if (payload?.action === "inventory_stop_transmit") {
                stopInventoryTransmit(inventoriesMap, payload.inventoryId, this.serverSentInventoryIds);
            } else if (payload?.action === "run_script") {
                // RUNCLIENTSCRIPT packet - run a CS2 script with arguments
                const scriptId = Number(payload.scriptId) | 0;
                const args = payload.args;
                // A negative id carries only vars and inventories (see below).
                if (scriptId !== 0 && this.cs2Vm && Array.isArray(args)) {
                    if (
                        (scriptId === SCRIPT_HIGHLIGHT_SCREEN_COMPONENT ||
                            scriptId === SCRIPT_HIGHLIGHT_TEXTBOX_DEFAULT) &&
                        this.widgetManager?.meslayerContinueWidget
                    ) {
                        this.widgetManager.invalidateWidgetRender(
                            this.widgetManager.meslayerContinueWidget,
                            "tutorial-highlight-resume",
                        );
                        this.widgetManager.meslayerContinueWidget = null;
                    }
                    console.log(`[OsrsClient] run_script: scriptId=${scriptId}, args=`, args);
                    if (scriptId === SCRIPT_CHATBOX_SEARCH) {
                        openChatboxSearch(args);
                    } else if (scriptId === SCRIPT_CHATBOX_SEARCH_CLOSE) {
                        setSpawnSearch(null);
                    }
                    // Apply varps/varbits BEFORE running the script so it can read them
                    if (this.varManager) {
                        this._serverVarpSync = true;
                        try {
                            if (payload.varps) {
                                for (const [id, value] of Object.entries(payload.varps)) {
                                    console.log(
                                        `[OsrsClient] run_script: Setting varp ${id} = ${value}`,
                                    );
                                    this.varManager.setServerVarp(Number(id), Number(value));
                                }
                            }
                            if (payload.varbits) {
                                for (const [id, value] of Object.entries(payload.varbits)) {
                                    console.log(
                                        `[OsrsClient] run_script: Setting varbit ${id} = ${value}`,
                                    );
                                    this.varManager.setServerVarbit(Number(id), Number(value));
                                }
                            }
                        } finally {
                            this._serverVarpSync = false;
                        }
                    }
                    if (payload.inventories) {
                        for (const [id, snapshot] of Object.entries(
                            payload.inventories as Record<
                                number,
                                { capacity: number; slots: any[] }
                            >,
                        )) {
                            const inventoryId = Number(id) | 0;
                            const capacity = Math.max(0, Number(snapshot.capacity) | 0);
                            let inventory = inventoriesMap.get(inventoryId);
                            if (!inventory || inventory.capacity !== capacity) {
                                inventory = new Inventory(capacity);
                                inventoriesMap.set(inventoryId, inventory);
                            }
                            inventory.setSnapshot(
                                Array.isArray(snapshot.slots) ? snapshot.slots : [],
                                { selectedSlot: null },
                            );
                            this.serverSentInventoryIds.add(inventoryId);
                            // Interfaces listening to this inventory redraw, as for any update;
                            // an "other" inventory (id + 32768) notifies listeners of its id.
                            markInvTransmit(inventoryId & 0x7fff);
                        }
                    }
                    const intArgs: number[] = [];
                    const stringArgs: string[] = [];
                    const longArgs: bigint[] = [];
                    for (const arg of args) {
                        if (typeof arg === "number") {
                            intArgs.push(arg | 0);
                        } else if (typeof arg === "bigint") {
                            longArgs.push(arg);
                        } else if (typeof arg === "string") {
                            stringArgs.push(arg);
                        }
                    }

                    // A negative id carries only vars and inventories, with no script to run.
                    const script = scriptId >= 0 ? this.cs2Vm.context.loadScript(scriptId) : null;
                    const afterLoginBootstrap = () => {
                        // 876 closes the side tab without hiding the tap-to-drop overlay that
                        // toplevel onLoad may already have shown, and it does not rebuild
                        // inventory ops after SETTAPTODROP. 2359 does both. 7581/6684 then
                        // install Tag and rebuild the outline style from the restored bits.
                        this.scheduleMobileTapToDropRefresh();
                        this.scheduleMobileHotkeyFeatureRefresh();
                    };
                    if (script) {
                        try {
                            this.cs2Vm.run(script, intArgs, stringArgs, undefined, longArgs, args);
                        } finally {
                            if (scriptId === SCRIPT_LOGIN_BOOTSTRAP) afterLoginBootstrap();
                        }
                    } else if (scriptId === SCRIPT_LOGIN_BOOTSTRAP) {
                        void this.clientScripts.loadWithRetry(scriptId).then((loaded) => {
                            try {
                                if (loaded && this.cs2Vm) {
                                    this.cs2Vm.run(loaded, intArgs, stringArgs, undefined, longArgs, args);
                                }
                            } finally {
                                afterLoginBootstrap();
                            }
                        });
                    }
                }
            } else if ((payload as any)?.action === "set_varbits") {
                // Server-initiated varbit sync without running a script
                // Used when server needs to update varbits but client handles UI via onVartransmit
                if (this.varManager && (payload as any).varbits) {
                    console.log("[OsrsClient] set_varbits: Syncing varbits from server");
                    this._serverVarpSync = true;
                    try {
                        for (const [id, value] of Object.entries((payload as any).varbits)) {
                            console.log(
                                `[OsrsClient] set_varbits: Setting varbit ${id} = ${value}`,
                            );
                            this.varManager.setServerVarbit(Number(id), Number(value));
                        }
                    } finally {
                        this._serverVarpSync = false;
                    }
                }
            }
        };
        this.handleWidgetPayload = handleWidgetPayload;
        this.unsubscribeWidgetEvents = subscribeWidgetEvents(handleWidgetPayload);
        this.unsubscribeNpcInfo = subscribeNpcInfo((payload: NpcInfoPayload) => {
            try {
                this.applyNpcInfo(payload);
            } catch (err) {
                console.warn("[OsrsClient] npc_info error", err);
            }
        });
        this.unsubscribeNpcSpecificEffects = subscribeNpcSpecificEffects(effect => {
            if (effect.kind === "headicon") {
                applyNpcSpecificHeadIcon(this.npcEcs, this.npcHeadIcons,
                    typeId => this.headIconNpcType(typeId), effect);
            } else {
                applyNpcSpecificEffect(this.npcEcs, this.renderer, effect, getClientCycle());
            }
        });
        // Subscribe to server-side GFX (spot) messages and forward to renderer
        try {
            const unsubVisual=subscribePluginMessages(message => {
                if (
                    handleChatIconsPluginMessage(message, {
                        getLocalChatIcons: () => this.localChatNameIcons,
                        setLocalChatIcons: (icons) => {
                            this.localChatNameIcons = icons;
                        },
                        markChatTransmit,
                        widgetManager: this.widgetManager,
                        executeScriptListener: (widget, listener) =>
                            this.executeScriptListener(widget as any, listener),
                    })
                ) {
                    return;
                }
                if (message.channel === "teleport:destination") {
                    const { x, y, level } = message.data;
                    if ([x, y, level].every(Number.isInteger)) this.renderer?.prepareTeleport(x as number, y as number, level as number);
                    return;
                }
                const renderer=this.renderer as any;
                receiveActorVisual(message,renderer?.gfxManager??renderer?.actors?.getActorGfxManager?.());
            });
            const unsubSpot = subscribeSpot((payload: SpotAnimationPayload) => {
                try {
                    // spot animation delay is in client cycles (Client.cycle units).
                    const delayCycles = Math.max(0, payload.delay ?? 0);
                    const startCycle = getClientCycle() + delayCycles;

                    if (typeof payload.playerId === "number") {
                        const sid = payload.playerId | 0;
                        const ecsIndex = this.playerEcs.getIndexForServerId(sid);
                        if (ecsIndex === undefined) return;
                        // Record cast spot start tick for this player (used to sync projectile release)
                        try {
                            this.lastCastSpotStartCycleByPlayer.set(sid, startCycle | 0);
                            // Track last active spot anim id for telemetry
                            this.lastSpotGraphicByPlayer.set(sid, payload.spotId | 0);
                        } catch {}
                        this.renderer?.registerSpotAnimation({
                            serverId: sid,
                            ecsIndex,
                            spotId: payload.spotId | 0,
                            height: (payload.height ?? 0) | 0,
                            startCycle,
                        });
                        notifyActorGraphic({ type: "player", serverId: sid, graphic: payload.spotId | 0 });
                    } else if (typeof payload.npcId === "number") {
                        const npcServerId = payload.npcId | 0;
                        this.renderer?.registerNpcSpotAnimation({
                            npcServerId,
                            spotId: payload.spotId | 0,
                            height: (payload.height ?? 0) | 0,
                            startCycle,
                        });
                        notifyActorGraphic({ type: "npc", serverId: npcServerId, graphic: payload.spotId | 0 });
                    } else if (payload.tile) {
                        this.renderer?.registerWorldSpotAnimation({
                            spotId: payload.spotId | 0,
                            tile: payload.tile,
                            height: (payload.height ?? 0) | 0,
                            startCycle,
                        });
                    }
                } catch {}
            });
            this.unsubscribeSpot = () => { unsubSpot(); unsubVisual(); };
        } catch {}
        // Subscribe to server-side sound messages and play them
        try {
            const unsubSound = subscribeSound(
                (payload: {
                    soundId: number;
                    x?: number;
                    y?: number;
                    level?: number;
                    loops?: number;
                    delay?: number;
                    radius?: number;
                    attenuation?: number;
                }) => {
                    try {
                        if (!this.soundEffectSystem) return;
                        const hasPosition = payload.x !== undefined && payload.y !== undefined;
                        if (hasPosition && payload.radius !== undefined) {
                            this.updateSoundListener();
                            // Native receipt admission uses pathX/Y[0], before drawing catches up.
                            const tile = this.getSpectatedPosition() ? undefined : this.getControlledPlayerMovementTile();
                            if (!this.soundEffectSystem.isAreaSoundInRange(
                                payload.x!, payload.y!, payload.radius, tile?.tileX, tile?.tileY,
                            )) return;
                        }
                        // Wire loops: n = play n times; skip if zero
                        const wireLoops = payload.loops !== undefined ? payload.loops | 0 : 1;
                        if (wireLoops <= 0) return;
                        // Radius in tiles -> scene units (128 per tile)
                        const radiusScene =
                            hasPosition && payload.radius !== undefined
                                ? (payload.radius | 0) * 128
                                : undefined;
                        this.soundEffectSystem.playSoundEffect(payload.soundId, {
                            loops: wireLoops - 1,
                            delayMs: payload.delay !== undefined ? payload.delay * 20 : undefined,
                            position: hasPosition
                                ? {
                                      x: ((payload.x! | 0) * 128 + 64) | 0,
                                      y: ((payload.y! | 0) * 128 + 64) | 0,
                                      z: (((payload.level ?? 0) | 0) * 128) | 0,
                                  }
                                : undefined,
                            radius: radiusScene,
                            attenuation: payload.attenuation,
                        });
                    } catch (err) {
                        console.warn("[OsrsClient] sound playback failed", err);
                    }
                },
            );
            this.unsubscribeSound = unsubSound;
        } catch {}
        // Subscribe to server-side play_song messages for music track playback
        try {
            this.unsubscribePlaySong = subscribePlaySong((payload) => {
                if (this.musicSystem && payload.trackId >= 0) {
                    const fadeOutDelay = payload.fadeOutDelay ?? 0;
                    const fadeOutDuration = payload.fadeOutDuration ?? 100;
                    const fadeInDelay = payload.fadeInDelay ?? 100;
                    const fadeInDuration = payload.fadeInDuration ?? 0;
                    this.musicSystem.playSong(
                        payload.trackId,
                        fadeOutDelay,
                        fadeOutDuration,
                        fadeInDelay,
                        fadeInDuration,
                    );
                }
                // Note: "Now Playing" text is updated via IF_SETTEXT from server ()
            });
        } catch {}
        // Subscribe to server-side play_jingle messages for jingle playback (level-ups, quests, etc.)
        try {
            this.unsubscribePlayJingle = subscribePlayJingle((payload) => {
                if (this.musicSystem && payload.jingleId >= 0) {
                    this.musicSystem.playJingle(payload.jingleId, payload.delay ?? 0);
                }
            });
        } catch {}
        // Subscribe to chat messages to add to history and mark chatCycle for transmit
        try {
            this.unsubscribeChatMessages = subscribeChatMessages((msg) => {
                // Add message to chat history for CS2 scripts to query
                const isTradeRequest = msg.chatType === ChatMessageType.TRADE_REQUEST;
                const requestOption = chatRequestOption(msg.chatType ?? -1, msg.text);
                if (requestOption && msg.from && msg.playerId !== undefined) {
                    this.chatRequestsByName.set(msg.from.trim().toLowerCase(), {
                        playerId: msg.playerId | 0,
                        option: requestOption,
                    });
                }
                if (msg.style && msg.playerId !== undefined) {
                    this.playerSyncManager?.setPublicChatStyle(msg.playerId, msg.style);
                }
                const text = isTradeRequest && msg.from ? `${msg.from} ${msg.text}` : msg.text;
                const normalizedSender = (msg.from ?? "").replace(/<img=\d+>/g, "").trim().toLowerCase();
                const isFromFriend = (this.cs2Vm.context.friendList ?? []).some(
                    (friend) => friend.name.toLowerCase() === normalizedSender,
                );
                const isFromIgnored = (this.cs2Vm.context.ignoreList ?? []).some(
                    (ignored) => ignored.name.toLowerCase() === normalizedSender,
                );
                chatHistory.addMessage(
                    msg.chatType ?? msg.messageType,
                    text,
                    msg.from ?? "",
                    msg.prefix ?? "",
                    isFromFriend,
                    isFromIgnored,
                );
                // Note: chatCycle is now marked by onMessageAdded callback below
            });
            // Set up callback to mark chat cycle when ANY message is added (including from CS2 MES opcode)
            chatHistory.onMessageAdded = () => {
                // Mark chat cycle - handlers fire during processWidgetTransmits()
                // Use markChatTransmit() which handles the timing correctly when
                // async events arrive after processWidgetTransmits has already run
                markChatTransmit();
            };
            // Expose chat history for debugging
            (window as any).__chatHistory = chatHistory;
            // Expose test function for debugging chat
            (window as any).__testChat = (text: string = "Hello world!") => {
                console.log("[Chat Test] Adding public chat message...");
                const uid = chatHistory.addMessage("public", text, "TestPlayer", "");
                console.log("[Chat Test] Added with uid:", uid);
                console.log("[Chat Test] Public chat length:", chatHistory.getLength(2));
                console.log("[Chat Test] Latest message:", chatHistory.getFullByTypeAndLine(2, 0));
                // Mark chat cycle (uses markChatTransmit for proper timing)
                markChatTransmit();
                console.log("[Chat Test] Marked chatCycle for transmit");
            };
            // Expose test function for debugging notification_display (interface 660)
            (window as any).__testNotification = (
                title: string = "Test",
                message: string = "<col=ffffff>Hello</col>",
                color: number = 0xff981f,
            ) => {
                this.cs2Vm?.context?.onNotificationDisplay?.(title, message, color | 0);
            };
        } catch {}
        try {
            this.unsubscribeFriendsChat = subscribeFriendsChat((snapshot) => {
                this.friendLoginUpdates.update(snapshot.friends);
                const channel = snapshot.channel;
                // The lists arrive in server order; keep the order the sort scripts asked for.
                const ordered = orderSocialSnapshot(
                    snapshot.friends.map((friend) => ({ ...friend })),
                    snapshot.ignores.map((ignored) => ({ ...ignored })),
                    channel ? channel.members.map((member) => ({ ...member })) : null,
                );
                this.cs2Vm.context.friendList = ordered.friends;
                this.cs2Vm.context.ignoreList = ordered.ignores;
                this.cs2Vm.context.clanMembers = ordered.members;
                this.cs2Vm.context.clanName = channel?.name ?? "";
                this.cs2Vm.context.clanOwner = channel?.owner ?? "";
                this.cs2Vm.context.clanRank = channel?.localRank ?? 0;
                this.cs2Vm.context.friendsChatMinKick = channel?.minKickRank ?? 0;
                markFriendTransmit();
                markClanTransmit();
            });
        } catch {}
        try {
            this.unsubscribeClans = subscribeClans((clans) => {
                const context = this.cs2Vm.context;
                context.clanSettings = clans.settings.get(OWN_CLAN_TYPE) ?? null;
                context.clanChannel = clans.channels.get(OWN_CLAN_TYPE) ?? null;
                context.listenedClanSettings = clans.settings.get(LISTENED_CLAN_TYPE) ?? null;
                context.listenedClanChannel = clans.channels.get(LISTENED_CLAN_TYPE) ?? null;
                context.affinedClanSettings = new Map([...clans.settings].filter(([type]) => type !== LISTENED_CLAN_TYPE));
                context.affinedClanChannels = new Map([...clans.channels].filter(([type]) => type !== LISTENED_CLAN_TYPE));
                context.clanVars = clans.vars;
                setLocalClanOutfit(clans.settings.get(OWN_CLAN_TYPE)?.parameters?.get(11) ?? 0);
                markClanSettingsTransmit();
                markClanChannelTransmit();
            });
        } catch {}
        // Subscribe to loot notifications and display via CS2 notification system
        try {
            this.unsubscribeNotifications = subscribeNotifications((event) => {
                // Debug: log receipt of server notification events
                try {
                    const title = (event as any).title ? String((event as any).title) : "";
                    const msg = String(event.message ?? "")
                        .replace(/<br\s*\/?>/gi, "\n")
                        .replace(/\r/g, "");
                    const preview = msg.length > 200 ? `${msg.slice(0, 200)}…` : msg;
                    console.log(
                        `[Notification] recv kind=${event.kind}${
                            title ? ` title=\"${title}\"` : ""
                        } message=\"${preview}\"`,
                    );
                } catch {}

                const defaultTitles: Partial<Record<typeof event.kind, string>> = {
                    loot: "Loot",
                    league_task: "League Task Completed",
                    collection_log: "Collection log",
                    achievement: "Achievement",
                    level_up: "Level up",
                    quest: "Quest",
                    warning: "Warning",
                    info: "Info",
                };
                const title = event.title || defaultTitles[event.kind] || "";
                const body = event.message;
                const color = 0xff981f;
                this.cs2Vm?.context?.onNotificationDisplay?.(title, body, color);
            });
        } catch {}
        // Subscribe to skills updates to populate skillsMap for CS2 stat functions
        try {
            this.unsubscribeSkills = subscribeSkills((update) => {
                for (const entry of update.skills) {
                    this.skillsMap.set(entry.id, {
                        currentLevel: entry.currentLevel ?? entry.baseLevel ?? 1,
                        baseLevel: entry.baseLevel ?? 1,
                        xp: entry.xp ?? 0,
                    });
                    // Mark each changed stat ID for trigger checking
                    markStatTransmit(entry.id);
                }

                // Death (hitpoints reach 0) drops a pending spell selection.
                const hitpointsEntry = update.skills.find(
                    (entry) => (entry.id | 0) === SkillId.Hitpoints,
                );
                if (hitpointsEntry != null && (hitpointsEntry.currentLevel ?? 1) <= 0) {
                    this.clearSelectedSpell();
                }

                // "Depends on combat levels" comparisons use the local player's combat level.
                // Compute it from base skill levels (Combat level formula).
                const getBase = (skillId: SkillId): number =>
                    this.skillsMap.get(skillId)?.baseLevel ?? 1;
                const attack = getBase(SkillId.Attack);
                const strength = getBase(SkillId.Strength);
                const defence = getBase(SkillId.Defence);
                const hitpoints = getBase(SkillId.Hitpoints);
                const prayer = getBase(SkillId.Prayer);
                const ranged = getBase(SkillId.Ranged);
                const magic = getBase(SkillId.Magic);

                const base = 0.25 * (defence + hitpoints + Math.floor(prayer / 2));
                const melee = 0.325 * (attack + strength);
                const range = 0.325 * Math.floor(ranged * 1.5);
                const mage = 0.325 * Math.floor(magic * 1.5);
                const combatLevel = Math.floor(base + Math.max(melee, range, mage));
                // A plugin's skill can count too: then the level is the one in the player's own appearance.
                if (!rowsOf("combatSkill").length) this.setOwnCombatLevel(clamp(combatLevel, 3, 126));
            });
        } catch {}
        // Subscribe to run energy updates to sync varp 173 (option_run) and run energy percent
        // This enables the CS2 scripts to update the run orb visual correctly
        try {
            this.unsubscribeRunEnergy = subscribeRunEnergy((state) => {
                // Update run energy and weight values for CS2 opcodes
                this.runEnergyPercent = state.percent;
                this.runEnergyUnits = state.units;
                this.playerWeight = state.weight;
                // Sync run mode from server - update varp 173 (OPTION_RUN)
                const serverRunning = state.running;
                if (this.runMode !== serverRunning) {
                    this.runMode = serverRunning;
                }
                // Set varp to match server state - this triggers CS2 if_setonvartransmit handlers
                // Use _serverVarpSync flag to prevent sending this change back to the server
                const currentVarpValue = this.varManager?.getVarp(VARP_OPTION_RUN) ?? 0;
                const newVarpValue = serverRunning ? 1 : 0;
                if (currentVarpValue !== newVarpValue) {
                    this._serverVarpSync = true;
                    try {
                        this.varManager?.setVarp(VARP_OPTION_RUN, newVarpValue);
                    } finally {
                        this._serverVarpSync = false;
                    }
                }
                // Set varbit 25 (stamina_active) for CS2 orb scripts
                // This allows orbs_update_runmode to show the correct run icon when stamina is active
                const staminaActive = state.stamina && state.stamina.ticks > 0 ? 1 : 0;
                const currentStamina = this.varManager?.getVarbit(VARBIT_STAMINA_ACTIVE) ?? 0;
                if (currentStamina !== staminaActive) {
                    this._serverVarpSync = true;
                    try {
                        this.varManager?.setVarbit(VARBIT_STAMINA_ACTIVE, staminaActive);
                    } finally {
                        this._serverVarpSync = false;
                    }
                }
                // Mark misc cycle to update run orb display
                // The orbs_update_runenergy script uses if_setonmisctransmit to refresh when energy changes
                markMiscTransmit();
            });
        } catch {}
        try {
            if (typeof window !== "undefined") {
                (window as any).__osrsClient = this;
            }
        } catch {}
        this.playerEcs.enableMovementDebug(false);

        // Provide real server clock to ECS telemetry so rows carry serverTick/serverPhase
        try {
            this.playerEcs.setTelemetrySampleSource?.("clientTick");
            this.playerEcs.setTelemetryServerClockProvider?.(() => {
                try {
                    const p = getServerTickPhaseNow();
                    return {
                        tick: getCurrentTick() | 0,
                        phase: Math.max(0, Math.min(1, p?.phase ?? 0)),
                    };
                } catch {
                    return { tick: getCurrentTick() | 0, phase: 0 };
                }
            });
        } catch {}

        // Subscribe to server path debug events
        try {
            this.unsubscribePathDebug = subscribeServerPath((wpts) => {
                this.serverPathWaypoints = Array.isArray(wpts)
                    ? wpts.map((w) => ({ x: w.x | 0, y: w.y | 0 }))
                    : undefined;
                // Debug: compare server-sent segment path vs client movement queue.
                try {
                    const enabled = (globalThis as any).__pathDebug === true;
                    if (!enabled) return;
                    const sid = this.controlledPlayerServerId | 0;
                    const state = this.playerMovementSync.getState(sid);
                    const pending: any[] = [];
                    const last = state?.getLastSteps?.() ?? [];
                    console.log("[path-debug] serverPath", this.serverPathWaypoints);
                    console.log(
                        "[path-debug] clientState",
                        state
                            ? {
                                  tile: {
                                      x: state.tileX | 0,
                                      y: state.tileY | 0,
                                      level: state.level | 0,
                                  },
                                  pending: pending.map((s: any) => ({
                                      x: s.tile?.x | 0,
                                      y: s.tile?.y | 0,
                                      run: !!s.run,
                                      traversal:
                                          typeof s.traversal === "number"
                                              ? s.traversal | 0
                                              : undefined,
                                  })),
                                  last: last.map((s: any) => ({
                                      x: s.tile?.x | 0,
                                      y: s.tile?.y | 0,
                                      run: !!s.run,
                                      traversal:
                                          typeof s.traversal === "number"
                                              ? s.traversal | 0
                                              : undefined,
                                  })),
                              }
                            : { missing: true },
                    );
                } catch {}
            });
        } catch {}

        // Server-authoritative movement: follow server sync updates (server is source of truth)
        try {
            this.playerEcs.setServerAuthoritative?.(true);
            // Align interpolation to server tick length for consistent speed
            this.trackServerSubscription(
                subscribeWelcome(({ tickMs }) => {
                    try {
                        this.playerAnimController.reset();
                    } catch {}
                    try {
                        this.playerMovementSync.setServerTickMs(tickMs | 0);
                    } catch {}
                }),
            );
            // Handle websocket disconnection - show "Connection lost" message while reconnecting
            this.trackServerSubscription(
                subscribeDisconnect(({ willReconnect }) => {
                    try {
                        if (willReconnect) {
                            // Show "Connection lost - attempting to reestablish" message
                            this.updateGameState(GameState.CONNECTION_LOST);
                        } else {
                            // Intentional disconnect or first disconnect - go to login
                            this.updateGameState(GameState.LOGIN_SCREEN);
                        }
                    } catch {}
                }),
            );
            // Return to login screen when reconnection attempts are exhausted
            this.trackServerSubscription(
                subscribeReconnectFailed(() => {
                    try {
                        // failed connect shows timeout on login screen.
                        if (this.gameState === GameState.CONNECTING) {
                            this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                            this.loginState.setResponse(
                                "",
                                "Connection timed out.",
                                "Please try using a different world.",
                                "",
                            );
                            this.updateGameState(GameState.LOGIN_SCREEN);
                            return;
                        }

                        // In-game reconnect failure returns to clean login screen.
                        this.loginState.reset();
                        this.updateGameState(GameState.LOGIN_SCREEN);
                    } catch {}
                }),
            );
            // Promote buffered steps on server tick to keep clients in sync
            this.trackServerSubscription(
                subscribeTick((tick) => {
                    try {
                        this.playerSyncManager.advanceServerTick(tick | 0);
                    } catch (err) {
                        console.warn("[OsrsClient] player sync tick failed", err);
                    }
                    try {
                        this.finishReplacedWorldEntities();
                    } catch {}
                    try {
                        (this.playerEcs as any).onServerTick?.();
                    } catch {}
                    // Prune walked waypoints from path debug overlay
                    try {
                        this.pruneWalkedWaypoints();
                    } catch {}
                    if (this.groundItemMeshesPending || this.groundItems.getAllStacks().length > 0) {
                        this.refreshGroundItemMeshes();
                    }
                }),
            );
            // Capture server-assigned ID as soon as handshake arrives
            this.trackServerSubscription(
                subscribeHandshake(({ id, name, appearance, chatIcons, chatPrefix, isAdmin, membersWorld }) => {
                    try {
                        if (this.controlledPlayerServerId !== -1 && this.controlledPlayerServerId !== (id | 0)) {
                            // Login restore varbits arrive before this handshake. LOADING_GAME
                            // is still that login: onLoginSuccess can move there before this
                            // handler runs. A full reset then drops 14168, and script 876
                            // rebuilds the NPC outline style with highlighting off.
                            const hoppingWorld =
                                this.gameState === GameState.LOGGED_IN ||
                                this.gameState === GameState.RECONNECTING ||
                                this.gameState === GameState.PLEASE_WAIT;
                            this.resetWorld(hoppingWorld);
                        }
                        this.onCharacterNamed(name, membersWorld);
                        const nextChatIcons = Array.isArray(chatIcons)
                            ? chatIcons
                                  .map((icon) => Number(icon))
                                  .filter((icon) => Number.isFinite(icon) && icon >= 0)
                                  .map((icon) => icon | 0)
                            : [];
                        const nextChatPrefix = typeof chatPrefix === "string" ? chatPrefix : "";
                        const chatIdentityChanged =
                            nextChatPrefix !== this.localChatNamePrefix ||
                            nextChatIcons.length !== this.localChatNameIcons.length ||
                            nextChatIcons.some((icon, idx) => icon !== this.localChatNameIcons[idx]);
                        this.localChatNameIcons = nextChatIcons;
                        this.localChatNamePrefix = nextChatPrefix;
                        if (chatIdentityChanged) {
                            markChatTransmit();
                            redrawChatInputLine(this);
                        }
                        this.localPlayerIsAdmin =
                            typeof isAdmin === "boolean"
                                ? isAdmin
                                : this.localChatNameIcons.includes(1);
                        if (this.controlledPlayerServerId === -1) {
                            this.controlledPlayerServerId = id | 0;
                        } else if (this.controlledPlayerServerId !== (id | 0)) {
                            try {
                                this.playerAnimController.release(this.controlledPlayerServerId);
                            } catch {}
                            // Rebind existing controlled-player mapping to the assigned id
                            this.playerEcs.reassignServerId(this.controlledPlayerServerId, id | 0);
                            this.controlledPlayerServerId = id | 0;
                        }
                        // If an ECS slot already exists, apply any handshake-provided name/appearance
                        let ecsIndex = this.playerEcs.getIndexForServerId(
                            this.controlledPlayerServerId,
                        );
                        // If none exists yet (handshake arrived before first sync), allocate now so
                        // we can apply appearance immediately; position will snap on first `player_sync`.
                        if (ecsIndex === undefined) {
                            ecsIndex = this.playerEcs.allocatePlayer(this.controlledPlayerServerId);
                        }
                        if (ecsIndex !== undefined) {
                            if (name) this.playerEcs.setName(ecsIndex, name);
                            if (appearance) {
                                try {
                                    // Sync equipment inventory for local player
                                    const pa = this.buildPlayerAppearanceFromPayload(
                                        appearance,
                                        true,
                                    );
                                    if (pa) {
                                        this.playerEcs.setAppearance(ecsIndex, pa);
                                        // Prebuild base model in ECS so renderer doesn't construct models
                                        this.playerEcs.ensureBaseForIndex(ecsIndex, {
                                            idkTypeLoader: this.idkTypeLoader,
                                            objTypeLoader: this.objTypeLoader,
                                            modelLoader: this.modelLoader,
                                            textureLoader: this.textureLoader,
                                            npcTypeLoader: this.npcTypeLoader,
                                            seqTypeLoader: this.seqTypeLoader,
                                            seqFrameLoader: this.seqFrameLoader,
                                            skeletalSeqLoader: this.skeletalSeqLoader,
                                            varManager: this.varManager,
                                            basTypeLoader: this.basTypeLoader,
                                        });
                                    }
                                } catch {}
                            }
                        }

                        // Mark handshake as complete for the loading tracker
                        // This allows the LOADING_GAME -> LOGGED_IN transition
                        this.loadingTracker.markComplete(LoadingRequirement.HANDSHAKE_COMPLETE);
                    } catch {}
                }),
            );

            this.trackServerSubscription(
                subscribeRebuildRegion((payload) => {
                    try {
                        console.log(
                            `[OsrsClient] REBUILD_REGION received: regionX=${payload.regionX} regionY=${payload.regionY} regions=${payload.mapRegions.length}`,
                        );
                        ClientState.inInstance = true;
                        ClientState.instanceTemplateChunks = payload.templateChunks;
                        void this.renderer?.loadInstanceScene(
                            payload.templateChunks,
                            payload.regionX,
                            payload.regionY,
                        );
                    } catch (err) {
                        console.warn("[OsrsClient] rebuild_region error", err);
                    }
                }),
            );

            this.trackServerSubscription(
                subscribeRebuildNormal((payload) => {
                    try {
                        console.log(
                            `[OsrsClient] REBUILD_NORMAL received: regionX=${payload.regionX} regionY=${payload.regionY} regions=${payload.mapRegions.length}`,
                        );
                        const wasInInstance = ClientState.inInstance;
                        ClientState.inInstance = false;
                        ClientState.instanceTemplateChunks = null;
                        const rendererWasInInstance = this.renderer?.instanceActive === true;
                        if (wasInInstance || rendererWasInInstance) {
                            this.renderer?.clearInstance();
                        }
                    } catch (err) {
                        console.warn("[OsrsClient] rebuild_normal error", err);
                    }
                }),
            );

            this.trackServerSubscription(
                subscribeRebuildWorldEntity((payload) => {
                    try {
                        console.log(
                            `[OsrsClient] REBUILD_WORLDENTITY received: entity=${payload.entityIndex} config=${payload.configId} size=${payload.sizeX}x${payload.sizeZ} regionX=${payload.regionX} regionY=${payload.regionY} regions=${payload.mapRegions.length}`,
                        );
                        // The deck scene keeps its own coordinates: 13x13 chunks centred on
                        // the region, so this anchor puts the scene base at (region - 6) * 8.
                        // Where the deck is drawn in the world comes from WORLDENTITY_INFO.
                        const entityWorldX = payload.regionX * 8 + 4;
                        const entityWorldY = payload.regionY * 8 + 4;

                        // Collect extra locs from addedLocs that fall in source region
                        const extraLocs: Array<{
                            id: number;
                            x: number;
                            y: number;
                            level: number;
                            shape: number;
                            rotation: number;
                        }> = [];

                        if (this.renderer && "loadWorldEntityScene" in this.renderer) {
                            const weNpcs = (payload as any).extraNpcs;
                            const basePlane = (payload as any).basePlane ?? 0;
                            (this.renderer as any).loadWorldEntityScene(
                                payload.entityIndex,
                                payload.templateChunks,
                                payload.regionX,
                                payload.regionY,
                                entityWorldX,
                                entityWorldY,
                                payload.sizeX,
                                payload.sizeZ,
                                extraLocs,
                                payload.configId,
                                weNpcs,
                                basePlane,
                            );
                            // Schedule a single deferred rebuild to pick up LOC_ADD_CHANGE
                            // packets that arrive after the initial scene build
                            (this.renderer as any).scheduleWorldEntityLocRebuild(
                                payload.entityIndex,
                            );
                        }

                        // Boats of other players are built too; the local player is only on
                        // this one if they stand in its deck scene.
                        this.syncLocalWorldView();
                    } catch (err) {
                        console.warn("[OsrsClient] rebuild_worldentity error", err);
                    }
                }),
            );

            this.trackServerSubscription(
                subscribeWorldEntityInfo((payload) => {
                    this.handleWorldEntityInfo(payload);
                }),
            );

            this.trackServerSubscription(subscribeMovementPosition(position => this.continuousMovement?.receive(position)));
            this.unsubscribePlayerSync = subscribePlayerSync((frame) => {
                try {
                    this.lastPlayerSyncLocalIndex = Number.isFinite(frame.localIndex)
                        ? frame.localIndex | 0
                        : this.lastPlayerSyncLocalIndex;
                    for (const removal of frame.removals) this.continuousMovement?.remove(removal.index);
                    // Activate precise actors before native movement can queue tile-centre steps.
                    for (const position of frame.finePositions ?? []) this.continuousMovement?.receive(position);
                    applyActorUpdate("player", () => this.playerSyncManager.handleFrame(frame));
                    for (const position of frame.finePositions ?? []) {
                        if (position.index !== this.controlledPlayerServerId) this.continuousMovement?.receive(position);
                    }
                    this.syncLocalWorldView();
                    const tile = this.playerSyncManager.getServerTile(this.controlledPlayerServerId);
                    if (tile) ClientState.scenePositionReady = true;
                    if (this.gameState === GameState.LOADING_GAME) {
                        const localIndex = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
                        if (localIndex !== undefined && this.playerEcs.getWorldViewId(localIndex) < 0) {
                            if (tile) this.renderer.prepareInitialScene(tile.tileX, tile.tileY);
                        }
                    }
                } catch (err) {
                    console.warn("[OsrsClient] player_sync frame error", err);
                }
            });
            // Receive server-provided animation sequences (idle/walk/run)
            // NOTE: This is now a fallback - animations are primarily sent per-player in the
            // appearance block (). This handler is kept for backward compatibility
            // and for setting initial default animations before player is fully spawned.
            this.trackServerSubscription(
                subscribeAnim((anim) => {
                    try {
                        this.serverPlayerSeqs = { ...anim };
                        // Apply to local player's ECS entry specifically, not as a global default
                        const localIndex = this.playerEcs.getIndexForServerId(
                            this.controlledPlayerServerId,
                        );
                        if (localIndex !== undefined) {
                            this.playerEcs.setAnimSet(localIndex, anim);
                        } else {
                            // Fallback: if local player not yet spawned, set as default
                            this.playerEcs.setDefaultAnimSet(anim);
                        }
                    } catch {}
                }),
            );
            this.trackServerSubscription(
                subscribeInventory((update) => {
                    try {
                        this.handleInventoryServerUpdate(update);
                    } catch (err) {
                        console.warn("inventory update dispatch failed", err);
                    }
                }),
            );
            this.trackServerSubscription(
                subscribeBank((update) => {
                    try {
                        this.handleBankServerUpdate(update);
                    } catch (err) {
                        console.warn("bank update dispatch failed", err);
                    }
                }),
            );
            this.trackServerSubscription(
                subscribeCollectionLog((update) => {
                    try {
                        this.handleCollectionLogServerUpdate(update);
                    } catch (err) {
                        console.warn("collection log update dispatch failed", err);
                    }
                }),
            );
            this.trackServerSubscription(
                subscribeShop((state) => {
                    try {
                        this.handleShopServerUpdate(state);
                    } catch (err) {
                        console.warn("shop update dispatch failed", err);
                    }
                }),
            );
            this.trackServerSubscription(
                subscribeTrade((state) => {
                    try {
                        this.handleTradeServerUpdate(state);
                    } catch (err) {
                        console.warn("trade update dispatch failed", err);
                    }
                }),
            );
            this.unsubscribeGroundItems = subscribeGroundItems((payload) => {
                try {
                    this.applyGroundItemUpdate(payload);
                } catch (err) {
                    console.warn("ground item update failed", err);
                }
            });
            this.unsubscribeCombat = subscribeCombat((state) => {
                this.combatWeaponCategory =
                    typeof state?.weaponCategory === "number" ? state.weaponCategory | 0 : 0;
                // CRITICAL: Set varbit 357 (equipped_weapon_type) so CS2 scripts know the weapon category
                // Combat interface scripts (7593, 7603, etc.) read this varbit to position buttons
                this.varManager.setVarbit(357, this.combatWeaponCategory);
                if (typeof state?.weaponItemId === "number") {
                    this.combatWeaponItemId = state.weaponItemId | 0;
                }
                if (typeof state?.autoRetaliate === "boolean") {
                    this.setAutoRetaliate(state.autoRetaliate, true);
                }
                if (typeof state?.activeStyle === "number") {
                    this.setCombatStyleSlot(state.activeStyle | 0, {
                        fromServer: true,
                        category: this.combatWeaponCategory,
                    });
                }
                // CRITICAL: Force mark varp 43 (com_mode) transmit even if value didn't change.
                // The combat interface's onVarTransmit triggers on com_mode, NOT combat_weapon_category.
                // When weapon changes but style stays 0, varp 43 won't change, so we force the transmit.
                markVarTransmit(43);
                if (Array.isArray(state?.activePrayers)) {
                    this.setActivePrayers(state.activePrayers, { fromServer: true });
                }
                if (Array.isArray(state?.quickPrayers)) {
                    this.setQuickPrayers(state.quickPrayers, { fromServer: true });
                } else if (state && Object.prototype.hasOwnProperty.call(state, "quickPrayers")) {
                    this.setQuickPrayers([], { fromServer: true });
                }
                if (typeof state?.quickPrayersEnabled === "boolean") {
                    this.setQuickPrayersEnabled(state.quickPrayersEnabled, { fromServer: true });
                } else if (
                    state &&
                    Object.prototype.hasOwnProperty.call(state, "quickPrayersEnabled")
                ) {
                    this.setQuickPrayersEnabled(false, { fromServer: true });
                }
                if (typeof state?.activeSpellId === "number") {
                    this.setCombatSpell(state.activeSpellId | 0, { fromServer: true });
                } else if (state && Object.prototype.hasOwnProperty.call(state, "activeSpellId")) {
                    this.setCombatSpell(null, { fromServer: true });
                }
                if (typeof state?.specialEnergy === "number") {
                    this.updateSpecialEnergy(state.specialEnergy);
                }
                if (typeof state?.specialActivated === "boolean") {
                    this.setSpecialAttackEnabled(state.specialActivated, { fromServer: true });
                }
            });
            this.unsubscribeSpellResults = subscribeSpellResults((payload) => {
                try {
                    this.handleSpellResult(payload);
                } catch (err) {
                    console.warn("[OsrsClient] spell_result dispatch failed", err);
                }
            });
        } catch {}
        try {
            const unsubProj = subscribeProjectiles((p: ProjectileLaunch) => {
                try {
                    this.onServerProjectile(p);
                } catch (err) {
                    console.warn("[OsrsClient] projectile dispatch failed", err);
                }
            });
            const prev = this.unsubscribeSpellResults;
            this.unsubscribeSpellResults = () => {
                try {
                    unsubProj?.();
                } catch {}
                try {
                    prev?.();
                } catch {}
            };
        } catch {}
    }

    getControlledPlayerMovementTile(): { tileX: number; tileY: number } | undefined {
        return this.playerSyncManager?.getServerTile(this.controlledPlayerServerId);
    }

    setKeyboardMovement(dx: number, dy: number, running: boolean, rotation: number): void {
        if (isServerConnected()) this.continuousMovement?.setInput(dx, dy, running && this.runEnergyPercent > 0, rotation);
    }

    stopKeyboardMovement(deactivate = false): void { this.continuousMovement?.stop(deactivate); }

    /** The last tile edge collision refused the local player's keyboard/touch walk. */
    getKeyboardMovementRefusal(): ContinuousMovementRefusal | undefined { return this.continuousMovement?.lastRefusal; }

    stopPlayerWalking(): void {
        this.playerMovementSync?.stopKeyboardMovement(this.controlledPlayerServerId);
        // Send a queued route before its cancellation, even between render frames.
        flushPackets();
        sendInteractStop();
    }

    predictKeyboardMovement(tiles: readonly { x: number; y: number }[], running: boolean): void {
        if (isServerConnected()) {
            this.playerMovementSync?.predictKeyboardMovement(this.controlledPlayerServerId, tiles, running);
        }
    }

    setKeyboardRunMode(running: boolean): void {
        if (running && this.runEnergyPercent <= 0) running = false;
        if (this.runMode === running) return;
        this.runMode = running;
        sendVarpTransmit(VARP_OPTION_RUN, running ? 1 : 0);
    }

    // Client-side local route prediction (server remains authoritative).
    async routePlayerTo(tileX: number, tileY: number, running: boolean, immediate = false): Promise<void> {
        const worldX = tileX | 0;
        const worldY = tileY | 0;
        const run = !!running;

        // In OSRS, Ctrl inverts the run toggle. Our callers frequently pass the desired `run` state;
        // derive the ctrlHeld bit relative to the current run toggle to preserve that behavior.
        // => ctrlHeld = run XOR runMode.
        const ctrlHeld = run !== !!this.runMode;
        // OSRS sends 2 for a Ctrl+Shift click; the server decides what it means (a staff teleport).
        const ctrlShiftHeld = ClientState.isCtrlPressed() && ClientState.isShiftPressed();

        // Keep client destination marker parity (destinationX/Y are local coords relative to scene base).
        try {
            const localX = (worldX - (ClientState.baseX | 0)) | 0;
            const localY = (worldY - (ClientState.baseY | 0)) | 0;
            ClientState.setDestination(localX, localY);
        } catch {}

        // OSRS visual feedback: show the mouse cross immediately on click.
        try {
            const mx = this.inputManager?.mouseX ?? -1;
            const my = this.inputManager?.mouseY ?? -1;
            if (mx >= 0 && my >= 0) {
                ClientState.setMouseCross(mx | 0, my | 0, MOUSE_CROSS_YELLOW);
            }
        } catch {}

        // Do NOT predict movement on click. The client only sets destinationX/Y for the
        // minimap marker and sends the packet. Movement prediction happens when the server
        // sends back movement updates with running mode.

        // Send MOVE_GAMECLICK via binary packet writer.
        // Server computes path; packet contains world coords + ctrl modifier (run invert).
        if (isServerConnected()) {
            // Walking off leaves a question the client asked (the World Switcher's), as it does a dialogue.
            this.worldSwitcher?.dismissQuestion();
            const node = createPacket(ClientPacketId.MOVE_GAMECLICK);
            node.packetBuffer.writeShortAddLE(worldY);
            node.packetBuffer.writeByteNeg(ctrlShiftHeld ? 2 : ctrlHeld ? 1 : 0);
            node.packetBuffer.writeShortAddLE(worldX);
            // Final shortAdd param; unused for ground clicks.
            node.packetBuffer.writeShortAdd(0);
            queuePacket(node);
            if (immediate) flushPackets();
        }
    }

    private markVarcsChanged(): void {
        // A recording's interface state is not this browser's.
        if (replayRequested()) return;
        this.varcPersistence.markVarcsChanged();
    }

    private writeVarcs(): void {
        this.varcPersistence.writeVarcs();
    }

    private tryWriteVarcs(): void {
        this.varcPersistence.tryWriteVarcs();
    }

    get worldMapState(): WorldMapState {
        return this.worldMap.worldMapState;
    }

    private setWorldMapState(state: WorldMapState): void {
        this.worldMap.setWorldMapState(state);
    }

    setRenderedWorldMapIcons(icons: WorldMapRenderedIcon[]): void {
        this.worldMap.setRenderedWorldMapIcons(icons);
    }

    setRenderedWorldMapPoints(points: RenderedWorldMapPoint[]): void {
        this.worldMap.setRenderedWorldMapPoints(points);
    }

    getWorldMapMenuEntriesAt(screenX: number, screenY: number): SimpleMenuEntry[] {
        return this.worldMap.getWorldMapMenuEntriesAt(screenX, screenY);
    }

    setWorldMapViewport(viewport: WorldMapViewport | undefined): void {
        this.worldMap.setWorldMapViewport(viewport);
    }

    getPlayerServerTile(serverId: number): { tileX: number; tileY: number } | undefined {
        return this.playerSyncManager?.getServerTile(serverId);
    }
    getNpcModelOverride(serverId: number) { return this.npcInstances.instanceMap.get(`sid:${serverId}`)?.modelOverride; }

    handleWidgetAction(event: Parameters<WidgetActionRouter["handleWidgetAction"]>[0]): void {
        const widget = event.widget;
        const opIndex = event.opIndex ?? inferWidgetOpId(widget, event.option);
        const pause = isPauseButtonWidget(widget, w => this.widgetManager.getWidgetFlags(w));
        const opcode = opIndex === 0 ? 25 : opIndex === undefined && pause ? 30 :
            (opIndex ?? 1) - 1 > (widget?.targetPriority ?? 4) ? 1007 : 57;
        const widgetId = resolveWidgetIdentifiers(this.widgetManager, widget)?.widgetId ?? widget?.uid ?? -1;
        dispatchMenuAction({ param0: event.slot ?? widget?.childIndex ?? -1, param1: widgetId,
            opcode, identifier: opIndex ?? 1, itemId: event.itemId ?? widget?.itemId ?? -1,
            option: event.option ?? "", target: event.target ?? "", screenX: event.cursorX ?? 0, screenY: event.cursorY ?? 0 },
            (action) => this.handleNativeWidgetAction({ ...event, option: action.option, target: action.target,
                slot: action.param0, itemId: action.itemId,
                opIndex: opIndex === undefined && action.identifier === 1 ? undefined : action.identifier,
                widget }));
    }

    private handleNativeWidgetAction(event: Parameters<WidgetActionRouter["handleWidgetAction"]>[0]): void {
        // A menu built from the saved click can hit a graphic over the button that owns the op.
        // Keep the original child and slot for the router if no callback handles it.
        const owner = event.source === "menu" && (event.opIndex ?? 0) > 0
            ? resolveActionWidget(this.widgetManager, event.widget)
            : event.widget;
        if (runWidgetJsOp(owner === event.widget ? event : { ...event, widget: owner })) return;
        if (this.clientPlugins.handleWidgetAction(event)) return;
        // The logout tab's "World Switcher" button, and the same option on the logout tab's
        // stone (stone10 of each layout), open the World Switcher in the side panel; what is
        // pressed in it is the client's to answer (game/worldswitcher/WorldSwitcher.ts).
        if (this.worldSwitcher?.handleAction(event)) return;
        this.widgetActionRouter.handleWidgetAction(event);
    }

    handleInGameServerListInput(): void {
        const input = this.inputManager;
        if (input.clickMode3 === 0 || input.saveClickX < 0 || input.saveClickY < 0) return;

        const action = this.loginRenderer.handleMouseClick(
            this.loginState,
            input.saveClickX,
            input.saveClickY,
            input.clickMode3,
            GameState.LOGGED_IN,
        );
        input.clickMode3 = 0;
        input.saveClickX = -1;
        input.saveClickY = -1;
        if (!action) return;

        if (action.type === "cancel_server_switch") {
            this.loginState.serverSwitchConfirm = null;
            return;
        }
        if (action.type === "confirm_server_switch") {
            const asked = this.loginState.serverSwitchConfirm;
            this.loginState.serverSwitchConfirm = null;
            // The list may have been refreshed while it asked: switch to the server it named.
            const index = asked ? this.loginRenderer.serverList.findIndex((server) =>
                server.name === asked.name && server.address === asked.address &&
                server.worldId === asked.worldId && server.signalUrl === asked.signalUrl) : -1;
            if (index >= 0) this.switchToServer(index, true);
            return;
        }
        if (action.type === "select_server") {
            this.switchToServer(action.index, false);
            return;
        }

        this.processLoginAction(action);
    }

    /**
     * The World Switcher's server chosen in game. While "World Switcher confirmation" is on
     * (varbit 4100 at 0) the list asks first; then the client logs out and connects there.
     */
    private switchToServer(index: number, confirmed: boolean): void {
        if (this.loginState.hideWorldList) return;
        const server = this.loginRenderer.serverList[index];
        if (!server || isCurrentServer(server, this.loginState)) {
            this.processLoginAction({ type: "close_server_list" });
            return;
        }
        if (!confirmed && this.varManager?.getVarbit(VARBIT_WORLDSWITCHER_DISABLE_CONFIRMATION) !== 1) {
            this.worldSwitcher.confirm(server);
            return;
        }

        this.loginState.serverListOpen = false;
        this.performLogout(() => this.processLoginAction({ type: "select_server", index }));
    }

    /** A server of the list chosen on the login screen, as a click on its row. Nothing anywhere else. */
    chooseLoginServer(index: number): void {
        if (this.gameState === GameState.LOGIN_SCREEN && !this.loginState.worldListPending) this.processLoginAction({ type: "select_server", index });
    }

    private logoutInstructions?: string;

    private updateWorldListButtons(): void {
        const instructions = this.widgetManager?.getWidgetByUid((LOGOUT_GROUP << 16) | 2);
        if (instructions && this.loginState.hideWorldList) {
            this.logoutInstructions ??= instructions.text;
            instructions.text = "Use the button below to<br>log out safely.";
            this.widgetManager.invalidateWidgetRender(instructions);
        } else if (instructions && this.logoutInstructions !== undefined) {
            instructions.text = this.logoutInstructions;
            this.logoutInstructions = undefined;
            this.widgetManager.invalidateWidgetRender(instructions);
        }
        for (const uid of [LOGOUT_WORLD_SWITCHER_UID, MEMBERSHIP_NOTICE_WORLD_UID]) {
            const button = this.widgetManager?.getWidgetByUid(uid);
            if (!button || button.isHidden === this.loginState.hideWorldList) continue;
            button.isHidden = button.hidden = this.loginState.hideWorldList;
            this.widgetManager.invalidateWidgetRender(button);
        }
    }

    /** What the World Switcher needs of the game (game/worldswitcher/WorldSwitcher.ts). */
    private createWorldSwitcher(): WorldSwitcher {
        return new WorldSwitcher({
            servers: () => this.loginRenderer.serverList,
            current: () => this.loginState,
            listLoaded: () => this.loginRenderer.serverListFetched && this.loginRenderer.probed,
            refreshList: () => this.loginRenderer.fetchServerList().then(() => this.loginRenderer.refreshServerList()),
            mountedGroup: () => {
                const pane = this.widgetManager ? this.mapGameframeTargetUid(LOGOUT_TAB_PANE_UID) : -1;
                return pane < 0 ? undefined : this.widgetManager.getSubInterface(pane)?.group ?? -1;
            },
            closeModal: () => this.closeModalInterface(),
            // Mounted as the server's own interfaces are, so a change of layout carries it over.
            mountSwitcher: (hidden) => {
                const mounted = this.serverSubInterfaces.get(LOGOUT_TAB_PANE_UID)?.payload;
                if (mounted && (mounted.groupId | 0) !== WORLDSWITCHER_GROUP) this.logoutTabMount = mounted;
                this.mountSubInterface({ targetUid: LOGOUT_TAB_PANE_UID, groupId: WORLDSWITCHER_GROUP, type: mounted?.type ?? 1, hiddenUids: hidden });
            },
            mountLogoutTab: () =>
                this.mountSubInterface(this.logoutTabMount ?? { targetUid: LOGOUT_TAB_PANE_UID, groupId: LOGOUT_GROUP, type: 1 }, true),
            showLogoutTab: () => this.switchToTab(LOGOUT_TAB, true),
            runOp: (widget, opIndex) => {
                const node = widget as any;
                const context = { opIndex, mouseX: 0, mouseY: 0 };
                const ran = node.eventHandlers?.onOp ? this.cs2Vm?.invokeEventHandler(node, "onOp", context) : false;
                if (!ran && node.onOp) this.executeScriptListener(node, node.onOp, context);
            },
            rebuild: () => markVarTransmit(VARP_WORLDSWITCHER),
            getVarbit: (id) => this.varManager?.getVarbit(id) ?? 0,
            setVarbit: (id, value) => {
                this.varManager?.setVarbit(id, value);
            },
            playSound: (id) => this.soundEffectSystem?.playSoundEffect(id, { loops: 0, delayMs: 0 }),
            switchToServer: (index, confirmed) => this.switchToServer(index, confirmed),
            stopConfirming: () => new Promise<void>((resolve) => {
                const vars = this.varManager;
                if (!vars) return resolve();
                vars.setVarbit(VARBIT_WORLDSWITCHER_DISABLE_CONFIRMATION, 1);
                if (!isServerConnected()) return resolve();
                // Sent whole, as the varps of All Settings' other rows are; the world keeps this
                // row's bit from it (server/plugins/interface/Settings.plugin.js).
                sendVarpTransmit(VARP_WORLDSWITCHER_CONFIRMATION, vars.getVarp(VARP_WORLDSWITCHER_CONFIRMATION));
                // The world acts on it on the player's next turn, but on a logout at once
                // (IMMEDIATE_PACKETS, server net/NetworkBuilder.ts): the hop's logout waits until
                // three ticks have come back, by when the world has taken it.
                let ticks = 0;
                const done = () => {
                    unsubscribe();
                    clearTimeout(timer);
                    resolve();
                };
                const unsubscribe = subscribeTick(() => {
                    if (++ticks >= 3) done();
                });
                const timer = setTimeout(done, 5000);
            }),
            logout: () => this.performLogout(),
            askInChatbox: (title, options, answer) => this.askInChatbox(title, options, answer),
            closeChatboxQuestion: () => this.closeChatboxQuestion(),
            account: () => this.loginState.username,
            load: (key) => readLocalStorageItem(key) ?? null,
            save: (key, value) => {
                writeLocalStorageItem(key, value);
            },
        });
    }

    /**
     * A question the client itself asks, in the game's own options dialogue (chatmenu, 219)
     * in the chatbox, opened as the server opens one (OptionDialogue.send). The options answer
     * here and not to the world: they are not made its "continue" buttons, a click runs `answer`
     * with the option's place (from 0), and so does the option's number key.
     */
    private askInChatbox(title: string, options: string[], answer: (option: number) => void): void {
        const apply = this.handleWidgetPayload;
        if (!apply || !this.widgetManager) return;
        // A dialogue of the world's is in the chatbox: closed there too, as when walking away from it.
        if (!this.chatboxQuestion && this.serverSubInterfaces.has(CHATBOX_MODAL_UID)) queuePacket(createPacket(ClientPacketId.IF_CLOSE));
        apply({ action: "run_script", scriptId: SCRIPT_CHATBOX_RESET_BACKGROUND, args: [] });
        apply({ action: "set_varbits", varbits: { [VARBIT_CHATMODAL_UNCLAMP]: 1 } });
        apply({ action: "set_hidden", uid: CHATBOX_MODAL_UID, hidden: false });
        apply({ action: "open_sub", targetUid: CHATBOX_MODAL_UID, groupId: CHATMENU_GROUP, type: 0 });
        apply({ action: "run_script", scriptId: SCRIPT_CHATMENU_OPTIONS, args: [title, options.join("|")] });
        // The script lists the options as the layer's children 1 to n (child 0 is the question).
        const rows = this.widgetManager.getWidgetByUid(CHATMENU_OPTIONS_UID)?.children ?? [];
        options.forEach((_, option) => {
            const row = rows[option + 1] as any;
            if (!row) return;
            // "Continue", as an option of a dialogue reads in the menu; the op is what makes it clickable.
            row.jsListeners = { ...(row.jsListeners ?? {}), onOp: () => this.chatboxQuestion?.(option) };
            row.hasListener = true;
            setAction(row, 0, "Continue");
        });
        this.chatboxQuestion = answer;
    }

    private closeChatboxQuestion(): void {
        this.chatboxQuestion = undefined;
        const apply = this.handleWidgetPayload;
        if (!apply || this.widgetManager?.getSubInterface(CHATBOX_MODAL_UID)?.group !== CHATMENU_GROUP) return;
        apply({ action: "close_sub", targetUid: CHATBOX_MODAL_UID });
        apply({ action: "set_hidden", uid: CHATBOX_MODAL_UID, hidden: true });
        apply({ action: "set_varbits", varbits: { [VARBIT_CHATMODAL_UNCLAMP]: 0 } });
    }

    /** Something else took the chatbox, or the game was left: the question is no longer asked. */
    private forgetChatboxQuestion(): void {
        if (!this.chatboxQuestion) return;
        this.chatboxQuestion = undefined;
        this.worldSwitcher.questionReplaced();
    }

    private mobilePopoutLayoutQueued = false;

    /**
     * The cache lays the mobile popout panel out only at login and on layout passes; its own
     * listener watches varp 1021 (which popout is open), not the Popout panel (mobile) setting
     * (3417), so toggling the setting showed or hid nothing until a relog. Re-run the cache's
     * layout script once, after whatever script changed the varbit has finished.
     */
    private scheduleMobilePopoutLayout(): void {
        if (this.mobilePopoutLayoutQueued) return;
        this.mobilePopoutLayoutQueued = true;
        setTimeout(() => {
            this.mobilePopoutLayoutQueued = false;
            const widgets = this.widgetManager;
            if (!widgets || widgets.rootInterface !== MOBILE_ROOT_INTERFACE_ID) return;
            if (!widgets.getWidgetByUid(POPOUT_ROOT_UID)) return;
            this.runClientScriptWithInts(SCRIPT_MOBILE_POPOUT_LAYOUT, []);
        }, 0);
    }

    runClientScriptWithInts(scriptId: number, args: number[]): void {
        if (!this.cs2Vm) return;
        const script = this.cs2Vm.context?.loadScript?.(scriptId | 0);
        if (!script) return;
        this.cs2Vm.run(script, args, []);
    }

    /** Runs a cache script once its JS5 group has streamed in, then calls `done`. */
    runClientScriptWhenReady(
        scriptId: number,
        args: number[],
        done?: () => void,
        stillValid?: () => boolean,
    ): void {
        if (!this.cs2Vm) {
            done?.();
            return;
        }
        const id = scriptId | 0;
        const runIfValid = (loaded: any) => {
            if (stillValid && !stillValid()) return;
            if (loaded && this.cs2Vm) this.cs2Vm.run(loaded, args, []);
        };
        const script = this.cs2Vm.context?.loadScript?.(id);
        if (script) {
            runIfValid(script);
            done?.();
            return;
        }
        void this.clientScripts.loadWithRetry(id).then((loaded) => {
            try {
                runIfValid(loaded);
            } finally {
                done?.();
            }
        });
    }

    private mobileTapToDropRefreshQueued = false;

    /**
     * Replay cache script 2359 on the mobile toplevel so tap-to-drop, inventory primary
     * actions, and the red overlay follow varbit 16111. Queued while a CS2 script is
     * running: All Settings and the hotkey already invoke 2359 themselves.
     */
    private scheduleMobileTapToDropRefresh(): void {
        if (this.mobileTapToDropRefreshQueued) return;
        this.mobileTapToDropRefreshQueued = true;
        setTimeout(() => {
            this.mobileTapToDropRefreshQueued = false;
            const widgets = this.widgetManager;
            if (!widgets || widgets.rootInterface !== MOBILE_ROOT_INTERFACE_ID) return;
            if (this.cs2Vm?.isRunning()) {
                this.scheduleMobileTapToDropRefresh();
                return;
            }
            this.runClientScriptWhenReady(
                SCRIPT_MOBILE_TAP_TO_DROP_REFRESH,
                [],
                undefined,
                () => this.widgetManager?.rootInterface === MOBILE_ROOT_INTERFACE_ID,
            );
        }, 0);
    }

    private mobileHotkeyFeatureRefreshQueued = false;

    /**
     * Replay the cache scripts that install Tag / Tag-All and Mark tile, then rebuild the
     * NPC highlight style from varbit 14168. The tagging hotkey (7583) only flips varbit
     * 11518; login 876 already invokes 7581/7587, but a later toggle or a restored varp
     * would otherwise leave the world menu without those ops, and 6687's login pass with
     * 14168 off leaves tagged NPCs without an outline. On desktop 7587 does nothing, so Mark
     * tile comes from 6681 there, after 7468 has put back the Walk here that 7587 blocks on mobile.
     */
    private scheduleMobileHotkeyFeatureRefresh(): void {
        if (this.mobileHotkeyFeatureRefreshQueued) return;
        this.mobileHotkeyFeatureRefreshQueued = true;
        setTimeout(() => {
            this.mobileHotkeyFeatureRefreshQueued = false;
            const widgets = this.widgetManager;
            if (!widgets) return;
            if (this.cs2Vm?.isRunning()) {
                this.scheduleMobileHotkeyFeatureRefresh();
                return;
            }
            const mobile = isMobileClient(widgets.rootInterface) || this.varManager?.getVarbit(6352) === 1;
            const scripts = [
                SCRIPT_NPC_TAGGING_REFRESH,
                ...(mobile
                    ? [SCRIPT_TILE_HIGHLIGHT_REFRESH]
                    : [SCRIPT_MINIMENU_SETTINGS, SCRIPT_DESKTOP_TILE_HIGHLIGHT_REFRESH]),
                SCRIPT_NPC_HIGHLIGHT_STYLE,
            ];
            const runNext = () => {
                const scriptId = scripts.shift();
                if (scriptId !== undefined) this.runClientScriptWhenReady(scriptId, [], runNext);
            };
            runNext();
        }, 0);
    }

    /** A custom panel's hotkeys, then the side panel's. True when the key goes no further. */
    private handleHotkeys(event: KeyboardEvent): boolean {
        // An open custom panel's declared hotkeys (e.g. F1-F6) come before the side-panel keys.
        if (this.isLoggedIn() && this.customInterfaces?.handleHotkey(event)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            return true;
        }
        return this.handleSidePanelHotkey(event);
    }

    /** Switch the side panel for a keybinding's key (F-keys and Esc). True when the key goes no further. */
    private handleSidePanelHotkey(event: KeyboardEvent): boolean {
        const shortcut = this.resolveKeyShortcut(event);
        if (!this.isLoggedIn() || event.repeat || shortcut === undefined) {
            return false;
        }
        if ((event.key === "Escape" || event.code === "Escape") && this.escapeLeavesSidePanel()) {
            return false;
        }

        // A hotkey, Esc included, closes its own open side panel unless "Side panel can be
        // closed by the hotkeys" is off (script 907 binds the cache's own key handler the same way).
        const keepsPanelOpen = this.varManager?.getVarbit(VARBIT_HOTKEY_CANNOT_CLOSE_SIDEPANEL) === 1;
        this.switchToTab(shortcut, false, !keepsPanelOpen);
        event.preventDefault();
        if (event.key === "Escape") return false;
        event.stopImmediatePropagation();
        return true;
    }

    /**
     * Script 2068 (toplevel_keypress) before Esc reaches the side panel: nothing in chatbox input
     * modes 11, 14, 17 and 18; with "Esc closes current interface" on, script 1205 dismisses a
     * pop-up, and an open floater, a modal Esc closes, or a dismissed pop-up is all Esc does.
     */
    private escapeLeavesSidePanel(): boolean {
        if (ESC_IGNORED_MESLAYER_MODES.has(this.varManager?.getVarcInt(VARC_MESLAYERMODE) ?? 0)) return true;
        if ((this.varManager?.getVarbit(VARBIT_KEYBINDING_ESC_TO_CLOSE) ?? 0) === 0) return false;
        const dismissedPopup = this.runEscapePopupDismiss();
        const manager = this.widgetManager;
        if (manager) {
            const floater = this.mapGameframeTargetUid((STANDARD_GAMEFRAME_ROOT << 16) | FLOATER_CHILD);
            if (floater !== -1 && manager.interfaceParents?.has(floater)) return true;
            if (hasOpenModal(manager)) return true;
        }
        return dismissedPopup;
    }

    /** Runs script 1205 and returns its boolean; false when the VM is busy or the script is missing. */
    private runEscapePopupDismiss(): boolean {
        const vm = this.cs2Vm;
        if (!vm || vm.isRunning?.()) return false;
        const script = vm.context?.loadScript?.(ESC_POPUP_DISMISS_SCRIPT);
        if (!script) return false;
        try {
            vm.run(script, [], []);
        } catch (error) {
            console.warn("[OsrsClient] script 1205 failed", error);
            return false;
        }
        return (vm.intStackSize ?? 0) > 0 && (vm.intStack[0] | 0) === 1;
    }

    /** Resolve a keydown to a side-panel tab using the All Settings keybindings. */
    private resolveKeyShortcut(event: KeyboardEvent): number | undefined {
        if (event.key === "Escape" || event.code === "Escape") {
            return ESCAPE_TAB_SHORTCUT;
        }
        // Cheap reject before the regex - almost all keydowns are not functions.
        if (event.key.charCodeAt(0) !== 70 && event.code.charCodeAt(0) !== 70) {
            return undefined;
        }
        const match = /^F(\d{1,2})$/.exec(event.key) ?? /^F(\d{1,2})$/.exec(event.code);
        if (!match) return undefined;
        const pressed = Number(match[1]);
        if (pressed < 1 || pressed > 12) return undefined;

        const varManager = this.varManager;
        if (!varManager) return undefined;
        return keybindingTabFor(pressed, (varbit) => varManager.getVarbit(varbit));
    }

    /** Switch the stock side panel through its cache script so all tab widgets update together. */
    switchToTab(tab: number, forceOpen = false, closesOpenTab = true): void {
        if (forceOpen && this.varManager?.getVarcInt(VARC_ACTIVE_TAB) === tab) return;
        const rootInterface = this.widgetManager?.rootInterface ?? DEFAULT_ROOT_INTERFACE;
        const displayEnum = DISPLAY_ENUM_BY_ROOT_INTERFACE[rootInterface] ?? DEFAULT_DISPLAY_ENUM;
        const script = this.cs2Vm?.context?.loadScript?.(closesOpenTab ? TAB_SWITCH_SCRIPT : TAB_OPEN_SCRIPT);
        if (!script) this.varManager?.setVarcInt(VARC_ACTIVE_TAB, tab);
        else if (closesOpenTab) this.cs2Vm.run(script, [1, displayEnum, tab], []);
        else this.cs2Vm.run(script, [displayEnum, tab, 0, 0], []);
    }

    private substituteWidgetScriptMagicArgs(intArgs: number[], widget: any): number[] {
        return intArgs.map((value) => {
            switch (value) {
                case ScriptArgMagic.WIDGET_ID:
                    return widget?.uid ?? -1;
                case ScriptArgMagic.MOUSE_X:
                case ScriptArgMagic.MOUSE_Y:
                    return 0;
                case ScriptArgMagic.OP_INDEX:
                    return 1;
                case ScriptArgMagic.WIDGET_CHILD_INDEX:
                    return -1;
                case ScriptArgMagic.DRAG_TARGET_ID:
                    return -1;
                case ScriptArgMagic.DRAG_TARGET_CHILD_INDEX:
                    return -1;
                default:
                    return value;
            }
        });
    }

    private runWidgetScopedClientScript(
        widgetUid: number,
        scriptId: number,
        args: unknown[],
        phase: "pre" | "post" | "run_script",
    ): void {
        if (!this.cs2Vm || !this.widgetManager) return;
        const script = this.cs2Vm.context?.loadScript?.(scriptId | 0);
        if (!script) return;

        const intArgs: number[] = [];
        // Strings and array arguments (Cs2ArrayObject) both go on the object stack.
        const strArgs: any[] = [];
        for (const arg of args ?? []) {
            if (typeof arg === "number") intArgs.push(arg | 0);
            else if (typeof arg === "string") strArgs.push(arg);
            else if (arg !== null && typeof arg === "object") strArgs.push(arg);
        }

        const prevActiveWidget = this.cs2Vm.activeWidget;
        const prevDotWidget = this.cs2Vm.dotWidget;
        const prevComponentId = this.cs2Vm.eventContext.componentId;
        const prevComponentIndex = this.cs2Vm.eventContext.componentIndex;
        const widget = this.widgetManager.getWidgetByUid(widgetUid | 0) ?? null;
        this.cs2Vm.activeWidget = widget;
        this.cs2Vm.dotWidget = widget;
        this.cs2Vm.eventContext.componentId =
            widget?.fileId === -1 && typeof widget?.parentUid === "number"
                ? widget.parentUid
                : (widget?.uid ?? -1);
        this.cs2Vm.eventContext.componentIndex = widget?.childIndex ?? -1;
        try {
            console.log(`[${phase}_script] Running script ${scriptId} on widget ${widgetUid}`);
            this.cs2Vm.run(script, this.substituteWidgetScriptMagicArgs(intArgs, widget), strArgs);
        } finally {
            this.cs2Vm.activeWidget = prevActiveWidget;
            this.cs2Vm.dotWidget = prevDotWidget;
            this.cs2Vm.eventContext.componentId = prevComponentId;
            this.cs2Vm.eventContext.componentIndex = prevComponentIndex;
        }
    }

    updateWidgets() {
        const widgetManager = this.widgetManager;
        if (!widgetManager) {
            return;
        }

        // An open All Settings window follows the mobile chat toggle (MobileHudLayout). Checked
        // here, between frames, because the toggle's cs2 runs inside a layout batch.
        widgetManager.syncMobileChatToggle();

        const rootInterface = widgetManager.rootInterface;
        if (rootInterface !== -1 && this.renderer && this.renderer.canvas) {
            // Use dimensions from widgetManager (set by renderer on resize)
            const width = widgetManager.canvasWidth;
            const height = widgetManager.canvasHeight;
            // Only run layout when canvas size or root interface changes (not every frame)
            // This prevents CS2-set positions/sizes from being overwritten
            const needsLayout =
                width !== this._lastLayoutWidth ||
                height !== this._lastLayoutHeight ||
                rootInterface !== this._lastLayoutRootInterface;
            if (needsLayout) {
                this._lastLayoutWidth = width;
                this._lastLayoutHeight = height;
                this._lastLayoutRootInterface = rootInterface;

                // Get ALL root widgets (group 161 has multiple independent roots)
                const allRoots = this.widgetManager.getAllGroupRoots(rootInterface);

                // layoutWidgets needs to traverse static children via parentUid filtering
                const getStaticChildren = (uid: number) =>
                    widgetManager.getStaticChildrenByParentUid(uid);

                // First pass: compute initial layout from raw values for ALL roots
                for (const root of allRoots) {
                    if (root) layoutWidgets(root, width, height, getStaticChildren);
                }

                // Trigger CS2 resize scripts which may set new raw values
                widgetManager.triggerResize();

                // Second pass: re-compute layout with CS2-updated raw values for ALL roots
                for (const root of allRoots) {
                    if (root) layoutWidgets(root, width, height, getStaticChildren);
                }
            }
        }

        // After the layout above, so the cache's width test reads the sizes now on screen.
        fitAllSettingsBesideSidePanel(widgetManager, (id) => this.runClientScriptWithInts(id, []));

    }

    /**
     * Process onTimer event handlers for all widgets
     * Queues timer events to low-priority queue (processed after other events)
     * traverses both static children (via parentUid) and dynamic children
     */
    private processWidgetTimers(): void {
        this.widgetTransmitProcessor.processWidgetTimers();
    }

    private processWidgetTransmits(): void {
        this.widgetTransmitProcessor.processWidgetTransmits();
        if (!this.isLoggedIn() || !this.cs2Vm) return;
        const course = this.varManager.getVarbit(AGILITY_HELPER_HIGHLIGHT_OBSTACLES_ENABLED) === 1
            ? this.varManager.getVarbit(HELPER_AGILITY_HIGHLIGHTED_COURSE)
            : undefined;
        if (course === this.highlightedAgilityCourse) return;
        this.highlightedAgilityCourse = course;
        if (course !== undefined) this.runClientScriptWithInts(AGILITY_OBSTACLE_HIGHLIGHTS_SCRIPT, [course]);
    }

    /** Per frame: moves the cursor mouseover box to where the mouse is now (see WidgetTransmitProcessor). */
    runMouseFollowingTimers(): void {
        const input = this.inputManager;
        if (!this.widgetTransmitProcessor || !input) return;
        this.widgetTransmitProcessor.runMouseFollowingTimers(input.mouseX, input.mouseY);
    }

    /** Per frame, after the world pick: rebuilds the cursor mouseover box when the pick changed what it names. */
    refreshMouseoverAfterPick(): void {
        if (!this.widgetTransmitProcessor || !this.isLoggedIn() || this.renderer?.uiHidden) return;
        const entry = this.menuOpen ? undefined : minMenuSnapshot(this);
        this.widgetTransmitProcessor.runMouseFollowingTimersForEntry(
            entry && `${entry.option}|${entry.target}|${entry.numOps}`,
        );
    }

    private applyMasterVolume(): void {
        this.audioVarp.applyMasterVolume();
    }

    /**
     * Full screen (setting 241, device option 17). The cache script flips the option inside the
     * click. A reload cannot enter fullscreen until the next click, and that click is left to
     * finish first so turning the row off does not flash the window open.
     */
    private bindFullscreen(): void {
        if (typeof document === "undefined") return;
        document.addEventListener("fullscreenchange", () => {
            if (document.fullscreenElement != null) return;
            if ((this.deviceOptions.get(DEVICE_OPTION_FULLSCREEN) ?? 0) !== 1) return;
            this.deviceOptions.set(DEVICE_OPTION_FULLSCREEN, 0);
            saveFullscreen(0);
        });
        if (loadSavedFullscreen() !== 1 || typeof window === "undefined") return;
        const onGesture = () => {
            window.removeEventListener("pointerdown", onGesture, true);
            queueMicrotask(() => this.applyFullscreen(this.deviceOptions.get(DEVICE_OPTION_FULLSCREEN) ?? 0));
        };
        window.addEventListener("pointerdown", onGesture, true);
    }

    private applyFullscreen(value: number): void {
        if (typeof document === "undefined") return;
        const action = fullscreenChange(value, document.fullscreenElement != null);
        const request = document.documentElement.requestFullscreen?.bind(document.documentElement);
        if (action === "enter" && request) void request().catch(() => {});
        else if (action === "exit") void document.exitFullscreen?.().catch(() => {});
    }

    /** The Settings "Screen brightness" slider (device option 6, 0..100): saved, and the scene's gamma follows. */
    applyScreenBrightness(value: number): void {
        const brightness = normalizeScreenBrightness(value);
        this.deviceOptions.set(DEVICE_OPTION_SCREEN_BRIGHTNESS, brightness);
        saveScreenBrightness(brightness);
        const gamma = gammaFromScreenBrightness(brightness);
        if (this.renderer) this.renderer.brightness = gamma;
        // Item icons and interface models are drawn from the palette, which follows the setting too.
        applyPaletteBrightness(gamma, this.renderer);
        this.workerPalette.request(gamma);
        this.screenBrightnessListener?.(brightness);
    }

    /** Receives every brightness the client applies; the GPU plugin mirrors it into its own option. */
    screenBrightnessListener?: (value: number) => void;

    /** The current Settings "Screen brightness" (0..100). */
    getScreenBrightness(): number {
        return this.deviceOptions.get(DEVICE_OPTION_SCREEN_BRIGHTNESS) ?? loadScreenBrightness();
    }

    /** Max foreground FPS. 999 is Unlimited and adds no cap. An unset option is left alone. */
    applyForegroundFps(value: number): void {
        const cap = foregroundFpsCap(value);
        if (cap === null) return;
        this.setTargetFps(cap);
        saveForegroundFps(value);
    }

    /** Max background FPS while the tab is hidden. 999 is Unlimited. An unset option keeps 30. */
    applyBackgroundFps(value: number): void {
        const cap = foregroundFpsCap(value);
        if (cap === null) return;
        this.backgroundFpsLimit = cap;
        saveBackgroundFps(value);
    }

    /** Saved All Settings values, applied once the renderer and the performance config exist. */
    private applySavedDisplayOptions(): void {
        const fps = loadSavedForegroundFps();
        if (fps > 0) this.applyForegroundFps(fps);
        const background = loadSavedBackgroundFps();
        if (background > 0) this.applyBackgroundFps(background);
        const minutes = this.deviceOptions.get(DEVICE_OPTION_AFK_MINUTES) ?? 0;
        if (minutes > 0) this.inputManager.setIdleLogoutMinutes(minutes);
    }

    private applyInterfaceScalingPercentDeviceOption(value: number): void {
        this.audioVarp.applyInterfaceScalingPercentDeviceOption(value);
    }

    /**
     * Single mouse button mode, the middle-mouse camera and follower options apply as soon as
     * their var changes, and again at login (a logout resets the vars without a change, so a
     * value left by the last account is replaced by the next login's varps). Varbit changes
     * arrive through their varp, so they are re-read on every varp update, as the roof varbit is.
     */
    private applyControlSettingVars(): void {
        const varManager = this.varManager;
        if (!varManager) return;
        this.settings.leftClickOpensMenu = varManager.getVarp(VARP_MOUSE_BUTTONS) === 1;
        this.settings.scrollWheelZoomEnabled = varManager.getVarbit(VARBIT_CAMERA_ZOOM_MOUSE_DISABLED) !== 1;
        this.inputManager.setMinimenuLongPressMs(varManager.getVarbit(VARBIT_MINIMENU_LONG_PRESS) ?? 0);
        const mouseCamEnabled = varManager.getVarbit(VARBIT_MOUSECAM_DISABLED) !== 1;
        if (this.mouseCamEnabled !== mouseCamEnabled) this.mouseCamEnabled = mouseCamEnabled;
        ClientState.followerOpsLowPriority = varManager.getVarbit(VARBIT_FOLLOWEROPS_DEPRIORITISED) === 1;
    }

    private applyAudioVarpChange(varpId: number, value: number): void {
        this.audioVarp.applyAudioVarpChange(varpId, value);
    }

    triggerInitialVarTransmitForGroup(groupId: number): void {
        this.widgetTransmitProcessor.triggerInitialVarTransmitForGroup(groupId);
    }

    /**
     * Drain queued widget transm/timer/script events immediately. A client-side
     * tab switch queues its layout work for the next 20ms tick, so without this
     * the newly shown interface renders at (0,0) for a frame before it's placed.
     * What changed while it was hidden has not reached it, and in a paused replay nothing else comes in to bring it.
     */
    flushWidgetEvents(): void {
        markWidgetsLoaded();
        try {
            this.processWidgetTransmits();
        } catch {}
        try {
            this.processWidgetTimers();
        } catch {}
        try {
            this.processScriptEvents();
        } catch {}
    }

    triggerInvTransmitForGroup(groupId: number): void {
        const instance = this.widgetManager.getGroup(groupId);
        if (!instance) return;

        const currentInvCount = this.transmitCycles.changedInvCount | 0;

        const allRoots = this.widgetManager.getAllGroupRoots(groupId);
        const stack: any[] = [...allRoots];
        while (stack.length > 0) {
            const node = stack.pop();
            if (!node || typeof node !== "object") continue;

            const triggers = node.invTransmitTriggers as number[] | undefined;
            if (triggers && triggers.length > 0) {
                if (node.eventHandlers?.onInvTransmit) {
                    this.cs2Vm.invokeEventHandler(node, "onInvTransmit");
                } else if (Array.isArray(node.onInvTransmit) && node.onInvTransmit.length > 0) {
                    this.executeScriptListener(node, node.onInvTransmit);
                }
                node.lastChangedInvCount = currentInvCount;
            }

            const staticChildren = this.widgetManager.getStaticChildrenByParentUid(node.uid);
            for (let i = staticChildren.length - 1; i >= 0; i--) {
                stack.push(staticChildren[i]);
            }

            if (Array.isArray(node.children)) {
                for (let i = node.children.length - 1; i >= 0; i--) {
                    stack.push(node.children[i]);
                }
            }
        }
    }

    /**
     * Ensure notification_display (interface 660) is mounted into the toplevel
     * notifications container for the current root interface.
     *
     * This container is used by CS2 scripts like notification_positioning (3351) and
     * notification_display_init (3343) which assume a 178x100 host area.
     */
    isPointOverWidget(px: number, py: number): boolean {
        return this.widgetInteraction.isPointOverWidget(px, py);
    }

    private applyMinimapWheelZoom(notches: number): void {
        this.minimapZoom = Math.max(2, Math.min(8, this.minimapZoom - notches * 0.25));
    }

    handleUiInput() {
        this.widgetInputController.handleUiInput();
    }

    handleUiHover() {
        this.widgetInputController.handleUiHover();
    }

    /** Closes the open modal interface (bank, shop, ...); false when none is open. */
    closeModalInterface(): boolean {
        return closeOpenModal(this.widgetManager, this.cs2Vm);
    }

    private executeWidgetOnLoad(widget: any, listener: any[]): void {
        const scriptId = listener?.[0];
        if (typeof scriptId !== "number" || scriptId <= 0) return;

        if (this.clientScripts.load(scriptId)) {
            this.executeScriptListener(widget, listener);
            return;
        }

        const widgetUid = typeof widget?.uid === "number" ? widget.uid : -1;
        const key = `${scriptId}:${widgetUid}`;
        if (this.pendingScriptRetries.has(key)) return;

        this.pendingScriptRetries.add(key);
        const generation = this.scriptRetryGeneration;
        void this.clientScripts.loadWithRetry(scriptId).then((script) => {
            this.pendingScriptRetries.delete(key);
            if (generation !== this.scriptRetryGeneration) return;
            if (widgetUid >= 0 && this.widgetManager.getWidgetByUid(widgetUid) !== widget) return;
            if (!script) {
                console.warn(`[widget:onLoad] Script ${scriptId} not found in cache`);
                return;
            }
            this.executeScriptListener(widget, listener);
        });
    }

    /**
     * Execute a script listener with event context for magic number substitution
     * @param widget The widget this event targets
     * @param listener The listener array [scriptId, ...args]
     * @param eventContext Optional event context for magic number substitution
     */
    executeScriptListener(widget: any, listener: any[], eventContext?: Partial<ScriptEvent>) {
        if (!listener || listener.length === 0) return;

        // Create full ScriptEvent with the listener args
        const event = createScriptEvent({
            args: listener,
            widget,
            ...eventContext,
        });

        // Use the VM's runScriptEvent which handles magic number substitution
        this.cs2Vm.runScriptEvent(event);
    }

    /**
     * Queue a script event for execution
     * @param event The script event to queue
     * @param priority 0 = normal, 1 = low (onTimer), 2 = medium (onRelease/onMouseLeave)
     */
    queueScriptEvent(event: ScriptEvent, priority: 0 | 1 | 2 = 0) {
        switch (priority) {
            case 1:
                this.scriptEvents2.push(event);
                break;
            case 2:
                this.scriptEvents3.push(event);
                break;
            default:
                this.scriptEvents.push(event);
                break;
        }
    }

    /**
     * Process all queued script events in priority order
     * Called once per game tick/frame
     */
    processScriptEvents() {
        // OSRS drains timerScriptEvents first, then deferredScriptEvents, then scriptEvents.
        // Screenhighlight depends on this ordering: its timer pass keeps the target cutout
        // and textbox in sync before later queued widget scripts run.
        let events = this.scriptEvents2;
        for (let i = 0, len = events.length; i < len; i++) {
            const event = events[i];
            const timerArgsSnapshot = (event as any).timerArgsSnapshot;
            if (
                timerArgsSnapshot &&
                event.widget &&
                (event.widget as any).onTimer !== timerArgsSnapshot
            ) {
                continue;
            }
            if (event.widget && this.isWidgetValid(event.widget)) {
                this.cs2Vm.runScriptEvent(event);
            }
        }
        this.scriptEvents2 = [];

        // Process medium priority events (onRelease, onMouseLeave).
        events = this.scriptEvents3;
        for (let i = 0, len = events.length; i < len; i++) {
            const event = events[i];
            if (event.widget && this.isWidgetValid(event.widget)) {
                this.cs2Vm.runScriptEvent(event);
            }
        }
        this.scriptEvents3 = [];

        // Process normal priority events last.
        events = this.scriptEvents;
        for (let i = 0, len = events.length; i < len; i++) {
            const event = events[i];
            if (event.widget && this.isWidgetValid(event.widget)) {
                this.cs2Vm.runScriptEvent(event);
            }
        }
        this.scriptEvents = [];
    }

    /**
     * Check if a widget is still valid (exists in the widget tree and not hidden)
     */
    private isWidgetValid(widget: any): boolean {
        if (!widget) return false;
        // Widget is invalid if it's been removed or hidden
        // In OSRS this checks if the widget still exists in the parent's children array
        // For now, just check if it's not hidden
        return !widget.hidden;
    }

    private setOwnCombatLevel(level: number): void {
        ClientState.localPlayerCombatLevel = level;
        if (this.varManager) setCombatLevel(this.varManager, level);
    }

    clearSelectedSpell(): void {
        this.spellSelectionController.clearSelectedSpell();
    }

    setSelectedSpell(spell: SelectedSpellInfo | null, sourceWidget?: any): void {
        this.spellSelectionController.setSelectedSpell(spell, sourceWidget);
    }

    resolveSpellSelectionFromWidget(
        widget: any | undefined,
        fallbackWidgetId: number,
        fallbackChildIndex: number,
        fallbackItemId: number,
    ): SpellSelectionState {
        return this.spellSelectionController.resolveSpellSelectionFromWidget(
            widget,
            fallbackWidgetId,
            fallbackChildIndex,
            fallbackItemId,
        );
    }

    private normalizeSelectedSpellState(): void {
        this.spellSelectionController.normalizeSelectedSpellState();
    }

    private getWidgetTargetMask(widget: any): number {
        return this.spellSelectionController.getWidgetTargetMask(widget);
    }

    setRunMode(on: boolean, force: boolean = false): void {
        this.combatOptions.setRunMode(on, force);
    }

    getSpecialEnergy(): number {
        return this.combatOptions.getSpecialEnergy();
    }

    isSpecialAttackEnabled(): boolean {
        return this.combatOptions.isSpecialAttackEnabled();
    }

    setSpecialAttackEnabled(on: boolean, opts: { fromServer?: boolean } = {}): void {
        this.combatOptions.setSpecialAttackEnabled(on, opts);
    }

    toggleSpecialAttack(): void {
        this.combatOptions.toggleSpecialAttack();
    }

    updateSpecialEnergy(percent: number): void {
        this.combatOptions.updateSpecialEnergy(percent);
    }

    setAutoRetaliate(on: boolean, fromServer: boolean = false): void {
        this.combatOptions.setAutoRetaliate(on, fromServer);
    }

    setCombatStyleSlot(
        style: number,
        opts: { fromServer?: boolean; category?: number } = {},
    ): void {
        this.combatOptions.setCombatStyleSlot(style, opts);
    }

    setActivePrayers(prayers: Iterable<string>, opts: { fromServer?: boolean } = {}): void {
        this.combatOptions.setActivePrayers(prayers, opts);
    }

    setQuickPrayers(prayers: Iterable<string>, opts: { fromServer?: boolean } = {}): void {
        this.combatOptions.setQuickPrayers(prayers, opts);
    }

    setQuickPrayersEnabled(enabled: boolean, opts: { fromServer?: boolean } = {}): void {
        this.combatOptions.setQuickPrayersEnabled(enabled, opts);
    }

    setCombatSpell(spellId: number | null, opts: { fromServer?: boolean } = {}): void {
        this.combatOptions.setCombatSpell(spellId, opts);
    }

    private resolveNpcActionOpNum(
        npcTypeId: number | undefined,
        option: string | undefined,
        actionIndex?: number,
        opNum?: number,
    ): number | undefined {
        if (typeof opNum === "number" && Number.isFinite(opNum)) {
            const explicitOp = opNum | 0;
            if (explicitOp >= 1 && explicitOp <= 5) return explicitOp;
        }

        if (typeof actionIndex === "number" && Number.isFinite(actionIndex)) {
            const explicitIndex = actionIndex | 0;
            if (explicitIndex >= 0 && explicitIndex <= 4) return explicitIndex + 1;
        }

        const normalizedOption = sanitizeText(option)?.toLowerCase();
        if (!normalizedOption || npcTypeId === undefined || npcTypeId < 0 || !this.npcTypeLoader) {
            return undefined;
        }

        try {
            const base = this.npcTypeLoader.load(npcTypeId | 0);
            const npcType = base?.transforms
                ? base.transform(this.varManager, this.npcTypeLoader)
                : base;
            const actions = npcType ? getNpcMenuActions(npcType) : [];
            for (let i = 0; i < 5; i++) {
                if (sanitizeText(actions[i])?.toLowerCase() === normalizedOption) {
                    return i + 1;
                }
            }
        } catch {}
        return undefined;
    }

    attackNpc(options: {
        npcServerId?: number;
        npcTypeId?: number;
        actionIndex?: number;
        modifierFlags?: number;
        mapX?: number;
        mapY?: number;
        tile?: { tileX: number; tileY: number };
    }): void {
        const tile = options.tile ?? this.menuTile ?? this.hoveredTile;

        try {
            // Prefer npcServerId if provided (new path), otherwise fall back to npcTypeId lookup
            let serverId: number | undefined;
            let npcTypeId: number | undefined;
            if (typeof options.npcServerId === "number" && options.npcServerId > 0) {
                serverId = options.npcServerId | 0;
                const ecsId = this.npcEcs.getEcsIdForServer(serverId);
                if (ecsId !== undefined) {
                    npcTypeId = baseNpcTypeId(this.npcEcs.getNpcTypeId(ecsId) | 0);
                }
            } else if (typeof options.npcTypeId === "number" && options.npcTypeId >= 0) {
                npcTypeId = options.npcTypeId | 0;
                serverId = this.findNpcServerId(options.npcTypeId | 0, {
                    mapX: options.mapX,
                    mapY: options.mapY,
                    tile,
                });
            }
            if (serverId !== undefined) {
                try {
                    const localIdx = this.playerEcs.getIndexForServerId(
                        this.controlledPlayerServerId,
                    );
                    if (localIdx != null) {
                        this.playerEcs.setInteractionIndex?.(
                            localIdx,
                            encodeInteractionIndex("npc", serverId | 0),
                        );
                    }
                } catch {}
                try {
                    this.playerInteractionSystem.beginCombat(serverId, {
                        tile: tile ? { x: tile.tileX | 0, y: tile.tileY | 0 } : undefined,
                    });
                } catch {}
                const opNum = this.resolveNpcActionOpNum(npcTypeId, "Attack", options.actionIndex);
                if (opNum === undefined) return;
                sendNpcOption(serverId, opNum, options.modifierFlags ?? 0);
                return;
            }
        } catch (err) {
            console.warn?.("[OsrsClient] failed to send npc attack", err);
        }
    }

    private applyBitstreamAppearance(serverId: number, data: any): void {
        const ecsIndex = this.playerEcs.getIndexForServerId(serverId);
        if (ecsIndex === undefined) return;

        if (data && typeof data.name === "string" && data.name.length > 0) {
            this.playerEcs.setName(ecsIndex, data.name);
        }

        if (typeof data?.combatLevel === "number" && Number.isFinite(data.combatLevel)) {
            const combatLevel = data.combatLevel | 0;
            this.playerEcs.setCombatLevel(ecsIndex, combatLevel);
            if ((serverId | 0) === (this.controlledPlayerServerId | 0)) {
                if (rowsOf("combatSkill").length) this.setOwnCombatLevel(combatLevel);
                else ClientState.localPlayerCombatLevel = this.playerEcs.getCombatLevel(ecsIndex) | 0;
            }
        }

        this.playerEcs.setIsHidden(ecsIndex, data?.isHidden === true);

        const appearance = data?.appearance;
        if (appearance && typeof appearance === "object") {
            // Sync equipment inventory only for local player
            const isLocalPlayer = serverId === this.controlledPlayerServerId;
            const pa = this.buildPlayerAppearanceFromPayload(appearance, isLocalPlayer);
            if (isLocalPlayer && this.widgetManager.getInterfaceParentContainerUid(679) !== undefined) {
                this.playerDesign?.preserveDraftAppearance(pa);
            }
            // Keep the dedicated icon array in lockstep with the decoded
            // appearance for remote players as well as the local player.
            this.playerEcs.setHeadIconPrayer(ecsIndex, pa.headIcons.prayer ?? -1);
            this.playerEcs.setHeadIconPk(ecsIndex, pa.headIcons.skull ?? -1);
            let team = 0;
            try {
                // The composition's last slot is the beard's, where a Clan wars cape is worn.
                const equip = [...(Array.isArray(pa?.equip) ? pa.equip : []), ...pa.compositionItems.values()];
                for (let i = 0; i < equip.length; i++) {
                    const itemId = Number(equip[i]) | 0;
                    if (itemId < 0) continue;
                    const objType = this.objTypeLoader.load(itemId | 0);
                    const itemTeam = (objType?.team ?? 0) | 0;
                    if (itemTeam !== 0) {
                        team = itemTeam;
                    }
                }
            } catch {}
            this.playerEcs.setTeam(ecsIndex, team);
            // Last: this reports the change, whose listeners read the rest too.
            this.playerEcs.setAppearance(ecsIndex, pa);
            if (isLocalPlayer) {
                // expose local gender to CS2 via player_design_bodytype varbit.
                // This varbit is read by scripts like proc 3755 (PlayerDesign A/B button state).
                try {
                    this.varManager?.setVarbit?.(14021, ((pa.gender ?? 0) | 0) === 1 ? 1 : 0);
                } catch {}
                try {
                    const key = pa.getCacheKey?.();
                    if (key && key !== this._lastLocalAppearanceKey) {
                        this._lastLocalAppearanceKey = key;
                        const w = this.widgetManager.findLoadedWidget(679, 73);
                        if (
                            w &&
                            ((((w as any).contentType ?? 0) | 0) === 328 ||
                                (((w as any).modelType ?? 0) | 0) === 7 ||
                                (w as any).isPlayerModel)
                        ) {
                            const keepEquipment =
                                typeof (w as any).playerModelKeepEquipment === "boolean"
                                    ? ((w as any).playerModelKeepEquipment as boolean)
                                    : true;
                            (w as any).playerAppearance = {
                                gender: pa.gender,
                                colors: Array.from(pa.colors ?? []),
                                kits: Array.from(pa.kits ?? []),
                                equip: keepEquipment
                                    ? Array.from(pa.equip ?? [])
                                    : new Array(14).fill(-1),
                            };
                            this.widgetManager.invalidateWidgetRender(w, "local-appearance");
                        }
                    }
                } catch {}
            }
            if (!this.passingOver) this.buildPlayerModel(ecsIndex);
        }

        // apply animation set from appearance block (like Player.read() in reference)
        // This ensures per-player animations are set when appearance changes (e.g., equipment change, death)
        const anim = data?.anim;
        if (anim && typeof anim === "object") {
            this.playerEcs.setAnimSet(ecsIndex, anim);
        }
    }

    private buildPlayerAppearanceFromPayload(
        payload: any,
        syncEquipment: boolean = false,
    ): PlayerAppearance {
        const gender = typeof payload?.gender === "number" ? payload.gender | 0 : 0;
        const colors = Array.isArray(payload?.colors)
            ? payload.colors
                  .slice(0, 5)
                  .map((n: number) => (Number.isFinite(n) ? (n | 0) & 0xff : 0))
            : [0, 0, 0, 0, 0];
        const kits = Array.isArray(payload?.kits)
            ? payload.kits.slice(0, 7).map((n: number) => (Number.isFinite(n) ? n | 0 : -1))
            : new Array(7).fill(-1);
        const equip = Array.isArray(payload?.equip)
            ? payload.equip.slice(0, 14).map((n: number) => (Number.isFinite(n) ? n | 0 : -1))
            : new Array(14).fill(-1);
        const equipQty = Array.isArray(payload?.equipQty)
            ? payload.equipQty
                  .slice(0, 14)
                  .map((n: number) => (Number.isFinite(n) ? Math.max(0, n | 0) : 0))
            : new Array(14).fill(0);
        const rawHeadIcons =
            typeof payload?.headIcons === "object" && payload.headIcons !== null
                ? payload.headIcons
                : {};
        const headIcons: { prayer?: number; skull?: number } = {
            prayer: Number.isFinite(rawHeadIcons.prayer) ? (rawHeadIcons.prayer as number) | 0 : -1,
        };
        if (Number.isFinite(rawHeadIcons.skull)) {
            headIcons.skull = (rawHeadIcons.skull as number) | 0;
        }
        // Sync equipment inventory for CS2 scripts if this is for the local player. A transformed
        // player's appearance carries the NPC, not the items: the server sends inventory 94 then.
        if (syncEquipment && !(Number(payload?.npcTransformationId) >= 0)) {
            this.syncEquipmentInventory(equip, equipQty);
        }
        const appearance = new PlayerAppearance(gender, colors, kits, equip, headIcons, payload?.npcTransformationId);
        appearance.pronouns = Number.isInteger(payload?.pronouns) ? payload.pronouns : gender;
        const overrides = payload?.colorTextureOverrides;
        if (Array.isArray(overrides)) {
            for (let slot = 0; slot < overrides.length; slot++) {
                const override = overrides[slot];
                if (!override) continue;
                appearance.colorTextureOverrides[slot] = {
                    colors: Array.isArray(override.colors) ? override.colors : null,
                    textures: Array.isArray(override.textures) ? override.textures : null,
                };
            }
        }
        if (Number(payload?.jawItem) >= 0) appearance.compositionItems.set(11, payload.jawItem | 0);
        return appearance;
    }

    /** Sync the equipment inventory from appearance equip array for CS2 INV_GETOBJ(94, slot) */
    private syncEquipmentInventory(equip: number[], equipQty?: number[]): void {
        const slots: InventorySlotInput[] = [];
        // Map from EquipmentSlot indices (server equip array) to EquipmentDisplaySlot indices (CS2 scripts)
        // e.g., equip[7] (GLOVES) -> display slot 9, equip[8] (BOOTS) -> display slot 10
        for (let equipSlot = 0; equipSlot < equip.length && equipSlot < 14; equipSlot++) {
            const itemId = equip[equipSlot] | 0;
            if (itemId > 0) {
                const displaySlot = EquipToDisplaySlot[equipSlot];
                if (displaySlot !== undefined) {
                    const qtyRaw = equipQty?.[equipSlot] ?? 0;
                    const quantity = Math.max(1, Number(qtyRaw) | 0);
                    slots.push({ slot: displaySlot, itemId, quantity });
                }
            }
        }
        this.equipment.setSnapshot(slots);
        // Mark inv cycle for equipment (94) - handlers fire during processWidgetTransmits()
        markInvTransmit(94);
    }

    private handleSpellResult(payload: SpellResultPayload): void {
        const casterId = payload?.casterId | 0;
        const controlledId = this.controlledPlayerServerId | 0;
        const isSelfCast = casterId === controlledId;
        const isAutocast = !!payload?.modifiers?.isAutocast;

        // no-op: UI/logic below handles outcomes; noisy logging removed

        if (payload.outcome === "failure") {
            if (isSelfCast && !isAutocast) this.clearSelectedSpell();
            const reason = payload.reason || "unknown";
            if (reason === "out_of_runes") {
                console.warn("[Spell] Not enough runes to cast spell", payload.spellId);
            } else if (reason === "level_requirement") {
                console.warn("[Spell] Magic level too low for spell", payload.spellId);
            } else {
                console.warn(`[spell] Cast failed (${reason})`, payload);
            }
        } else if (payload.outcome === "success") {
            if (isSelfCast && !isAutocast) this.clearSelectedSpell();

            // OSRS-style: rely on server 'spot' messages for cast windup; avoid local duplicate here.

            // Projectiles now arrive via dedicated packets; no legacy spawn here.
        }
    }

    private onServerProjectile(launch: ProjectileLaunch): void {
        const projectileManager = this.renderer.getProjectileManager();
        if (!projectileManager) return;
        projectileManager.launch(launch);

        if ((globalThis as any)?.DEBUG_PROJECTILES) {
            try {
                console.log("[ProjectileLaunch]", launch);
            } catch {}
        }
    }

    castSpellFromMenu(
        entry: OsrsMenuEntry,
        context: {
            tile?: { tileX: number; tileY: number; plane?: number };
            mapX?: number;
            mapY?: number;
            npcServerId?: number;
            playerServerId?: number;
        } = {},
    ): void {
        console.log("[castSpellFromMenu] Entry:", {
            targetType: entry.targetType,
            isSpellSelected: ClientState.isSpellSelected,
            selectedSpellWidget: ClientState.selectedSpellWidget,
            context,
        });
        if (!ClientState.isSpellSelected || ClientState.selectedSpellWidget <= 0) {
            console.log("[castSpellFromMenu] Early return - spell not selected");
            return;
        }
        this.normalizeSelectedSpellState();
        const selection = buildSelectedSpellPayload(
            ClientState.selectedSpellWidget,
            ClientState.selectedSpellChildIndex,
            ClientState.selectedSpellItemId,
        );
        if (!selection) {
            this.clearSelectedSpell();
            this.closeMenu();
            return;
        }
        const tile = context.tile ?? this.menuTile ?? this.hoveredTile;
        const ctrlHeld = ClientState.isCtrlPressed();

        let dispatched = false;
        switch (entry.targetType) {
            case MenuTargetType.NPC: {
                const serverId =
                    typeof context.npcServerId === "number" && (context.npcServerId | 0) > 0
                        ? context.npcServerId | 0
                        : this.findNpcServerId(entry.targetId | 0, {
                              mapX: context.mapX,
                              mapY: context.mapY,
                              tile,
                          });
                if (serverId !== undefined) {
                    if (isServerConnected()) {
                        queuePacket(createSelectedSpellOnNpcPacket(serverId, selection, ctrlHeld));
                    }
                    dispatched = true;
                }
                break;
            }
            case MenuTargetType.PLAYER: {
                const targetServerId = context.playerServerId;
                console.log(
                    "[spell] Player target - playerServerId:",
                    targetServerId,
                    "context:",
                    context,
                );
                if (typeof targetServerId === "number") {
                    if (isServerConnected()) {
                        queuePacket(
                            createSelectedSpellOnPlayerPacket(targetServerId, selection, ctrlHeld),
                        );
                    } else {
                        console.log("[spell] Server not connected, not sending");
                    }
                    dispatched = true;
                } else {
                    console.log("[spell] playerServerId is not a number, not sending");
                }
                break;
            }
            case MenuTargetType.LOC: {
                if (tile) {
                    if (isServerConnected()) {
                        queuePacket(
                            createSelectedSpellOnLocPacket(
                                entry.targetId | 0,
                                tile.tileX | 0,
                                tile.tileY | 0,
                                selection,
                                ctrlHeld,
                            ),
                        );
                    }
                    dispatched = true;
                }
                break;
            }
            case MenuTargetType.OBJ: {
                if (tile) {
                    if (isServerConnected()) {
                        queuePacket(
                            createSelectedSpellOnGroundItemPacket(
                                entry.targetId | 0,
                                tile.tileX | 0,
                                tile.tileY | 0,
                                selection,
                                ctrlHeld,
                            ),
                        );
                    }
                    dispatched = true;
                }
                break;
            }
            default:
                break;
        }

        if (dispatched) {
            // Clicking a spell target updates destination marker and mouse cross
            // on click, while actual movement/rotation remains server-authoritative.
            try {
                const mapXRaw = Number(context.mapX);
                const mapYRaw = Number(context.mapY);
                const tileXRaw = Number(tile?.tileX);
                const tileYRaw = Number(tile?.tileY);
                let localX: number | undefined;
                let localY: number | undefined;
                if (Number.isFinite(mapXRaw) && Number.isFinite(mapYRaw)) {
                    localX = mapXRaw | 0;
                    localY = mapYRaw | 0;
                } else if (Number.isFinite(tileXRaw) && Number.isFinite(tileYRaw)) {
                    const tx = tileXRaw | 0;
                    const ty = tileYRaw | 0;
                    if (tx >= 0 && tx <= 103 && ty >= 0 && ty <= 103) {
                        localX = tx;
                        localY = ty;
                    } else {
                        localX = (tx - (ClientState.baseX | 0)) | 0;
                        localY = (ty - (ClientState.baseY | 0)) | 0;
                    }
                }
                if (
                    localX !== undefined &&
                    localY !== undefined &&
                    localX >= 0 &&
                    localX <= 103 &&
                    localY >= 0 &&
                    localY <= 103
                ) {
                    ClientState.setDestination(localX, localY);
                }
            } catch {}
            try {
                const mx = this.inputManager?.mouseX ?? -1;
                const my = this.inputManager?.mouseY ?? -1;
                if (mx >= 0 && my >= 0) {
                    ClientState.setMouseCross(mx | 0, my | 0, MOUSE_CROSS_YELLOW);
                }
            } catch {}
        }
        if (!dispatched) {
            console.log("[castSpellFromMenu] Spell cast target resolution failed; no packet sent");
        }

        // any completed menu action while a spell is selected clears spell targeting,
        // even when target resolution fails client-side.
        this.clearSelectedSpell();
        this.closeMenu();
    }

    useSelectedItemOnFromMenu(
        entry: OsrsMenuEntry,
        context: {
            tile?: { tileX: number; tileY: number; plane?: number };
            mapX?: number;
            mapY?: number;
            npcServerId?: number;
            playerServerId?: number;
        } = {},
    ): void {
        // world "Use" state is tracked in ClientState, not inventory UI selection.
        let selectedSlot: number | null = null;
        let selectedItemId = -1;
        if (ClientState.isItemSelected === 1 && (ClientState.selectedItemId | 0) > 0) {
            selectedSlot = ClientState.selectedItemSlot | 0;
            selectedItemId = ClientState.selectedItemId | 0;
        } else {
            // Fallback for tap/mobile inventory selection path.
            const fallbackSlot = this.inventory?.getSelectedSlot?.() ?? null;
            if (fallbackSlot !== null) {
                const fallbackEntry = this.inventory.getSlot(fallbackSlot);
                if (fallbackEntry && fallbackEntry.itemId >= 0) {
                    selectedSlot = fallbackSlot | 0;
                    selectedItemId = fallbackEntry.itemId | 0;
                }
            }
        }
        if (selectedSlot === null || selectedItemId < 0) return;

        const tile = context.tile ?? this.menuTile ?? this.hoveredTile;
        const plane = (() => {
            if (tile && typeof tile.plane === "number") return tile.plane | 0;
            const idx = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
            if (typeof idx === "number") return this.playerEcs.getLevel(idx) | 0;
            return 0;
        })();

        let dispatched = false;
        switch (entry.targetType) {
            case MenuTargetType.NPC: {
                const serverId =
                    typeof context.npcServerId === "number" && (context.npcServerId | 0) > 0
                        ? context.npcServerId | 0
                        : this.findNpcServerId(entry.targetId | 0, {
                              mapX: context.mapX,
                              mapY: context.mapY,
                              tile,
                          });
                if (isServerConnected()) {
                    sendInventoryUseOn({
                        slot: selectedSlot,
                        itemId: selectedItemId | 0,
                        target: {
                            kind: "npc",
                            id: typeof serverId === "number" ? serverId | 0 : undefined,
                            tile: tile ? { x: tile.tileX | 0, y: tile.tileY | 0 } : undefined,
                            plane: plane | 0,
                        },
                    });
                }
                dispatched = true;
                break;
            }
            case MenuTargetType.PLAYER: {
                const sid = context.playerServerId;
                if (isServerConnected()) {
                    sendInventoryUseOn({
                        slot: selectedSlot,
                        itemId: selectedItemId | 0,
                        target: {
                            kind: "player",
                            id: typeof sid === "number" ? sid | 0 : undefined,
                            tile: tile ? { x: tile.tileX | 0, y: tile.tileY | 0 } : undefined,
                            plane: plane | 0,
                        },
                    });
                }
                dispatched = true;
                break;
            }
            case MenuTargetType.LOC: {
                if (isServerConnected() && typeof entry.targetId === "number") {
                    sendInventoryUseOn({
                        slot: selectedSlot,
                        itemId: selectedItemId | 0,
                        target: {
                            kind: "loc",
                            id: entry.targetId | 0,
                            tile: tile ? { x: tile.tileX | 0, y: tile.tileY | 0 } : undefined,
                            plane: plane | 0,
                        },
                    });
                }
                dispatched = true;
                break;
            }
            case MenuTargetType.OBJ: {
                if (isServerConnected() && typeof entry.targetId === "number") {
                    sendInventoryUseOn({
                        slot: selectedSlot,
                        itemId: selectedItemId | 0,
                        target: {
                            kind: "obj",
                            id: entry.targetId | 0,
                            tile: tile ? { x: tile.tileX | 0, y: tile.tileY | 0 } : undefined,
                            plane: plane | 0,
                        },
                    });
                }
                dispatched = true;
                break;
            }
            default:
                break;
        }

        // Mirror spell-cast flow: once an item-on-target is dispatched, clear selection and close the menu
        if (dispatched) {
            try {
                this.inventory?.setSelectedSlot?.(null);
            } catch {}
            ClientState.clearItemSelection();
            this.clearSelectedSpell();
            this.closeMenu();
        }
    }

    useSelectedItemOnInventory(targetSlot: number): void {
        const selected = this.inventory?.getSelectedSlot?.() ?? null;
        if (selected === null) return;
        const src = this.inventory.getSlot(selected);
        const dst = this.inventory.getSlot(targetSlot | 0);
        if (!src || src.itemId < 0 || !dst || dst.itemId < 0) return;
        if (isServerConnected()) {
            sendInventoryUseOn({
                slot: selected,
                itemId: src.itemId | 0,
                target: { kind: "inv", slot: targetSlot | 0, itemId: dst.itemId | 0 },
            });
        } else {
            // Offline fallback: mirror OSRS behavior with a chat message
            try {
                const canvas = this.renderer?.canvas as HTMLCanvasElement | undefined;
                if (canvas) {
                    const ui: any = ((canvas as any).__ui = (canvas as any).__ui || {});
                    const msg = { type: "game", text: "Nothing interesting happens." } as any;
                    if (typeof ui.chatboxAdd === "function") ui.chatboxAdd(msg);
                    else {
                        ui.__pendingChat = Array.isArray(ui.__pendingChat) ? ui.__pendingChat : [];
                        ui.__pendingChat.push(msg);
                    }
                }
            } catch {}
        }
        // Clear selection immediately like OSRS (client-only)
        this.inventory?.setSelectedSlot?.(null);
        this.closeMenu();
    }

    getGroundItemsAt(tileX: number, tileY: number, level: number): ClientGroundItemStack[] {
        return this.groundItems.getStacksAt(tileX | 0, tileY | 0, level | 0);
    }

    getLocalAccountType(): number {
        if (!this.varManager) return ACCOUNT_TYPE_MAIN;
        if (this.accountTypeVarbitAvailable === undefined) {
            const varbitDef = this.varManager.varbitLoader.load(VARBIT_ACCOUNT_TYPE);
            this.accountTypeVarbitAvailable =
                !!varbitDef &&
                Number.isFinite(varbitDef.baseVar) &&
                Number.isFinite(varbitDef.startBit) &&
                Number.isFinite(varbitDef.endBit);
        }
        if (!this.accountTypeVarbitAvailable) {
            return ACCOUNT_TYPE_MAIN;
        }
        const value = this.varManager.getVarbit(VARBIT_ACCOUNT_TYPE);
        if (!Number.isFinite(value)) return ACCOUNT_TYPE_MAIN;
        return Math.max(0, value | 0);
    }

    takeGroundItem(stack: ClientGroundItemStack, quantity?: number): void {
        if (!isServerConnected()) return;
        sendGroundItemAction({
            stackId: stack.id | 0,
            itemId: stack.itemId | 0,
            tile: { ...stack.tile },
            quantity: quantity ?? stack.quantity,
            option: "take",
        });
        this.closeMenu();
    }

    /** A ground item's own option other than Take (giant bones' Bury), sent by name and number. */
    groundItemOption(stack: ClientGroundItemStack, option: string, opNum: number): void {
        if (isServerConnected()) {
            sendGroundItemAction({
                stackId: stack.id | 0,
                itemId: stack.itemId | 0,
                tile: { ...stack.tile },
                option,
                opNum,
            });
        }
        this.closeMenu();
    }

    examineGroundItem(stack: ClientGroundItemStack): void {
        if (isServerConnected()) {
            sendGroundItemAction({
                stackId: stack.id | 0,
                itemId: stack.itemId | 0,
                tile: { ...stack.tile },
                option: "examine",
            });
        }
        this.closeMenu();
    }

    interactNpc(options: {
        npcServerId?: number;
        npcTypeId?: number;
        option: string;
        actionIndex?: number;
        opNum?: number;
        modifierFlags?: number;
        mapX?: number;
        mapY?: number;
        tile?: { tileX: number; tileY: number };
    }): void {
        const { option } = options;

        const tile = options.tile ?? this.menuTile ?? this.hoveredTile;

        try {
            // Prefer npcServerId if provided (new path), otherwise fall back to npcTypeId lookup
            let serverId: number | undefined;
            let npcTypeId: number | undefined;
            if (typeof options.npcServerId === "number" && options.npcServerId > 0) {
                serverId = options.npcServerId | 0;
                // Look up npcTypeId from ECS for fallback dialogue
                const ecsId = this.npcEcs.getEcsIdForServer(serverId);
                if (ecsId !== undefined) {
                    npcTypeId = baseNpcTypeId(this.npcEcs.getNpcTypeId(ecsId) | 0);
                }
            } else if (typeof options.npcTypeId === "number" && options.npcTypeId >= 0) {
                npcTypeId = options.npcTypeId | 0;
                serverId = this.findNpcServerId(npcTypeId, {
                    mapX: options.mapX,
                    mapY: options.mapY,
                    tile,
                });
            }

            const connected = isServerConnected();

            if (serverId !== undefined && connected) {
                const opNum = this.resolveNpcActionOpNum(
                    npcTypeId,
                    option,
                    options.actionIndex,
                    options.opNum,
                );
                if (opNum === undefined) return;
                sendNpcOption(serverId, opNum, options.modifierFlags ?? 0);
                return;
            }
        } catch (err) {
            console.warn?.("[OsrsClient] failed to send npc interact", err);
        }

        if (!isServerConnected() && tile) {
            try {
                this.routePlayerTo(tile.tileX | 0, tile.tileY | 0, !!this.runMode);
            } catch {}
        }
    }

    // URL/search params are not supported

    /** Resolve the selected world's appearance alongside the cache download. */
    prepareLoginScreen(): Promise<void> {
        setServerUrl(
            `${this.loginState.serverSecure ? "wss" : "ws"}://${this.loginState.serverAddress}`,
            this.loginState.serverTransport === "webrtc" &&
                this.loginState.serverSignalUrl &&
                this.loginState.serverWorldId
                ? {
                      signalUrl: this.loginState.serverSignalUrl,
                      worldId: this.loginState.serverWorldId,
                      iceServers: this.loginState.serverIceServers,
                  }
                : null,
        );
        void this.loginState.refreshServerName();
        this.loginState.worldListPending = true;
        return this.loginRenderer.refreshClientBackground((profile, requested) => {
            // Only the deployment's own world may hide the list; a world chosen from it may not.
            const hideWorldList = requested && this.loginState.isDeploymentServer();
            if (this.loginState.hideWorldList !== hideWorldList) {
                this.loginState.hideWorldList = hideWorldList;
                if (hideWorldList) {
                    this.loginState.serverListOpen = this.loginState.worldSelectOpen = false;
                    this.loginState.serverSwitchConfirm = null;
                    this.worldSwitcher.close();
                }
                this.updateWorldListButtons();
            }
            this.runeLite.pluginManager.setWorldProfile(profile);
        }).finally(() => {
            // Another world was chosen meanwhile: that one has yet to answer.
            if (this.loginRenderer.loginAppearancePending) return;
            this.loginState.worldListPending = false;
            this.worldSwitcher.listKnown();
        });
    }

    init(): void {
        // Initialize default controlled player if not set by server
        if (this.controlledPlayerServerId === -1) {
            this.controlledPlayerServerId = 0; // Default server ID
            this.playerEcs.allocatePlayer(this.controlledPlayerServerId);
            try {
                const idx = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
                if (idx !== undefined) {
                    // Default local run mode on for smoother testing
                    (this.playerEcs as any).running[idx] = 1;
                }
            } catch {}
        }
    }

    // ========== Login Screen Methods ==========

    /** Sends the login: the remembered token after Play, else the typed username and password. */
    sendLoginRequest(): void {
        const state = this.loginState;
        if (state.assetProgress !== undefined) return;
        const waiting = waitForAssets(percent => state.assetProgress = percent, interfacePreload());
        if (!waiting) return this.sendPreparedLogin();
        void waiting.then(() => {
            state.assetProgress = undefined;
            if (this.gameState === GameState.CONNECTING) this.sendPreparedLogin();
        }, () => {
            state.assetProgress = undefined;
            if (this.gameState !== GameState.CONNECTING) return;
            this.updateGameState(GameState.LOGIN_SCREEN);
            state.setResponse("", "Could not load world assets.", "Please try logging in again.", "");
        });
    }

    private sendPreparedLogin(): void {
        const revision = this.loadedCache?.info?.revision ?? 0;
        const remembered = this.loginState.loginWithToken
            ? this.loginState.getRememberedLogin()
            : undefined;
        if (remembered) {
            sendLogin(remembered.username, remembered.token, revision, LOGIN_FLAG_TOKEN);
            return;
        }
        this.loginState.loginWithToken = false;
        this.loginState.savePersistedLoginState();
        sendLogin(
            this.loginState.username.trim(),
            this.loginState.password,
            revision,
            this.loginState.rememberUsername ? LOGIN_FLAG_REMEMBER : LOGIN_FLAG_SESSION,
        );
    }

    /** Enter on the login screen: Play for the remembered account, else Login on the form. */
    submitLoginFromKeyboard(): void {
        if (this.loginState.extension) { this.loginState.extension.submit(); return; }
        if (this.gameState === GameState.CONNECTING) return;
        if (this.loginState.loginIndex === LoginIndex.WELCOME_DISPLAY_NAME) {
            if (this.processLoginAction(LoginActions.PLAY) === "connect") this.sendLoginRequest();
            return;
        }
        if (this.loginState.canAttemptLogin()) {
            this.loginState.loginWithToken = false;
            this.loginState.virtualKeyboardVisible = false;
            this.updateGameState(GameState.CONNECTING);
            this.sendLoginRequest();
        } else {
            this.loginState.showCredentialValidationError();
            this.handleLoginKeyInput("Enter", "");
        }
    }

    /**
     * Keeps the remembered-login token the server sent with an accepted login, or forgets this
     * server's remembered account after a login without "Remember username". A password login
     * replaces (and revokes) whatever this browser remembered before. A reconnect only renews its
     * own entry: another tab may have remembered a different account since. `loginFlags` are the
     * login's LOGIN_FLAG_*; a LOGIN_FLAG_SESSION token is never kept here.
     *
     * The varps go first, for a reconnect too: the server only sends the ones that aren't 0, and it
     * sends them after the handshake that follows this. onLoginSuccess would be too late.
     */
    onLoginAccepted(loginToken: string | undefined, displayName: string | undefined, loginFlags: number): void {
        // The varps that go are not the next character's.
        if (!(loginFlags & LOGIN_FLAG_RECONNECT)) this.runeLite?.account.leave();
        this.varManager.resetVarps();
        this.runeLite?.syncVarps();
        clearCustomInterfaces();
        this.pendingInterfaceOpens?.clear();
        this.pendingInterfaceUpdates = new PendingInterfaceUpdates();
        const state = this.loginState;
        state.password = "";
        const previous = state.getRememberedLogin();
        if (loginFlags & LOGIN_FLAG_SESSION) loginToken = undefined;
        if (loginFlags & LOGIN_FLAG_RECONNECT) {
            const username = displayName || state.username.trim();
            if (loginToken && previous?.username.toLowerCase() === username.toLowerCase()) {
                state.rememberLogin(username, loginToken);
            }
            return;
        }
        if (previous && !state.loginWithToken) forgetRememberedLogin(previous.username, previous.token);
        if (loginToken) {
            state.rememberLogin(displayName || state.username.trim(), loginToken);
        } else if (!state.loginWithToken) {
            state.forgetRememberedLogin();
        }
        state.clearLegacyRememberedPassword();
    }

    /**
     * Asks the server to put this character in the world. Plugins know it from here on: the server
     * sends variables of it before the handshake that names it.
     */
    enterWorld(name: string): void {
        this.runeLite?.account.login(name);
        sendHandshake(name);
    }

    /** The handshake: which character this is, and the kind of world. */
    onCharacterNamed(name: string | undefined, membersWorld: boolean | undefined): void {
        const isMembersWorld = membersWorld !== false;
        if (isMembersWorld !== this.isMembersWorld) {
            this.isMembersWorld = isMembersWorld;
            // Item names/options are baked at load; re-decode with the new world type.
            PostProcessedObjTypeLoader.membersWorld = isMembersWorld;
            this.objTypeLoader?.clearCache?.();
        }
        if (name) this.runeLite.account.login(name);
        // After the account: a plugin the world requires reads its settings as it starts.
        this.runeLite.pluginManager.setWorldActive(true);
        // Store the local player name for CS2 scripts (CHAT_PLAYERNAME)
        if (name) {
            this.localPlayerName = name;
            // Set varbit 8119 (has_displayname_transmitter) to 1 so chat scripts know we have a name
            this.varManager.setVarbit(8119, 1);
        }
    }

    /**
     * Update the game state and handle transitions.
     * Handles game state transitions with cleanup/setup logic.
     *
     * Uses the centralized GameStateMachine for atomic transitions.
     */
    updateGameState(newState: GameState): void {
        const oldState = this.gameState;
        if (oldState === newState) return;

        if (shouldFadeOutLoginMusicForTransition(oldState, newState)) {
            this.cancelPendingLoginMusicStart();
            try {
                // leaving the login/title flow clears title music via clearSongs(0, 100).
                this.musicSystem?.stopMusic(0, 100);
            } catch {}
        }

        // Cleanup old state
        if (oldState === GameState.LOGGED_IN && newState !== GameState.LOADING_GAME) {
            // Reset world state when leaving logged-in state (partial - keep chat/vars for reconnect)
            // Exception: LOADING_GAME transitions keep world intact
            this.resetWorld(false);
        }

        // Setup new state
        if (newState === GameState.LOGIN_SCREEN) {
            this.runeLite?.pluginManager.setWorldActive(false);
            this.loginState.showRememberedLogin();
            this.loginState.networkState = 0;
            // Reset loading tracker on return to login
            this.loadingTracker.reset();
            // Full reset when returning to login screen (clears chat, vars, transmit cycles)
            this.resetWorld(true);
            // Flush buffered keystrokes so in-game typing does not leak into login fields
            try {
                this.inputManager.flushInput();
            } catch {}
        }

        if (newState === GameState.CONNECTING) {
            ClientState.scenePositionReady = false;
            // As the game's login. One a plugin turned on at the login screen has no place to look at.
            this.freeCamera?.setActive(false);
            this.loginState.setResponse("", "Connecting to server...", "", "");

            // Set up loading requirements BEFORE server responds
            // This prevents race condition where handshake arrives before onLoginSuccess
            this.loadingTracker.setRequirements([
                LoadingRequirement.HANDSHAKE_COMPLETE,
                LoadingRequirement.MAP_DATA_LOADED,
            ]);
        }

        // Do the state machine transition FIRST
        // This ensures this.gameState returns the new state when callbacks fire
        this.stateMachine.transition(newState, true);

        if (newState === GameState.LOGIN_SCREEN) {
            if (!this.loginState.titleMusicDisabled) this.scheduleLoginMusicStart(100);
        }

        // AFTER transition: set up callbacks that depend on the new state
        if (newState === GameState.LOADING_GAME) {
            this.loadingTracker.setOnComplete(() => {
                if (this.gameState !== GameState.LOADING_GAME) return;
                this.updateGameState(GameState.LOGGED_IN);
                this.startSparsePrefetchWhenSceneReady();
            });
        }
    }

    private startSparsePrefetchWhenSceneReady(): void {
        const waitForIdle = () => {
            if (this.gameState !== GameState.LOGGED_IN) return;
            if (!this.renderer.mapManager.isSceneReady(this.renderer.stats.frameCount)) {
                setTimeout(waitForIdle, 100);
                return;
            }
            startSparsePrefetch(this.loadedCache);
        };
        setTimeout(waitForIdle, 0);
    }

    private cancelPendingLoginMusicStart(): void {
        if (this.loginMusicStartTimer) {
            clearTimeout(this.loginMusicStartTimer);
            this.loginMusicStartTimer = undefined;
        }
    }

    private scheduleLoginMusicStart(delayMs: number): void {
        this.cancelPendingLoginMusicStart();
        this.loginMusicStartTimer = setTimeout(
            () => {
                this.loginMusicStartTimer = undefined;
                if (
                    !this.musicSystem ||
                    !shouldStartScheduledLoginMusic(
                        this.gameState,
                        this.loginState.titleMusicDisabled,
                        this.musicSystem.playingJingle,
                    )
                ) {
                    return;
                }
                this.musicSystem.playLoginMusic().catch(() => {});
            },
            Math.max(0, delayMs | 0),
        );
    }

    /**
     * Handle login error from server.
     * Maps error codes to loginIndex values.
     * Matches OSRS HealthBar.getLoginError() messages.
     */
    handleLoginError(errorCode: number): void {
        console.log(`[OsrsClient] handleLoginError(${errorCode})`);
        const usedToken = this.loginState.loginWithToken;
        this.loginState.loginWithToken = false;
        if (usedToken && errorCode === LoginErrorCode.INVALID_CREDENTIALS) {
            // The remembered login expired or was signed out: ask for the password instead.
            // Another tab may have remembered a different account since.
            const username = this.loginState.username.trim().toLowerCase();
            if (this.loginState.getRememberedLogin()?.username.toLowerCase() === username) {
                this.loginState.forgetRememberedLogin();
            }
            this.loginState.promptCredentials(true);
            this.loginState.setResponse("", "Your saved login has expired.", "Please enter your password.", "");
            this.updateGameState(GameState.LOGIN_SCREEN);
            return;
        }
        if (errorCode === LoginErrorCode.INVALID_CREDENTIALS && getSessionLoginFlags() & LOGIN_FLAG_RECONNECT) {
            this.loginState.promptCredentials(true);
            this.loginState.setResponse("", "Your session has ended.", "Please enter your password.", "");
            this.updateGameState(GameState.LOGIN_SCREEN);
            return;
        }
        switch (errorCode) {
            case LoginErrorCode.INVALID_CREDENTIALS:
                this.loginState.loginIndex = LoginIndex.INVALID_CREDENTIALS;
                this.loginState.setResponse("", "Incorrect username or password.", "", "");
                break;

            case LoginErrorCode.ALREADY_LOGGED_IN:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Your account is already logged in.",
                    "Please try again in 60 seconds.",
                    "",
                );
                break;

            case LoginErrorCode.CLIENT_OUTDATED:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "RuneScape has been updated!",
                    "Please reload this page.",
                    "",
                );
                break;

            case LoginErrorCode.WORLD_FULL:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "This world is full.",
                    "Please use a different world.",
                    "",
                );
                break;

            case LoginErrorCode.LOGIN_SERVER_BUSY:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse("", "Unable to connect.", "Login server offline.", "");
                break;

            case LoginErrorCode.TOO_MANY_ATTEMPTS:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Login limit exceeded.",
                    "Too many connections from your address.",
                    "",
                );
                break;

            case LoginErrorCode.TOO_MANY_INCORRECT:
                // Live's first line for 16. Its other two send players to the Jagex Launcher, so
                // these are live's second and third lines for 14, "The server is being updated."
                // (RuneLite's injected client 1.13.4; this client's 14 has older text).
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Too many login attempts.",
                    "Please wait a few minutes",
                    "before trying again.",
                );
                break;

            case LoginErrorCode.MEMBERS_WORLD:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "You need a members account to login to this world.",
                    "Please subscribe, or use a different world.",
                    "",
                );
                break;

            case LoginErrorCode.LOGIN_FAILED:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Could not complete login.",
                    "Please try using a different world.",
                    "",
                );
                break;

            case LoginErrorCode.SERVER_UPDATE_PROGRESS:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "The server is being updated.",
                    "Please wait 1 minute and try again.",
                    "",
                );
                break;

            case LoginErrorCode.NO_REPLY:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "No reply from loginserver.",
                    "Please wait 1 minute and try again.",
                    "",
                );
                break;

            case LoginErrorCode.PROFILE_ERROR:
                // Live's 24 is an error loading the profile. This server sends it for a character
                // whose unsaved progress staff still have to restore (docs/player-saves.md).
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Your character is being restored.",
                    "Please contact staff.",
                    "",
                );
                break;

            case LoginErrorCode.UNEXPECTED_RESPONSE:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Unexpected loginserver response.",
                    "Please try using a different world.",
                    "",
                );
                break;

            case LoginErrorCode.ADDRESS_BLOCKED:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "This computer's address has been blocked",
                    "as it was used to break our rules.",
                    "",
                );
                break;

            case LoginErrorCode.SERVICE_UNAVAILABLE:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse("", "Service unavailable.", "", "");
                break;

            case LoginErrorCode.AUTHENTICATOR_REQUIRED:
                this.loginState.loginIndex = LoginIndex.AUTHENTICATOR;
                this.loginState.setResponse(
                    "",
                    "Enter the 6-digit code generated by your",
                    "authenticator app.",
                    "",
                );
                break;

            case LoginErrorCode.AUTHENTICATOR_WRONG:
                this.loginState.loginIndex = LoginIndex.AUTHENTICATOR;
                this.loginState.setResponse(
                    "",
                    "The code you entered was incorrect.",
                    "Please try again.",
                    "",
                );
                break;

            case LoginErrorCode.ACCOUNT_DISABLED:
                this.loginState.loginIndex = LoginIndex.BANNED;
                this.loginState.banType = 0;
                break;

            case LoginErrorCode.ACCOUNT_LOCKED:
                this.loginState.loginIndex = LoginIndex.BANNED;
                this.loginState.banType = 1;
                break;

            case LoginErrorCode.DOB_REQUIRED:
                this.loginState.loginIndex = LoginIndex.DATE_OF_BIRTH;
                this.loginState.setResponse(
                    "",
                    "Please enter your date of birth (DD/MM/YYYY)",
                    "",
                    "",
                );
                break;

            case LoginErrorCode.USE_LAUNCHER:
            case LoginErrorCode.GENERAL_ERROR:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse("", "Failed to login.", "Please try again.", "");
                break;

            default:
                this.loginState.loginIndex = LoginIndex.TRY_AGAIN;
                this.loginState.setResponse(
                    "",
                    "Unexpected server response.",
                    "Please try using a different world.",
                    "",
                );
                break;
        }

        this.updateGameState(GameState.LOGIN_SCREEN);
    }

    /**
     * Check if we're on the login screen (not logged in).
     * Includes LOADING state since we show the loading bar on the title screen.
     */
    isOnLoginScreen(): boolean {
        return (
            this.gameState === GameState.LOADING ||
            this.gameState === GameState.LOGIN_SCREEN ||
            this.gameState === GameState.CONNECTING ||
            this.gameState === GameState.SPECIAL_LOGIN
        );
    }

    /**
     * Check if we're logged in and playing.
     * LOADING_GAME (25) counts as logged in - the game world renders with loading message overlay.
     */
    isLoggedIn(): boolean {
        return (
            this.gameState === GameState.LOADING_GAME ||
            this.gameState === GameState.LOGGED_IN ||
            this.gameState === GameState.RECONNECTING ||
            this.gameState === GameState.PLEASE_WAIT
        );
    }

    /** The free camera's keys type nothing, while the player looks through it. */
    private bindFreeCameraKeys(): void {
        this.inputManager.isTypingOff = () => this.freeCamera.active && this.followPlayerCamera && this.isLoggedIn();
    }

    /** Adds a client-side system message to the in-game chatbox. */
    addGameMessage(message: string): void {
        chatHistory.addMessage("game", message);
    }

    /**
     * Handle login screen keyboard input.
     * Returns true if the input was handled by the login screen.
     */
    handleLoginKeyInput(key: string, char: string): boolean {
        if (!this.isOnLoginScreen()) return false;

        const handled = this.loginRenderer.handleKeyInput(this.loginState, key, char);
        if (handled && !this.loginState.extension && this.loginState.loginIndex === LoginIndex.LOGIN_FORM) {
            this.loginState.savePersistedLoginState();
        }
        return handled;
    }

    /**
     * Handle login screen mouse click.
     * Returns the action to perform or undefined.
     */
    handleLoginMouseClick(
        x: number,
        y: number,
        button: number,
    ): "new_user" | "existing_user" | "login" | "cancel" | "connect" | undefined {
        if (!this.isOnLoginScreen()) return undefined;

        const action = this.loginRenderer.handleMouseClick(
            this.loginState,
            x,
            y,
            button,
            this.gameState,
        );

        if (!action) return undefined;

        return this.processLoginAction(action);
    }

    /**
     * Process a login action from the renderer.
     * Handles state changes and returns action string.
     */
    private processLoginAction(
        action: LoginAction,
    ): "new_user" | "existing_user" | "login" | "cancel" | "connect" | undefined {
        switch (action.type) {
            case "new_user":
            case "existing_user":
                // There's no sign-up: logging in with a name nobody has yet makes the account.
                if (action.type === "new_user") this.loginState.promptNewAccount();
                else this.loginState.promptCredentials();
                if (isMobileMode) {
                    this.loginState.onMobile = true;
                    this.loginState.currentLoginField = this.loginState.username.length > 0 ? 1 : 0;
                    this.loginState.virtualKeyboardVisible = !this.loginState.canAttemptLogin();
                } else {
                    this.loginState.virtualKeyboardVisible = false;
                }
                return action.type;

            case "login":
                // Prevent double-clicking login while already connecting
                if (this.gameState === GameState.CONNECTING) {
                    return undefined;
                }
                // Validate credentials
                if (!this.loginState.canAttemptLogin()) {
                    this.loginState.showCredentialValidationError();
                    return undefined;
                }
                // Start connecting
                this.loginState.loginWithToken = false;
                this.loginState.virtualKeyboardVisible = false;
                this.updateGameState(GameState.CONNECTING);
                return "connect";

            case "play": {
                if (this.gameState === GameState.CONNECTING) {
                    return undefined;
                }
                const remembered = this.loginState.getRememberedLogin();
                if (!remembered) {
                    this.loginState.showRememberedLogin();
                    return undefined;
                }
                this.loginState.username = remembered.username;
                this.loginState.password = "";
                this.loginState.loginWithToken = true;
                this.loginState.virtualKeyboardVisible = false;
                this.updateGameState(GameState.CONNECTING);
                return "connect";
            }

            case "forget_remembered_login": {
                // "Sign out" on the remembered-account screen: the server drops the token too.
                const remembered = this.loginState.getRememberedLogin();
                if (remembered) {
                    forgetRememberedLogin(remembered.username, remembered.token);
                    this.loginState.username = remembered.username;
                }
                this.loginState.forgetRememberedLogin();
                this.loginState.displayName = "";
                this.loginState.loginIndex = LoginIndex.WELCOME;
                return undefined;
            }

            case "cancel":
                this.loginState.loginIndex = LoginIndex.WELCOME;
                this.loginState.password = "";
                this.loginState.virtualKeyboardVisible = false;
                return "cancel";

            case "try_again":
                if (this.loginState.getRememberedLogin()) {
                    this.loginState.loginIndex = LoginIndex.WELCOME;
                    this.loginState.showRememberedLogin();
                } else {
                    this.loginState.promptCredentials(true);
                }
                this.loginState.virtualKeyboardVisible = false;
                return undefined;

            case "forgot_password":
                this.loginState.loginIndex = LoginIndex.FORGOT_PASSWORD;
                this.loginState.setResponse(
                    "",
                    "Enter your email to recover your password.",
                    "",
                    "",
                );
                this.loginState.virtualKeyboardVisible = false;
                return undefined;

            case "back":
                this.loginState.loginIndex = LoginIndex.WELCOME;
                this.loginState.virtualKeyboardVisible = false;
                return undefined;

            case "continue":
                // Prevent double-clicking while already connecting
                if (this.gameState === GameState.CONNECTING) {
                    return undefined;
                }
                // Context-dependent continue
                if (this.loginState.loginIndex === LoginIndex.AUTHENTICATOR) {
                    this.loginState.virtualKeyboardVisible = false;
                    this.updateGameState(GameState.CONNECTING);
                    return "connect";
                }
                return undefined;

            case "toggle_remember":
                this.loginState.rememberUsername = !this.loginState.rememberUsername;
                this.loginState.savePersistedLoginState();
                return undefined;

            case "toggle_hide_username":
                this.loginState.isUsernameHidden = !this.loginState.isUsernameHidden;
                this.loginState.savePersistedLoginState();
                return undefined;

            case "toggle_trust":
                this.loginState.trustComputer = !this.loginState.trustComputer;
                return undefined;

            case "toggle_music":
                this.loginState.titleMusicDisabled = !this.loginState.titleMusicDisabled;
                this.loginState.saveTitleMusicSetting(); // Persist to localStorage
                if (this.musicSystem) {
                    if (this.loginState.titleMusicDisabled) {
                        this.cancelPendingLoginMusicStart();
                        this.musicSystem.stopMusic(0, 0);
                    } else {
                        this.musicSystem.setVolume(this._musicVolume * this.masterVolume);
                        if (isLoginMusicState(this.gameState) && !this.musicSystem.playingJingle) {
                            this.scheduleLoginMusicStart(0);
                        }
                    }
                }
                return undefined;

            case "open_server_list":
                if (this.loginState.hideWorldList) return undefined;
                this.loginState.serverListOpen = true;
                this.loginState.serverListPage = 0;
                this.loginState.serverSwitchConfirm = null;
                this.loginState.virtualKeyboardVisible = false;
                this.loginRenderer
                    .fetchServerList()
                    .then(() => this.loginRenderer.refreshServerList());
                return undefined;

            case "close_server_list":
                this.loginState.serverListOpen = false;
                this.loginState.hoveredServerIndex = -1;
                this.loginState.serverSwitchConfirm = null;
                return undefined;

            case "refresh_server_list":
                this.loginRenderer.refreshServerList();
                return undefined;

            case "select_server": {
                if (this.loginState.hideWorldList) return undefined;
                const server = this.loginRenderer.serverList[action.index];
                if (server) {
                    this.loginState.serverAddress = server.address;
                    this.loginState.serverName = server.name;
                    this.loginState.serverSecure = server.secure;
                    this.loginState.serverTransport = server.transport ?? "websocket";
                    this.loginState.serverSignalUrl = server.signalUrl;
                    this.loginState.serverWorldId = server.worldId;
                    this.loginState.serverIceServers = server.iceServers ?? [];
                    this.loginState.serverListOpen = false;
                    this.loginState.hoveredServerIndex = -1;
                    void this.prepareLoginScreen();
                    this.loginState.saveLastServer();
                    this.loginState.showRememberedLogin();
                }
                return undefined;
            }

            case "open_world_select":
                if (this.loginState.hideWorldList) return undefined;
                this.loginState.worldSelectOpen = true;
                this.loginState.virtualKeyboardVisible = false;
                return undefined;

            case "close_world_select":
                this.loginState.worldSelectOpen = false;
                this.loginState.virtualKeyboardVisible = false;
                return undefined;

            case "select_world":
                if (this.loginState.hideWorldList) return undefined;
                this.loginState.worldId = action.worldId;
                this.loginState.worldSelectOpen = false;
                this.loginState.virtualKeyboardVisible = false;
                return undefined;

            case "world_page_left":
                if (this.loginState.worldSelectPage > 0) {
                    this.loginState.worldSelectPage--;
                }
                return undefined;

            case "world_page_right":
                if (this.loginState.worldSelectPage < this.loginState.worldSelectPagesCount - 1) {
                    this.loginState.worldSelectPage++;
                }
                return undefined;

            case "world_sort":
                // Toggle sort direction if same column, otherwise switch column
                if (this.loginRenderer.worldSortOption === action.column) {
                    this.loginRenderer.worldSortDirection =
                        this.loginRenderer.worldSortDirection === 0 ? 1 : 0;
                } else {
                    this.loginRenderer.worldSortOption = action.column;
                    this.loginRenderer.worldSortDirection = 0;
                }
                return undefined;

            case "field_click":
                this.loginState.currentLoginField = action.field;
                if (isMobileMode) {
                    this.loginState.onMobile = true;
                    this.loginState.virtualKeyboardVisible = true;
                }
                return undefined;

            default:
                return undefined;
        }
    }

    /**
     * Attempt auto-login if a local page was opened with URL params (?username=X&password=Y).
     * Called after loading completes.
     */
    private tryAutoLogin(): void {
        try {
            if (!urlLogin) return;
            const { username, password } = urlLogin;
            urlLogin = undefined;

            // Keep URL-param auto-login on the active environment's default server.
            const serverAddress = getDefaultServerAddress();
            const changed = this.loginState.serverAddress !== serverAddress ||
                this.loginState.serverSecure !== getDefaultServerSecure() || this.loginState.serverTransport === "webrtc";
            this.loginState.serverAddress = serverAddress;
            this.loginState.serverName = getDefaultServerName();
            this.loginState.serverSecure = getDefaultServerSecure();
            this.loginState.serverTransport = "websocket";
            this.loginState.serverSignalUrl = undefined;
            this.loginState.serverWorldId = undefined;
            this.loginState.serverIceServers = [];

            if (changed) void this.prepareLoginScreen();

            // Set credentials and trigger login
            this.loginState.username = username;
            this.loginState.password = password;
            this.loginState.loginIndex = LoginIndex.LOGIN_FORM;
            if (!this.loginState.canAttemptLogin()) {
                this.loginState.showCredentialValidationError();
                return;
            }
            this.loginState.loginWithToken = false;
            this.updateGameState(GameState.CONNECTING);
            this.sendLoginRequest();
        } catch {}
    }

    /**
     * Called when login is successful.
     * Transitions through LOADING_GAME state (shows "Loading - please wait.")
     * before entering LOGGED_IN state.
     *
     * Loading requirements are set up when entering CONNECTING state to prevent
     * race conditions where handshake arrives before this method is called.
     */
    onLoginSuccess(): void {
        this.loginState.savePersistedLoginState();
        this.varManager.setVarcInt(VARC_CHATBOX_SELECTED_TAB, 0);

        // Restore uncapped desktop pacing if CS2 previously applied a mobile FPS cap.
        this.applyDisplayDefaults();

        // First show "Loading - please wait." (gameState 25)
        // The game world renders in the background while this message is shown
        this.updateGameState(GameState.LOADING_GAME);

        // Note: Requirements and onComplete callback are set up in updateGameState(CONNECTING)
        // The transition to LOGGED_IN will happen automatically when all requirements are met
    }

    /**
     * Called when login fails.
     */
    onLoginFailed(reason: string): void {
        this.loginState.loginWithToken = false;
        this.loginState.setResponse("", reason, "", "");
        this.loginState.loginIndex = LoginIndex.INVALID_CREDENTIALS;
        this.updateGameState(GameState.LOGIN_SCREEN);
    }

    private logoutUnsubscribe?: () => void;

    /**
     * Perform logout - called by CS2 LOGOUT opcode.
     * Sends logout request to server and waits for consent before completing.
     */
    performLogout(afterLogout?: () => void): void {
        console.log("[OsrsClient] Requesting logout from server...");

        // A refusal keeps listening: the server may approve later (a Fight Cave wave ending).
        this.logoutUnsubscribe?.();
        const unsubscribe = subscribeLogoutResponse((response) => {
            if (response.success) {
                unsubscribe();
                this.logoutUnsubscribe = undefined;
                console.log("[OsrsClient] Server approved logout, completing...");

                void uploadForumAvatar(this, getLastUrl()).catch((error) => console.warn("[avatar]", error));

                // Suppress reconnection after intentional logout
                suppressReconnection();

                // Clear widgets
                this.widgetManager?.clear();
                this.heldWidgetProperties.clear();
                this.forgetChatboxQuestion();

                // Reset login state
                this.loginState.reset();
                this.loginState.loginIndex = LoginIndex.WELCOME;

                // Reset login screen animation state for fresh start
                this.loginRenderer.resetAnimationState();

                // Transition to login screen
                this.updateGameState(GameState.LOGIN_SCREEN);
                afterLogout?.();

                console.log("[OsrsClient] Logout complete - returned to login screen");
            } else {
                // Server denied logout (e.g., in combat)
                const reason = response.reason || "You can't log out right now.";
                console.log(`[OsrsClient] Logout denied: ${reason}`);

                // Show denial message to player via game message (type 0)
                chatHistory.addMessage("game", reason);
                this.inputManager.noteIdleLogoutRefused();
            }
        });

        this.logoutUnsubscribe = unsubscribe;

        // Send logout request to server
        sendLogout();
    }

    /**
     * Tick the login screen animation.
     */
    tickLogin(): void {
        this.loginRenderer.tick();
    }

    startClientTickLoop(): void {
        if (this.clientTickLoopRunning) return;
        this.clientTickLoopRunning = true;
        const nowMs = clientNow();
        this.clientTickLastNowMs = nowMs;
        this.clientTickAccumulatedMs = 0;

        // Force one immediate tick to increment clientCycle before any widgets load.
        // This ensures rebuildchatbox's dedup check (varcint1112 vs clientclock) won't
        // false-match when chatbox_init and markChatTransmit happen within 20ms.
        this.runClientTicks(1);

        const step = () => {
            if (!this.clientTickLoopRunning) return;
            const now = clientNow();
            const elapsed = Math.max(0, now - (this.clientTickLastNowMs || now));
            this.clientTickLastNowMs = now;
            // Accumulate elapsed time but clamp to a bounded backlog. This keeps client-cycle
            // simulation progressing during background timer clamping (prevents long movement
            // catch-up), while avoiding huge bursts after long suspends/sleep.
            this.clientTickAccumulatedMs = Math.min(
                OsrsClient.MAX_CLIENT_TICK_BACKLOG_MS,
                this.clientTickAccumulatedMs + elapsed,
            );

            const ticksAvailable =
                Math.floor(this.clientTickAccumulatedMs / OsrsClient.CLIENT_TICK_MS) | 0;
            const ticksToRun = Math.max(
                0,
                Math.min(ticksAvailable, OsrsClient.MAX_CLIENT_TICKS_PER_SLICE),
            );
            if (ticksToRun > 0) {
                // Consume only the portion we're going to run this slice. Any remaining backlog
                // is handled gradually by the cap above (prevents long catch-up hitches).
                this.clientTickAccumulatedMs = Math.max(
                    0,
                    this.clientTickAccumulatedMs - ticksToRun * OsrsClient.CLIENT_TICK_MS,
                );
                const started = recorder ? performance.now() : 0;
                this.runClientTicks(ticksToRun);
                recorder?.noteTicks(ticksToRun, performance.now() - started);
            }

            // Use a small delay so we approximate 20ms cadence without busy looping. Browsers
            // will throttle timers in the background; elapsed-based catch-up handles that.
            this.clientTickTimer = setTimeout(step, 5);
        };

        this.clientTickTimer = setTimeout(step, 0);
    }

    stopClientTickLoop(): void {
        this.clientTickLoopRunning = false;
        this.continuousMovement?.reset();
        try {
            if (this.clientTickTimer) clearTimeout(this.clientTickTimer);
        } catch {}
        this.clientTickTimer = undefined;
        this.clientTickLastNowMs = 0;
        this.clientTickAccumulatedMs = 0;

        // Cleanup notification subscription
        try {
            this.unsubscribeNotifications?.();
        } catch {}
    }

    /**
     * The client cycle by the clock, with its fraction. Unlike getClientCycleFloat it keeps
     * going while cycles that are due wait for their timer, so what moves by it alone (a boat
     * and the camera following it) doesn't pause.
     */
    getFrameCycle(): number {
        const cycle = this.playerEcs.getClientCycle();
        if (!this.clientTickLoopRunning || this.clientTickLastNowMs <= 0) return cycle;
        const now = clientNow();
        // The tick loop drops any backlog beyond this, so the clock does too.
        const pendingMs = Math.min(
            OsrsClient.MAX_CLIENT_TICK_BACKLOG_MS,
            this.clientTickAccumulatedMs + Math.max(0, now - this.clientTickLastNowMs),
        );
        return cycle + pendingMs / OsrsClient.CLIENT_TICK_MS;
    }

    /** After every client cycle; set by a replay (replay), which plays its ticks by it. */
    onClientCycle?: () => void;

    runClientTicks(ticks: number): void {
        if (!(ticks > 0)) return;
        for (let t = 0; t < (ticks | 0); t++) {
            this.runeLite?.postClientTick();
            // Client.cycleCntr advances once per 20ms client tick.
            this.transmitCycles.cycleCntr++;

            // midi manager tasks advance on the 20ms client tick.
            try {
                this.musicSystem?.tick?.(1);
            } catch {}

            // Keep per-cycle ordering consistent with the legacy client loop.
            try {
                this.playerMovementSync?.updateInteractionRotations?.();
            } catch {}
            try {
                this.continuousMovement?.tick();
                this.playerEcs.updateClient(1);
            } catch {}
            // Before the frame sounds below: positional sounds are heard from here.
            this.updateSoundListener();
            try {
                this.playerAnimController?.tick?.(1);
            } catch {}
            try {
                this.npcEcs.updateClient(1);
            } catch {}
            try {
                this.worldMap.applyPendingWorldMapDrag();
                if (this.worldMap.cycle()) {
                    this.widgetManager?.invalidateAll?.();
                }
            } catch {}

            if (this.isLoggedIn()) {
                const messages = this.friendLoginUpdates.drain();
                if (friendLoginNoticesShown((id) => this.varManager.getVarbit(id))) {
                    for (const message of messages) chatHistory.addMessage(5, message, "", "");
                }
            }

            // Widget transmit handlers and timers are processed on the client tick,
            // not on the render frame. These queue CS2 events which are then processed below.
            try {
                this.processWidgetTransmits();
                this.transmitCycles.lastTransmitProcessCycle = this.transmitCycles.cycleCntr | 0;
            } catch {}
            try {
                this.processWidgetTimers();
            } catch {}
            try {
                this.processScriptEvents();
            } catch (err) {
                console.warn("Script event processing failed", err);
            }
            try {
                this.tileTriggers.tick();
            } catch (err) {
                console.warn("Tile highlight script failed", err);
            }
            try {
                this.customInterfaces.tick();
            } catch {}
            try {
                this.tryWriteVarcs();
            } catch {}
            // type-6 widget model animations are advanced using Client.graphicsCycle
            // during drawWidgets(); keep them on the 20ms tick so frame timing is correct.
            try {
                this.widgetManager.tickModelAnimations(1, this.seqTypeLoader);
            } catch {}
            this.runeLite?.postPostClientTick();
            this.onClientCycle?.();
        }
        // Input must reach the server while scene rendering is still loading or stalled.
        flushPackets();
    }

    /** The floor the minimap draws for a square; one that is not built yet is requested. */
    getMinimapFloor(mapX: number, mapY: number, level: number = 0): MinimapFloor | undefined {
        // The same bounds as the picture keys: instance allocations can lie beyond them.
        if (mapX < 0 || mapY < 0 || mapX > 0xff || mapY > 0xff) return undefined;
        const floor = this.minimapFloors.get(mapX, mapY, level);
        if (!floor) void this.renderer?.requestMinimapFloor(mapX, mapY, level);
        return floor;
    }

    /** The map-scene sprites, or undefined while the cache is still downloading them. */
    getMapSceneSprites(): IndexedSprite[] | undefined {
        if (this.mapSceneSprites) return this.mapSceneSprites;
        const now = performance.now();
        if (now < this.mapScenesRetryAt) return undefined;
        try {
            return (this.mapSceneSprites = this.loaderFactory?.getMapScenes());
        } catch {
            this.mapScenesRetryAt = now + 1000;
            return undefined;
        }
    }

    /**
     * For another map than the game's own: the squares it has on screen, nearest its middle first, and its pixels per tile.
     * They are made at that size and kept while on screen, as the world map's are. No squares once it closes.
     */
    showWorldMapSquares(squares: Array<{ mapX: number; mapY: number }>, pixelsPerTile?: number): void {
        this.worldMap.overlayZoom = pixelsPerTile;
        this.worldMap.retainWorldMapImageTiles(squares);
    }

    /** A map square's picture as the world map draws it; undefined while it is made. */
    getWorldMapSquare(mapX: number, mapY: number) {
        return this.worldMap.getWorldMapImageSource(mapX, mapY, 0, 0);
    }

    /** A floor's picture, for regions edited in the map editor on the world map. */
    getMinimapImageUrl(mapX: number, mapY: number, level: number = 0): string | undefined {
        // Instance allocations can lie beyond the cache's overworld bounds.
        // Each coordinate occupies one byte in the minimap image key.
        if (mapX < 0 || mapY < 0 || mapX > 0xff || mapY > 0xff) {
            return undefined;
        }
        const mapId = this.getMinimapImageKey(mapX, mapY, level);
        const url = this.minimapImageUrls.get(mapId);
        if (url) {
            this.minimapImageAccess.set(mapId, performance.now());
        } else {
            void this.renderer?.requestMinimapFloor(mapX, mapY, level);
        }
        return url;
    }

    setMinimapImageUrl(mapX: number, mapY: number, url: string | undefined, level: number = 0): void {
        const mapId = this.getMinimapImageKey(mapX, mapY, level);
        const old = this.minimapImageUrls.get(mapId);
        if (old) {
            this.releaseMinimapImageUrl(old);
            this.minimapImageUrls.delete(mapId);
            this.minimapImageAccess.delete(mapId);
        }
        if (!url) return;
        this.minimapImageUrls.set(mapId, url);
        this.minimapImageAccess.set(mapId, performance.now());
        this.pruneMinimapImageUrls();
    }

    clearMinimapImageUrls(): void {
        this.renderer?.clearMinimapSources();
        for (const url of this.minimapImageUrls.values()) {
            this.releaseMinimapImageUrl(url);
        }
        this.minimapImageUrls.clear();
        this.minimapFloors.clear();
        this.minimapImageAccess.clear();
    }

    private releaseMinimapImageUrl(url: string): void {
        const textureCache = (((this.renderer as any)?.getWidgetsGLCanvas?.() ?? this.renderer?.canvas) as any)?.__textureCache;
        if (textureCache && typeof textureCache.evictUrl === "function") {
            try {
                textureCache.evictUrl(url);
            } catch {}
        }
        URL.revokeObjectURL(url);
    }

    private pruneMinimapImageUrls(): void {
        const limit = this.getMinimapImageUrlLimit();
        if (this.minimapImageUrls.size <= limit) return;
        const ids = Array.from(this.minimapImageUrls.keys());
        ids.sort(
            (a, b) =>
                (this.minimapImageAccess.get(a) ?? -Infinity) -
                (this.minimapImageAccess.get(b) ?? -Infinity),
        );
        const toRemove = ids.slice(0, this.minimapImageUrls.size - limit);
        for (const id of toRemove) {
            const url = this.minimapImageUrls.get(id);
            if (url) {
                this.releaseMinimapImageUrl(url);
            }
            this.minimapImageUrls.delete(id);
            this.minimapImageAccess.delete(id);
        }
    }

    initCache(cache: LoadedCache): void {
        // Transition from DOWNLOADING to LOADING state
        if (this.gameState === GameState.DOWNLOADING) {
            this.updateGameState(GameState.LOADING);
        }

        this.loadedCache = cache;
        this.clientScripts.clear();

        const presence = cache.sparse ? new PresenceBitset(cache.sparse.presenceBits) : undefined;
        this.cacheSystem = CacheSystem.fromFiles(cache.info, cache.files, [], presence, cache.sparse?.dat2);

        // On-demand group fetching over HTTP Range requests (js5-style):
        // reads of not-yet-downloaded groups queue a fetch and retry later.
        this.js5 = undefined;
        this.js5Coordinator?.close();
        this.js5Coordinator = undefined;
        if (this.js5SweepTimer !== undefined) {
            clearInterval(this.js5SweepTimer);
            this.js5SweepTimer = undefined;
        }
        if (cache.sparse && presence) {
            const store = this.cacheSystem.getStore();
            if (store instanceof SparseMemoryStore) {
                const js5 = new Js5RangeClient(cache.sparse.dat2Url, store);
                // Static widgets may have painted before their models/sprites arrived. Their
                // offscreen layer otherwise stays cached with those assets missing.
                js5.onFetched(() => this.widgetManager?.invalidateAll());
                if (cache.sparse.fetchChannel && typeof BroadcastChannel !== "undefined") {
                    const coordinator = new BroadcastChannel(cache.sparse.fetchChannel);
                    coordinator.onmessage = ({ data }: MessageEvent<unknown>) => {
                        if (!isJs5CoordinatorMessage(data) || data.type !== "request") return;
                        // Local character/UI misses are urgent; map workers share the
                        // same queue but must not starve those visible assets.
                        void js5.requestGroup(data.indexId, data.archiveId, false).then(
                            () => coordinator.postMessage({
                                type: "complete",
                                indexId: data.indexId,
                                archiveId: data.archiveId,
                            }),
                            (error) => coordinator.postMessage({
                                type: "failed",
                                indexId: data.indexId,
                                archiveId: data.archiveId,
                                error: error instanceof Error ? error.message : String(error),
                            }),
                        );
                    };
                    this.js5Coordinator = coordinator;
                }
                const persistence = getSparsePersistence(cache);
                if (persistence) {
                    js5.readStored = (start, length) => persistence.read(start, length);
                    js5.onFetched((byteOffset, bytes) =>
                        persistence.queue(byteOffset, bytes.byteLength),
                    );
                    // Worker fetches land in the shared buffer without
                    // notifying us; sweep to persist them too.
                    this.js5SweepTimer = setInterval(() => persistence.sweep(presence), 5000);
                }
                js5.onRangeUnsupported = () => {
                    console.error(
                        "[js5] Server stopped honoring Range requests; assets can no longer stream in",
                    );
                };
                this.js5 = js5;
            }
        }

        // New dat2 chunks reach the render workers, which read the same (shared) memory.
        // Subscribed before initCache, so no chunk falls between its snapshot and this.
        this.unsubscribeDat2Chunks?.();
        this.unsubscribeDat2Chunks = cache.sparse?.dat2.onChunk((index, chunk) =>
            this.workerPool.addCacheChunk(index, chunk));

        // Initialize worker pool early - it needs cache files but not indices
        const paletteGamma = gammaFromScreenBrightness(loadScreenBrightness());
        this.workerPalette.seed(paletteGamma);
        void this.workerPool.setPaletteBrightness(paletteGamma).catch(() => {});
        this.workerPool.initCache(cache, []);

        this.initWorldMapController();
        this.npcInstances.clearLocal();
        this.clearMinimapImageUrls();
        this.clearWorldMapImages();
        this.setWorldMapState(WorldMapState.empty());

        // ========== Load Login/Title Screen Assets ==========
        // Authentic phased loading with incremental index loading
        // Each phase loads required idx files then processes them
        // The transition to LOGIN_SCREEN happens when runPhasedLoading completes.
        this.runPhasedLoading(cache);
    }

    /**
     * Authentic phased loading - progress updates based on actual operations completing.
     * Each phase: set progress, force render, wait for next frame.
     */
    private async runPhasedLoading(cache: LoadedCache): Promise<void> {
        const showPhase = async (percent: number, text: string) => {
            this.loginState.loadingPercent = percent;
            this.loginState.loadingText = text;
            try {
                this.renderer?.forceImmediateRender();
            } catch {}
            await new Promise<void>((r) => setTimeout(r, 1));
        };

        try {
            // Phase 1: Loading title background (network fetch)
            await showPhase(5, "Loading title...");
            try {
                await this.loginRenderer.loadTitleBackground(this.cacheSystem);
            } catch (e) {
                console.warn("[OsrsClient] Title background load failed:", e);
            }

            // Phase 2: Loading logo (network fetch)
            await showPhase(15, "Loading logo...");
            try {
                await this.loginRenderer.loadLogoImage();
            } catch {
                // Fallback to cache sprite if PNG fails
            }

            // Phase 3: Loading sprites (cache parse)
            await showPhase(25, "Loading sprites...");
            // The graphics defaults, decoded once: the login flames' colours, then the compass,
            // scrollbars and heading arrows below.
            let graphicsDefaults: GraphicsDefaults | undefined;
            try {
                graphicsDefaults = require("../rs/config/defaults/GraphicsDefaults").GraphicsDefaults.load(
                    cache.info,
                    this.cacheSystem,
                );
            } catch (e) {
                console.warn("[OsrsClient] Failed to load GraphicsDefaults:", e);
            }
            const spritesLoaded = this.loginRenderer.loadTitleSprites(this.cacheSystem, graphicsDefaults?.flamePalettes);
            if (!spritesLoaded) {
                console.warn("[OsrsClient] Title sprites failed to load");
            }

            // Phase 4: Loading fonts (cache parse)
            await showPhase(35, "Loading fonts...");
            const fontsLoaded = this.loginRenderer.loadFonts(this.cacheSystem);
            if (!fontsLoaded) {
                console.warn("[OsrsClient] Fonts failed to load");
            }

            // Phase 5: Loading config (creating type loaders)
            await showPhase(45, "Loading config...");
            // Initialize Huffman and loaders (indices already loaded)
            initPlayerSyncHuffman(this.cacheSystem);
            this.loaderFactory = getCacheLoaderFactory(cache.info, this.cacheSystem);
            this.mapSceneSprites = undefined;
            setClanMotifEnumLoader(this.loaderFactory.getEnumTypeLoader());

            this.textureLoader = new GearTextureLoader(this.loaderFactory.getTextureLoader());
            this.modelLoader = this.loaderFactory.getModelLoader();
            this.seqTypeLoader = withSeatedActions(this.loaderFactory.getSeqTypeLoader());
            this.seqFrameLoader = this.loaderFactory.getSeqFrameLoader();
            this.skeletalSeqLoader = this.loaderFactory.getSkeletalSeqLoader?.();
            this.worldEntityTypeLoader = this.loaderFactory.getWorldEntityTypeLoader?.();
            // Client graphics (loot beams) resolve before the cache's spot anims.
            this.spotAnimTypeLoader = withClientSpotAnims(this.loaderFactory.getSpotAnimTypeLoader());
            this.locTypeLoader = this.loaderFactory.getLocTypeLoader();
            this.objTypeLoader = this.loaderFactory.getObjTypeLoader();
            try {
                const configIndex = this.cacheSystem.getIndex(IndexType.DAT2.configs);
                const mapFunctionsArchiveId =
                    cache.info.game === "oldschool"
                        ? ConfigType.OSRS.mapFunctions
                        : ConfigType.RS2.mapFunctions;
                if (configIndex.archiveExists(mapFunctionsArchiveId)) {
                    this.mapElementTypeLoader = new ArchiveMapElementTypeLoader(
                        cache.info,
                        configIndex.getArchive(mapFunctionsArchiveId),
                    );
                } else {
                    this.mapElementTypeLoader = undefined;
                }
            } catch (error) {
                this.mapElementTypeLoader = undefined;
                console.log("[OsrsClient] Failed to load map element types", { error });
            }
            this.objModelLoader = new ObjModelLoader(
                this.objTypeLoader,
                this.modelLoader,
                this.textureLoader,
            );
            this.groundItems.setMetadataResolver((itemId) => {
                try {
                    const obj = this.objTypeLoader?.load?.(itemId | 0);
                    const name =
                        typeof obj?.name === "string" && obj.name.length > 0 ? obj.name : undefined;
                    const gePrice = Math.max(0, obj?.price ?? 0);
                    const haPrice = Math.max(0, Math.floor(gePrice * 0.6));
                    return {
                        name: name ?? `Item ${itemId | 0}`,
                        gePrice,
                        haPrice,
                        tradeable: obj?.isTradable === true,
                        cost: obj?.price ?? 0,
                        stackable: obj?.stackability === ObjStackability.ALWAYS,
                    };
                } catch {
                    return {
                        name: `Item ${itemId | 0}`,
                        gePrice: 0,
                        haPrice: 0,
                        tradeable: false,
                    };
                }
            });
            this.npcTypeLoader = this.loaderFactory.getNpcTypeLoader();
            this.basTypeLoader = this.loaderFactory.getBasTypeLoader();
            this.idkTypeLoader = this.loaderFactory.getIdkTypeLoader();

            // Phase 6: Loading sounds (audio systems)
            await showPhase(55, "Loading sounds...");
            this.soundEffectLoader = new SoundEffectLoader(
                cache.info,
                this.cacheSystem,
                audioDecoder,
                this.js5
                    ? (indexId, archiveId) => this.js5!.requestGroup(indexId, archiveId, true)
                    : undefined,
            );
            this.soundEffectSystem = this.soundEffectLoader.available()
                ? new SoundEffectSystem(this.soundEffectLoader)
                : undefined;
            this.runeLite?.bindSoundSources();
            this.musicSystem = new MusicSystem(this.cacheSystem);

            this._musicVolume = 1.0;
            this._sfxVolume = 1.0;
            this._ambientVolume = 1.0;
            this.masterVolume = 1.0;
            if (this.musicSystem) {
                const musicVol = this.loginState.titleMusicDisabled
                    ? 0
                    : this._musicVolume * this.masterVolume;
                this.musicSystem.setVolume(musicVol);
            }
            if (this.soundEffectSystem) {
                this.soundEffectSystem.setVolume(this._sfxVolume * this.masterVolume);
                this.soundEffectSystem.setAmbientVolume(this._ambientVolume * this.masterVolume);
            }

            // Phase 7: Loading variables
            await showPhase(65, "Loading variables...");
            this.inventory.clear();
            this.inventorySeededFromServer = false;
            this.npcInstances.applyNameOverrides();
            this.writeVarcs();
            this.varcPersistence.resetWriteTracking();
            this.varManager = new VarManager(
                this.loaderFactory.getVarBitTypeLoader(),
                this.loaderFactory.getVarcIntTypeLoader(),
            );
            this.runeLite?.bindVarSources();
            this.varcPersistence.initStorageKey(cache.info);
            this.varcPersistence.restoreFromBrowser();
            this.accountTypeVarbitAvailable = undefined;

            this.initCombatOptionsController();
            this.combatOptions.initVarDefaults();

            this.varManager.onVarpChange = (varpId, _oldValue, newValue) => {
                // Server-backed stockmarket fields are separate from cache pending-offer varps.
                if (varpId >= 7900 && varpId < 7900 + 8 * 7) markStockTransmit();
                if (this.cs2Vm?.isRunning()) {
                    this.cs2Vm.queueVarpChange(varpId);
                } else {
                    markVarTransmit(varpId);
                }
                this.applyAudioVarpChange(varpId, newValue);
                if (varpId === VARP_POPOUT_PANEL_SETTINGS) this.scheduleMobilePopoutLayout();
                // Toplevel 901 and inventory 6007 do not watch varp 4507, so a restored or
                // server-sent varbit 16111 would otherwise leave tap-to-drop stale.
                if (varpId === VARP_SETTINGS_MOBILE_4) this.scheduleMobileTapToDropRefresh();
                // 7583 flips 11518 without invoking 7581, so Tag never appears unless we reinstall.
                // Row 112 likewise only flips varbit 12342.
                if (varpId === VARP_NPC_HIGHLIGHT_SETTINGS || varpId === VARP_TILE_HIGHLIGHT_SETTINGS ||
                    varpId === VARP_DESKTOP_TILE_HIGHLIGHT_SETTINGS) {
                    this.scheduleMobileHotkeyFeatureRefresh();
                }
                this.renderer?.onVarpChange(varpId);
                if (!this._serverVarpSync && TRANSMIT_VARPS.has(varpId) && isServerConnected()) {
                    try {
                        sendVarpTransmit(varpId, newValue);
                    } catch {}
                }
                if (varpId === VARP_OPTION_RUN) {
                    const runOn = newValue !== 0;
                    if (this.runMode !== runOn) this.runMode = runOn;
                }
                if (varpId === VARP_OPTION_ATTACK_PRIORITY_PLAYER) {
                    ClientState.playerAttackOption = clamp(newValue | 0, 0, 4);
                } else if (varpId === VARP_OPTION_ATTACK_PRIORITY_NPC) {
                    ClientState.npcAttackOption = clamp(newValue | 0, 0, 3);
                }
                this.applyControlSettingVars();
                // Varbit changes arrive through their underlying varp, so re-read the
                // roof varbit on every varp update.
                try {
                    const varbitValue = this.varManager.getVarbit(VARBIT_ROOF_REMOVAL);
                    if (varbitValue !== undefined) {
                        this.setRoofsHidden(varbitValue === 1);
                    }
                } catch {}
                // Varbit 6719 (minimap_state) rides in the toplevel_temp varp, so
                // re-read it on every varp update: 2 and 5 hide the map, 3-5 the compass.
                try {
                    const minimapState = this.varManager.getVarbit(MINIMAP_STATE);
                    if (minimapState !== undefined) {
                        this.widgetManager?.setMinimapState(minimapState);
                    }
                } catch {}
                // Varbit 4070 is packed into varp 439: track its value so a
                // spellbook switch clears any spell selected in the old book.
                try {
                    const spellbook = this.varManager.getVarbit(VARBIT_ACTIVE_SPELLBOOK);
                    if (spellbook !== undefined) {
                        if (
                            this.lastActiveSpellbook !== undefined &&
                            spellbook !== this.lastActiveSpellbook
                        ) {
                            this.clearSelectedSpell();
                        }
                        this.lastActiveSpellbook = spellbook;
                    }
                } catch {}
            };
            // Initialize roof state from current varbit
            try {
                const initialRoofVarbit = this.varManager.getVarbit(VARBIT_ROOF_REMOVAL);
                if (initialRoofVarbit !== undefined) {
                    this.setRoofsHidden(initialRoofVarbit === 1);
                }
            } catch (err) {
                console.warn("[OsrsClient] Failed to init roof state", err);
            }
            ClientState.playerAttackOption = clamp(
                (this.varManager.getVarp(VARP_OPTION_ATTACK_PRIORITY_PLAYER) ?? 0) | 0,
                0,
                4,
            );
            ClientState.npcAttackOption = clamp(
                (this.varManager.getVarp(VARP_OPTION_ATTACK_PRIORITY_NPC) ?? 0) | 0,
                0,
                3,
            );
            this.varManager.onVarcIntChange = (varcId) => {
                if (this.varManager.isPersistentVarc(varcId)) {
                    this.markVarcsChanged();
                }
                if (this.cs2Vm?.isRunning()) {
                    this.cs2Vm.queueVarcChange(varcId);
                }
            };
            this.varManager.onVarcStringChange = (varcId) => {
                if (this.varManager.isPersistentVarc(varcId)) {
                    this.markVarcsChanged();
                }
                if (this.cs2Vm?.isRunning()) {
                    this.cs2Vm.queueVarcChange(varcId);
                }
            };

            // Phase 8: Loading maps
            await showPhase(75, "Loading maps...");
            const mapFileLoader = this.loaderFactory.getMapFileLoader();
            this.mapFileIndex = mapFileLoader.mapFileIndex;
            this.isNewTextureAnim = cache.info.game === "runescape" && cache.info.revision >= 681;
            this.setWorldMapState(WorldMapState.load(this.cacheSystem));
            this.worldMap.initArchiveRenderer();

            // Phase 9: Preparing interface
            await showPhase(90, "Preparing interface...");
            this.widgetManager = new WidgetManager(this.cacheSystem);
            // The cache scripts test this varc for exactly 1; it reads -1 until the toggle is first used.
            this.widgetManager.isMobileChatDisabled = () =>
                this.varManager.getVarcInt(VARC_OSM_CHATBOX_DISABLED) === 1;
            try {
                const initialMinimapState = this.varManager.getVarbit(MINIMAP_STATE);
                if (initialMinimapState !== undefined) {
                    this.widgetManager.setMinimapState(initialMinimapState);
                }
            } catch (err) {
                console.warn("[OsrsClient] Failed to init minimap state", err);
            }
            this.widgetManager.onGroupLoaded = (groupId) => {
                for (const held of this.heldWidgetProperties.take(groupId)) this.handleWidgetPayload?.(held);
            };
            // RuneLite's WidgetLoaded and dialogue chat sources read the widget manager, which did not
            // exist when RuneLite loaded in the constructor.
            this.runeLite?.bindWidgetSources();
            if (graphicsDefaults && graphicsDefaults.compass >= 0) {
                this.widgetManager.compassSpriteId = graphicsDefaults.compass;
            }
            if (graphicsDefaults && graphicsDefaults.scrollBars >= 0) {
                this.widgetManager.scrollbarSpriteArchiveId = graphicsDefaults.scrollBars;
            }
            // The helm's heading arrows. When the load above failed, the group may not have
            // streamed in yet (a fresh browser cache): wait for it, or the arrows would be missing
            // for the whole session.
            const cacheInfo = cache.info;
            const loadedDefaults = graphicsDefaults;
            headingIndicator.loadStatus = "loading";
            void retryOnMissingGroup(
                () =>
                    loadedDefaults ??
                    require("../rs/config/defaults/GraphicsDefaults").GraphicsDefaults.load(cacheInfo, this.cacheSystem),
            ).then((defaults) => {
                headingIndicator.loadStatus = defaults
                    ? `loaded ${JSON.stringify(defaults.headingIndicatorModels)} (${cacheInfo.game} ${cacheInfo.revision}, index 17 ${this.cacheSystem.indexExists(17) ? "present" : "missing"})`
                    : "gave up: the group never streamed in";
                if (defaults) headingIndicator.setModels(defaults.headingIndicatorModels);
            }).catch((e) => {
                headingIndicator.loadStatus = `error: ${e?.message ?? e}`;
                console.warn("[OsrsClient] Failed to load the heading indicator models:", e);
            });

            this.startClientTickLoop();
            this.renderer.initCache();
            this.hitsplatFlush.flushAll();
            this.initCacheDependent();

            // Phase 10: Loading overlays (hitsplat/health bar sprites and fonts)
            await showPhase(95, "Loading overlays...");
            this.renderer.initOverlays();

            // Complete - transition to login screen (which swaps in a remembered account)
            this.loginState.loadingText = "";
            this.loginState.loginIndex = LoginIndex.WELCOME;
            this.updateGameState(GameState.LOGIN_SCREEN);

            // Auto-login if credentials provided via URL params
            this.tryAutoLogin();
        } catch (err) {
            console.error("[OsrsClient] Phased loading failed:", err);
            this.loginState.loadingPercent = 100;
            this.loginState.loadingText = "";
            this.loginState.loginIndex = LoginIndex.WELCOME;
            this.updateGameState(GameState.LOGIN_SCREEN);
        }
    }

    /**
     * Positional sounds are heard from the local player (or the actor a spectator follows), or the
     * camera without one. Every renderer needs it, so it runs on the client tick (the WebGL frame
     * also calls it every frame).
     */
    updateSoundListener(): void {
        const soundSystem = this.soundEffectSystem;
        if (!soundSystem) return;
        try {
            // A spectator (cam_target) hears from the actor the camera follows. A free camera moves no ears.
            const cameraTarget = this.getSpectatedPosition();
            if (cameraTarget) {
                soundSystem.updateListenerPosition(cameraTarget.x, cameraTarget.y, cameraTarget.level * 128);
                return;
            }
            const index = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
            if (index !== undefined) {
                soundSystem.updateListenerPosition(
                    this.playerEcs.getX(index) | 0,
                    this.playerEcs.getY(index) | 0,
                    (this.playerEcs.getLevel(index) | 0) * 128,
                );
                return;
            }
        } catch {}
        // z is the listener plane (level * 128), not a world height
        soundSystem.updateListenerPosition(this.camera.getPosX() * 128, this.camera.getPosZ() * 128, 0);
    }

    handleSeqFrameSounds(seqType: SeqType, frame: number, context?: SequenceSoundContext): void {
        let effects: SeqSoundEffect[] | undefined = seqType.frameSounds?.get(frame);

        // Fallback: convert legacy soundEffects array (index = frame) to modern format
        // Older cache revisions store sounds as a packed array where index = frame number
        if (
            (!effects || effects.length === 0) &&
            seqType.soundEffects &&
            frame < seqType.soundEffects.length
        ) {
            const packed = seqType.soundEffects[frame];
            if (packed > 0) {
                // Legacy format: id = bits 8-23, loops = bits 4-6, location = bits 0-3
                const id = packed >> 8;
                const loops = (packed >> 4) & 7;
                const location = packed & 15;
                if (id > 0) {
                    effects = [{ id, loops, location }];
                }
            }
        }

        if (!effects || effects.length === 0) {
            return;
        }

        const ctx: SequenceSoundContext = {
            ...context,
            debugSeqId: (seqType as any)?.id ?? undefined,
            debugFrame: frame | 0,
        };
        this.soundEffectSystem?.handleSeqFrameSounds(effects, ctx);
    }

    private handleInventoryServerUpdate(update: InventoryServerUpdate): void {
        if (!update) return;
        this.inventorySeededFromServer = true;

        try {
            console.log("[inventory] server update", update);
        } catch {}

        if (update.kind === "snapshot") {
            const slots = Array.isArray(update.slots)
                ? update.slots.map((slot) => ({
                      slot: Math.max(0, Math.min(Inventory.SLOT_COUNT - 1, slot.slot | 0)),
                      itemId: slot.itemId | 0,
                      quantity: typeof slot.quantity === "number" ? slot.quantity | 0 : 0,
                  }))
                : [];

            // Inventory dragging is predicted locally. A server snapshot that matches
            // any queued prediction is an acknowledgement, not a new UI state. Keep
            // the newest local prediction on screen when several moves are in flight,
            // and avoid rerunning inv-transmit scripts for an identical echo.
            if (this.pendingInventoryMovePredictions.length > 0) {
                const incomingSignature = this.inventory.snapshotSignature(slots);
                const acknowledgedIndex = this.pendingInventoryMovePredictions.findIndex(
                    (prediction) => prediction.after === incomingSignature,
                );
                if (acknowledgedIndex >= 0) {
                    this.pendingInventoryMovePredictions.splice(0, acknowledgedIndex + 1);
                    return;
                }

                // A snapshot queued before the move packet can arrive after the local
                // prediction. Recognize that pre-move state and leave the prediction
                // visible while the server processes the already-sent move.
                if (
                    this.pendingInventoryMovePredictions.some(
                        (prediction) => prediction.before === incomingSignature,
                    )
                ) {
                    return;
                }

                if (this.inventory.matchesSnapshot(slots)) {
                    this.pendingInventoryMovePredictions.length = 0;
                    return;
                }

                // The server disagrees with every prediction. Drop the prediction
                // history and apply this authoritative correction normally.
                this.pendingInventoryMovePredictions.length = 0;
            }

            // Selection is client-only: preserve current selection iff item still exists
            const prevSel = this.inventory.getSelectedSlot();
            const keepSel =
                prevSel != null &&
                prevSel >= 0 &&
                prevSel < slots.length &&
                (slots[prevSel]?.itemId ?? -1) >= 0
                    ? prevSel
                    : null;
            this.inventory.setSnapshot(slots, { selectedSlot: keepSel });
        } else if (update.kind === "slot") {
            const slot = update.slot;
            if (slot) {
                const idx = Math.max(0, Math.min(Inventory.SLOT_COUNT - 1, slot.slot | 0));
                const itemId = slot.itemId | 0;
                const quantity = typeof slot.quantity === "number" ? slot.quantity | 0 : 0;
                if (
                    this.pendingInventoryMovePredictions.length > 0 &&
                    this.inventory.matchesSlot(idx, itemId, quantity)
                ) {
                    return;
                }
                if (this.pendingInventoryMovePredictions.length > 0) {
                    this.pendingInventoryMovePredictions.length = 0;
                }
                this.inventory.setSlot(idx, itemId, quantity);
            }
        }

        try {
            console.log("[inventory] snapshot post-update", this.inventory.getSlots());
        } catch {}

        // Mark inv cycle with specific inventory ID - handlers fire during processWidgetTransmits()
        // Inventory ID 93 is the player inventory in OSRS
        markInvTransmit(93);
        this.rebuildTradeInventoryWidget();
    }

    /**
     * Handle bank container updates from server.
     * Populates bank inventory (ID 95) so CS2 inv_getobj(bank, slot)/inv_getnum(bank, slot) work.
     *
     * Note: Bank CS2 scripts index slots 0..1409 (bankmain_build uses constant 1410).
     */
    private handleBankServerUpdate(update: BankServerUpdate): void {
        if (!update) return;

        try {
            console.log("[bank] server update", update.kind);
        } catch {}

        if (update.kind === "snapshot") {
            const slots = Array.isArray(update.slots)
                ? update.slots.map((slot: any) => ({
                      slot: Math.max(0, Math.min(1409, slot.slot | 0)),
                      itemId: slot.itemId | 0,
                      quantity: typeof slot.quantity === "number" ? slot.quantity | 0 : 0,
                  }))
                : [];
            this.bankInventory.setSnapshot(slots, { selectedSlot: null });

            try {
                if ((globalThis as any).__debugBank === true) {
                    const sample = slots.filter((s) => (s.itemId | 0) > 0).slice(0, 10);
                    console.log("[bank] snapshot applied", { slots: slots.length, sample });
                }
            } catch {}
        } else if (update.kind === "slot") {
            const slot = update.slot;
            if (slot) {
                const idx = Math.max(0, Math.min(1409, slot.slot | 0));
                this.bankInventory.setSlot(
                    idx,
                    slot.itemId | 0,
                    typeof slot.quantity === "number" ? slot.quantity | 0 : 0,
                );
            }
        }

        // Sent again after a stop-transmit: getItemContainer(BANK) answers for it again.
        this.serverSentInventoryIds.add(95);
        // Mark inv cycle for bank (95) - handlers fire during processWidgetTransmits()
        markInvTransmit(95);

        // Bank main item rendering is driven by onInvTransmit(bank) on group 12.
        // Trigger it immediately after applying the snapshot/slot update so the
        // main bank list rebuilds from the latest container state in the same turn.
        if (
            this.widgetManager.rootInterface === 12 ||
            this.widgetManager.getInterfaceParentContainerUid(12) !== undefined
        ) {
            this.triggerInvTransmitForGroup(12);
        }
    }

    /**
     * Handle collection log inventory updates from server.
     * Populates collection_transmit inventory (ID 620) so CS2 inv_total() queries work.
     */
    private handleCollectionLogServerUpdate(update: CollectionLogServerPayload): void {
        if (!update || update.kind !== "snapshot") return;

        try {
            console.log("[collection_log] server update", update.slots?.length ?? 0, "items");
        } catch {}

        // Clear existing items and populate with snapshot
        this.collectionInventory.clear();

        if (Array.isArray(update.slots)) {
            for (const slot of update.slots) {
                const idx = Math.max(0, Math.min(2047, slot.slot | 0));
                this.collectionInventory.setSlot(
                    idx,
                    slot.itemId | 0,
                    typeof slot.quantity === "number" ? slot.quantity | 0 : 1,
                );
            }
        }

        // Mark inv cycle for collection_transmit (620) - handlers fire during processWidgetTransmits()
        markInvTransmit(620);
    }

    private handleShopServerUpdate(state: ShopWindowState): void {
        if (!state) return;

        // Clear shop inventory when closed
        if (!state.open) {
            this.shopInventory.clear();
            return;
        }

        try {
            console.log("[shop] server update", state.stock?.length ?? 0, "items");
        } catch {}

        // The legacy shop wire uses 516, also the native looting-bag inventory.
        // A bag snapshot replaces this registry entry with its 28-slot container.
        // Rebind the shop's retained container before publishing stock/transmits.
        this.cs2Vm?.context?.inventories?.set(516, this.shopInventory);
        // A shop the server opens under its live inventory id (Farming Supplies: farmer_supplies, 894) is
        // drawn by the cache scripts from that id, whose enums say whether its stock is infinite (no counts).
        const inventoryId = typeof state.inventoryId === "number" && state.inventoryId > 0 ? state.inventoryId : 516;
        if (inventoryId !== 516) this.cs2Vm?.context?.inventories?.set(inventoryId, this.shopInventory);

        // Clear existing items and populate with shop stock
        this.shopInventory.clear();

        if (Array.isArray(state.stock)) {
            for (const entry of state.stock) {
                const slot = Math.max(0, Math.min(299, entry.slot | 0));
                const itemId = entry.itemId | 0;
                const quantity = typeof entry.quantity === "number" ? entry.quantity | 0 : 1;
                if (itemId > 0) {
                    this.shopInventory.setSlot(slot, itemId, quantity);
                }
            }
        }

        // Mark inv cycle for shop (516) - handlers fire during processWidgetTransmits()
        markInvTransmit(516);
        if (inventoryId !== 516) markInvTransmit(inventoryId);
    }

    /**
     * Populate the cache trade containers so the native trade widget's CS2
     * scripts render the server-authoritative offers.
     */
    private handleTradeServerUpdate(state: TradeWindowState): void {
        this.tradeState = state;

        const toSlots = (offers: NonNullable<TradeWindowState["self"]>["offers"] | undefined) =>
            (offers ?? []).map((entry) => ({
                slot: Math.max(0, Math.min(Inventory.SLOT_COUNT - 1, entry.slot | 0)),
                itemId: entry.itemId | 0,
                quantity: Math.max(0, entry.quantity | 0),
            }));

        if (state.open) {
            this.tradeOfferInventory.setSnapshot(toSlots(state.self?.offers), {
                selectedSlot: null,
            });
            this.tradeOtherOfferInventory.setSnapshot(toSlots(state.other?.offers), {
                selectedSlot: null,
            });
        } else {
            this.tradeOfferInventory.clear();
            this.tradeOtherOfferInventory.clear();
        }

        // The cache trade scripts use inventory 90 and INVOTHER operations
        // (90 + 32768) for the counterparty.
        markInvTransmit(90);
        markInvTransmit(90 + 32768);
        for (const groupId of [334, 335, 336]) {
            if (
                this.widgetManager &&
                (this.widgetManager.rootInterface === groupId ||
                    this.widgetManager.getInterfaceParentContainerUid(groupId) !== undefined)
            ) {
                this.triggerInvTransmitForGroup(groupId);
            }
        }
    }

    private rebuildTradeInventoryWidget(): void {
        if (
            !this.tradeState?.open ||
            this.tradeState.stage !== "offer" ||
            !this.cs2Vm ||
            !this.widgetManager ||
            this.widgetManager.getInterfaceParentContainerUid(336) === undefined
        ) {
            return;
        }

        const script = this.cs2Vm.context.loadScript(3619);
        if (!script) return;
        const previousActiveWidget = this.cs2Vm.activeWidget;
        const previousDotWidget = this.cs2Vm.dotWidget;
        this.cs2Vm.activeWidget = null;
        this.cs2Vm.dotWidget = null;
        try {
            this.cs2Vm.run(script, [336 << 16, this.inventory.capacity], []);
        } catch (err) {
            console.warn("[trade] failed to rebuild trade inventory", err);
        } finally {
            this.cs2Vm.activeWidget = previousActiveWidget;
            this.cs2Vm.dotWidget = previousDotWidget;
        }
    }

    /** Display an item's cache-defined Examine text in game chat. */
    examineWidgetItem(
        widget: { itemId?: number; itemQuantity?: number; fileId?: number } | null | undefined,
    ): boolean {
        // A worn-equipment slot (387, 84) keeps its ops on a static layer and draws the item in a
        // CC_CREATE child (script 546), so a static widget without an item examines its child's.
        const own = widget?.itemId ?? -1;
        const item = own >= 0 || widget?.fileId === -1
            ? widget
            : this.widgetManager?.getDynamicChildrenByParent(widget as any)
                .find((child) => (child.itemId ?? -1) >= 0);
        const itemId = item?.itemId ?? -1;
        if (!(itemId >= 0)) return false;
        try {
            const examine = itemExamineText(itemId, (id) => this.objTypeLoader?.load?.(id));
            if (!examine) {
                return false;
            }
            chatHistory.addMessage("game", examine);
            const varbit = (id: number) => this.varManager.getVarbit(id) | 0;
            if (varbit(EXAMINE_PRICE_GE_VARBIT) !== 1 && varbit(EXAMINE_PRICE_ALCH_VARBIT) !== 1) {
                return true;
            }
            void addExaminePriceLine(itemId, item?.itemQuantity ?? 1, {
                definition: (id) => this.objTypeLoader?.load?.(id),
                guidePrice,
                alchemy: alchemyValues,
                varbit,
            }, itemPricesPending(), (line) => chatHistory.addMessage("game", line));
            return true;
        } catch {
            return false;
        }
    }

    /** Route the native trade widget's actions into the dedicated trade protocol. */
    private handleTradeWidgetAction(
        widget: any,
        event: { option?: string; slot?: number; itemId?: number },
        groupId: number,
        childId: number,
    ): boolean {
        return this.widgetActionRouter.handleTradeWidgetAction(widget, event, groupId, childId);
    }

    private findNpcServerId(
        npcTypeId: number,
        opts: {
            mapX?: number;
            mapY?: number;
            tile?: { tileX: number; tileY: number };
        },
    ): number | undefined {
        const targetTile = opts.tile;
        let bestId: number | undefined;
        let bestDist = Number.POSITIVE_INFINITY;

        // Helper to compute distance and update best match
        const consider = (serverId: number, ecsId: number) => {
            if (!this.npcEcs.isActive(ecsId)) return;
            if (baseNpcTypeId(this.npcEcs.getNpcTypeId(ecsId) | 0) !== baseNpcTypeId(npcTypeId | 0)) return;

            let dist = 0;
            if (targetTile) {
                // Get NPC world position from ECS
                const mapId = this.npcEcs.getMapId(ecsId) | 0;
                const mapX = (mapId >> 8) & 0xff;
                const mapY = mapId & 0xff;
                const worldX = ((mapX << 13) + (this.npcEcs.getX(ecsId) | 0)) | 0;
                const worldY = ((mapY << 13) + (this.npcEcs.getY(ecsId) | 0)) | 0;
                // Target is the clicked tile center in world coords
                const targetX = ((targetTile.tileX | 0) << 7) + 64;
                const targetY = ((targetTile.tileY | 0) << 7) + 64;
                const dx = worldX - targetX;
                const dy = worldY - targetY;
                dist = dx * dx + dy * dy;
            }

            if (bestId === undefined || dist < bestDist) {
                bestId = serverId | 0;
                bestDist = dist;
            }
        };

        // Search all active linked NPCs directly from ECS mapping.
        for (const ecsId of this.npcEcs.getAllActiveIds()) {
            if (!this.npcEcs.isLinked(ecsId | 0)) continue;
            const serverId = this.npcEcs.getServerId(ecsId | 0);
            if (serverId <= 0) continue;
            consider(serverId | 0, ecsId | 0);
        }

        if (bestId !== undefined) {
            return bestId;
        }

        // Fallback: if mapX/mapY are provided, also check that specific region
        const filterMapX =
            typeof opts.mapX === "number" && Number.isFinite(opts.mapX) ? opts.mapX | 0 : undefined;
        const filterMapY =
            typeof opts.mapY === "number" && Number.isFinite(opts.mapY) ? opts.mapY | 0 : undefined;

        if (filterMapX !== undefined && filterMapY !== undefined) {
            const ids = this.npcEcs.queryByMap(filterMapX, filterMapY);
            for (const ecsId of ids) {
                if (!this.npcEcs.isLinked(ecsId | 0)) continue;
                const serverId = this.npcEcs.getServerId(ecsId | 0);
                if (serverId <= 0) continue;
                consider(serverId | 0, ecsId | 0);
                if (bestId !== undefined) break;
            }
        }

        return bestId;
    }
    // ===== Emotes =====
    sendEmote(index: number, loop: boolean = false): void {
        try {
            netSendEmote(Math.max(0, index | 0), !!loop);
        } catch {}
    }

    onLocChange(
        oldId: number,
        newId: number,
        tile: { x: number; y: number },
        level: number,
        opts?: {
            oldTile?: { x: number; y: number };
            newTile?: { x: number; y: number };
            oldRotation?: number;
            newRotation?: number;
            newShape?: number;
        },
    ): void {
        // Handle loc change (e.g., door open/close)
        try {
            console.log(
                `[OsrsClient] Loc change: ${oldId} -> ${newId} at (${tile.x}, ${tile.y}, ${level})`,
            );
            // Notify renderer to update the loc
            if (this.renderer) {
                this.renderer.onLocChange(oldId, newId, tile, level, opts);
            }
        } catch (err) {
            console.warn("onLocChange error", err);
        }
    }

    onRegionReplacement(payload: {
        regionId: number;
        allowReload: boolean;
        terrainData: Uint8Array;
        objectData?: Uint8Array;
    }): void {
        try {
            this.renderer?.onRegionReplacement(payload);
        } catch (err) {
            console.warn("onRegionReplacement error", err);
        }
    }

    refreshGamemodeWorldLocs(): void {
        try {
            this.renderer?.refreshGamemodeWorldLocs();
        } catch (err) {
            console.warn("refreshGamemodeWorldLocs error", err);
        }
    }

    /** Op flags the server sent with added locs, by `x|y|locId`; a loc without any shows every op. */
    private readonly locOpFlags = new Map<string, number>();
    /** Named op overrides the server sent with added locs, by `x|y|locId`. */
    private readonly locOpOverrides = new Map<string, Record<number, string>>();

    /** The op flags of the loc `locId` added at a tile, or undefined when it has none. */
    locOpFlagsAt(x: number, y: number, locId: number): number | undefined {
        return this.locOpFlags.get(`${x | 0}|${y | 0}|${locId | 0}`);
    }

    /** The override name of op `actionIdx` on the loc `locId` added at a tile, if the server sent one. */
    locOpOverrideAt(x: number, y: number, locId: number, actionIdx: number): string | undefined {
        return this.locOpOverrides.get(`${x | 0}|${y | 0}|${locId | 0}`)?.[actionIdx];
    }

    onLocAddChange(
        locId: number,
        tile: { x: number; y: number },
        level: number,
        shape: number,
        rotation: number,
        opFlags?: number,
        ops?: Record<number, string>,
    ): void {
        const prefix = `${tile.x | 0}|${tile.y | 0}|`;
        for (const key of this.locOpFlags.keys()) {
            if (key.startsWith(prefix)) this.locOpFlags.delete(key);
        }
        if (this.locOpOverrides) {
            for (const key of this.locOpOverrides.keys()) {
                if (key.startsWith(prefix)) this.locOpOverrides.delete(key);
            }
        }
        if (opFlags !== undefined) this.locOpFlags.set(`${prefix}${locId | 0}`, opFlags);
        if (ops && Object.keys(ops).length) this.locOpOverrides?.set(`${prefix}${locId | 0}`, ops);
        this.updateBurningLogMesh(tile, level, shape, locId, rotation);
        try {
            console.log(
                `[OsrsClient] Loc add: ${locId} at (${tile.x}, ${tile.y}, ${level}) shape=${shape} rot=${rotation}`,
            );
            if (this.renderer) {
                this.renderer.onLocAddChange(locId, tile, level, shape, rotation);
            }
        } catch (err) {
            console.warn("onLocAddChange error", err);
        }
    }

    onLocDel(tile: { x: number; y: number }, level: number, shape: number, rotation: number): void {
        const prefix = `${tile.x | 0}|${tile.y | 0}|`;
        for (const key of this.locOpFlags.keys()) {
            if (key.startsWith(prefix)) this.locOpFlags.delete(key);
        }
        if (this.locOpOverrides) {
            for (const key of this.locOpOverrides.keys()) {
                if (key.startsWith(prefix)) this.locOpOverrides.delete(key);
            }
        }
        this.updateBurningLogMesh(tile, level, shape);
        try {
            console.log(
                `[OsrsClient] Loc del at (${tile.x}, ${tile.y}, ${level}) shape=${shape} rot=${rotation}`,
            );
            if (this.renderer) {
                this.renderer.onLocDel(tile, level, shape, rotation);
            }
        } catch (err) {
            console.warn("onLocDel error", err);
        }
    }

    onLocAnim(
        locId: number,
        tile: { x: number; y: number },
        level: number,
        shape: number,
        rotation: number,
        animId: number,
    ): void {
        try {
            if (this.renderer) {
                this.renderer.onLocAnim(locId, tile, level, shape, rotation, animId);
            }
        } catch (err) {
            console.warn("onLocAnim error", err);
        }
    }

    private applyDisplayDefaults(): void {
        this.renderDistance = clampRenderDistance(this.renderDistance);
        this.applySavedDisplayOptions();
        try {
            if (this.renderer) {
                this.renderer.fpsLimit = this.targetFps;
            }
        } catch (error) {
            console.log("[OsrsClient] Failed to apply FPS limit", { error });
        }
        this.applyMobileMapCacheBudget();
        // Apply movement speed preference (halve movement speed as requested)
        try {
            // Keep walk at OSRS pace; slightly slow down run only
            this.playerEcs.setWalkSpeedMultiplier?.(1.0);
            this.playerEcs.setRunSpeedMultiplier?.(0.85);
        } catch (error) {
            console.log("[OsrsClient] Failed to apply movement speed multipliers", { error });
        }
    }

    setTargetFps(limit: number): void {
        const next = Number.isFinite(limit) ? Math.max(0, limit | 0) : 0;
        this.targetFps = next;
        try {
            if (this.renderer) {
                this.renderer.fpsLimit = next;
            }
        } catch (error) {
            console.log("[OsrsClient] Failed to set FPS limit", { error, next });
        }
    }

    private applyMobileMapCacheBudget(mapRadiusOverride?: number): void {
        if (!isTouchDevice) return;
        const mapRadius = Math.max(0, (mapRadiusOverride ?? this.mapRadius) | 0);
        const activeGridSize = (mapRadius * 2 + 1) ** 2;
        // Keep one extra ring warm for short camera/player oscillations.
        const warmRadius = mapRadius + 1;
        const warmGridSize = (warmRadius * 2 + 1) ** 2;
        const mapBudget = Math.max(
            activeGridSize,
            Math.min(MOBILE_MAX_RESIDENT_MAPS, warmGridSize),
        );
        try {
            this.renderer.mapManager.setMaxResidentMaps(mapBudget);
        } catch (error) {
            console.log("[OsrsClient] Failed to apply map cache budget", { error, mapBudget });
        }
    }

    private applyNpcInfo(payload: NpcInfoPayload): void {
        if (!payload || !payload.packet) return;
        const controlledId = this.controlledPlayerServerId | 0;
        const fallbackLocalId = this.lastPlayerSyncLocalIndex | 0;
        const localId = controlledId >= 0 ? controlledId : fallbackLocalId;
        let localState = this.playerMovementSync.getState(localId);
        if (!localState && localId >= 0 && this.playerSyncManager.hasSeenFrame()) {
            const localEcs = this.playerEcs.getIndexForServerId(localId);
            if (localEcs !== undefined) {
                const subX = this.playerEcs.getX(localEcs) | 0;
                const subY = this.playerEcs.getY(localEcs) | 0;
                const level = this.playerEcs.getLevel(localEcs) | 0;
                try {
                    this.playerMovementSync.registerEntity({
                        serverId: localId,
                        ecsIndex: localEcs | 0,
                        tile: { x: (subX >> 7) | 0, y: (subY >> 7) | 0 },
                        level,
                        subX,
                        subY,
                    });
                    localState = this.playerMovementSync.getState(localId);
                } catch {}
            }
        }

        const decodeBase = localState
            ? { tileX: localState.tileX, tileY: localState.tileY, level: localState.level }
            : this.lastNpcDecodeBase; // use last known base regardless of localId
        if (!decodeBase) return;
        this.lastNpcDecodeBase = {
            tileX: decodeBase.tileX | 0,
            tileY: decodeBase.tileY | 0,
            level: decodeBase.level | 0,
        };

        const decoded = this.npcUpdateDecoder.decode(payload.packet, {
            large: payload.large === true,
            crossFloor: payload.crossFloor === true,
            loopCycle: payload.loopCycle | 0,
            clientCycle: getClientCycle() | 0,
            localTileX: decodeBase.tileX | 0,
            localTileY: decodeBase.tileY | 0,
            rootTileX: payload.rootTileX | 0,
            rootTileY: payload.rootTileY | 0,
            worldViewBase: (worldViewId: number) => {
                const view = this.worldViewManager.getWorldView(worldViewId | 0);
                return view && !view.isTopLevel() ? { x: view.regionX * 8, y: view.regionY * 8 } : undefined;
            },
            level: decodeBase.level | 0,
        });

        applyActorUpdate("npc", () => this.applyDecodedNpcInfo(decoded, payload.loopCycle | 0));
    }

    private applyDecodedNpcInfo(decoded: ReturnType<NpcUpdateDecoder["decode"]>, loopCycle: number): void {
        const continuing = new Set(decoded.spawns.map((spawn) => spawn.npcId | 0));
        this.npcEcs.removeForNpcInfo(decoded, (npcId) =>
            this.despawnNpcBinary(npcId, continuing.has(npcId | 0)),
        );

        for (const spawn of decoded.spawns) {
            this.spawnNpcBinary(spawn, loopCycle);
            if (continuing.has(spawn.npcId | 0)) syncNpcHighlightName(this, spawn.npcId | 0);
        }

        for (const move of decoded.movements) {
            this.applyNpcMovementBinary(move, loopCycle);
        }

        for (const [npcId, block] of decoded.updateBlocks) {
            this.applyNpcBlocksBinary(npcId | 0, block, loopCycle);
        }
    }

    private getNpcInstanceRenderMapId(
        instance: Pick<NpcInstance, "worldViewId" | "x" | "y" | "ownerMapId">,
    ): number {
        const worldViewId = instance.worldViewId;
        if (typeof worldViewId === "number" && worldViewId >= 0) {
            const overlayMapX = 200 + (worldViewId | 0);
            const overlayMapY = 200 + (worldViewId | 0);
            return getMapSquareId(overlayMapX, overlayMapY);
        }
        return npcOwnerMapId(instance);
    }

    /**
     * The map square that owns (draws and picks) an NPC on a tile. An instance scene is built as
     * one map square, so while one is drawn every NPC in it belongs to that square; elsewhere it
     * is the 64x64 square the tile is in.
     */
    private npcOwnerMap(tileX: number, tileY: number): { mapX: number; mapY: number; instance: boolean } {
        const scene = this.renderer?.instanceSceneMap;
        if (scene && this.renderer?.instanceActive) {
            return { mapX: scene.mapX | 0, mapY: scene.mapY | 0, instance: true };
        }
        return { mapX: getMapIndexFromTile(tileX | 0), mapY: getMapIndexFromTile(tileY | 0), instance: false };
    }

    /**
     * Moves every NPC to the map square that now owns it: called when an instance scene is drawn
     * (all of its NPCs move to its square) or left (they go back to their own squares).
     * `refreshMapId` is a map just swapped in, whose NPCs are rebuilt either way.
     */
    rehomeNpcs(refreshMapId?: number): void {
        let changed = false;
        // The new scene's map is rebuilt from scratch: give it its NPCs again.
        if (typeof refreshMapId === "number") {
            this.npcInstances.markMapPendingReload(refreshMapId | 0);
            changed = true;
        }
        for (const instance of this.npcInstances.instanceMap.values()) {
            if (typeof instance.worldViewId === "number" && instance.worldViewId >= 0) continue;
            const owner = this.npcOwnerMap(instance.x | 0, instance.y | 0);
            const ownerMapId = getMapSquareId(owner.mapX, owner.mapY);
            const nextOwner = owner.instance ? ownerMapId : undefined;
            if (instance.ownerMapId === nextOwner && npcOwnerMapId(instance) === ownerMapId) continue;
            instance.ownerMapId = nextOwner;
            const ecsId = typeof instance.serverId === "number" ? this.npcEcs.getEcsIdForServer(instance.serverId) : undefined;
            if (ecsId !== undefined) this.npcEcs.rebaseToMapSquare(ecsId, owner.mapX, owner.mapY);
            this.npcInstances.markMapPendingReload(ownerMapId);
            changed = true;
        }
        if (changed) this.npcInstances.scheduleFlush();
    }

    private spawnNpcBinary(
        spawn: import("./sync/NpcUpdateDecoder").NpcSpawn,
        loopCycle: number,
    ): void {
        const serverId = spawn.npcId | 0;
        if (serverId <= 0) return;
        // Keep OSRS-style global NPC index array in sync for menuAction packet gates.
        ClientState.npcs[serverId] = { index: serverId };

        const worldTileX = spawn.tileX | 0;
        const worldTileY = spawn.tileY | 0;
        const owner = this.npcOwnerMap(worldTileX, worldTileY);
        const mapX = owner.mapX;
        const mapY = owner.mapY;
        // Relative to the owning square, which in an instance need not contain the tile.
        const localTileX = (worldTileX - mapX * 64) | 0;
        const localTileY = (worldTileY - mapY * 64) | 0;
        const mapBaseX = (mapX << 13) | 0;
        const mapBaseY = (mapY << 13) | 0;

        const existingEcs = this.npcEcs.getEcsIdForServer(serverId);
        if (existingEcs !== undefined) {
            // existing NPC ids in the add stream still apply a movement update.
            // Near-range non-teleport updates queue a walk target; far/teleport updates reset path.
            const existingMapId = this.npcEcs.getMapId(existingEcs) | 0;
            const existingMapX = (existingMapId >> 8) & 0xff;
            const existingMapY = existingMapId & 0xff;
            if (existingMapX !== (mapX | 0) || existingMapY !== (mapY | 0)) {
                this.npcEcs.rebaseToMapSquare(existingEcs, mapX, mapY);
            }

            const size = Math.max(1, this.npcEcs.getSize(existingEcs) | 0);
            const worldSubX = (worldTileX << 7) + (size << 6);
            const worldSubY = (worldTileY << 7) + (size << 6);
            const localX = (worldSubX - mapBaseX) | 0;
            const localY = (worldSubY - mapBaseY) | 0;

            const state = this.npcEcs.getServerState(existingEcs);
            let snap = !!spawn.teleport;
            let queueAbsoluteWalk = false;
            if (!snap && state) {
                const dx = (worldTileX - (state.tileX | 0)) | 0;
                const dy = (worldTileY - (state.tileY | 0)) | 0;
                if (Math.abs(dx) <= 8 && Math.abs(dy) <= 8) {
                    queueAbsoluteWalk = true;
                } else {
                    snap = true;
                }
            } else if (!snap) {
                // Missing movement state: fallback to resetPath semantics.
                snap = true;
            }

            this.npcMovementSync.applyNpcUpdate(
                {
                    serverId,
                    ecsIndex: existingEcs,
                    subX: worldSubX,
                    subY: worldSubY,
                    level: spawn.level | 0,
                    moved: true,
                    running: false,
                    snap,
                    localX,
                    localY,
                    mapBaseX,
                    mapBaseY,
                    queueAbsoluteWalk,
                },
                { forceImmediateRotation: !!spawn.teleport },
            );
            // Like a new one, a re-added NPC that never turns is drawn at angle 0 again.
            if ((this.npcEcs.getRotationSpeed(existingEcs) | 0) === 0) {
                this.npcEcs.setRotation(existingEcs, 0);
            }
            this.npcEcs.setLevel(existingEcs, spawn.level | 0);
            this.npcEcs.setOccTile(existingEcs, localTileX, localTileY, spawn.level | 0);
            const nextWorldView = (spawn as any).worldViewId ?? -1;
            const previousWorldView = this.npcEcs.getWorldViewId(existingEcs) | 0;
            if (previousWorldView !== nextWorldView) {
                if (previousWorldView >= 0) {
                    this.worldViewManager.removeNpcFromWorldView(previousWorldView, existingEcs);
                }
                this.npcEcs.setWorldViewId(existingEcs, nextWorldView);
                if (nextWorldView >= 0) {
                    this.worldViewManager.addNpcToWorldView(nextWorldView, existingEcs);
                }
            }

            // Keep the instance map entry up to date for geometry streaming.
            this.upsertNpcInstanceFromBinary(
                serverId,
                spawn.typeId | 0,
                worldTileX,
                worldTileY,
                spawn.level | 0,
                (spawn as any).worldViewId,
            );
            return;
        }

        if (!this.npcTypeLoader) return;

        let npcType: any;
        try {
            npcType = this.npcTypeLoader.load(spawn.typeId | 0);
        } catch {
            return;
        }
        const size = Math.max(1, npcType?.size | 0);
        // A turn speed of 0 never turns (the Inferno's Ancestral Glyph slides side to side).
        const rotSpeed = Math.max(0, npcType?.rotationSpeed | 0);
        // Such an NPC is drawn at angle 0 (Sir Tiffy's bench is part of his model, built for it).
        const drawnRot = npcAddedRotation(rotSpeed, spawn.rot | 0);
        const localX = (localTileX * 128 + size * 64) | 0;
        const localY = (localTileY * 128 + size * 64) | 0;

        const ecsId = this.npcEcs.createNpc(
            mapX,
            mapY,
            spawn.typeId | 0,
            size,
            localX,
            localY,
            spawn.level | 0,
            drawnRot,
            localTileX,
            localTileY,
            rotSpeed,
        );
        if ((spawn as any).worldViewId !== undefined && (spawn as any).worldViewId >= 0) {
            this.npcEcs.setWorldViewId(ecsId, (spawn as any).worldViewId);
            this.worldViewManager.addNpcToWorldView((spawn as any).worldViewId, ecsId);
        }
        // This reports the spawn, so its place is known first.
        this.npcEcs.setServerMapping(ecsId, serverId);
        this.npcEcs.setTargetRot(ecsId, spawn.rot | 0);
        this.npcEcs.setRotation(ecsId, drawnRot);
        this.npcEcs.setOccTile(ecsId, localTileX, localTileY, spawn.level | 0);

        // Actor world coords include size-based center offset (size * 64).
        // For NPCs >1x1, `(tile << 7) + 64` is wrong and will desync client-side path tracking.
        const worldSubX = (worldTileX << 7) + (size << 6);
        const worldSubY = (worldTileY << 7) + (size << 6);
        this.npcMovementSync.applyNpcUpdate(
            {
                serverId,
                ecsIndex: ecsId,
                subX: worldSubX,
                subY: worldSubY,
                level: spawn.level | 0,
                rotation: (spawn.rot | 0) & 2047,
                moved: true,
                snap: true,
                localX,
                localY,
                mapBaseX,
                mapBaseY,
            },
            { forceImmediateRotation: true },
        );

        // Drive map-square NPC geometry from the streamed instances list.
        this.upsertNpcInstanceFromBinary(
            serverId,
            spawn.typeId | 0,
            worldTileX,
            worldTileY,
            spawn.level | 0,
            (spawn as any).worldViewId,
        );
    }

    private applyNpcMovementBinary(
        move: import("./sync/NpcUpdateDecoder").NpcMovement,
        _loopCycle: number,
    ): void {
        const serverId = move.npcId | 0;
        if (serverId <= 0) return;
        const ecsId = this.npcEcs.getEcsIdForServer(serverId);
        if (ecsId === undefined) return;
        const mapId = this.npcEcs.getMapId(ecsId) | 0;
        const mapX = (mapId >> 8) & 0xff;
        const mapY = mapId & 0xff;
        const mapBaseX = (mapX << 13) | 0;
        const mapBaseY = (mapY << 13) | 0;
        const localX = this.npcEcs.getTargetX(ecsId) | 0;
        const localY = this.npcEcs.getTargetY(ecsId) | 0;
        const running = move.traversals?.some?.((t) => (t | 0) === 2) ?? false;

        this.npcMovementSync.applyNpcUpdate(
            {
                serverId,
                ecsIndex: ecsId,
                level: this.npcEcs.getLevel(ecsId) | 0,
                moved: true,
                running,
                directions: move.directions,
                traversals: move.traversals,
                localX,
                localY,
                mapBaseX,
                mapBaseY,
            } as any,
            {},
        );

        // Keep NPC instance map squares in sync when an NPC crosses a 64x64 map-square boundary.
        // The renderer batches NPCs per map-square and samples height from that map's heightmap texture;
        // if we don't migrate instances, NPCs can appear position/height desynced near boundaries.
        try {
            const st = this.npcEcs.getServerState(ecsId);
            if (st) {
                const nextOwner = this.npcOwnerMap(st.tileX | 0, st.tileY | 0);
                const nextMapX = nextOwner.mapX;
                const nextMapY = nextOwner.mapY;
                const nextMapId = getMapSquareId(nextMapX, nextMapY) | 0;
                if ((nextMapId | 0) !== (mapId | 0)) {
                    // Keep ECS map ownership in sync with movement state so map-bucketed systems
                    // (raycast/menu/projectiles/overlays) continue to see this NPC after crossing.
                    this.npcEcs.rebaseToMapSquare(ecsId, nextMapX, nextMapY);
                    const typeId = baseNpcTypeId(this.npcEcs.getNpcTypeId(ecsId) | 0);
                    if (typeId >= 0) {
                        this.upsertNpcInstanceFromBinary(
                            serverId,
                            typeId,
                            st.tileX | 0,
                            st.tileY | 0,
                            st.plane | 0,
                            this.npcEcs.getWorldViewId(ecsId) | 0,
                        );
                    }
                }
            }
        } catch {}
    }

    private applyNpcBlocksBinary(
        npcId: number,
        block: import("./sync/NpcUpdateDecoder").NpcUpdateBlock,
        loopCycle: number,
    ): void {
        const serverId = npcId | 0;
        if (serverId <= 0) return;
        const ecsId = this.npcEcs.getEcsIdForServer(serverId);

        if (Array.isArray(block.headIcons)) {
            applyGlobalNpcHeadIcons(this.npcHeadIcons, serverId, block.headIcons);
        }

        if (ecsId !== undefined) {
            if (block.exactMove) {
                applyNpcExactMove(this.npcEcs, ecsId, block.exactMove, getClientCycle() | 0);
            }
            if (block.faceTile) {
                applyNpcFaceTile(this.npcEcs, ecsId, block.faceTile);
            }
            if (block.faceAngle) {
                // Instant sets the drawn angle too: the only way to turn an NPC whose turn speed is 0.
                this.npcEcs.setTargetRot(ecsId, block.faceAngle.angle);
                if (block.faceAngle.instant) this.npcEcs.setRotation(ecsId, block.faceAngle.angle);
            }
            if (typeof block.faceEntity === "number") {
                this.npcEcs.setInteractionIndex(ecsId, block.faceEntity | 0);
            }
            if (block.seq) {
                const seqId = block.seq.id | 0;
                if (seqId >= 0) {
                    this.npcEcs.handleServerSequence(ecsId, seqId, block.seq.delay | 0, getClientCycle() | 0);
                } else {
                    this.npcEcs.clearSeq(ecsId);
                }
            }
        }

        if (Array.isArray(block.hitsplats)) {
            for (const hit of block.hitsplats) {
                const payload: any = {
                    targetType: "npc",
                    targetId: serverId,
                    damage: hit.damage | 0,
                    style: hit.type | 0,
                    type2: typeof hit.type2 === "number" ? hit.type2 | 0 : undefined,
                    damage2: typeof hit.damage2 === "number" ? hit.damage2 | 0 : undefined,
                    delayCycles: typeof hit.delayCycles === "number" ? hit.delayCycles | 0 : 0,
                    tick: loopCycle | 0,
                };
                notifyActorHitsplat(payload);
                if (this.renderer) this.renderer.registerHitsplat(payload);
                else this.hitsplatFlush.queueHitsplat(payload);
            }
        }

        if (Array.isArray(block.healthBars)) {
            for (const bar of block.healthBars) {
                const entry = { serverId, bar };
                this.clientPlugins.onHealthBar({ type: "npc", ...entry });
                notifyActorHealth({ type: "npc", ...entry });
                if (this.renderer) {
                    (this.renderer as any).registerNpcHealthBarUpdate?.(entry);
                } else {
                    this.hitsplatFlush.queueNpcHealthBar(entry);
                }
            }
        }

        if (Array.isArray(block.modelCustomisation)) {
            this.applyNpcModelCustomisation(serverId, block.modelCustomisation);
        }

        if (block.typeCustomisation) {
            this.applyNpcTypeCustomisation(serverId, block.typeCustomisation);
        }

        if (block.enabledOps !== undefined && ecsId !== undefined) {
            this.npcEcs.setEnabledOps(ecsId, block.enabledOps);
        }

        if (Array.isArray(block.baseAnimations) && ecsId !== undefined) {
            this.npcEcs.setBaseAnimations(ecsId, block.baseAnimations);
        }

        if (block.transparency && ecsId !== undefined) {
            const fade = block.transparency;
            this.npcEcs.setTransparency(ecsId, fade.startCycle, fade.endCycle, fade.from, fade.to, getClientCycle() | 0);
        }

        if (block.say && ecsId !== undefined) {
            this.npcEcs.setOverheadText(ecsId, this.clientPlugins.npcOverheadText(serverId, block.say), 100);
        }

        if (block.colorOverride && ecsId !== undefined) {
            const co = block.colorOverride;
            this.npcEcs.setColorOverride(
                ecsId,
                co.hue | 0,
                co.sat | 0,
                co.lum | 0,
                co.amount | 0,
                co.startCycle | 0,
                co.endCycle | 0,
            );
        }

        if (Array.isArray(block.spotAnims)) {
            for (const spot of block.spotAnims) {
                // spot animation delay is in client cycles (Client.cycle units).
                const delayCycles = Math.max(0, spot.delayCycles | 0);
                const startCycle = getClientCycle() + delayCycles;
                this.renderer?.registerNpcSpotAnimation({
                    npcServerId: serverId,
                    spotId: spot.id | 0,
                    height: spot.height | 0,
                    startCycle,
                    slot: spot.slot | 0,
                });
                notifyActorGraphic({ type: "npc", serverId, graphic: spot.id | 0 });
            }
        }
    }

    /** A server model customisation (slot swaps) for one NPC; an empty list resets it. */
    private applyNpcModelCustomisation(
        serverId: number,
        entries: Array<{ slot: number; modelId: number }>,
    ): void {
        const sid = serverId | 0;
        console.info("[npc-models] customisation for", sid, "entries", entries.length);
        if (entries.length === 0) this.npcSlotOverrides.delete(sid);
        else this.npcSlotOverrides.set(sid, entries.map((entry) => ({ slot: entry.slot | 0, modelId: entry.modelId | 0 })));
        this.refreshNpcTypeOverride(sid);
    }

    /** A server type customisation (models, recolours, name, level) for one NPC; no fields resets it. */
    private applyNpcTypeCustomisation(serverId: number, custom: NpcTypeCustomisation): void {
        const sid = serverId | 0;
        if (Object.keys(custom).length === 0) this.npcTypeCustomisations.delete(sid);
        else this.npcTypeCustomisations.set(sid, custom);
        this.refreshNpcTypeOverride(sid);
    }

    /**
     * Registers the NPC's customisations under one synthetic type id and re-points its render
     * instance at it (or back at the cache type when it has none). The square reload rebuilds
     * the geometry with the new models; menus read the synthetic type's name and level.
     */
    private refreshNpcTypeOverride(sid: number): void {
        const instance = this.npcInstances.instanceMap.get(`sid:${sid}`);
        if (!instance) return;
        const baseId = baseNpcTypeId(instance.typeId);
        const slots = this.npcSlotOverrides.get(sid) ?? [];
        const type = this.npcTypeCustomisations.get(sid);
        if (slots.length === 0 && !type) {
            this.npcModelOverrides.delete(sid);
            delete instance.modelOverride;
        } else {
            const syntheticId = registerNpcModelOverride(baseId, slots, type);
            this.npcModelOverrides.set(sid, syntheticId);
            // The worker is another thread: the override rides the instance to it.
            instance.modelOverride = { baseId, models: slots, ...(type ? { type } : {}) };
        }
        const nextTypeId = this.npcModelOverrides.get(sid) ?? baseId;
        // The WebGPU actor renderer resolves each NPC's model per frame from the
        // ECS type id, so re-point that too or the customisation never shows.
        const ecsId = this.npcEcs.getEcsIdForServer(sid);
        if (ecsId !== undefined && (this.npcEcs.getNpcTypeId(ecsId) | 0) !== (nextTypeId | 0)) {
            this.npcEcs.setNpcTypeId(ecsId, nextTypeId | 0);
        }
        if ((instance.typeId | 0) !== (nextTypeId | 0)) {
            instance.typeId = nextTypeId | 0;
            this.npcInstances.markMapPendingReload(this.getNpcInstanceRenderMapId(instance));
            this.npcInstances.scheduleFlush();
        }
    }

    private upsertNpcInstanceFromBinary(
        serverId: number,
        typeId: number,
        worldTileX: number,
        worldTileY: number,
        level: number,
        worldViewId?: number,
    ): void {
        const sid = serverId | 0;
        const key = `sid:${sid}`;
        const prev = this.npcInstances.instanceMap.get(key);
        const nextWorldViewId =
            typeof worldViewId === "number"
                ? worldViewId >= 0
                    ? worldViewId | 0
                    : undefined
                : prev?.worldViewId;
        const owner = this.npcOwnerMap(worldTileX, worldTileY);
        // Slot swaps only ride their own base type: a transformation (the corpse) drops them. A
        // type customisation (an Echo boss's models, name and level) carries over to the new form.
        let override = this.npcModelOverrides.get(sid);
        let carried: NpcInstance["modelOverride"];
        if (override !== undefined && baseNpcTypeId(override) !== (typeId | 0)) {
            this.npcModelOverrides.delete(sid);
            this.npcSlotOverrides.delete(sid);
            if (prev) delete (prev as { modelOverride?: unknown }).modelOverride;
            override = undefined;
            const type = this.npcTypeCustomisations.get(sid);
            if (type) {
                override = registerNpcModelOverride(typeId | 0, [], type);
                this.npcModelOverrides.set(sid, override);
                carried = { baseId: typeId | 0, models: [], type };
                if (prev) prev.modelOverride = carried;
            }
        }
        const renderTypeId = override !== undefined && baseNpcTypeId(override) === (typeId | 0) ? override : typeId | 0;
        // Keep the ECS render type authoritative alongside the instance snapshot
        // (a transformation, or the drop above, must show the server's type).
        const ecsForType = this.npcEcs.getEcsIdForServer(sid);
        if (ecsForType !== undefined && (this.npcEcs.getNpcTypeId(ecsForType) | 0) !== (renderTypeId | 0)) {
            this.npcEcs.setNpcTypeId(ecsForType, renderTypeId | 0);
        }
        const nextInstance: NpcInstance = {
            serverId: sid,
            typeId: renderTypeId,
            x: worldTileX | 0,
            y: worldTileY | 0,
            level: level | 0,
            ...(nextWorldViewId !== undefined ? { worldViewId: nextWorldViewId } : {}),
            ...(owner.instance ? { ownerMapId: getMapSquareId(owner.mapX, owner.mapY) } : {}),
            ...(carried ? { modelOverride: carried } : {}),
        };
        const mapId = this.getNpcInstanceRenderMapId(nextInstance);

        if (prev) {
            const prevMapId = this.getNpcInstanceRenderMapId(prev);
            const appearanceChanged =
                (prev.typeId | 0) !== (nextInstance.typeId | 0) ||
                (prev.level | 0) !== (nextInstance.level | 0) ||
                (prev.worldViewId ?? -1) !== (nextInstance.worldViewId ?? -1);
            if (prevMapId !== mapId) {
                this.npcInstances.markMapPendingReload(prevMapId);
                this.npcInstances.markMapPendingReload(mapId);
            } else if (appearanceChanged) {
                // Position is sampled from ECS every frame, but type/plane and
                // world-view changes alter the baked graphical state.
                this.npcInstances.markMapPendingReload(mapId);
            }
            prev.typeId = nextInstance.typeId;
            prev.x = nextInstance.x;
            prev.y = nextInstance.y;
            prev.level = nextInstance.level;
            prev.serverId = sid;
            prev.worldViewId = nextInstance.worldViewId;
            prev.ownerMapId = nextInstance.ownerMapId;
        } else {
            this.npcInstances.instanceMap.set(key, nextInstance);
            this.npcInstances.markMapPendingReload(mapId);
        }
        this.npcInstances.scheduleFlush();
    }

    /**
     * The type whose head icons a specific-headicon packet starts from: the transformed one, as the
     * head-icon renderer draws (getEffectiveNpcType), so a transformed NPC keeps its own defaults.
     */
    private headIconNpcType(typeId: number): NpcType | undefined {
        if ((typeId | 0) < 0) return undefined;
        try {
            const base = this.npcTypeLoader?.load(typeId | 0);
            if (!base?.transforms) return base;
            return base.transform(this.varManager, this.npcTypeLoader);
        } catch {
            return undefined;
        }
    }

    private despawnNpcBinary(serverId: number, continuing = false): void {
        const sid = serverId | 0;
        if (sid <= 0) return;
        // A type change arrives as a removal and an add of the same index. A true
        // despawn ends that actor, so its Tag and name overlay must not stick to
        // the next NPC that reuses the index. Tag-All groups stay.
        if (!continuing) retireNpcHighlight(this, sid, this.widgetManager);
        const instanceKey = `sid:${sid}`;
        const existingInstance = this.npcInstances.instanceMap.get(instanceKey);
        // Keep OSRS-style global NPC index array in sync for menuAction packet gates.
        ClientState.npcs[sid] = null;
        // The ECS unmap callback owns head-icon cleanup. A remove/re-add in the same
        // NPC_INFO can change this NPC's type without ending its customized icon lifetime.
        this.npcModelOverrides.delete(sid);
        this.npcSlotOverrides.delete(sid);
        this.npcTypeCustomisations.delete(sid);
        const ecsId = this.npcEcs.getEcsIdForServer(sid);
        if (ecsId !== undefined) {
            const worldViewId = this.npcEcs.getWorldViewId(ecsId) | 0;
            if (worldViewId >= 0) this.worldViewManager.removeNpcFromWorldView(worldViewId, ecsId);
            this.npcEcs.destroyNpc(ecsId);
        }
        // After the store reported the despawn, whose listeners read its last health.
        try {
            (this.renderer as any)?.clearNpcHealthBars?.(sid);
        } catch {}
        this.npcInstances.instanceMap.delete(instanceKey);
        if (existingInstance) {
            const mapId = this.getNpcInstanceRenderMapId(existingInstance);
            this.npcInstances.markMapPendingReload(mapId);
            this.npcInstances.scheduleFlush();
        }
    }

    notifyRendererReady(): void {
        this.npcInstances.notifyRendererReady();
    }

    handleInventorySlotMove(fromSlot: number, toSlot: number): void {
        const src = Math.max(0, Math.min(Inventory.SLOT_COUNT - 1, fromSlot | 0));
        const dst = Math.max(0, Math.min(Inventory.SLOT_COUNT - 1, toSlot | 0));
        if (src === dst) return;
        const sourceEntry = this.inventory.getSlot(src);
        if (!sourceEntry || sourceEntry.itemId < 0) return;

        const before = this.inventory.snapshotSignature();
        this.inventory.swapSlots(src, dst);
        this.pendingInventoryMovePredictions.push({ before, after: this.inventory.snapshotSignature() });
        sendInventoryMove(src, dst);

        // Refresh the entire slot through its cache script: item, actions, drag
        // listeners, visibility and transparency must describe the same item.
        markInvTransmit(93);
        this.triggerInvTransmitForGroup(149);
    }

    handleInventorySlotTap(slotIndex: number): void {
        const slot = slotIndex | 0;
        const selected = this.inventory.getSelectedSlot();
        const entry = this.inventory.getSlot(slot);
        if (!entry || entry.itemId < 0) {
            if (selected !== null) {
                this.inventory.setSelectedSlot(null);
            }
            try {
                console.log("[inventory] tap empty slot", slotIndex);
            } catch {}
            return;
        }
        const primaryAction = this.getPrimaryInventoryAction(entry.itemId);
        const lower = primaryAction?.toLowerCase() ?? "";
        const requiresUseSelection = lower === "use" || lower === "null" || lower === "";

        if (requiresUseSelection) {
            if (selected === null || selected !== slot) {
                this.inventory.setSelectedSlot(slot);
                try {
                    console.log("[inventory] select slot", { slot, item: entry });
                } catch {}
            } else {
                this.useInventoryItem(slot, entry);
            }
            return;
        }

        this.useInventoryItem(slot, entry, lower);
    }

    useInventoryItem(slotIndex: number, entry?: InventorySlot, actionHint?: string): void {
        const slot = slotIndex | 0;
        const data = entry ?? this.inventory.getSlot(slot);
        if (!data || data.itemId < 0) return;

        try {
            console.log("[inventory] use item", { slot, item: data, actionHint });
        } catch {}

        const quantity = data.quantity > 0 ? data.quantity : 1;
        sendInventoryUse(slot, data.itemId, quantity, actionHint);
        this.inventory.setSelectedSlot(null);
    }

    private getPrimaryInventoryAction(itemId: number): string | undefined {
        if (!(itemId >= 0)) return undefined;
        try {
            const obj = this.objTypeLoader?.load?.(itemId);
            const actions: Array<string | null | undefined> = Array.isArray(obj?.inventoryActions)
                ? obj.inventoryActions
                : [];
            // Only slots 1-2 can hold an item's primary op (weapons keep Wield on
            // op2). With only later ops set (pot of flour's Empty is op4), the
            // click selects the item for use instead.
            for (const act of actions.slice(0, 2)) {
                if (typeof act === "string" && act.trim().length > 0) return act.trim();
            }
        } catch (err) {
            console.warn("[inventory] failed to resolve primary action", itemId, err);
        }
        return undefined;
    }

    setRenderer(renderer: GameRenderer): void {
        this.renderer = renderer;
        this.applyDisplayDefaults();
        this.renderer.initCache();
        this.hitsplatFlush.flushAll();
        this.resetMenu();
    }

    /**
     * Sets the camera position to a new arbitrary position
     * @param newView Any of the items you want to move: Position, pitch, yaw
     */
    setCamera(newView: Partial<CameraView>): void {
        if (newView.position) {
            vec3.copy(this.camera.pos, newView.position);
        }
        if (newView.pitch !== undefined) {
            // Clamp to [−512, 0] RS units (≈ [−90°, 0°])
            this.camera.pitch = clamp(newView.pitch, -512, 0);
        }
        if (newView.yaw !== undefined) {
            this.camera.yaw = newView.yaw;
        }
        if (newView.orthoZoom !== undefined) {
            this.camera.orthoZoom = newView.orthoZoom;
        }
        this.camera.updated = true;
    }

    // URL/search params are not supported

    closeMenu = () => {
        this.menuKeyboardIndex = undefined;
        this.menuKeyboardSelect = false;
        this.menuOpen = false;
        this.menuX = -1;
        this.menuY = -1;
        this.menuPinnedEntries = undefined;
        this.menuPinnedEntriesVersion++;
        this.menuFrozenSimpleEntries = undefined;
        this.menuFrozenSimpleEntriesVersion = 0;
        this.menuActiveSimpleEntries = [];
        this.menuState.reset();
        // Menu cleanup also runs after the touch that focuses the mobile chat input.
        if (!isMobileChatKeyboardFocused()) this.renderer.canvas.focus();
        this.widgetManager?.invalidateAll?.();
    };

    resetMenu = () => {
        this.closeMenu();
        this.menuOpenedFrame = 0;
    };

    updateVars(): void {
        this.workerPool.setVars(this.varManager.values);
    }

    private getMinimapImageKey(mapX: number, mapY: number, level: number = 0): number {
        return getMapPlaneId(mapX | 0, mapY | 0, level | 0);
    }

    private getMinimapImageUrlLimit(): number {
        return isTouchDevice ? OsrsClient.MAX_MINIMAP_URLS_MOBILE : OsrsClient.MAX_MINIMAP_URLS;
    }

    getWorldMapImageTile(
        mapX: number,
        mapY: number,
        level: number = 0,
        accessPriority: number = 0,
    ): { key: string; pixels?: Uint8Array; width: number; height: number } | undefined {
        return this.worldMap.getWorldMapImageTile(mapX, mapY, level, accessPriority);
    }

    getWorldMapImageSource(
        mapX: number,
        mapY: number,
        level: number = 0,
        accessPriority: number = 0,
    ): { key: string; pixels?: Uint8Array; width: number; height: number } | undefined {
        return this.worldMap.getWorldMapImageSource(mapX, mapY, level, accessPriority);
    }

    markWorldMapImageTextureUploaded(key: string): void {
        this.worldMap.markWorldMapImageTextureUploaded(key);
    }

    /** The current area's whole-map picture, drawn under its tiles. */
    getWorldMapCompositeTexture(): { key: string; pixels: Uint8Array; width: number; height: number } | undefined {
        return this.worldMap.getWorldMapCompositeTexture();
    }

    getWorldMapIcons(mapX: number, mapY: number, level: number = 0): MinimapIcon[] | undefined {
        // Edited regions draw their minimap picture on the world map; use its icons too.
        if (
            this.worldMap.worldMapState.getCurrentMapAreaId() === 0 &&
            (this.renderer as any)?.mapRegionReplacements?.has(((mapX & 0xff) << 8) | (mapY & 0xff))
        ) {
            const icons = (this.renderer as any)?.getMinimapIcons?.(mapX, mapY, level) as MinimapIcon[] | undefined;
            if (icons) return icons;
            // Its minimap picture is loaded, so no icons means the edit has none (the renderer
            // drops empty icon sets); don't bring back the archive's stale ones.
            if (this.minimapImageUrls.has(this.getMinimapImageKey(mapX, mapY, level))) return undefined;
        }
        return this.worldMap.getWorldMapIcons(mapX, mapY, level);
    }

    retainWorldMapImageTiles(
        tiles: Array<{
            mapX: number;
            mapY: number;
            level?: number;
            sourceTile?: { mapX: number; mapY: number; level?: number };
        }>,
    ): void {
        this.worldMap.retainWorldMapImageTiles(tiles);
    }

    prefetchWorldMapImageTiles(
        tiles: Array<{ mapX: number; mapY: number; level?: number; sourceTile?: { mapX: number; mapY: number; level?: number } }>,
    ): void {
        this.worldMap.prefetchWorldMapImageTiles(tiles);
    }

    clearWorldMapImages(): void {
        this.worldMap.clearWorldMapImages();
    }

    /**
     * Process a WORLDENTITY_INFO packet — per-tick world entity lifecycle update.
     *
     * Matches OSRS WorldEntityUpdateParser:
     *  1. Truncation: entities beyond oldCount in the previous active list are despawned.
     *  2. Per-entity update: 0=despawn, 1=no change, 2=queuePosition, 3=setPosition.
     *  3. Mask updates (animation, action mask) applied per entity.
     *  4. New spawns appended (scene data already loaded via REBUILD_WORLDENTITY).
     */
    private handleWorldEntityInfo(payload: WorldEntityInfoPayload): void {
        const prev = this.activeWorldEntityIds;
        const { oldCount, oldUpdates, newSpawns } = payload;
        this.finishReplacedWorldEntities();
        const despawn = (entityIndex: number) => {
            const replacements = this.replacementsFor(entityIndex, newSpawns);
            if (replacements.length > 0) {
                this.replacedWorldEntities.set(entityIndex, { replacements, until: Date.now() + 5000 });
            } else {
                this.despawnWorldEntity(entityIndex);
            }
        };

        // Phase 1: Truncation — despawn entities beyond oldCount
        for (let i = oldCount; i < prev.length; i++) {
            despawn(prev[i]);
        }

        // Phase 2: Process updates for surviving old entities
        const next: number[] = [];
        for (let i = 0; i < oldCount; i++) {
            const entityId = prev[i];
            const upd = oldUpdates[i];
            if (upd.updateType === 0) {
                despawn(entityId);
                continue;
            }

            next.push(entityId);

            const entity = this.worldViewManager.getWorldEntity(entityId);
            if (entity && upd.updateType >= 2 && upd.positionDelta) {
                const target =
                    entity.pendingPathStepCount === 0
                        ? entity.position
                        : entity.pathSteps[0].position;
                const newPos = {
                    x: target.x + upd.positionDelta.x,
                    y: target.y + upd.positionDelta.y,
                    z: target.z + upd.positionDelta.z,
                    orientation: (target.orientation + upd.positionDelta.orientation) & 2047,
                };
                if (upd.updateType === 2) {
                    entity.queuePosition(newPos, getClientCycle() | 0);
                } else {
                    entity.setPosition(newPos);
                }
            }

            if (entity && upd.mask) {
                this.applyWorldEntityMask(entityId, entity, upd.mask);
            }
        }

        // Phase 3: Register new spawns (scene data already loaded via REBUILD_WORLDENTITY). One
        // reusing a replaced boat's index has already rebuilt its scene in place.
        for (const spawn of newSpawns) {
            this.replacedWorldEntities.delete(spawn.entityIndex);
            next.push(spawn.entityIndex);

            const entity = this.worldViewManager.getWorldEntity(spawn.entityIndex);
            if (entity) {
                entity.drawMode = spawn.drawMode;
                if (spawn.position) {
                    entity.setPosition(spawn.position);
                }
                if (spawn.mask) {
                    this.applyWorldEntityMask(spawn.entityIndex, entity, spawn.mask);
                }
            }
        }

        this.activeWorldEntityIds = next;
    }

    private applyWorldEntityMask(
        entityIndex: number,
        entity: import("./worldview/WorldEntity").WorldEntity,
        mask: import("../network/ServerConnection").WorldEntityMaskPayload,
    ): void {
        if (mask.actionMask !== undefined) {
            entity.actionMask = mask.actionMask;
        }
        if (mask.animationId !== undefined) {
            const animId = mask.animationId === 0xffff ? -1 : mask.animationId;
            entity.sequenceAnimationId = animId;
            entity.sequenceFrame = mask.sequenceFrame ?? 0;

            const animator = (this.renderer as any)?.worldEntityAnimator;
            if (animator && typeof animator.setSequenceAnimation === "function") {
                animator.setSequenceAnimation(
                    entityIndex,
                    animId,
                    entity.configId,
                    getClientCycle(),
                );
            }
        }
    }

    /** New spawns within a few tiles of where a despawned entity was: its replacements. */
    private replacementsFor(
        entityIndex: number,
        newSpawns: WorldEntityInfoPayload["newSpawns"],
    ): number[] {
        const entity = this.worldViewManager.getWorldEntity(entityIndex);
        if (!entity) return [];
        const near = 8 * 128;
        return newSpawns
            .filter((spawn) => spawn.entityIndex !== entityIndex && spawn.position)
            .filter((spawn) =>
                Math.abs(spawn.position!.x - entity.position.x) <= near &&
                Math.abs(spawn.position!.z - entity.position.z) <= near)
            .map((spawn) => spawn.entityIndex);
    }

    /** Removes replaced boats whose replacement's deck is drawn now (or that waited too long). */
    private finishReplacedWorldEntities(): void {
        for (const [entityIndex, { replacements, until }] of this.replacedWorldEntities) {
            const drawn = replacements.some(
                (replacement) => (this.renderer as any)?.getOverlayMapForEntity?.(replacement) !== undefined,
            );
            if (drawn || Date.now() > until) {
                this.replacedWorldEntities.delete(entityIndex);
                this.despawnWorldEntity(entityIndex);
            }
        }
    }

    private despawnWorldEntity(entityIndex: number): void {
        console.log(`[OsrsClient] Despawning world entity ${entityIndex}`);
        // Before the world view goes: its bounds say which added locs were the boat's.
        if (this.renderer && "clearWorldEntityLocs" in this.renderer) {
            (this.renderer as any).clearWorldEntityLocs(entityIndex);
        }
        if (this.renderer && "clearWorldEntity" in this.renderer) {
            (this.renderer as any).clearWorldEntity(entityIndex);
        }
        if (this.controlledPlayerServerId >= 0) {
            const localEcsIdx = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
            // Only a boat the local player is on takes them off it; other boats come and go.
            if (localEcsIdx !== undefined && this.playerEcs.getWorldViewId(localEcsIdx) === entityIndex) {
                this.playerEcs.setWorldViewId(localEcsIdx, -1);
                this.worldViewManager.removePlayerFromWorldView(entityIndex, localEcsIdx);
            }
        }
    }

    /**
     * Puts the local player in the world view of the boat whose deck scene they stand in, or
     * the main world (-1). The server sends every nearby boat's scene, so being sent a boat
     * doesn't mean being on it; where the player stands decides.
     */
    private syncLocalWorldView(): void {
        if (this.controlledPlayerServerId < 0) return;
        const localEcsIdx = this.playerEcs.getIndexForServerId(this.controlledPlayerServerId);
        const tile = this.playerSyncManager.getServerTile(this.controlledPlayerServerId);
        if (localEcsIdx === undefined || !tile) return;
        const view = this.worldViewManager.findWorldViewAt(tile.tileX, tile.tileY);
        const next = view && view.id !== -1 ? view.id : -1;
        const current = this.playerEcs.getWorldViewId(localEcsIdx);
        if (next === current) return;
        if (current >= 0) this.worldViewManager.removePlayerFromWorldView(current, localEcsIdx);
        this.playerEcs.setWorldViewId(localEcsIdx, next);
        if (next >= 0) this.worldViewManager.addPlayerToWorldView(next, localEcsIdx);
    }

    /**
     * Forget the extra inventories the last session sent: ids no longer count as sent, VM entries
     * the server added are dropped, and the startup-seeded trade/shop/collection ones are put back
     * to their empty seeded state. INV/WORN/BANK keep their objects; the bank counts as unsent
     * until the server sends it again.
     */
    private forgetSentInventories(): void {
        this.serverSentInventoryIds.clear();
        const map = this.cs2Vm?.context?.inventories;
        if (!map) return;
        const seeded = new Map<number, Inventory>([
            [90, this.tradeOfferInventory],
            [90 + 32768, this.tradeOtherOfferInventory],
            [516, this.shopInventory],
            [620, this.collectionInventory],
        ]);
        for (const id of [...map.keys()]) {
            if (id === 93 || id === 94 || id === 95) continue;
            const original = seeded.get(id);
            if (original) {
                original.clear();
                map.set(id, original);
            } else {
                map.delete(id);
            }
        }
    }

    /**
     * Reset all world/game state - used on disconnect/logout to prevent memory leaks.
     * Clears all players, NPCs, widgets, ground items, and other game entities.
     * @param fullReset If true, also clears chat history, vars, and transmit cycles (for full logout to login screen)
     */
    resetWorld(fullReset: boolean = false): void {
        this.continuousMovement?.reset();
        this.freeCamera?.setActive(false);
        if (fullReset) {
            this.modelHighlightManager.reset();
            this.entityOverlayManager.reset();
            this.highlightedAgilityCourse = undefined;
            clientOwnedOps.reset();
        }
        this.mobileChatKeyboard?.hide();
        this.runeLite?.leaveScene();
        console.log(`[OsrsClient] Resetting world state (fullReset=${fullReset})...`);

        // Clear all players
        try {
            this.playerEcs?.reset?.();
        } catch (err) {
            console.warn("[OsrsClient] PlayerEcs reset error:", err);
        }

        // Clear all NPCs
        try {
            this.npcEcs?.reset?.();
        } catch (err) {
            console.warn("[OsrsClient] NpcEcs reset error:", err);
        }
        try {
            this.npcUpdateDecoder?.reset?.();
        } catch (err) {
            console.warn("[OsrsClient] NpcUpdateDecoder reset error:", err);
        }
        this.lastNpcDecodeBase = undefined;
        this.npcInstances.clearLocal();

        // Clear widgets
        try {
            this.widgetManager?.clear?.();
        } catch (err) {
            console.warn("[OsrsClient] WidgetManager clear error:", err);
        }
        this.customInterfaces?.resetSession();
        this.serverSubInterfaces.clear();
        this.logoutTabMount = undefined;
        this.forgetChatboxQuestion();
        this.forgetSentInventories();

        // Clear ground items
        if (this.removedLogs) this.removedLogs.length = 0;
        this.burningLogMeshes.clear();
        try {
            this.groundItems?.clear?.();
        } catch (err) {
            console.warn("[OsrsClient] GroundItemStore clear error:", err);
        }

        // Clear animation controller state
        try {
            this.playerAnimController?.reset?.();
        } catch (err) {
            console.warn("[OsrsClient] PlayerAnimController reset error:", err);
        }

        // Clear map data
        this.activeWorldEntityIds = [];
        this.replacedWorldEntities.clear();
        try {
            (this.renderer as any)?.clearAllWorldEntities?.();
        } catch (err) {
            console.warn("[OsrsClient] Renderer clearAllWorldEntities error:", err);
        }

        try {
            this.renderer?.clearMaps();
        } catch (err) {
            console.warn("[OsrsClient] Renderer clearMaps error:", err);
        }

        // Clear projectiles. Through the getter: the WebGPU renderer keeps its manager elsewhere,
        // and one left holding the old client clock froze every projectile after a relog (#1862).
        try {
            this.renderer?.getProjectileManager()?.clear();
        } catch (err) {
            console.warn("[OsrsClient] ProjectileManager clear error:", err);
        }

        // Clear GFX/spot animations. The WebGPU renderer keeps its manager elsewhere too.
        try {
            const renderer = this.renderer as any;
            (renderer?.gfxManager ?? renderer?.getActorGfxManager?.())?.clear?.();
        } catch (err) {
            console.warn("[OsrsClient] GfxManager clear error:", err);
        }

        // Reset controlled player ID
        this.controlledPlayerServerId = -1;
        this.lastPlayerSyncLocalIndex = -1;
        this.localPlayerIsAdmin = false;

        // Clear menus
        try {
            this.menuState?.reset?.();
        } catch {}

        // Clear ClientState (selected spell/item, base coords, etc.)
        try {
            ClientState.reset();
        } catch (err) {
            console.warn("[OsrsClient] ClientState reset error:", err);
        }

        // Stop all audio playback (but don't dispose - will reuse for login music)
        try {
            this.musicSystem?.stop?.();
        } catch (err) {
            console.warn("[OsrsClient] MusicSystem stop error:", err);
        }

        // Stop all ambient sounds
        try {
            this.soundEffectSystem?.stopAllAmbientSounds?.();
        } catch (err) {
            console.warn("[OsrsClient] SoundEffectSystem stopAllAmbientSounds error:", err);
        }

        // Clear renderer caches to prevent memory leaks
        try {
            this.renderer?.clearSessionCaches?.();
        } catch (err) {
            console.warn("[OsrsClient] Renderer clearSessionCaches error:", err);
        }

        // Full reset only - clear persistent session state when going back to login screen
        if (fullReset) {
            this.friendLoginUpdates.clear();
            // Clear chat history to prevent memory leak across sessions
            try {
                chatHistory.clear();
            } catch (err) {
                console.warn("[OsrsClient] ChatHistory clear error:", err);
            }
            // Live sets walk again before every logout; a dropped connection doesn't get that far.
            interactionModes.clear();
            npcOpsVisibility.clear();
            groundObjOpsVisibility.clear();

            // Clear the last account's varps and transient varcs, keeping persistent client
            // preferences loaded: the next login only sends its non-zero varps, so anything
            // left over would show as that account's (a home teleport cooldown, say).
            // Camera zoom bounds are reseeded by the login root bootstrap script.
            try {
                this.varManager?.resetForLogout?.();
            } catch (err) {
                console.warn("[OsrsClient] VarManager clear error:", err);
            }
            this.settings.tapToDrop = false;
            ClientState.shiftClickDrop = false;

            // Reset transmit cycles (var/stat/inv change tracking)
            try {
                resetTransmitCycles();
                // Update instance reference to point to the new global singleton
                this.transmitCycles = getTransmitCycles();
            } catch (err) {
                console.warn("[OsrsClient] resetTransmitCycles error:", err);
            }
        }

        console.log("[OsrsClient] World state reset complete");
    }

    /**
     * Dispose of all resources held by the client.
     * Call this on HMR/fast refresh to prevent audio leaks.
     */
    dispose(): void {
        document.body.classList.remove("map-editor-launching");
        console.log("[OsrsClient] Disposing...");
        try {
            this.renderer?.stop();
        } catch {}
        this.scriptRetryGeneration++;
        this.pendingScriptRetries.clear();
        const subscriptions = [
            ...this.serverSubscriptions.splice(0),
            this.unsubscribeWidgetEvents,
            this.unsubscribeNpcInfo,
            this.unsubscribeNpcSpecificEffects,
            this.unsubscribeCombat,
            this.unsubscribePlayerSync,
            this.unsubscribeSpot,
            this.unsubscribeSound,
            this.unsubscribePlaySong,
            this.unsubscribePlayJingle,
            this.unsubscribeSpellResults,
            this.unsubscribePathDebug,
            this.unsubscribeGroundItems,
            this.unsubscribeChatMessages,
            this.unsubscribeFriendsChat,
            this.unsubscribeClans,
            this.unsubscribeSkills,
            this.unsubscribeRunEnergy,
            this.unsubscribeNotifications,
        ];
        for (const unsubscribe of subscriptions) {
            try {
                unsubscribe?.();
            } catch {}
        }
        this.cancelPendingLoginMusicStart();
        this.varcPersistence.dispose();
        if (this.js5SweepTimer !== undefined) {
            clearInterval(this.js5SweepTimer);
            this.js5SweepTimer = undefined;
        }
        this.js5Coordinator?.close();
        this.js5Coordinator = undefined;
        // Persist fetches from the last sweep window before tearing down.
        if (this.js5 && this.loadedCache) {
            const persistence = getSparsePersistence(this.loadedCache);
            if (persistence) {
                persistence.sweep(this.js5.store.presence);
                persistence.flush();
            }
        }
        this.js5 = undefined;

        // Reset world state first (full reset on dispose)
        this.resetWorld(true);
        try {
            this.varManager?.clear?.();
        } catch {}

        // Dispose audio systems (stops playback, closes AudioContext, removes listeners)
        if (this.musicSystem) {
            this.musicSystem.dispose();
            this.musicSystem = undefined;
        }
        if (this.soundEffectSystem) {
            this.soundEffectSystem.dispose();
            this.soundEffectSystem = undefined;
        }

        this.clearMinimapImageUrls();
        this.clearWorldMapImages();

        console.log("[OsrsClient] Disposed");
    }
}
