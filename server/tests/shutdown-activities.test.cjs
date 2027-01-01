// Run after `yarn build`: node --test tests/shutdown-activities.test.cjs
// A server stop saves players without their logout hooks (docs/player-saves.md). What an activity holds for them then
// is in that save, and nothing is given twice when the stop is called off. Real client messages, the real shutdown,
// SQLite saves, logins and game engine, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("shutdown-activities");
require("./helpers/clean-hook-log.cjs");
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { pyres } = require("../plugins/minigames/shadesofmortton/Pyres.ShadesOfMortton");
const { rocks } = require("../plugins/areas/WaterbirthPressureDoors.plugin.js")._test;
const Foundry = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Challenge = require("../plugins/minigames/tzhaarketrak/Challenge.TzHaarKetRak");

let core, engine, exit, I, LOGS, REMAINS, House, maxHouse, beginVisit;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  LOGS = core.CacheDefinitions.getObjId("logs_pyre");
  REMAINS = core.CacheDefinitions.getObjId("shade_bones1");
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction"); // reads the cache as it loads
  ({ maxHouse } = require("../plugins/skills/construction/MaxHouse.Construction"));
  ({ beginVisit } = require("../plugins/skills/sailing/Shipyard.Sailing"));
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const count = ({ player }, id) => player.getInventory().getAmount(id);
const onFloor = ({ player }, id) => World.getItems().filter((item) => item.getOwner() === player.getUsername() && (id === undefined || item.getItem().getId() === id)).length;
const xp = ({ player }) => ["FIREMAKING", "PRAYER"].map((skill) => player.getSkillManager().getExperience(core.Skill[skill]));
const BURNT = [50, 25]; // plain pyre logs and Loar remains (Wiki)

/** After a stop: the world goes on. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

async function enter({ at, items = {}, quests = {} }) {
  const client = connect(`activity${next++}`, null);
  const { player } = client;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.FIREMAKING, core.Skill.PRAYER, core.Skill.SMITHING, core.Skill.CONSTRUCTION, core.Skill.SAILING]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(80)).setMaxLevels(skill, 80, false).setCurrentLevel(skill, 80, false);
  }
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [key, stage] of Object.entries(quests)) QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key).setStage(player, stage);
  for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount);
  await ticks(2);
  return client;
}

// ---------------------------------------------------------------------------------------------- the player's clicks

const PACK = 149 << 16; // the inventory's items
const slotOf = ({ player }, id) => player.getInventory().getSlotForItemId(id);
const clickItem = (client, itemId, option) => client.connection.dispatch([{ type: "inventory_action", widgetId: PACK, slot: slotOf(client, itemId), itemId, option }]);
const clickLoc = (client, { id, x, y }, option) => client.connection.dispatch([{ type: "object_option", id, x, y, clickType: core.ObjectDefinition.forPlayer(id, client.player).interactions.indexOf(option) + 1 }]);

async function until(done, what, limit = 20) {
  for (let i = 0; i < limit && !done(); i++) await ticks(1);
  assert.ok(done(), what);
}

/** Every shade key and coin the player has: what a cremation gives. */
const rewards = ({ player }) => player.getInventory().getValidItems().filter((item) => item.getId() === I.COINS || /shade key|^\w+ key/i.test(item.getDefinition().getName()));

// ---------------------------------------------------------------------------------------------- the server stops

/** Stops the server, starts it again and logs everyone in from the saves the stop made. */
async function stopAndLogIn(...clients) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const loaded = clients.map(({ name }) => {
    assert.equal(saves().listSnapshots(name, 1)[0].reason, "shutdown");
    return saves().load(name);
  });
  goOn();
  const back = [];
  for (const [i, { name, player }] of clients.entries()) {
    await leave(player);
    World.getItems().filter((item) => item.getOwner() === name).forEach((item) => core.ItemOnGroundManager.deregister(item)); // the floor went with the server
    const client = connect(name, loaded[i]);
    client.player.needsPlacement = false;
    back.push(client);
  }
  await ticks(3);
  return clients.length === 1 ? back[0] : back;
}

