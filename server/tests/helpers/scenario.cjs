// Scenario tests: a bot script or SDK code played in a real, headless world, asserted on what the
// player's client would show (docs/agents/testing.md, "Scenario tests"). Run after `yarn build`.
//
//   const { scenario } = require("./helpers/scenario.cjs");
//   test("gather chops trees and drops the logs", async (t) => {
//     const s = await scenario(t, { at: [3165, 3415], skills: { woodcutting: 15 }, equipment: ["Bronze axe"] });
//     const run = await s.runScript("gather", { target: "Tree", whenFull: "drop" },
//       { until: (sdk) => sdk.client.read.getSkill("woodcutting").experience >= 75, maxTicks: 400 });
//     assert.equal(run.reached, true, run.why);
//   });
//
// The world steps one tick at a time and every SDK wait wakes on the tick it waits for, so a
// scenario takes no wall-clock game time (a few hundred ticks run in about a second) and the same
// scenario plays the same way. `seed` fixes Math.random for the run.
const path = require("node:path");

/**
 * The test world's clock goes by its ticks, not by the machine's: what the world and a script do by the time (a timer of so many seconds, a budget
 * of so many milliseconds) comes out the same however fast the ticks are stepped. It starts at this minute of the hour, as what happens in the
 * first five (the gang's meeting) rolls the same dice as the scenarios. A file that measures how long the code itself takes sets
 * SCENARIO_CLOCK to "machine" before it requires this one.
 */
const START_MINUTE = 6;
const TICK_MS = 600;
const RealDate = Date;
const startsAt = new RealDate().setUTCMinutes(START_MINUTE, 0, 0);
const bootedAt = RealDate.now();
let elapsed = 0;
const now = process.env.SCENARIO_CLOCK === "machine" ? () => startsAt + RealDate.now() - bootedAt : () => startsAt + elapsed;
globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(now());
  }
  static now() {
    return now();
  }
};
if (process.env.SCENARIO_CLOCK !== "machine") performance.now = () => elapsed;

if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./isolated-plugin-runtime.cjs")("scenario");
process.env.DISABLE_PLAYER_BOTS ??= "1";
// The route planner's worker threads answer in real time, which the stepped ticks run far ahead of; travel-worker.test.cjs turns them on.
process.env.TRAVEL_WORKER_DISABLED ??= "1";
const ROOT = path.resolve(__dirname, "../..");
require(path.join(ROOT, "dist/Server")).Server.installProductionPathResolver();
const { CachePipeline } = require(path.join(ROOT, "dist/game/cache/CachePipeline"));
const { PluginManager: PM } = require(path.join(ROOT, "dist/plugins/PluginManager"));
const { Player } = require(path.join(ROOT, "dist/game/entity/impl/player/Player"));
const { BotPlayerSession } = require(path.join(ROOT, "dist/net/BotPlayerSession"));
const { RegionManager } = require(path.join(ROOT, "dist/game/collision/RegionManager"));
const { AreaManager } = require(path.join(ROOT, "dist/game/model/areas/AreaManager"));
const { TaskManager } = require(path.join(ROOT, "dist/game/task/TaskManager"));
const { WeaponInterfaceManager } = require(path.join(ROOT, "dist/game/content/combat/WeaponInterfaceManager"));
const { PlayerSDK } = require(path.join(ROOT, "plugins/player-sdk/runtime/Sdk.PlayerSdk"));
const { FriendsChatManager } = require(path.join(ROOT, "plugins/interface/FriendsChatManager"));
const Runner = require(path.join(ROOT, "plugins/player-sdk/runtime/Runner.PlayerSdk"));
const { planSetup, applySetup } = require(path.join(ROOT, "plugins/accounts/setup/Setup.AccountSetup"));

const DEFAULT_MAX_TICKS = 500;
const BOOT_SEED = 1;
let booted = null;
let nextId = 1;
const loadedRegions = new Set();

