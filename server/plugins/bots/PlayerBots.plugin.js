const { registerBotControl } = require("./runtime/BotControl.PlayerBots");
const path = require("path");
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const { ObjectIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const {
  resetMovementState,
  initPlayerBotStateCoreAccess,
} = require("./behaviours/state/State.PlayerBots");
const { registerBotCommands } = require("./runtime/RegisterBotCommands.PlayerBots");
const { registerBotsInterface } = require("./interface/Bots.PlayerBots");
const { registerBotEvents } = require("./runtime/RegisterBotEvents.PlayerBots");
const { registerPvpChatter } = require("./scripts/pvp/PvpChatter.PlayerBots");
const { worldServer } = require("../sdk/Server.PlayerSdk");

/** The PvP bots' fight chatter, on the world's sdk.server, once the server is up. */
function startPvpChatter() {
  registerPvpChatter(worldServer());
}
const { createBotPluginLogging } = require("./runtime/PluginLogging.PlayerBots");
const { bootPlayerBotsRuntime } = require("./runtime/PluginBoot.PlayerBots");
const { STARTUP_ROUTINES_KEY, registerStartupRoutines } = require("./runtime/StartupRoutines.PlayerBots");
const { createBotBenchmark } = require("./runtime/Benchmark.PlayerBots");
const { startBotSites } = require("./brain/SiteSpawner.PlayerBots");
const { setActiveBotRuntime } = require("./runtime/RuntimeRegistry.PlayerBots");
const { PVP_BOT_SETTINGS } = require("./scripts/pvp/WildernessHotspotRegistry.PlayerBots");
const {
  registerBotStatusInteractions,
} = require("./runtime/RegisterBotStatusInteractions.PlayerBots");
const { registerAiBots } = require("./ai/RegisterAiBots.PlayerBots");
const { AI_BOT_ATTRIBUTE } = require("./ai/Config.PlayerBots");

const {
  RETREAT_TELEPORT_CHANCE_CONFIG,
  DEFAULT_RETREAT_TELEPORT_CHANCE,
} = require("./scripts/pvp/PvpDefensiveActionNode.PlayerBots");

const BOT_BEHAVIOR_MODE = Object.freeze({
  ROAMING: "roaming",
  WOODCUTTING: "woodcutting",
  MINING: "mining",
  BANK_RUN: "bank_run",
  PVP: "pvp",
});
function parseEnvInt(name, fallback, min = 0) {
  const value = Number(process.env[name]);
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.floor(value));
}

const BOT_EAT_OPTIONS = Object.freeze({
  botEatLowHpRatio: 0.45,
});

