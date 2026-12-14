// From server/: node --test tests/dialogue-inventory-equip-closes-chat.test.cjs (after yarn build).
// A Wield/Wear from the inventory, or a Remove from the equipment tab, closes an open chat dialogue,
// as live does (rsprox 224/01526 tick 905: Wear on gloves with an objectbox up; 230/00312 tick 5474:
// Remove on the cape with chat_left up). A side tab stone
// does not (224/01533 line 4276: the chat stays open across tab clicks). Wield used to close the
// chat only through the catch-all that took any widget op as a dialogue answer, which also closed
// cutscene lines on a tab click; that catch-all now answers only the chatbox's own clicks.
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
