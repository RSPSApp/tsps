// Run after `yarn build`: node --test tests/priest-in-peril-guardian.test.cjs
//
// The guardian is immune to Magic, not to a ranged or melee weapon carrying a remembered
// autocast setting: an autocast spell survives switching to a bow (Autocasting.isActive is
// false without a staff), and the mausoleum Area must not read that remembered spell as a
// cast and refuse the Attack click.
//
// Real engine, as priest-in-peril-doors.test.cjs: every plugin loaded, real Players, real
// NPCs, the quest at stage 10 with the monks' request accepted, clicks through
// NPCOptionPacketListener and ordinary World ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core;
let nextIndex = 6100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3405, 9902);
  PluginManager.emitServerStartup({});
});

function fixture(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("pipguard" + nextIndex++);
  player.getSession().setPlayer(player);
  player.setLocation(new core.Location(3405, 9904, 0));
  player.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH,
    core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  player.setAutoRetaliate(false);
  assert.equal(core.World.getPlayers().add(player), true, "real player registered");
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "priest_in_peril");
  assert.ok(quest, "Priest in Peril is registered");
  player.setAttribute("priest-in-peril:door-answered", true);
  quest.setStage(player, 10);
  const dog = PluginManager.spawnNpc({ id: 3487, x: 3405, y: 9902, z: 0, wanderRadius: 0 }, "PIPGuardianTest");
  assert.ok(dog, "the temple guardian is spawned");
  const messages = [];
  player.sendMessage = (text) => messages.push(String(text));
  t.after(() => {
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    player.closeInterruptibleInterfaces();
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    core.World.getPlayers().remove(player);
    core.World.getNpcs().remove(dog);
    core.World.getRemoveNPCQueue().splice(0);
  });
  return { player, dog, quest, messages };
}

const tick = (count = 1) => { for (let i = 0; i < count; i++) core.World.process(); };
const attack = (player, npc) => new NPCOptionPacketListener().executeOption(
  player, npc.getIndex(), npc.getCurrentDefinition(player).getActions().indexOf("Attack") + 1);

test("a bow carrying a remembered autocast attacks the guardian; active Magic is still refused", (t) => {
  const { player, dog, messages } = fixture(t);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.YEW_SHORTBOW, 1));
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.MITHRIL_ARROW, 100));
  core.Autocasting.setAutocast(player, core.CombatSpells.WIND_STRIKE);
  assert.equal(player.getCombat().getAutocastSpell(), core.CombatSpells.WIND_STRIKE, "the spell is remembered");
  assert.equal(core.Autocasting.isActive(player), false, "without a staff it is not cast");
  messages.length = 0;
  tick(2);

  attack(player, dog);
  tick(2);
  assert.ok(player.getCombat().getTarget() === dog, "the ranged Attack target stands");
  assert.ok(!messages.includes("Your spells do not seem to affect it."), "no Magic refusal for the bow");

  player.getCombat().reset();
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR, 1));
  messages.length = 0;
  tick(2);
  attack(player, dog);
  tick(2);
  assert.ok(player.getCombat().getTarget() === dog, "melee with the remembered spell also stands");
  assert.ok(!messages.includes("Your spells do not seem to affect it."), "no Magic refusal for melee");

  player.getCombat().reset();
  player.getCombat().setAutocastSpell(null);
  messages.length = 0;
  tick(2);
  assert.equal(NPCOptionPacketListener.castSpell(player, dog.getIndex(), core.CombatSpells.WIND_STRIKE.spellId()), true,
    "the real spell-on-NPC producer starts the hand cast");
  tick(2);
  assert.ok(player.getCombat().getTarget() === null, "a hand cast cannot attack the guardian");
  assert.ok(messages.includes("Your spells do not seem to affect it."));
  player.getCombat().setCastSpell(null);

  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.STAFF_OF_FIRE, 1));
  core.Autocasting.setAutocast(player, core.CombatSpells.WIND_STRIKE);
  assert.equal(core.Autocasting.isActive(player), true, "with a staff the autocast is active");
  messages.length = 0;
  tick(2);
  attack(player, dog);
  tick(2);
  assert.ok(player.getCombat().getTarget() === null, "active Magic cannot attack the guardian");
  assert.ok(messages.includes("Your spells do not seem to affect it."));
});
