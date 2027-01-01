// Run after `yarn build`: node --test tests/camp-dummies-and-services.test.cjs
//
// Five objects that did nothing: the Combat Training Camp's dummies, the deposit chest at Zul-Andra, the Trahaearn mine's
// mine cart, the altar in Slepe's church and "Look at" on Varrock Museum's information booth. Real Player, PlayerSession
// and ClientConnection, every plugin, the cache map; everything is clicked with the client's packets. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { CommandPacketListener } = require("../dist/net/packet/impl/CommandPacketListener");

const DUMMY = { loc: "biohazarddummy", tile: [2508, 3366], from: [2508, 3365, 0] };
const OTHER_DUMMY = { loc: "biohazarddummy", tile: [2505, 3370], from: [2505, 3369, 0] };
const CHEST = { loc: "snakeboss_bankchest", tile: [2196, 3051], from: [2196, 3052, 0] };
const CART = { loc: "prif_mine_wall_deposit", tile: [3308, 12442], from: [3307, 12443, 0] };
const ALTAR = { loc: "slp_church_altar", tile: [3738, 3307], from: [3738, 3306, 0] };
const BOOTH = { loc: "vm_information_booth", tile: [3253, 3455], from: [3253, 3454, 0] };
const HITS = "attack-dummies:camp-hits";
const HIT = "You hit the dummy.";
const LEARNED = "There is nothing more you can learn from hitting a dummy.";
const DEPOSIT_BOX = 192;
const ZulrahAccess = require("../plugins/bosses/zulrah/Access.Zulrah");

let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, start, save = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("services" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  if (save) save.applyToPlayer(player);
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(start[0], start[1]);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const sent = { messages: [], interfaces: [], menus: [], boxes: [] };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { sent.messages.push(text); return send(text, ...rest); };
  const sender = player.getPacketSender();
  for (const [method, list, pick] of [
    ["sendTypedMessage", sent.messages, (_type, text) => text],
    ["mountSubInterface", sent.interfaces, (_uid, id) => id],
    ["sendString", sent.boxes, (text) => text],
    // chatbox_multi_init: the menu's title and its options.
    ["sendClientScript", sent.menus, (id, title, options) => (id === 58 ? [title, options] : null)],
  ]) {
    const original = sender[method].bind(sender);
    sender[method] = (...args) => { list.push(pick(...args)); return original(...args); };
  }
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  ticks(2);
  sent.messages.length = 0;
  return { player, connection, sent };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
const press = ({ loc, tile }) => ({ type: "object_option", id: core.CacheDefinitions.getLocId(loc), x: tile[0], y: tile[1], clickType: 1 });
const experience = (f) => f.player.getSkillManager().getExperience(core.Skill.ATTACK);
const told = (f) => f.sent.messages.splice(0).filter((text) => !/^(You have unlocked a new music track|Congratulations, )/.test(text));
async function click(f, place, { presses = 1, wait = 3 } = {}) {
  await f.connection.dispatch(Array(presses).fill(press(place)));
  ticks(wait);
}
/** A new player with everything the save of this one holds. */
function relog(t, f, start) {
  const save = PlayerSave.fromPlayer(f.player);
  save.attributes = JSON.parse(JSON.stringify(save.attributes));
  return actor(t, start, save);
}

test("the camp's dummies give 50 Attack experience for six hits in all, on any of them, however fast the clicks", async (t) => {
  const f = actor(t, DUMMY.from);
  await click(f, DUMMY, { presses: 5 });
  assert.equal(experience(f), 50, "five clicks in one tick are one hit");
  assert.deepEqual(told(f), [HIT]);
  for (let i = 0; i < 6; i++) await click(f, DUMMY, { wait: 1 });
  ticks(2);
  assert.equal(experience(f), 50 + 150, "a click on every tick is a hit every second one");
  assert.deepEqual(told(f), [HIT, HIT, HIT]);

  const again = relog(t, f, OTHER_DUMMY.from);
  assert.equal(experience(again), 200);
  await click(again, OTHER_DUMMY);
  await click(again, OTHER_DUMMY);
  assert.equal(experience(again), 300, "the count goes on after a logout, at another dummy");
  assert.equal(again.player.getAttribute(HITS), 6);
  told(again);
  await click(again, OTHER_DUMMY);
  assert.equal(experience(again), 300);
  assert.deepEqual(told(again), [HIT, LEARNED]);

  const spent = relog(t, again, DUMMY.from);
  await click(spent, DUMMY);
  assert.equal(experience(spent), 300, "nothing more after another logout");
  assert.equal(spent.player.getAttribute(HITS), 6);
});

test("the camp's dummies teach at any Attack level, and a ranged weapon uses up no hit", async (t) => {
  const f = actor(t, DUMMY.from);
  f.player.getSkillManager().setMaxLevel(core.Skill.ATTACK, 60);
  f.player.getSkillManager().setCurrentLevels(core.Skill.ATTACK, 60);
  f.player.getSkillManager().setExperience(core.Skill.ATTACK, 273742);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.SHORTBOW));
  await click(f, DUMMY);
  assert.deepEqual([experience(f), f.player.getAttribute(HITS) ?? 0], [273742, 0]);
  assert.deepEqual(told(f), ["You can't use ranged attacks on the dummy."]);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  await click(f, DUMMY);
  assert.deepEqual([experience(f), f.player.getAttribute(HITS)], [273792, 1]);
});