/** The disk refuses this player's save, so the stop is called off and the world goes on. */
async function stopCalledOff(t, { name, player }) {
  const persistence = saves();
  persistence.save(player, "autosave");
  await persistence.flush();
  persistence.database.exec(`CREATE TRIGGER full BEFORE UPDATE ON player_saves WHEN NEW.username = '${name}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  const log = t.mock.method(console, "error", () => {});
  const reasons = [];
  try {
    await Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => reasons.push(reason) });
  } finally {
    persistence.database.exec("DROP TRIGGER full");
    log.mock.restore();
  }
  assert.match(reasons.join(), /disk full/);
  assert.doesNotMatch(log.mock.calls.map((call) => call.arguments.join(" ")).join("\n"), /settling|\[plugins\]/);
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

/** What the next login would have, without a stop. */
const saved = ({ name }) => { saves().save([...World.getPlayers()].find((player) => player?.getUsername() === name), "autosave"); return saves().load(name); };
const savedCount = (client, id) => saved(client).getInventory().filter((item) => item.getId() === id).length;
const savedAmount = (client, id) => saved(client).getInventory().filter((item) => item.getId() === id).reduce((sum, item) => sum + item.getAmount(), 0);

const fill = ({ player }) => { while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new core.Item(I.BUCKET, 1), false); };
/** A deadly hit has landed and the death is under way. */
async function kill({ player }) {
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(player.getHitpoints(), core.HitMask.RED)]);
  await until(() => player.isFinishingDeath(), "dying");
}
const move = ({ player }, at) => { core.RegionManager.loadMapFiles(at[0], at[1], true); player.moveTo(new core.Location(...at)); };

// ---------------------------------------------------------------------------------------------- the pet rock

const PAD = [2490, 10130, 0], OTHER_PAD = [2490, 10132, 0];
const rockAt = (at) => rocks.get(at.join(","));

async function dropRock(at = PAD) {
  const client = await enter({ at, items: { [I.PET_ROCK]: 1, [I.COINS]: 5 } });
  await clickItem(client, I.PET_ROCK, "Drop");
  await until(() => rockAt(at)?.npc.isRegistered(), "the rock is on the pad");
  assert.equal(count(client, I.PET_ROCK), 0);
  return client;
}

test("a pet rock on a pressure pad: each owner has theirs after a stop, wherever they are", async () => {
  const near = await dropRock(), far = await dropRock(OTHER_PAD);
  move(far, [3222, 3218, 0]);
  await ticks(2);
  for (const client of await stopAndLogIn(near, far)) assert.deepEqual([count(client, I.PET_ROCK), count(client, I.COINS)], [1, 5]);
});

for (const mode of ["normal", "ultimate"]) {
  test(`a pet rock on a pressure pad: with a full pack it lies at its owner's feet at the next login (${mode})`, async () => {
    const client = await dropRock();
    client.player.setAttribute("ironman:mode", mode);
    fill(client);
    const back = await stopAndLogIn(client);
    assert.deepEqual([count(back, I.PET_ROCK), onFloor(back, I.PET_ROCK), onFloor(back)], [0, 1, 1]);
  });
}

test("a pet rock on a pressure pad: a stop called off leaves the one rock there, and Take gives it back", async (t) => {
  const client = await dropRock();
  await stopCalledOff(t, client);
  await ticks(3);
  assert.deepEqual([count(client, I.PET_ROCK), onFloor(client), savedCount(client, I.PET_ROCK)], [0, 0, 1]);
  await client.connection.dispatch([{ type: "npc_option", index: rockAt(PAD).npc.getIndex(), clickType: rockAt(PAD).npc.getCurrentDefinition(client.player).getActions().indexOf("Take") + 1 }]);
  await until(() => count(client, I.PET_ROCK) === 1, "taken");
  assert.equal(rockAt(PAD), undefined);
  assert.equal(savedCount(client, I.PET_ROCK), 1);
});

test("a pet rock on a pressure pad: a logout click and the stop on one tick give one rock", async () => {
  const client = await dropRock();
  await client.connection.dispatch([{ type: "logout" }]);
  assert.equal(count(await stopAndLogIn(client), I.PET_ROCK), 1);
});

test("a pet rock on a pressure pad: a dying owner has it after a stop, and once when the stop is called off", async (t) => {
  const client = await dropRock();
  await kill(client);
  await stopCalledOff(t, client);
  assert.deepEqual([count(client, I.PET_ROCK), savedCount(client, I.PET_ROCK)], [0, 1]);
  assert.equal(count(await stopAndLogIn(client), I.PET_ROCK), 1);
});

// ---------------------------------------------------------------------------------------------- clockwork toys

const TOYS = [["TOY_SOLDIER", "TOY_SOLDIER_WOUND_"], ["TOY_MOUSE", "TOY_MOUSE_WOUND_"]];

async function releaseToys(kinds = TOYS) {
  const client = await enter({ at: [3222, 3225, 0], items: Object.fromEntries(kinds.map(([unwound]) => [I[unwound], 1])) });
  for (const [unwound, wound] of kinds) {
    await clickItem(client, I[unwound], "Wind");
    await until(() => count(client, I[wound]) === 1, "wound up");
    await clickItem(client, I[wound], "Release");
    await until(() => count(client, I[wound]) === 0, "let go");
  }
  return client;
}

test("clockwork toys walking about: a stop gives each back, unwound", async (t) => {
  t.mock.method(Math, "random", () => 0.9); // the longest walks
  const back = await stopAndLogIn(await releaseToys());
  assert.deepEqual(TOYS.map(([unwound, wound]) => [count(back, I[unwound]), count(back, I[wound])]), [[1, 0], [1, 0]]);
});

test("a clockwork toy walking about: a stop called off lets it walk on, and there is one", async (t) => {
  t.mock.method(Math, "random", () => 0.9);
  const client = await releaseToys([TOYS[0]]);
  await stopCalledOff(t, client);
  assert.equal(count(client, I.TOY_SOLDIER), 0);
  await until(() => onFloor(client, I.TOY_SOLDIER) === 1, "it has walked its way and fallen over", 90);
  assert.deepEqual([count(client, I.TOY_SOLDIER), savedCount(client, I.TOY_SOLDIER)], [0, 0], "an ordinary item on the floor now");
});

