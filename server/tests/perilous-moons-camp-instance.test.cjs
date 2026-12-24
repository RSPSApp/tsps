// Run after `yarn build`: node --test tests/perilous-moons-camp-instance.test.cjs
//
// Perilous Moons' camp phase (#5196, #5161) against rsprox recording 1693 (rev 226). Real Player,
// PlayerSession and ClientConnection, the real plugins and map, object_option packets; each tick
// runs in World.process order. No client ran.
// - Stages 8-14: entering a cavern rebuilds it as the player's own copy (rebuild_region); the
//   antechamber copy has pmoon_camp_supplies_1..3 while a camp is left; an unbuilt camp is the
//   camp spot and the unbuilt range, with the copied map's stools, crate and barrel gone.
// - Build: the spot goes on the click tick, the camp's locs come two ticks on, the tea, varbit,
//   supplies and run energy on the sixth; the last camp sets stage 12 on that tick.
// - From stage 15 the real map; a logout in a copy comes back to it at login.
// - Gathering (#6552): the crates' kits, the grubby sapling and the infused talismans' Locate pulls
//   work through the MoonsOfPeril plugin and the quest from the camps on (rec 1693 ticks 1840-2113).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const OP = { LOC_ADD_CHANGE: 134, LOC_DEL: 135, REBUILD_REGION: 140 };
const SUPPLIES = 28968; // pmoon_camp_supplies (item)
const RAW_BREAM = 29216; // bream_fish_raw: a Neypotzli resource that fizzles outside it
const CAMPS_ATTRIBUTE = "perilous-moons:camps";
const O = { TELEBOX: 51375, TELEBOX_3X3: 51377, DIAGONAL: 51376, CAMP_SPOT: 50858, RANGE_NOT_BUILT: 53007, RANGE: 51362, STOOL: 42092, CRATE: 51371, BARREL: 52425, BARRIER: 51364 };
const ITEMS = { KNIFE: 946, ROPE: 954, BIG_NET: 305, INSECT_NET: 10010, PESTLE: 233, VIAL: 227, GRUB: 29078, INFUSED_WATER: 28966, INFUSED_EARTH: 28967, ESSENCE: 29087 };
const SAPLING = 51365;
const TEA = "You drink some tea from the newly built camp and find yourself feeling energised!";
let core;
let next = 5196;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[1439, 9600], [1440, 9630], [1350, 9580], [1374, 9710], [1510, 9693]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("pmoon" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { t, player, connection, packets: [], messages: [], tick: 0 };
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame) => {
    f.packets.push({ tick: f.tick, op: frame[0] });
    return send(frame);
  });
  const message = player.sendMessage;
  t.mock.method(player, "sendMessage", function (text) {
    f.messages.push({ tick: f.tick, text: String(text) });
    return message.apply(this, arguments);
  });
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

function tick(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "perilous_moons");
const copyOf = (f) => (f.player.getPrivateArea() instanceof core.TemplatedInstanceArea ? f.player.getPrivateArea() : null);
const xyz = (l) => [l.getX(), l.getY(), l.getZ()];
/** Where the player stands, in the copied cavern's own tiles when in a copy. */
const source = (f) => xyz(copyOf(f) ? copyOf(f).toSource(f.player.getLocation()) : f.player.getLocation());
const objectAt = (area, id, [x, y, z]) => area.getObjects().find((o) => o.getId() === id && o.getLocation().equals(area.sourceTile(x, y, z))) ?? null;

/** Stands the player on `stand` (source tiles) and clicks loc `id` at `at` (source tiles). */
async function click(f, id, at, stand, settle = 6, clickType = 1) {
  const area = copyOf(f);
  const tile = (x, y, z) => (area ? area.sourceTile(x, y, z) : new core.Location(x, y, z));
  f.player.moveTo(tile(...stand));
  ticks(f, 2);
  const target = tile(...at);
  f.clickTick = f.tick;
  await f.connection.dispatch([{ type: "object_option", id, x: target.getX(), y: target.getY(), clickType }]);
  ticks(f, settle);
}

async function prisonCopy(t, camps) {
  const f = actor(t, [1422, 9614, 1]);
  ticks(f, 2);
  quest().setStage(f.player, 10);
  f.player.setAttribute(CAMPS_ATTRIBUTE, camps);
  f.player.getInventory().add(new core.Item(SUPPLIES, 1), true);
  await click(f, O.DIAGONAL, [1421, 9613, 1], [1422, 9614, 1]);
  return f;
}

test("entering Neypotzli at stage 7 sets 8 and builds the antechamber's copy with its building supplies", async (t) => {
  const f = actor(t, [1439, 9602, 1]);
  ticks(f, 2);
  quest().setStage(f.player, 7);
  const before = f.packets.length;
  await click(f, O.TELEBOX, [1439, 9600, 1], [1439, 9602, 1]);
  assert.equal(quest().getStage(f.player), 8);
  const area = copyOf(f);
  assert.ok(area, "the player is in a templated copy");
  assert.deepEqual(source(f), [1440, 9615, 1], "on the captured landing, in the copy");
  assert.ok(f.packets.slice(before).some((p) => p.op === OP.REBUILD_REGION), "rebuild_region, as live");
  for (const [id, x, y] of [[50855, 1435, 9636], [50856, 1436, 9636], [50857, 1436, 9637]]) {
    assert.ok(objectAt(area, id, [x, y, 1]), `pmoon_camp_supplies ${id} at ${x},${y}`);
  }
  const npcs = [...core.World.getNpcs()].filter((n) => n && n.getPrivateArea?.() === area).map((n) => n.getId());
  assert.ok(npcs.includes(core.NpcIdentifiers.ATTALA), "Attala in the copy");
  assert.ok(npcs.includes(core.NpcIdentifiers.JESSAMINE), "the map's Jessamine copied in");
  assert.equal(npcs.includes(12770), false, "rec 1693's antechamber copy had no sunlight moths");
});

