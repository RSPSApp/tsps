// Run after `yarn build`: node --test tests/ornament-item-fixes.test.cjs
//
// Ornamented-item and style fixes: Abyssal tentacle (or) Dissolve returning its kit, Dismantle kit
// on the abyssal whip (or) and tentacle (or), Change-Style on the Trailblazer tool forms (directly
// and through the inventory Options submenu), and the infernal tools' inventory Options submenu
// Toggle.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const AbyssalTentacle = require("../plugins/items/AbyssalTentacle.plugin");
const ItemStyles = require("../plugins/items/ItemStyles.plugin");
const OrnamentKits = require("../plugins/items/OrnamentKits.plugin");
const InfernalAxe = require("../plugins/skills/woodcutting/InfernalAxe.Woodcutting");
const InfernalPickaxe = require("../plugins/skills/mining/InfernalPickaxe.Mining");
const InfernalHarpoon = require("../plugins/skills/fishing/InfernalHarpoon.Fishing");

const TOOL_PAIRS = require("../plugins/items/data/tool-styles.json").pairs;
const INFERNALS = [
  { ids: [25378, 30352, 25376, 30351, 25373, 30349], attr: null }, // dragon tools: no Toggle
  { ids: [25066, 30347, 25371, 30348], attr: InfernalAxe.AUTO_BURN_ATTRIBUTE },
  { ids: [25063, 30345, 25369, 30346], attr: InfernalPickaxe.AUTO_SMELT_ATTRIBUTE },
  { ids: [25059, 30342, 25367, 30343], attr: InfernalHarpoon.AUTO_COOK_ATTRIBUTE },
];

let core, I;
let next = 8500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  OrnamentKits.register(PM.createApi("OrnamentKitsTest"));
  ItemStyles.register(PM.createApi("ItemStylesTest"));
  const tools = PM.createApi("InfernalToolsTest");
  InfernalAxe.attach(tools);
  InfernalPickaxe.attach(tools);
  InfernalHarpoon.attach(tools);
  AbyssalTentacle.register(PM.createApi("AbyssalTentacleTest"));
  PM.emitServerStartup({});
});

function player() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(`orn${p.getIndex()}`);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  p.setLocation(new core.Location(3222, 3218, 0));
  p.messages = [];
  p.sendMessage = (message) => p.messages.push(message);
  return p;
}

const obj = (name) => core.CacheDefinitions.getObjId(name);

function click(p, container, slot, option, subOption = null) {
  const item = container.getItems()[slot];
  const def = core.CacheDefinitions.getItem(item.getId());
  const worn = container === p.getEquipment();
  const clickType = worn
    ? 2 + Array.from({ length: 5 }, (_, i) => def.params?.get?.(451 + i)).indexOf(option)
    : def.inventoryActions.indexOf(option) + 1;
  assert.ok(clickType >= 1, `${def.name} has ${option}${worn ? " worn" : ""}`);
  const event = {
    player: p, interfaceId: worn ? core.Equipment.INVENTORY_INTERFACE_ID : core.Inventory.INTERFACE_ID,
    item, itemId: item.getId(), slot, clickType, option, handled: false,
  };
  if (subOption != null) {
    const index = def.subops?.[clickType - 1]?.indexOf(subOption) ?? -1;
    assert.ok(index >= 0, `${def.name} ${option} has submenu ${subOption}`);
    event.subOpId = index + 1;
  }
  const handled = PM.emitItemAction(event);
  return { event, handled, item, def, worn };
}

test("Abyssal tentacle (or) Dissolve confirms, returns the Shattered relics variety ornament kit, and keeps metadata", () => {
  const p = player();
  const item = new core.Item(I.ABYSSAL_TENTACLE_OR_, 1, { unbankable: true, untradeable: true, "abyssal-tentacle": 1234 });
  p.getInventory().setItem(0, item);
  const dissolve = click(p, p.getInventory(), 0, "Dissolve");
  assert.equal(dissolve.handled, true);
  assert.match(core.MultiChatboxPrompt.getPending(p)?.title ?? "", /whip.*permanently lost/i);
  assert.equal(item.getId(), I.ABYSSAL_TENTACLE_OR_, "nothing changes before Yes");
  assert.equal(core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1,
  }), true);
  assert.equal(item.getId(), I.KRAKEN_TENTACLE);
  assert.deepEqual(item.getMeta(), { unbankable: true, untradeable: true }, "restrictions survive and the charge count is cleared");
  assert.equal(p.getInventory().getAmount(I.SHATTERED_RELICS_VARIETY_ORNAMENT_KIT), 1);
  assert.equal(p.getInventory().getAmount(I.KRAKEN_TENTACLE), 1);

  const plain = player();
  const tentacle = new core.Item(I.ABYSSAL_TENTACLE, 1, { "abyssal-tentacle": 1234 });
  plain.getInventory().setItem(0, tentacle);
  assert.equal(click(plain, plain.getInventory(), 0, "Dissolve").handled, true);
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: plain, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 });
  assert.equal(tentacle.getId(), I.KRAKEN_TENTACLE);
  assert.equal(tentacle.getMetaValue?.("abyssal-tentacle"), undefined, "the plain tentacle clears its charge count too");
  assert.equal(plain.getInventory().getAmount(I.SHATTERED_RELICS_VARIETY_ORNAMENT_KIT), 0, "a plain tentacle returns no kit");

  const worn = player();
  const wornItem = new core.Item(I.ABYSSAL_TENTACLE_OR_, 1);
  worn.getEquipment().setItem(core.Equipment.WEAPON_SLOT, wornItem);
  const wornClick = click(worn, worn.getEquipment(), core.Equipment.WEAPON_SLOT, "Dissolve");
  assert.equal(wornClick.event.handled, false);
  assert.equal(wornClick.item.getId(), I.ABYSSAL_TENTACLE_OR_);
  assert.equal(core.MultiChatboxPrompt.getPending(worn), null);
});