// ---------------------------------------------------------------------------------------------- the funeral pyre

const PYRE = { x: 3507, y: 3276, from: [3507, 3275, 0] }, OTHER_PYRE = { x: 3500, y: 3269, from: [3500, 3268, 0] };
const pyreAt = ({ x, y }) => pyres.get(`${x},${y},0`);
const VARBIT_PYRE = 10;

async function readyPyre(pyre = PYRE, items = {}) {
  const client = await enter({ at: pyre.from, items: { [LOGS]: 1, [REMAINS]: 1, [I.TINDERBOX]: 1, ...items }, quests: { shades_of_mortton: 85 } });
  client.xp = xp(client);
  await clickLoc(client, { id: core.CacheDefinitions.getLocId("temple_pyre"), ...pyre }, "Build");
  await until(() => pyreAt(pyre), "logs on");
  await clickLoc(client, { id: pyreAt(pyre).object.getId(), ...pyre }, "Use");
  await until(() => pyreAt(pyre).remains, "remains on");
  return client;
}

async function light(client, pyre) {
  await clickLoc(client, { id: pyreAt(pyre).object.getId(), ...pyre }, "Light");
  await until(() => pyreAt(pyre).burning, "lit");
  assert.deepEqual([count(client, LOGS), count(client, REMAINS), xp(client)], [0, 0, client.xp]);
  return client;
}
const lightPyre = async (pyre = PYRE, items = {}) => light(await readyPyre(pyre, items), pyre);

const gained = (client, before) => xp(client).map((now, i) => now - before[i]);
const cremated = (client, before) => {
  assert.deepEqual(gained(client, before), BURNT);
  assert.equal(rewards(client).length, 1);
};

test("a lit pyre: a stop pays the experience and the reward, before the fire and after it, each burner their own", async () => {
  const before = await readyPyre(), after = await lightPyre(OTHER_PYRE);
  await until(() => xp(after)[0] > after.xp[0], "the fire has taken");
  await light(before, PYRE);
  assert.equal(pyreAt(OTHER_PYRE)?.burning, true, "still burning");
  const backs = await stopAndLogIn(before, after);
  cremated(backs[0], before.xp);
  cremated(backs[1], after.xp);
});

test("a lit pyre: with a full pack the reward lies at the burner's feet at the next login", async () => {
  const client = await lightPyre();
  fill(client);
  const back = await stopAndLogIn(client);
  assert.deepEqual([gained(back, client.xp), rewards(back).length, onFloor(back)], [BURNT, 0, 1]);
});

test("a lit pyre: coins that don't fit on a full stack lie at the burner's feet at the next login", async (t) => {
  const MAX = 2147483647;
  const client = await lightPyre(PYRE, { [I.COINS]: MAX });
  t.mock.method(Math, "random", () => 0.99); // the coins, not a key
  const back = await stopAndLogIn(client);
  const pile = World.getItems().find((item) => item.getOwner() === back.name);
  assert.deepEqual([gained(back, client.xp), count(back, I.COINS), pile?.getItem().getId()], [BURNT, MAX, I.COINS]);
  assert.ok(pile.getItem().getAmount() >= 200 && pile.getItem().getAmount() <= 300, `${pile.getItem().getAmount()} coins`);
});

test("a lit pyre: a burner on their way out by teleport is paid once", async (t) => {
  const client = await lightPyre(PYRE, { [I.VARROCK_TELEPORT]: 1 });
  await clickItem(client, I.VARROCK_TELEPORT, "Break");
  await ticks(2);
  assert.deepEqual([client.player.isTeleportingReturn(), pyreAt(PYRE)?.burning], [true, true]);
  await stopCalledOff(t, client);
  await ticks(8);
  assert.notDeepEqual([client.player.getLocation().getX(), client.player.getLocation().getY()], PYRE.from.slice(0, 2), "the teleport goes on");
  assert.deepEqual([gained(client, client.xp), rewards(client).length, onFloor(client)], [BURNT, 1, 0]);
  cremated(await stopAndLogIn(client), client.xp);
});

