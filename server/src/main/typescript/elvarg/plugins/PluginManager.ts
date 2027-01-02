import { isFreeToPlayWorld, normalizePluginName, pluginConfigKey, type ScopedPluginSettings } from "../game/definition/WorldPluginConfig";
import { CacheDefinitions } from "../game/cache/CacheDefinitions";
import { ItemDefinition } from "../game/definition/ItemDefinition";
import { ObjectDefinition } from "../game/definition/ObjectDefinition";
import { PlayerSave } from "../game/entity/impl/player/persistence/PlayerSave";
import { ContentApi } from "../net/http/ContentApi";
import { CustomInterfaceRegistry } from "../game/interfaces/CustomInterfaceRegistry";
import * as fs from "fs";
import * as path from "path";
import { GameConstants, WorldProfileConflictError } from "../game/GameConstants";
import { SavesUnavailableError } from "../game/entity/impl/player/persistence/PlayerPersistence";
import { PluginContext } from "./PluginContext";
import { isMembersWorld, readWorldConfig } from "../game/definition/WorldDefinition";
import {
  CORE_CONFIG_DECLARATIONS,
  ConfigOptionDeclaration,
  checkConfigValue,
  validateDeclaration,
} from "../game/definition/WorldSettingDeclarations";
import { PlayerRights } from "../game/model/rights/PlayerRights";
import { MapRegionReplacementManager } from "../game/collision/MapRegionReplacementManager";
import { DefinitionLoader } from "../game/definition/loader/DefinitionLoader";
import { ShopManager } from "../game/model/container/shop/ShopManager";
import { WeaponProfiles } from "../game/content/combat/WeaponProfile";
import { CombatSpecial } from "../game/content/combat/CombatSpecial";
import { NpcInteractionDefinitionLoader } from "../game/definition/loader/impl/NpcInteractionDefinitionLoader";
import { NpcInteractionManager } from "../game/entity/impl/npc/NpcInteractionManager";
import { MultiChatboxPrompt } from "../game/model/menu/MultiChatboxPrompt";
import {
  PluginApi,
  PluginCanAttackEvent,
  PluginCanAttackDecision,
  PluginCanDrinkEvent,
  PluginCanEatEvent,
  PluginCanEquipEvent,
  PluginCanUseItemEvent,
  PluginCanGainExperienceEvent,
  PluginCanSpawnNpcEvent,
  PluginCanStockItemEvent,
  PluginPrayerDisabledEvent,
  PluginSpecialAttackDisabledEvent,
  PluginFiremakingBlockedEvent,
  PluginCanTeleportEvent,
  PluginCanLogoutEvent,
  PluginGroundItemInteractionEvent,
  PluginItemActionEvent,
  PluginModule,
  PluginItemOnGroundItemEvent,
  PluginItemOnItemEvent,
  PluginItemUseFilter,
  PluginItemActionOptions,
  PluginObjectInteractionOptions,
  PluginItemOnNpcEvent,
  PluginItemOnPlayerEvent,
  PluginItemOnObjectEvent,
  PluginSpellOnObjectEvent,
  PluginSpellOnNpcEvent,
  PluginSpellOnItemEvent,
  PluginSpellCastEvent,
  PluginNpcDeathEvent,
  PluginNpcDeathAnimationEvent,
  PluginNpcBeforeDeathEvent,
  PluginNpcHitModifyEvent,
  PluginNpcImmuneEvent,
  PluginPlayerHitModifyEvent,
  PluginNpcAggressionToleranceEvent,
  PluginNpcInteractionEvent,
  PluginWorldEntityInteractionEvent,
  PluginNpcAttackOptionEvent,
  PluginNpcInteractionDefinition,
  PluginNpcDialogueContext,
  PluginNpcDialogueConditionEvent,
  PluginZone,
  PluginZoneEvent,
  PluginNpcSpawnDefinition,
  PluginObjectRouteEvent,
  PluginWalkRouteEvent,
  PluginNpcRouteEvent,
  PluginObjectInteractionEvent,
  PluginPlayerDefeatedEvent,
  PluginPathBlockedEvent,
  PluginPlayerProcessEvent,
  PluginPlayerLevelUpEvent,
  PluginExperienceGainedEvent,
  PluginCustomEventName,
  PluginPlayerPathBlockedEvent,
  PluginCommandEvent,
  PluginCommandRights,
  PluginActiveRegionsEvent,
  PluginPlayerDisconnectEvent,
  PluginPlayerLoginEvent,
  PluginLoginConnection,
  PluginLoginExtension,
  PluginPlayerMapSquareChangeEvent,
  PluginPlayerLocationChangeEvent,
  PluginServerLifecycleEvent,
  PluginFriendEvent,
  PluginRegionLoadedEvent,
  PluginSpellDisabledEvent,
  PluginSpellRuneBypassEvent,
  PluginCanTradeEvent,
  PluginTradeRequestEvent,
  PluginTradeCompletedEvent,
  PluginPlayerFollowEvent,
  PluginPlayerAttackEvent,
  PluginCanBankEvent,
  PluginCanBankItemEvent,
  PluginCanShopEvent,
  PluginShouldDropItemsOnDeathEvent,
  PluginShouldKeepItemOnDeathEvent,
  PluginPlayerDeathItemDropEvent,
  PluginPlayerDeathDropsEvent,
  PluginPlayerDeathEvent,
  PluginPlayerBeforeDeathEvent,
  PluginPlayerOptionEvent,
  PluginPlayerDealtDamageEvent,
  PluginCombatHitPrepareEvent,
  PluginCombatHitRollEvent,
  PluginCombatHitDamageEvent,
  PluginAttackTimingEvent,
  PluginAnimationStallEvent,
  PluginAttackSpeedEvent,
  PluginCombatHitResolvedEvent,
  PluginCombatAttackDistanceEvent,
  PluginCanUnequipEvent,
  PluginCombatDamageProvider,
  PluginCombatEngine,
  PluginCombatMethodResolver,
  PluginCombatSpecialDefinition,
  PluginCoreApi,
  PluginItemDropEvent,
  PluginButtonClickEvent,
  PluginInterfaceActionClickEvent,
  PluginBonusEvent,
  PluginBonusProvider,
  PluginRangedAmmoHandler,
  PluginRangedAmmoResolver,
  PluginRangedAmmoRecovery,
  PluginRangedCombatModifier,
  PluginSpellRuneSource,
  PluginNpcCombatMethodProvider,
  PluginNpcCombatMethodProviderEntry,
  PluginPlayerLogoutEvent,
  PluginSocialPacketEvent,
} from "./PluginTypes";
import { lazyRequire } from "../util/LazyRequire";

// Game modules this file reaches lazily (they import the plugin manager); each resolved once.
const getEquipmentClass = lazyRequire(() => require("../game/model/container/impl/Equipment").Equipment);
const getNpcClass = lazyRequire(() => require("../game/entity/impl/npc/NPC").NPC);
const getNpcSpawnLineage = lazyRequire(() => require("../game/entity/impl/npc/NpcSpawnLineage").NpcSpawnLineage);
const getLocationClass = lazyRequire(() => require("../game/model/Location").Location);
const getWorldClass = lazyRequire(() => require("../game/World").World);

type PluginHook<T> = {
  pluginName: string;
  profileName?: string;
  handlerName?: string | ((event: T) => string);
  handler: (event: T) => void;
};

export { normalizePluginName } from "../game/definition/WorldPluginConfig";

export function pluginNameFromFile(pluginPath: string): string {
  return path.basename(pluginPath).replace(/\.plugin\.js$/i, "");
}

/**
 * Whether a plugin is switched on: world.json `plugins` by exported name, then by file name,
 * then the legacy disabledPlugins default, then the plugin's own `enabled` (default on).
 * Shared by the loader and the world config catalog so they cannot disagree.
 */
export function resolvePluginEnabled(
  switches: Map<string, boolean>,
  defaultEnabled: boolean | undefined,
  exportedName: string,
  fileName: string,
  pluginEnabled: boolean | undefined
): boolean {
  return (
    switches.get(normalizePluginName(exportedName)) ??
    switches.get(normalizePluginName(fileName)) ??
    defaultEnabled ??
    pluginEnabled !== false
  );
}

function isPluginCustomEventName(value: unknown): value is PluginCustomEventName {
  return typeof value === "string" && /^[^:\s]+:[^:\s]+$/.test(value);
}

type PluginLoadCandidate = {
  pluginPath: string;
  plugin: PluginModule;
  pluginName: string;
  dependsOn: string[];
  deferredApi?: PluginApi;
};

type PluginPerfEventStat = {
  calls: number;
  errors: number;
  totalNs: bigint;
  maxNs: bigint;
  recentDurationsNs: bigint[];
};

type PluginPerfStat = {
  calls: number;
  errors: number;
  totalNs: bigint;
  maxNs: bigint;
  maxEventName: string;
  maxHandlerName: string;
  events: Map<string, PluginPerfEventStat>;
};

type ObjectInteractionHook = PluginHook<PluginObjectInteractionEvent> & { order: number };

/** PlayerRights names world.json "commands:permissions" accepts, mapped to their rights ids. */
const COMMAND_PERMISSION_RIGHTS: Record<string, number> = {
  NONE: PlayerRights.NONE.getId(),
  MODERATOR: PlayerRights.MODERATOR.getId(),
  ADMINISTRATOR: PlayerRights.ADMINISTRATOR.getId(),
  OWNER: PlayerRights.OWNER.getId(),
  DEVELOPER: PlayerRights.DEVELOPER.getId(),
};

function applyPluginRegionReplacement(
  pluginName: string,
  regionId: number,
  result: { source: string; terrainBytes: number; objectBytes: number; objectCount: number }
): void {
  let clippingReloaded = false;
  try {
    const collisionModule = require("../game/collision/RegionManager");
    clippingReloaded =
      collisionModule?.RegionManager?.reloadRegion?.(regionId) === true;
  } catch (reloadErr) {
    console.error(
      `[plugins] ${pluginName} failed to reload clipping for region ${regionId}`,
      reloadErr
    );
  }

  let streamedPlayers = 0;
  try {
    const worldModule = require("../game/World");
    const World = worldModule?.World;
    if (World?.getPlayers && World?.isPlayerSessionConnected) {
      const players = World.getPlayers();
      players?.forEach?.((player: any) => {
        if (!player || !World.isPlayerSessionConnected(player)) {
          return;
        }
        if (MapRegionReplacementManager.sendReplacementToPlayer(player, regionId)) {
          streamedPlayers++;
        }
      });
    }
  } catch (streamErr) {
    console.error(
      `[plugins] ${pluginName} failed to stream region replacement ${regionId}`,
      streamErr
    );
  }

  console.info(`[plugins] ${pluginName} replaced map region`, {
    regionId,
    source: result.source,
    terrainBytes: result.terrainBytes,
    objectBytes: result.objectBytes,
    objectCount: result.objectCount,
    clippingReloaded,
    streamedPlayers,
  });
}

export class PluginManager {
  private static readonly PERF_EVENT_SAMPLE_LIMIT = 128;
  public static readonly MAX_PLUGIN_DEPTH = 2;
  private static initialized = false;
  private static loadedPlugins: string[] = [];
  /** The files whose register() succeeded, and the directory loadFromDirectory loaded them from. */
  private static loadedPluginFiles = new Set<string>();
  private static loadedDirectory: string | null = null;
  private static lastPersistenceOverride: string | null = null;
  private static loginExtensionFactory?: { pluginName: string; factory: (connection: PluginLoginConnection) => PluginLoginExtension | undefined };
  private static loginHooks: PluginHook<PluginPlayerLoginEvent>[] = [];
  private static locationChangeHooks: PluginHook<PluginPlayerLocationChangeEvent>[] = [];
  private static mapSquareChangeHooks: PluginHook<PluginPlayerMapSquareChangeEvent>[] = [];
  private static disconnectHooks: PluginHook<PluginPlayerDisconnectEvent>[] = [];
  private static logoutHooks: PluginHook<PluginPlayerLogoutEvent>[] = [];
  private static socialPacketHooks: PluginHook<PluginSocialPacketEvent>[] = [];
  private static serverStartupHooks: PluginHook<PluginServerLifecycleEvent>[] = [];
  private static serverShutdownHooks: PluginHook<PluginServerLifecycleEvent>[] = [];
  private static friendAddHooks: PluginHook<PluginFriendEvent>[] = [];
  private static friendRemoveHooks: PluginHook<PluginFriendEvent>[] = [];
  private static playerProcessHooks: PluginHook<PluginPlayerProcessEvent>[] = [];
  private static playerLevelUpHooks: PluginHook<PluginPlayerLevelUpEvent>[] = [];
  private static experienceGainedHooks: PluginHook<PluginExperienceGainedEvent>[] = [];
  private static ownedCombatSpecials = new WeakMap<CombatSpecial, string>();
  private static customEventHooks = new Map<
    PluginCustomEventName,
    PluginHook<any>[]
  >();
  private static regionLoadedHooks: PluginHook<PluginRegionLoadedEvent>[] = [];
  private static activeRegionsHooks: PluginHook<PluginActiveRegionsEvent>[] = [];
  private static pathBlockedHooks: PluginHook<PluginPathBlockedEvent>[] = [];
  private static objectRouteHooks: PluginHook<PluginObjectRouteEvent>[] = [];
  private static walkRouteHooks: PluginHook<PluginWalkRouteEvent>[] = [];
  private static npcRouteHooks: PluginHook<PluginNpcRouteEvent>[] = [];
  private static objectInteractionHooks: ObjectInteractionHook[] = [];
  private static objectHooksById = new Map<string, ObjectInteractionHook[]>();
  private static objectHooksByName = new Map<string, ObjectInteractionHook[]>();
  private static nextObjectHookOrder = 0;
  /** Added to a named object fallback's order, so it runs after every other object hook. */
  private static readonly OBJECT_FALLBACK_ORDER = 1_000_000_000;
  private static npcInteractionHooks: PluginHook<PluginNpcInteractionEvent>[] = [];
  private static beforeNpcInteractionHooks: PluginHook<PluginNpcInteractionEvent>[] = [];
  private static beforeObjectInteractionHooks: PluginHook<PluginObjectInteractionEvent>[] = [];
  /** Main-world locs used from a boat deck from further than usual, by id (setDeckReach). */
  public static readonly deckReach = new Map<number, number>();
  /** Main-world loc names usable from a boat deck (setUsableFromDeck). */
  public static readonly usableFromDeck = new Set<string | number>();
  private static worldEntityInteractionHooks: PluginHook<PluginWorldEntityInteractionEvent>[] = [];
  private static npcAttackOptionHooks: PluginHook<PluginNpcAttackOptionEvent>[] = [];
  /**
   * `onAnyNpcInteraction` hooks. Kept apart from the id/name hooks so a generic
   * transcript handler (e.g. NpcDialogues) never outruns a specific plugin that
   * owns that NPC, regardless of plugin load order.
   */
  private static npcAnyInteractionHooks: PluginHook<PluginNpcInteractionEvent>[] = [];
  private static npcDialogueVariantHooks: Array<{
    pluginName: string;
    handler: (event: PluginNpcDialogueContext) => string | { page?: string; variant: string } | null | undefined;
  }> = [];
  private static npcDialogueConditionHooks: Array<{
    pluginName: string;
    handler: (event: PluginNpcDialogueConditionEvent) => boolean | null | undefined;
  }> = [];
  private static npcDeathHooks: PluginHook<PluginNpcDeathEvent>[] = [];
  private static npcDeathAnimationHooks: PluginHook<PluginNpcDeathAnimationEvent>[] = [];
  private static npcBeforeDeathHooks: PluginHook<PluginNpcBeforeDeathEvent>[] = [];
  private static playerBeforeDeathHooks: PluginHook<PluginPlayerBeforeDeathEvent>[] = [];
  private static npcHitModifyHooks: PluginHook<PluginNpcHitModifyEvent>[] = [];
  /** How many of npcHitModifyHooks (at its front) were registered with stage "base". */
  private static npcHitModifyBaseCount = 0;
  /** By NPC id, so that a hit on any other NPC costs one map miss. */
  private static npcImmuneHooks = new Map<number, PluginHook<PluginNpcImmuneEvent>[]>();
  private static playerHitModifyHooks: PluginHook<PluginPlayerHitModifyEvent>[] = [];
  private static zoneHooks: Array<{
    pluginName: string;
    zone: PluginZone;
    onEnter?: (event: PluginZoneEvent) => void;
    onExit?: (event: PluginZoneEvent) => void;
  }> = [];
  private static activeZonesByPlayer = new WeakMap<any, Set<number>>();
  private static canAttackHooks: PluginHook<PluginCanAttackEvent>[] = [];
  private static canTeleportHooks: PluginHook<PluginCanTeleportEvent>[] = [];
  private static canLogoutHooks: PluginHook<PluginCanLogoutEvent>[] = [];
  private static canEatHooks: PluginHook<PluginCanEatEvent>[] = [];
  private static firemakingBlockedHooks: PluginHook<PluginFiremakingBlockedEvent>[] = [];
  private static canDrinkHooks: PluginHook<PluginCanDrinkEvent>[] = [];
  private static canTradeHooks: PluginHook<PluginCanTradeEvent>[] = [];
  private static tradeRequestHooks: PluginHook<PluginTradeRequestEvent>[] = [];
  private static tradeCompletedHooks: PluginHook<PluginTradeCompletedEvent>[] = [];
  private static playerFollowHooks: PluginHook<PluginPlayerFollowEvent>[] = [];
  private static playerAttackHooks: PluginHook<PluginPlayerAttackEvent>[] = [];
  private static canBankHooks: PluginHook<PluginCanBankEvent>[] = [];
  private static canBankItemHooks: PluginHook<PluginCanBankItemEvent>[] = [];
  private static canShopHooks: PluginHook<PluginCanShopEvent>[] = [];
  private static shouldDropItemsOnDeathHooks: PluginHook<PluginShouldDropItemsOnDeathEvent>[] = [];
  private static shouldKeepItemOnDeathHooks: PluginHook<PluginShouldKeepItemOnDeathEvent>[] = [];
  private static playerDeathItemDropHooks: PluginHook<PluginPlayerDeathItemDropEvent>[] = [];
  private static playerDeathDropsHooks: PluginHook<PluginPlayerDeathDropsEvent>[] = [];
  private static canEquipHooks: PluginHook<PluginCanEquipEvent>[] = [];
  private static canUseItemHooks: PluginHook<PluginCanUseItemEvent>[] = [];
  private static canGainExperienceHooks: PluginHook<PluginCanGainExperienceEvent>[] = [];
  private static canSpawnNpcHooks: PluginHook<PluginCanSpawnNpcEvent>[] = [];
  private static canStockItemHooks: PluginHook<PluginCanStockItemEvent>[] = [];
  private static prayerDisabledHooks: PluginHook<PluginPrayerDisabledEvent>[] = [];
  private static specialAttackDisabledHooks: PluginHook<PluginSpecialAttackDisabledEvent>[] = [];
  private static canUnequipHooks: PluginHook<PluginCanUnequipEvent>[] = [];
  private static playerDeathHooks: PluginHook<PluginPlayerDeathEvent>[] = [];
  private static playerOptionHooks: PluginHook<PluginPlayerOptionEvent>[] = [];
  private static playerDealtDamageHooks: PluginHook<PluginPlayerDealtDamageEvent>[] = [];
  private static combatHitPrepareHooks: PluginHook<PluginCombatHitPrepareEvent>[] = [];
  private static combatHitRollHooks: PluginHook<PluginCombatHitRollEvent>[] = [];
  private static combatHitDamageHooks: PluginHook<PluginCombatHitDamageEvent>[] = [];
  private static attackTimingHooks: PluginHook<PluginAttackTimingEvent>[] = [];
  private static animationStallHooks: PluginHook<PluginAnimationStallEvent>[] = [];
  private static attackSpeedHooks: PluginHook<PluginAttackSpeedEvent>[] = [];
  private static combatHitResolvedHooks: PluginHook<PluginCombatHitResolvedEvent>[] = [];
  private static combatAttackDistanceHooks: PluginHook<PluginCombatAttackDistanceEvent>[] = [];
  private static spellDisabledHooks: PluginHook<PluginSpellDisabledEvent>[] = [];
  private static spellRuneBypassHooks: PluginHook<PluginSpellRuneBypassEvent>[] = [];
  private static npcAggressionToleranceHooks: PluginHook<PluginNpcAggressionToleranceEvent>[] = [];
  private static playerDefeatedHooks: PluginHook<PluginPlayerDefeatedEvent>[] = [];
  private static itemOnObjectHooks: PluginHook<PluginItemOnObjectEvent>[] = [];
  /** Item-on-object handlers registered with `before`: run ahead of every other handler. */
  private static itemOnObjectBeforeHooks: PluginHook<PluginItemOnObjectEvent>[] = [];
  /** Item-on-object handlers registered with `fallback`: run when no other handler took the use. */
  private static itemOnObjectFallbackHooks: PluginHook<PluginItemOnObjectEvent>[] = [];
  private static itemOnItemHooks: PluginHook<PluginItemOnItemEvent>[] = [];
  private static itemOnNpcHooks: PluginHook<PluginItemOnNpcEvent>[] = [];
  private static itemOnNpcFallbackHooks: PluginHook<PluginItemOnNpcEvent>[] = [];
  private static itemOnPlayerHooks: PluginHook<PluginItemOnPlayerEvent>[] = [];
  private static itemOnGroundItemHooks: PluginHook<PluginItemOnGroundItemEvent>[] =
    [];
  private static spellOnObjectHooks: PluginHook<PluginSpellOnObjectEvent>[] = [];
  private static spellOnNpcHooks: PluginHook<PluginSpellOnNpcEvent>[] = [];
  private static spellOnItemHooks: PluginHook<PluginSpellOnItemEvent>[] = [];
  private static spellCastHooks: PluginHook<PluginSpellCastEvent>[] = [];
  private static groundItemInteractionHooks: PluginHook<PluginGroundItemInteractionEvent>[] =
    [];
  private static groundItemPickupHooks: (PluginHook<PluginGroundItemInteractionEvent> & { atCast: boolean })[] = [];
  private static itemActionHooks: PluginHook<PluginItemActionEvent>[] = [];
  /** Named item actions registered with `fallback`: run when no other handler took the click. */
  private static itemActionFallbackHooks: PluginHook<PluginItemActionEvent>[] = [];
  private static itemDropHooks: PluginHook<PluginItemDropEvent>[] = [];
  private static buttonClickHooks: PluginHook<PluginButtonClickEvent>[] = [];
  private static interfaceActionClickHooks: PluginHook<PluginInterfaceActionClickEvent>[] =
    [];
  /** Buttons that answer "Please finish what you are doing first." while the player is locked (refuseWhileBusy). */
  private static busyRefusalButtons = new Set<number>();
  private static commandHooks: PluginHook<PluginCommandEvent>[] = [];
  private static commandHandlersByBase = new Map<
    string,
    (PluginHook<PluginCommandEvent> & { description: string })[]
  >();
  /** Lowest rights id each command was registered with. Null means anyone may run it. */
  private static commandRights = new Map<string, number | null>();
  /** Lowest rights id a plugin has overridden a command to, taking priority over registration. */
  private static commandRightsOverrides = new Map<string, number | null>();
  private static commandPermissionsCache: Map<string, number> | null = null;
  private static combatEngine: PluginCombatEngine | null = null;
  private static combatEngineOwner: string | null = null;
  private static combatDamageProvider: PluginCombatDamageProvider | null = null;
  private static combatDamageProviderOwner: string | null = null;
  private static bonusProviders: Array<{ pluginName: string; provider: PluginBonusProvider }> = [];
  private static rangedAmmoResolvers: Array<{ pluginName: string; resolver: PluginRangedAmmoResolver }> = [];
  private static rangedAmmoHandlers: Array<{ pluginName: string; handler: PluginRangedAmmoHandler }> = [];
  private static rangedAmmoRecoveries: Array<{ pluginName: string; recovery: PluginRangedAmmoRecovery }> = [];
  private static spellRuneSources: Array<{ pluginName: string; source: PluginSpellRuneSource }> = [];
  private static rangedCombatModifiers: Array<{ pluginName: string; modifier: PluginRangedCombatModifier }> = [];
  private static combatMethodResolvers: PluginCombatMethodResolver[] = [];
  private static npcCombatMethodProviders: PluginNpcCombatMethodProviderEntry[] = [];
  private static pluginPerfEnabled = false;
  private static pluginPerfStats = new Map<string, PluginPerfStat>();
  private static pluginCoreApi: PluginCoreApi | null = null;
  private static pluginConfigCache: Record<string, unknown> | null = null;
  private static pluginConfigDeclarations = new Map<
    string,
    { owner: string; decl: ConfigOptionDeclaration }
  >();