const BOT_CONFIG = Object.freeze({
  behaviorMode: BOT_BEHAVIOR_MODE,
  botCount: 0,
  // PvP bot pool and spread live in bot-sites.json ("pvp"); hotspots are its PvP sites.
  // Active-region snapshots are radius=1 (3x3 around each player region); the inset
  // targets only the true active core for regional wilderness bots.
  wildernessRoamerBotCount: PVP_BOT_SETTINGS.botPool,
  wildernessActiveRegionBotsPerRegion: PVP_BOT_SETTINGS.activeRegionBotsPerRegion,
  wildernessActiveRegionBotsByRegion: PVP_BOT_SETTINGS.activeRegionBotsByRegion,
  wildernessActiveRegionInset: PVP_BOT_SETTINGS.activeRegionInset,
  botWalkRadius: 10,
  // Tracked seed, read only; a rebuild is written to the untracked runtime file under data/saves.
  objectIndexSeedPath: path.join(__dirname, "data", "object-index.json"),
  objectIndexCachePath: path.join(__dirname, "..", "..", "data", "saves", "bot-object-index.json"),
  // Run the scheduler every game tick; near-player throttling is handled by
  // LOD/budget logic so PvP bots do not move in visible waves.
  botDecisionTicks: 1,
  botBaseCooldownMs: 1200,
  ditchAttemptCooldownMs: 1200,
  roamingDitchCrossMaxDistanceY: 12,
  ditchPostCrossRetryDelayMs: 0,
  npcAggroBlockedModes: [
    BOT_BEHAVIOR_MODE.WOODCUTTING,
    BOT_BEHAVIOR_MODE.MINING,
    BOT_BEHAVIOR_MODE.BANK_RUN,
  ],
  taskProfiler: Object.freeze({
    // Hot-path profiler is useful for diagnostics but expensive at scale.
    // Keep disabled by default and enable explicitly when needed.
    enabled: (process.env.BOT_TASK_PROFILER_ENABLED ?? "0") === "1",
    intervalMs: parseEnvInt("BOT_TASK_PROFILER_INTERVAL_MS", 10000, 1000),
    sampleStride: parseEnvInt("BOT_TASK_PROFILER_SAMPLE_STRIDE", 4, 1),
  }),
  tickMetrics: Object.freeze({
    // Per-bot tick and per-cycle percentiles plus heap movement, logged per
    // window. Opt-in because sampling every entry is not free.
    enabled: (process.env.BOT_TICK_METRICS_ENABLED ?? "0") === "1",
    windowMs: parseEnvInt("BOT_TICK_METRICS_WINDOW_MS", 30000, 5000),
    maxSamples: parseEnvInt("BOT_TICK_METRICS_MAX_SAMPLES", 200000, 1000),
  }),
  executionBudget: Object.freeze({
    enabled: (process.env.BOT_EXECUTION_BUDGET_ENABLED ?? "1") === "1",
    maxMs: parseEnvInt("BOT_EXECUTION_BUDGET_MS", 60, 5),
    minEntriesPerCycle: parseEnvInt("BOT_EXECUTION_MIN_ENTRIES_PER_CYCLE", 24, 1),
    logCooldownMs: parseEnvInt("BOT_EXECUTION_BUDGET_LOG_COOLDOWN_MS", 5000, 1000),
  }),
  timingDesyncMs: parseEnvInt("BOT_TIMING_DESYNC_MS", 900, 0),
  botSpawnRadius: 14,
  botSpawnMinDistance: 2,
  botSpawnMaxAttempts: 80,
  playerAttackFleeChance: 0.5,
  // Throttle brain ticks for calm/idle bots:
  // 1 = every bot every cycle, 2 = every second cycle, 3 = every third, etc.
  // Combat/traversal/transient bots still run every cycle.
  idleEntryStride: 4,
  // Bot LOD simulation:
  // Near real players, bots tick every cycle for responsiveness.
  // Further away, brain ticks are downsampled.
  lodConfig: Object.freeze({
    enabled: true,
    refreshIntervalMs: 1400,
    nearDistanceTiles: 12,
    mediumDistanceTiles: 48,
    chunkSizeTiles: 32,
    nearStride: 1,
    // Far bots every 4 cycles (2.4s): slower left them standing ~10s between
    // decisions and walk legs; a profile showed bots under 10% of server CPU.
    mediumStride: 2,
    farStride: 4,
  }),
  wildernessDitchObjectId: ObjectIds.WILDERNESS_DITCH,
  logging: Object.freeze({
    logPath: path.join(process.cwd(), "logs", "player-bots.log"),
    runtimeEventLoggingEnabled:
      (process.env.BOT_RUNTIME_EVENT_LOGGING ?? "0") === "1",
    // Mirroring high-frequency bot runtime logs into the core server logger is
    // expensive because server.log uses synchronous disk writes.
    mirrorToServerLogger: (process.env.BOT_MIRROR_CORE_LOGGING ?? "0") === "1",
    mirrorErrorsToServerLogger:
      (process.env.BOT_MIRROR_ERRORS_TO_CORE_LOGGING ?? "1") === "1",
    fileLogWritesEnabled:
      (process.env.BOT_FILE_LOG_WRITES_ENABLED ??
        (GameConstants.SERVER_LOG_WRITES_ENABLED ? "1" : "0")) === "1",
    telemetryEnabled:
      (process.env.BOT_RUNTIME_TELEMETRY_ENABLED ?? "1") === "1",
    telemetryLogPath: path.join(process.cwd(), "logs", "bot-runtime-telemetry.log"),
    telemetryIntervalMs: parseEnvInt(
      "BOT_RUNTIME_TELEMETRY_INTERVAL_MS",
      10000,
      1000
    ),
    recentLogLimit: 24,
  }),
  status: Object.freeze({
    interactionSlot: 1,
    optionLabel: "Status",
    recentLogLines: 8,
    diagnoseLogPath: path.join(process.cwd(), "logs", "diagnose-stuck-bot.log"),
  }),
  eatOptions: BOT_EAT_OPTIONS,
  pvp: Object.freeze({
    pjOpportunityWindowMs: 6000,
    pjObserveDistanceTiles: 18,
    pjUseChanceByProfile: Object.freeze({
      novice: 0.42,
      standard: 0.66,
      veteran: 0.88,
      elite: 1,
    }),
    pjMaxResponders: 3,
    profileWeights: Object.freeze([
      Object.freeze({ value: "novice", weight: 18 }),
      Object.freeze({ value: "standard", weight: 48 }),
      Object.freeze({ value: "veteran", weight: 24 }),
      Object.freeze({ value: "elite", weight: 10 }),
    ]),
    loadoutWeights: Object.freeze([
      Object.freeze({ value: "edge_main_melee", weight: 28 }),
      Object.freeze({ value: "edge_ranged_melee", weight: 20 }),
      Object.freeze({ value: "low_level_pure", weight: 42 }),
      Object.freeze({ value: "rune_pure_members", weight: 9 }),
      Object.freeze({ value: "void_pure", weight: 8 }),
      Object.freeze({ value: "edge_void_melee", weight: 10 }),
      Object.freeze({ value: "mid_tank", weight: 8 }),
      Object.freeze({ value: "deep_wild_hybrid", weight: 15 }),
      Object.freeze({ value: "low_level_nh", weight: 7 }),
      Object.freeze({ value: "deep_wild_staff_spec", weight: 7 }),
      Object.freeze({ value: "anti_pk_hybrid", weight: 12 }),
      Object.freeze({ value: "budget_pk", weight: 17 }),
      Object.freeze({ value: "initiate_pure", weight: 10 }),
      Object.freeze({ value: "f2p_strength_pure", weight: 8 }),
      Object.freeze({ value: "f2p_rune_pure", weight: 10 }),
      Object.freeze({ value: "f2p_range_ko", weight: 7 }),
      Object.freeze({ value: "f2p_bind_pure", weight: 3 }),
      Object.freeze({ value: "f2p_addy_pure", weight: 7 }),
      Object.freeze({ value: "f2p_mage_pure", weight: 3 }),
      Object.freeze({ value: "f2p_bind_ko", weight: 4 }),
      Object.freeze({ value: "rusher", weight: 32 }),
    ]),
    hotspotWeights: Object.freeze([
      Object.freeze({ value: "edge_ditch", weight: 34 }),
      Object.freeze({ value: "varrock_ditch", weight: 16 }),
      Object.freeze({ value: "revs_entrance", weight: 12 }),
      Object.freeze({ value: "green_drags_gate", weight: 10 }),
    ]),
  }),
});
/** Scripted bots accept every duel; AI bots aren't scripted, so they are left out. */
function isScriptedBot(player) {
  return player?.isPlayerBot?.() === true && player.getAttribute?.(AI_BOT_ATTRIBUTE) !== true;
}