for (const full of [false, true]) {
  test(`a lit pyre: a stop called off pays once${full ? ", at the burner's feet when the pack is full" : ""}, and the pyre is free again`, async (t) => {
    const client = await lightPyre();
    if (full) fill(client);
    await stopCalledOff(t, client);
    assert.equal(client.player.getPacketSender().getVarbit(VARBIT_PYRE), 0);
    await ticks(20);
    assert.deepEqual([gained(client, client.xp), rewards(client).length, onFloor(client)], [BURNT, full ? 0 : 1, full ? 1 : 0]);
    assert.equal(client.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(pyreAt(PYRE), undefined);
    const next = await lightPyre();
    await until(() => !pyreAt(PYRE), "the next one burns as ever");
    assert.deepEqual([gained(next, next.xp), onFloor(next)], [BURNT, 1]);
  });
}

test("a lit pyre: a stop called off and then another pay once", async (t) => {
  const client = await lightPyre();
  fill(client);
  await stopCalledOff(t, client);
  const back = await stopAndLogIn(client); // no tick in between
  assert.deepEqual([gained(back, client.xp), rewards(back).length, onFloor(back)], [BURNT, 0, 1]);
});

test("a lit pyre: a dying burner, and one who clicked logout on the tick of the stop, are paid once", async () => {
  const dying = await readyPyre(), leaving = await readyPyre(OTHER_PYRE);
  await light(dying, PYRE);
  await light(leaving, OTHER_PYRE);
  await kill(dying);
  assert.deepEqual([pyreAt(PYRE)?.burning, pyreAt(OTHER_PYRE)?.burning], [true, true], "still burning");
  await leaving.connection.dispatch([{ type: "logout" }]);
  const backs = await stopAndLogIn(dying, leaving);
  cremated(backs[0], dying.xp);
  cremated(backs[1], leaving.xp);
});

for (const [what, end] of Object.entries({
  "a burn left alone": async (client) => until(() => onFloor(client), "the reward"),
  "a stop called off before the fire": async (client, t) => stopCalledOff(t, client),
  "a stop called off after the fire": async (client, t) => {
    await until(() => xp(client)[0] > client.xp[0], "the fire has taken");
    await stopCalledOff(t, client);
  },
  "a logout": async (client) => {
    await client.connection.dispatch([{ type: "logout" }]);
    await until(() => !client.player.isRegistered(), "gone");
  },
})) {
  test(`a lit pyre: ${what} puts the remains and their reward into the loot tracker once`, async (t) => {
    const client = await readyPyre();
    const sent = t.mock.method(client.player.getPacketSender(), "sendClientScript");
    await light(client, PYRE);
    await end(client, t);
    await ticks(10);
    const [reward] = [...rewards(client), ...World.getItems().filter((item) => item.getOwner() === client.name).map((item) => item.getItem())];
    const tracked = sent.mock.calls.map((call) => call.arguments).filter(([script]) => script === 7195 || script === 7196);
    assert.deepEqual(tracked, [[7195, REMAINS, 1, 3, -1], [7196, REMAINS, 1, reward.getId(), reward.getAmount()]]);
  });
}

test("an unlit pyre: a stop pays nothing, and one called off lets the burner light it", async (t) => {
  const client = await readyPyre();
  await stopCalledOff(t, client);
  assert.deepEqual([gained(client, client.xp), rewards(client).length], [[0, 0], 0]);
  await light(client, PYRE);
  await until(() => !pyreAt(PYRE), "it burns as ever");
  assert.deepEqual([gained(client, client.xp), onFloor(client)], [BURNT, 1]);
});

// ---------------------------------------------------------------------------------------------- Giants' Foundry

const { VARBIT, ITEM, INTERFACE } = Foundry;
const hud = ({ player }) => player.getPacketSender().getOpenSubInterfaces().some((mount) => mount.groupId === INTERFACE.HUD);
const preform = (client) => [Boolean(Foundry.wornPreform(client.player)), Foundry.get(client.player, VARBIT.PREFORM_STORED), hud(client)];

async function takePreform() {
  const client = await enter({ at: [3369, 11500, 0], quests: { sleeping_giants: 13 } });
  for (const [varbit, value] of [[VARBIT.PREFORM_DIFFICULTY, 60], [VARBIT.PREFORM_QUALITY, 60], [VARBIT.TEMPERATURE, 900], [VARBIT.PREFORM_STORED, 1]]) Foundry.set(client.player, varbit, value);
  await clickLoc(client, { id: 44778, x: 3369, y: 11501 }, "Take-preform");
  await until(() => Foundry.wornPreform(client.player), "in hand");
  assert.deepEqual(preform(client), [true, 0, true]);
  return client;
}

test("a preform in hand: after a stop it is in the storage, as after a logout, and the client is told", async () => {
  const client = await takePreform();
  const heat = Foundry.get(client.player, VARBIT.TEMPERATURE);
  const back = await stopAndLogIn(client);
  assert.deepEqual(preform(back), [false, 1, false]);
  assert.equal(Foundry.get(back.player, VARBIT.TEMPERATURE), heat);
  assert.equal(count(back, ITEM.PREFORM), 0);
});

test("a preform in hand: a stop called off leaves it there", async (t) => {
  const client = await takePreform();
  await stopCalledOff(t, client);
  await ticks(3);
  assert.deepEqual(preform(client), [true, 0, true]);
});

// ---------------------------------------------------------------------------------------------- flatpacks

const conXp = ({ player }) => player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
const OAK_CHAIR = { category: 0, row: 4, planks: 2, xp: 120 }; // the workbench's armchairs, its fourth
const flatpacks = (client) => count(client, I.OAK_CHAIR_2);
const clickWidget = (client, message) => client.connection.dispatch([{ groupId: message.widgetId >>> 16, childId: message.widgetId & 0xffff, buttonNum: 1, itemId: -1, ...message }]);

/** At the workbench at home, with chairs picked: planks used and experience given, the flatpacks still to come. */
async function makeChairs(amount = 1) {
  const client = await enter({ at: [2953, 3222, 0], items: { [I.OAK_PLANK]: OAK_CHAIR.planks * amount, [I.HAMMER]: 1, [I.SAW]: 1 } });
  const { player } = client;
  maxHouse({ player });
  await ticks(2);
  const bench = House.houseFor(player).furnitureObjects.find((object) => object.getDefinition().getName() === "Workbench");
  client.xp = conXp(client);
  for (let left = amount - 1; left >= 0; left--) {
    await clickLoc(client, { id: bench.getId(), x: bench.getLocation().getX(), y: bench.getLocation().getY() }, "Work-at");
    await until(() => player.getInterfaceId() === 397, "the bench is open", 40);
    await clickWidget(client, { type: "widget_action", widgetId: (397 << 16) | 2, slot: OAK_CHAIR.category * 3 });
    await clickWidget(client, { type: "dialogue_continue", widgetId: (458 << 16) | 2, childIndex: OAK_CHAIR.row });
    await until(() => count(client, I.OAK_PLANK) === OAK_CHAIR.planks * left, "the planks are used");
  }
  assert.deepEqual([flatpacks(client), conXp(client) - client.xp], [0, OAK_CHAIR.xp * amount]);
  return client;
}

test("two flatpacks being made: a stop gives both", async () => {
  const client = await makeChairs(2);
  const back = await stopAndLogIn(client);
  assert.deepEqual([flatpacks(back), count(back, I.OAK_PLANK), conXp(back) - client.xp], [2, 0, OAK_CHAIR.xp * 2]);
});

test("a flatpack being made: with a full pack it lies at its maker's feet at the next login", async () => {
  const client = await makeChairs();
  fill(client);
  const back = await stopAndLogIn(client);
  assert.deepEqual([flatpacks(back), onFloor(back, I.OAK_CHAIR_2), onFloor(back)], [0, 1, 1]);
});

test("a flatpack being made: every save has the one, and a stop called off leaves it coming once", async (t) => {
  const client = await makeChairs();
  assert.equal(savedAmount(client, I.OAK_CHAIR_2), 1);
  await stopCalledOff(t, client);
  assert.equal(flatpacks(client), 0);
  await ticks(10);
  assert.deepEqual([flatpacks(client), savedAmount(client, I.OAK_CHAIR_2), onFloor(client)], [1, 1, 0]);
});

// ---------------------------------------------------------------------------------------------- a boat part

const OAK_HULL = { xp: 238, args: [0xa0, 0x81, 0x01, 0] }; // Build's argument is the hull's row, 8272, as a zigzag varint
const hull = ({ player }) => player.getSailing().boats[0].parts.hull;

/** In the shipyard with an oak hull picked: the materials used and the hull on, the experience still to come. */
async function swapHull() {
  const client = await enter({ at: [3058, 2980, 0], items: { [I.OAK_HULL_PARTS]: 10, [I.IRON_NAILS]: 300, [I.SWAMP_TAR]: 20 } });
  const { player } = client;
  core.Sailing.giveBoat(player, "skiff", "the_pandemonium");
  beginVisit(player, core.Sailing.getDock("the_pandemonium"), 0);
  await ticks(6);
  await clickLoc(client, { id: core.CacheDefinitions.getLocId("sailing_shipyard_schematics"), x: 2082, y: 2724 }, "Modify");
  await until(() => player.getInterfaceId() === 939, "the schematics are open");
  client.xp = conXp(client);
  await client.connection.dispatch([{ type: "local_trigger", widgetId: (939 << 16) | 17, childIndex: 0, itemId: -1, opcodeParam: 0, argsData: OAK_HULL.args }]);
  await until(() => hull(client) === 1, "the hull is on");
  assert.deepEqual([count(client, I.IRON_NAILS), conXp(client)], [0, client.xp]);
  return client;
}

test("a boat part being fitted: a stop gives its experience", async () => {
  const client = await swapHull();
  const back = await stopAndLogIn(client);
  assert.deepEqual([hull(back), conXp(back) - client.xp], [1, OAK_HULL.xp]);
});

for (const [what, then] of [
  ["the fitting going on", () => ticks(10)],
  ["a logout on the tick of the next stop", (client) => client.connection.dispatch([{ type: "logout" }])],
]) {
  test(`a boat part being fitted: a stop called off and ${what} give its experience once`, async (t) => {
    const client = await swapHull();
    await stopCalledOff(t, client);
    await then(client);
    assert.equal(conXp(client) - client.xp, OAK_HULL.xp);
    assert.equal(conXp(await stopAndLogIn(client)) - client.xp, OAK_HULL.xp);
  });
}

// ---------------------------------------------------------------------------------------------- TzHaar-Ket-Rak's Challenges

const TOKKUL = [80, 190]; // for one Jad and for two
const tokkul = (client) => count(client, I.TOKKUL);
const wins = ({ player }) => player.getAttribute("tzhaar-ket-rak:challenge-1-completions") ?? 0;
/** By the entrance of the Inferno, whose arena the challenges use: where a login puts anyone it finds in there. */
const outside = ({ player }) => player.getLocation().getDistance(new core.Location(2495, 5113)) <= 3;

/** In a challenge with `kills` of its Jads down; with all of them it is won, and the player still in the arena. */
async function fightJads(number, kills) {
  const client = await enter({ at: [2544, 5111, 0] });
  for (let i = 1; i < number; i++) client.player.setAttribute(`tzhaar-ket-rak:challenge-${i}-completions`, 1);
  client.player.setAttribute("inferno:completions", 1); // the third challenge and up
  const challenge = Challenge.start(client.player, number);
  await until(() => challenge.jads.length > 0, "the Jads are in", 30);
  for (const { npc } of challenge.jads.slice(0, kills)) npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.getHitpoints(), core.HitMask.RED)]);
  await until(() => challenge.kills === kills, "down");
  assert.deepEqual([Challenge.challengeOf(client.player), tokkul(client)], [challenge, 0]);
  return client;
}

