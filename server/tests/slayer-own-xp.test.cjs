// From server/: node --test tests/slayer-own-xp.test.cjs (after yarn build).
//
// A task kill gives the monster's own Slayer XP, not its hitpoints. Live's counter, varbit 13670 in tenths, on the tick of
// the kill: a suqah 107.6 (rsprox 241/911550 t8805), a wyrm 123 (241/900125 t601), a bronze dragon 125 (242/912119 t6036),
// a revenant dragon 182 (235/3387 t23), a giant spider 32 (241/911427 t3579), a hellhound its 116 hitpoints (237/4066 t17),
// a greater abyssal demon 4,200 (227/1885 t21085) and a Shadow Wyrm 3,190 (243/922394 t3695). Real players and NPCs, every
// plugin loaded; the kills go through the plugin's own death hook.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const RECORDED = require("../plugins/skills/slayer/slayer-recorded-xp.json").npcs;

const AT = [3420, 3560, 1];
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** The stored total, with its tenths; getExperience gives whole experience. */
const slayerXp = (player) => player.getSkillManager().getSkills().getExperiences()[core.Skill.SLAYER.getIndex()];

function slayer(t, task) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`ownxp${slayer.count = (slayer.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...AT));
  assert.ok(core.World.getPlayers().add(player));
  player.needsPlacement = false;
  player.setRegistered(true);
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  if (task) {
    const { id } = [...Data.get().taskById.values()].find((entry) => entry.displayName === task) ?? assert.fail(`no task ${task}`);
    for (const [name, value] of [["slayer_target", id], ["slayer_count", 50], ["slayer_count_original", 50]]) {
      player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
    }
  }
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
  });
  return player;
}

/** What a kill of this NPC gives the player. */
function kill(player, npcId) {
  const npc = core.NPC.create(npcId, player.getLocation().clone());
  npc.setHitpoints(0);
  const before = slayerXp(player);
  PM.emitNpcDeath({ killer: player, npc, npcId, definition: npc.getDefinition() });
  return Math.round((slayerXp(player) - before) * 10) / 10;
}

for (const [name, npcId, task, xp] of [
  ["a suqah", 787, "Suqahs", 107.6],
  ["a wyrm", 8611, "Wyrms", 123],
  ["a bronze dragon", 270, "Metal Dragons", 125],
  ["a revenant dragon, as recorded and not as the Wiki", 7940, "Revenants", 182],
  ["a giant spider, as recorded and not as the Wiki", 3018, "Spiders", 32],
  ["a hellhound, whose hitpoints it is", 105, "Hellhounds", 116],
  ["Vet'ion's second form, the one he dies in", 6612, "Skeletons", 624.6],
  ["a level 119 Scarab Mage", 11508, "Scabarites", 120],
  ["a Mining Guild dwarf with 18 hitpoints", 1406, "Dwarves", 18],
  ["a lava dragon", 6593, "Lava Dragons", 241.4],
  ["a Ruptura Araxyte", 13673, "Spiders", 58],
]) {
  test(`${name} gives ${xp} Slayer XP on task and none off it`, (t) => {
    assert.equal(kill(slayer(t, task), npcId), xp);
    assert.equal(kill(slayer(t, null), npcId), 0);
  });
}

test("a superior gives its own Slayer XP, once, on task or off", (t) => {
  for (const [npcId, task, xp] of [[7410, "Abyssal Demons", 4200], [10399, "Wyrms", 3190]]) {
    assert.equal(kill(slayer(t, task), npcId), xp);
    assert.equal(kill(slayer(t, null), npcId), xp);
  }
});

test("a monster without a value in the dump gives its hitpoints; one the dump gives 0 gives none", () => {
  const { killXp } = require("../plugins/skills/slayer/Experience.Slayer");
  const definition = (npcId) => core.NpcDefinition.forId(npcId);
  assert.equal(definition(690).getSlayerXp(), null);
  assert.equal(killXp(690, definition(690)), 65);
  assert.equal(killXp(5651, definition(5651)), 0);
});

test("the recorded values name the monsters they are for", () => {
  for (const [npcId, { name }] of Object.entries(RECORDED)) {
    const cached = CacheDefinitions.getNpc(Number(npcId)).name;
    assert.ok(name.toLowerCase().startsWith(cached.toLowerCase()), `${npcId}: ${name} is ${cached}`);
  }
});
