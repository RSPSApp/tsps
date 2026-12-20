// Run after `yarn build`: node --test tests/worn-option-names.test.cjs
// Issue 8068: a worn click (IF_BUTTON) carries no option text, so catch-all item hooks matching
// `event.option` (toxic staff Check, ring of endurance Check, music cape Teleport/Trim) never ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const ToxicStaff = require("../plugins/items/ToxicStaffOfTheDead.plugin");
const RingOfEndurance = require("../plugins/items/RingOfEndurance.plugin");

const WORN_OPTION_PARAM = 451;
let core = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  ToxicStaff.register(PluginManager.createApi("ToxicStaffOfTheDead"));
  RingOfEndurance.register(PluginManager.createApi("RingOfEndurance"));
});

function actor() {
  const player = new Player(null, new core.Location(3200, 3200, 0));
  player.setIndex(3000 + Math.floor(Math.random() * 1000));
  player.setUsername("worn-option-test");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  const messages = [];
  player.sendMessage = (message) => messages.push(message);
  return { player, messages };
}

/** The click type of a worn option: op 2 is the first worn option (param 451). */
function wornClickType(itemId, option) {
  const params = core.CacheDefinitions.getItem(itemId).params;
  for (let index = 0; index < 8; index++) {
    if (params?.get?.(WORN_OPTION_PARAM + index) === option) return 2 + index;
  }
  throw new Error(`${itemId} has no worn option ${option}`);
}

/** The event NetworkBuilder emits for an equipment-tab click: no option text. */
function wornClick(player, slot, itemId, clickType, option) {
  const item = new core.Item(itemId, 1);
  player.getEquipment().getItems()[slot] = item;
  const event = {
    player, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, item, itemId, slot,
    clickType, option, handled: false,
  };
  PluginManager.emitItemAction(event);
  return event;
}

test("worn Check on a toxic staff of the dead answers as the inventory Check does", () => {
  const { player, messages } = actor();
  const staff = core.ItemIdentifiers.TOXIC_STAFF_OF_THE_DEAD;
  const event = wornClick(player, core.Equipment.WEAPON_SLOT, staff, wornClickType(staff, "Check"));
  assert.equal(event.option, "Check");
  assert.equal(event.handled, true);
  assert.match(messages.join("\n"), /^Your toxic staff has [\d,]+ charges left\.$/m);
});

test("worn Check on a ring of endurance answers as the inventory Check does", () => {
  const { player, messages } = actor();
  const ring = core.ItemIdentifiers.RING_OF_ENDURANCE;
  const event = wornClick(player, core.Equipment.RING_SLOT, ring, wornClickType(ring, "Check"));
  assert.equal(event.handled, true);
  assert.match(messages.join("\n"), /^Your Ring of endurance is charged with [\d,]+ charges\.$/m);
});

test("Remove stays unnamed, and an option the click already names is kept", () => {
  const { player } = actor();
  const staff = core.ItemIdentifiers.TOXIC_STAFF_OF_THE_DEAD;
  const remove = wornClick(player, core.Equipment.WEAPON_SLOT, staff, 1);
  assert.equal(remove.option, undefined);
  assert.equal(remove.handled, false);
  const named = wornClick(player, core.Equipment.WEAPON_SLOT, staff, wornClickType(staff, "Check"), "Custom");
  assert.equal(named.option, "Custom");
});