test("a won TzHaar-Ket-Rak challenge: a stop pays its TokKul", async () => {
  const back = await stopAndLogIn(await fightJads(1, 1));
  assert.deepEqual([wins(back), tokkul(back), outside(back)], [1, TOKKUL[0], true]);
});

const SPEED_TASK = "TzHaar-Ket-Rak's Speed-Trialist"; // the first challenge in less than 45 seconds
const hasSpeedTask = ({ player }) => { const query = { player, task: SPEED_TASK }; PM.emitCustomEvent("combat-achievements:has-task", query); return query.done === true; };
/** What is told of this player's win from here on: the Combat Achievement, and the event a league's tasks count. */
function toldOf({ player }) {
  const told = [];
  const api = PM.createApi(`KetRakTold${next}`);
  api.onCustomEvent("combat-achievements:complete", (event) => { if (event.player === player) told.push(event.task); });
  api.onCustomEvent("tzhaar-ket-rak:challenge-completed", (event) => { if (event.player === player) told.push(event.number); });
  return told;
}

for (const [what, after, before] of [
  ["on the tick of the last Jad's death", 0], ["2 ticks after it", 2], ["4 ticks after it, the tick before the lines", 4], ["with the lines", 5],
  ["on the tick of a logout click", 2, (client) => client.connection.dispatch([{ type: "logout" }])],
  ["on the tick the connection is lost", 2, ({ player }) => player.getSession().getChannel().close()],
  ["with the player dying", 0, kill],
]) {
  test(`a won TzHaar-Ket-Rak challenge: a stop ${what} saves its tasks, told once`, async () => {
    const client = await fightJads(1, 1), told = toldOf(client);
    assert.equal(hasSpeedTask(client), false);
    await ticks(after);
    await before?.(client);
    const back = await stopAndLogIn(client);
    assert.deepEqual([wins(back), hasSpeedTask(back), told], [1, true, [SPEED_TASK, 1]]);
  });
}