  private static executeHook<T>(
    hook: PluginHook<T>,
    event: T,
    errorLabel: string,
    profileEventName: string
  ): void {
    const previousPlugin = PluginContext.enter(hook.pluginName);
    if (!PluginManager.pluginPerfEnabled) {
      try {
        hook.handler(event);
      } catch (err) {
        console.error(`[plugins] ${errorLabel} hook failed (${hook.pluginName})`, err);
      } finally {
        PluginContext.exit(previousPlugin);
      }
      return;
    }

    let handlerName = typeof hook.handlerName === "string"
      ? hook.handlerName
      : hook.handler.name || "anonymous";
    if (typeof hook.handlerName === "function") {
      try {
        handlerName = hook.handlerName(event);
      } catch {
        // Profiling metadata must not prevent the registered hook from running.
      }
    }
    const start = process.hrtime.bigint();
    let failed = false;
    try {
      hook.handler(event);
    } catch (err) {
      failed = true;
      console.error(`[plugins] ${errorLabel} hook failed (${hook.pluginName})`, err);
    } finally {
      PluginContext.exit(previousPlugin);
      PluginManager.recordHookTiming(
        hook.profileName ?? hook.pluginName,
        profileEventName,
        process.hrtime.bigint() - start,
        failed,
        handlerName
      );
    }
  }

  /**
   * Runs one Area method the way hooks run: timed under pluginperf against the plugin that
   * registered the area, and a throw is logged instead of escaping into the actor's tick
   * (which logs a player out). Fixed args rather than a closure: this sits on per-pair paths.
   */
  public static callArea(area: any, method: string, a?: any, b?: any, c?: any): any {
    const previousPlugin = PluginContext.enter(area.pluginName ?? null);
    if (!PluginManager.pluginPerfEnabled) {
      try {
        return area[method](a, b, c);
      } catch (err) {
        console.error(`[plugins] area ${method} failed (${area.pluginName ?? area.getName()})`, err);
        return null;
      } finally {
        PluginContext.exit(previousPlugin);
      }
    }

    const start = process.hrtime.bigint();
    let failed = false;
    try {
      return area[method](a, b, c);
    } catch (err) {
      failed = true;
      console.error(`[plugins] area ${method} failed (${area.pluginName ?? area.getName()})`, err);
      return null;
    } finally {
      PluginContext.exit(previousPlugin);
      PluginManager.recordHookTiming(
        area.profileName ?? area.pluginName ?? area.getName(),
        `area:${method}`,
        process.hrtime.bigint() - start,
        failed,
        `${area.constructor?.name || area.getName()}.${method}`
      );
    }
  }

  private static recordHookTiming(
    pluginName: string,
    eventName: string,
    durationNs: bigint,
    failed: boolean,
    handlerName = "anonymous"
  ): void {
    let pluginStat = PluginManager.pluginPerfStats.get(pluginName);
    if (!pluginStat) {
      pluginStat = {
        calls: 0,
        errors: 0,
        totalNs: 0n,
        maxNs: 0n,
        maxEventName: "n/a",
        maxHandlerName: "n/a",
        events: new Map<string, PluginPerfEventStat>(),
      };
      PluginManager.pluginPerfStats.set(pluginName, pluginStat);
    }

    pluginStat.calls++;
    pluginStat.totalNs += durationNs;
    if (pluginStat.calls === 1 || durationNs > pluginStat.maxNs) {
      pluginStat.maxNs = durationNs;
      pluginStat.maxEventName = eventName;
      pluginStat.maxHandlerName = handlerName;
    }
    if (failed) {
      pluginStat.errors++;
    }

    let eventStat = pluginStat.events.get(eventName);
    if (!eventStat) {
      eventStat = {
        calls: 0,
        errors: 0,
        totalNs: 0n,
        maxNs: 0n,
        recentDurationsNs: [],
      };
      pluginStat.events.set(eventName, eventStat);
    }
    eventStat.calls++;
    eventStat.totalNs += durationNs;
    if (durationNs > eventStat.maxNs) {
      eventStat.maxNs = durationNs;
    }
    if (failed) {
      eventStat.errors++;
    }
    PluginManager.pushPerfDurationSample(eventStat.recentDurationsNs, durationNs);
  }

  private static pushPerfDurationSample(samples: bigint[], durationNs: bigint): void {
    if (!Array.isArray(samples)) {
      return;
    }
    if (samples.length >= PluginManager.PERF_EVENT_SAMPLE_LIMIT) {
      samples.shift();
    }
    samples.push(durationNs);
  }

  private static computePercentileNs(samples: bigint[], percentile: number): bigint {
    if (!Array.isArray(samples) || samples.length === 0) {
      return 0n;
    }
    const normalized = Number.isFinite(percentile)
      ? Math.min(1, Math.max(0, percentile))
      : 0.95;
    const sorted = [...samples].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const rank = Math.ceil(normalized * sorted.length) - 1;
    const index = Math.min(sorted.length - 1, Math.max(0, rank));
    return sorted[index] ?? 0n;
  }

  public static setPluginPerformanceProfilingEnabled(enabled: boolean): void {
    PluginManager.pluginPerfEnabled = enabled === true;
  }

  public static isPluginPerformanceProfilingEnabled(): boolean {
    return PluginManager.pluginPerfEnabled;
  }

  public static resetPluginPerformanceStats(): void {
    PluginManager.pluginPerfStats.clear();
  }

  public static getPluginPerformanceSnapshot(limit = 10): Array<{
    pluginName: string;
    calls: number;
    errors: number;
    totalMs: number;
    avgMs: number;
    maxMs: number;
    maxEventName: string;
    maxHandlerName: string;
    topEventName: string;
    topEventCalls: number;
    topEventTotalMs: number;
    topEventAvgMs: number;
    topEventP95Ms: number;
  }> {
    const rows: Array<{
      pluginName: string;
      calls: number;
      errors: number;
      totalMs: number;
      avgMs: number;
      maxMs: number;
      maxEventName: string;
      maxHandlerName: string;
      topEventName: string;
      topEventCalls: number;
      topEventTotalMs: number;
      topEventAvgMs: number;
      topEventP95Ms: number;
    }> = [];

    for (const [pluginName, stat] of PluginManager.pluginPerfStats.entries()) {
      let topEventName = "n/a";
      let topEventStat: PluginPerfEventStat | null = null;
      let topEventTotalNs = 0n;
      let topEventCalls = 0;
      for (const [eventName, eventStat] of stat.events.entries()) {
        if (eventStat.totalNs > topEventTotalNs) {
          topEventName = eventName;
          topEventStat = eventStat;
          topEventTotalNs = eventStat.totalNs;
          topEventCalls = eventStat.calls;
        }
      }

      const totalMs = Number(stat.totalNs) / 1_000_000;
      rows.push({
        pluginName,
        calls: stat.calls,
        errors: stat.errors,
        totalMs,
        avgMs: stat.calls > 0 ? totalMs / stat.calls : 0,
        maxMs: Number(stat.maxNs) / 1_000_000,
        maxEventName: stat.maxEventName,
        maxHandlerName: stat.maxHandlerName,
        topEventName,
        topEventCalls,
        topEventTotalMs: Number(topEventTotalNs) / 1_000_000,
        topEventAvgMs:
          topEventCalls > 0
            ? Number(topEventTotalNs) / 1_000_000 / topEventCalls
            : 0,
        topEventP95Ms:
          topEventStat && topEventStat.recentDurationsNs.length > 0
            ? Number(
                PluginManager.computePercentileNs(
                  topEventStat.recentDurationsNs,
                  0.95
                )
              ) / 1_000_000
            : 0,
      });
    }

    rows.sort((a, b) => b.totalMs - a.totalMs);
    return rows.slice(0, Math.max(1, limit));
  }

  public static loadFromDirectory(
    pluginDirectory = path.join(process.cwd(), "plugins")
  ): void {
    if (PluginManager.initialized) {
      return;
    }
    PluginManager.initialized = true;

    if (
      !fs.existsSync(pluginDirectory) ||
      !fs.statSync(pluginDirectory).isDirectory()
    ) {
      console.info(
        `[plugins] directory not found at ${pluginDirectory}; continuing without plugins`
      );
      return;
    }

    const pluginFiles = PluginManager.discoverPluginFiles(
      pluginDirectory,
      PluginManager.MAX_PLUGIN_DEPTH
    );

    const preview = process.env.TSPS_DEV_PLUGINS;
    const previewFiles = new Set<string>();
    if (preview && process.env.TSPS_RESTARTER === "nodemon") {
      let files: string[] = [];
      try {
        files = PluginManager.discoverPluginFiles(preview, PluginManager.MAX_PLUGIN_DEPTH);
      } catch (error) {
        // The watcher may have retired this build since the runner selected it.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        console.warn("[plugins] Skipping local preview that is no longer available");
      }
      const names = new Set(pluginFiles.map(file => normalizePluginName(pluginNameFromFile(file))));
      for (const file of files) {
        const name = normalizePluginName(pluginNameFromFile(file));
        if (names.has(name)) {
          console.warn(`[plugins] Skipping duplicate plugin ${name}`);
          continue;
        }
        names.add(name);
        previewFiles.add(file);
        pluginFiles.push(file);
      }
    }

    if (pluginFiles.length === 0) {
      console.info(
        `[plugins] no plugin files found in ${pluginDirectory} (max depth ${PluginManager.MAX_PLUGIN_DEPTH})`
      );
      return;
    }

    let disabledCount = 0;

    // The exported name is only known after evaluation; filter by filename first.
    const scopedSettings: ScopedPluginSettings = new Map();
    const { switches, defaultEnabled } = PluginManager.loadPluginSwitches(scopedSettings);
    const switchFor = (name: string) => switches.get(normalizePluginName(name));
    const enabledPluginFiles = pluginFiles.filter((pluginPath) => {
      if (switchFor(pluginNameFromFile(pluginPath)) !== false) {
        return true;
      }
      disabledCount++;
      return false;
    });
    let candidates = PluginManager.collectPluginLoadCandidates(enabledPluginFiles);
    if (previewFiles.size) {
      // Discovery appends previews last. Reserve installed names before a preview can
      // contribute world settings, dependencies or registration hooks.
      const names = new Set<string>();
      candidates = candidates.filter(({ pluginPath, pluginName }) => {
        const name = normalizePluginName(pluginName);
        if (previewFiles.has(pluginPath)) {
          if (names.has(name)) {
            console.warn(`[plugins] Skipping duplicate plugin ${pluginName}`);
            return false;
          }
          console.info(`[plugins] Loading local preview of ${pluginName}`);
        }
        names.add(name);
        return true;
      });
    }
    const knownNames = new Set([
      ...pluginFiles.map((pluginPath) => normalizePluginName(pluginNameFromFile(pluginPath))),
      ...candidates.map((candidate) => normalizePluginName(candidate.pluginName)),
    ]);
    for (const name of switches.keys()) {
      if (!knownNames.has(name)) {
        console.warn(`[plugins] world.json names a plugin that does not exist: ${name}`);
      }
    }
    const membersWorld = isMembersWorld();
    let membersOnlyCount = 0;
    const kept = new Set((membersWorld ? [] : candidates.flatMap((candidate) => candidate.plugin.freeWorldPlugins?.(
      <T>(key: string, defaultValue?: T) => PluginManager.getPluginConfig<T>(key, defaultValue),
    ) ?? [])).map((name) => normalizePluginName(name)));
    const toLoad = candidates.filter((candidate) => {
        // The exported name wins over the filename when they differ.
        const enabled = resolvePluginEnabled(
          switches,
          defaultEnabled,
          candidate.pluginName,
          pluginNameFromFile(candidate.pluginPath),
          candidate.plugin.enabled
        );
        if (!enabled) {
          disabledCount++;
          return false;
        }
        // Members content stays unloaded on a free-to-play world.
        if (!membersWorld && candidate.plugin.members === true && !kept.has(normalizePluginName(candidate.pluginName))) {
          membersOnlyCount++;
          return false;
        }
        return true;
      });
    // Checked before any plugin registers, and only for plugins that will load: a bad or
    // clashing declaration is logged and dropped, it never stops the server.
    const acceptedDeclarations = PluginManager.checkConfigDeclarations(toLoad);
    PluginManager.loadPluginCandidatesWithDependencies(toLoad);

    PluginManager.loadedDirectory = path.resolve(pluginDirectory);
    PluginManager.recordLoadedConfigDeclarations(acceptedDeclarations);
    PluginManager.warnAboutInvalidConfigValues(scopedSettings);
    PluginManager.emitCustomEvent("plugins:loaded", {
      names: new Set(PluginManager.loadedPlugins),
      files: new Set(PluginManager.loadedPluginFiles),
    });

    if (PluginManager.lastPersistenceOverride) {
      console.info(PluginManager.lastPersistenceOverride);
    }
    console.info(
      `[plugins] active=${PluginManager.loadedPlugins.length} disabled=${disabledCount}` +
        (membersOnlyCount > 0 ? ` members-only=${membersOnlyCount}` : "")
    );
    if (enabledPluginFiles.length > 0 && PluginManager.loadedPlugins.length === 0) {
      console.warn(`[plugins] no valid plugins loaded from ${pluginDirectory}`);
    }
  }

  public static createLoginExtension(connection: Omit<PluginLoginConnection, "api">): PluginLoginExtension | undefined {
    const entry = PluginManager.loginExtensionFactory;
    // Authentication extensions fail closed; ordinary hook error suppression is unsafe here.
    return entry?.factory({ ...connection, api: PluginManager.createApi(entry.pluginName) });
  }

  public static emitPlayerLogin(event: PluginPlayerLoginEvent): void {
    for (const hook of PluginManager.loginHooks) {
      PluginManager.executeHook(hook, event, "login", "player_login");
    }
    // Saved in a copied map that is gone, and no plugin's own login put them back: home, not the void.
    // Required here, not at the top: whoever loads AreaManager first gets here before PrivateArea, its base class, is there.
    require("../game/model/areas/impl/TemplatedInstanceArea").sendHomeIfStranded(event.player);

    // Do not flood login with non-visible replacement regions.
    // Visible replacements are sent during map-region packets.
  }

  public static emitPlayerMapSquareChange(event: PluginPlayerMapSquareChangeEvent): void {
    for (const hook of PluginManager.mapSquareChangeHooks) {
      PluginManager.executeHook(hook, event, "map_square_change", "player_map_square_change");
    }
  }

  public static emitPlayerLocationChange(event: PluginPlayerLocationChangeEvent): void {
    for (const hook of PluginManager.locationChangeHooks) {
      // A listener cannot mutate another listener's location snapshots.
      const snapshot = { player: event.player, previous: event.previous.clone(), location: event.location.clone() };
      PluginManager.executeHook(hook, snapshot, "location_change", "player_location_change");
    }
  }

  public static emitPlayerDisconnect(event: PluginPlayerDisconnectEvent): void {
    if (PluginManager.disconnectHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.disconnectHooks) {
      PluginManager.executeHook(hook, event, "disconnect", "player_disconnect");
    }
  }

  public static emitPlayerLogout(event: PluginPlayerLogoutEvent): void {
    if (PluginManager.logoutHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.logoutHooks) {
      PluginManager.executeHook(hook, event, "logout", "player_logout");
    }
  }

