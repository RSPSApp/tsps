// Scenario tests: a bot script or SDK code played in a real, headless world, asserted on what the
// player's client would show (docs/agents/testing.md, "Scenario tests"). Run after `yarn build`.
//
//   const { scenario } = require("./helpers/scenario.cjs");
//   test("gather chops trees and drops the logs", async (t) => {
//     const s = await scenario(t, { at: [3165, 3415], skills: { woodcutting: 15 }, equipment: ["Bronze axe"] });
//     const run = await s.runScript("gather", { target: "Tree", whenFull: "drop" },
//       { until: (sdk) => sdk.getSkill("woodcutting").experience >= 75, maxTicks: 400 });
//     assert.equal(run.reached, true, run.why);
//   });
//
// The world steps one tick at a time and every SDK wait wakes on the tick it waits for, so a
// scenario takes no wall-clock game time (a few hundred ticks run in about a second) and the same
// scenario plays the same way. `seed` fixes Math.random for the run.
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS ??= "1";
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
const { BotSDK } = require(path.join(ROOT, "plugins/sdk/BotSdk.PlayerSdk"));
const Messages = require(path.join(ROOT, "plugins/sdk/Messages.PlayerSdk"));
const Runner = require(path.join(ROOT, "plugins/sdk/Runner.PlayerSdk"));

const DEFAULT_MAX_TICKS = 500;
let booted = null;
let nextId = 1;
const loadedRegions = new Set();

/** Loads the cache and every plugin once per test file. */
function boot() {
  booted ??= (async () => {
    await CachePipeline.initialize(ROOT);
    PM.loadFromDirectory(path.join(ROOT, "plugins"));
    PM.emitServerStartup({});
    RegionManager.init();
    return PM.getCoreApi();
  })();
  return booted;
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

function itemId(core, item) {
  if (typeof item === "number") return item;
  const id = Messages.itemIdByName(core, item);
  if (id == null) throw new Error(`No item named "${item}"`);
  return id;
}

function itemEntry(core, entry) {
  if (Array.isArray(entry)) return { id: itemId(core, entry[0]), amount: entry[1] ?? 1 };
  if (entry && typeof entry === "object") return { id: itemId(core, entry.item ?? entry.id), amount: entry.amount ?? 1 };
  return { id: itemId(core, entry), amount: 1 };
}

/**
 * A fresh player in the world for one test, removed when the test ends.
 * setup: at [x, y, z?], skills { woodcutting: 30 }, inventory ["Tinderbox", ["Logs", 5]],
 * equipment ["Bronze axe"], seed (number), name.
 */
async function scenario(t, setup = {}) {
  const core = await boot();
  const [x, y, z = 0] = setup.at ?? [3222, 3218, 0];
  const regionKey = `${x >> 6},${y >> 6}`;
  if (!loadedRegions.has(regionKey)) {
    for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) RegionManager.loadMapFiles(x + dx, y + dy);
    loadedRegions.add(regionKey);
  }
  const player = new Player(new BotPlayerSession(), new core.Location(x, y, z));
  const username = (setup.name ?? `scenario${nextId++}`).slice(0, 12);
  player.setUsername(username);
  player.setPlayerBot(true);
  player.setAttribute("bot-skip-persistence", true);
  for (const [name, level] of Object.entries(setup.skills ?? {})) {
    const skill = core.Skill[name.toUpperCase()];
    if (!skill) throw new Error(`No skill ${name}`);
    player.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
    if (skill === core.Skill.HITPOINTS) player.setHitpoints?.(level);
  }
  if (!core.World.getPlayers().add(player)) throw new Error("The world has no room for the scenario player");
  for (let tick = 0; tick < 4 && player.isNeedsPlacement(); tick++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  (setup.inventory ?? []).forEach((entry, slot) => {
    const { id, amount } = itemEntry(core, entry);
    player.getInventory().set(slot, new core.Item(id, amount));
  });
  for (const entry of setup.equipment ?? []) {
    const { id, amount } = itemEntry(core, entry);
    const slot = core.ItemDefinition.forId(id).getEquipmentType().getSlot();
    if (slot < 0) throw new Error(`${entry} cannot be worn`);
    player.getEquipment().setItem(slot, new core.Item(id, amount));
  }
  WeaponInterfaceManager.assign(player);
  player.setArea(AreaManager.get(player.getLocation()));
  core.attachBotInput(player);

  const createSdk = ({ execution }) => {
    const event = { username, execution };
    PM.emitCustomEvent("sdk:create", event);
    return event;
  };
  const { sdk, bot } = createSdk({ execution: null });

  t.after(() => {
    Runner.forget(username);
    TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });

  /**
   * Steps the world until the execution ends, `until(sdk)` holds (the run is then stopped), or
   * `maxTicks` pass. Returns the run's summary with `reached` (until held, or the run finished
   * when there is no until), `ticks` and, when not reached, `why`.
   */
  async function drive(execution, { until, maxTicks = DEFAULT_MAX_TICKS } = {}) {
    const random = Math.random;
    if (setup.seed !== undefined) Math.random = seeded(setup.seed);
    BotSDK.nextTick = nextTick;
    let ticks = 0;
    let held = false;
    try {
      await settle();
      while (ticks < maxTicks && execution.status === "running") {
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
      BotSDK.nextTick = null;
      Math.random = random;
      const parked = waiting;
      waiting = [];
      if (execution.status === "running") execution.stop("cancelled", held ? "The scenario's condition held" : "The scenario ran out of ticks");
      for (const resolve of parked) resolve();
    }
    const summary = await execution.done;
    const reached = until ? held : summary.status === "finished";
    const why = reached ? null
      : `${until ? "condition not met" : `run ${summary.status}`} after ${ticks} ticks${summary.error ? `: ${summary.error}` : ""}` +
        `${summary.logs.length ? `\nlog:\n  ${summary.logs.slice(-15).join("\n  ")}` : ""}`;
    return { ...summary, reached, ticks, why };
  }

  return {
    core, player, sdk, bot, username,
    /** Run SDK code (a function body string, or async (sdk, bot, log, params, state) => ...). */
    run(code, options = {}) {
      const execution = Runner.start({
        username, createSdk, params: options.params ?? {}, name: options.name ?? "scenario", kind: "code",
        ...(typeof code === "function" ? { run: code } : { code, sandbox: options.sandboxed === true }),
      });
      return drive(execution, options);
    },
    /** Run a registered bot script with parameters. */
    runScript(id, params = {}, options = {}) {
      const event = { username, id, params };
      PM.emitCustomEvent("sdk:run-script", event);
      if (event.error) throw new Error(event.error);
      return drive(event.execution, options);
    },
    /** Step the world without a run. */
    async ticks(n = 1) {
      for (let i = 0; i < n; i++) core.World.process();
      await settle();
    },
  };
}

module.exports = { scenario, boot };
