// Run after `yarn build`: node --test tests/crab-claw-refusal.test.cjs
// Wiki Claws: players cannot wear claws whilst having a crab claw
// equipped; attempting to do so states "You need to remove your claw
// first." No code refused it. Real dispatch: every plugin loaded, real
// players, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("crab-claw-refusal");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

let core, next = 9970;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tryEquip(itemId, levels) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("crabclaw" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  try {
    const skills = player.getSkillManager();
    for (const skill of core.Skill.values()) { skills.setMaxLevels(skill, 99, false); skills.setCurrentLevels(skill, 99, false); }
    for (const [name, level] of Object.entries(levels)) {
      skills.setMaxLevels(core.Skill[name], level, false);
      skills.setCurrentLevels(core.Skill[name], level, false);
    }
    player.getInventory().add(new core.Item(itemId, 1));
    EquipPacketListener.equip(player, itemId, 0, 3214);
    const worn = player.getEquipment().getItems().map(i => i?.getId?.() ?? 0);
    return worn.includes(itemId);
  } finally {
    player.setRegistered(false);
    core.World.getPlayers().remove(player);
    try { core.TaskManager.cancelTasks(player); } catch {}
  }
}

test("claw weapons refuse while a crab claw is worn, with the Wiki line", () => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("crabclaw" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  try {
    const skills = player.getSkillManager();
    for (const skill of core.Skill.values()) { skills.setMaxLevels(skill, 99, false); skills.setCurrentLevels(skill, 99, false); }
    const sent = [];
    const sender = player.getPacketSender();
    const original = sender.sendMessage.bind(sender);
    sender.sendMessage = (message) => { sent.push(message); return original(message); };
    try {
      const inventory = player.getInventory();
      inventory.add(new core.Item(core.ItemIdentifiers.CRAB_CLAW, 1));
      inventory.add(new core.Item(13652, 1)); // dragon claws
      EquipPacketListener.equip(player, core.ItemIdentifiers.CRAB_CLAW, 0, 3214);
      assert.equal(player.getEquipment().get(core.Equipment.HANDS_SLOT)?.getId?.(), core.ItemIdentifiers.CRAB_CLAW, "crab claw worn");
      const clawSlot = inventory.getSlotForItemId(13652);
      EquipPacketListener.equip(player, 13652, clawSlot, 3214);
      assert.notEqual(player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.(), 13652, "dragon claws refused");
      assert.ok(sent.includes("You need to remove your claw first."), "Wiki refusal line sent");
      // Without the crab claw the same claws go on.
      inventory.add(new core.Item(13652, 1));
      const bare = new Player(new PlayerSession(channel));
      bare.setIndex(next++);
      bare.setUsername("crabclaw" + next);
      bare.setRegistered(true);
      bare.setAttribute("bot-skip-persistence", true);
      bare.setLocation(new core.Location(3240, 3199, 0));
      bare.needsPlacement = false;
      core.World.getPlayers().add(bare);
      try {
        const bareSkills = bare.getSkillManager();
        for (const skill of core.Skill.values()) { bareSkills.setMaxLevels(skill, 99, false); bareSkills.setCurrentLevels(skill, 99, false); }
        const bareSent = [];
        const bareSender = bare.getPacketSender();
        const bareOriginal = bareSender.sendMessage.bind(bareSender);
        bareSender.sendMessage = (message) => { bareSent.push(message); return bareOriginal(message); };
        try {
          bare.getInventory().add(new core.Item(13652, 1));
          EquipPacketListener.equip(bare, 13652, 0, 3214);
          assert.equal(bare.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.(), 13652, "dragon claws equip with bare hands");
          bare.getInventory().add(new core.Item(core.ItemIdentifiers.CRAB_CLAW, 1));
          EquipPacketListener.equip(bare, core.ItemIdentifiers.CRAB_CLAW, bare.getInventory().getSlotForItemId(core.ItemIdentifiers.CRAB_CLAW), 3214);
          assert.notEqual(bare.getEquipment().get(core.Equipment.HANDS_SLOT)?.getId?.(), core.ItemIdentifiers.CRAB_CLAW, "crab claw refused over wielded claws");
          assert.ok(bareSent.includes("You need to remove your claws first."), "reverse Wiki refusal line sent");
        } finally {
          bareSender.sendMessage = bareOriginal;
        }
      } finally {
        bare.setRegistered(false);
        core.World.getPlayers().remove(bare);
        try { core.TaskManager.cancelTasks(bare); } catch {}
      }
    } finally {
      sender.sendMessage = original;
    }
  } finally {
    player.setRegistered(false);
    core.World.getPlayers().remove(player);
    try { core.TaskManager.cancelTasks(player); } catch {}
  }
});
