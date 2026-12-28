// From server/: node --test tests/slayer-task-variants.test.cjs (after yarn build).
//
// Monsters that count for a task other than the one their cache param names (docs/slayer.md). A whole world: every
// plugin loaded, a real player and World.process ticks, a hit through the engine's own queue, its own death task.
// - Wiki, Slayer task/Ogres: mogres, zogres and skogres count.
// - Wiki, Slayer task/Ghosts: death wings and revenants count.
// - Wiki, Frenzied ice troll male, female, runt and grunt: a Trolls task.
// - Wiki, Slayer task/Hellhounds: the skeleton hellhounds of In Search of the Myreque, Vet'ion and Calvar'ion count;
//   the Nightmare Zone's, which has the same name, and revenant hellhounds don't.
// - Wiki, Revenants: the Wilderness weapons' task rate "is not applied if the player is assigned ghosts".
// - Wiki, Slayer task/Araxytes: the Dreadborn Araxyte counts.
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
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");

/** The Slayer Tower's middle floor. */
const AT = [3420, 3560, 1];
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const COUNTED = {
  Ogres: [...range(866, 879), 2592, 15230, 15232],
  Ghosts: [509, 7881, ...range(7931, 7940), 11246],
  Trolls: range(5823, 5826),
  Hellhounds: [5054, 6613, 6614, 12107, 12108],
  Araxytes: [13680],
};
/** The Slayer experience of the monsters whose own is not their hitpoints (docs/slayer.md, Kills). */
const RECORDED_XP = require("../plugins/skills/slayer/slayer-recorded-xp.json").npcs;

let core, api;
const deaths = [], placed = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("TaskVariantsTest");
  api.onNpcDeath((event) => deaths.push(event));
  api.onCustomEvent("npc-drops:place", (event) => placed.push(event));
  core.RegionManager.loadMapFiles(AT[0], AT[1], true);
});
after(() => PM.emitServerShutdown({}));

const taskId = (name) => [...Data.get().taskById.values()].find((task) => task.displayName === name).id;
const varp = (player, name) => player.getPacketSender().getVarp(CacheDefinitions.getVarpId(name));
/** The stored total, with its tenths; getExperience gives whole experience. */
const slayerXp = (player) => player.getSkillManager().getSkills().getExperiences()[core.Skill.SLAYER.getIndex()];

function fighter(t) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`variants${fighter.count = (fighter.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...AT));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  player.setAutoRetaliate(false);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
    player.getCombat().forgetFights();
  });
  return player;
}

function assign(player, task) {
  for (const [name, value] of [["slayer_target", taskId(task)], ["slayer_count", 50], ["slayer_count_original", 50]]) {
    player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
  }
}

function tick(player) {
  if (!player.isDyingReturn()) player.setHitpoints(99);
  core.World.process();
}

/** One kill of NPC `id` with 50 of `task` left: the kills it took off the task and the Slayer experience it gave. */
function kill(player, task, id) {
  assign(player, task);
  const xp = slayerXp(player);
  const npc = api.spawnNpc({ id, x: AT[0] + 1, y: AT[1], z: AT[2], wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  npc.setFlag("combat:no-regen");
  tick(player);
  // Four times its hitpoints: zogres and skogres take a quarter of a punch.
  CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player), { delay: 0, damage: npc.getHitpoints() * 4, rollAccuracy: false }));
  const died = () => deaths.some((event) => event.npc === npc);
  for (let i = 0; i < 40 && !died(); i++) tick(player);
  assert.ok(died(), `${id} died`);
  // A sea mogre leaves a body to harvest where it died.
  if (npc.isRegistered()) api.removeNpc(npc);
  return { id, kills: 50 - varp(player, "slayer_count"), xp: Math.round((slayerXp(player) - xp) * 10) / 10 };
}

for (const [task, ids] of Object.entries(COUNTED)) {
  test(`${task}: every variant takes one off the task and gives its Slayer experience`, (t) => {
    const player = fighter(t);
    const expected = ids.map((id) => {
      const definition = core.NpcDefinition.forId(id);
      return { id, kills: 1, xp: RECORDED_XP[id]?.xp ?? definition.getSlayerXp() ?? definition.getHitpoints() };
    });
    assert.deepEqual(ids.map((id) => kill(player, task, id)), expected);
  });
}

test("the Nightmare Zone's skeleton hellhound and a revenant hellhound don't count for Hellhounds", (t) => {
  const player = fighter(t);
  const [quest, nightmareZone, revenant] = [5054, 6387, 7935];
  assert.equal(CacheDefinitions.getNpc(nightmareZone).name, CacheDefinitions.getNpc(quest).name, "the same name");
  for (const id of [nightmareZone, revenant]) assert.deepEqual(kill(player, "Hellhounds", id), { id, kills: 0, xp: 0 });
});

test("the variants still count for the task their param names", (t) => {
  const player = fighter(t);
  for (const [task, id] of [["Zombies", 866], ["Skeletons", 872], ["Skeletons", 6613], ["Mogres", 2592], ["Revenants", 7931], ["Bats", 509]]) {
    assert.equal(kill(player, task, id).kills, 1, `${id} for ${task}`);
  }
});

test("a Ghosts task doesn't give a revenant the Wilderness weapons' task rate; a Revenants task does", (t) => {
  const REVENANT_DRAGON = 7940;
  const UNIQUES = [22557, 22547, 22552, 22542];
  // Every roll: under the unique table's chance on task (1 in 1,067), over its chance off task (1 in 5,333).
  t.mock.method(Math, "random", () => 0.0005);
  const uniqueOn = (task) => {
    placed.length = 0;
    assert.equal(kill(fighter(t), task, REVENANT_DRAGON).kills, task === "Bats" ? 0 : 1, task);
    const drops = placed.filter((event) => event.npcId === REVENANT_DRAGON).flatMap((event) => event.drops);
    assert.ok(drops.length > 0, `${task}: the revenant's loot`);
    return drops.some((drop) => UNIQUES.includes(drop.itemId));
  };
  assert.deepEqual(["Revenants", "Ghosts", "Bats"].map(uniqueOn), [true, false, false]);
});

