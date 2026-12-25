// Run after `yarn build`: node --test tests/world-lecterns.test.cjs
//
// The Lunar Isle and Ancient Pyramid lecterns (Wiki: Lectern (Lunar), Lectern (Ancient); rsprox 231/03027 for the
// Lunar refusals). Real Player, PlayerSession and ClientConnection, the real plugins and map: Study, the tabs and
// Create-last are client packets. No client ran. The Arceuus and house lecterns are in arceuus-lectern.test.cjs.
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
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const TELETABS = 403;
const CONFIRM = 14;
const MAKE_FIVE = 6;
const FIRST_TAB = 19;
/** Name, Magic level, experience and runes of each tablet, in the menu's order (Wiki: Magic tablet, revid 15437346). */
const LECTERNS = {
  LUNAR: {
    id: 40358, at: [2078, 3915, 0], from: [2078, 3914, 0], enumId: 3253, border: 2, event: "lunar",
    refusal: "You must be using the Lunar spellbook to use this lectern.",
    tablets: [
      ["Moonclan teleport", 69, 66, { EARTH: 2, ASTRAL: 2, LAW: 1 }],
      ["Ourania teleport", 71, 69, { EARTH: 6, ASTRAL: 2, LAW: 1 }],
      ["Waterbirth teleport", 72, 71, { WATER: 1, ASTRAL: 2, LAW: 1 }],
      ["Barbarian teleport", 75, 72, { FIRE: 3, ASTRAL: 2, LAW: 2 }],
      ["Khazard teleport", 78, 76, { WATER: 4, ASTRAL: 2, LAW: 2 }],
      ["Fishing guild teleport", 85, 80, { WATER: 10, ASTRAL: 3, LAW: 3 }],
      ["Catherby teleport", 87, 89, { WATER: 10, ASTRAL: 3, LAW: 3 }],
      ["Ice plateau teleport", 89, 92, { WATER: 8, ASTRAL: 3, LAW: 3 }],
    ],
  },
  ANCIENT: {
    id: 40357, at: [3238, 9313, 0], from: [3238, 9312, 0], enumId: 3256, border: 1, event: "ancient",
    refusal: "You must be using the Ancient spellbook to use this lectern.",
    tablets: [
      ["Paddewwa teleport", 54, 64, { AIR: 1, FIRE: 1, LAW: 2 }],
      ["Senntisten teleport", 60, 70, { SOUL: 1, LAW: 2 }],
      ["Kharyrll teleport", 66, 76, { BLOOD: 1, LAW: 2 }],
      ["Lassar teleport", 72, 82, { WATER: 4, LAW: 2 }],
      ["Dareeyak teleport", 78, 88, { AIR: 2, FIRE: 3, LAW: 2 }],
      ["Carrallanger teleport", 84, 94, { SOUL: 2, LAW: 2 }],
      ["Annakarl teleport", 90, 100, { BLOOD: 2, LAW: 2 }],
      ["Ghorrock teleport", 96, 106, { WATER: 8, LAW: 2 }],
    ],
  },
};
let core, I, C;
let next = 1;
const made = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  C = core.CacheDefinitions;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const { at } of Object.values(LECTERNS)) core.RegionManager.loadMapFiles(at[0], at[1]);
  PM.emitServerStartup({});
  PM.createApi("WorldLecternsTest").onCustomEvent("construction:tablet-made", (event) => made.push([event.itemId, event.lectern]));
});
after(() => PM.emitServerShutdown({}));

function actor(t, start, { book, magic = 99 }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("lectern" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  PlayerSave.applyAttributeDefaults(player);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  player.setSpellbook(core.MagicSpellbook[book]);
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, magic, false);
  player.getSkillManager().setCurrentLevels(core.Skill.MAGIC, magic, false);
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { if (!/music track/.test(text)) messages.push(text); return send(text, ...rest); };
  const opened = [];
  const sender = player.getPacketSender();
  const open = sender.sendInterface.bind(sender);
  sender.sendInterface = (id) => { opened.push(id); return open(id); };
  const boxes = [];
  const manager = player.getDialogueManager();
  const say = manager.startDialogues.bind(manager);
  manager.startDialogues = (chain) => { boxes.push(...chain.getDialogues().values()); return say(chain); };
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  made.length = 0;
  return { player, connection, messages, opened, boxes, inv: player.getInventory() };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
async function use(f, lectern, clickType) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id: lectern.id, x: lectern.at[0], y: lectern.at[1], clickType }]);
  ticks(f, 3);
}
const press = (f, childId) => f.connection.dispatch([{
  type: "widget_action", widgetId: (TELETABS << 16) | childId, groupId: TELETABS, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1,
}]);
const give = (f, runes, sets, clay) => {
  if (clay) f.inv.add(new core.Item(I.SOFT_CLAY, clay));
  for (const [rune, amount] of Object.entries(runes)) f.inv.add(new core.Item(I[`${rune}_RUNE`], amount * sets));
};
const boxText = (entry) => [entry.text].flat().join(" ");
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.MAGIC);