test("too full a bag at the building supplies: the line says how many free spaces they take", async (t) => {
  const f = actor(t, [1439, 9602, 1]);
  ticks(f, 2);
  quest().setStage(f.player, 10);
  await click(f, O.TELEBOX, [1439, 9600, 1], [1439, 9602, 1]);
  const refusal = async () => {
    const from = f.messages.length;
    await click(f, 50855, [1435, 9636, 1], [1436, 9635, 1], 8);
    return f.messages.slice(from).map((m) => m.text).filter((text) => /free space/.test(text));
  };
  const NO_ROOM = "You don't have enough room to take everything you need from the crates.";
  const LOBSTER = 379, HAMMER = 2347, SAW = 8794;
  f.player.getInventory().add(new core.Item(LOBSTER, 28), true);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  assert.deepEqual(await refusal(), [`${NO_ROOM} You need five free spaces.`], "three supplies, a hammer and a saw");
  f.player.getInventory().delete(LOBSTER, 4);
  assert.equal(f.player.getInventory().getFreeSlots(), 4);
  assert.deepEqual(await refusal(), [`${NO_ROOM} You need five free spaces.`], "all they take, not the one that is missing");
  f.player.getInventory().add(new core.Item(LOBSTER, 4), true);
  f.player.getInventory().delete(LOBSTER, 2);
  f.player.getInventory().add(new core.Item(HAMMER, 1), true);
  f.player.getInventory().add(new core.Item(SAW, 1), true);
  f.player.setAttribute(CAMPS_ATTRIBUTE, 1);
  assert.deepEqual(await refusal(), [`${NO_ROOM} You need two free spaces.`], "one camp built, both tools held");
});

test("an unbuilt camp is the spot and the unbuilt range, with the copied map's camp locs gone", async (t) => {
  const f = await prisonCopy(t, 0);
  const area = copyOf(f);
  assert.ok(area);
  assert.deepEqual(source(f), [1388, 9575, 0], "the prison tunnel's captured landing");
  assert.ok(objectAt(area, O.CAMP_SPOT, [1348, 9580, 0]), "camp spot (50858)");
  assert.ok(objectAt(area, O.RANGE_NOT_BUILT, [1349, 9580, 0]), "unbuilt range (53007)");
  for (const [x, y] of [[1351, 9581], [1348, 9582], [1348, 9581]]) {
    const tile = area.sourceTile(x, y, 0);
    assert.ok(core.World.getRemovedObjects().some((o) => o.getPrivateArea() === area && o.getLocation().equals(tile)),
      `the map's loc at ${x},${y} is removed`);
    assert.equal(area.getObjects().some((o) => o.getLocation().equals(tile)), false);
  }
  // npc-spawns.json has 14 sulphur nagua (13033) in the prison; rec 1693's copy had them too.
  const naguas = [...core.World.getNpcs()].filter((n) => n && n.getPrivateArea?.() === area && n.getId() === 13033);
  assert.equal(naguas.length, 14, "the cavern's own NPCs are copied in");
});

test("Build follows rec 1693 tick by tick, and the third camp sets stage 12", async (t) => {
  const f = await prisonCopy(t, 2 | 4);
  const area = copyOf(f);
  f.player.setRunEnergy(10);
  // Rec 1693 built it from (1351, 9581): the stool's tile, walkable while the camp isn't built.
  f.player.moveTo(area.sourceTile(1351, 9581, 0));
  ticks(f, 2);
  const spot = area.sourceTile(1348, 9580, 0);
  await f.connection.dispatch([{ type: "object_option", id: O.CAMP_SPOT, x: spot.getX(), y: spot.getY(), clickType: 1 }]);
  let built = null;
  for (let i = 0; i < 8 && built === null; i++) {
    tick(f);
    if (!objectAt(area, O.CAMP_SPOT, [1348, 9580, 0])) built = f.tick;
  }
  assert.ok(built !== null, "the camp spot goes");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "not yet held on the click tick");
  tick(f); // +1
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "held from the minimap's tick");
  assert.equal(objectAt(area, O.RANGE, [1349, 9580, 0]), null);
  tick(f); // +2
  assert.deepEqual(source(f), [1350, 9582, 0], "rec 1693 tick 1346: moved off the stool's tile as the camp appears");
  for (const [id, x, y, face] of [[O.BARRIER, 1350, 9579, 1], [O.RANGE, 1349, 9580, 0], [O.STOOL, 1348, 9580, 3],
    [O.STOOL, 1351, 9581, 3], [O.CRATE, 1348, 9582, 0], [O.BARREL, 1348, 9581, 2]]) {
    const object = objectAt(area, id, [x, y, 0]);
    assert.ok(object, `${id} at ${x},${y}`);
    assert.equal(object.getFace(), face, `${id} at ${x},${y} faces ${face}`);
  }
  assert.equal(objectAt(area, O.RANGE_NOT_BUILT, [1349, 9580, 0]), null, "the unbuilt range swapped for the range");
  ticks(f, 3); // +5
  assert.equal(f.messages.some((m) => m.text === TEA), false, "no tea before the sixth tick");
  assert.equal(f.player.getInventory().getAmount(SUPPLIES), 1);
  tick(f); // +6
  assert.deepEqual(f.messages.filter((m) => m.text === TEA).map((m) => m.tick), [built + 6]);
  assert.equal(f.player.getInventory().getAmount(SUPPLIES), 0);
  assert.equal(f.player.getAttribute(CAMPS_ATTRIBUTE), 7);
  assert.equal(quest().getStage(f.player), 12);
  assert.equal(f.player.getRunEnergy(), 100);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a built camp's copy keeps the map's camp", async (t) => {
  const f = await prisonCopy(t, 1);
  const area = copyOf(f);
  assert.equal(objectAt(area, O.CAMP_SPOT, [1348, 9580, 0]), null);
  assert.equal(objectAt(area, O.RANGE_NOT_BUILT, [1349, 9580, 0]), null);
  assert.equal(core.World.getRemovedObjects().some((o) => o.getPrivateArea() === area), false);
});