test("Change-Style swaps every Trailblazer tool form in the inventory and worn, directly or under Options", (t) => {
  const update = t.mock.method(core.BonusManager, "update");
  for (const pair of TOOL_PAIRS) {
    for (const id of pair) {
      const other = id === pair[0] ? pair[1] : pair[0];
      const oldName = core.CacheDefinitions.getItem(id).name;

      const p = player();
      const item = new core.Item(id, 1, { marker: id });
      p.getInventory().setItem(0, item);
      const def = core.CacheDefinitions.getItem(id);
      const result = def.inventoryActions.includes("Change-Style")
        ? click(p, p.getInventory(), 0, "Change-Style")
        : click(p, p.getInventory(), 0, "Options", "Change-Style");
      assert.equal(result.handled, true, `${id} inventory Change-Style`);
      assert.equal(item.getId(), other, `${id} -> ${other}`);
      assert.deepEqual(item.getMeta(), { marker: id }, `${id} keeps metadata`);
      assert.equal(p.messages.at(-1), `You change the style of your ${oldName}.`);

      const w = player();
      const wornItem = new core.Item(id, 1, { marker: id });
      w.getEquipment().setItem(core.Equipment.WEAPON_SLOT, wornItem);
      const worn = click(w, w.getEquipment(), core.Equipment.WEAPON_SLOT, "Change-Style");
      assert.equal(worn.handled, true, `${id} worn Change-Style`);
      assert.equal(wornItem.getId(), other);
      assert.deepEqual(wornItem.getMeta(), { marker: id });
      assert.equal(w.messages.at(-1), `You change the style of your ${oldName}.`);
    }
  }
  assert.ok(update.mock.callCount() >= TOOL_PAIRS.length * 2, "worn swaps recalculate bonuses");
});

test("infernal tools Toggle from the inventory Options submenu, charged or uncharged, (or) forms too", () => {
  for (const tool of INFERNALS.filter((entry) => entry.attr)) {
    for (const id of tool.ids) {
      const p = player();
      p.getInventory().setItem(0, new core.Item(id, 1));
      assert.notEqual(p.getAttribute(tool.attr), false, `${id} starts on`);
      const off = click(p, p.getInventory(), 0, "Options", "Toggle");
      assert.equal(off.handled, true, `${id} Options Toggle`);
      assert.equal(p.getAttribute(tool.attr), false);
      assert.match(p.messages.at(-1), /will no longer/);
      const on = click(p, p.getInventory(), 0, "Options", "Toggle");
      assert.equal(on.handled, true);
      assert.equal(p.getAttribute(tool.attr), true);
      assert.doesNotMatch(p.messages.at(-1), /no longer/);
    }
  }
});

test("Dismantle kit reverts Abyssal whip (or) and Abyssal tentacle (or) and returns the Shattered relics variety ornament kit", () => {
  for (const [ornamented, plain] of [[26482, I.ABYSSAL_WHIP], [I.ABYSSAL_TENTACLE_OR_, I.ABYSSAL_TENTACLE]]) {
    const p = player();
    const item = new core.Item(ornamented, 1, { marker: ornamented });
    p.getInventory().setItem(0, item);
    assert.ok(core.CacheDefinitions.getItem(ornamented).inventoryActions.includes("Dismantle kit"), `${ornamented} has Dismantle kit`);
    const result = click(p, p.getInventory(), 0, "Dismantle kit");
    assert.equal(result.handled, true, `${ornamented} Dismantle kit handled`);
    assert.equal(item.getId(), plain, `${ornamented} -> ${plain}`);
    assert.deepEqual(item.getMeta(), { marker: ornamented }, "metadata survives");
    assert.equal(p.getInventory().getAmount(I.SHATTERED_RELICS_VARIETY_ORNAMENT_KIT), 1, "the kit returns");
  }
});
