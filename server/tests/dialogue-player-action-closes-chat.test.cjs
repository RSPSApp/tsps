// From server/: node --test tests/dialogue-player-action-closes-chat.test.cjs (after yarn build).
// A player action closes an open chat dialogue, and a click that only changes the client's view
// leaves it (server/docs/dialogue-click-close.md has the rule and the recordings). Inventory and
// worn options other than Examine, prayers, the quick-prayer and run toggles, spell casts and emotes
// close it, as live does (rsprox 224/01526 tick 905 Wear; 227/01885 tick 5724 Dig; 227/1000221 tick
// 18316 prayer; 240/1001337 tick 6663 run orb; 227/1000265 tick 1640 emote). A tab stone and
// Examine leave it (224/01533 tick 140; 235/00940 tick 8724). These closed through a catch-all
// that took any widget op as a dialogue answer, which also closed cutscene lines on a tab click;
// that catch-all now answers only the chatbox's own clicks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");

const HOME = [3222, 3218];
let core;
let next = 7600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("wield" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c };
}

function statement(p) {
  p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "a"), new core.StatementDialogue(1, "b")));
  assert.equal(p.getDialogueManager().isActive(), true);
  assert.ok(p.getPacketSender().getChatboxGroupId() >= 0, "the statement is up");
}

async function click(c, groupId, childId, extra = {}) {
  await c.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, ...extra }]);
  c.processTurnPackets();
}

async function itemOp(c, p, itemId, name) {
  p.getInventory().setItem(0, new core.Item(itemId, 1));
  statement(p);
  await click(c, 149, 0, { buttonNum: name === "Examine" ? 10 : inventoryOp(itemId, name), slot: 0, itemId });
}

function inventoryOp(itemId, name) {
  for (const op of [1, 2, 3, 4, 5, 6, 7]) {
    if (ItemActionPacketListener.resolveInventoryWidgetAction(itemId, op)?.option === name) return op;
  }
  assert.fail(`the cache gives item ${itemId} no ${name} op`);
}

test("Wield from the inventory closes an open dialogue; a tab stone click leaves it", async (t) => {
  const { p, c } = actor(t);
  const scimitar = core.ItemIdentifiers.BRONZE_SCIMITAR;
  p.getInventory().setItem(0, new core.Item(scimitar, 1));
  statement(p);
  await c.dispatch([{ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 }]);
  c.processTurnPackets();
  assert.equal(p.getDialogueManager().isActive(), true, "the Inventory stone leaves the chat open");
  await c.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: inventoryOp(scimitar, "Wield"), slot: 0, itemId: scimitar }]);
  c.processTurnPackets();
  assert.equal(p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId(), scimitar, "the scimitar is wielded");
  assert.equal(p.getDialogueManager().isActive(), false, "the dialogue is closed");
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1, "and its chatbox");
});

test("Remove from the equipment tab closes an open dialogue", async (t) => {
  const { p, c } = actor(t);
  const scimitar = core.ItemIdentifiers.BRONZE_SCIMITAR;
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(scimitar, 1));
  statement(p);
  // wornitems:slot3 (387:18) is the weapon slot; op 1 is Remove.
  await c.dispatch([{ type: "widget_action", widgetId: (387 << 16) | 18, groupId: 387, childId: 18, buttonNum: 1, slot: -1, itemId: scimitar }]);
  c.processTurnPackets();
  assert.equal(p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId() ?? -1, -1, "the scimitar is off");
  assert.equal(p.getDialogueManager().isActive(), false, "the dialogue is closed");
});

test("plugin-handled inventory options close it: Dig, rune pouch Open; Examine leaves it", async (t) => {
  const { p, c } = actor(t);
  await itemOp(c, p, core.ItemIdentifiers.SPADE, "Dig");
  assert.equal(p.getDialogueManager().isActive(), false, "Dig closes the chat");
  await itemOp(c, p, core.ItemIdentifiers.RUNE_POUCH, "Open");
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1, "rune pouch Open closes the chat");
  p.getPacketSender().sendInterfaceRemoval();
  await itemOp(c, p, core.ItemIdentifiers.SPADE, "Examine");
  assert.equal(p.getDialogueManager().isActive(), true, "Examine leaves it open");
});

test("an option that opens its own dialogue shows that one: Rub on a glory", async (t) => {
  const { p, c } = actor(t);
  await itemOp(c, p, core.ItemIdentifiers.AMULET_OF_GLORY_4_, "Rub");
  assert.equal(p.getPacketSender().getChatboxGroupId(), 219, "the glory's teleport menu is up");
});