test("Neypotzli's resources keep in a copy of it", async (t) => {
  const f = actor(t, [1422, 9614, 1]);
  ticks(f, 2);
  quest().setStage(f.player, 10);
  f.player.getInventory().add(new core.Item(SUPPLIES, 1), true);
  f.player.getInventory().add(new core.Item(RAW_BREAM, 1), true);
  await click(f, O.DIAGONAL, [1421, 9613, 1], [1422, 9614, 1]);
  assert.ok(copyOf(f));
  ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(RAW_BREAM), 1);
});

test("from stage 15 the real map: the way out leaves the copy, and the way back in copies nothing", async (t) => {
  const f = actor(t, [1439, 9602, 1]);
  ticks(f, 2);
  quest().setStage(f.player, 7);
  await click(f, O.TELEBOX, [1439, 9600, 1], [1439, 9602, 1]);
  assert.ok(copyOf(f));
  ticks(f, 10); // the entry's camera pull holds the player
  quest().setStage(f.player, 15);
  await click(f, O.TELEBOX_3X3, [1439, 9612, 1], [1440, 9615, 1]);
  // Booleans: a failing assert on the area would print the whole copy.
  assert.equal(copyOf(f) === null, true, "Cam Torum is the real map");
  assert.deepEqual(source(f), [1439, 9599, 1]);
  ticks(f, 2);
  await click(f, O.TELEBOX, [1439, 9600, 1], [1439, 9602, 1]);
  assert.equal(copyOf(f) === null, true, "stage 15: no copy");
  assert.deepEqual(source(f), [1440, 9615, 1]);
});

test("a logout in a copy saves its landing, and the login copies the cavern again", async (t) => {
  const f = await prisonCopy(t, 0);
  const area = copyOf(f);
  f.player.onLogout();
  assert.equal(area.isDestroyed(), true);
  assert.deepEqual(xyz(f.player.getLocation()), [1388, 9575, 0], "saved on the real landing");
  const restored = actor(t, [1388, 9575, 0]);
  quest().setStage(restored.player, 10);
  PM.emitPlayerLogin({ player: restored.player, username: restored.player.getUsername() });
  ticks(restored, 3);
  const again = copyOf(restored);
  assert.ok(again, "back in a copy");
  assert.deepEqual(source(restored), [1388, 9575, 0]);
  assert.ok(objectAt(again, O.CAMP_SPOT, [1348, 9580, 0]));
});

test("a save made inside a copy keeps Neypotzli's resources at login", async (t) => {
  const f = await prisonCopy(t, 0);
  const saved = f.player.getLocation().clone();
  const exit = f.player.getAttribute("perilous-moons:scene-exit");
  assert.deepEqual(exit, [1388, 9575, 0]);
  // A crash: the save holds the copy's tile and the pending exit, and no logout ran.
  const restored = actor(t, [saved.getX(), saved.getY(), saved.getZ()]);
  quest().setStage(restored.player, 10);
  restored.player.setAttribute("perilous-moons:scene-exit", exit);
  restored.player.getInventory().add(new core.Item(RAW_BREAM, 1), true);
  PM.emitPlayerLogin({ player: restored.player, username: restored.player.getUsername() });
  ticks(restored, 3);
  assert.equal(restored.player.getInventory().getAmount(RAW_BREAM), 1, "nothing fizzles");
  assert.ok(copyOf(restored), "back in a copy of the prison");
  assert.deepEqual(source(restored), [1388, 9575, 0]);
});

