// Run after `yarn build`: node --test tests/recovery-rules.test.cjs
// What a player recovers, and what they do not:
//   - a Menaphite remedy restores Attack, Strength, Defence, Ranged and Magic, never Hitpoints;
//   - every death cures disease and resets the imbued heart, the account's first grave death too, which Death's
//     Office takes over ("handled") before any other onPlayerDeath hook;
//   - leaving a player-owned house, by any way, cures poison and venom (Wiki: Poison, Venom).
// Every plugin loaded, players who logged in, their own clicks as client messages, real World ticks and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("recovery-rules");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

const LUMBRIDGE = [3205, 3225];
const RIMMINGTON_PORTAL = [2954, 3224];
const COMBAT = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC"];
let core, I, House, Instance;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character, past the password. */
function login(name) {
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  return { name, connection, player, lines };
}

function enter(t, [x, y] = LUMBRIDGE, items = {}) {
  const client = login(`recovers${next++}`);
  const { player } = client;
  t.after(() => { if (World.getPlayerByName(client.name) === player) World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player }); // no game mode to choose, on a world without the tutorial
  player.setAttribute("tutorial-island:progress", 1000); // past the tutorial, where nobody can die
  for (const name of [...COMBAT, "HITPOINTS", "PRAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[name], 99, false).setCurrentLevels(core.Skill[name], 99, false);
  }
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount);
  World.process();
  return client;
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const level = ({ player }, name) => player.getSkillManager().getCurrentLevel(core.Skill[name]);
const setLevel = ({ player }, name, value) => player.getSkillManager().setCurrentLevels(core.Skill[name], value, false);
const diseaseOf = ({ player }) => {
  const state = { player, value: 0 };
  PM.emitCustomEvent("disease:state", state);
  return state.value;
};
/** Clicks an item's option, and the tick that carries it out. */
async function use(client, itemId, option) {
  const slot = client.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  assert.notEqual(slot, -1, `carries ${itemId}`);
  await client.connection.dispatch([{ type: "inventory_action", slot, itemId, widgetId: core.Inventory.INTERFACE_ID, option }]);
  World.process();
}

test("a Menaphite remedy restores the five combat stats and leaves Hitpoints alone, at once and every 15 seconds", async (t) => {
  const client = enter(t, LUMBRIDGE, { [I.MENAPHITE_REMEDY_4_]: 1 });
  for (const name of COMBAT) setLevel(client, name, 20);
  setLevel(client, "HITPOINTS", 10);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await use(client, I.MENAPHITE_REMEDY_4_, "Drink");
  for (const name of COMBAT) assert.equal(level(client, name), 20 + 21, `${name}: 6 + 16% of 99`);
  assert.equal(level(client, "HITPOINTS"), 10, "the drink heals nothing");
  now += 15_000;
  World.process();
  for (const name of COMBAT) assert.equal(level(client, name), 41 + 21, `${name} again after 15 seconds`);
  assert.equal(level(client, "HITPOINTS"), 10, "nor does the repeat");
});

/** Diseased, with the imbued heart just used, then killed; returns once they stand up again. */
async function dieIll(client) {
  const { player } = client;
  if (!player.getInventory().contains(I.IMBUED_HEART)) player.getInventory().adds(I.IMBUED_HEART, 1);
  await use(client, I.IMBUED_HEART, "Invigorate");
  PM.emitCustomEvent("disease:inflict", { player, value: 20 });
  assert.equal(diseaseOf(client), 20);
  client.lines.length = 0;
  await use(client, I.IMBUED_HEART, "Invigorate");
  assert.match(client.lines.at(-1), /^The heart is still drained of its power/, "on cooldown");
  player.setHitpoints(0);
  assert.equal(player.isFinishingDeath(), true, "dying");
  while (player.isFinishingDeath()) World.process();
  assert.equal(player.getHitpoints(), 99, "respawned");
}

async function heartReady(client) {
  const { player } = client;
  if (!player.getInventory().contains(I.IMBUED_HEART)) player.getInventory().adds(I.IMBUED_HEART, 1);
  client.lines.length = 0;
  setLevel(client, "MAGIC", 99);
  await use(client, I.IMBUED_HEART, "Invigorate");
  return !client.lines.some((line) => /still drained/.test(line)) && level(client, "MAGIC") === 109;
}

for (const first of [true, false]) {
  test(`${first ? "an account's first grave death, which sends it to Death's Office," : "a later grave death"} cures disease and resets the imbued heart`, async (t) => {
    const client = enter(t, LUMBRIDGE, { [I.IMBUED_HEART]: 1, [I.RUNE_PLATEBODY]: 1, [I.RUNE_PLATELEGS]: 1, [I.RUNE_KITESHIELD]: 1, [I.RUNE_SCIMITAR]: 1 });
    if (!first) PM.emitCustomEvent("gravestones:met-death", { player: client.player });
    let taken = null;
    const emit = PM.emitPlayerDeath.bind(PM);
    t.mock.method(PM, "emitPlayerDeath", (event) => (taken = emit(event)));
    await dieIll(client);
    assert.equal(taken, first, "only the first is taken over by Death's Office");
    assert.equal(diseaseOf(client), 0, "no longer diseased");
    assert.equal(await heartReady(client), true, "the heart is ready");
  });
}

/** Puts a client in their own house, poisoned or envenomed inside it. */
function atHome(t, { venom }) {
  const client = enter(t, RIMMINGTON_PORTAL);
  const { player } = client;
  player.setAttribute("construction:house", Instance.createDefaultHouseSave());
  assert.equal(House.enterHouse(player, false), true);
  World.process();
  assert.equal(House.houseFor(player) != null, true, "in the house");
  player.setPoisonDamage(venom ? 10 : 27);
  player.setVenomed(venom);
  return client;
}

const EXIT_PORTAL = 4525;
const WAYS_OUT = {
  "its exit portal": async ({ player, connection }) => {
    const portal = House.houseFor(player).furnitureObjects.find((object) => object.getId() === EXIT_PORTAL);
    const at = portal.getLocation();
    await connection.dispatch([{ type: "object_option", id: EXIT_PORTAL, x: at.getX(), y: at.getY(), clickType: 1 }]);
    ticks(8);
  },
  "a teleport": async ({ player }) => { player.moveTo(new core.Location(...LUMBRIDGE, 0)); World.process(); },
};

for (const venom of [false, true]) {
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    test(`leaving a house by ${way} cures ${venom ? "venom" : "poison"}`, async (t) => {
      const client = atHome(t, { venom });
      ticks(2);
      assert.ok(client.player.getPoisonDamage() > 0, "still ill while inside");
      await leave(client);
      World.process();
      assert.equal(House.houseFor(client.player) == null, true, "out of the house");
      assert.equal(client.player.getPoisonDamage(), 0);
      assert.equal(client.player.isVenomed(), false);
    });
  }
}