/** Loads the cache and every plugin once per test file, on the same draws each time: what the plugins roll as they start (when a shoal leaves, a catapult fires) shares the world's dice with the scenarios. */
function boot() {
  booted ??= (async () => {
    Math.random = seeded(BOOT_SEED);
    await CachePipeline.initialize(ROOT);
    PM.loadFromDirectory(path.join(ROOT, "plugins"));
    PM.emitServerStartup({});
    RegionManager.init();
    // As the server does as it starts: without it no weapon or ammunition is a poisoned one.
    require(path.join(ROOT, "dist/game/task/impl/CombatPoisonEffect")).CombatPoisonData.init();
    const { World } = PM.getCoreApi();
    const step = World.process;
    World.process = function (...args) {
      elapsed += TICK_MS;
      return step.apply(this, args);
    };
    // And so they stay: setting a player up and clearing away between two fights roll as well, and what that leaves is the next one's world.
    return PM.getCoreApi();
  })();
  return booted;
}

// The NPC spawn table and the shops (GameBuilder's loaders), once per test file, for a scenario that asks: the spawns as
// definitions only (applyToWorld places nothing, as bestiary.test.cjs loads them), so no NPC walks into another test's scene.
let spawnsLoaded = false;
function loadSpawns() {
  if (spawnsLoaded) return;
  spawnsLoaded = true;
  const loader = new (require(path.join(ROOT, "dist/game/definition/loader/impl/NpcSpawnDefinitionLoader")).NpcSpawnDefinitionLoader)();
  loader.applyToWorld = () => 0;
  loader.load();
  new (require(path.join(ROOT, "dist/game/definition/loader/impl/ShopDefinitionLoader")).ShopDefinitionLoader)().load();
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ticks step only while a scenario steps them: waits park here until the next one.
let waiting = [];
function nextTick() {
  return new Promise((resolve) => waiting.push(resolve));
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

/**
 * A fresh player in the world for one test, removed when the test ends.
 * setup: at [x, y, z?], seed (number), name, spawns (true: the NPC spawn table and the shops, as GameBuilder loads them at
 * boot, so npcClusters and shop reads see where people stand; definitions only, no NPC is placed), and any account setup field (skills, inventory,
 * equipment, bank, quests, spellbook… plugins/accounts/setup/Setup.AccountSetup.js), applied
 * as a deployment applies it.
 */
async function scenario(t, setup = {}) {
  const core = await boot();
  const { at, seed, name, spawns, ...account } = setup;
  if (spawns) loadSpawns();
  const plan = planSetup(account, core);
  const [x, y, z = 0] = at ?? [3222, 3218, 0];
  const regionKey = `${x >> 6},${y >> 6}`;
  if (!loadedRegions.has(regionKey)) {
    for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) RegionManager.loadMapFiles(x + dx, y + dy);
    loadedRegions.add(regionKey);
  }
  const player = new Player(new BotPlayerSession(), new core.Location(x, y, z));
  const username = (name ?? `scenario${nextId++}`).slice(0, 12);
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username)); // as a login does: chat-channels and friends lists go by it
  player.setPlayerBot(true);
  player.setAttribute("bot-skip-persistence", true);
  if (!core.World.getPlayers().add(player)) throw new Error("The world has no room for the scenario player");
  const random = Math.random;
  if (seed !== undefined) Math.random = seeded(seed);
  for (let tick = 0; tick < 4 && player.isNeedsPlacement(); tick++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  applySetup(player, plan, core);
  WeaponInterfaceManager.assign(player);
  // Into the area it starts in, as a login enters it.
  AreaManager.process(player);
  core.attachBotInput(player);

  const createSdk = ({ execution }) => {
    const event = { username, execution };
    PM.emitCustomEvent("sdk:create", event);
    return event;
  };
  // Chat-channels go by player index: without its login, a player given an index an earlier test used is taken for one who logged out.
  FriendsChatManager.onLogin(player);
  Math.random = random;
  const { sdk, actions } = createSdk({ execution: null });

  /** Takes the player out of the world: after the test, or before its next fight. */
  const leaveWorld = () => {
    if (core.World.getPlayers().get(player.getIndex()) !== player) return;
    Runner.forget(username);
    TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
  };
  t.after(leaveWorld);

  /**
   * Steps the world until the execution ends, `until(sdk)` holds (the run is then stopped), or
   * `maxTicks` pass. Returns the run's summary with `reached` (until held, or the run finished
   * when there is no until), `ticks` and, when not reached, `why`. A `team` stops with the execution, or with
   * `together` plays on until the last of them is done.
   */
  async function drive(execution, { until, maxTicks = DEFAULT_MAX_TICKS, team = [], together = false } = {}) {
    const random = Math.random;
    if (seed !== undefined) Math.random = seeded(seed);
    PlayerSDK.nextTick = nextTick;
    let ticks = 0;
    let held = false;
    const going = () => execution.status === "running" || (together && team.some((other) => other.status === "running"));
    try {
      await settle();
      while (ticks < maxTicks && going()) {
        core.World.process();
        ticks += 1;
        const parked = waiting;
        waiting = [];
        for (const resolve of parked) resolve();
        for (let i = 0; i < 3; i++) await settle();
        if (until && await until(sdk)) {
          held = true;
          break;
        }
      }
    } finally {
      if (execution.status === "running") execution.stop("cancelled", held ? "The scenario's condition held" : "The scenario ran out of ticks");
      for (const other of team) if (other.status === "running") other.stop("cancelled", "The scenario ended");
    }
    // A stopped run ends at its next checkpoint. The world keeps ticking meanwhile, as a live
    // server does, and this helper gives those ticks (nothing else wakes the waits it parks).
    let ended = false;
    Promise.allSettled([execution, ...team].map((run) => run.done)).then(() => { ended = true; });
    for (let round = 0; !ended && round < 200; round++) {
      const parked = waiting;
      waiting = [];
      for (const resolve of parked) resolve();
      for (let i = 0; i < 3 && !ended; i++) await settle();
      if (!ended) core.World.process();
    }
    PlayerSDK.nextTick = null;
    Math.random = random;
    if (!ended) throw new Error("The run did not end after it was stopped");
    const summary = await execution.done;
    const reached = until ? held : summary.status === "finished";
    const why = reached ? null
      : `${until ? "condition not met" : `run ${summary.status}`} after ${ticks} ticks${summary.error ? `: ${summary.error}` : ""}` +
        `${summary.logs.length ? `\nlog:\n  ${summary.logs.slice(-15).join("\n  ")}` : ""}`;
    return { ...summary, reached, ticks, why };
  }

  return {
    core, player, sdk, actions, username, leaveWorld,
    /** Run SDK code (a function body string, or async (sdk, actions, log, params, state) => ...). */
    run(code, options = {}) {
      // Stepped ticks from the start: the run reaches its first wait inside Runner.start, before drive.
      PlayerSDK.nextTick = nextTick;
      const execution = Runner.start({
        username, createSdk, params: options.params ?? {}, name: options.name ?? "scenario", kind: "code",
        ...(typeof code === "function" ? { run: code } : { code, sandbox: options.sandboxed === true }),
      });
      return drive(execution, options);
    },
    /** Run a registered bot script with parameters. */
    runScript(id, params = {}, options = {}) {
      return drive(this.startScript(id, params), options);
    },
    /** Start a registered bot script without stepping the world: for the others of a team, handed to one player's run as `team` (they run while it does and stop with it). */
    startScript(id, params = {}) {
      PlayerSDK.nextTick = nextTick;
      const event = { username, id, params };
      PM.emitCustomEvent("sdk:run-script", event);
      if (event.error) throw new Error(event.error);
      return event.execution;
    },
    /** The setup the script's default plan gives a bot with these parameters, its PvP kit drawn on the scenario's seed. Returns the parameters it starts with. */
    deploy(id, params = {}) {
      const Plan = require(path.join(ROOT, "plugins/player-sdk/plan/Plan.PlayerSdk"));
      const random = Math.random;
      if (seed !== undefined) Math.random = seeded(seed);
      try {
        for (const { pvpKit, ...rest } of Plan.expandSetup({ script: id, params })) {
          if (pvpKit) {
            const drawn = Plan.rollKit(pvpKit);
            applySetup(player, drawn.setup, core);
            params = { ...params, ...drawn.params };
          }
          applySetup(player, rest, core);
        }
      } finally {
        Math.random = random;
      }
      return params;
    },
    /** Step the world without a run. */
    async ticks(n = 1) {
      for (let i = 0; i < n; i++) core.World.process();
      await settle();
    },
  };
}

module.exports = { scenario, boot };
