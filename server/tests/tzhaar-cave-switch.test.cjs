// A fresh PluginManager without Pets: the exchange must not take payment for an unavailable roll.
const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM, resolvePluginEnabled } = require("../dist/plugins/PluginManager");
const Exchange = require("../plugins/minigames/tzhaar/FireCapeExchange.TzhaarFightCaves");

test("Pets disabled in this world removes the bargain and rejects a late confirmation", () => {
  const { switches, defaultEnabled } = PM.parsePluginSwitches({ plugins: { Pets: false, TzhaarFightCaves: true } });
  assert.equal(resolvePluginEnabled(switches, defaultEnabled, "Pets", "Pets", true), false);
  assert.equal(resolvePluginEnabled(switches, defaultEnabled, "TzhaarFightCaves", "TzhaarFightCaves", true), true);
  const api = PM.createApi("TzhaarFightCaves");
  Exchange(api);
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const player = new Player(new PlayerSession(null));
  const cape = api.core.ItemIdentifiers.FIRE_CAPE;
  player.getInventory().setItem(0, new api.core.Item(cape, 1));
  const event = { player, definition: { getName: () => "TzHaar-Mej-Jal" },
    text: "If the player does not own the pet:", option: "Yes, I know I won't get my cape back." };
  assert.equal(Exchange.answerCondition(event), false);
  PM.emitCustomEvent("npc-dialogue:choice", event);
  assert.equal(event.end, true);
  assert.equal(player.getInventory().getAmount(cape), 1);
});