test("a won TzHaar-Ket-Rak challenge: a stop called off before the lines tells its tasks once, and the lines still come", async (t) => {
  const client = await fightJads(1, 1), told = toldOf(client), lines = [];
  const send = client.player.sendMessage.bind(client.player);
  t.mock.method(client.player, "sendMessage", (text, ...rest) => { lines.push(text); return send(text, ...rest); });
  await ticks(2);
  await stopCalledOff(t, client);
  assert.deepEqual(told, [SPEED_TASK, 1]);
  await until(() => !Challenge.challengeOf(client.player), "back outside");
  assert.deepEqual([told, lines.filter((line) => /completion count/.test(line)).length], [[SPEED_TASK, 1], 1]);
});

test("a TzHaar-Ket-Rak challenge with a Jad left: a stop tells no win", async () => {
  const client = await fightJads(2, 1), told = toldOf(client);
  await stopAndLogIn(client);
  assert.deepEqual(told, []);
});

for (const [what, number, kills] of [["one of two Jads down", 2, 1], ["two of the Infinite Challenge's Jads down", 7, 2]]) {
  test(`a TzHaar-Ket-Rak challenge with ${what}: a stop pays for them, as a logout does`, async () => {
    const stopped = await fightJads(number, kills);
    assert.equal(tokkul(await stopAndLogIn(stopped)), TOKKUL[kills - 1]);
  });
}

test("a TzHaar-Ket-Rak challenge with no Jad down: a stop pays nothing", async () => {
  assert.equal(tokkul(await stopAndLogIn(await fightJads(1, 0))), 0);
});

for (const [what, prepare, stack] of [["with a full pack", fill, 0], ["on a full stack", ({ player }) => player.getInventory().adds(I.TOKKUL, 2147483647), 2147483647]]) {
  test(`a won TzHaar-Ket-Rak challenge: ${what} its TokKul lies at the player's feet at the next login`, async () => {
    const client = await fightJads(1, 1);
    prepare(client);
    const back = await stopAndLogIn(client);
    const [pile, ...others] = World.getItems().filter((item) => item.getOwner() === back.name);
    assert.deepEqual([tokkul(back), pile?.getItem().getId(), pile?.getItem().getAmount(), others.length], [stack, I.TOKKUL, TOKKUL[0], 0]);
    assert.deepEqual([pile.getPosition().toString(), outside(back)], [back.player.getLocation().toString(), true]);
  });
}