test("leaving the copy mid-Build closes the Build's fade and builds nothing", async (t) => {
  const f = await prisonCopy(t, 0);
  const area = copyOf(f);
  f.player.moveTo(area.sourceTile(1351, 9581, 0));
  ticks(f, 2);
  const spot = area.sourceTile(1348, 9580, 0);
  await f.connection.dispatch([{ type: "object_option", id: O.CAMP_SPOT, x: spot.getX(), y: spot.getY(), clickType: 1 }]);
  for (let i = 0; i < 8 && objectAt(area, O.CAMP_SPOT, [1348, 9580, 0]); i++) tick(f);
  assert.equal(objectAt(area, O.CAMP_SPOT, [1348, 9580, 0]), null, "Build started");
  const overlay = (161 << 16) | 1;
  assert.ok(f.player.getPacketSender().getSubInterfaceAt(overlay), "faded out");
  f.player.moveTo(new core.Location(3222, 3218, 0)); // a teleport out, as a death's respawn
  ticks(f, 8);
  assert.equal(copyOf(f) === null, true);
  assert.equal(f.player.getPacketSender().getSubInterfaceAt(overlay) == null, true, "the fade is closed");
  assert.equal(f.player.getAttribute(CAMPS_ATTRIBUTE) ?? 0, 0, "no camp counted");
  assert.equal(f.player.getInventory().getAmount(SUPPLIES), 1, "supplies kept");
});

test("the Earthbound copy has its moths and cockatrices but none of the map's wyrmlings", async (t) => {
  const f = actor(t, [1422, 9651, 1]);
  ticks(f, 2);
  quest().setStage(f.player, 10);
  f.player.getInventory().add(new core.Item(SUPPLIES, 1), true);
  await click(f, O.DIAGONAL, [1421, 9650, 1], [1422, 9651, 1]);
  const area = copyOf(f);
  assert.ok(area);
  const ids = [...core.World.getNpcs()].filter((n) => n && n.getPrivateArea?.() === area).map((n) => n.getId());
  assert.equal(ids.includes(13031), false, "rec 1693's Earthbound copy had no wyrmlings");
  assert.ok(ids.includes(13030) && ids.includes(12771), "moonlight cockatrices and moths");
});

/** A real-map player at `stage` standing at `start`, with the Fishing and Hunter levels the gathering needs. */
function gatherer(t, stage, start) {
  const f = actor(t, start);
  ticks(f, 2);
  quest().setStage(f.player, stage);
  f.player.getSkillManager().setMaxLevels(core.Skill.HUNTER, 99, false);
  f.player.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 99, false);
  return f;
}
const CRATE_AT = [1511, 9695, 0];
const CRATE_STAND = [1511, 9693, 0];
const amount = (f, id) => f.player.getInventory().getAmount(id);

test("a stove re-click after the scheduled cook cannot cook again in the same cycle (#7050)", async (t) => {
  const f = gatherer(t, 23, [1349, 9579, 0]);
  f.player.getSkillManager().setMaxLevels(core.Skill.COOKING, 99, false);
  f.player.getSkillManager().setCurrentLevels(core.Skill.COOKING, 99, false);
  t.mock.method(Math, "random", () => 0.99); // One bream per action, not the optional second.
  f.player.getInventory().adds(RAW_BREAM, 10);
  const stove = { type: "object_option", id: O.RANGE, x: 1349, y: 9580, clickType: 1 };
  await f.connection.dispatch([stove]);
  tick(f);
  assert.equal(amount(f, RAW_BREAM), 9, "the first real stove click cooks immediately");
  await f.connection.dispatch([stove]);
  tick(f); // TaskManager cooks first; the queued re-click resolves in the actor turn.
  assert.equal(amount(f, RAW_BREAM), 8, "one cook in this cycle, despite the re-click");
  tick(f);
  assert.equal(amount(f, RAW_BREAM), 7, "the re-click retains automatic cooking next cycle");
});

test("queued stove clicks still perform one action, with the existing bream and lizard extras (#7050)", async (t) => {
  for (const [raw, cooked, perAction, xp] of [
    [core.ItemIdentifiers.RAW_BREAM, core.ItemIdentifiers.COOKED_BREAM, 2, 90],
    [core.ItemIdentifiers.RAW_MOSS_LIZARD, core.ItemIdentifiers.COOKED_MOSS_LIZARD, 3, 60],
  ]) {
    const f = gatherer(t, 23, [1349, 9579, 0]);
    f.player.getSkillManager().setMaxLevels(core.Skill.COOKING, 99, false);
    f.player.getSkillManager().setCurrentLevels(core.Skill.COOKING, 99, false);
    t.mock.method(Math, "random", () => 0); // Successful extra-food rolls; odds remain unchanged.
    f.player.getInventory().adds(raw, 8);
    const before = f.player.getSkillManager().getExperience(core.Skill.COOKING);
    const stove = { type: "object_option", id: O.RANGE, x: 1349, y: 9580, clickType: 1 };
    await f.connection.dispatch([stove, stove, stove]);
    tick(f);
    assert.equal(amount(f, cooked), perAction, "queued clicks produce one action's chance-dependent quantity");
    assert.equal(f.player.getSkillManager().getExperience(core.Skill.COOKING) - before, xp);
    await f.connection.dispatch([{
      type: "item_on_object", widgetId: 149 << 16, objectId: O.RANGE,
      x: 1349, y: 9580, itemId: raw, slot: f.player.getInventory().getSlotForItemId(raw),
    }]);
    tick(f);
    assert.equal(amount(f, cooked), perAction * 2, "scheduled cook plus item-on-stove re-click still commits once");
    assert.equal(f.player.getSkillManager().getExperience(core.Skill.COOKING) - before, xp * 2);
    tick(f);
    assert.equal(amount(f, cooked), perAction * 3, "automatic cooking survives that re-click");
  }
});

