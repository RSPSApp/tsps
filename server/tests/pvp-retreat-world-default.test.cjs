// Run after `yarn build`: node --test tests/pvp-retreat-world-default.test.cjs
//
// The world setting "Bots:retreatTeleportChance" (docs/world-configuration.md) is the default chance a PvP bot
// teleports when it retreats. A script never reads world config, so the bots host fills it into the parameters it hands a
// pvp_fighter bot's script when the bot's own `retreatChance` is empty; a bot's own `retreatChance` wins. The filled value
// is not stored as the bot's parameter, and a change to the setting reaches running bots.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
require("./helpers/sdk-core.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

// A pvp_fighter bot draws its profile and kit from the game data when it is assigned.
before(() => CachePipeline.initialize(path.resolve(__dirname, "..")));
const Host = require("../plugins/bots/Host.Bots");
const Control = require("../plugins/bots/Control.Bots");
const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
const Fighter = require("../plugins/bots/bot-scripts/pvp-fighter/Fighter.BotScripts");
const Gear = require("../plugins/bots/bot-scripts/pvp-fighter/Gear.BotScripts");
const Movement = require("../plugins/bots/bot-scripts/pvp-fighter/Movement.BotScripts");
const { PARAMS_ATTRIBUTE } = require("../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");
const Runner = require("../plugins/player-sdk/runtime/Runner.PlayerSdk");
const pvpFighter = require("../plugins/bots/bot-scripts/PvpFighter.script").script;
const BotsPlugin = require("../plugins/bots/Bots.plugin");

function fakeBot(username) {
  const attributes = new Map();
  return {
    getUsername: () => username, getDisplayName: () => username, isPlayerBot: () => true, isRegistered: () => true,
    getLocation: () => ({ getX: () => 3094, getY: () => 3520, getZ: () => 0 }),
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getMovementQueue: () => ({ reset() {} }),
  };
}

/** A pvp_fighter bot on the host, with the world's setting at `worldChance` (undefined: not set); `entry.world.chance` changes it. */
function botOnHost(t, worldChance) {
  const saved = { api: Host.host.api, scripts: Host.host.scripts, worldDefaults: Host.host.worldDefaults };
  const world = { chance: worldChance };
  Host.host.worldDefaults = undefined;
  Host.host.api = { getPluginConfig: (key, fallback) => (key === "Bots:smarterPrayer" ? world.smarter ?? fallback : key === "Bots:retreatTeleportChance" && world.chance !== undefined ? world.chance : fallback), emitCustomEvent() {} };
  Scripts.resetScripts([pvpFighter]);
  Host.host.scripts = new Map([[pvpFighter.id, pvpFighter]]);
  Host.host.entries.clear();
  const player = fakeBot("retreater");
  const entry = { player, username: "retreater", script: pvpFighter, state: { home: { x: 3094, y: 3520, z: 0 } }, action: null, source: "test", held: null, ready: false, playing: null };
  entry.world = world;
  Host.host.entries.set("retreater", entry);
  Control.registerControl({ core: { PlayerRights: { ADMINISTRATOR: 2 } }, emitCustomEvent() {}, onCustomEvent() {}, registerCommand() {} });
  t.after(() => {
    Host.host.entries.clear();
    Scripts.resetScripts();
    Object.assign(Host.host, saved);
  });
  return entry;
}

/** The bot's own (stored) parameters, and what its running script is handed. */
const params = (entry) => entry.player.getAttribute(PARAMS_ATTRIBUTE);
const handed = (entry) => Host.paramsOf(entry);

/** The bot's script running, taking live parameters, with `ctx.params` as the host handed them; returns that ctx. */
function running(t, entry) {
  const ctx = { params: { ...handed(entry) } };
  const execution = { status: "running", live: { script: pvpFighter, ctx } };
  t.mock.method(Runner, "current", (username) => (username === entry.username ? execution : null));
  return ctx;
}

/**
 * Whether a bot with these params, out of food, decides to teleport when Math.random() gives `roll`: the script hands its
 * `retreatChance` to the fighter's turn, and the retreat rolls by it (pvp-fighter/Movement.BotScripts.js).
 */
function triesTeleport(t, botParams, roll) {
  let chance;
  const turn = t.mock.method(Fighter, "turn", (sdk, state, options) => { chance = options.retreatChance; return "idle"; });
  const self = {};
  const sdk = {
    client: {
      read: { self: () => self, location: () => ({ x: 3094, y: 3700, z: 0 }), autoRetaliate: () => false },
      queries: {},
      write: { setAutoRetaliate() {} },
    },
    data: { server: { wildernessHotspots: () => [] }, cache: { items: {}, membersWorld: () => true } },
  };
  t.mock.method(Gear, "combatIds", () => ({}));
  const ctx = { sdk, state: {}, params: { ...botParams }, nowMs: 0 };
  pvpFighter.onStart(ctx);
  pvpFighter.tick(ctx);
  turn.mock.restore();
  const random = t.mock.method(Math, "random", () => roll);
  try {
    const state = {};
    Movement.beginRetreat(sdk, state, Number.isFinite(chance) ? chance : 25, 0);
    return state.retreat.tryTeleport;
  } finally {
    random.mock.restore();
  }
}

test("the world setting is declared for the configuration panel: integer 0-100, default 25", () => {
  const spec = BotsPlugin.config["Bots:retreatTeleportChance"];
  assert.ok(spec, "Bots declares Bots:retreatTeleportChance");
  assert.deepEqual({ type: spec.type, default: spec.default, integer: spec.integer, min: spec.min, max: spec.max }, { type: "number", default: 25, integer: true, min: 0, max: 100 });
});

test("an empty retreatChance gets the world's chance; a bot's own wins", (t) => {
  const entry = botOnHost(t, 60);
  Host.assign("retreater", "pvp_fighter", {});
  assert.equal(handed(entry).retreatChance, 60, "assigned with none: the world's");
  assert.equal(params(entry).retreatChance, undefined, "the world's is not stored as the bot's own");
  Host.assign("retreater", "pvp_fighter", { retreatChance: 5 });
  assert.equal(handed(entry).retreatChance, 5, "its own wins");
  Control.actions.params({ username: "retreater", params: { kit: "any" }, replace: true });
  assert.equal(handed(entry).retreatChance, 60, "parameters replaced without one: the world's again");
  Control.actions.params({ username: "retreater", params: { retreatChance: 0 } });
  assert.equal(handed(entry).retreatChance, 0, "an explicit 0 is kept, not taken for empty");
});

test("the world's 0 and 100 hold, and an unset world gives 25", (t) => {
  for (const [world, expected] of [[0, 0], [100, 100], [undefined, 25]]) {
    const entry = botOnHost(t, world);
    Host.assign("retreater", "pvp_fighter", {});
    assert.equal(handed(entry).retreatChance, expected, `world ${world}`);
  }
});

test("a retreating bot teleports by its filled-in chance: world 0 never, world 100 always, its own over the world's", (t) => {
  const entry = botOnHost(t, 0);
  Host.assign("retreater", "pvp_fighter", {});
  assert.equal(triesTeleport(t, handed(entry), 0), false, "world 0: never, even on the lowest roll");
  const always = botOnHost(t, 100);
  Host.assign("retreater", "pvp_fighter", {});
  assert.equal(triesTeleport(t, handed(always), 0.999), true, "world 100: always, even on the highest roll");
  const own = botOnHost(t, 0);
  Host.assign("retreater", "pvp_fighter", { retreatChance: 100 });
  assert.equal(triesTeleport(t, handed(own), 0.999), true, "its own 100 over the world's 0");
});

test("a running bot with no retreatChance of its own takes a changed world setting on the next tick", (t) => {
  const entry = botOnHost(t, 25);
  Host.assign("retreater", "pvp_fighter", {});
  const ctx = running(t, entry);
  Host.refreshWorldDefaults([entry]);
  assert.equal(ctx.params.retreatChance, 25, "unchanged setting: nothing to do");
  entry.world.chance = 100;
  Host.refreshWorldDefaults([entry]);
  assert.equal(ctx.params.retreatChance, 100, "the running script's params take the new setting");
  assert.equal(triesTeleport(t, ctx.params, 0.999), true, "and its next retreat rolls by it");
  assert.equal(params(entry).retreatChance, undefined, "still not stored as its own");
  entry.world.chance = 0;
  Host.refreshWorldDefaults([entry]);
  assert.equal(ctx.params.retreatChance, 0, "the world's 0 too");
  assert.equal(handed(entry).retreatChance, 0, "and a restart would hand it the same");
});

test("a bot's own retreatChance, 0 included, is untouched by a change to the world setting", (t) => {
  for (const own of [0, 40]) {
    const entry = botOnHost(t, 25);
    Host.assign("retreater", "pvp_fighter", { retreatChance: own });
    const ctx = running(t, entry);
    Host.refreshWorldDefaults([entry]);
    entry.world.chance = 90;
    Host.refreshWorldDefaults([entry]);
    assert.equal(ctx.params.retreatChance, own, `its own ${own} stays`);
    assert.equal(handed(entry).retreatChance, own);
    t.mock.restoreAll();
  }
});

test("describe and setParams don't freeze the world's value into the bot's parameters", (t) => {
  const entry = botOnHost(t, 60);
  Host.assign("retreater", "pvp_fighter", {});
  const described = Control.actions.params({ username: "retreater", params: { kit: "any" } });
  assert.equal(described.script.params.retreatChance, undefined, "the bot's status shows its own value: empty");
  assert.equal(params(entry).retreatChance, undefined, "a merge keeps it empty");
  entry.world.chance = 10;
  assert.equal(handed(entry).retreatChance, 10, "so the world's new value is what the script gets");
});

test("smarter prayer: off unless the world turns it on, live, and a bot's own on or off wins", (t) => {
  assert.deepEqual([BotsPlugin.config["Bots:smarterPrayer"].type, BotsPlugin.config["Bots:smarterPrayer"].default], ["boolean", false]);
  const entry = botOnHost(t, 25);
  Host.assign("retreater", "pvp_fighter", {});
  const ctx = running(t, entry);
  Host.refreshWorldDefaults([entry]);
  assert.equal(handed(entry).smarterPrayer, "off");
  entry.world.smarter = true;
  Host.refreshWorldDefaults([entry]);
  assert.equal(ctx.params.smarterPrayer, "on", "the running script takes the changed setting");
  assert.equal(params(entry).smarterPrayer, "default", "not stored as its own");
  Host.assign("retreater", "pvp_fighter", { smarterPrayer: "off" });
  assert.equal(handed(entry).smarterPrayer, "off", "its own off over the world's on");
  entry.world.smarter = false;
  Host.assign("retreater", "pvp_fighter", { smarterPrayer: "on" });
  assert.equal(handed(entry).smarterPrayer, "on", "its own on over the world's off");
});