for (const [way, end] of [
  ["staying to the end", async (client) => { await until(() => !Challenge.challengeOf(client.player), "back outside"); await ticks(4); return client; }],
  ["a stop outside, before it comes,", async (client) => { await until(() => !Challenge.challengeOf(client.player), "back outside"); return stopAndLogIn(client); }],
  ["a logout", async ({ name, player }) => { await leave(player); await saves().flush(); return connect(name, saves().load(name)); }],
  ["a stop", stopAndLogIn],
]) {
  test(`a won TzHaar-Ket-Rak challenge: with room for 50 more on the stack, ${way} pays all of its TokKul, the rest on the floor`, async () => {
    const winner = await fightJads(1, 1);
    winner.player.getInventory().adds(I.TOKKUL, 2147483597);
    const client = await end(winner);
    const piles = World.getItems().filter((item) => item.getOwner() === client.name).map((item) => [item.getItem().getId(), item.getItem().getAmount(), item.getPosition().toString()]);
    assert.deepEqual([tokkul(client), piles], [2147483647, [[I.TOKKUL, 30, client.player.getLocation().toString()]]]);
    assert.equal(Challenge.challengeOf(client.player) ?? null, null);
  });
}

for (const [what, before] of [["", async () => {}], [" with the player dying", kill]]) {
  test(`a won TzHaar-Ket-Rak challenge${what}: every save has its TokKul, and a stop called off pays it once`, async (t) => {
    const client = await fightJads(1, 1);
    await before(client);
    assert.equal(savedAmount(client, I.TOKKUL), TOKKUL[0]);
    await stopCalledOff(t, client);
    assert.equal(tokkul(client), 0);
    await until(() => !Challenge.challengeOf(client.player), "back outside");
    await ticks(5);
    assert.deepEqual([wins(client), tokkul(client), savedAmount(client, I.TOKKUL), onFloor(client)], [1, TOKKUL[0], TOKKUL[0], 0]);
  });
}

test("a TzHaar-Ket-Rak challenge with one of two Jads down: a stop called off lets the player fight on for the full TokKul", async (t) => {
  const client = await fightJads(2, 1);
  await stopCalledOff(t, client);
  const challenge = Challenge.challengeOf(client.player);
  challenge.jads[0].npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(challenge.jads[0].npc.getHitpoints(), core.HitMask.RED)]);
  await until(() => !Challenge.challengeOf(client.player), "won and back outside");
  await ticks(4);
  assert.deepEqual([tokkul(client), savedAmount(client, I.TOKKUL)], [TOKKUL[1], TOKKUL[1]]);
});

const lms = unit => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
const lmsButton = (groupId, childId, slot = -1) => ({
  type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot,
});
async function reply(client, ...packets) {
  await client.connection.dispatch(packets);
  client.connection.processTurnPackets();
}

test("LMS coffer: the refusal owns only its Continue, including after a gameframe redraw", async () => {
  const client = await enter({ at: [3142, 3638, 0], items: { [I.COINS]: 1472 } });
  const { player, connection } = client, sender = player.getPacketSender();
  const group = () => sender.getChatboxGroupId();
  const coffer = lms("Coffer"), profile = lms("Profile");
  coffer.use({ player });
  assert.equal(group(), 193);
  await reply(client, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: -1 });
  assert.equal(group(), 219);
  await reply(client, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
  await reply(client, { type: "dialogue_amount", amount: 500 });
  assert.equal(group(), 229);
  const next = lmsButton(229, 4), tab = lmsButton(161, 62);
  const mount = () => sender.getSubInterfaceAt((162 << 16) | 568);
  const old = mount();
  await connection.dispatch([next]);
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player });
  assert.notEqual(mount(), old);
  connection.processTurnPackets();
  assert.equal(group(), 229);
  for (const packet of [tab, lmsButton(239, 15), { ...next, widgetId: tab.widgetId },
    { ...tab, widgetId: next.widgetId }, { ...next, slot: 2 }, { ...next, childId: 3 }]) {
    await reply(client, packet);
    assert.equal(group(), 229);
  }
  await reply(client, next);
  assert.equal(group(), 219);
  await reply(client, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
  await reply(client, { type: "dialogue_amount", amount: 2000 });
  assert.equal(count(client, I.COINS), 472);
  assert.equal(profile.coffer(player), 1000);
  coffer.withdraw(player);
  await connection.dispatch([{ type: "dialogue_amount", amount: 1000 }]);
  coffer.withdraw(player);
  const latest = player.getEnteredAmountAction();
  connection.processTurnPackets();
  assert.equal(player.getEnteredAmountAction(), latest);
  sender.sendInterface(12);
  await reply(client, { type: "dialogue_amount", amount: 1000 });
  assert.equal(player.getInterfaceId(), 12);
  assert.equal(profile.coffer(player), 1000);
  assert.equal(count(client, I.COINS), 472);
});