test("one use of paste on a vial mixes a potion every 2 ticks until either runs out (#7050, Wiki)", async (t) => {
  const f = gatherer(t, 23, [1349, 9579, 0]);
  f.player.getSkillManager().setMaxLevels(core.Skill.HERBLORE, 99, false);
  f.player.getSkillManager().setCurrentLevels(core.Skill.HERBLORE, 99, false);
  t.mock.method(Math, "random", () => 0.99); // Two doses each.
  const inventory = f.player.getInventory();
  const paste = core.ItemIdentifiers.MOONLIGHT_GRUB_PASTE;
  for (let i = 0; i < 2; i++) inventory.add(new core.Item(paste, 1), true);
  for (let i = 0; i < 3; i++) inventory.add(new core.Item(ITEMS.VIAL, 1), true);
  const potions = () => amount(f, core.ItemIdentifiers.MOONLIGHT_POTION_2_);
  const last = (id) => inventory.getItems().findLastIndex((item) => item.getId() === id);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: last(paste), itemId: paste,
    target: { kind: "inventory", slot: last(ITEMS.VIAL), itemId: ITEMS.VIAL } }]);
  tick(f);
  assert.equal(potions(), 1, "the use mixes at once");
  tick(f);
  assert.equal(potions(), 1, "nothing on the odd tick");
  tick(f);
  assert.equal(potions(), 2, "the next potion 2 ticks on, without a click");
  ticks(f, 4);
  assert.equal(potions(), 2, "the paste is gone");
  assert.equal(amount(f, ITEMS.VIAL), 1, "the spare vial is kept");
});

test("a re-use of the paste on the tick the batch mixes makes one potion, not two (#7050)", async (t) => {
  const f = gatherer(t, 23, [1349, 9579, 0]);
  f.player.getSkillManager().setMaxLevels(core.Skill.HERBLORE, 99, false);
  f.player.getSkillManager().setCurrentLevels(core.Skill.HERBLORE, 99, false);
  t.mock.method(Math, "random", () => 0.99);
  const inventory = f.player.getInventory();
  const paste = core.ItemIdentifiers.MOONLIGHT_GRUB_PASTE;
  for (let i = 0; i < 4; i++) inventory.add(new core.Item(paste, 1), true);
  for (let i = 0; i < 5; i++) inventory.add(new core.Item(ITEMS.VIAL, 1), true);
  const potions = () => amount(f, core.ItemIdentifiers.MOONLIGHT_POTION_2_);
  const last = (id) => inventory.getItems().findLastIndex((item) => item.getId() === id);
  const use = () => ({ type: "inventory_use_on", slot: last(paste), itemId: paste,
    target: { kind: "inventory", slot: last(ITEMS.VIAL), itemId: ITEMS.VIAL } });
  await f.connection.dispatch([use()]);
  tick(f);
  assert.equal(potions(), 1, "the use mixes at once");
  tick(f);
  await f.connection.dispatch([use()]);
  tick(f); // The batch mixes on this tick; the queued re-use resolves in the same cycle.
  assert.equal(potions(), 2, "one potion in this cycle, despite the re-use");
});

test("cooking without a re-click continues each cycle until the raw food is gone (#7050)", async (t) => {
  const f = gatherer(t, 23, [1349, 9579, 0]);
  f.player.getSkillManager().setMaxLevels(core.Skill.COOKING, 99, false);
  f.player.getSkillManager().setCurrentLevels(core.Skill.COOKING, 99, false);
  t.mock.method(Math, "random", () => 0.99);
  f.player.getInventory().adds(RAW_BREAM, 3);
  await f.connection.dispatch([{ type: "object_option", id: O.RANGE, x: 1349, y: 9580, clickType: 1 }]);
  for (let cooked = 1; cooked <= 3; cooked++) {
    tick(f);
    assert.equal(amount(f, core.ItemIdentifiers.COOKED_BREAM), cooked);
  }
  ticks(f, 2);
  assert.equal(amount(f, core.ItemIdentifiers.COOKED_BREAM), 3);
});

test("only successful cooks use the cycle allowance, and players have separate allowances (#7050)", async (t) => {
  const f = gatherer(t, 23, [1349, 9579, 0]);
  const other = gatherer(t, 23, [1349, 9579, 0]);
  const stove = { type: "object_option", id: O.RANGE, x: 1349, y: 9580, clickType: 1 };
  t.mock.method(Math, "random", () => 0.99);
  const statements = t.mock.method(core.StatementDialogue, "send");
  const flush = async (fixture) => {
    await fixture.connection.dispatch([stove]);
    fixture.connection.processTurnPackets();
    core.TaskManager.processWalkTo(fixture.player.getIndex());
  };
  // Receiver-boundary control: execute ordinary packet turns without advancing the world clock.
  await flush(f);
  assert.ok(statements.mock.calls.some(({ arguments: args }) => args[0] === f.player && args[1] === "You haven't got anything to cook."));
  f.player.getInventory().adds(RAW_BREAM, 3);
  await flush(f);
  assert.equal(amount(f, RAW_BREAM), 3, "a low Cooking level still refuses");
  for (const fixture of [f, other]) {
    fixture.player.getSkillManager().setMaxLevels(core.Skill.COOKING, 99, false);
    fixture.player.getSkillManager().setCurrentLevels(core.Skill.COOKING, 99, false);
  }
  await flush(f);
  assert.equal(amount(f, RAW_BREAM), 2, "neither empty nor low-level attempts consumed the cycle allowance");
  other.player.getInventory().adds(RAW_BREAM, 3);
  await flush(other);
  assert.equal(amount(other, RAW_BREAM), 2, "the other player can cook on the same World cycle");
  await flush(f);
  assert.equal(amount(f, RAW_BREAM), 2, "a second successful-player request cannot cook again this cycle");
});

