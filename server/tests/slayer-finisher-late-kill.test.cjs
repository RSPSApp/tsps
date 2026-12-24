// From server/: node --test tests/slayer-finisher-late-kill.test.cjs (after yarn build).
//
// Monsters that wait at 0 hitpoints for a finishing item (plugins/skills/slayer/Finishers.Slayer.js), left there for
// longer than kill credit is otherwise remembered (CombatConstants.DAMAGE_CACHE_TIMEOUT). A whole world: every plugin
// loaded, real players and World.process ticks, the items used as a client uses them, the engine's own death task.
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
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const Data = require("../plugins/skills/slayer/Data.Slayer");

const ROCK_HAMMER = 4162, BAG_OF_SALT = 4161, ICE_COOLER = 6696, FUNGICIDE = 7421;
/** The second floor of the Slayer Tower, where the gargoyles are. */
const AT = [3440, 3540, 2];
/** Past the 100 ticks a player's damage counts for. */
const LONG = 110;

let core, api;
const deaths = [], loot = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("LateKillTest");
  api.onNpcDeath(({ npc, killer }) => deaths.push({ npc, killer }));
  api.onCustomEvent("npc-drops:generated", ({ npc, player }) => { loot.push({ npc, player }); });
  core.RegionManager.loadMapFiles(AT[0], AT[1], true);
});
after(() => PM.emitServerShutdown({}));

function fighter(t, items = [], mode = null) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`late${fighter.count = (fighter.count ?? 0) + 1}`);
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
  if (mode) player.setAttribute("ironman:mode", mode);
  for (const id of items) player.getInventory().add(new core.Item(id, 1), false);
  player.setAutoRetaliate(false);
  player.lines = [];
  const say = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (line) => { player.lines.push(line); return say(line); });
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  return player;
}

const varp = (player, name) => player.getPacketSender().getVarp(CacheDefinitions.getVarpId(name));
function onTask(player, task) {
  const id = [...Data.get().taskById.values()].find((entry) => entry.displayName === task).id;
  for (const [name, value] of [["slayer_target", id], ["slayer_count", 10], ["slayer_count_original", 10]]) {
    player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
  }
}

function monster(t, name) {
  const ids = Array.from({ length: CacheDefinitions.getCounts().npcs }, (_, id) => id);
  const id = ids.find((each) => {
    const type = CacheDefinitions.getNpc(each);
    return type?.name === name && (type.actions ?? []).includes("Attack");
  });
  assert.ok(id != null, name);
  const npc = api.spawnNpc({ id, x: AT[0] + 1, y: AT[1], z: AT[2], wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  t.after(() => { if (npc.isRegistered()) api.removeNpc(npc); });
  tick([]);
  assert.ok(npc.isRegistered(), `${name} is there`);
  return npc;
}

/** World ticks, the players kept alive. */
function tick(players, n = 1) {
  for (let i = 0; i < n; i++) {
    for (const player of players) player.setHitpoints(99);
    core.World.process();
  }
}

/** A player's hit that lands for `damage`, through the engine's own hit. */
const strike = (player, npc, damage) => CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player),
  { delay: 0, damage, rollAccuracy: false }));

/** The item used on the monster from beside it, as the client's packet does. */
function use(players, player, npc, item) {
  for (let i = 0; i < 10 && !npc.isDyingFunction(); i++) {
    const at = npc.getLocation();
    player.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
    tick(players);
    UseItemPacketListener.itemOnNpc(player, 0, npc.getIndex(), item, player.getInventory().getSlotForItemId(item));
  }
  assert.ok(npc.isDyingFunction(), "finished");
}

/** Runs its death out, and gives who it was credited to and whose loot was rolled. */
function ended(players, npc) {
  for (let i = 0; i < 30 && npc.isRegistered(); i++) tick(players);
  assert.ok(!npc.isRegistered(), "gone");
  tick(players, 3);
  const names = (list, key) => list.filter((entry) => entry.npc === npc).map((entry) => entry[key].getUsername());
  return { killers: names(deaths, "killer"), loot: names(loot, "player") };
}

for (const [name, item, task] of [
  ["Gargoyle", ROCK_HAMMER, "Gargoyles"], ["Marble gargoyle", ROCK_HAMMER, "Gargoyles"], ["Rockslug", BAG_OF_SALT, "Rockslugs"],
  ["Desert Lizard", ICE_COOLER, "Lizards"], ["Zygomite", FUNGICIDE, "Mutated Zygomites"], ["Ancient Zygomite", FUNGICIDE, "Mutated Zygomites"],
]) {
  test(`${name} left at 0 hitpoints for over a minute is still its slayer's kill, once`, (t) => {
    const player = fighter(t, [item]);
    onTask(player, task);
    const npc = monster(t, name);
    strike(player, npc, npc.getHitpoints());
    tick([player], LONG);
    assert.equal(npc.getHitpoints(), 0);
    assert.ok(npc.isRegistered() && !npc.isDyingFunction(), "it waits");
    use([player], player, npc, item);
    const own = [player.getUsername()];
    assert.deepEqual(ended([player], npc), { killers: own, loot: own });
    assert.equal(varp(player, "slayer_count"), 9);
  });
}

test("a rockslug left weak enough for the salt, but not at 0, is its slayer's too", (t) => {
  const player = fighter(t, [BAG_OF_SALT]);
  const npc = monster(t, "Rockslug");
  strike(player, npc, npc.getHitpoints() - 1);
  tick([player], LONG);
  assert.ok(npc.getHitpoints() > 0);
  use([player], player, npc, BAG_OF_SALT);
  assert.deepEqual(ended([player], npc).killers, [player.getUsername()]);
});

for (const wait of [5, LONG]) {
  test(`${wait} ticks at 0: the top damager has the kill, not who struck last or used the hammer`, (t) => {
    const [top, last, hammer] = [fighter(t), fighter(t), fighter(t, [ROCK_HAMMER])];
    const all = [top, last, hammer];
    const npc = monster(t, "Gargoyle");
    strike(top, npc, npc.getHitpoints() - 10);
    tick(all, 10);
    strike(last, npc, 10);
    tick(all, wait);
    use(all, hammer, npc, ROCK_HAMMER);
    assert.deepEqual(ended(all, npc), { killers: [top.getUsername()], loot: [top.getUsername()] });
  });

  test(`${wait} ticks at 0: an Ironman another player helped has the kill without its loot`, (t) => {
    const [iron, helper] = [fighter(t, [ROCK_HAMMER], "ironman"), fighter(t)];
    const npc = monster(t, "Gargoyle");
    strike(helper, npc, 10);
    tick([iron, helper], 10);
    strike(iron, npc, npc.getHitpoints());
    tick([iron, helper], wait);
    use([iron, helper], iron, npc, ROCK_HAMMER);
    assert.deepEqual(ended([iron, helper], npc).killers, [iron.getUsername()]);
    assert.equal(iron.lines.filter((line) => line.includes("you don't get loot if other players helped you")).length, 1);
  });
}

test("damage that no longer counted when it fell to 0 does not count again", (t) => {
  const [early, player] = [fighter(t), fighter(t, [ROCK_HAMMER])];
  const npc = monster(t, "Gargoyle");
  strike(early, npc, npc.getHitpoints() - 10);
  tick([early, player], LONG);
  strike(player, npc, npc.getHitpoints());
  tick([early, player], LONG);
  use([early, player], player, npc, ROCK_HAMMER);
  assert.deepEqual(ended([early, player], npc).killers, [player.getUsername()]);
});