test("no league master gives a task whose only reachable monsters are at sea", (t) => {
  const [MISTHALIN, KARAMJA, ASGARNIA, KANDARIN] = [1, 2, 3, 4];
  const [VANNAKA, MAZCHNA] = ["Vannaka", "Mazchna"].map(Data.masterForNpcName);
  const player = fighter(t);
  api.onCustomEvent("quest:is-complete", (request) => {
    if (request.player === player && request.key === "skippy_and_the_mogres") request.complete = true;
  });
  let league = null;
  api.onCustomEvent("league:profile", (query) => { if (query.player === player) query.league = league; });
  const offers = (master, task, areas) => {
    player.setAttribute("league:areas", areas);
    const entry = master.tasks.find((row) => row.task.id === taskId(task));
    return Tasks.eligible(player, master, entry, new Set());
  };
  for (league of [2, 4, 5, 6]) {
    assert.equal(offers(VANNAKA, "Ogres", [MISTHALIN, KARAMJA]), false, `${league}: the sea mogres off Karamja`);
    assert.equal(offers(VANNAKA, "Ogres", [MISTHALIN, KARAMJA, KANDARIN]), true, `${league}: Kandarin's ogres`);
    assert.equal(offers(MAZCHNA, "Mogres", [MISTHALIN, KARAMJA]), false, `${league}: only sea mogres there`);
    assert.equal(offers(MAZCHNA, "Mogres", [MISTHALIN, ASGARNIA]), true, `${league}: Mudskipper Point's mogres`);
  }
  league = null;
  assert.equal(offers(VANNAKA, "Ogres", []), true, "outside a league");
});

test("a league master gives Molanisks only with Misthalin, where the bell calls them off the walls", (t) => {
  const [MISTHALIN, KARAMJA, ASGARNIA] = [1, 2, 3];
  const vannaka = Data.masterForNpcName("Vannaka");
  const player = fighter(t);
  api.onCustomEvent("quest:is-complete", (request) => {
    if (request.player === player && request.key === "death_to_the_dorgeshuun") request.complete = true;
  });
  let league = null;
  api.onCustomEvent("league:profile", (query) => { if (query.player === player) query.league = league; });
  const entry = vannaka.tasks.find((row) => row.task.id === taskId("Molanisks"));
  const offered = (areas) => {
    player.setAttribute("league:areas", areas);
    return Tasks.eligible(player, vannaka, entry, new Set());
  };
  for (league of [2, 4, 5, 6]) {
    assert.equal(offered([MISTHALIN]), league !== 6, `${league}: with Misthalin, which Demonic Pacts (6) never opens`);
    assert.equal(offered([KARAMJA, ASGARNIA]), false, `${league}: without it`);
  }
  league = null;
  assert.equal(offered([]), true, "outside a league");
});

test("the tasks keep the Slayer level they need", () => {
  assert.deepEqual(Object.keys(COUNTED).map((task) => Data.taskLevel(taskId(task))), [1, 1, 1, 1, 92]);
});