test("the Herblore crate gives a pestle and mortar and two vials of water, every time (rec 1693 tick 2050)", async (t) => {
  const f = gatherer(t, 23, CRATE_STAND);
  await click(f, O.CRATE, CRATE_AT, CRATE_STAND, 6, 4);
  assert.equal(amount(f, ITEMS.PESTLE), 1);
  assert.equal(amount(f, ITEMS.VIAL), 2);
  await click(f, O.CRATE, CRATE_AT, CRATE_STAND, 6, 4);
  assert.equal(amount(f, ITEMS.PESTLE), 1, "the tool only once");
  assert.equal(amount(f, ITEMS.VIAL), 4, "two vials every time");
});

test("the Fishing and Hunting crates give what rec 1693 took (knife and big net; rope and butterfly net)", async (t) => {
  const f = gatherer(t, 23, CRATE_STAND);
  await click(f, O.CRATE, CRATE_AT, CRATE_STAND, 6, 2);
  assert.deepEqual([amount(f, ITEMS.KNIFE), amount(f, ITEMS.BIG_NET)], [1, 1]);
  await click(f, O.CRATE, CRATE_AT, CRATE_STAND, 6, 3);
  assert.deepEqual([amount(f, ITEMS.ROPE), amount(f, ITEMS.INSECT_NET)], [1, 1]);
  assert.equal(amount(f, ITEMS.KNIFE), 1, "the hunting kit has no knife");
});

test("plain Take-from asks which supplies instead of handing everything over", async (t) => {
  const f = gatherer(t, 23, CRATE_STAND);
  await click(f, O.CRATE, CRATE_AT, CRATE_STAND, 6, 1);
  assert.equal(amount(f, ITEMS.PESTLE) + amount(f, ITEMS.KNIFE) + amount(f, ITEMS.ROPE), 0, "nothing until a kit is chosen");
  assert.equal(f.player.getDialogueManager().isActive(), true, "the Fishing / Hunting / Herblore choice is open");
});

test("the grubby sapling keeps giving grubs while some are held, with Hunter xp (rec 1693 tick 2062)", async (t) => {
  const f = gatherer(t, 23, [1517, 9689, 0]);
  const xp = () => f.player.getSkillManager().getExperience(core.Skill.HUNTER);
  const before = xp();
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 6);
  const first = amount(f, ITEMS.GRUB);
  assert.ok(first >= 1, "a grub");
  assert.ok(xp() - before >= first * 0.05 * 99 - 1, "0.05 xp per Hunter level for each grub (stored in whole xp)");
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 6);
  assert.ok(amount(f, ITEMS.GRUB) > first, "a second visit adds to the grubs already held");
});

test("the sapling plays the player's searching animation (#6843, rec 1104 rev 237)", async (t) => {
  const f = gatherer(t, 23, [1517, 9689, 0]);
  const seqs = [];
  const perform = f.player.performAnimation;
  t.mock.method(f.player, "performAnimation", function (animation) {
    seqs.push(animation?.getId?.());
    return perform.apply(this, arguments);
  });
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 6);
  assert.ok(amount(f, ITEMS.GRUB) >= 1, "a grub");
  assert.ok(seqs.includes(13149), "hunting_searching_bushes_norestart");
  assert.equal(seqs.includes(10792), false, "not the rev 226 id, a thrall walk in this cache");
});

test("leaving Neypotzli fizzles sulphurous essence with its other resources (#6843, rec 1001301 tick 2048)", async (t) => {
  const f = gatherer(t, 23, [1510, 9693, 0]);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(ITEMS.ESSENCE, 42), true);
  inventory.add(new core.Item(RAW_BREAM, 1), true);
  inventory.add(new core.Item(ITEMS.KNIFE, 1), true);
  ticks(f, 2);
  assert.equal(amount(f, ITEMS.ESSENCE), 42, "kept inside Neypotzli");
  f.player.moveTo(new core.Location(1529, 3289, 0));
  ticks(f, 2);
  assert.equal(amount(f, ITEMS.ESSENCE), 0, "the essence fizzles");
  assert.equal(amount(f, RAW_BREAM), 0);
  assert.equal(amount(f, ITEMS.KNIFE), 1, "the player's own items stay");
  assert.equal(f.messages.filter((m) => m.text.includes("fizzle to dust")).length, 1);
});

test("before the camps the sapling only brings Jessamine's warning", async (t) => {
  const f = gatherer(t, 9, [1517, 9689, 0]);
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 6);
  assert.equal(amount(f, ITEMS.GRUB), 0);
});