function registerDuelBotAcceptance(api) {
  const accept = (event) => {
    if (isScriptedBot(event?.player)) event.accept = true;
  };
  for (const eventName of ["duelarena:request", "duelarena:rules-changed", "duelarena:accept", "duelarena:accept-clicked"]) {
    api.onCustomEvent(eventName, accept);
  }
  api.onCustomEvent("duelarena:validate-winnings", (event) => {
    if (isScriptedBot(event?.player)) event.handled = true;
  });
  api.onCustomEvent("duelarena:settle-winnings", (event) => {
    if (isScriptedBot(event?.player)) event.handled = true;
  });
}


module.exports = {
  name: "PlayerBots",
  description: "Populates the world with player bots: PvP-loadout fighters and optional AI chat bots, with admin commands to manage them.",
  config: {
    "PlayerBots:allowedActivities": {
      type: "json", label: "Bot activities allowed", defaultText: "Every activity",
      help: "A list of the activities bots may be spawned for; any other spawn is refused, e.g. [\"bounty-hunter\", \"last-man-standing\"]. Activities: world (the world's own population: Wilderness roamers and the bot sites), ai, bounty-hunter, last-man-standing, castle-wars, soul-wars, pest-control, developer (bot commands, the benchmark, --stressTest).",
    },
    [STARTUP_ROUTINES_KEY]: {
      type: "json", label: "Start bot routines on boot", defaultText: "No additional startup deployments",
      help: "List registered routine IDs and counts, e.g. [{\"id\":\"varrock_patrol\",\"count\":2}]. Uses the same routine, start setup and optional environment caps as manual deployment.",
    },
    "PlayerBots:ai": {
      type: "json", label: "AI bots", defaultText: "AI bots off (3 bots when enabled)",
      help: "Settings for bots that chat through an AI model, merged over the shipped defaults, e.g. { \"enabled\": true, \"count\": 3, \"places\": [\"lumbridge\"] }. Count is capped at the world's player capacity. Also takes names, disclose, providers and gifts; API keys come from the server environment, never here.",
    },
    [RETREAT_TELEPORT_CHANCE_CONFIG]: {
      type: "number", label: "PvP bot retreat teleport chance (%)", default: DEFAULT_RETREAT_TELEPORT_CHANCE,
      integer: true, min: 0, max: 100,
      help: "Percentage chance, rolled once when a PvP bot runs out of food, to try teleporting after the retreat grace period. Otherwise it flees on foot.",
    },
    "PlayerBots:sites": {
      type: "json", label: "Bot site overrides", defaultText: "No overrides: the shipped bot-sites.json applies",
      help: "Maps a bot site id to the properties to change for it, e.g. { \"some_site\": { \"enabled\": false } }. Total queued site bots are capped at the world's player capacity. Sites not named keep their shipped properties; a world.local.json value replaces the world.json one as a whole.",
    },
    "PlayerBots:activeRegionBotsByRegion": {
      type: "json", label: "Wilderness bots per map square", defaultText: "Shipped value in bot-sites.json",
      help: "Target number of bots in individual 64x64 map squares, keyed plane:regionX:regionY with whole-number counts. Replaces pvp.activeRegionBotsByRegion in bot-sites.json.",
    },
  },
  register(api) {
    api.onServerStartup(startPvpChatter);
    registerDuelBotAcceptance(api);
    initPlayerBotStateCoreAccess(api);
    const { botApi, recentBotLogsByUsername } = createBotPluginLogging({
      api,
      logPath: BOT_CONFIG.logging.logPath,
      runtimeEventLoggingEnabled: BOT_CONFIG.logging.runtimeEventLoggingEnabled,
      mirrorToServerLogger: BOT_CONFIG.logging.mirrorToServerLogger,
      mirrorErrorsToServerLogger: BOT_CONFIG.logging.mirrorErrorsToServerLogger,
      fileLogWritesEnabled: BOT_CONFIG.logging.fileLogWritesEnabled,
      telemetryEnabled: BOT_CONFIG.logging.telemetryEnabled,
      telemetryLogPath: BOT_CONFIG.logging.telemetryLogPath,
      telemetryIntervalMs: BOT_CONFIG.logging.telemetryIntervalMs,
      recentLogLimit: BOT_CONFIG.logging.recentLogLimit,
    });

    const boot = bootPlayerBotsRuntime({
      api,
      botApi,
      recentBotLogsByUsername,
      config: BOT_CONFIG,
    });
    setActiveBotRuntime(boot.runtime, BOT_CONFIG.behaviorMode, boot.brainRegistry);
    registerStartupRoutines(api, boot);

    createBotBenchmark({
      api,
      botApi,
      runtime: boot.runtime,
      tickMetrics: boot.tickMetrics,
      resetMovementState,
      brainRegistry: boot.brainRegistry,
      brainWorld: boot.brainWorld,
    });

    startBotSites({
      api,
      botApi,
      runtime: boot.runtime,
      registry: boot.brainRegistry,
      world: boot.brainWorld,
      resetMovementState,
    });

    registerBotStatusInteractions({
      api,
      botStatusReporter: boot.botStatusReporter,
      statusOptionLabel: BOT_CONFIG.status.optionLabel,
      statusInteractionSlot: BOT_CONFIG.status.interactionSlot,
      runtime: boot.runtime,
      behaviorMode: BOT_CONFIG.behaviorMode,
    });

    registerBotCommands({
      api,
      botApi,
      runtime: boot.runtime,
      behaviorMode: BOT_CONFIG.behaviorMode,
      resetMovementState,
      taskManager: api.getTaskManager(),
      flashHintArrowTaskFactory: boot.flashHintArrowTaskFactory,
      brainRegistry: boot.brainRegistry,
    });

    registerBotsInterface({ api, runtime: boot.runtime, brainRegistry: boot.brainRegistry });

    // Every bot, however deployed, is listed, re-tasked and taken over through one place.
    registerBotControl({ api, runtime: boot.runtime, brainRegistry: boot.brainRegistry });

    registerAiBots({
      api,
      botApi,
      runtime: boot.runtime,
      registry: boot.brainRegistry,
      world: boot.brainWorld,
      resetMovementState,
    });

    registerBotEvents({
      api,
      botApi,
      runtime: boot.runtime,
      behaviorMode: BOT_CONFIG.behaviorMode,
      playerPersistence: GameConstants.PLAYER_PERSISTENCE,
      npcAggroBlockedModes: BOT_CONFIG.npcAggroBlockedModes,
      playerAttackFleeChance: BOT_CONFIG.playerAttackFleeChance,
      avengeOpponentPolicy: boot.avengeOpponentPolicy,
      pvpJumpOnKillPolicy: boot.pvpJumpOnKillPolicy,
    });

    api.onSpellRuneBypass((event) => {
      const player = event?.player;
      if (player?.isPlayerBot?.() === true) {
        event.bypass = true;
      }
    });

    botApi.log("registered", {
      spawned: boot.runtime.getSpawnedCount(),
      totalConfigured: BOT_CONFIG.botCount,
      wildernessRegionalPool: BOT_CONFIG.wildernessRoamerBotCount,
      wildernessActiveRegionBotsPerRegion: BOT_CONFIG.wildernessActiveRegionBotsPerRegion,
      wildernessRoamerBotCount: BOT_CONFIG.wildernessRoamerBotCount,
      walkRadius: BOT_CONFIG.botWalkRadius,
      decisionTicks: BOT_CONFIG.botDecisionTicks,
      baseCooldownMs: BOT_CONFIG.botBaseCooldownMs,
      ditchObjectId: BOT_CONFIG.wildernessDitchObjectId,
      roamingDitchCrossMaxDistanceY: BOT_CONFIG.roamingDitchCrossMaxDistanceY,
      roamRadius: BOT_CONFIG.botWalkRadius,
    });
  },
  registerDuelBotAcceptance,
};