test("Justine: only this visit can open the shop, select a set and pay for it", async () => {
  const client = await enter({ at: [3142, 3638, 0] });
  const { player, connection } = client, sender = player.getPacketSender();
  const rewards = lms("Rewards"), common = lms("Common");
  const trade = () => rewards.canShop({ player, shopId: rewards.SHOP_ID, allow: true });
  trade();
  const next = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
  await connection.dispatch([next]);
  trade();
  connection.processTurnPackets();
  assert.equal(sender.getChatboxGroupId(), 231);
  await reply(client, next);
  assert.ok(sender.isSubInterfaceOpen(645));
  player.setAttribute(common.ATTRIBUTES.wins, 1);
  player.setAttribute(common.POINTS_ATTRIBUTE, 10);
  const slot = common.data.shop.stock.findIndex(row => row?.[0] === "rune_arrow");
  const select = lmsButton(645, 6, slot);
  await connection.dispatch([select]);
  trade();
  connection.processTurnPackets();
  assert.ok(!player.getEnteredAmountAction());
  await reply(client, select);
  assert.ok(player.getEnteredAmountAction());
  await connection.dispatch([{ type: "dialogue_amount", amount: 1 }]);
  sender.sendInterface(12);
  connection.processTurnPackets();
  assert.equal(player.getInterfaceId(), 12);
  assert.equal(common.points(player), 10);
  sender.sendInterfaceRemoval();
  trade();
  await reply(client, select);
  await reply(client, { type: "dialogue_amount", amount: 1 });
  assert.equal(common.points(player), 7);
  assert.equal(count(client, common.objId("rune_arrow")), 300);
  assert.equal(onFloor(client), 0);
});

test("LMS: cancelled shutdown saves the player's coins once and leaves the waiting stash live", async (t) => {
  const client = await enter({ at: [3141, 3637, 1], items: { [I.COINS]: 1234 } });
  const { player, name } = client, stash = lms("Stash");
  lms("Profile").finishTutorial(player);
  await client.connection.dispatch([{ type: "object_option", id: lms("Common").locId("br_casual_entrance"), x: 3141, y: 3638, clickType: 1 }]);
  await until(() => stash.stashed(player)?.waiting, "the barrier stored the original stack");
  const held = stash.stashed(player);
  player.getInventory().adds(I.COINS, 99);
  const reasons = [], log = t.mock.method(console, "error", () => {});
  try {
    await Server.gracefulShutdown("test", "exit", {
      afterPersist() { throw new Error("cancel LMS stop"); },
      onCancelled(reason) { reasons.push(reason); },
    });
  } finally {
    log.mock.restore();
  }
  assert.match(reasons.join(), /cancel LMS stop/);
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(stash.stashed(player), held);
  assert.equal(count(client, I.COINS), 99);
  const save = saves().load(name);
  assert.equal(save.getInventory().find(item => item.getId() === I.COINS).getAmount(), 1333);
  assert.ok(!save.attributes?.[lms("Common").ATTRIBUTES.stash]);
  stash.giveBack(player);
  stash.giveBack(player);
  assert.equal(count(client, I.COINS), 1333);
  assert.equal(onFloor(client), 0);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("LMS loadout replies cannot cross chest visits or edit through the bank", async () => {
  const client = await enter({ at: [3142, 3638, 0] });
  const { player, connection } = client;
  const profile = lms("Profile"), loadouts = lms("Loadouts");
  profile.finishTutorial(player);
  const spellbook = () => profile.loadout(player, 0).spellbook;
  const initial = spellbook(), choice = initial === 0 ? 1 : 0;
  const uid = lms("Common").component("br_loadout:aspellbook_menu");
  const select = lmsButton(uid >>> 16, uid & 0xffff, choice + 1);
  loadouts.open({ player });
  await connection.dispatch([select]);
  loadouts.open({ player });
  connection.processTurnPackets();
  assert.equal(spellbook(), initial);
  await reply(client, { ...select, childId: 0 }, { ...select, slot: 99 });
  assert.equal(spellbook(), initial);
  await reply(client, select);
  assert.equal(spellbook(), choice);
  player.getPacketSender().sendInterface(12);
  await reply(client, { ...select, slot: initial + 1 });
  assert.equal(player.getInterfaceId(), 12);
  assert.equal(spellbook(), choice);
});

test("Lisa's player and NPC lines reject a stale reply and leave a replacement bank alone", async () => {
  const client = await enter({ at: [3142, 3638, 0] });
  const { player, connection } = client, sender = player.getPacketSender();
  let answers = 0;
  const start = () => lms("Lobby").talk(player, [["player", "Arena?"], ["Lisa", "Indeed."]], { done: () => answers++ });
  start();
  await connection.dispatch([lmsButton(217, 5)]);
  start();
  connection.processTurnPackets();
  assert.equal(sender.getChatboxGroupId(), 217);
  await reply(client, { type: "dialogue_continue", widgetId: 217 << 16, childIndex: -1 });
  assert.equal(sender.getChatboxGroupId(), 231);
  await connection.dispatch([lmsButton(231, 5)]);
  sender.sendInterface(12);
  connection.processTurnPackets();
  assert.equal(player.getInterfaceId(), 12);
  assert.equal(answers, 0);
});