test("Locate pulls toward the target along the talisman's axis, and starts Eyatlalli's scene next to it (rec 1693)", async (t) => {
  const locate = (f, itemId) => {
    f.messages.length = 0;
    PM.emitItemAction({ player: f.player, item: new core.Item(itemId, 1), itemId, option: "Locate", slot: 0, clickType: 2, handled: false });
    return f.messages.map((m) => m.text);
  };
  const f = gatherer(t, 17, [1443, 9628, 1]);
  assert.deepEqual(locate(f, ITEMS.INFUSED_EARTH), ["The talisman pulls you north."]);
  assert.deepEqual(locate(f, ITEMS.INFUSED_WATER), ["The talisman pulls you east."]);
  f.player.moveTo(new core.Location(1494, 9698, 0));
  assert.deepEqual(locate(f, ITEMS.INFUSED_EARTH), ["The talisman pulls you south."]);
  assert.deepEqual(locate(f, ITEMS.INFUSED_WATER), ["The talisman pulls you west."]);
  assert.equal(quest().getStage(f.player), 17, "away from the spot nothing starts");
  f.player.moveTo(new core.Location(1484, 9692, 0));
  assert.deepEqual(locate(f, ITEMS.INFUSED_WATER), ["The talisman pulls you east."], "1484,9692 was a pull in the capture");
  f.player.moveTo(new core.Location(1484, 9694, 0));
  locate(f, ITEMS.INFUSED_WATER);
  assert.equal(quest().getStage(f.player), 18, "1484,9694 found Eyatlalli in the capture");
});

test("one click auto-collects from the sapling until the action is interrupted (#7030)", async (t) => {
  const f = gatherer(t, 23, [1517, 9689, 0]);
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 4);
  const first = amount(f, ITEMS.GRUB);
  assert.ok(first >= 1, `the first collection arrives after the two-tick delay, got ${first}`);
  ticks(f, 4);
  assert.ok(amount(f, ITEMS.GRUB) > first, "the same click continues collecting every two ticks");
  f.player.moveTo(new core.Location(1518, 9689, 0));
  const moved = amount(f, ITEMS.GRUB);
  ticks(f, 4);
  assert.equal(amount(f, ITEMS.GRUB), moved, "movement stops the collection");
});

test("an inventory item action interrupts auto-collecting grubs (#7030)", async (t) => {
  const f = gatherer(t, 23, [1517, 9689, 0]);
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 4);
  assert.ok(amount(f, ITEMS.GRUB) >= 1, "the first collection arrives");

  const bream = core.ItemIdentifiers.COOKED_BREAM;
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(bream, 1), true);
  const cleared = [];
  const emitCustomEvent = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", function (eventName, payload) {
    if (eventName === "player:interaction-cleared") cleared.push(payload.reason);
    return emitCustomEvent(eventName, payload);
  });
  await f.connection.dispatch([{
    type: "inventory_action",
    widgetId: 149 << 16,
    slot: inventory.getSlotForItemId(bream),
    itemId: bream,
    option: "Eat",
    optionIndex: 1,
  }]);
  ticks(f, 1);
  assert.equal(amount(f, bream), 0, "the cooked bream's Eat action ran");
  assert.ok(cleared.includes("item"), `an inventory click clears the interaction (${cleared.join(",")})`);
  const afterEat = amount(f, ITEMS.GRUB);
  ticks(f, 6);
  assert.equal(amount(f, ITEMS.GRUB), afterEat, "the inventory action stops further collections");
});

test("a full stop interrupts auto-collecting grubs (#7030)", async (t) => {
  const f = gatherer(t, 23, [1517, 9689, 0]);
  await click(f, SAPLING, [1517, 9690, 0], [1517, 9689, 0], 4);
  assert.ok(amount(f, ITEMS.GRUB) >= 1, "the first collection arrives");
  f.player.stopAction();
  const afterStop = amount(f, ITEMS.GRUB);
  ticks(f, 6);
  assert.equal(amount(f, ITEMS.GRUB), afterStop, "the full stop cancels further collections");
});

/** Continues every chatbox, ticking through the scene's held moments, until `done`. */
function playOut(f, done, limit = 80) {
  for (let i = 0; i < limit && !done(); i++) {
    const manager = f.player.getDialogueManager();
    if (manager.isActive() && manager.getCurrent()?.constructor?.name !== "ActionDialogue") manager.advance();
    tick(f);
  }
  assert.ok(done(), "the scene finished");
}
const ownNpcs = (f, id) => [...core.World.getNpcs()].filter((n) => n && n.getId() === id && n.getOwner?.() === f.player);

