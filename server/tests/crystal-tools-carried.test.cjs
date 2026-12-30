// Run after `yarn build`: node --test tests/crystal-tools-carried.test.cjs
// Carried crystal tools still mine and chop without Song of the Elves if the
// pickers accept them: the equip gate stops wielding, but a tool carried in
// the pack was picked anyway. The Mining and Woodcutting tool pickers now
// skip any tool quest:can-equip refuses, as preset validation does. Real
// plugins, real players, the real pickers.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("crystal-tools-carried");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Mining = require("../plugins/skills/Mining.plugin");
const Woodcutting = require("../plugins/skills/Woodcutting.plugin");
const { _test: Canoes } = require("../plugins/world/Canoes.plugin");

let core, next = 9970, sote;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  const quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
  sote = quests.find((q) => q.key === "song_of_the_elves");
  assert.ok(sote, "Song of the Elves is registered");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { completeSote = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("crystaltools" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) { skills.setMaxLevels(skill, 99, false); skills.setCurrentLevels(skill, 99, false); }
  if (completeSote) sote.setStage(player, sote.completionValue);
  t.after(() => {
    player.setRegistered(false);
    core.World.getPlayers().remove(player);
    try { core.TaskManager.cancelTasks(player); } catch {}
  });
  return player;
}

test("without Song of the Elves the pickers skip carried crystal tools", (t) => {
  const miner = actor(t);
  miner.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_PICKAXE, 1));
  miner.getInventory().add(new core.Item(core.ItemIdentifiers.DRAGON_PICKAXE, 1));
  assert.equal(Mining.findBestPickaxe(miner)?.id, core.ItemIdentifiers.DRAGON_PICKAXE,
    "crystal pickaxe skipped, dragon pickaxe chosen");
  miner.getInventory().deleteNumber(core.ItemIdentifiers.DRAGON_PICKAXE, 1);
  assert.equal(Mining.findBestPickaxe(miner), null, "crystal pickaxe alone is not usable");

  const chopper = actor(t);
  chopper.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_AXE, 1));
  chopper.getInventory().add(new core.Item(core.ItemIdentifiers.RUNE_AXE, 1));
  assert.equal(Woodcutting.findBestUsableAxe(chopper)?.id, core.ItemIdentifiers.RUNE_AXE,
    "crystal axe skipped, rune axe chosen");
  chopper.getInventory().deleteNumber(core.ItemIdentifiers.RUNE_AXE, 1);
  assert.equal(Woodcutting.findBestUsableAxe(chopper), null, "crystal axe alone is not usable");
});

test("with Song of the Elves complete the crystal tools are picked again", (t) => {
  const miner = actor(t, { completeSote: true });
  miner.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_PICKAXE, 1));
  miner.getInventory().add(new core.Item(core.ItemIdentifiers.DRAGON_PICKAXE, 1));
  assert.equal(Mining.findBestPickaxe(miner)?.id, core.ItemIdentifiers.CRYSTAL_PICKAXE);

  const chopper = actor(t, { completeSote: true });
  chopper.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_AXE, 1));
  chopper.getInventory().add(new core.Item(core.ItemIdentifiers.RUNE_AXE, 1));
  assert.equal(Woodcutting.findBestUsableAxe(chopper)?.id, core.ItemIdentifiers.CRYSTAL_AXE);
});

for (const variant of ["CRYSTAL_FELLING_AXE", "CRYSTAL_FELLING_AXE_INACTIVE_"]) {
  for (const location of ["inventory", "equipment"]) {
    test(`${variant} in ${location} is skipped until Song of the Elves is complete`, (t) => {
      const player = actor(t);
      const id = core.ItemIdentifiers[variant];
      const fallback = core.ItemIdentifiers.DRAGON_FELLING_AXE;
      const skills = player.getSkillManager();
      skills.setCurrentLevel(core.Skill.AGILITY, 50, false);
      skills.setCurrentLevel(core.Skill.WOODCUTTING, 71, false);
      if (location === "inventory") player.getInventory().add(new core.Item(id, 1));
      else player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
      player.getInventory().add(new core.Item(fallback, 1));
      assert.equal(Woodcutting.findBestUsableAxe(player)?.id, fallback);
      player.getInventory().deleteNumber(fallback, 1);
      assert.equal(Woodcutting.findBestUsableAxe(player), null);
      sote.setStage(player, sote.completionValue);
      assert.equal(Woodcutting.findBestUsableAxe(player)?.id, id);
      skills.setCurrentLevel(core.Skill.AGILITY, 49, false);
      assert.equal(Woodcutting.findBestUsableAxe(player), null);
    });
  }
}

for (const variant of ["CRYSTAL_FELLING_AXE", "CRYSTAL_FELLING_AXE_INACTIVE_"]) {
  test(`a stored ${variant} requires Song of the Elves for canoe use`, (t) => {
    const player = actor(t);
    const id = core.ItemIdentifiers[variant];
    const fallback = core.ItemIdentifiers.DRAGON_FELLING_AXE;
    player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 50, false);
    player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 71, false);
    const stored = { id, meta: {} };
    player.setAttribute("canoes:stored-axe", stored);
    player.getInventory().add(new core.Item(fallback, 1));

    assert.equal(Canoes.axeFor(player)?.id, fallback, "a usable carried axe wins");
    player.getInventory().deleteNumber(fallback, 1);
    assert.equal(Canoes.axeFor(player), null, "an ineligible stored axe alone is not usable");
    assert.deepEqual(player.getAttribute("canoes:stored-axe"), stored, "the stored axe remains retrievable");

    const readConfig = PM.getPluginConfig.bind(PM);
    const config = t.mock.method(PM, "getPluginConfig",
      (key, fallback) => key === "quests:equipment-requirements" ? false : readConfig(key, fallback));
    assert.equal(Canoes.axeFor(player)?.id, id, "quest requirements can be disabled");
    config.mock.restore();

    sote.setStage(player, sote.completionValue);
    assert.equal(Canoes.axeFor(player)?.id, id, "the stored axe is usable with the quest complete");
  });
}