for (const [book, lectern] of Object.entries(LECTERNS)) {
  test(`${book}: Study opens the menu with this lectern's tablets and title`, async (t) => {
    const f = actor(t, lectern.from, { book });
    give(f, {}, 0, 1);
    await use(f, lectern, 1);
    assert.deepEqual(f.opened, [TELETABS]);
    const sender = f.player.getPacketSender();
    assert.equal(sender.getVarp(C.getVarpId("teletab_enum")), lectern.enumId);
    assert.equal(sender.getVarbit(C.getVarbitId("tablet_spellbook")), lectern.border, "the title and border (cs2 3584, 3588)");
    assert.deepEqual([...C.getEnumValues(lectern.enumId).values()].map((id) => C.getItem(id).name), lectern.tablets.map(([name]) => name));
  });

  test(`${book}: every tablet takes one soft clay, its runes and its Magic level, and gives its experience`, async (t) => {
    const ids = [...C.getEnumValues(lectern.enumId).values()];
    for (const [slot, [name, level, experience, runes]] of lectern.tablets.entries()) {
      const low = actor(t, lectern.from, { book, magic: level - 1 });
      give(low, runes, 1, 1);
      await use(low, lectern, 1);
      await press(low, FIRST_TAB + slot);
      await press(low, CONFIRM);
      ticks(low, 4);
      assert.equal(low.inv.getAmount(ids[slot]), 0, `${name} below its level`);
      assert.equal(low.messages.at(-1), `You need a Magic level of ${level} to make that tablet.`);

      const f = actor(t, lectern.from, { book, magic: level });
      give(f, runes, 1, 2);
      const before = xp(f);
      await use(f, lectern, 1);
      await press(f, FIRST_TAB + slot);
      await press(f, CONFIRM);
      ticks(f, 4);
      assert.equal(f.inv.getAmount(ids[slot]), 1, name);
      assert.equal(f.inv.getAmount(I.SOFT_CLAY), 1, `${name}: one clay`);
      for (const rune of Object.keys(runes)) assert.equal(f.inv.getAmount(I[`${rune}_RUNE`]), 0, `${name}: ${rune} runes`);
      assert.equal(xp(f) - before, experience, `${name}: experience`);
      assert.deepEqual(made, [[ids[slot], lectern.event]]);
    }
  });

  test(`${book}: on another spellbook it says so, in the chat and a box, and opens nothing`, async (t) => {
    const f = actor(t, lectern.from, { book: "NORMAL" });
    give(f, {}, 0, 1);
    for (const clickType of [1, 2]) {
      f.messages.length = f.boxes.length = 0;
      await use(f, lectern, clickType);
      assert.deepEqual(f.messages, [lectern.refusal]);
      assert.deepEqual(f.boxes.map(boxText), [lectern.refusal]);
    }
    assert.deepEqual(f.opened, []);
  });

  test(`${book}: without soft clay it shows a box and opens nothing`, async (t) => {
    const f = actor(t, lectern.from, { book });
    await use(f, lectern, 1);
    assert.deepEqual(f.boxes.map(boxText), ["You need some soft clay to use this lectern."]);
    assert.deepEqual([f.messages, f.opened], [[], []]);
  });
}

test("Create-last repeats the last tablet and amount of that kind of lectern", async (t) => {
  const { LUNAR, ANCIENT } = LECTERNS;
  const f = actor(t, LUNAR.from, { book: "LUNAR" });
  const [, , , runes] = LUNAR.tablets[2];
  give(f, runes, 7, 9);
  await use(f, LUNAR, 1);
  await press(f, FIRST_TAB + 2);
  await press(f, MAKE_FIVE);
  await press(f, CONFIRM);
  ticks(f, 30);
  const waterbirth = [...C.getEnumValues(LUNAR.enumId).values()][2];
  assert.equal(f.inv.getAmount(waterbirth), 5);

  // The Ancient lectern has nothing to repeat yet; the Lunar choice is not its own.
  f.player.setSpellbook(core.MagicSpellbook.ANCIENT);
  f.player.moveTo(new core.Location(...ANCIENT.from));
  await use(f, ANCIENT, 2);
  ticks(f, 6);
  assert.equal(made.length, 5, "the Ancient lectern makes nothing");

  f.player.setSpellbook(core.MagicSpellbook.LUNAR);
  f.player.moveTo(new core.Location(...LUNAR.from));
  await use(f, LUNAR, 2);
  ticks(f, 30);
  assert.equal(f.inv.getAmount(waterbirth), 7, "two more, until the runes ran out");
  assert.match(f.messages.at(-1), /^You do not have enough (Water|Astral|Law) Runes to cast this spell\.$/);
  assert.deepEqual(["lectern", "arceuus-lectern", "ancient-lectern"].map((name) => f.player.getAttribute(`construction:${name}-tablet`)), [0, 0, 0]);
});

test("each kind of lectern saves its own last tablet and amount; the house's and Arceuus' keys are unchanged", () => {
  const player = new Player(null);
  PlayerSave.applyAttributeDefaults(player);
  for (const kind of ["", "arceuus-", "lunar-", "ancient-"]) {
    assert.equal(player.getAttribute(`construction:${kind}lectern-tablet`), 0, `${kind}lectern-tablet`);
    assert.equal(player.getAttribute(`construction:${kind}lectern-amount`), 1, `${kind}lectern-amount`);
  }
});
