// From server/: node --test tests/cerberus-winch-respawn.test.cjs (after yarn build).
//
// The Iron Winch and the Key Master while Cerberus is dead: they go by the player's task, not by whether she
// is there. A whole world: every plugin loaded, real players and World.process ticks, the winch turned as a client
// turns it, her own death and respawn.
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
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const Lair = require("../plugins/bosses/cerberus/Lair.Cerberus");

const WINCH = 23104, CERBERUS = 5863;
const REFUSED = "You need a hellhound or Cerberus Slayer task to fight Cerberus.";

let core, api, click;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("CerberusWinchTest");
  click = new ObjectActionPacketListener();
  for (const { def } of Lair.arenas) {
    core.RegionManager.loadMapFiles(def.winch[0], def.winch[1], true);
    core.RegionManager.loadMapFiles(def.entry[0], def.entry[1], true);
  }
});
after(() => PM.emitServerShutdown({}));

/** A player beside an arena's winch; `area` is a Konar task's Slayer area. */
function visitor(t, arena, { task = null, area = 0 } = {}) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`winch${visitor.count = (visitor.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...arena.def.outside));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setAutoRetaliate(false);
  if (task) {
    const id = [...Data.get().taskById.values()].find((entry) => entry.displayName === task).id;
    for (const [name, value] of [["slayer_target", id], ["slayer_count", 10], ["slayer_count_original", 10], ["slayer_area", area]]) {
      player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
    }
  }
  player.lines = [];
  const say = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (line) => { player.lines.push(line); return say(line); });
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  return player;
}

function tick(players, n = 1) {
  for (let i = 0; i < n; i++) {
    for (const player of players) player.setHitpoints(99);
    core.World.process();
  }
}

/** Turns the arena's winch from beside it, and says whether the player is inside. */
function turn(player, arena) {
  player.moveTo(new core.Location(...arena.def.outside));
  player.setNeedsPlacement(false);
  let execute;
  player.getMovementQueue().walkToObject = (_object, options) => { execute = options.execute; return true; };
  click.executeAction(player, WINCH, ...arena.def.winch, undefined, "Turn");
  assert.equal(typeof execute, "function", "the winch is on the map");
  execute();
  player.setNeedsPlacement(false);
  return arena.contains(player.getLocation());
}

const keyMasterSeesTask = (player) => Lair.keyMasterCondition({ player, stepId: "CspKCd" });

test("after a kill, a player on task goes back in while she has yet to respawn, and she wakes for them", (t) => {
  const arena = Lair.arenas.find(({ name }) => name === "north");
  const slayer = visitor(t, arena, { task: "Hellhounds" });
  const stranger = visitor(t, arena);
  const npc = api.spawnNpc({ id: CERBERUS, x: 1302, y: 1314, z: 0 });
  t.after(() => { if (arena.cerberus) api.removeNpc(arena.cerberus); });
  tick([slayer, stranger]);
  assert.equal(turn(slayer, arena), true, "with her there");
  tick([slayer, stranger], 2);
  CombatFactory.addPendingHit(new core.PendingHit(slayer, npc, CombatFactory.getMethod(slayer),
    { delay: 0, damage: npc.getHitpoints(), rollAccuracy: false }));
  for (let i = 0; i < 30 && arena.cerberus; i++) tick([slayer, stranger]);
  assert.equal(arena.cerberus, null, "dead and gone");
  assert.equal(slayer.getPacketSender().getVarp(CacheDefinitions.getVarpId("slayer_count")), 9);

  assert.equal(turn(slayer, arena), true, "the winch turns for them all the same");
  assert.deepEqual(slayer.lines.filter((line) => line === REFUSED), []);
  assert.equal(keyMasterSeesTask(slayer), true);
  assert.equal(turn(stranger, arena), false, "not for a player off task");
  assert.equal(stranger.lines.at(-1), REFUSED);
  assert.equal(keyMasterSeesTask(stranger), false);

  for (let i = 0; i < 30 && !arena.cerberus; i++) tick([slayer, stranger]);
  assert.ok(arena.cerberus, "she is back");
  tick([slayer, stranger], 2);
  assert.ok(arena.fight, "and stands for the player who waited inside");
});

test("each arena asks the same question empty as with her in it, a Konar task's area included", (t) => {
  const answers = [];
  const areas = [...Data.get().areas.values()].map(({ id }) => id);
  for (const arena of Lair.arenas) {
    const offset = Lair.arenas.find(({ name }) => name === "north");
    const spawn = [arena.def.entry[0] + 1302 - offset.def.entry[0], arena.def.entry[1] + 1314 - offset.def.entry[1], 0];
    for (const area of [0, ...areas]) {
      const player = visitor(t, arena, { task: "Hellhounds", area });
      player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), area ? 8 : 5);
      const there = { player, npcId: 5862, location: new core.Location(...spawn), onTask: false };
      api.emitCustomEvent("slayer:on-task", there);
      const inside = turn(player, arena);
      assert.equal(inside, there.onTask, `${arena.name} arena, Slayer area ${area}`);
      answers.push(inside);
    }
  }
  assert.ok(answers.includes(true) && answers.includes(false), "both answers came up");
});
