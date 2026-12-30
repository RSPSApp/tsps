// Run after `yarn build`: node --test tests/pest-control-teleport-refusal.test.cjs
// A teleport attempt during a Pest Control match is refused with a message
// box, "The Void Knight's magic seems to block your teleport!" (rsprox 4031:
// the Ardougne cape teleport clicked mid-match). Harness as in
// pest-control-leave.test.cjs, but capturing the onCanTeleport handler.
"use strict";
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");
const plugin = require("../plugins/minigames/PestControl.plugin");

let canTeleport = null;
const api = {
  core: PluginManager.getCoreApi(),
  registerShopCurrency() {},
  persistAttribute() {},
  emitCustomEvent() {},
  registerDefinitionSource() {},
  registerNpcCombatMethodProvider() {},
  onServerStartup() {},
  getAreaManager: () => ({ areas: [] }),
  getObjectManager: () => ObjectManager,
  getRegionManager: () => RegionManager,
  getWorld: () => World,
  onPlayerLogin() {},
  onObjectInteraction() {},
  onNpcInteraction() {},
  onItemOnNpc() {},
  onInterfaceActionButton() {},
  onCustomEvent() {},
  onCanAttack() {},
  onPlayerDealtDamage() {},
  onNpcDeath() {},
  onPlayerBeforeDeath() {},
  onPlayerDeath() {},
  onShouldDropItemsOnDeath() {},
  onCanTeleport(handler) { canTeleport = handler; },
  onSpellDisabled() {},
  onItemAction() {},
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  RegionManager.loadMapFiles(2656, 2592);
  plugin.register(api);
});

function realPlayer(location) {
  const player = new Player(null);
  const sent = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return sender; } });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.push(["sendMessage", text]);
  player.setLocation(location.clone());
  for (const skill of Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, 99, false);
    player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  return { player, sent };
}

test("a teleport attempt in a match is refused with the Void Knight message box (rsprox 4031)", () => {
  assert.equal(typeof canTeleport, "function", "the plugin registered onCanTeleport");
  const boat = plugin._test.BOATS.find((entry) => entry.key === "novice");
  const { player, sent } = realPlayer(boat.waitingLocation);
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  try {
    sent.length = 0;
    const event = { player, allow: true };
    canTeleport(event);
    assert.equal(event.allow, false, "the teleport is refused");
    const dialogue = player.getDialogueManager().getCurrent();
    assert.equal(dialogue?.constructor?.name, "StatementDialogue", "a message box opens (229:3 text, 229:4 Continue), not just a chat line");
    assert.equal(dialogue.getText(), "The Void Knight's magic seems to block your teleport!");
    player.getDialogueManager().advance();
    assert.equal(player.getDialogueManager().getCurrent(), undefined, "Continue dismisses the box");
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("a player outside a match may teleport", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "novice");
  const { player, sent } = realPlayer(boat.waitingLocation);
  sent.length = 0;
  const event = { player, allow: true };
  canTeleport(event);
  assert.equal(event.allow, true);
  assert.equal(player.getDialogueManager().getCurrent(), undefined, "no box opens outside a match");
});
