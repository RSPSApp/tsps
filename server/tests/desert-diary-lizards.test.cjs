// From server/: node --test tests/desert-diary-lizards.test.cjs (after yarn build).
//
// "Slay a desert lizard" (Desert Diary, medium) with every plugin loaded and the lizards as they stand in the world: hit
// down to where the ice cooler works, finished with it through the client's packet, and dead by the engine's own task.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("desert-diary-lizards");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const Data = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const TASK = "slay-a-desert-lizard";
const ICE_COOLER = 6696;
/** The Kharidian Desert's lizards, one row a kind of monster: 459 to 461 are the green, yellow and orange Desert Lizard. */
const LIZARDS = [[458, "Lizard"], [459, "Desert Lizard"], [460, "Desert Lizard"], [461, "Desert Lizard"], [462, "Small Lizard"], [463, "Small Lizard"]];

let core, api;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("DesertLizardTest");
});
after(() => PM.emitServerShutdown({}));

const done = (player) => Progress.doneTasks(player, Data.BY_KEY.get("desert")).has(TASK);

function hunter(t, x, y) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`lizards${hunter.count = (hunter.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(x, y, 0));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  player.getInventory().add(new core.Item(ICE_COOLER, 1), false);
  player.setAutoRetaliate(false);
  player.lines = [];
  const say = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (line) => { player.lines.push(String(line)); return say(line); });
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  return player;
}

function tick(player, n = 1) {
  for (let i = 0; i < n; i++) {
    player.setHitpoints(99);
    core.World.process();
  }
}

for (const [id, name] of LIZARDS) {
  test(`${name} (${id}), finished with an ice cooler, gives the task as it dies`, (t) => {
    const at = SPAWNS.find((spawn) => spawn.id === id);
    core.RegionManager.loadMapFiles(at.x, at.y, true);
    const player = hunter(t, at.x - 1, at.y);
    const npc = api.spawnNpc({ id, x: at.x, y: at.y, z: 0, wanderRadius: 0 });
    npc.__skipDefaultRespawn = true;
    t.after(() => { if (npc.isRegistered()) api.removeNpc(npc); });
    tick(player);
    assert.equal(npc.getCurrentDefinition(player).getName(), name);
    CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player), { delay: 0, damage: npc.getHitpoints() - 1, rollAccuracy: false }));
    tick(player, 2);
    assert.equal(npc.getHitpoints(), 1);
    assert.equal(done(player), false, "not before it is dead");
    for (let i = 0; i < 10 && !npc.isDyingFunction(); i++) {
      const next = npc.getLocation();
      player.moveTo(new core.Location(next.getX() - 1, next.getY(), 0));
      tick(player);
      UseItemPacketListener.itemOnNpc(player, 0, npc.getIndex(), ICE_COOLER, player.getInventory().getSlotForItemId(ICE_COOLER));
    }
    assert.ok(npc.isDyingFunction(), "finished");
    for (let i = 0; i < 30 && npc.isRegistered(); i++) tick(player);
    assert.equal(done(player), true);
    assert.equal(player.lines.filter((line) => /completed a medium task in the Desert area/.test(line)).length, 1);
  });
}
