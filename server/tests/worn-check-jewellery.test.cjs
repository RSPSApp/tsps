// From server/: node --test tests/worn-check-jewellery.test.cjs (after yarn build).
// Issue #8087: the worn Check answers, clicked as the equipment tab sends it (no option name; the cache names it).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  for (const [name, file] of [
    ["BraceletOfClay", "items/BraceletOfClay.plugin"],
    ["Disease", "combat/Disease.plugin"],
    ["CastleWars", "minigames/CastleWars.plugin"],
    ["Runecrafting", "skills/Runecrafting.plugin"],
    ["Camulet", "items/Camulet.plugin"],
  ]) require(`../plugins/${file}`).register(PluginManager.createApi(name));
});

function wear(slot, itemId) {
  const player = new Player(null);
  const messages = [];
  player.setUsername("wornqa");
  player.getSession = () => ({ sendClientPacket: () => true });
  player.sendMessage = (text) => messages.push(text);
  player.getEquipment().setItem(slot, new core.Item(itemId, 1));
  const check = () => {
    const item = player.getEquipment().getItems()[slot];
    const event = { player, item, itemId, slot, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, clickType: 2, handled: false };
    PluginManager.emitItemAction(event);
    assert.equal(event.handled, true, `item ${itemId}`);
    return messages.at(-1);
  };
  return { player, check };
}

test("worn Check says the charges left", () => {
  const I = core.ItemIdentifiers;
  const hands = core.Equipment.HANDS_SLOT;
  const amulet = core.Equipment.AMULET_SLOT;
  const clay = wear(hands, I.BRACELET_OF_CLAY);
  assert.equal(clay.check(), "You can mine 28 more pieces of soft clay before your bracelet crumbles to dust.");
  clay.player.setAttribute("bracelet-of-clay:charges", 1);
  assert.equal(clay.check(), "You can mine 1 more piece of soft clay before your bracelet crumbles to dust.");
  assert.equal(wear(hands, 11088).check(), "Your inoculation bracelet can protect against 275 more points of disease damage.");
  for (const [itemId, left] of [[11079, "3 charges"], [11081, "2 charges"], [11083, "1 charge"]]) {
    assert.equal(wear(hands, itemId).check(), `Your Castle wars bracelet has ${left} left.`);
  }
  for (const [itemId, left] of [[11095, "5 charges"], [11097, "4 charges"], [11099, "3 charges"], [11101, "2 charges"], [11103, "1 charge"]]) {
    assert.equal(wear(hands, itemId).check(), `Your abyssal bracelet has ${left} left.`);
  }
  const camulet = wear(amulet, I.CAMULET);
  assert.equal(camulet.check(), "Your Camulet has 4 charges left.");
  camulet.player.setAttribute("camulet:charges", 0);
  assert.equal(camulet.check(), "Your Camulet has no charges left.<br>You can recharge it by applying camel dung.");
  camulet.player.setAttribute("quest.enakhras_lament.camulet-unlimited", 1);
  assert.equal(camulet.check(), "The Camulet has unlimited charges.");
});