test("with the experience locked, the camp's dummies use up no hit that teaches", async (t) => {
  const f = actor(t, DUMMY.from);
  const lock = () => { CommandPacketListener.execute(f.player, "lockxp"); told(f); };
  lock();
  for (let i = 0; i < 7; i++) await click(f, DUMMY);
  assert.deepEqual([experience(f), f.player.getAttribute(HITS) ?? 0], [0, 0]);
  assert.deepEqual(told(f), Array(7).fill(HIT));
  lock();
  for (let i = 0; i < 7; i++) await click(f, DUMMY);
  assert.deepEqual([experience(f), f.player.getAttribute(HITS)], [300, 6]);
  // Locked again with the six used up: still the last line.
  lock();
  await click(f, DUMMY);
  assert.deepEqual(told(f), [HIT, LEARNED]);
});

test("Zul-Andra's chest is kept from a player who hasn't offered to be the sacrifice (Wiki), both ways of using it", async (t) => {
  const { COAL } = core.ItemIdentifiers;
  for (const stage of [0, 1, 2, 3]) {
    const f = actor(t, CHEST.from);
    f.player.setAttribute(ZulrahAccess.ACCESS_ATTRIBUTE, stage);
    f.player.getInventory().adds(COAL, 1);
    const { id, x, y } = press(CHEST);
    for (const packet of [press(CHEST), { type: "item_on_object", itemId: COAL, slot: 0, widgetId: 149 << 16, objectId: id, x, y }]) {
      f.sent.boxes.length = 0;
      await f.connection.dispatch([packet, packet]);
      ticks(3);
      const refused = f.sent.boxes.includes("You leave that alone, human. You not one of us.");
      assert.equal(refused, stage < 2, `${packet.type} at stage ${stage}`);
      if (packet.type === "object_option") assert.equal(f.player.getInterfaceId() === DEPOSIT_BOX, stage >= 2, `the box at stage ${stage}`);
      f.player.getPacketSender().sendInterfaceRemoval();
    }
    assert.equal(f.player.getInventory().getAmount(COAL), stage < 2 ? 1 : 0, `the coal at stage ${stage}`);
  }
});

for (const [name, place] of [["Zul-Andra's chest", CHEST], ["the Trahaearn mine's mine cart", CART]]) {
  test(`${name} is a deposit box: Deposit opens it, and an item used on it goes to the bank`, async (t) => {
    const f = actor(t, place.from);
    if (place === CHEST) f.player.setAttribute(ZulrahAccess.ACCESS_ATTRIBUTE, ZulrahAccess.STAGE.ACCEPTED);
    const { LOGS, COAL } = core.ItemIdentifiers;
    f.player.getInventory().adds(LOGS, 1).adds(COAL, 1);
    await click(f, place, { presses: 2 });
    assert.equal(f.player.getInterfaceId(), DEPOSIT_BOX);
    assert.ok(f.sent.interfaces.includes(DEPOSIT_BOX));
    assert.deepEqual(told(f), []);
    // Deposit-1 on the box's first item.
    await f.connection.dispatch([{ type: "widget_action", widgetId: (DEPOSIT_BOX << 16) | 24, groupId: DEPOSIT_BOX, childId: 24, buttonNum: 2, slot: 0, itemId: LOGS }]);
    ticks(1);
    assert.equal(f.player.getInventory().getAmount(LOGS), 0);
    assert.ok(core.Bank.owns(f.player, [LOGS]), "the logs are in the bank");

    f.player.getPacketSender().sendInterfaceRemoval();
    const { id, x, y } = press(place);
    await f.connection.dispatch([{ type: "item_on_object", itemId: COAL, slot: 1, widgetId: 149 << 16, objectId: id, x, y }]);
    ticks(3);
    assert.equal(f.player.getInventory().getAmount(COAL), 0);
    assert.ok(core.Bank.owns(f.player, [COAL]), "the coal too");
  });
}

test("the altar in Slepe's church recharges Prayer", async (t) => {
  const f = actor(t, ALTAR.from);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.PRAYER, 43);
  skills.setCurrentLevels(core.Skill.PRAYER, 0);
  await click(f, ALTAR, { presses: 2 });
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 43);
  assert.equal(told(f)[0], "You recharge your Prayer Points.");
  await click(f, ALTAR);
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 43);
  assert.deepEqual(told(f), ["You already have full Prayer Points."]);
});

test("the information booth opens the clerk's menu at once, and gives the museum map", async (t) => {
  const f = actor(t, BOOTH.from);
  await click(f, BOOTH, { presses: 2 });
  assert.deepEqual(f.sent.menus.filter(Boolean).at(-1), [
    "What would you like to do?",
    "Take a map of the Museum|Find out about the Dig Site exhibit.|Find out about the Timeline exhibit.|Find out about the Natural History exhibit.|Find out about Kudos.",
  ]);
  assert.deepEqual(told(f), [], "no greeting");
  const pick = async (n) => { await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: n }]); ticks(1); };
  await pick(1);
  assert.equal(f.player.getInventory().getAmount(core.CacheDefinitions.getObjId("vm_museum_map")), 1);
  assert.deepEqual(told(f), ["You reach and take a map of the Museum."]);

  // With no room for it, the map is on the ground, as the clerk's.
  const map = core.CacheDefinitions.getObjId("vm_museum_map");
  f.player.getInventory().deleteNumber(map, 1);
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  await click(f, BOOTH);
  await pick(1);
  assert.equal(f.player.getInventory().getAmount(map), 0);
  assert.ok(core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), map, f.player.getLocation(), f.player.getPrivateArea()));
  told(f);

  await click(f, BOOTH);
  await pick(5);
  assert.match(told(f)[0], /What is Kudos\?/);
});