test("a prayer toggle, the quick-prayer button and the run toggle close it", async (t) => {
  const { p, c } = actor(t);
  const child = [...Array(80).keys()].find((ch) => core.PrayerHandler.prayerIdForChild(ch, p) === 0);
  assert.ok(child != null, "Thick Skin's prayer book child");
  statement(p);
  await click(c, 541, child);
  assert.equal(core.PrayerHandler.isActivated(p, 0), true, "Thick Skin is on");
  assert.equal(p.getDialogueManager().isActive(), false, "the prayer closes the chat");
  statement(p);
  await click(c, 541, 4);
  assert.equal(p.getDialogueManager().isActive(), false, "the quick-prayer button closes it");
  statement(p);
  await c.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]);
  c.processTurnPackets();
  assert.equal(p.getDialogueManager().isActive(), false, "the run toggle closes it");
});

test("an emote closes it", async (t) => {
  const { p, c } = actor(t);
  statement(p);
  await click(c, 216, 2, { slot: 2 });
  assert.equal(p.getDialogueManager().isActive(), false);
});

test("a spell cast closes it; a click that casts nothing leaves it", async (t) => {
  const { p, c } = actor(t);
  const skills = p.getSkillManager();
  skills.setMaxLevel(core.Skill.MAGIC, 99);
  skills.setCurrentLevel(core.Skill.MAGIC, 99, false);
  // Bones to Bananas: a self-cast that neither teleports nor opens anything (2 earth, 2 water, 1 nature).
  for (const [item, n] of [[557, 2], [555, 2], [561, 1], [526, 1]]) p.getInventory().add(new core.Item(item, n), false);
  const spell = core.CacheDefinitions.getSpellByName("Bones to Bananas");
  assert.ok(spell, "the cache's Bones to Bananas");
  const confuse = core.CacheDefinitions.getSpellByName("Confuse");
  statement(p);
  await click(c, confuse.widgetId >>> 16, confuse.widgetId & 0xffff, { slot: -1 });
  assert.equal(p.getDialogueManager().isActive(), true, "picking a target spell leaves the chat");
  await click(c, spell.widgetId >>> 16, spell.widgetId & 0xffff, { slot: -1 });
  assert.equal(p.getInventory().contains(1963), true, "the bones became a banana");
  assert.equal(p.getDialogueManager().isActive(), false, "the cast closes it");
});

// "Held boxes": a scene's box, sent without a continue while the player can't move.
test("a scene's held box stays through clicks on the world and closes on an inventory option", async (t) => {
  const { p, c } = actor(t);
  const box = () => p.getPacketSender().getChatboxGroupId();
  const object = { type: "object_option", id: 1, x: HOME[0] + 1, y: HOME[1], clickType: 1 };
  const npc = { type: "npc_option", index: 1, clickType: 1 };
  p.getMovementQueue().setBlockMovement(true);
  core.StatementDialogue.send(p, "Held.", false);
  const spell = { type: "spell_on_npc", targetIndex: 1, spellWidget: 218, spellChild: 9, spellItemId: -1 };
  const ground = { type: "ground_item_action", itemId: 1, x: HOME[0], y: HOME[1], optionIndex: 3 };
  const use = { type: "inventory_use_on", slot: 0, itemId: 1, target: { kind: "loc", id: 1, x: HOME[0] + 1, y: HOME[1] } };
  for (const packet of [object, npc, spell, ground, use]) {
    await c.dispatch([packet]);
    c.processTurnPackets();
    assert.equal(box(), 229, packet.type);
  }
  const spade = core.ItemIdentifiers.SPADE;
  p.getInventory().setItem(0, new core.Item(spade, 1));
  await click(c, 149, 0, { buttonNum: inventoryOp(spade, "Dig"), slot: 0, itemId: spade });
  assert.notEqual(box(), 229, "the inventory option closes it");

  // An ordinary box closes on the same click, and so does a held one once the player can move.
  core.StatementDialogue.send(p, "Ordinary.");
  await c.dispatch([object]);
  c.processTurnPackets();
  assert.equal(box(), -1);
  p.getMovementQueue().setBlockMovement(false);
  core.StatementDialogue.send(p, "Held.", false);
  await c.dispatch([object]);
  c.processTurnPackets();
  assert.equal(box(), -1);
});
