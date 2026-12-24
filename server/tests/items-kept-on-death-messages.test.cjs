// Run after `yarn build`: node --test tests/items-kept-on-death-messages.test.cjs
// The message over the items of the Items Kept on Death screen (docs/items-kept-on-death.md), against real deaths: an
// ordinary place, a gravestone, the free-for-all arena and a raid. The other safe places are in
// hardcore-group-deaths.test.cjs, what the retrieval services hold in retrieval-service-gaps.test.cjs.
// Real logins, world ticks and deaths, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("items-kept-on-death-messages");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const openDeathScreen = require("./helpers/death-screen.cjs");

const LUMBRIDGE = [3222, 3218, 0], FALADOR = [2965, 3380, 0], ARENA = [3332, 4758, 0], TOMBS = [3680, 5280, 0];
/** Recorded: rsprox 2508 and 2510, and 430 t1886 on the same tile as ARENA. */
const GRAVE = "Some of your items are being held in a gravestone. If you die again before collecting them, in a place where gravestones are used, "
  + "your items will usually be added to <col=ffffff>the same gravestone</col>, with any overflow <col=ff0000>permanently lost</col>.";
const CLAN_WARS = "You're in <col=ff0000>Clan Wars</col>, which is a <col=ff0000>safe area</col>.<br>If you die you will keep all your items.";
let core, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [LUMBRIDGE, FALADOR, ARENA, TOMBS]) core.RegionManager.loadMapFiles(x, y, true);
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** A skulled player there with a whip and a pair of Barrows gloves, who keeps nothing on an ordinary death. */
async function enter(t, at) {
  const name = `deathmsg${next++}`;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  go(player, at);
  load(player);
  t.after(() => { socket.close(); ticks(1); });
  return player;
}

function go(player, at) {
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  ticks(1);
}

function load(player) {
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const id of [I.ABYSSAL_WHIP, I.BARROWS_GLOVES]) player.getInventory().add(new core.Item(id, 1), false);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000);
}

function message(player) {
  const { message: text } = openDeathScreen(PM, player);
  player.getPacketSender().sendInterfaceRemoval();
  return text;
}

/** Dies there; what they still carry once up again. */
function die(player) {
  player.setHitpoints(0);
  ticks(12);
  assert.ok(player.getHitpoints() > 0, "up again");
  return player.getInventory().getValidItems().map((item) => item.getId());
}
const graveItems = (player) => {
  const state = { player };
  PM.emitCustomEvent("gravestones:state", state);
  return Object.fromEntries((state.grave?.items ?? []).map(({ id, amount }) => [id, amount]));
};

test("no message where a death is an ordinary one, and the gravestone's while one stands", async (t) => {
  const player = await enter(t, LUMBRIDGE);
  assert.equal(message(player), "");
  assert.deepEqual(die(player), []);
  assert.deepEqual(graveItems(player), { [I.ABYSSAL_WHIP]: 1, [I.BARROWS_GLOVES]: 1 });
  assert.equal(message(player), GRAVE);
  go(player, FALADOR);
  assert.equal(message(player), GRAVE, "wherever they are");

  load(player);
  die(player);
  assert.deepEqual(graveItems(player), { [I.ABYSSAL_WHIP]: 2, [I.BARROWS_GLOVES]: 2 }, "added to the same gravestone, as it said");
  PM.emitCustomEvent("gravestones:forfeit", { player });
  assert.equal(message(player), "", "none once it is gone");
});

test("the free-for-all arena's names Clan Wars, before a gravestone's, and a death there takes nothing", async (t) => {
  const player = await enter(t, LUMBRIDGE);
  die(player);
  load(player);
  go(player, ARENA);
  assert.equal(message(player), CLAN_WARS);
  assert.deepEqual(die(player), [I.ABYSSAL_WHIP, I.BARROWS_GLOVES]);
  assert.equal(message(player), GRAVE, "out of it");
});

test("opening the screen in the arena changes nothing about a later death elsewhere", async (t) => {
  const player = await enter(t, ARENA);
  assert.equal(message(player), CLAN_WARS);
  go(player, LUMBRIDGE);
  assert.deepEqual(die(player), []);
  const at = player.getLocation();
  assert.ok(Math.abs(at.getX() - LUMBRIDGE[0]) < 15 && Math.abs(at.getY() - LUMBRIDGE[1]) < 15, `at the ordinary respawn point, not by the arena: ${at}`);
  assert.ok(!(player.getSkullTimer() > 0), "and unskulled");
});

test("a raid that takes the items itself later is not called safe", async (t) => {
  const player = await enter(t, TOMBS);
  assert.equal(PM.emitShouldDropItemsOnDeath(player, null, true), false, "the death itself drops nothing");
  assert.equal(message(player), "");
});