  public static emitSocialPacket(event: PluginSocialPacketEvent): boolean {
    if (!event?.player || event.handled) return false;
    for (const hook of PluginManager.socialPacketHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "social_packet", "social_packet");
    }
    return event.handled;
  }

  public static emitServerStartup(event: PluginServerLifecycleEvent): void {
    if (PluginManager.serverStartupHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.serverStartupHooks) {
      PluginManager.executeHook(hook, event, "server_startup", "server_startup");
    }
  }

  public static emitServerShutdown(event: PluginServerLifecycleEvent): void {
    if (PluginManager.serverShutdownHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.serverShutdownHooks) {
      PluginManager.executeHook(hook, event, "server_shutdown", "server_shutdown");
    }
  }

  public static emitFriendAdd(event: PluginFriendEvent): void {
    if (PluginManager.friendAddHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.friendAddHooks) {
      PluginManager.executeHook(hook, event, "friend_add", "friend_add");
    }
  }

  public static emitFriendRemove(event: PluginFriendEvent): void {
    if (PluginManager.friendRemoveHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.friendRemoveHooks) {
      PluginManager.executeHook(hook, event, "friend_remove", "friend_remove");
    }
  }

  public static emitPlayerProcess(event: PluginPlayerProcessEvent): void {
    PluginManager.updatePlayerZones(event?.player);
    if (PluginManager.playerProcessHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.playerProcessHooks) {
      PluginManager.executeHook(hook, event, "player_process", "player_process");
    }
  }

  /** Drives onZoneEnter/onZoneExit for a player from their current location. */
  public static updatePlayerZones(player: any): void {
    if (!player || PluginManager.zoneHooks.length === 0) {
      return;
    }
    const location = player.getLocation?.();
    if (!location) {
      return;
    }
    let active = PluginManager.activeZonesByPlayer.get(player);
    if (!active) {
      active = new Set<number>();
      PluginManager.activeZonesByPlayer.set(player, active);
    }
    for (let index = 0; index < PluginManager.zoneHooks.length; index++) {
      const hook = PluginManager.zoneHooks[index];
      const inside = PluginManager.isInsideZone(hook.zone, location);
      if (inside === active.has(index)) {
        continue;
      }
      if (inside) {
        active.add(index);
        if (hook.onEnter) {
          const previousPlugin = PluginContext.enter(hook.pluginName);
          try {
            hook.onEnter({ player, zone: hook.zone });
          } catch (error) {
            console.warn(`[plugins] zone enter hook threw (${hook.pluginName})`, error);
          } finally {
            PluginContext.exit(previousPlugin);
          }
        }
      } else {
        active.delete(index);
        if (hook.onExit) {
          const previousPlugin = PluginContext.enter(hook.pluginName);
          try {
            hook.onExit({ player, zone: hook.zone });
          } catch (error) {
            console.warn(`[plugins] zone exit hook threw (${hook.pluginName})`, error);
          } finally {
            PluginContext.exit(previousPlugin);
          }
        }
      }
    }
  }

  private static isInsideZone(zone: PluginZone, location: any): boolean {
    if (!zone) {
      return false;
    }
    const x = location.getX?.() ?? location.x ?? 0;
    const y = location.getY?.() ?? location.y ?? 0;
    const z = location.getZ?.() ?? location.z ?? 0;
    if (!(x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY)) {
      return false;
    }
    return !zone.levels || zone.levels.includes(z);
  }

  /** Spawns a plugin NPC (optionally owner-only) and returns it, or null. */
  /** Equipment-tab click 1 is Remove; clicks 2+ are the worn options (item params 451+). */
  private static readonly WORN_OPTION_PARAM = 451;
  private static readonly FIRST_WORN_OPTION_CLICK = 2;
  private static readonly MAX_WORN_OPTION_CLICK = 10;

  /** Worn submenus (cache params): the first entry at 661 + op, later entries at 2066 + op + 8 * n. */
  private static readonly WORN_SUBOP_FIRST_PARAM = 661;
  private static readonly WORN_SUBOP_PARAM = 2066;
  private static readonly WORN_SUBOP_STEP = 8;

  /**
   * The submenu entry an item click picked, as the cache labels it (a Xeric's talisman's Rub >
   * "Xeric's Glade"), or null. `subOpId` is 1-based (ClientProtocol adds one to the wire index).
   * Inventory entries are the item's subops, worn ones its params.
   */
  public static itemActionSubOption(definition: any, event: PluginItemActionEvent): string | null {
    if (!definition || !Number.isInteger(event.subOpId) || (event.subOpId as number) <= 0) return null;
    const sub = (event.subOpId as number) - 1;
    const Equipment = getEquipmentClass();
    let text: unknown;
    if (event.interfaceId === Equipment.INVENTORY_INTERFACE_ID) {
      const op = event.clickType - PluginManager.FIRST_WORN_OPTION_CLICK;
      const params = definition.params;
      if (op < 0 || !params?.get) return null;
      text = sub === 0
        ? params.get(PluginManager.WORN_SUBOP_FIRST_PARAM + op) ?? params.get(PluginManager.WORN_SUBOP_PARAM + op)
        : params.get(PluginManager.WORN_SUBOP_PARAM + op + PluginManager.WORN_SUBOP_STEP * sub);
    } else {
      text = definition.subops?.[event.clickType - 1]?.[sub];
    }
    return typeof text === "string" && text.length > 0 ? text : null;
  }

  /** Inventory items have five options; an equipped item's worn options (params 451+) run past that. */
  private static maxItemActionClick(event: PluginItemActionEvent): number {
    const Equipment = getEquipmentClass();
    return event.interfaceId === Equipment.INVENTORY_INTERFACE_ID ? PluginManager.MAX_WORN_OPTION_CLICK : 5;
  }

  /**
   * The option an item click names: a worn option when it came from the equipment tab
   * (a Slayer helmet's worn Check is its inventory Disassemble's slot), else an inventory one.
   */
  private static itemActionOption(definition: any, event: PluginItemActionEvent): string | null {
    const Equipment = getEquipmentClass();
    if (event.interfaceId === Equipment.INVENTORY_INTERFACE_ID) {
      if (event.option) return event.option;
      const index = event.clickType - PluginManager.FIRST_WORN_OPTION_CLICK;
      if (index < 0) return null;
      const worn = definition.params?.get?.(PluginManager.WORN_OPTION_PARAM + index);
      return typeof worn === "string" ? worn : null;
    }
    return definition.inventoryActions?.[event.clickType - 1] ?? null;
  }

  /** Plugin name -> the lineage its spawns (and their respawn clones) carry. */
  private static readonly npcLineages = new Map<string, any>();

  private static npcLineageFor(pluginName: string): any {
    let lineage = PluginManager.npcLineages.get(pluginName);
    if (!lineage) {
      const { NpcSpawnLineage } = require("../game/entity/impl/npc/NpcSpawnLineage");
      lineage = new NpcSpawnLineage(pluginName);
      PluginManager.npcLineages.set(pluginName, lineage);
    }
    return lineage;
  }

  /**
   * Takes out every plugin NPC without a player owner, and stops their respawns, when the
   * server shuts down: plugins never reload, so nothing else would. Player-owned ones go
   * with their owner's logout.
   */
  public static removeUnownedPluginNpcs(): number {
    let removed = 0;
    for (const lineage of PluginManager.npcLineages.values()) {
      removed += lineage.retire({ keepPlayerOwned: true });
    }
    return removed;
  }

  public static spawnNpc(definition: PluginNpcSpawnDefinition, pluginName?: string): any {
    const id = Math.trunc(Number(definition?.id));
    if (!Number.isFinite(id) || id < 0) {
      return null;
    }
    const NPC = getNpcClass();
    const NpcSpawnLineage = getNpcSpawnLineage();
    const Location = getLocationClass();
    const World = getWorldClass();
    const unique = typeof definition.unique === "string" && definition.unique.length > 0 ? definition.unique : null;
    if (unique !== null && NpcSpawnLineage.uniqueHolder(unique)) {
      console.warn(`[plugins] ${pluginName ?? "a plugin"} spawned unique NPC "${unique}" while it is live; refused`);
      return null;
    }
    const npc = NPC.create(
      id,
      new Location(Number(definition.x) | 0, Number(definition.y) | 0, Number(definition.z ?? 0) | 0)
    );
    if (!npc) {
      return null;
    }
    if (Number.isFinite(definition.wanderRadius)) {
      npc.getMovementCoordinator().setRadius(Math.max(0, Math.trunc(definition.wanderRadius as number)));
    }
    if (Number.isFinite(definition.face)) {
      npc.setFace(Number(definition.face));
    }
    if (definition.owner) {
      npc.setOwner(definition.owner);
    }
    if (definition.ownerOnly) {
      npc.setOwnerOnly(true);
    }
    if (definition.owner || definition.ownerOnly) {
      // Owner-scoped spawns are quest/instance NPCs: when they die, the owning
      // plugin resyncs them, so never fall back to a global unowned respawn clone.
      (npc as any).__skipDefaultRespawn = true;
    }
    if (pluginName) {
      npc.setSpawnLineage(PluginManager.npcLineageFor(pluginName));
    }
    if (unique !== null) {
      NpcSpawnLineage.claimUnique(unique, npc);
    }
    if (!World.getNpcs().add(npc)) {
      World.getAddNPCQueue().push(npc);
    }
    return npc;
  }

  /** Removes a plugin NPC, whether registered or still queued for addition. */
  public static removeNpc(npc: any): void {
    if (!npc) {
      return;
    }
    (npc as any).__skipDefaultRespawn = true;
    const World = getWorldClass();
    const addQueue = World.getAddNPCQueue();
    const queued = addQueue.indexOf(npc);
    if (queued !== -1) {
      addQueue.splice(queued, 1);
    }
    if (typeof npc.isRegistered === "function" && npc.isRegistered()) {
      World.getNpcs().remove(npc);
    }
  }

  public static emitExperienceGained(event: PluginExperienceGainedEvent): void {
    if (PluginManager.experienceGainedHooks.length === 0) return;
    for (const hook of PluginManager.experienceGainedHooks) {
      PluginManager.executeHook(hook, event, "experience_gained", "experience_gained");
    }
  }

  public static emitPlayerLevelUp(event: PluginPlayerLevelUpEvent): void {
    if (PluginManager.playerLevelUpHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.playerLevelUpHooks) {
      PluginManager.executeHook(hook, event, "player_level_up", "player_level_up");
    }
  }

  public static hasCustomEventListeners(eventName: PluginCustomEventName): boolean {
    return PluginManager.customEventHooks.has(eventName);
  }

  public static emitCustomEvent(
    eventName: PluginCustomEventName,
    payload: any
  ): void {
    // onCustomEvent only registers well-formed names, so a name with no hooks (malformed or not)
    // is a single map miss; validating the name with a regex on every emit cost more than that.
    const hooks = PluginManager.customEventHooks.get(eventName);
    if (!hooks?.length) {
      return;
    }
    for (const hook of hooks) {
      PluginManager.executeHook(
        hook,
        payload,
        `custom_event:${eventName}`,
        `custom_event:${eventName}`
      );
    }
  }

  public static emitRegionLoaded(event: PluginRegionLoadedEvent): void {
    if (PluginManager.regionLoadedHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.regionLoadedHooks) {
      PluginManager.executeHook(hook, event, "region_loaded", "region_loaded");
    }
  }

  public static emitActiveRegionsUpdated(event: PluginActiveRegionsEvent): void {
    if (PluginManager.activeRegionsHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.activeRegionsHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "active_regions_updated",
        "active_regions_updated"
      );
    }
  }

  public static emitPathBlocked(event: PluginPathBlockedEvent): void {
    if (PluginManager.pathBlockedHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.pathBlockedHooks) {
      PluginManager.executeHook(hook, event, "path_blocked", "path_blocked");
    }
  }

  /** Players whose loc or NPC option handlers are running right now (`inLocOrNpcInteraction`). */
  private static readonly locOrNpcInteractions = new Map<any, number>();

  /**
   * Whether `player`'s loc or NPC option is being handled at this moment: what a handler does now (not in a task it
   * starts) happens inside the interaction, as live's collection log popup tells apart (docs/collection-log.md).
   */
  public static inLocOrNpcInteraction(player: any): boolean {
    return (PluginManager.locOrNpcInteractions.get(player) ?? 0) > 0;
  }

  private static duringLocOrNpcInteraction<T>(player: any, run: () => T): T {
    const map = PluginManager.locOrNpcInteractions;
    map.set(player, (map.get(player) ?? 0) + 1);
    try {
      return run();
    } finally {
      const left = (map.get(player) ?? 1) - 1;
      if (left > 0) map.set(player, left);
      else map.delete(player);
    }
  }

  public static emitObjectInteraction(
    event: PluginObjectInteractionEvent
  ): boolean {
    if (!event || !event.player || !event.object || event.handled) {
      return false;
    }
    return PluginManager.duringLocOrNpcInteraction(event.player, () => PluginManager.runObjectInteraction(event));
  }

  private static runObjectInteraction(event: PluginObjectInteractionEvent): boolean {
    if (PluginManager.nextObjectHookOrder === 0 && !PluginManager.beforeObjectInteractionHooks.length) {
      return false;
    }

    if (!("definition" in event)) {
      event.definition = event.object.getDefinition();
    }

    event.option ??= event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "";

    for (const hook of PluginManager.beforeObjectInteractionHooks) {
      if (event.handled) {
        return true;
      }
      PluginManager.executeHook(hook, event, "object_interaction", "object_interaction");
    }

    const hooks = [
      ...PluginManager.objectInteractionHooks,
      ...(PluginManager.objectHooksById.get(`${event.objectId}:${event.clickType}`) ?? []),
      ...(PluginManager.objectHooksByName.get(event.definition?.getName()) ?? []),
    ];
    // Generic, ID and name handlers retain their original registration priority.
    hooks.sort((a, b) => a.order - b.order);
    for (const hook of hooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(
        hook,
        event,
        "object_interaction",
        "object_interaction"
      );
    }
    return event.handled === true;
  }

  public static emitObjectRoute(event: PluginObjectRouteEvent): void {
    if (!event?.player || !event.object) {
      return;
    }
    for (const hook of PluginManager.objectRouteHooks) {
      PluginManager.executeHook(hook, event, "object_route", "object_route");
      if (event.destination) {
        return;
      }
    }
  }

  public static emitWalkRoute(event: PluginWalkRouteEvent): boolean {
    if (!event?.player || !event.destination) return false;
    for (const hook of PluginManager.walkRouteHooks) {
      PluginManager.executeHook(hook, event, "walk_route", "walk_route");
      if (event.handled) return true;
    }
    return false;
  }

  public static emitNpcRoute(event: PluginNpcRouteEvent): void {
    if (!event?.player || !event.npc) return;
    for (const hook of PluginManager.npcRouteHooks) {
      PluginManager.executeHook(hook, event, "npc_route", "npc_route");
    }
    event.range = Number.isInteger(event.range) ? Math.max(1, Math.min(24, event.range)) : 1;
  }

  // NOTE FOR MAINTAINERS:
  // Keep common event guard clauses centralized in emit* methods so plugin
  // consumers do not have to repeat the same checks in every handler.
  public static emitNpcInteraction(event: PluginNpcInteractionEvent): boolean {
    if (!event || !event.player || !event.npc) {
      return false;
    }
    return PluginManager.duringLocOrNpcInteraction(event.player, () => PluginManager.runNpcInteraction(event));
  }

  private static runNpcInteraction(event: PluginNpcInteractionEvent): boolean {

    event.definition ??= event.npc.getCurrentDefinition?.(event.player);

    for (const hooks of [PluginManager.beforeNpcInteractionHooks, PluginManager.npcInteractionHooks, PluginManager.npcAnyInteractionHooks]) {
      for (const hook of hooks) {
        if (event.handled) {
          break;
        }
        PluginManager.executeHook(hook, event, "npc_interaction", "npc_interaction");
      }
    }
    return event.handled === true;
  }

  /** Runs a world entity menu option through plugins; true when one handled it. */
  public static emitWorldEntityInteraction(event: PluginWorldEntityInteractionEvent): boolean {
    if (!event || !event.player || !Number.isInteger(event.entityIndex)) {
      return false;
    }
    for (const hook of PluginManager.worldEntityInteractionHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "world_entity_interaction", "world_entity_interaction");
    }
    return event.handled === true;
  }

  /** Runs an NPC's combat option through plugins before combat; true when one took it over. */
  public static emitNpcAttackOption(event: PluginNpcAttackOptionEvent): boolean {
    if (!event || !event.player || !event.npc) {
      return false;
    }
    for (const hook of PluginManager.npcAttackOptionHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "npc_attack_option", "npc_attack_option");
    }
    return event.handled === true;
  }

  /** Asks dialogue plugins which transcript variant to play (first answer wins). */
  public static emitNpcDialogueVariant(
    event: PluginNpcDialogueContext
  ): string | { page?: string; variant: string } | null {
    for (const hook of PluginManager.npcDialogueVariantHooks) {
      try {
        const result = hook.handler(event);
        if (result) {
          return result;
        }
      } catch (error) {
        console.warn(`[plugins] npc dialogue variant hook threw (${hook.pluginName})`, error);
      }
    }
    return null;
  }

  /** Asks dialogue plugins to answer a wiki prose condition (first boolean wins). */
  public static emitNpcDialogueCondition(
    event: PluginNpcDialogueConditionEvent
  ): boolean | null {
    for (const hook of PluginManager.npcDialogueConditionHooks) {
      try {
        const result = hook.handler(event);
        if (typeof result === "boolean") {
          return result;
        }
      } catch (error) {
        console.warn(`[plugins] npc dialogue condition hook threw (${hook.pluginName})`, error);
      }
    }
    return null;
  }

  public static emitNpcDeath(event: PluginNpcDeathEvent): void {
    if (PluginManager.npcDeathHooks.length === 0) {
      return;
    }
    // "npc-death:started" and "npc-death:finished" bracket the hooks, for what must wait until every plugin has heard it.
    PluginManager.emitCustomEvent("npc-death:started", event);
    try {
      for (const hook of PluginManager.npcDeathHooks) {
        PluginManager.executeHook(hook, event, "npc_death", "npc_death");
      }
    } finally {
      PluginManager.emitCustomEvent("npc-death:finished", event);
    }
  }

  public static emitNpcDeathAnimation(event: PluginNpcDeathAnimationEvent): void {
    if (PluginManager.npcDeathAnimationHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.npcDeathAnimationHooks) {
      PluginManager.executeHook(hook, event, "npc_death_animation", "npc_death_animation");
    }
  }

  public static emitNpcBeforeDeath(event: PluginNpcBeforeDeathEvent): boolean {
    for (const hook of PluginManager.npcBeforeDeathHooks) {
      PluginManager.executeHook(hook, event, "npc_before_death", "npc_before_death");
    }
    return event.preventDeath === true;
  }

  public static emitNpcHitModify(npc: any, hit: any): any {
    if (PluginManager.npcHitModifyHooks.length === 0) {
      return hit;
    }
    const event: PluginNpcHitModifyEvent = { npc, hit };
    for (const hook of PluginManager.npcHitModifyHooks) {
      PluginManager.executeHook(hook, event, "npc_hit_modify", "npc_hit_modify");
    }
    return event.hit;
  }

  public static isNpcImmune(npc: any, hit: any, combatType: any, attacker: any): boolean {
    const hooks = PluginManager.npcImmuneHooks.get(npc?.getId?.());
    if (!hooks) return false;
    const event: PluginNpcImmuneEvent = { npc, hit, combatType, attacker, immune: false };
    for (const hook of hooks) {
      PluginManager.executeHook(hook, event, "npc_immune", "npc_immune");
      if (event.immune === true) return true;
    }
    return false;
  }

  public static emitPlayerHitModify(player: any, hit: any): any {
    if (PluginManager.playerHitModifyHooks.length === 0) {
      return hit;
    }
    const event: PluginPlayerHitModifyEvent = { player, hit };
    for (const hook of PluginManager.playerHitModifyHooks) {
      PluginManager.executeHook(hook, event, "player_hit_modify", "player_hit_modify");
    }
    return event.hit;
  }

  public static emitCanAttack(
    attacker: any,
    target: any,
    method?: any
  ): boolean | null {
    return PluginManager.emitCanAttackDecision(attacker, target, method).allow;
  }

  /** emitCanAttack with the refusing handler's `response` / `message` (PluginCanAttackEvent). */
  public static emitCanAttackDecision(
    attacker: any,
    target: any,
    method?: any
  ): PluginCanAttackDecision {
    if (PluginManager.canAttackHooks.length === 0) {
      return { allow: null };
    }
    const event: PluginCanAttackEvent = { attacker, target, method, allow: null };
    let allowed = false;
    for (const hook of PluginManager.canAttackHooks) {
      event.allow = null;
      event.response = undefined;
      event.message = undefined;
      PluginManager.executeHook(hook, event, "can_attack", "can_attack");
      if (event.allow === false) return { allow: false, response: event.response, message: event.message };
      if (event.allow === true) allowed = true;
    }
    return { allow: allowed ? true : null };
  }

  public static emitCanTeleport(player: any, wildernessLevelLimit: number = 20, destination?: any, spellName?: string): boolean | null {
    if (PluginManager.canTeleportHooks.length === 0) {
      return null;
    }
    const event: PluginCanTeleportEvent = { player, wildernessLevelLimit, destination, spellName, allow: null };
    for (const hook of PluginManager.canTeleportHooks) {
      PluginManager.executeHook(hook, event, "can_teleport", "can_teleport");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  /** A plugin's reason to refuse the logout button, or null to let it through. */
  public static emitCanLogout(player: any): string | null {
    const event: PluginCanLogoutEvent = { player, allow: null };
    for (const hook of PluginManager.canLogoutHooks) {
      PluginManager.executeHook(hook, event, "can_logout", "can_logout");
      if (event.allow === false) return event.reason ?? "You can't log out right now.";
      if (event.allow === true) return null;
    }
    return null;
  }

  public static emitCanEat(player: any, itemId: number): boolean | null {
    if (PluginManager.canEatHooks.length === 0) {
      return null;
    }
    const event: PluginCanEatEvent = { player, itemId, allow: null };
    for (const hook of PluginManager.canEatHooks) {
      PluginManager.executeHook(hook, event, "can_eat", "can_eat");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  public static emitFiremakingBlocked(
    event: PluginFiremakingBlockedEvent
  ): boolean {
    if (!event || !event.player || event.handled) {
      return false;
    }
    if (PluginManager.firemakingBlockedHooks.length === 0) {
      return false;
    }

    for (const hook of PluginManager.firemakingBlockedHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(
        hook,
        event,
        "firemaking_blocked",
        "firemaking_blocked"
      );
    }
    return event.handled === true;
  }

  public static emitCanDrink(player: any, itemId: number): boolean | null {
    if (PluginManager.canDrinkHooks.length === 0) {
      return null;
    }
    const event: PluginCanDrinkEvent = { player, itemId, allow: null };
    for (const hook of PluginManager.canDrinkHooks) {
      PluginManager.executeHook(hook, event, "can_drink", "can_drink");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  public static emitCanTrade(player: any, target: any): boolean | null {
    if (PluginManager.canTradeHooks.length === 0) {
      return null;
    }
    const event: PluginCanTradeEvent = { player, target, allow: null };
    for (const hook of PluginManager.canTradeHooks) {
      PluginManager.executeHook(hook, event, "can_trade", "can_trade");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  /** Returns true if a plugin fully handled the trade request (event.handled), replacing the default walk-and-request flow. */
  public static emitTradeRequest(event: PluginTradeRequestEvent): boolean {
    if (!event || event.handled || !event.player || !event.target) {
      return false;
    }
    for (const hook of PluginManager.tradeRequestHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "trade_request", "trade_request");
    }
    return event.handled === true;
  }

  /** Observer-only: fires once per player after a completed trade, before the post-trade save. */
  public static emitTradeCompleted(event: PluginTradeCompletedEvent): void {
    if (!event || !event.player || !event.partner) {
      return;
    }
    for (const hook of PluginManager.tradeCompletedHooks) {
      PluginManager.executeHook(hook, event, "trade_completed", "trade_completed");
    }
  }

  public static emitPlayerFollow(event: PluginPlayerFollowEvent): void {
    if (PluginManager.playerFollowHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.playerFollowHooks) {
      PluginManager.executeHook(hook, event, "player_follow", "player_follow");
    }
  }

  public static emitPlayerAttack(event: PluginPlayerAttackEvent): void {
    if (PluginManager.playerAttackHooks.length === 0) {
      return;
    }
    for (const hook of PluginManager.playerAttackHooks) {
      PluginManager.executeHook(hook, event, "player_attack", "player_attack");
    }
  }

  public static emitCanBank(player: any, source?: string): boolean | null {
    if (PluginManager.canBankHooks.length === 0) {
      return null;
    }
    const event: PluginCanBankEvent = { player, allow: null, source };
    for (const hook of PluginManager.canBankHooks) {
      PluginManager.executeHook(hook, event, "can_bank", "can_bank");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  public static emitCanBankItem(
    player: any, item: any,
    { quiet = false, container, slot, bulk, emptyAll, deposit }:
      { quiet?: boolean; container?: any; slot?: number; bulk?: boolean; emptyAll?: boolean; deposit?: { items: any[] } } = {},
  ): boolean | null {
    if (PluginManager.canBankItemHooks.length === 0) return null;
    const event: PluginCanBankItemEvent = { player, item, allow: null, quiet, container, slot, bulk, emptyAll, deposit };
    for (const hook of PluginManager.canBankItemHooks) {
      PluginManager.executeHook(hook, event, "can_bank_item", "can_bank_item");
      if (event.allow !== null) return event.allow;
    }
    return null;
  }

  public static emitCanShop(player: any, shopId: number | null = null): boolean | null {
    if (PluginManager.canShopHooks.length === 0) {
      return null;
    }
    const event: PluginCanShopEvent = { player, shopId, allow: null };
    for (const hook of PluginManager.canShopHooks) {
      PluginManager.executeHook(hook, event, "can_shop", "can_shop");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  public static emitShouldDropItemsOnDeath(player: any, killer: any, preview = false): boolean | null {
    if (PluginManager.shouldDropItemsOnDeathHooks.length === 0) {
      return null;
    }
    const event: PluginShouldDropItemsOnDeathEvent = {
      player,
      killer,
      shouldDrop: null,
      preview,
    };
    for (const hook of PluginManager.shouldDropItemsOnDeathHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "should_drop_items_on_death",
        "should_drop_items_on_death"
      );
      if (event.shouldDrop !== null) {
        return event.shouldDrop;
      }
    }
    return null;
  }

  public static emitShouldKeepItemOnDeath(player: any, item: any, killer?: any): boolean | null {
    const event: PluginShouldKeepItemOnDeathEvent = {
      player,
      item,
      killer,
      keep: null,
    };
    for (const hook of PluginManager.shouldKeepItemOnDeathHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "should_keep_item_on_death",
        "should_keep_item_on_death"
      );
      if (event.keep !== null) {
        return event.keep;
      }
    }
    return null;
  }

  public static emitPlayerDeathItemDrop(
    event: PluginPlayerDeathItemDropEvent
  ): boolean {
    if (
      !event ||
      !event.player ||
      !event.item ||
      event.handled
    ) {
      return false;
    }

    for (const hook of PluginManager.playerDeathItemDropHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(
        hook,
        event,
        "player_death_item_drop",
        "player_death_item_drop"
      );
    }
    return event.handled === true;
  }

  /** Every hook sees the death's lost items in turn; each takes what it holds from the lists. */
  public static emitPlayerDeathDrops(event: PluginPlayerDeathDropsEvent): void {
    if (!event || !event.player) {
      return;
    }
    for (const hook of PluginManager.playerDeathDropsHooks) {
      PluginManager.executeHook(hook, event, "player_death_drops", "player_death_drops");
    }
  }

  public static emitCanEquip(player: any, slot: number, item: any, unprompted = false, equipmentIds?: readonly number[]): boolean | null {
    const event: PluginCanEquipEvent = { player, slot, item, allow: null, unprompted };
    if (equipmentIds) event.equipmentIds = equipmentIds;
    for (const hook of PluginManager.canEquipHooks) {
      PluginManager.executeHook(hook, event, "can_equip", "can_equip");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  /** Runs hooks until one sets `answerKey`; returns that answer, or null when none did. */
  private static firstAnswer<T>(
    hooks: PluginHook<T>[],
    event: T,
    label: string,
    answerKey: keyof T
  ): boolean | null {
    for (const hook of hooks) {
      PluginManager.executeHook(hook, event, label, label);
      if (event[answerKey] !== null) {
        return event[answerKey] as unknown as boolean;
      }
    }
    return null;
  }

  public static emitCanUseItem(player: any, itemId: number, action: string, option?: string): boolean | null {
    if (PluginManager.canUseItemHooks.length === 0) return null;
    return PluginManager.firstAnswer(PluginManager.canUseItemHooks,
      { player, itemId, action, option, allow: null }, "can_use_item", "allow");
  }

  /**
   * Whether the gain may happen (`allow` null when no hook answered) and the hooks' combined
   * `multiplier` (1 when none set one). Every hook runs, so a rate set by one and a refusal by
   * another are both seen; a refusal wins.
   */
  public static emitCanGainExperience(player: any, skill: any, experience: number, preview = false): { allow: boolean | null; multiplier: number } {
    if (PluginManager.canGainExperienceHooks.length === 0) return { allow: null, multiplier: 1 };
    const event: PluginCanGainExperienceEvent = { player, skill, experience, allow: null, multiplier: 1, preview };
    for (const hook of PluginManager.canGainExperienceHooks) {
      PluginManager.executeHook(hook, event, "can_gain_experience", "can_gain_experience");
      if (event.allow === false) return { allow: false, multiplier: 1 };
    }
    const multiplier = Number.isFinite(event.multiplier) && event.multiplier > 0 ? event.multiplier : 1;
    return { allow: event.allow, multiplier };
  }

  public static emitCanSpawnNpc(npcId: number, location: any): boolean | null {
    if (PluginManager.canSpawnNpcHooks.length === 0) return null;
    return PluginManager.firstAnswer(PluginManager.canSpawnNpcHooks,
      { npcId, location, allow: null }, "can_spawn_npc", "allow");
  }

  public static emitCanStockItem(shopId: number, itemId: number): boolean | null {
    if (PluginManager.canStockItemHooks.length === 0) return null;
    return PluginManager.firstAnswer(PluginManager.canStockItemHooks,
      { shopId, itemId, allow: null }, "can_stock_item", "allow");
  }

  /** The plugin's refusal when a prayer is disabled (its message, and how to show it), or null when it is usable. */
  public static emitPrayerDisabled(player: any, prayer: any): { message: string; messageBox: boolean } | null {
    if (PluginManager.prayerDisabledHooks.length === 0) return null;
    const event: PluginPrayerDisabledEvent = { player, prayer, disabled: null };
    return PluginManager.firstAnswer(PluginManager.prayerDisabledHooks, event, "prayer_disabled", "disabled") === true
      ? { message: event.message ?? "You cannot use that prayer here.", messageBox: event.messageBox === true }
      : null;
  }

  /** The plugin's refusal message when the special attack bar is disabled, or null when it is usable. */
  public static emitSpecialAttackDisabled(player: any, specialAttackId?: string): string | null {
    if (PluginManager.specialAttackDisabledHooks.length === 0) return null;
    const event: PluginSpecialAttackDisabledEvent = { player, specialAttackId, disabled: null };
    return PluginManager.firstAnswer(PluginManager.specialAttackDisabledHooks, event, "special_attack_disabled", "disabled") === true
      ? event.message ?? "You can't use special attacks here."
      : null;
  }

  public static emitCanUnequip(player: any, slot: number, item: any, replacement: any = null): boolean | null {
    const event: PluginCanUnequipEvent = { player, slot, item, allow: null, replacement };
    for (const hook of PluginManager.canUnequipHooks) {
      PluginManager.executeHook(hook, event, "can_unequip", "can_unequip");
      if (event.allow !== null) {
        return event.allow;
      }
    }
    return null;
  }

  public static emitPlayerBeforeDeath(event: PluginPlayerBeforeDeathEvent): boolean {
    for (const hook of PluginManager.playerBeforeDeathHooks) {
      PluginManager.executeHook(hook, event, "player_before_death", "player_before_death");
    }
    return event.preventDeath === true;
  }

  public static emitPlayerDeath(event: PluginPlayerDeathEvent): boolean {
    if (!event || !event.player || event.handled) {
      return false;
    }
    for (const hook of PluginManager.playerDeathHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(hook, event, "player_death", "player_death");
    }
    return event.handled === true;
  }

  public static emitPlayerOption(event: PluginPlayerOptionEvent): boolean {
    if (!event || !event.player || !event.target || event.handled) {
      return false;
    }
    for (const hook of PluginManager.playerOptionHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(hook, event, "player_option", "player_option");
    }
    return event.handled === true;
  }

  public static emitPlayerDealtDamage(event: PluginPlayerDealtDamageEvent): void {
    if (!event || !event.player || !event.target || !event.hit) {
      return;
    }
    for (const hook of PluginManager.playerDealtDamageHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "player_dealt_damage",
        "player_dealt_damage"
      );
    }
  }

  public static emitAttackTiming(event: PluginAttackTimingEvent): void {
    if (!event?.attacker || !event?.target) return;
    for (const hook of PluginManager.attackTimingHooks) {
      PluginManager.executeHook(hook, event, "attack_timing", "attack_timing");
    }
  }

  public static emitAnimationStall(event: PluginAnimationStallEvent): void {
    if (PluginManager.animationStallHooks.length === 0) return;
    if (!event?.player) return;
    for (const hook of PluginManager.animationStallHooks) {
      PluginManager.executeHook(hook, event, "animation_stall", "animation_stall");
    }
  }

  /** The ticks until the attacker's next attack after the hooks had their say (at least 1). */
  public static emitAttackSpeed(attacker: any, target: any, combatType: any, speed: number): number {
    if (PluginManager.attackSpeedHooks.length === 0 || !attacker) return speed;
    const event: PluginAttackSpeedEvent = { attacker, target, combatType, speed };
    for (const hook of PluginManager.attackSpeedHooks) {
      PluginManager.executeHook(hook, event, "attack_speed", "attack_speed");
    }
    return Number.isFinite(event.speed) ? Math.max(1, event.speed | 0) : speed;
  }

  public static emitCombatHitPrepare(event: PluginCombatHitPrepareEvent): void {
    if (!event?.attacker || !event?.target) return;
    for (const hook of PluginManager.combatHitPrepareHooks) {
      PluginManager.executeHook(hook, event, "combat_hit_prepare", "combat_hit_prepare");
    }
  }

  public static emitCombatHitRoll(event: PluginCombatHitRollEvent): void {
    if (!event?.attacker || !event?.target) return;
    for (const hook of PluginManager.combatHitRollHooks) {
      PluginManager.executeHook(hook, event, "combat_hit_roll", "combat_hit_roll");
    }
  }

  public static emitCombatHitDamage(event: PluginCombatHitDamageEvent): void {
    if (!event?.attacker || !event?.target || !event?.damage) return;
    for (const hook of PluginManager.combatHitDamageHooks) {
      PluginManager.executeHook(hook, event, "combat_hit_damage", "combat_hit_damage");
    }
  }

  public static emitCombatHitResolved(event: PluginCombatHitResolvedEvent): void {
    if (!event?.attacker || !event?.target || !event?.hit) return;
    for (const hook of PluginManager.combatHitResolvedHooks) {
      PluginManager.executeHook(hook, event, "combat_hit_resolved", "combat_hit_resolved");
    }
  }

  public static emitCombatAttackDistance(event: PluginCombatAttackDistanceEvent): number {
    for (const hook of PluginManager.combatAttackDistanceHooks) {
      PluginManager.executeHook(hook, event, "combat_attack_distance", "combat_attack_distance");
    }
    return Math.max(1, Math.trunc(event.distance));
  }

  public static emitSpellDisabled(
    player: any,
    spellbook: any,
    spellId: number,
    spell?: any
  ): boolean | null {
    const event: PluginSpellDisabledEvent = {
      player,
      spellbook,
      spellId,
      spell,
      disabled: null,
    };
    for (const hook of PluginManager.spellDisabledHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "spell_disabled",
        "spell_disabled"
      );
      if (event.disabled !== null) {
        return event.disabled;
      }
    }
    return null;
  }

  public static emitSpellRuneBypass(
    player: any,
    spellbook: any,
    spellId: number,
    runeId?: number
  ): boolean | null {
    const event: PluginSpellRuneBypassEvent = {
      player,
      spellbook,
      spellId,
      runeId,
      bypass: null,
    };
    for (const hook of PluginManager.spellRuneBypassHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "spell_rune_bypass",
        "spell_rune_bypass"
      );
      if (event.bypass !== null) {
        return event.bypass;
      }
    }
    return null;
  }

  public static emitNpcAggressionTolerance(
    player: any,
    npc: any
  ): boolean | null {
    const event: PluginNpcAggressionToleranceEvent = {
      player,
      npc,
      override: null,
    };
    for (const hook of PluginManager.npcAggressionToleranceHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "npc_aggression_tolerance",
        "npc_aggression_tolerance"
      );
      if (event.override !== null) {
        return event.override;
      }
    }
    return null;
  }

  public static emitPlayerDefeated(killer: any, victim: any): void {
    const event: PluginPlayerDefeatedEvent = { killer, victim };
    for (const hook of PluginManager.playerDefeatedHooks) {
      PluginManager.executeHook(hook, event, "player_defeated", "player_defeated");
    }
  }

  public static emitGroundItemPickup(event: PluginGroundItemInteractionEvent): boolean {
    for (const hook of PluginManager.groundItemPickupHooks) {
      if (event.casting && !hook.atCast) continue;
      PluginManager.executeHook(hook, event, "ground_item_pickup", "ground_item_pickup");
    }
    return event.handled === true;
  }

  public static emitItemOnObject(event: PluginItemOnObjectEvent): boolean {
    for (const hook of PluginManager.itemOnObjectBeforeHooks) {
      PluginManager.executeHook(hook, event, "item_on_object", "item_on_object");
    }
    for (const hook of PluginManager.itemOnObjectHooks) {
      PluginManager.executeHook(hook, event, "item_on_object", "item_on_object");
    }
    for (const hook of PluginManager.itemOnObjectFallbackHooks) {
      PluginManager.executeHook(hook, event, "item_on_object", "item_on_object");
    }
    return event.handled === true;
  }

  public static emitItemOnItem(event: PluginItemOnItemEvent): boolean {
    for (const hook of PluginManager.itemOnItemHooks) {
      PluginManager.executeHook(hook, event, "item_on_item", "item_on_item");
    }
    return event.handled === true;
  }

  public static emitItemOnNpc(event: PluginItemOnNpcEvent): boolean {
    for (const hook of PluginManager.itemOnNpcHooks) {
      PluginManager.executeHook(hook, event, "item_on_npc", "item_on_npc");
    }
    for (const hook of PluginManager.itemOnNpcFallbackHooks) {
      PluginManager.executeHook(hook, event, "item_on_npc", "item_on_npc");
    }
    return event.handled === true;
  }

  public static emitItemOnPlayer(event: PluginItemOnPlayerEvent): boolean {
    for (const hook of PluginManager.itemOnPlayerHooks) {
      PluginManager.executeHook(hook, event, "item_on_player", "item_on_player");
    }
    return event.handled === true;
  }

  public static emitItemOnGroundItem(
    event: PluginItemOnGroundItemEvent
  ): boolean {
    for (const hook of PluginManager.itemOnGroundItemHooks) {
      PluginManager.executeHook(
        hook,
        event,
        "item_on_ground_item",
        "item_on_ground_item"
      );
    }
    return event.handled === true;
  }

  public static emitSpellOnObject(event: PluginSpellOnObjectEvent): boolean {
    for (const hook of PluginManager.spellOnObjectHooks) {
      PluginManager.executeHook(hook, event, "spell_on_object", "spell_on_object");
    }
    return event.handled === true;
  }

  public static emitSpellOnNpc(event: PluginSpellOnNpcEvent): boolean {
    for (const hook of PluginManager.spellOnNpcHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "spell_on_npc", "spell_on_npc");
    }
    return event.handled === true;
  }

  public static emitSpellOnItem(event: PluginSpellOnItemEvent): boolean {
    if (event.player.getInventory().getItems()[event.slot]?.getId() !== event.itemId ||
        PluginManager.emitCanUseItem(event.player, event.itemId, "magic") === false) {
      return true;
    }
    for (const hook of PluginManager.spellOnItemHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "spell_on_item", "spell_on_item");
    }
    return event.handled === true;
  }

  public static emitSpellCast(event: PluginSpellCastEvent): boolean {
    for (const hook of PluginManager.spellCastHooks) {
      if (event.handled) break;
      PluginManager.executeHook(hook, event, "spell_cast", "spell_cast");
    }
    return event.handled === true;
  }

  public static emitGroundItemInteraction(
    event: PluginGroundItemInteractionEvent
  ): boolean {
    if (!event || !event.player || !event.groundItem || event.handled) {
      return false;
    }

    for (const hook of PluginManager.groundItemInteractionHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(
        hook,
        event,
        "ground_item_interaction",
        "ground_item_interaction"
      );
    }
    return event.handled === true;
  }

  public static emitItemAction(event: PluginItemActionEvent): boolean {
    // The stack the click covered, read before any handler consumes it ("Open-all" empties it).
    const covered = Number.isInteger(event?.itemId) ? Number(event?.player?.getInventory?.().getAmount?.(event.itemId) ?? 1) || 1 : 1;
    // Name the submenu entry once, so a plugin matching labels never sees a bare "Rub".
    if (event && event.subOption == null && Number.isInteger(event.itemId)) {
      const subOption = PluginManager.itemActionSubOption(CacheDefinitions.getItem(event.itemId), event);
      if (subOption !== null) event.subOption = subOption;
    }
    // A worn click (IF_BUTTON) carries no option text: name it from the item's worn options
    // (params 451+) once, so a catch-all hook matching `event.option` sees "Check" as it does
    // from the inventory. Remove (op1) stays unnamed.
    if (event && !event.option && Number.isInteger(event.itemId) &&
      event.interfaceId === getEquipmentClass().INVENTORY_INTERFACE_ID) {
      const option = PluginManager.itemActionOption(CacheDefinitions.getItem(event.itemId), event);
      if (option) event.option = option;
    }
    for (const hook of PluginManager.itemActionHooks) {
      PluginManager.executeHook(hook, event, "item_action", "item_action");
    }
    for (const hook of PluginManager.itemActionFallbackHooks) {
      PluginManager.executeHook(hook, event, "item_action", "item_action");
    }
    // An inventory action something answered (not a click nothing took): `item:operated`
    // { player, itemId, option, amount }, the option lower-cased and the amount the stack it covered,
    // for whatever counts the deed itself (a league task).
    if (event.handled === true && event.player && Number.isInteger(event.itemId)) {
      const option = PluginManager.itemActionOption(CacheDefinitions.getItem(event.itemId), event);
      PluginManager.emitCustomEvent("item:operated", {
        player: event.player,
        itemId: event.itemId,
        option: option === null ? undefined : String(option).toLowerCase(),
        amount: covered,
      });
    }
    return event.handled === true;
  }

  public static emitItemDropPolicy(event: PluginItemDropEvent): boolean {
    for (const hook of PluginManager.itemDropHooks) {
      PluginManager.executeHook(hook, event, "item_drop", "item_drop");
    }
    return event.handled === true;
  }

  public static emitButtonClick(event: PluginButtonClickEvent): boolean {
    if (
      !event ||
      !event.player ||
      event.handled ||
      !Number.isInteger(event.buttonId)
    ) {
      return false;
    }

    for (const hook of PluginManager.buttonClickHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(hook, event, "button_click", "button_click");
    }
    return event.handled === true;
  }

  /** Whether `buttonId` was registered with refuseWhileBusy. */
  public static refusesWhileBusy(buttonId: number): boolean {
    return PluginManager.busyRefusalButtons.has(buttonId);
  }

  public static emitInterfaceActionClick(
    event: PluginInterfaceActionClickEvent
  ): boolean {
    if (
      !event ||
      !event.player ||
      event.handled ||
      !Number.isInteger(event.buttonId) ||
      !Number.isInteger(event.action)
    ) {
      return false;
    }

    if (MultiChatboxPrompt.handleInterfaceActionClick(event)) {
      event.handled = true;
      return true;
    }

    for (const hook of PluginManager.interfaceActionClickHooks) {
      if (event.handled) {
        break;
      }
      PluginManager.executeHook(
        hook,
        event,
        "interface_action_click",
        "interface_action_click"
      );
    }
    return event.handled === true;
  }

  /** Null means "no restriction"; otherwise the lowest rights id that may run the command. */
  private static normalizeCommandRights(
    minimumRights: PluginCommandRights | undefined
  ): number | null {
    const id = (minimumRights as any)?.getId?.();
    return Number.isInteger(id) ? id : null;
  }

  /**
   * Rights ids are sequential and ordered (none < moderator < administrator < owner <
   * developer), so a command's requirement is a floor everyone above also clears.
   */
  public static playerHasCommandRights(player: any, base: string): boolean {
    const required = PluginManager.requiredCommandRights(base);
    if (required === null || required === undefined) {
      return true;
    }
    return player.getRights().getId() >= required;
  }

  /**
   * The rank id a command requires, after the world override: world.json wins over the registered rank and
   * the plugin overrides (it is the world owner's call). null or undefined: anyone may run it.
   */
  private static requiredCommandRights(base: string): number | null | undefined {
    return PluginManager.commandPermissions().get(base) ??
      (PluginManager.commandRightsOverrides.has(base)
        ? PluginManager.commandRightsOverrides.get(base)
        : PluginManager.commandRights.get(base));
  }

  /**
   * Whether the "commands:disableAll" world switch refuses `base`: only player-level commands (the effective rank is
   * NONE or unset), and only while the switch is exactly true. A commands:permissions rank still applies first, so
   * a command raised to a staff rank keeps its staff gate. The refusal is the unknown-command path, not a new message.
   */
  private static refusedByDisableAllCommandsSwitch(base: string): boolean {
    if (PluginManager.getPluginConfig<unknown>("commands:disableAll", false) !== true) {
      return false;
    }
    const required = PluginManager.requiredCommandRights(base);
    return required === null || required === undefined || required === 0;
  }

  /**
   * world.json pluginConfig "commands:permissions": { "<command>": "<PlayerRights name>" },
   * e.g. { "items": "NONE", "teleports": "OWNER" }. Each entry sets the lowest rank that
   * may run that command (no "::"), raising or lowering what it registered with.
   */
  private static commandPermissions(): Map<string, number> {
    if (!PluginManager.commandPermissionsCache) {
      const permissions = new Map<string, number>();
      const config = PluginManager.getPluginConfig<unknown>("commands:permissions", {});
      if (config && typeof config === "object" && !Array.isArray(config)) {
        for (const [command, rights] of Object.entries(config)) {
          const name = command.trim().replace(/^::/, "").toLowerCase();
          const id = typeof rights === "string" ? COMMAND_PERMISSION_RIGHTS[rights.trim().toUpperCase()] : undefined;
          if (!name || id === undefined) {
            console.warn(`[plugins] commands:permissions ignores ${JSON.stringify(command)}: ${JSON.stringify(rights)}`);
            continue;
          }
          permissions.set(name, id);
        }
      }
      PluginManager.commandPermissionsCache = permissions;
    }
    return PluginManager.commandPermissionsCache;
  }

  /** Overrides the rank a command requires. PlayerRights.NONE opens it to every player. */
  public static setCommandRights(
    command: string,
    minimumRights: PluginCommandRights
  ): void {
    if (typeof command !== "string") {
      return;
    }
    const normalized = command.trim().toLowerCase();
    if (!normalized.length) {
      return;
    }
    PluginManager.commandRightsOverrides.set(
      normalized,
      PluginManager.normalizeCommandRights(minimumRights)
    );
  }

  public static getRegisteredCommands(player: any): Array<{ command: string; description: string }> {
    return [...PluginManager.commandHandlersByBase]
      .filter(([command]) => !PluginManager.refusedByDisableAllCommandsSwitch(command))
      .filter(([command]) => PluginManager.playerHasCommandRights(player, command))
      .map(([command, hooks]) => ({ command, description: hooks.find((hook) => hook.description)?.description ?? "" }))
      .sort((a, b) => a.command.localeCompare(b.command));
  }

  public static emitCommand(event: PluginCommandEvent): boolean {
    for (const hook of PluginManager.commandHooks) {
      PluginManager.executeHook(hook, event, "command", "command_any");
    }

    if (event.handled) {
      return true;
    }

    const baseHandlers = PluginManager.commandHandlersByBase.get(event.base);
    if (!baseHandlers) {
      return event.handled;
    }

    if (PluginManager.refusedByDisableAllCommandsSwitch(event.base)) {
      return event.handled;
    }

    if (!PluginManager.playerHasCommandRights(event.player, event.base)) {
      event.player.sendMessage("You do not have permission to use this command.");
      return true;
    }

    for (const hook of baseHandlers) {
      PluginManager.executeHook(hook, event, "command", `command:${event.base}`);
    }

    return event.handled;
  }

  public static discoverPluginFiles(
    pluginDirectory: string,
    maxDepth: number
  ): string[] {
    const pluginPaths: string[] = [];

    const walk = (directory: string, depth: number) => {
      const entries = fs.readdirSync(directory, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (depth < maxDepth) {
            walk(fullPath, depth + 1);
          }
          continue;
        }

        const lowerName = entry.name.toLowerCase();
        if (lowerName.endsWith(".plugin.js")) {
          pluginPaths.push(fullPath);
        }
      }
    };

    walk(pluginDirectory, 0);
    pluginPaths.sort((a, b) => a.localeCompare(b));
    return pluginPaths;
  }

  /**
   * world.json `plugins` ({ "Name": true | false }) as normalized name -> on/off; a plugin
   * it leaves out keeps its own `enabled` default. The older `disabledPlugins` list is read
   * as it always was for other plugins. FreeToPlay always takes its explicit switch.
   */
  private static loadPluginSwitches(scopedSettings?: ScopedPluginSettings): { switches: Map<string, boolean>; defaultEnabled?: boolean } {
    return PluginManager.parsePluginSwitches(readWorldConfig(scopedSettings));
  }

  /** Reads the plugin switches out of an already merged world config. Throws when they are malformed. */
  public static parsePluginSwitches(
    worldConfig: unknown
  ): { switches: Map<string, boolean>; defaultEnabled?: boolean } {
    const config = worldConfig as { plugins?: unknown; disabledPlugins?: unknown };
    if (config.disabledPlugins !== undefined) {
      if (
        !Array.isArray(config.disabledPlugins) ||
        config.disabledPlugins.some(
          (pluginName) => typeof pluginName !== "string" || pluginName.trim().length === 0
        )
      ) {
        throw new Error("[plugins] world.json disabledPlugins must be a string[]");
      }
      console.warn(
        '[plugins] world.json disabledPlugins is deprecated and overrides "plugins" and plugin defaults except FreeToPlay; ' +
          'replace it with "plugins": { "Name": false }'
      );
      const switches = new Map<string, boolean>(config.disabledPlugins.map((name) => [normalizePluginName(name), false]));
      switches.set("freetoplay", isFreeToPlayWorld(config));
      return { switches, defaultEnabled: true };
    }
    const plugins = config.plugins ?? {};
    if (
      !plugins ||
      typeof plugins !== "object" ||
      Array.isArray(plugins) ||
      Object.values(plugins).some((enabled) => typeof enabled !== "boolean")
    ) {
      throw new Error('[plugins] world.json "plugins" must map plugin names to true or false');
    }
    return {
      switches: new Map(
        Object.entries(plugins as Record<string, boolean>).map(([name, enabled]) => [
          normalizePluginName(name),
          enabled,
        ])
      ),
    };
  }

  /** Reads the world.json `pluginConfig` map once (empty when unset or malformed). */
  private static loadPluginConfig(): Record<string, unknown> {
    if (PluginManager.pluginConfigCache) {
      return PluginManager.pluginConfigCache;
    }
    let parsed: unknown;
    try {
      parsed = (readWorldConfig() as { pluginConfig?: unknown }).pluginConfig;
    } catch {
      parsed = undefined;
    }
    PluginManager.pluginConfigCache =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    return PluginManager.pluginConfigCache;
  }

  /** Value of world.json `pluginConfig[key]`, or `defaultValue` when the key is unset. */
  public static getPluginConfig<T = unknown>(key: string, defaultValue?: T): T {
    if (typeof key !== "string" || key.length === 0) {
      return defaultValue as T;
    }
    const config = PluginManager.loadPluginConfig();
    return Object.prototype.hasOwnProperty.call(config, key)
      ? (config[key] as T)
      : (defaultValue as T);
  }

  /**
   * The plugin files the loader actually registered from `pluginDirectory` (resolved paths), or
   * null when loadFromDirectory has not loaded that directory (the docs script, tests).
   */
  public static getLoadedPluginFiles(pluginDirectory: string): ReadonlySet<string> | null {
    return PluginManager.loadedDirectory === path.resolve(pluginDirectory)
      ? PluginManager.loadedPluginFiles
      : null;
  }

  /** Every option a loaded plugin (or the core) declares, keyed by pluginConfig key. */
  public static getConfigDeclarations(): Map<
    string,
    { owner: string; decl: ConfigOptionDeclaration }
  > {
    const all = new Map<string, { owner: string; decl: ConfigOptionDeclaration }>();
    for (const [key, decl] of Object.entries(CORE_CONFIG_DECLARATIONS)) {
      all.set(key, { owner: "core", decl });
    }
    for (const [key, entry] of PluginManager.pluginConfigDeclarations) {
      all.set(key, entry);
    }
    return all;
  }

  /**
   * The valid option declarations of the plugins about to load, in discovery order. A malformed
   * `config`, an invalid declaration or a key core declares is logged with console.error and
   * dropped; a key two plugins declare is logged and kept for both, and the first that loads owns it.
   */
  private static checkConfigDeclarations(
    candidates: PluginLoadCandidate[]
  ): Map<PluginLoadCandidate, Record<string, ConfigOptionDeclaration>> {
    const accepted = new Map<PluginLoadCandidate, Record<string, ConfigOptionDeclaration>>();
    const owners = new Map<string, string>();
    for (const key of Object.keys(CORE_CONFIG_DECLARATIONS)) {
      owners.set(key, "core");
    }
    for (const candidate of candidates) {
      const config: unknown = candidate.plugin.config;
      if (config === undefined) {
        continue;
      }
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        console.error(
          `[plugins] ${candidate.pluginName}: config must be an object of option declarations; its config is ignored`
        );
        continue;
      }
      const kept: Record<string, ConfigOptionDeclaration> = {};
      for (const [key, decl] of Object.entries(config)) {
        const problems = validateDeclaration(key, decl);
        if (problems.length > 0) {
          console.error(
            `[plugins] ${candidate.pluginName}: invalid config declaration, ignored: ${problems.join("; ")}`
          );
          continue;
        }
        const existing = owners.get(key);
        if (existing === "core") {
          console.error(
            `[plugins] config key ${key} is declared by both core and ${candidate.pluginName}; core owns it and ${candidate.pluginName}'s declaration is ignored`
          );
          continue;
        }
        if (existing !== undefined) {
          // Not settled here: the first of the claimants that actually loads owns the key.
          console.error(
            `[plugins] config key ${key} is declared by both ${existing} and ${candidate.pluginName}; ${existing} is expected to own it, and ownership goes to the first of them that loads`
          );
        } else {
          owners.set(key, candidate.pluginName);
        }
        kept[key] = decl as ConfigOptionDeclaration;
      }
      accepted.set(candidate, kept);
    }
    return accepted;
  }

  private static recordLoadedConfigDeclarations(
    accepted: Map<PluginLoadCandidate, Record<string, ConfigOptionDeclaration>>
  ): void {
    PluginManager.pluginConfigDeclarations.clear();
    for (const [candidate, declarations] of accepted) {
      if (!PluginManager.loadedPlugins.includes(candidate.pluginName)) {
        continue;
      }
      for (const [key, decl] of Object.entries(declarations)) {
        if (PluginManager.pluginConfigDeclarations.has(key)) {
          continue; // an earlier loaded claimant owns it
        }
        PluginManager.pluginConfigDeclarations.set(key, {
          owner: candidate.pluginName,
          decl,
        });
      }
    }
  }

  /** Warns about undeclared scoped settings and values that do not fit their declaration. */
  private static warnAboutInvalidConfigValues(scopedSettings: ScopedPluginSettings): void {
    const config = PluginManager.loadPluginConfig();
    const declarations = PluginManager.getConfigDeclarations();
    const loadedNames = new Set(PluginManager.loadedPlugins.map(normalizePluginName));
    for (const [key, { plugin, setting }] of scopedSettings) {
      if (declarations.has(key) || !loadedNames.has(normalizePluginName(plugin))) continue;
      const exactKey = [...declarations.keys()].find((name) => name.toLowerCase() === key.toLowerCase());
      const hint = exactKey ? `; use the spelling in "${exactKey}"` : "";
      console.warn(`[plugins] world.json scoped setting plugins.${plugin}.${setting} has no declared key "${key}"${hint}`);
    }
    for (const [key, value] of Object.entries(config)) {
      const entry = declarations.get(key);
      if (!entry) {
        continue;
      }
      const check = checkConfigValue(entry.decl, value);
      if (check.ok === false) {
        console.warn(
          `[plugins] world.json pluginConfig "${key}" (${entry.owner}) ${check.error}; the value is used as written`
        );
      }
    }
  }

  private static collectPluginLoadCandidates(
    pluginPaths: string[]
  ): PluginLoadCandidate[] {
    const candidates: PluginLoadCandidate[] = [];

    for (const pluginPath of pluginPaths) {
      try {
        const imported = require(pluginPath);
        const plugin = (imported?.default ?? imported) as PluginModule;

        if (!plugin || typeof plugin.register !== "function") {
          console.warn(
            `[plugins] skipped ${path.basename(
              pluginPath
            )}: missing register(api) export`
          );
          continue;
        }

        const fallbackName = path.basename(pluginPath, path.extname(pluginPath));
        const pluginName =
          typeof plugin.name === "string" && plugin.name.trim().length > 0
            ? plugin.name.trim()
            : fallbackName;
        const dependsOn = PluginManager.normalizePluginDependencies(
          pluginName,
          plugin.dependsOn,
          pluginPath
        );

        candidates.push({
          pluginPath,
          plugin,
          pluginName,
          dependsOn,
        });
      } catch (err) {
        console.error(
          `[plugins] failed to load ${path.basename(pluginPath)}`,
          err
        );
      }
    }

    return candidates;
  }

  public static normalizePluginDependencies(
    pluginName: string,
    dependsOn: unknown,
    pluginPath: string
  ): string[] {
    if (dependsOn == null) {
      return [];
    }
    if (!Array.isArray(dependsOn)) {
      console.warn(
        `[plugins] ${pluginName} ignored invalid dependsOn in ${path.basename(
          pluginPath
        )}: expected string[]`
      );
      return [];
    }

    const normalized: string[] = [];
    for (const dep of dependsOn) {
      if (typeof dep !== "string" || dep.trim().length === 0) {
        console.warn(
          `[plugins] ${pluginName} ignored invalid dependency value in ${path.basename(
            pluginPath
          )}`
        );
        continue;
      }

      const dependencyName = dep.trim();
      if (dependencyName === pluginName) {
        console.warn(
          `[plugins] ${pluginName} ignored self dependency in ${path.basename(
            pluginPath
          )}`
        );
        continue;
      }
      if (!normalized.includes(dependencyName)) {
        normalized.push(dependencyName);
      }
    }
    return normalized;
  }

  private static loadPluginCandidatesWithDependencies(
    candidates: PluginLoadCandidate[]
  ): void {
    const pending = [...candidates];
    const loadedByName = new Set<string>();

    while (pending.length > 0) {
      let progress = false;
      const deferred: PluginLoadCandidate[] = [];
      for (let i = 0; i < pending.length; i++) {
        const candidate = pending[i];
        const missingDeps = candidate.dependsOn.filter(
          (dependency) => !loadedByName.has(dependency)
        );
        if (missingDeps.length > 0) {
          continue;
        }

        const api = PluginManager.registerPluginCandidate(candidate);
        if (api && !candidate.deferredApi) {
          loadedByName.add(candidate.pluginName);
          if (typeof candidate.plugin.registerDeferred === "function") {
            deferred.push({ ...candidate, dependsOn: [], deferredApi: api });
          }
        }
        pending.splice(i, 1);
        i--;
        progress = true;
      }

      if (deferred.length > 0) {
        pending.push(...deferred);
        pending.sort((a, b) => a.pluginPath.localeCompare(b.pluginPath));
      }
      if (!progress) {
        break;
      }
    }

    if (pending.length === 0) {
      return;
    }

    for (const unresolved of pending) {
      const missingDeps = unresolved.dependsOn.filter(
        (dependency) => !loadedByName.has(dependency)
      );
      console.warn(
        `[plugins] skipped ${unresolved.pluginName}: unresolved dependsOn [${missingDeps.join(
          ", "
        )}]`
      );
    }
  }

  private static registerPluginCandidate(
    candidate: PluginLoadCandidate
  ): PluginApi | null {
    const previousPlugin = PluginContext.enter(candidate.pluginName);
    try {
      const api = candidate.deferredApi ?? PluginManager.createApi(candidate.pluginName);
      if (candidate.deferredApi) {
        candidate.plugin.registerDeferred?.(api);
      } else {
        candidate.plugin.register(api);
        PluginManager.loadedPlugins.push(candidate.pluginName);
        PluginManager.loadedPluginFiles.add(path.resolve(candidate.pluginPath));
      }
      return api;
    } catch (err) {
      // A conflicting deployment, or saves that can't be opened, must reach Server.main's fatal bootstrap catch.
      if (err instanceof WorldProfileConflictError || err instanceof SavesUnavailableError) throw err;
      console.error(
        `[plugins] failed to initialize ${path.basename(candidate.pluginPath)}`,
        err
      );
      return null;
    } finally {
      PluginContext.exit(previousPlugin);
    }
  }

  /**
   * Core classes/helpers shared by every plugin as `api.core`. Built lazily from
   * require() so import cycles (CombatFactory <-> PluginManager) are already settled
   * by the time plugins load. One shared object for the whole process.
   */
  private static getCoreApi(): PluginCoreApi {
    if (PluginManager.pluginCoreApi) {
      return PluginManager.pluginCoreApi;
    }
    const combat = "../game/content/combat";
    const model = "../game/model";
    PluginManager.pluginCoreApi = Object.freeze({
      Player: require("../game/entity/impl/player/Player").Player,
      PlayerSession: require("../net/PlayerSession").PlayerSession,
      CrossFloor: require("../game/CrossFloor").CrossFloor,
      RemoteView: require("../game/RemoteView").RemoteView,
      setSeatedPose: require("../game/model/SeatedPose").setSeatedPose,
      WorldConfigCatalog: require("./WorldConfigCatalog").WorldConfigCatalog,
      WorldConfigStore: require("../game/definition/WorldConfigStore").WorldConfigStore,
      MeleeCombatMethod: require(`${combat}/method/impl/MeleeCombatMethod`).MeleeCombatMethod,
      RangedCombatMethod: require(`${combat}/method/impl/RangedCombatMethod`).RangedCombatMethod,
      MagicCombatMethod: require(`${combat}/method/impl/MagicCombatMethod`).MagicCombatMethod,
      TeleBlock: require(`${combat}/magic/TeleBlock`).TeleBlock,
      CombatMethod: require(`${combat}/method/CombatMethod`).CombatMethod,
      CombatSpecial: require(`${combat}/CombatSpecial`).CombatSpecial,
      CombatFactory: require(`${combat}/CombatFactory`).CombatFactory,
      HitQueue: require(`${combat}/hit/HitQueue`).HitQueue,
      BonusManager: require(`${model}/equipment/BonusManager`).BonusManager,
      EquipmentRequirements: require(`${model}/equipment/EquipmentRequirements`).EquipmentRequirements,
      WeaponInterfaces: require(`${combat}/WeaponInterfaces`).WeaponInterfaces,
      Barrows: require(`${combat}/Barrows`).Barrows,
      applyPrayerDrainModifiers: require(`${combat}/EquipmentEffects`).applyPrayerDrainModifiers,
      hitTargetOf: require(`${combat}/EquipmentEffects`).hitTargetOf,
      withHitVictim: require(`${combat}/EquipmentEffects`).withHitVictim,
      CombatEquipment: require(`${combat}/CombatEquipment`).CombatEquipment,
      CombatRange: require(`${combat}/CombatRange`).CombatRange,
      CombatPosition: require(`${combat}/CombatPosition`).CombatPosition,
      CanAttackResponse: require(`${combat}/CombatFactory`).CanAttackResponse,
      CombatType: require(`${combat}/CombatType`).CombatType,
      SkullType: require(`${model}/SkullType`).SkullType,
      CombatConstants: require(`${combat}/CombatConstants`).CombatConstants,
      DamageFormulas: require(`${combat}/formula/DamageFormulas`).DamageFormulas,
      AccuracyFormulasDpsCalc: require(`${combat}/formula/AccuracyFormulasDpsCalc`).AccuracyFormulasDpsCalc,
      PendingHit: require(`${combat}/hit/PendingHit`).PendingHit,
      HitDamage: require(`${combat}/hit/HitDamage`).HitDamage,
      HitMask: require(`${combat}/hit/HitMask`).HitMask,
      RangedWeapon: require(`${combat}/ranged/RangedData`).RangedWeapon,
      RangedWeaponType: require(`${combat}/ranged/RangedData`).RangedWeaponType,
      Ammunition: require(`${combat}/ranged/RangedData`).Ammunition,
      WeaponProfiles: require(`${combat}/WeaponProfile`).WeaponProfiles,
      FightStyle: require(`${combat}/FightStyle`).FightStyle,
      FightType: require(`${combat}/FightType`).FightType,
      WeaponInterfaceManager: require(`${combat}/WeaponInterfaceManager`).WeaponInterfaceManager,
      PrayerHandler: require("../game/content/PrayerHandler").PrayerHandler,
      PrayerData: require("../game/content/PrayerHandler").PrayerData,
      ItemActionPacketListener: require("../net/packet/impl/ItemActionPacketListener").ItemActionPacketListener,
      castAlchemy: (player, spellId, itemId, slot, source) => {
        const { MagicOnItemPacketListener } = require("../net/packet/impl/MagicOnItemPacketListener");
        const listener = new MagicOnItemPacketListener();
        return listener.castOnItem(player, typeof spellId === "string" ? listener.resolveSpellId(spellId) : spellId, itemId, slot, source);
      },
      examineItem: require("../game/content/ExaminePrice").examineItem,
      ChatType: require("../net/protocol/ClientProtocol").ChatType,
      resolveChatHighlights: require("../net/protocol/ClientProtocol").resolveChatHighlights,
      DuelRule: require("../game/content/Duelling").DuelRule,
      RegionManager: require("../game/collision/RegionManager").RegionManager,
      Animation: require(`${model}/Animation`).Animation,
      Graphic: require(`${model}/Graphic`).Graphic,
      GraphicHeight: require(`${model}/GraphicHeight`).GraphicHeight,
      Priority: require(`${model}/Priority`).Priority,
      Projectile: require(`${model}/Projectile`).Projectile,
      Skill: require(`${model}/Skill`).Skill,
      SkillManager: require("../game/content/skill/SkillManager").SkillManager,
      Item: require(`${model}/Item`).Item,
      Flag: require(`${model}/Flag`).Flag,
      Appearance: require(`${model}/Appearance`).Appearance,
      // A bot account: its session with no client and its save (the bot frameworks spawn with these; Player is above).
      BotPlayerSession: require("../net/BotPlayerSession").BotPlayerSession,
      PlayerSave: require("../game/entity/impl/player/persistence/PlayerSave").PlayerSave,
      Direction: require(`${model}/Direction`).Direction,
      Equipment: require(`${model}/container/impl/Equipment`).Equipment,
      Bank: require(`${model}/container/impl/Bank`).Bank,
      Inventory: require(`${model}/container/impl/Inventory`).Inventory,
      PlayerStatus: require(`${model}/PlayerStatus`).PlayerStatus,
      Task: require("../game/task/Task").Task,
      TaskType: require("../game/task/TaskType").TaskType,
      CountdownTask: require("../game/task/impl/CountdownTask").CountdownTask,
      ForceMovement: require(`${model}/ForceMovement`).ForceMovement,
      ForceMovementTask: require("../game/task/impl/ForceMovementTask").ForceMovementTask,
      TimedObjectReplacementTask: require("../game/task/impl/TimedObjectReplacementTask").TimedObjectReplacementTask,
      TaskManager: require("../game/task/TaskManager").TaskManager,
      NPCRespawnTask: require("../game/task/impl/NPCRespawnTask").NPCRespawnTask,
      NPCDeathTask: require("../game/task/impl/NPCDeathTask").NPCDeathTask,
      ItemIdentifiers: require("../util/ItemIdentifiers").ItemIdentifiers,
      ItemIds: require("../util/IdEnums").ItemIds,
      NpcIdentifiers: require("../util/NpcIdentifiers").NpcIdentifiers,
      ObjectIdentifiers: require("../util/ObjectIdentifiers").ObjectIdentifiers,
      ShopIdentifiers: require("../util/ShopIdentifiers").ShopIdentifiers,
      Misc: require("../util/Misc").Misc,
      ChatTextLayout: require("../game/model/dialogues/ChatTextLayout").ChatTextLayout,
      TimerKey: require("../util/timers/TimerKey").TimerKey,
      SecondsTimer: require(`${model}/SecondsTimer`).SecondsTimer,
      Sound: require("../game/Sound").Sound,
      Sounds: require("../game/Sounds").Sounds,
      NpcCombatSounds: require("../game/definition/NpcCombatSounds").NpcCombatSounds,
      EquipmentSounds: require("../game/definition/EquipmentSounds").EquipmentSounds,
      Location: require(`${model}/Location`).Location,
      Mobile: require("../game/entity/impl/Mobile").Mobile,
      ActorVisuals: require("../game/model/ActorVisuals").ActorVisuals,
      encodePluginMessage: require("../net/protocol/ClientProtocol").encodePluginMessage,
      encodeChatMessage: require("../net/protocol/ClientProtocol").encodeChatMessage,
      encodeClanSettingsFull: require("../net/protocol/ClientProtocol").encodeClanSettingsFull,
      encodeClanChannelFull: require("../net/protocol/ClientProtocol").encodeClanChannelFull,
      encodeClanChannelDelta: require("../net/protocol/ClientProtocol").encodeClanChannelDelta,
      encodeClanSettingsDelta: require("../net/protocol/ClientProtocol").encodeClanSettingsDelta,
      encodeClanVar: require("../net/protocol/ClientProtocol").encodeClanVar,
      MOBILE_CLIENT_ATTRIBUTE: require("../net/protocol/ClientProtocol").MOBILE_CLIENT_ATTRIBUTE,
      NATIVE_CLIENT_ATTRIBUTE: require("../net/protocol/ClientProtocol").NATIVE_CLIENT_ATTRIBUTE,
      SEARCH_HIDE_PARAM_ATTRIBUTE: require("../net/protocol/ClientProtocol").SEARCH_HIDE_PARAM_ATTRIBUTE,
      XPDROPS_ENABLED_ATTRIBUTE: require("../net/protocol/ClientProtocol").XPDROPS_ENABLED_ATTRIBUTE,
      encodeGameframeBootstrap: require("../net/protocol/ClientProtocol").encodeGameframeBootstrap,
      resolveGameframeRoot: require("../net/protocol/ClientProtocol").resolveGameframeRoot,
      orbsGroupFor: require("../net/protocol/ClientProtocol").orbsGroupFor,
      dataOrbsHidden: require("../net/protocol/ClientProtocol").dataOrbsHidden,
      encodeFinePosition: require("../net/protocol/ClientProtocol").encodeFinePosition,
      encodePlayJingle: require("../net/protocol/ClientProtocol").encodePlayJingle,
      Boundary: require(`${model}/Boundary`).Boundary,
      PolygonalBoundary: require(`${model}/PolygonalBoundary`).PolygonalBoundary,
      Area: require(`${model}/areas/Area`).Area,
      ServerPerf: require("../util/ServerPerf").ServerPerf,
      AreaManager: require(`${model}/areas/AreaManager`).AreaManager,
      PluginPerf: Object.freeze({
        snapshot: (limit?: number) => PluginManager.getPluginPerformanceSnapshot(limit),
        reset: () => PluginManager.resetPluginPerformanceStats(),
        setEnabled: (enabled: boolean) => PluginManager.setPluginPerformanceProfilingEnabled(enabled),
        isEnabled: () => PluginManager.isPluginPerformanceProfilingEnabled(),
      }),
      World: require("../game/World").World,
      DisplayNames: require("../game/entity/impl/player/DisplayNames").DisplayNames,
      encodeCharacterList: require("../net/protocol/ClientProtocol").encodeCharacterList,
      encodeCharacterResult: require("../net/protocol/ClientProtocol").encodeCharacterResult,
      LOGIN_FLAG_CHARACTER_SELECT: require("../net/login/LoginTokens").LOGIN_FLAG_CHARACTER_SELECT,
      MAIN_PROFILE: require("../game/entity/impl/player/persistence/PlayerProfile").MAIN_PROFILE,
      LEAGUE_PROFILE: require("../game/entity/impl/player/persistence/PlayerProfile").LEAGUE_PROFILE,
      HARDCORE_PROFILE: require("../game/entity/impl/player/persistence/PlayerProfile").HARDCORE_PROFILE,
      PLAYER_PROFILES: require("../game/entity/impl/player/persistence/PlayerProfile").PLAYER_PROFILES,
      Skills: require("../game/content/skill/SkillManager").Skills,
      Accounts: require("../game/entity/impl/player/Accounts").Accounts,
      BoatManager: require("../game/content/sailing/BoatManager").BoatManager,
      BOAT_VIEW_DISTANCE: require("../game/content/sailing/WorldEntitySync").BOAT_VIEW_DISTANCE,
      Sailing: require("../game/content/sailing/Sailing").Sailing,
      BoatMoveMode: require("../game/content/sailing/Boat").BoatMoveMode,
      GameObject: require("../game/entity/impl/object/GameObject").GameObject,
      PrivateArea: require(`${model}/areas/impl/PrivateArea`).PrivateArea,
      TemplatedInstanceArea: require(`${model}/areas/impl/TemplatedInstanceArea`).TemplatedInstanceArea,
      ObjectManager: require("../game/entity/impl/object/ObjectManager").ObjectManager,
      OperationType: require("../game/entity/impl/object/ObjectManager").OperationType,
      LocModelType: require("../game/cache/codec/rs/config/loctype/LocModelType").LocModelType,
      MapObjects: require("../game/entity/impl/object/MapObjects").MapObjects,
      ItemOnGroundManager: require("../game/entity/impl/grounditem/ItemOnGroundManager").ItemOnGroundManager,
      GroundItemOperationType: require("../game/entity/impl/grounditem/ItemOnGroundManager").OperationType,
      ItemOnGround: require("../game/entity/impl/grounditem/ItemOnGround").ItemOnGround,
      GroundItemState: require("../game/entity/impl/grounditem/ItemOnGround").State,
      ItemDefinition: require("../game/definition/ItemDefinition").ItemDefinition,
      EquipPacketListener: require("../net/packet/impl/EquipPacketListener").EquipPacketListener,
      PlayerDeathTask: require("../game/task/impl/PlayerDeath").PlayerDeathTask,
      CombatPoisonData: require("../game/task/impl/CombatPoisonEffect").CombatPoisonData,
      CombatPoisonEffect: require("../game/task/impl/CombatPoisonEffect").CombatPoisonEffect,
      CacheDefinitions: require("../game/cache/CacheDefinitions").CacheDefinitions,
      encodeContentData: require("../net/protocol/ClientProtocol").encodeContentData,
      loadedSpawnSources: DefinitionLoader.loadedSpawnSources.bind(DefinitionLoader),
      CacheMaps: require("../game/cache/CacheMaps").CacheMaps,
      MapRegionReplacementManager: require("../game/collision/MapRegionReplacementManager").MapRegionReplacementManager,
      readTemplateRegion: require("../game/collision/TemplateRegionData").readTemplateRegion,
      Wilderness: require("../game/content/wilderness/Wilderness").Wilderness,
      PathFinder: require(`${model}/movement/path/PathFinder`).PathFinder,
      RsmodRouteFinding: require(`${model}/movement/path/RsmodRouteFinding`).RsmodRouteFinding,
      NpcDefinition: require("../game/definition/NpcDefinition").NpcDefinition,
      NpcSpawnDefinition: require("../game/definition/NpcSpawnDefinition").NpcSpawnDefinition,
      ObjectDefinition: require("../game/definition/ObjectDefinition").ObjectDefinition,
      MagicSpellbook: require(`${model}/MagicSpellbook`).MagicSpellbook,
      ItemAliases: require(`${model}/ItemAliases`).ItemAliases,
      Spell: require(`${combat}/magic/Spell`).Spell,
      CombatNormalSpell: require(`${combat}/magic/CombatNormalSpell`).CombatNormalSpell,
      CombatSpells: require(`${combat}/magic/CombatSpells`).CombatSpells,
      Autocasting: require(`${combat}/magic/Autocasting`).Autocasting,
      NPC: require("../game/entity/impl/npc/NPC").NPC,
      NpcSpawnDefinitionLoader: require("../game/definition/loader/impl/NpcSpawnDefinitionLoader").NpcSpawnDefinitionLoader,
      GameConstants: require("../game/GameConstants").GameConstants,
      Music: require("../game/Music").Music,
      // world.json accessors (isMembersWorld, isMembersArea, WORLD_SPAWN, zone boundaries).
      WorldDefinition: require("../game/definition/WorldDefinition"),
      // examineItem(player, itemId, amount): an item's examine line and its price, as the bank says them.
      ExaminePrice: require("../game/content/ExaminePrice"),
      TeleportHandler: require(`${model}/teleportation/TeleportHandler`).TeleportHandler,
      TeleportType: require(`${model}/teleportation/TeleportType`).TeleportType,
      DialogueChainBuilder: require(`${model}/dialogues/builders/DialogueChainBuilder`).DialogueChainBuilder,
      NpcDialogue: require(`${model}/dialogues/entries/impl/NpcDialogue`).NpcDialogue,
      PlayerDialogue: require(`${model}/dialogues/entries/impl/PlayerDialogue`).PlayerDialogue,
      OptionDialogue: require(`${model}/dialogues/entries/impl/OptionDialogue`).OptionDialogue,
      StatementDialogue: require(`${model}/dialogues/entries/impl/StatementDialogue`).StatementDialogue,
      ItemStatementDialogue: require(`${model}/dialogues/entries/impl/ItemStatementDialogue`).ItemStatementDialogue,
      DoubleItemStatementDialogue: require(`${model}/dialogues/entries/impl/DoubleItemStatementDialogue`).DoubleItemStatementDialogue,
      GraphicStatementDialogue: require(`${model}/dialogues/entries/impl/GraphicStatementDialogue`).GraphicStatementDialogue,
      ActionDialogue: require(`${model}/dialogues/entries/impl/ActionDialogue`).ActionDialogue,
      EndDialogue: require(`${model}/dialogues/entries/impl/EndDialogue`).EndDialogue,
      CreationMenu: require(`${model}/menu/CreationMenu`).CreationMenu,
      PlayerRights: require("../game/model/rights/PlayerRights").PlayerRights,
      PlayerRanks: require("../game/model/rights/PlayerRanks").PlayerRanks,
      PasswordUtil: require("../util/PasswordUtil").PasswordUtil,
      Server: require("../Server").Server,
      PluginManager: require("./PluginManager").PluginManager,
      CustomInterfaceRegistry,
      ShopManager: require("../game/model/container/shop/ShopManager").ShopManager,
      DialogueExpression: require("../game/model/dialogues/DialogueExpression").DialogueExpression,
      ShopDefinition: require("../game/definition/ShopDefinition").ShopDefinition,
      MultiChatboxPrompt: require("../game/model/menu/MultiChatboxPrompt").MultiChatboxPrompt,
      ChatPacketListener: require("../net/packet/impl/ChatPacketListener").ChatPacketListener,
      TradeState: require("../game/content/Trading").TradeState,
      controlPlayer: require("../net/NetworkBuilder").controlPlayer,
      releasePlayerControl: require("../net/NetworkBuilder").releasePlayerControl,
      endPlayerControl: require("../net/NetworkBuilder").endPlayerControl,
      recordClient: require("../net/ClientRecorder").recordClient,
      recordArea: require("../net/ClientRecorder").recordArea,
      dispatchClientMessages: require("../net/NetworkBuilder").dispatchClientMessages,
      attachBotInput: require("../net/NetworkBuilder").attachBotInput,
      connectHeadlessClient: require("../net/NetworkBuilder").connectHeadlessClient,
      CachePipeline: require("../game/cache/CachePipeline").CachePipeline,
      CacheIndexDat2: require("../game/cache/codec/rs/cache/CacheIndex").CacheIndexDat2,
      encodeRebuildRegion: require("../net/protocol/ClientProtocol").encodeRebuildRegion,
      encodeLocAddChange: require("../net/protocol/ClientProtocol").encodeLocAddChange,
      encodeLocDel: require("../net/protocol/ClientProtocol").encodeLocDel,
      getTemplateRegion: require("../game/collision/TemplateRegionData").getTemplateRegion,
      templateChunkKey: require("../game/collision/TemplateRegionData").templateChunkKey,
      rotateChunkLoc: require(`${model}/areas/impl/TemplatedInstanceArea`).rotateChunkLoc,
      rotateChunkTile: require(`${model}/areas/impl/TemplatedInstanceArea`).rotateChunkTile,
      PrivateChatStatus: require(`${model}/PlayerRelations`).PrivateChatStatus,
      SpellTeleports: require(`${combat}/magic/SpellTeleports`).SpellTeleports,
      LunarSpells: require(`${combat}/magic/LunarSpells`).LunarSpells,
      SpellbookLocks: require(`${combat}/magic/SpellbookLocks`),
      EffectSpells: require(`${combat}/magic/EffectSpells`).EffectSpells,
      ArceuusSpells: require(`${combat}/magic/ArceuusSpells`).ArceuusSpells,
      ArceuusOfferings: require(`${combat}/magic/ArceuusOfferings`),
    });
    return PluginManager.pluginCoreApi;
  }

  private static createApi(
    pluginName: string,
    profileName = pluginName,
    npcInteractions: {
      definitions: Array<PluginNpcInteractionDefinition & { npcId: number }>;
      sourceRegistered: boolean;
    } = { definitions: [], sourceRegistered: false }
  ): PluginApi {
    const hookProfile = (handler: Function) => ({
      pluginName,
      profileName,
      handlerName: handler.name || "anonymous",
    });

    const registerNpcInteractionDefinition = (
      npcIds: number | number[],
      definition: PluginNpcInteractionDefinition
    ): void => {
      const normalizedNpcIds = Array.isArray(npcIds) ? npcIds : [npcIds];
      if (
        normalizedNpcIds.length === 0 ||
        normalizedNpcIds.some((npcId) => !Number.isInteger(npcId) || npcId < 0) ||
        !definition ||
        Array.isArray(definition) ||
        typeof definition !== "object"
      ) {
        console.warn(
          `[plugins] ${pluginName} attempted invalid NPC interaction definition registration`
        );
        return;
      }

      const normalized: PluginNpcInteractionDefinition = {};
      for (const property of [
        "firstClick",
        "secondClick",
        "thirdClick",
        "fourthClick",
        "fifthClick",
      ] as const) {
        const action = definition[property];
        if (action === undefined) {
          continue;
        }
        if (!action || Array.isArray(action) || typeof action !== "object") {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ${property} NPC interaction action`
          );
          return;
        }

        const hasShopId = action.shopId !== undefined;
        const hasTeleportLocation = action.teleportLocation !== undefined;
        if (Number(hasShopId) + Number(hasTeleportLocation) !== 1) {
          console.warn(
            `[plugins] ${pluginName} ${property} must define exactly one of shopId or teleportLocation`
          );
          return;
        }
        if (
          hasShopId &&
          (!Number.isInteger(action.shopId) || (action.shopId as number) < 0)
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ${property}.shopId`
          );
          return;
        }

        if (hasTeleportLocation) {
          const location = action.teleportLocation!;
          const z = location?.z ?? 0;
          if (
            !location ||
            !Number.isFinite(location.x) ||
            !Number.isFinite(location.y) ||
            !Number.isFinite(z)
          ) {
            console.warn(
              `[plugins] ${pluginName} attempted invalid ${property}.teleportLocation`
            );
            return;
          }
          normalized[property] = {
            teleportLocation: {
              x: Math.trunc(location.x),
              y: Math.trunc(location.y),
              z: Math.trunc(z),
            },
          };
        } else {
          normalized[property] = { shopId: action.shopId };
        }
      }

      if (
        !normalized.firstClick &&
        !normalized.secondClick &&
        !normalized.thirdClick &&
        !normalized.fourthClick &&
        !normalized.fifthClick
      ) {
        console.warn(
          `[plugins] ${pluginName} attempted empty NPC interaction definition registration`
        );
        return;
      }
      if (!npcInteractions.sourceRegistered) {
        DefinitionLoader.registerSource(
          NpcInteractionDefinitionLoader.DEFINITION_TYPE,
          pluginName,
          {
            name: pluginName,
            priority: 100,
            load: () => npcInteractions.definitions,
          }
        );
        npcInteractions.sourceRegistered = true;
      }
      for (const npcId of normalizedNpcIds) {
        npcInteractions.definitions.push({ npcId, ...normalized });
      }
    };

    const registerNpcClickHook = (
      clickType: number,
      npcIds: number | number[],
      handler: (event: PluginNpcInteractionEvent) => void | boolean,
      label = "npc"
    ): void => {
      const normalized = Array.isArray(npcIds) ? npcIds : [npcIds];
      const validIds = normalized.filter(
        (id) => Number.isInteger(id) && id >= 0
      ) as number[];
      if (
        validIds.length === 0 ||
        !Number.isInteger(clickType) ||
        clickType < 1 ||
        clickType > 5 ||
        typeof handler !== "function"
      ) {
        console.warn(
          `[plugins] ${pluginName} attempted invalid ${label} click hook registration ` +
          `npcIds=${JSON.stringify(npcIds)} clickType=${clickType}`
        );
        return;
      }
      if (validIds.length !== normalized.length) {
        console.warn(
          `[plugins] ${pluginName} ${label} click hook registration dropped invalid ids ` +
          `(kept ${validIds.length}/${normalized.length}): npcIds=${JSON.stringify(npcIds)}`
        );
      }

      const npcIdSet = new Set(validIds);
      NpcInteractionManager.registerPluginInteraction(
        pluginName,
        validIds,
        clickType,
        handler
      );
      PluginManager.npcInteractionHooks.push({
        ...hookProfile(handler),
        handler: (event) => {
          if (
            !event ||
            event.handled ||
            event.clickType !== clickType ||
            !npcIdSet.has(event.npcId)
          ) {
            return;
          }
          const result = handler(event);
          if (result !== false) {
            event.handled = true;
          }
        },
      });
    };

    const registerObjectClickHook = (
      clickType: number,
      objectIds: number | number[],
      handler: (event: PluginObjectInteractionEvent) => void | boolean,
      label = "object"
    ): void => {
      const normalized = Array.isArray(objectIds) ? objectIds : [objectIds];
      const validIds = normalized.filter(
        (id) => Number.isInteger(id) && id >= 0
      ) as number[];
      if (!validIds.length || typeof handler !== "function") {
        console.warn(
          `[plugins] ${pluginName} attempted invalid ${label} click hook registration objectIds=${JSON.stringify(objectIds)}`
        );
        return;
      }
      if (validIds.length !== normalized.length) {
        console.warn(
          `[plugins] ${pluginName} ${label} click hook registration dropped invalid ids ` +
          `(kept ${validIds.length}/${normalized.length}): objectIds=${JSON.stringify(objectIds)}`
        );
      }

      const hook: ObjectInteractionHook = {
        ...hookProfile(handler),
        order: PluginManager.nextObjectHookOrder++,
        handler: (event) => {
          if (handler(event) !== false) event.handled = true;
        },
      };
      for (const id of new Set(validIds)) {
        const key = `${id}:${clickType}`;
        const hooks = PluginManager.objectHooksById.get(key) ?? [];
        hooks.push(hook);
        PluginManager.objectHooksById.set(key, hooks);
      }
    };

    const registerGroundItemClickHook = (
      clickType: number,
      itemIds: number | number[],
      handler: (event: PluginGroundItemInteractionEvent) => void | boolean,
      label = "ground-item"
    ): void => {
      const normalized = Array.isArray(itemIds) ? itemIds : [itemIds];
      const validIds = normalized.filter(
        (id) => Number.isInteger(id) && id >= 0
      ) as number[];
      if (!validIds.length || typeof handler !== "function") {
        console.warn(
          `[plugins] ${pluginName} attempted invalid ${label} click hook registration itemIds=${JSON.stringify(itemIds)}`
        );
        return;
      }
      if (validIds.length !== normalized.length) {
        console.warn(
          `[plugins] ${pluginName} ${label} click hook registration dropped invalid ids ` +
          `(kept ${validIds.length}/${normalized.length}): itemIds=${JSON.stringify(itemIds)}`
        );
      }

      const itemIdSet = new Set(validIds);

      PluginManager.groundItemInteractionHooks.push({
        ...hookProfile(handler),
        handler: (event) => {
          if (!event || event.handled || event.clickType !== clickType) {
            return;
          }
          if (!itemIdSet.has(event.groundItemId)) {
            return;
          }

          const result = handler(event);
          if (result !== false) {
            event.handled = true;
          }
        },
      });
    };

    const registerButtonHook = (
      buttonIds: number | number[],
      handler: (event: PluginButtonClickEvent) => void | boolean,
      label = "button"
    ): void => {
      const normalized = Array.isArray(buttonIds) ? buttonIds : [buttonIds];
      const validIds = normalized.filter(
        (id) => Number.isInteger(id) && id >= 0
      ) as number[];
      if (!validIds.length || typeof handler !== "function") {
        console.warn(
          `[plugins] ${pluginName} attempted invalid ${label} hook registration buttonIds=${JSON.stringify(buttonIds)}`
        );
        return;
      }
      if (validIds.length !== normalized.length) {
        console.warn(
          `[plugins] ${pluginName} ${label} hook registration dropped invalid ids ` +
          `(kept ${validIds.length}/${normalized.length}): buttonIds=${JSON.stringify(buttonIds)}`
        );
      }

      const buttonIdSet = new Set(validIds);

      PluginManager.buttonClickHooks.push({
        ...hookProfile(handler),
        handler: (event) => {
          if (!event || event.handled || !buttonIdSet.has(event.buttonId)) {
            return;
          }

          const result = handler(event);
          if (result !== false) {
            event.handled = true;
          }
        },
      });
    };

    const registerInterfaceActionButtonHook = (
      buttonIds: number | number[],
      handler: (event: PluginInterfaceActionClickEvent) => void | boolean,
      label = "interface_action_button"
    ): void => {
      const normalized = Array.isArray(buttonIds) ? buttonIds : [buttonIds];
      const validIds = normalized.filter(
        (id) => Number.isInteger(id) && id >= 0
      ) as number[];
      if (!validIds.length || typeof handler !== "function") {
        console.warn(
          `[plugins] ${pluginName} attempted invalid ${label} hook registration buttonIds=${JSON.stringify(buttonIds)}`
        );
        return;
      }
      if (validIds.length !== normalized.length) {
        console.warn(
          `[plugins] ${pluginName} ${label} hook registration dropped invalid ids ` +
          `(kept ${validIds.length}/${normalized.length}): buttonIds=${JSON.stringify(buttonIds)}`
        );
      }

      const buttonIdSet = new Set(validIds);

      PluginManager.interfaceActionClickHooks.push({
        ...hookProfile(handler),
        handler: (event) => {
          if (!event || event.handled || !buttonIdSet.has(event.buttonId)) {
            return;
          }

          const result = handler(event);
          if (result !== false) {
            event.handled = true;
          }
        },
      });
    };

    const registerNpcActions = (
      names: string | string[] | null,
      actions: Record<string, (event: PluginNpcInteractionEvent) => void | boolean>
    ): void => {
      const handlers = new Map(Object.entries(actions ?? {}).filter(([, action]) => typeof action === "function"));
      const nameSet = names === null ? null : new Set(Array.isArray(names) ? names : [names]);
      // Name-specific actions are "specific" and run before the generic any-NPC hooks.
      const hookList = names === null
        ? PluginManager.npcAnyInteractionHooks
        : PluginManager.npcInteractionHooks;
      hookList.push({
        pluginName,
        profileName,
        handlerName: (event) =>
          handlers.get(event.definition?.getActions()?.[event.clickType - 1])?.name || "anonymous",
        handler: (event) => {
          if (event.handled || !Number.isInteger(event.clickType) || event.clickType < 1 || event.clickType > 5) return;
          const definition = event.definition;
          if (!definition || (nameSet !== null && !nameSet.has(definition.getName()))) return;
          const action = handlers.get(definition.getActions()?.[event.clickType - 1]);
          if (action && action(event) !== false) event.handled = true;
        },
      });
    };

    return {
      core: PluginManager.getCoreApi(),
      withProfileLabel: (label) => PluginManager.createApi(
        pluginName,
        typeof label === "string" && label.trim() ? label.trim() : profileName,
        npcInteractions
      ),
      onPlayerLocationChange: (handler) => {
        if (typeof handler === "function") {
          PluginManager.locationChangeHooks.push({ ...hookProfile(handler), handler });
        }
      },
      onPlayerMapSquareChange: (handler) => {
        if (typeof handler === "function") {
          PluginManager.mapSquareChangeHooks.push({ ...hookProfile(handler), handler });
        }
      },
      registerLoginExtension: (factory) => {
        if (typeof factory !== "function") throw new Error("Login extension must be a function");
        if (PluginManager.loginExtensionFactory) throw new Error("A login extension is already registered");
        PluginManager.loginExtensionFactory = { pluginName, factory };
      },
      onPlayerLogin: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.loginHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.username) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerDisconnect: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.disconnectHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.username) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerLogout: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.logoutHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.username) {
              return;
            }
            handler(event);
          },
        });
      },
      onSocialPacket: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.socialPacketHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.packet) {
              return;
            }
            handler(event);
          },
        });
      },
      onServerStartup: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.serverStartupHooks.push({ ...hookProfile(handler), handler });
      },
      onServerShutdown: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.serverShutdownHooks.push({ ...hookProfile(handler), handler });
      },
      onFriendAdd: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.friendAddHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.other) {
              return;
            }
            handler(event);
          },
        });
      },
      onFriendRemove: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.friendRemoveHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.other) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerProcess: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerProcessHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onZoneEnter: (zone, handler) => {
        if (typeof handler !== "function" || !zone) {
          return;
        }
        PluginManager.zoneHooks.push({ pluginName, zone, onEnter: handler });
      },
      onZoneExit: (zone, handler) => {
        if (typeof handler !== "function" || !zone) {
          return;
        }
        PluginManager.zoneHooks.push({ pluginName, zone, onExit: handler });
      },
      spawnNpc: (definition) => PluginManager.spawnNpc(definition, pluginName),
      removeNpc: (npc) => PluginManager.removeNpc(npc),
      onExperienceGained: (handler) => {
        if (typeof handler === "function") PluginManager.experienceGainedHooks.push({ ...hookProfile(handler), handler });
      },
      onPlayerLevelUp: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerLevelUpHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !event.skill ||
              !Number.isInteger(event.oldLevel) ||
              !Number.isInteger(event.newLevel)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onCustomEvent: (eventName, handler) => {
        if (
          !isPluginCustomEventName(eventName) ||
          typeof handler !== "function"
        ) {
          return;
        }
        const hooks = PluginManager.customEventHooks.get(eventName) ?? [];
        hooks.push({
          ...hookProfile(handler),
          handler,
        });
        PluginManager.customEventHooks.set(eventName, hooks);
      },
      onRegionLoaded: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.regionLoadedHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !Number.isInteger(event.regionId) ||
              !Number.isInteger(event.absX) ||
              !Number.isInteger(event.absY)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onActiveRegionsUpdated: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.activeRegionsHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !Array.isArray(event.regions) || !Array.isArray(event.regionKeys)) {
              return;
            }
            handler(event);
          },
        });
      },
      onPathBlocked: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.pathBlockedHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.entity || !event.from || !event.to) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerPathBlocked: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.pathBlockedHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.isPlayer || !event.entity || !event.username) {
              return;
            }
            handler(event as PluginPlayerPathBlockedEvent);
          },
        });
      },
      onObjectInteraction: (
        handler: string | ((event: PluginObjectInteractionEvent) => void),
        actions?: Record<string, (event: PluginObjectInteractionEvent) => void | boolean>,
        options?: PluginObjectInteractionOptions
      ) => {
        if (typeof handler !== "function" && (typeof handler !== "string" || !actions)) {
          return;
        }
        // A named fallback sorts after every hook registered without one, whatever the load order.
        const order = PluginManager.nextObjectHookOrder++ +
          (typeof handler === "string" && options?.fallback ? PluginManager.OBJECT_FALLBACK_ORDER : 0);
        if (typeof handler === "function") {
          PluginManager.objectInteractionHooks.push({ ...hookProfile(handler), order, handler });
          return;
        }
        const namedActions = new Map(Object.entries(actions).filter(([, action]) => typeof action === "function"));
        const hooks = PluginManager.objectHooksByName.get(handler) ?? [];
        hooks.push({
          pluginName,
          profileName,
          handlerName: (event) => namedActions.get(
            event.definition?.getInteractions()?.[event.clickType - 1]
          )?.name || "anonymous",
          order,
          handler: (event) => {
            if (!Number.isInteger(event.clickType) || event.clickType < 1 || event.clickType > 5) return;
            const action = namedActions.get(event.definition?.getInteractions()?.[event.clickType - 1]);
            if (action && action(event) !== false) event.handled = true;
          },
        });
        PluginManager.objectHooksByName.set(handler, hooks);
      },
      onObjectRoute: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.objectRouteHooks.push({ ...hookProfile(handler), handler });
      },
      setDeckReach: (objectIds, tiles) => {
        for (const id of objectIds ?? []) PluginManager.deckReach.set(id, tiles);
      },
      setUsableFromDeck: (namesOrIds) => {
        for (const entry of namesOrIds ?? []) PluginManager.usableFromDeck.add(entry);
      },
      onWalkRoute: (handler) => {
        if (typeof handler === "function") {
          PluginManager.walkRouteHooks.push({ ...hookProfile(handler), handler });
        }
      },
      onNpcRoute: (handler) => {
        if (typeof handler === "function") PluginManager.npcRouteHooks.push({ ...hookProfile(handler), handler });
      },
      onNpcAttackOption: (handler: (event: PluginNpcAttackOptionEvent) => void) => {
        if (typeof handler === "function") {
          PluginManager.npcAttackOptionHooks.push({ ...hookProfile(handler), handler });
        }
      },
      onWorldEntityInteraction: (handler: (event: PluginWorldEntityInteractionEvent) => void) => {
        if (typeof handler === "function") {
          PluginManager.worldEntityInteractionHooks.push({ ...hookProfile(handler), handler });
        }
      },
      onBeforeNpcInteraction: (handler) => {
        if (typeof handler === "function") PluginManager.beforeNpcInteractionHooks.push({ ...hookProfile(handler), handler });
      },
      onBeforeObjectInteraction: (handler) => {
        if (typeof handler === "function") PluginManager.beforeObjectInteractionHooks.push({ ...hookProfile(handler), handler });
      },
      onNpcInteraction: (
        handler: string | ((event: PluginNpcInteractionEvent) => void),
        actions?: Record<string, (event: PluginNpcInteractionEvent) => void | boolean>
      ) => {
        if (typeof handler === "function") {
          PluginManager.npcInteractionHooks.push({ ...hookProfile(handler), handler });
        } else if (typeof handler === "string" && actions) {
          registerNpcActions(handler, actions);
        }
      },
      onNpcsInteraction: (
        names: string[],
        actions: Record<string, (event: PluginNpcInteractionEvent) => void | boolean>
      ) => {
        if (!Array.isArray(names) || !actions) return;
        const valid = names.filter((name) => typeof name === "string" && name.length > 0);
        if (valid.length !== names.length) {
          console.warn(`[plugins] ${pluginName} onNpcsInteraction dropped ${names.length - valid.length} invalid name(s)`);
        }
        if (valid.length) registerNpcActions(valid, actions);
      },
      onAnyNpcInteraction: (actions) => registerNpcActions(null, actions),
      onNpcDialogueVariant: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.npcDialogueVariantHooks.push({ pluginName, handler });
      },
      onNpcDialogueCondition: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.npcDialogueConditionHooks.push({ pluginName, handler });
      },
      registerNpcInteraction: registerNpcInteractionDefinition,
      registerArea: (area) => {
        area.pluginName = pluginName;
        area.profileName = profileName;
        require("../game/model/areas/AreaManager").AreaManager.areas.push(area);
      },
      onNpcDeath: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.npcDeathHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.killer || !event.npc) {
              return;
            }
            handler(event);
          },
        });
      },
      onNpcDeathAnimation: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.npcDeathAnimationHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (event?.npc) {
              handler(event);
            }
          },
        });
      },
      onNpcBeforeDeath: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.npcBeforeDeathHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (event?.npc) {
              handler(event);
            }
          },
        });
      },
      onNpcHitModify: (handler, options) => {
        if (typeof handler !== "function") {
          return;
        }
        const hook: PluginHook<PluginNpcHitModifyEvent> = {
          ...hookProfile(handler),
          handler: (event) => {
            if (event?.npc && event?.hit) {
              handler(event);
            }
          },
        };
        // Base handlers (stats such as flat armour) run before every ordinary handler, in
        // registration order, so content hooks read the damage the target really takes.
        if (options?.stage === "base") {
          PluginManager.npcHitModifyHooks.splice(PluginManager.npcHitModifyBaseCount++, 0, hook);
        } else {
          PluginManager.npcHitModifyHooks.push(hook);
        }
      },
      onPlayerHitModify: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerHitModifyHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (event?.player && event?.hit) {
              handler(event);
            }
          },
        });
      },
      onCanAttack: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canAttackHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.attacker || !event.target) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanTeleport: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canTeleportHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanLogout: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canLogoutHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanEat: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canEatHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !Number.isInteger(event.itemId)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onFiremakingBlocked: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.firemakingBlockedHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.location) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanDrink: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canDrinkHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !Number.isInteger(event.itemId)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanTrade: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canTradeHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.target) {
              return;
            }
            handler(event);
          },
        });
      },
      onTradeRequest: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.tradeRequestHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.target) {
              return;
            }
            handler(event);
          },
        });
      },
      onTradeCompleted: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.tradeCompletedHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.partner || !Array.isArray(event.received)) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerFollow: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerFollowHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.leader) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerAttack: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerAttackHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.target) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanBank: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canBankHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanBankItem: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.canBankItemHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event?.player || !event.item) return;
            handler(event);
          },
        });
      },
      onCanShop: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canShopHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onShouldDropItemsOnDeath: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.shouldDropItemsOnDeathHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onShouldKeepItemOnDeath: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.shouldKeepItemOnDeathHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.item) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerDeathDrops: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerDeathDropsHooks.push({ ...hookProfile(handler), handler });
      },
      onPlayerDeathItemDrop: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerDeathItemDropHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.item) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanUseItem: (handler) => {
        if (typeof handler === "function") PluginManager.canUseItemHooks.push({ ...hookProfile(handler), handler });
      },
      onCanGainExperience: (handler) => {
        if (typeof handler === "function") PluginManager.canGainExperienceHooks.push({ ...hookProfile(handler), handler });
      },
      onCanSpawnNpc: (handler) => {
        if (typeof handler === "function") PluginManager.canSpawnNpcHooks.push({ ...hookProfile(handler), handler });
      },
      onCanStockItem: (handler) => {
        if (typeof handler === "function") PluginManager.canStockItemHooks.push({ ...hookProfile(handler), handler });
      },
      onPrayerDisabled: (handler) => {
        if (typeof handler === "function") PluginManager.prayerDisabledHooks.push({ ...hookProfile(handler), handler });
      },
      onSpecialAttackDisabled: (handler) => {
        if (typeof handler === "function") PluginManager.specialAttackDisabledHooks.push({ ...hookProfile(handler), handler });
      },
      onCanEquip: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canEquipHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !event.item ||
              !Number.isInteger(event.slot)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onCanUnequip: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.canUnequipHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !event.item ||
              !Number.isInteger(event.slot)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerDeath: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerDeathHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || event.handled) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerBeforeDeath: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerBeforeDeathHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (event?.player) {
              handler(event);
            }
          },
        });
      },
      onPlayerOption: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerOptionHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !event.target ||
              event.handled ||
              !Number.isInteger(event.option)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerDealtDamage: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerDealtDamageHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.target || !event.hit) {
              return;
            }
            handler(event);
          },
        });
      },
      onCombatHitPrepare: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.combatHitPrepareHooks.push({ ...hookProfile(handler), handler });
      },
      onCombatHitRoll: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.combatHitRollHooks.push({ ...hookProfile(handler), handler });
      },
      onNpcImmune: (npcIds, handler) => {
        if (typeof handler !== "function") return;
        for (const id of new Set(Array.isArray(npcIds) ? npcIds : [npcIds])) {
          if (!Number.isInteger(id)) continue;
          const hooks = PluginManager.npcImmuneHooks.get(id) ?? [];
          hooks.push({ ...hookProfile(handler), handler });
          PluginManager.npcImmuneHooks.set(id, hooks);
        }
      },
      onCombatHitDamage: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.combatHitDamageHooks.push({ ...hookProfile(handler), handler });
      },
      onAttackTiming: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.attackTimingHooks.push({ ...hookProfile(handler), handler });
      },
      onAttackSpeed: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.attackSpeedHooks.push({ ...hookProfile(handler), handler });
      },
      onAnimationStall: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.animationStallHooks.push({ pluginName, handler });
      },
      onCombatHitResolved: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.combatHitResolvedHooks.push({ ...hookProfile(handler), handler });
      },
      onCombatAttackDistance: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.combatAttackDistanceHooks.push({ ...hookProfile(handler), handler });
      },
      onSpellDisabled: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.spellDisabledHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !Number.isInteger(event.spellId)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onSpellRuneBypass: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.spellRuneBypassHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              !event.player ||
              !Number.isInteger(event.spellId)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onNpcAggressionTolerance: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.npcAggressionToleranceHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.player || !event.npc) {
              return;
            }
            handler(event);
          },
        });
      },
      onPlayerDefeated: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.playerDefeatedHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || !event.victim) {
              return;
            }
            handler(event);
          },
        });
      },
      onNpcClick: (npcIds, clickType, handler) => {
        registerNpcClickHook(clickType, npcIds, handler);
      },
      onNpcFirstClick: (npcIds, handler) => {
        registerNpcClickHook(1, npcIds, handler, "first");
      },
      onNpcSecondClick: (npcIds, handler) => {
        registerNpcClickHook(2, npcIds, handler, "second");
      },
      onNpcThirdClick: (npcIds, handler) => {
        registerNpcClickHook(3, npcIds, handler, "third");
      },
      onNpcFourthClick: (npcIds, handler) => {
        registerNpcClickHook(4, npcIds, handler, "fourth");
      },
      onGroundItemClick: (itemIds, clickType, handler) => {
        if (!Number.isInteger(clickType) || clickType < 1 || clickType > 5) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ground-item click hook registration itemIds=${JSON.stringify(itemIds)} clickType=${clickType}`
          );
          return;
        }

        registerGroundItemClickHook(clickType, itemIds, handler, "ground-item");
      },
      onGroundItemPickup: (handler, options) => {
        if (typeof handler !== "function") return;
        PluginManager.groundItemPickupHooks.push({
          ...hookProfile(handler),
          atCast: options?.atCast === true,
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.groundItem) return;
            handler(event);
          },
        });
      },
      onItemOnObject: (
        itemNameOrHandler: string | ((event: PluginItemOnObjectEvent) => void),
        objectNameOrFilter?: string | PluginItemUseFilter,
        namedHandler?: (event: PluginItemOnObjectEvent) => void | boolean,
        namedFilter?: PluginItemUseFilter
      ) => {
        const named = typeof itemNameOrHandler === "string";
        const handler: ((event: PluginItemOnObjectEvent) => void | boolean) | undefined = named ? namedHandler : itemNameOrHandler;
        const filter = named ? namedFilter : objectNameOrFilter as PluginItemUseFilter | undefined;
        if (named && typeof objectNameOrFilter !== "string") return;
        if (typeof handler !== "function") {
          return;
        }
        const hooks = filter?.fallback ? PluginManager.itemOnObjectFallbackHooks
          : filter?.before ? PluginManager.itemOnObjectBeforeHooks : PluginManager.itemOnObjectHooks;
        hooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.object) {
              return;
            }
            if (filter?.noted !== undefined && (ItemDefinition.forId(event.itemId).isNoted() !== filter.noted)) return;
            if (named) {
              if (ItemDefinition.forId(event.itemId).getName() !== itemNameOrHandler
                || ObjectDefinition.forPlayer(event.objectId, event.player)?.getName() !== objectNameOrFilter) return;
              if (handler(event) !== false) event.handled = true;
            } else {
              handler(event);
            }
          },
        });
      },
      onItemOnItem: (
        itemNameOrHandler: string | ((event: PluginItemOnItemEvent) => void),
        otherItemNameOrFilter?: string | PluginItemUseFilter,
        namedHandler?: (event: PluginItemOnItemEvent) => void | boolean,
        namedFilter?: PluginItemUseFilter
      ) => {
        const named = typeof itemNameOrHandler === "string";
        const handler: ((event: PluginItemOnItemEvent) => void | boolean) | undefined =
          named ? namedHandler : itemNameOrHandler;
        const filter = named ? namedFilter : otherItemNameOrFilter as PluginItemUseFilter | undefined;
        if (named && typeof otherItemNameOrFilter !== "string") return;
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.itemOnItemHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              !event.usedItem ||
              !event.usedWithItem
            ) {
              return;
            }
            if (filter?.noted !== undefined && (ItemDefinition.forId(event.usedItemId).isNoted() !== filter.noted || ItemDefinition.forId(event.usedWithItemId).isNoted() !== filter.noted)) return;
            if (named) {
              const usedName = event.usedItem.getDefinition().getName();
              const targetName = event.usedWithItem.getDefinition().getName();
              if (!((usedName === itemNameOrHandler && targetName === otherItemNameOrFilter)
                || (usedName === otherItemNameOrFilter && targetName === itemNameOrHandler))) return;
              if (handler(event) !== false) event.handled = true;
            } else {
              handler(event);
            }
          },
        });
      },
      onItemOnNpc: (handler, filter) => {
        if (typeof handler !== "function") {
          return;
        }
        const hooks = filter?.fallback ? PluginManager.itemOnNpcFallbackHooks : PluginManager.itemOnNpcHooks;
        hooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.target || !event.item) {
              return;
            }
            if (filter?.noted !== undefined && (ItemDefinition.forId(event.itemId).isNoted() !== filter.noted)) return;
            handler(event);
          },
        });
      },
      onItemOnPlayer: (handler, filter) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.itemOnPlayerHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              !event.target ||
              !event.item ||
              !Number.isInteger(event.itemId) ||
              !Number.isInteger(event.slot) ||
              !Number.isInteger(event.interfaceId) ||
              !Number.isInteger(event.targetIndex)
            ) {
              return;
            }
            if (filter?.noted !== undefined && (ItemDefinition.forId(event.itemId).isNoted() !== filter.noted)) return;
            handler(event);
          },
        });
      },
      onItemOnGroundItem: (handler, filter) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.itemOnGroundItemHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.inventoryItem) {
              return;
            }
            if (filter?.noted !== undefined && (ItemDefinition.forId(event.inventoryItemId).isNoted() !== filter.noted || ItemDefinition.forId(event.groundItemId).isNoted() !== filter.noted)) return;
            handler(event);
          },
        });
      },
      onSpellOnObject: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.spellOnObjectHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.object) {
              return;
            }
            handler(event);
          },
        });
      },
      onSpellOnNpc: (handler) => {
        if (typeof handler !== "function") return;
        PluginManager.spellOnNpcHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player || !event.npc || !event.spell) return;
            handler(event);
          },
        });
      },
      onSpellOnItem: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.spellOnItemHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onSpellCast: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.spellCastHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (!event || event.handled || !event.player) {
              return;
            }
            handler(event);
          },
        });
      },
      onItemAction: (
        handler: string | ((event: PluginItemActionEvent) => void),
        actions?: Record<string, (event: PluginItemActionEvent) => void | boolean>,
        options?: PluginItemActionOptions
      ) => {
        if (typeof handler !== "function" && (typeof handler !== "string" || !actions)) {
          return;
        }
        const namedActions = new Map(Object.entries(actions ?? {}).filter(([, action]) => typeof action === "function"));
        const hooks = typeof handler === "string" && options?.fallback
          ? PluginManager.itemActionFallbackHooks
          : PluginManager.itemActionHooks;
        hooks.push({
          pluginName,
          profileName,
          handlerName: typeof handler === "function" ? handler.name || "anonymous" : (event) => {
            const definition = CacheDefinitions.getItem(event.itemId);
            return namedActions.get(PluginManager.itemActionOption(definition, event))?.name || "anonymous";
          },
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              !event.item ||
              !Number.isInteger(event.slot) ||
              !Number.isInteger(event.itemId) ||
              !Number.isInteger(event.clickType)
            ) {
              return;
            }
            if (typeof handler === "function") {
              handler(event);
              return;
            }
            const definition = CacheDefinitions.getItem(event.itemId);
            if (definition?.name !== handler || event.clickType < 1 || event.clickType > PluginManager.maxItemActionClick(event)) return;
            const option = PluginManager.itemActionOption(definition, event);
            const action = namedActions.get(option);
            if (action && action(event) !== false) event.handled = true;
          },
        });
      },
      onItemDropPolicy: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.itemDropHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              !event.item ||
              !Number.isInteger(event.slot) ||
              !Number.isInteger(event.itemId) ||
              !Number.isInteger(event.interfaceId)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onItemFirstAction: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.itemActionHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              event.clickType !== 1 ||
              !event.player ||
              !event.item
            ) {
              return;
            }
            const result = handler(event);
            if (result !== false) {
              event.handled = true;
            }
          },
        });
      },
      onButtonClick: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.buttonClickHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              !Number.isInteger(event.buttonId)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      sendMultiChatboxPrompt: (
        player,
        title,
        ...optionCallbackPairs: Array<
          string | ((player: any, optionIndex: number, optionText: string) => void)
        >
      ) => {
        return MultiChatboxPrompt.showPrompt(
          pluginName,
          player,
          title,
          optionCallbackPairs
        );
      },
      getPluginConfig: <T>(key: string, defaultValue?: T) =>
        PluginManager.getPluginConfig<T>(typeof key === "string" && key.length > 0 && !key.includes(":") ? pluginConfigKey(pluginName, key) : key, defaultValue),
      onButton: (buttonIds, handler) => {
        registerButtonHook(buttonIds, handler, "button");
      },
      onInterfaceActionClick: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.interfaceActionClickHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              !Number.isInteger(event.buttonId) ||
              !Number.isInteger(event.action)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      onInterfaceActionButton: (buttonIds, handler) => {
        registerInterfaceActionButtonHook(
          buttonIds,
          handler,
          "interface_action_button"
        );
      },
      refuseWhileBusy: (buttonIds) => {
        for (const id of [].concat(buttonIds as any)) {
          if (Number.isInteger(id) && id >= 0) PluginManager.busyRefusalButtons.add(id);
        }
      },
      onCommand: (handler) => {
        if (typeof handler !== "function") {
          return;
        }
        PluginManager.commandHooks.push({
          ...hookProfile(handler),
          handler: (event) => {
            if (
              !event ||
              event.handled ||
              !event.player ||
              typeof event.raw !== "string" ||
              typeof event.base !== "string" ||
              !Array.isArray(event.parts)
            ) {
              return;
            }
            handler(event);
          },
        });
      },
      registerContentEndpoint: (name, handler) => {
        if (typeof name !== "string" || typeof handler !== "function") {
          return;
        }
        try {
          ContentApi.register(name, handler);
        } catch (error) {
          console.error(`[plugins] ${pluginName} content endpoint rejected`, error);
        }
      },
      registerCustomInterface: (definition) => {
        try {
          CustomInterfaceRegistry.register(definition as any);
        } catch (error) {
          console.error(`[plugins] ${pluginName} custom interface rejected`, error);
        }
      },
      getRegisteredCommands: (player) => PluginManager.getRegisteredCommands(player),
      registerCommand: (command, handler, minimumRights, description) => {
        if (typeof command !== "string" || typeof handler !== "function") {
          return;
        }
        const normalized = command.trim().toLowerCase();
        if (!normalized.length) {
          return;
        }
        PluginManager.commandRights.set(
          normalized,
          PluginManager.normalizeCommandRights(minimumRights)
        );

        const wrapper: PluginHook<PluginCommandEvent> & { description: string } = {
          ...hookProfile(handler),
          description: typeof description === "string" ? description.trim() : "",
          handler: (event) => {
            if (!event || event.handled) {
              return;
            }
            const result = handler(event);
            if (result !== false) {
              event.handled = true;
            }
          },
        };

        const existing =
          PluginManager.commandHandlersByBase.get(normalized) ?? [];
        existing.push(wrapper);
        PluginManager.commandHandlersByBase.set(normalized, existing);
      },
      setCommandRights: (command, minimumRights) => {
        PluginManager.setCommandRights(command, minimumRights);
      },
      onObjectClick: (objectIds, clickType, handler) => {
        if (!Number.isInteger(clickType) || clickType < 1 || clickType > 5) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid object click hook registration objectIds=${JSON.stringify(objectIds)} clickType=${clickType}`
          );
          return;
        }

        registerObjectClickHook(clickType, objectIds, handler, "object");
      },
      onObjectFirstClick: (objectIds, handler) => {
        registerObjectClickHook(1, objectIds, handler, "first");
      },
      onObjectSecondClick: (objectIds, handler) => {
        registerObjectClickHook(2, objectIds, handler, "second");
      },
      onObjectThirdClick: (objectIds, handler) => {
        registerObjectClickHook(3, objectIds, handler, "third");
      },
      onObjectFourthClick: (objectIds, handler) => {
        registerObjectClickHook(4, objectIds, handler, "fourth");
      },
      onObjectFifthClick: (objectIds, handler) => {
        registerObjectClickHook(5, objectIds, handler, "fifth");
      },
      replaceMapRegion: (regionId, source) => {
        if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid replaceMapRegion regionId=${regionId}`
          );
          return;
        }
        const validSourceArray =
          Array.isArray(source) &&
          source.length === 2 &&
          typeof source[0] === "string" &&
          typeof source[1] === "string";
        const validSource = typeof source === "string" || validSourceArray;
        if (!validSource) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid replaceMapRegion source`
          );
          return;
        }

        try {
          const result = MapRegionReplacementManager.replaceMapRegion(
            regionId,
            source as string | [string, string]
          );
          applyPluginRegionReplacement(pluginName, regionId, result);
        } catch (err) {
          console.error(
            `[plugins] ${pluginName} failed to replace map region ${regionId}`,
            err
          );
        }
      },
      replaceMapRegionData: (regionId, terrainData, objectData) => {
        if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff ||
          !(terrainData instanceof Uint8Array) || terrainData.length === 0 ||
          (objectData !== null && !(objectData instanceof Uint8Array))) {
          console.warn(`[plugins] ${pluginName} attempted invalid replaceMapRegionData regionId=${regionId}`);
          return false;
        }
        const owner = MapRegionReplacementManager.getSource(regionId);
        if (owner !== null && owner !== pluginName) {
          // Never stack over another owner's map (a data/regions pack): restoring would lose it.
          console.warn(`[plugins] ${pluginName} refused: region ${regionId} is replaced by ${owner}`);
          return false;
        }
        try {
          const result = MapRegionReplacementManager.replaceMapRegionData(regionId, terrainData, objectData, pluginName);
          applyPluginRegionReplacement(pluginName, regionId, result);
          return true;
        } catch (err) {
          console.error(`[plugins] ${pluginName} failed to replace map region ${regionId}`, err);
          return false;
        }
      },
      registerMapPatch: rows => {
        const results = MapRegionReplacementManager.registerPatch(rows, pluginName);
        for (const result of results) applyPluginRegionReplacement(pluginName, result.regionId, result);
      },
      restoreMapRegion: (regionId) => {
        // Only the plugin that replaced a region may hand it back.
        if (MapRegionReplacementManager.getSource(regionId) !== pluginName) return false;
        // Build the native map first: without one, keep the replacement so the server's
        // clipping and every client still agree.
        let packet;
        try {
          packet = MapRegionReplacementManager.nativeRegionPacket(regionId);
        } catch (err) {
          console.error(`[plugins] ${pluginName} could not encode native map region ${regionId}`, err);
          return false;
        }
        if (!packet) {
          console.warn(`[plugins] ${pluginName} kept region ${regionId}: the cache has no native map for it`);
          return false;
        }
        MapRegionReplacementManager.removeMapRegion(regionId);
        require("../game/collision/RegionManager").RegionManager.reloadRegion(regionId);
        // Every connected client gets the native map; one failed send does not stop the rest.
        let delivered = true;
        const { World } = require("../game/World");
        World.getPlayers()?.forEach?.((player: any) => {
          if (!player || !World.isPlayerSessionConnected(player)) return;
          try {
            if (!MapRegionReplacementManager.sendRegionPacketToPlayer(player, packet)) delivered = false;
          } catch (err) {
            delivered = false;
            console.error(`[plugins] ${pluginName} failed to send native map region ${regionId}`, err);
          }
        });
        return delivered;
      },
      registerDefinitionSource: (definitionType, source) => {
        try {
          DefinitionLoader.registerSource(definitionType, pluginName, source);
        } catch (error) {
          console.warn(
            `[plugins] ${pluginName} failed to register definition source ${String(
              definitionType
            )}`,
            error
          );
          throw error;
        }
      },
      registerShopCurrency: (name, handler) => {
        ShopManager.registerCurrency(name, handler);
      },
      registerItemShopCurrency: (itemId, options) => {
        ShopManager.registerItemCurrency(itemId, options);
      },
      persistAttribute: (key, defaultValue, options) => PlayerSave.persistAttribute(key, defaultValue, options, pluginName),
      displacedAttribute: (player, key) => PlayerSave.displacedAttribute(player, key),
      setPlayerPersistence: (persistence) => {
        if (
          !persistence ||
          typeof (persistence as any).load !== "function" ||
          typeof (persistence as any).save !== "function" ||
          typeof (persistence as any).exists !== "function"
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid player persistence registration`
          );
          return;
        }

        const previousName =
          GameConstants.PLAYER_PERSISTENCE?.constructor?.name ?? "unknown";
        const nextName = (persistence as any).constructor?.name ?? "unknown";
        GameConstants.setPlayerPersistence(persistence);
        PluginManager.lastPersistenceOverride =
          `[plugins] player persistence set by ${pluginName}: ${previousName} -> ${nextName}`;
      },
      setExperienceRate: (rate) => GameConstants.setExperienceRate(rate),
      setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
      setWorldType: (type) => GameConstants.setWorldType(type),
      getActiveRegionSnapshot: () => {
        try {
          const World = getWorldClass();
          return World?.getActiveRegionSnapshot?.() ?? {
            processCycle: 0,
            updatedAtMs: 0,
            radius: 0,
            regions: [],
            regionKeys: [],
          };
        } catch (err) {
          console.error(
            `[plugins] ${pluginName} failed to read active region snapshot`,
            err
          );
          return {
            processCycle: 0,
            updatedAtMs: 0,
            radius: 0,
            regions: [],
            regionKeys: [],
          };
        }
      },
      getWorld: getWorldClass,
      getTaskManager: lazyRequire(() => require("../game/task/TaskManager").TaskManager),
      getRegionManager: lazyRequire(() =>
        require("../game/collision/RegionManager").RegionManager),
      getCombatFactory: lazyRequire(() =>
        require("../game/content/combat/CombatFactory").CombatFactory),
      getAreaManager: lazyRequire(() =>
        require("../game/model/areas/AreaManager").AreaManager),
      getPrayerHandler: lazyRequire(() =>
        require("../game/content/PrayerHandler").PrayerHandler),
      getBonusManager: lazyRequire(() =>
        require("../game/model/equipment/BonusManager").BonusManager),
      getItemOnGroundManager: lazyRequire(() =>
        require("../game/entity/impl/grounditem/ItemOnGroundManager")
          .ItemOnGroundManager),
      getObjectManager: lazyRequire(() =>
        require("../game/entity/impl/object/ObjectManager").ObjectManager),
      getServerPerf: lazyRequire(() => require("../util/ServerPerf").ServerPerf),
      getSkillManager: lazyRequire(() =>
        require("../game/content/skill/SkillManager").SkillManager),
      getPlayerPunishment: lazyRequire(() =>
        require("../util/PlayerPunishment").PlayerPunishment),
      emitCanEat: (player, itemId) => PluginManager.emitCanEat(player, itemId),
      emitCanDrink: (player, itemId) => PluginManager.emitCanDrink(player, itemId),
      emitCanBank: (player, source) => PluginManager.emitCanBank(player, source),
      emitCanBankItem: (player, item, options) => PluginManager.emitCanBankItem(player, item, options),
      emitShouldKeepItemOnDeath: (player, item, killer) =>
        PluginManager.emitShouldKeepItemOnDeath(player, item, killer),
      emitFiremakingBlocked: (event) => PluginManager.emitFiremakingBlocked(event),
      emitObjectInteraction: (event) => PluginManager.emitObjectInteraction(event),
      emitNpcInteraction: (event) => PluginManager.emitNpcInteraction(event),
      inLocOrNpcInteraction: (player) => PluginManager.inLocOrNpcInteraction(player),
      emitWorldEntityInteraction: (event) => PluginManager.emitWorldEntityInteraction(event),
      emitNpcAttackOption: (event) => PluginManager.emitNpcAttackOption(event),
      emitItemOnObject: (event) => PluginManager.emitItemOnObject(event),
      emitPlayerLogin: (event) => PluginManager.emitPlayerLogin(event),
      emitCustomEvent: (eventName, payload) =>
        PluginManager.emitCustomEvent(eventName, payload),
      getPluginPerformanceSnapshot: (limit) =>
        PluginManager.getPluginPerformanceSnapshot(limit),
      resetPluginPerformanceStats: () => PluginManager.resetPluginPerformanceStats(),
      setPluginPerformanceProfilingEnabled: (enabled) =>
        PluginManager.setPluginPerformanceProfilingEnabled(enabled),
      isPluginPerformanceProfilingEnabled: () =>
        PluginManager.isPluginPerformanceProfilingEnabled(),
      registerCombatEffectiveLevelModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerCombatEffectiveLevelModifier(modifier),
      registerMeleeStrengthPercentModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMeleeStrengthPercentModifier(modifier),
      registerMeleeStrengthBonusModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMeleeStrengthBonusModifier(modifier),
      registerRestingLevelModifier: (modifier) =>
        require("../game/content/skill/SkillManager").SkillManager.registerRestingLevelModifier(modifier),
      registerMeleeHitModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMeleeHitModifier(
          modifier
        ),
      registerRangedHitModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerRangedHitModifier(
          modifier
        ),
      registerMagicHitModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMagicHitModifier(
          modifier
        ),
      registerMagicDamageBonusModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMagicDamageBonusModifier(
          modifier
        ),
      registerMeleeAttackAccuracyModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMeleeAttackAccuracyModifier(
          modifier
        ),
      registerMeleeDefenseModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMeleeDefenseModifier(
          modifier
        ),
      registerRangedDefenseModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerRangedDefenseModifier(
          modifier
        ),
      registerRangedAttackAccuracyModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerRangedAttackAccuracyModifier(
          modifier
        ),
      registerMagicAccuracyPercentModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMagicAccuracyPercentModifier(
          modifier
        ),
      registerMagicAttackAccuracyModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMagicAttackAccuracyModifier(
          modifier
        ),
      registerMagicDefenseModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerMagicDefenseModifier(
          modifier
        ),
      registerRunEnergyRestoreModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerRunEnergyRestoreModifier(
          modifier
        ),
      registerRunEnergyDrainModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerRunEnergyDrainModifier(
          modifier
        ),
      registerRunEnergyStatusModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerRunEnergyStatusModifier(
          modifier
        ),
      registerSpecialEnergyRestoreModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerSpecialEnergyRestoreModifier(
          modifier
        ),
      registerSpecialEnergyCostModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerSpecialEnergyCostModifier(
          modifier
        ),
      registerIncomingDamageModifier: (modifier, options) =>
        require("../game/content/combat/EquipmentEffects").registerIncomingDamageModifier(
          modifier,
          options
        ),
      registerPrayerDrainModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerPrayerDrainModifier(
          modifier
        ),
      registerPrayerDrainRateModifier: (modifier) =>
        require("../game/content/combat/EquipmentEffects").registerPrayerDrainRateModifier(
          modifier
        ),
      setCombatEngine: (engine) => {
        if (!engine || typeof engine.getMethod !== "function") {
          console.warn(
            `[plugins] ${pluginName} attempted invalid combat engine registration`
          );
          return;
        }
        PluginManager.setCombatEngineInternal(pluginName, engine);
      },
      setCombatDamageProvider: (provider) => {
        if (
          !provider ||
          typeof provider.calculateMaxMeleeHit !== "function" ||
          typeof provider.calculateMaxRangedHit !== "function" ||
          typeof provider.calculateMagicMaxHit !== "function" ||
          typeof provider.getHitDamage !== "function" ||
          typeof provider.applyExtraHitRolls !== "function"
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid combat damage provider registration`
          );
          return;
        }
        PluginManager.setCombatDamageProviderInternal(pluginName, provider);
      },
      registerBonusProvider: (provider) => {
        if (!provider || typeof provider.apply !== "function") {
          console.warn(
            `[plugins] ${pluginName} attempted invalid bonus provider registration`
          );
          return;
        }
        PluginManager.registerBonusProviderInternal(pluginName, provider);
      },
      registerRangedAmmoResolver: (resolver) => {
        if (!resolver || typeof resolver.resolve !== "function") {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ranged ammo resolver registration`
          );
          return;
        }
        PluginManager.registerRangedAmmoResolverInternal(pluginName, resolver);
      },
      registerRangedAmmoHandler: (handler) => {
        if (
          !handler ||
          typeof handler.checkAmmo !== "function" ||
          typeof handler.decrementAmmo !== "function"
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ranged ammo handler registration`
          );
          return;
        }
        PluginManager.registerRangedAmmoHandlerInternal(pluginName, handler);
      },
      registerSpellRuneSource: (source) => {
        if (
          !source ||
          typeof source.check !== "function" ||
          typeof source.consume !== "function"
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid spell rune source registration`
          );
          return;
        }
        PluginManager.registerSpellRuneSourceInternal(pluginName, source);
      },
      registerRangedAmmoRecovery: (recovery) => {
        if (!recovery || typeof recovery.recovery !== "function") {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ranged ammo recovery registration`
          );
          return;
        }
        PluginManager.registerRangedAmmoRecoveryInternal(pluginName, recovery);
      },
      registerRangedCombatModifier: (modifier) => {
        if (
          !modifier ||
          typeof modifier.modifyMaxHit !== "function" ||
          typeof modifier.modifyAttackRoll !== "function"
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid ranged combat modifier registration`
          );
          return;
        }
        PluginManager.registerRangedCombatModifierInternal(pluginName, modifier);
      },
      registerWeaponProfile: (profile) => {
        if (!Array.isArray(profile?.itemIds) || !profile.itemIds.every((id) => Number.isInteger(id) && id > 0)) {
          console.warn(`[plugins] ${pluginName} attempted invalid weapon profile registration`);
          return;
        }
        WeaponProfiles.register(profile);
      },
      unregisterCombatSpecial: (id) => {
        const special = CombatSpecial.getById(id);
        if (!special || PluginManager.ownedCombatSpecials.get(special) !== pluginName) return false;
        if (!CombatSpecial.unregister(id, special)) return false;
        PluginManager.ownedCombatSpecials.delete(special);
        return true;
      },
      registerCombatSpecial: (definition) => {
        if (
          !definition ||
          typeof definition.id !== "string" ||
          !definition.id.trim().length ||
          !Array.isArray(definition.itemIds) ||
          definition.itemIds.length === 0 ||
          definition.itemIds.some((id) => !Number.isInteger(id) || id <= 0) ||
          !definition.combatMethod ||
          typeof definition.combatMethod.type !== "function"
        ) {
          console.warn(
            `[plugins] ${pluginName} attempted invalid combat special registration`
          );
          return;
        }
        const registered = CombatSpecial.register(definition as PluginCombatSpecialDefinition);
        if (registered) PluginManager.ownedCombatSpecials.set(registered, pluginName);
        if (!registered) {
          console.warn(
            `[plugins] ${pluginName} failed to register combat special ${definition.id}`
          );
        }
      },
      registerCombatMethodResolver: (resolver) => {
        if (!resolver || typeof resolver.resolve !== "function") {
          console.warn(
            `[plugins] ${pluginName} attempted invalid combat method resolver registration`
          );
          return;
        }
        PluginManager.registerCombatMethodResolverInternal(pluginName, resolver);
      },
      registerNpcCombatOption: (option, npcIds) => {
        const normalized = Array.isArray(npcIds) ? npcIds : [npcIds];
        if (!option || !normalized.length || normalized.some((id) => !Number.isInteger(id))) {
          console.warn(`[plugins] ${pluginName} registered a combat option without an option name or npc ids`);
          return;
        }
        require("../game/definition/NpcDefinition").NpcDefinition.addCombatOption(option, normalized);
      },
      registerNpcCombatMethodProvider: (npcIds, methodCtor, options) => {
        const normalized = Array.isArray(npcIds) ? npcIds : [npcIds];
        if (
          !normalized.length ||
          normalized.some((id) => !Number.isInteger(id))
        ) {
          console.warn(
            `[plugins] ${pluginName} provided invalid npc ids for combat method registration`
          );
          return;
        }
        if (!methodCtor || typeof methodCtor !== "function") {
          console.warn(
            `[plugins] ${pluginName} provided invalid combat method constructor`
          );
          return;
        }
        const singleton = options?.singleton ?? true;
        let instance: any | null = null;
        const npcIdSet = new Set(normalized);
        const provider = {
          provide: (npc) => {
            const npcId = npc?.getId?.() ?? npc?.id;
            const npcRealId = npc?.getRealId?.() ?? npcId;
            if (!npcIdSet.has(npcId) && !npcIdSet.has(npcRealId)) {
              return null;
            }
            if (singleton) {
              if (!instance) {
                instance = new methodCtor();
              }
              return instance;
            }
            // The NPC is passed so a per-attack method can read that NPC's own fight state.
            return new methodCtor(npc);
          },
        };
        PluginManager.registerNpcCombatMethodProviderInternal(
          pluginName,
          provider,
          normalized
        );
      },
      log: (message, extra) => {

        if (extra && Object.keys(extra).length > 0) {
          console.log(`[plugin:${pluginName}] ${message}`, extra);
        } else {
          console.log(`[plugin:${pluginName}] ${message}`);
        }
      },
    };
  }

  public static getCombatEngine(): PluginCombatEngine | null {
    return PluginManager.combatEngine;
  }

  public static getCombatDamageProvider(): PluginCombatDamageProvider | null {
    return PluginManager.combatDamageProvider;
  }

  /** Whether a hit on `target` with `spell` counts other bonuses than the player's worn totals (`differsAgainst`). */
  public static bonusesDifferAgainst(player: any, target: any | null, spell: any | null = null): boolean {
    return PluginManager.bonusProviders.some((entry) => {
      try {
        return entry.provider.differsAgainst?.(player, target, spell) === true;
      } catch (err) {
        console.error(
          `[plugins] bonus provider failed (${entry.pluginName})`,
          err
        );
        return false;
      }
    });
  }

  public static applyBonusProviders(player: any, bonuses: number[], target: any | null = null, spell: any | null = null): void {
    if (!player || !Array.isArray(bonuses)) {
      return;
    }
    const event: PluginBonusEvent = { player, bonuses, target, spell };
    for (const entry of PluginManager.bonusProviders) {
      try {
        entry.provider.apply(event);
      } catch (err) {
        console.error(
          `[plugins] bonus provider failed (${entry.pluginName})`,
          err
        );
      }
    }
  }

  public static resolveRangedAmmunition(player: any): any | null {
    for (const entry of PluginManager.rangedAmmoResolvers) {
      try {
        const resolved = entry.resolver.resolve(player);
        if (resolved != null) {
          return resolved;
        }
      } catch (err) {
        console.error(
          `[plugins] ranged ammo resolver failed (${entry.pluginName})`,
          err
        );
      }
    }
    return null;
  }

  public static checkRangedAmmo(player: any, amountRequired: number, silent = false): boolean | null {
    for (const entry of PluginManager.rangedAmmoHandlers) {
      try {
        const result = entry.handler.checkAmmo(player, amountRequired, silent);
        if (result != null) {
          return result === true;
        }
      } catch (err) {
        console.error(
          `[plugins] ranged ammo check failed (${entry.pluginName})`,
          err
        );
      }
    }
    return null;
  }

  public static decrementRangedAmmo(player: any, pos: any, amount: number, delayTicks = 0, target?: any): boolean {
    for (const entry of PluginManager.rangedAmmoHandlers) {
      try {
        if (entry.handler.decrementAmmo(player, pos, amount, delayTicks, target) === true) {
          return true;
        }
      } catch (err) {
        console.error(
          `[plugins] ranged ammo decrement failed (${entry.pluginName})`,
          err
        );
      }
    }
    return false;
  }

  /** The first source that can supply every missing item answers true, or false when none can. */
  public static checkSpellRuneSource(player: any, missingItems: any[]): boolean {
    if (!Array.isArray(missingItems) || missingItems.length === 0) {
      return false;
    }
    for (const entry of PluginManager.spellRuneSources) {
      try {
        if (entry.source.check(player, missingItems) === true) {
          return true;
        }
      } catch (err) {
        console.error(
          `[plugins] spell rune source check failed (${entry.pluginName})`,
          err
        );
      }
    }
    return PluginManager.splitSpellRuneSources(player, missingItems) !== null;
  }

  /**
   * When no one source holds the whole shortfall, each rune may still come from a different one (fire runes from
   * the rune pouch, nature runes from a charged Bryophyta's staff): the first source holding all of a rune pays
   * that rune. Null when some rune has no such source. A single rune is never split between two sources.
   */
  private static splitSpellRuneSources(player: any, missingItems: any[]): Map<PluginSpellRuneSource, any[]> | null {
    if (missingItems.length < 2 || PluginManager.spellRuneSources.length < 2) return null;
    const shares = new Map<PluginSpellRuneSource, any[]>();
    for (const item of missingItems) {
      const entry = PluginManager.spellRuneSources.find((candidate) => {
        try {
          return candidate.source.check(player, [item]) === true;
        } catch (err) {
          console.error(`[plugins] spell rune source check failed (${candidate.pluginName})`, err);
          return false;
        }
      });
      if (!entry) return null;
      const share = shares.get(entry.source) ?? [];
      share.push(item);
      shares.set(entry.source, share);
    }
    // Two runes on one source are checked together, so a share it can only pay one at a time is refused.
    for (const [source, share] of shares) {
      if (share.length > 1 && source.check(player, share) !== true) return null;
    }
    return shares;
  }

  /** Deducts the shortfall from the first source that can supply it, leaving the rest alone. */
  public static consumeSpellRuneSource(player: any, missingItems: any[]): void {
    if (!Array.isArray(missingItems) || missingItems.length === 0) {
      return;
    }
    for (const entry of PluginManager.spellRuneSources) {
      try {
        if (entry.source.check(player, missingItems) === true) {
          entry.source.consume(player, missingItems);
          return;
        }
      } catch (err) {
        console.error(
          `[plugins] spell rune source consume failed (${entry.pluginName})`,
          err
        );
      }
    }
    const shares = PluginManager.splitSpellRuneSources(player, missingItems);
    if (!shares) return;
    for (const [source, share] of shares) {
      try {
        source.consume(player, share);
      } catch (err) {
        console.error("[plugins] spell rune source consume failed", err);
      }
    }
  }

  /** The first plugin-declared recovery share for this player's shot, or 0 when none applies. */
  public static rangedAmmoRecovery(player: any): number {
    for (const entry of PluginManager.rangedAmmoRecoveries) {
      try {
        const recovery = entry.recovery.recovery(player);
        if (recovery != null && Number.isFinite(recovery)) {
          return Math.max(0, Math.min(100, Math.floor(recovery)));
        }
      } catch (err) {
        console.error(
          `[plugins] ranged ammo recovery failed (${entry.pluginName})`,
          err
        );
      }
    }
    return 0;
  }

  public static modifyRangedMaxHit(attacker: any, target: any, maxHit: number): number {
    let current = Number.isFinite(maxHit) ? Math.max(0, Math.floor(maxHit)) : 0;
    for (const entry of PluginManager.rangedCombatModifiers) {
      try {
        const modified = entry.modifier.modifyMaxHit(attacker, target, current);
        if (modified != null && Number.isFinite(modified)) {
          current = Math.max(0, Math.floor(modified));
        }
      } catch (err) {
        console.error(
          `[plugins] ranged max hit modifier failed (${entry.pluginName})`,
          err
        );
      }
    }
    return current;
  }

  public static modifyRangedAttackRoll(attacker: any, target: any, attackRoll: number): number {
    let current = Number.isFinite(attackRoll) ? Math.max(0, Math.floor(attackRoll)) : 0;
    for (const entry of PluginManager.rangedCombatModifiers) {
      try {
        const modified = entry.modifier.modifyAttackRoll(attacker, target, current);
        if (modified != null && Number.isFinite(modified)) {
          current = Math.max(0, Math.floor(modified));
        }
      } catch (err) {
        console.error(
          `[plugins] ranged attack roll modifier failed (${entry.pluginName})`,
          err
        );
      }
    }
    return current;
  }

  public static getCombatMethodResolvers(): PluginCombatMethodResolver[] {
    return PluginManager.combatMethodResolvers.slice();
  }

  public static getNpcCombatMethodProviders(): PluginNpcCombatMethodProviderEntry[] {
    return PluginManager.npcCombatMethodProviders.slice();
  }

  private static setCombatEngineInternal(
    pluginName: string,
    engine: PluginCombatEngine
  ): void {
    if (!engine) {
      return;
    }
    if (PluginManager.combatEngine) {
      console.warn(
        `[plugins] combat engine overridden (${PluginManager.combatEngineOwner ?? "unknown"} -> ${pluginName})`
      );
    }
    PluginManager.combatEngine = engine;
    PluginManager.combatEngineOwner = pluginName;
  }

  private static setCombatDamageProviderInternal(
    pluginName: string,
    provider: PluginCombatDamageProvider
  ): void {
    if (!provider) {
      return;
    }
    if (PluginManager.combatDamageProvider) {
      console.warn(
        `[plugins] combat damage provider overridden (${PluginManager.combatDamageProviderOwner ?? "unknown"} -> ${pluginName})`
      );
    }
    PluginManager.combatDamageProvider = provider;
    PluginManager.combatDamageProviderOwner = pluginName;
  }

  private static registerBonusProviderInternal(
    pluginName: string,
    provider: PluginBonusProvider
  ): void {
    PluginManager.bonusProviders.push({ pluginName, provider });
  }

  private static registerRangedAmmoResolverInternal(
    pluginName: string,
    resolver: PluginRangedAmmoResolver
  ): void {
    PluginManager.rangedAmmoResolvers.push({ pluginName, resolver });
  }

  private static registerRangedAmmoHandlerInternal(
    pluginName: string,
    handler: PluginRangedAmmoHandler
  ): void {
    PluginManager.rangedAmmoHandlers.push({ pluginName, handler });
  }

  private static registerSpellRuneSourceInternal(
    pluginName: string,
    source: PluginSpellRuneSource
  ): void {
    PluginManager.spellRuneSources.push({ pluginName, source });
  }

  private static registerRangedAmmoRecoveryInternal(
    pluginName: string,
    recovery: PluginRangedAmmoRecovery
  ): void {
    PluginManager.rangedAmmoRecoveries.push({ pluginName, recovery });
  }

  private static registerRangedCombatModifierInternal(
    pluginName: string,
    modifier: PluginRangedCombatModifier
  ): void {
    PluginManager.rangedCombatModifiers.push({ pluginName, modifier });
  }

  private static registerCombatMethodResolverInternal(
    pluginName: string,
    resolver: PluginCombatMethodResolver
  ): void {
    PluginManager.combatMethodResolvers.push(resolver);
    // Stable: weapon overrides first, each group in registration order.
    PluginManager.combatMethodResolvers.sort((a, b) =>
      Number(b.overridesWeapon === true) - Number(a.overridesWeapon === true));
  }

  private static registerNpcCombatMethodProviderInternal(
    pluginName: string,
    provider: PluginNpcCombatMethodProvider,
    npcIds: number[]
  ): void {
    PluginManager.npcCombatMethodProviders.push({
      pluginName,
      provider,
      npcIds: new Set(npcIds),
    });
  }
}
