// Run after `yarn build`: node --test tests/deadman-perks.test.cjs
// Deadman's prayers without Defence, kept God Wars kill count, Pest Control points and pyramid top price.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const attach = require("../plugins/modes/deadman/Perks.DeadmanMode");

let core;
let next = 9700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, profile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`perks${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

test("a Deadman character uses Rigour with 1 Defence; a main character doesn't", (t) => {
  for (const [profile, expected] of [["deadman", true], ["main", false]]) {
    const player = character(t, profile);
    const skills = player.getSkillManager();
    skills.setMaxLevel(core.Skill.PRAYER, 99);
    skills.setCurrentLevel(core.Skill.PRAYER, 99);
    assert.equal(skills.getMaxLevel(core.Skill.DEFENCE), 1);
    player.setAttribute("prayer:rigour-unlocked", true);
    PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.RIGOUR);
    assert.equal(PrayerHandler.isActivated(player, PrayerHandler.RIGOUR) === true, expected, profile);
  }
});

test("a Deadman character wears a Nightmare staff without the Hitpoints level; a main character doesn't", (t) => {
  for (const [profile, expected] of [["deadman", true], ["main", false]]) {
    const player = character(t, profile);
    const skills = player.getSkillManager();
    skills.setMaxLevel(core.Skill.HITPOINTS, 10);
    skills.setMaxLevel(core.Skill.MAGIC, 99);
    for (const id of [24422, 24423, 24424, 24425]) {
      assert.equal(core.EquipmentRequirements.meets(player, new core.Item(id).getDefinition()), expected, `${profile} ${id}`);
    }
    // Only the Hitpoints requirement goes.
    skills.setMaxLevel(core.Skill.MAGIC, 1);
    assert.equal(core.EquipmentRequirements.meets(player, new core.Item(24422).getDefinition()), false);
  }
});

test("the Elite Void Knight offers a Deadman character the upgrade without the diary", (t) => {
  for (const [profile, offered] of [["deadman", true], ["main", false]]) {
    const player = character(t, profile);
    const npc = core.NPC.create(5513, new core.Location(3200, 3201, 0));
    PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), definition: npc.getDefinition(), clickType: 1, handled: false });
    const lines = [];
    const manager = player.getDialogueManager();
    for (let i = 0; i < 10 && manager.isActive(); i++) {
      const current = manager.getCurrent();
      if (current instanceof NpcDialogue) lines.push(current.getText());
      manager.advance();
    }
    assert.equal(/Do you wish me to upgrade/.test(lines.join(" ")), offered, `${profile}: ${lines.join(" ")}`);
  }
});

function answer(enabled, name, query) {
  const custom = {};
  attach({ getPluginConfig: () => enabled, onPlayerLogin: () => {}, onCustomEvent: (event, handler) => (custom[event] = handler) });
  custom[name]?.(query);
  return query;
}

test("kill count, Pest Control points and the pyramid top price change for a Deadman character only", () => {
  const deadman = { getProfile: () => "deadman" }, main = { getProfile: () => "main" };
  assert.equal(answer(true, "godwars:keep-essence", { player: deadman, keep: false }).keep, true);
  assert.equal(answer(true, "godwars:keep-essence", { player: main, keep: false }).keep, false);
  assert.equal(answer(true, "minigame:points", { player: deadman, minigame: "pest-control", points: 3 }).points, 12);
  assert.equal(answer(true, "minigame:points", { player: deadman, minigame: "barbarian-assault", points: 3 }).points, 3);
  assert.equal(answer(true, "minigame:points", { player: main, minigame: "pest-control", points: 3 }).points, 3);
  assert.equal(answer(true, "pyramid-plunder:top-price", { player: deadman, coins: 10000 }).coins, 30000);
  assert.equal(answer(true, "pyramid-plunder:top-price", { player: main, coins: 10000 }).coins, 10000);
  assert.equal(answer(false, "pyramid-plunder:top-price", { player: deadman, coins: 10000 }).coins, 10000);
});

test("login sends a Deadman character the prayer book's no-Defence varbit", () => {
  let login;
  attach({ getPluginConfig: () => true, onPlayerLogin: (handler) => (login = handler), onCustomEvent: () => {} });
  for (const [profile, expected] of [["deadman", [[10949, 1]]], ["main", []]]) {
    const sent = [];
    login({ player: { getProfile: () => profile, getPacketSender: () => ({ sendVarbit: (...args) => sent.push(args) }) } });
    assert.deepEqual(sent, expected);
  }
});
