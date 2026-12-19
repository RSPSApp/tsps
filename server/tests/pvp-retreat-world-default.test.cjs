// Run after `yarn build`: node --test tests/pvp-retreat-world-default.test.cjs
//
// The world setting "Bots:retreatTeleportChance" (docs/world-configuration.md) is the default chance a PvP bot
// teleports when it retreats. A script never reads world config, so the bots host fills it into a pvp_fighter
// bot's empty `retreatChance` parameter; a bot's own `retreatChance` wins.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
require("./helpers/sdk-core.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

// A pvp_fighter bot draws its profile and kit from the game data when it is assigned.
before(() => CachePipeline.initialize(path.resolve(__dirname, "..")));
const Host = require("../plugins/bots/Host.Bots");
const Control = require("../plugins/bots/Control.Bots");
const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");
const Briefing = require("../plugins/bots/bot-scripts/Briefing.BotScripts");
const { bindServer } = require("../plugins/bots/bot-scripts/pvp/Game.BotScripts");
const { PvpDefensiveActionNode } = require("../plugins/bots/bot-scripts/pvp/PvpDefensiveActionNode.BotScripts");
const { PARAMS_ATTRIBUTE } = require("../plugins/player-sdk/ScriptRuntime.PlayerSdk");
const pvpFighter = require("../plugins/bots/bot-scripts/PvpFighterScript.plugin").script;
const BotsPlugin = require("../plugins/bots/Bots.plugin");
const { createInitialState } = require("../plugins/bots/bot-scripts/BotState.BotScripts");

function fakeBot(username) {
  const attributes = new Map();
  return {
    getUsername: () => username, getDisplayName: () => username, isPlayerBot: () => true, isRegistered: () => true,
    getLocation: () => ({ getX: () => 3094, getY: () => 3520, getZ: () => 0 }),
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getMovementQueue: () => ({ reset() {} }),
  };
}

/** A pvp_fighter bot on the host, with the world's setting at `worldChance` (undefined: not set). */
function botOnHost(t, worldChance) {
  const saved = { api: Host.host.api, scripts: Host.host.scripts };
  Host.host.api = { getPluginConfig: (key, fallback) => (key === "Bots:retreatTeleportChance" && worldChance !== undefined ? worldChance : fallback), emitCustomEvent() {} };
  Scripts.resetScripts([pvpFighter]);
  Host.host.scripts = new Map([[pvpFighter.id, pvpFighter]]);
  Host.host.entries.clear();
  const player = fakeBot("retreater");
  const entry = { player, username: "retreater", script: pvpFighter, state: createInitialState({ x: 3094, y: 3520, z: 0 }, Host.BEHAVIOR_MODE), action: null, source: "test", held: null, ready: false, playing: null };
  Host.host.entries.set("retreater", entry);
  Control.registerControl({ core: { PlayerRights: { ADMINISTRATOR: 2 } }, emitCustomEvent() {}, onCustomEvent() {}, registerCommand() {} });
  t.after(() => {
    Host.host.entries.clear();
    Scripts.resetScripts();
    Object.assign(Host.host, saved);
  });
  return entry;
}

const params = (entry) => entry.player.getAttribute(PARAMS_ATTRIBUTE);

/** Whether a bot with these params, out of food, decides to teleport when Math.random() gives `roll`. */
function triesTeleport(t, botParams, roll) {
  const self = { id: "retreater" };
  Briefing.keep({ sdk: { read: { name: () => "retreater", self: () => self } }, params: botParams });
  bindServer({
    self: () => self, name: () => "retreater", hitpoints: () => 10, dying: () => false, inventory: () => [],
    autoRetaliate: () => false, forceMoving: () => false,
  });
  const random = t.mock.method(Math, "random", () => roll);
  try {
    const node = new PvpDefensiveActionNode({ setPhase() {} });
    node.retreat = () => ({ handled: true, status: "running" });
    const state = { pvp: {}, home: { x: 3094, y: 3520, z: 0 } };
    node.tick({ player: self, state, nowMs: 0 });
    return state.pvp.retreat.tryTeleport;
  } finally {
    random.mock.restore();
    bindServer(null);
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
  assert.equal(params(entry).retreatChance, 60, "assigned with none: the world's");
  Host.assign("retreater", "pvp_fighter", { retreatChance: 5 });
  assert.equal(params(entry).retreatChance, 5, "its own wins");
  Control.actions.params({ username: "retreater", params: { kit: "any" }, replace: true });
  assert.equal(params(entry).retreatChance, 60, "parameters replaced without one: the world's again");
  Control.actions.params({ username: "retreater", params: { retreatChance: 0 } });
  assert.equal(params(entry).retreatChance, 0, "an explicit 0 is kept, not taken for empty");
});

test("the world's 0 and 100 hold, and an unset world gives 25", (t) => {
  for (const [world, expected] of [[0, 0], [100, 100], [undefined, 25]]) {
    const entry = botOnHost(t, world);
    Host.assign("retreater", "pvp_fighter", {});
    assert.equal(params(entry).retreatChance, expected, `world ${world}`);
  }
});

test("a retreating bot teleports by its filled-in chance: world 0 never, world 100 always, its own over the world's", (t) => {
  const entry = botOnHost(t, 0);
  Host.assign("retreater", "pvp_fighter", {});
  assert.equal(triesTeleport(t, params(entry), 0), false, "world 0: never, even on the lowest roll");
  const always = botOnHost(t, 100);
  Host.assign("retreater", "pvp_fighter", {});
  assert.equal(triesTeleport(t, params(always), 0.999), true, "world 100: always, even on the highest roll");
  const own = botOnHost(t, 0);
  Host.assign("retreater", "pvp_fighter", { retreatChance: 100 });
  assert.equal(triesTeleport(t, params(own), 0.999), true, "its own 100 over the world's 0");
});