test("Locate: clicking the summoned Eyatlalli during her first dialogue still finishes it (#8559)", async (t) => {
  const f = gatherer(t, 17, [1484, 9694, 0]);
  PM.emitItemAction({ player: f.player, item: new core.Item(ITEMS.INFUSED_WATER, 1), itemId: ITEMS.INFUSED_WATER, option: "Locate", slot: 0, clickType: 2, handled: false });
  ticks(f, 3);
  assert.equal(f.player.getDialogueManager().isActive(), true, "her Locate conversation is open");
  const eyatlalli = ownNpcs(f, 12866)[0];
  assert.ok(eyatlalli, "the summoned Eyatlalli is clickable");
  await f.connection.dispatch([{ type: "npc_option", index: eyatlalli.getIndex(), clickType: 1 }]);
  tick(f);
  playOut(f, () => ownNpcs(f, 12866).length === 0);
  assert.equal(quest().getStage(f.player), 19);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("Locate: Eyatlalli appears, throws the player back, talks and goes (#6902, rec 1693 ticks 1921-1947)", async (t) => {
  const f = gatherer(t, 17, [1484, 9694, 0]);
  PM.emitItemAction({ player: f.player, item: new core.Item(ITEMS.INFUSED_WATER, 1), itemId: ITEMS.INFUSED_WATER, option: "Locate", slot: 0, clickType: 2, handled: false });
  assert.equal(ownNpcs(f, 12866).length, 1, "her model is there");
  ticks(f, 3);
  assert.deepEqual(xyz(f.player.getLocation()), [1482, 9691, 0]);
  playOut(f, () => ownNpcs(f, 12866).length === 0);
  assert.equal(quest().getStage(f.player), 19);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("the Eclipse statue's first use plays the meeting in a copy, then the arena (#6902, rec 1693 ticks 3150-3184)", async (t) => {
  const f = gatherer(t, 28, [1465, 9632, 0]);
  f.player.setAttribute("moons-of-peril:no-warning", true);
  const Arena = require("../plugins/bosses/moonsofperil/Arena.MoonsOfPeril");
  Arena.enter(f.player, "eclipse");
  ticks(f, 3);
  assert.ok(copyOf(f), "in the player's own copy");
  assert.deepEqual(source(f), [1478, 9632, 0]);
  assert.equal(ownNpcs(f, 13019).length, 1, "the meeting's Moon");
  playOut(f, () => copyOf(f) === null);
  ticks(f, 3);
  assert.equal(quest().getStage(f.player), 29);
  const [x, y] = xyz(f.player.getLocation());
  assert.ok(x >= 1469 && x <= 1503 && y >= 9616 && y <= 9647, `in the arena at ${x},${y}`);
  assert.equal(ownNpcs(f, 13019).length + ownNpcs(f, 12859).length, 0, "the actors are gone");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a logout during the Eclipse meeting leaves nothing behind and keeps the stage (#6902)", async (t) => {
  const f = gatherer(t, 28, [1465, 9632, 0]);
  const Arena = require("../plugins/bosses/moonsofperil/Arena.MoonsOfPeril");
  Arena.enter(f.player, "eclipse");
  ticks(f, 8);
  const area = copyOf(f);
  assert.ok(area);
  f.player.onLogout();
  assert.equal(area.isDestroyed(), true);
  assert.deepEqual(xyz(f.player.getLocation()), [1461, 9632, 0], "saved outside the arena");
  assert.equal(quest().getStage(f.player), 28, "it plays again next time");
});

test("Esc and ground clicks during the Eclipse meeting neither end it nor stop its run (#6902)", async (t) => {
  const f = gatherer(t, 28, [1465, 9632, 0]);
  f.player.setAttribute("moons-of-peril:no-warning", true);
  const Arena = require("../plugins/bosses/moonsofperil/Arena.MoonsOfPeril");
  Arena.enter(f.player, "eclipse");
  const manager = f.player.getDialogueManager();
  for (let i = 0; i < 40 && !manager.isActive(); i++) tick(f);
  const area = copyOf(f);
  assert.ok(area && manager.isActive(), "the first line is up");

  const line = manager.getCurrent();
  const chatbox = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "interface_close" }]);
  tick(f);
  assert.equal(manager.getCurrent(), line, "the same line is still waiting");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), chatbox, "in its chatbox");

  // Esc and a click toward the entrance on every tick of the rest of the scene.
  let last = null;
  for (let i = 0; i < 80 && copyOf(f); i++) {
    const back = area.sourceTile(1474, 9632, 0);
    await f.connection.dispatch([
      { type: "interface_close" },
      { type: "move", worldX: back.getX(), worldY: back.getY(), modifierFlags: 0 },
    ]);
    if (manager.isActive() && manager.getCurrent()?.constructor?.name !== "ActionDialogue") manager.advance();
    tick(f);
    if (copyOf(f)) last = source(f);
  }
  ticks(f, 3);
  assert.ok(!copyOf(f), "the scene finished");
  assert.deepEqual(last, [1485, 9632, 0], "the run after Zuma was not cut short");
  assert.equal(quest().getStage(f.player), 29);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const after = { player: f.player, packet: { type: "move" }, handled: false };
  PM.emitCustomEvent("player:world-input", after);
  assert.equal(after.handled, false, "input is the player's again afterwards");
});

test('current-cache Zuma routes ordinary Talk-to to the quest ending and records completion', async t => {
  const f = actor(t, [1446, 9633, 1]);
  quest().setStage(f.player, 30);
  f.player.setAttribute('perilous-moons:stage-schema', 2);
  f.player.setAttribute('perilous-moons:trio-talked', 2);
  f.player.setAttribute('perilous-moons:moons', 7);
  const npc = core.NPC.create(13365, new core.Location(1447, 9632, 1));
  assert.equal(npc.getContentId(f.player), 12860);
  PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getContentId(f.player), action: 'Talk-to', clickType: 1, handled: false });
  const manager = f.player.getDialogueManager();
  assert.equal(manager.getCurrent()?.getText(), 'I am a fool...');
  const lines = [];
  for (let turn = 0; turn < 20 && manager.getCurrent(); turn++) {
    lines.push(manager.getCurrent().getText());
    const group = f.player.getPacketSender().getChatboxGroupId();
    await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
  }
  assert.ok(lines.includes('Interesting. Maybe there was some sort of connection between Ranul and this place after all.'));
  assert.equal(f.player.getAttribute('perilous-moons:trio-talked') & 6, 6);
  assert.equal(quest().getStage(f.player), 31);
});