test("a visitor who leaves is cured, and one who stays is not", (t) => {
  const { player: owner } = atHome(t, { venom: false });
  owner.setPoisonDamage(0);
  const guests = [enter(t, RIMMINGTON_PORTAL), enter(t, RIMMINGTON_PORTAL)].map(({ player }) => player);
  for (const guest of guests) {
    House.visitHouse(guest, owner.getUsername());
    ticks(6);
    assert.equal(House.houseFor(guest) === House.houseFor(owner), true, "visiting");
    guest.setPoisonDamage(27);
  }
  guests[0].moveTo(new core.Location(...LUMBRIDGE, 0));
  World.process();
  assert.equal(guests[0].getPoisonDamage(), 0);
  assert.equal(guests[1].getPoisonDamage(), 27);
});

test("logging out inside a house leaves it, so the account comes back cured", async (t) => {
  const client = atHome(t, { venom: true });
  World.process();
  await client.connection.dispatch([{ type: "logout" }]);
  for (let i = 0; i < 40 && World.getPlayerByName(client.name); i++) World.process();
  assert.equal(World.getPlayerByName(client.name) == null, true, "logged out");
  await new Promise((resolve) => setImmediate(resolve));
  const back = login(client.name);
  t.after(() => { World.getPlayers().remove(back.player); core.TaskManager.cancelTasks(back.player); });
  assert.equal(back.player.isVenomed(), false);
  assert.equal(back.player.getPoisonDamage(), 0);
});
