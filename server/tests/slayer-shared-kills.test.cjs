// From server/: node --test tests/slayer-shared-kills.test.cjs (after yarn build).
//
// A Slayer kill two or three players shared (docs/slayer.md, Kills). A whole world: every plugin loaded, real players
// and World.process ticks, hits through the engine's own queue, its own death task.
// - Wiki, Slayer/Experience table: "the player with the most damage dealt against the monster receives 50% of the
//   experience, and the player dealing the last hit receives 50%". The last hit is the last attack made: a 0 counts,
//   even while another player's arrow is still in the air; a burn, recoil or poison doesn't.
// - Wiki, Slayer: when the experience is split, the expeditious or slaughter bracelets of both players can activate.
// - Wiki, Superior slayer monster: "a superior can spawn for any player that has received partial kill credit".
// - An Ironman another player helped gets half (rsprox 1104 ticks 22645 and 22930, 1144 tick 7732).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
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
const Keys = require("../plugins/skills/slayer/Keys.Slayer");
const Partner = require("../plugins/skills/slayer/Partner.Slayer");
const Store = require("../plugins/skills/slayer/PartnerStore.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");

const PARTNERS = path.join(os.tmpdir(), `tsps-slayer-shared-kills-${process.pid}.json`);
const HYPER_EXPEDITIOUS = 21177;
/** The Slayer Tower's middle floor, where the bloodvelds are: 120 hitpoints, 120 Slayer experience. */
const AT = [3420, 3560, 1];
const HITPOINTS = 120;
const TASK = "Bloodveld";

let core, api;
const deaths = [], loot = [], superiorRolls = [], taskKills = [];
/** Pairs of usernames that answer as one Ironman group. */
const mates = new Set();
before(async () => {
  process.env.TSPS_SLAYER_PARTNERS_FILE = PARTNERS;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("SharedKillTest");
  api.onNpcDeath((event) => deaths.push(event));
  api.onCustomEvent("npc-drops:generated", ({ npc, player }) => { loot.push({ npc, player }); });
  api.onCustomEvent("slayer:superior-spawn", (rule) => { superiorRolls.push(rule); rule.unlocked = false; });
  api.onCustomEvent("slayer:task-kill", (kill) => { taskKills.push(kill); });
  api.onCustomEvent("grouping:same-group", (query) => {
    if (mates.has(query.player.getUsername()) && mates.has(query.other.getUsername())) query.same = query.ironman = true;
  });
  core.RegionManager.loadMapFiles(AT[0], AT[1], true);
});
after(() => {
  PM.emitServerShutdown({});
  fs.rmSync(PARTNERS, { force: true });
});

function fighter(t, { task = TASK, mode = null } = {}) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`shared${fighter.count = (fighter.count ?? 0) + 1}`);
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
  player.setAutoRetaliate(false);
  if (task) assign(player, task);
  player.startXp = slayerXp(player);
  t.after(() => leave(player));
  return player;
}

/** Out of the world, as a logout ends. */
function leave(player) {
  if (core.World.getPlayers().get(player.getIndex()) !== player) return;
  core.TaskManager.cancelTasks(player.getIndex());
  core.World.getPlayers().remove(player);
  player.setRegistered(false);
  player.getCombat().forgetFights();
}

const slayerXp = (player) => player.getSkillManager().getExperience(core.Skill.SLAYER);
const varp = (player, name) => player.getPacketSender().getVarp(CacheDefinitions.getVarpId(name));
function assign(player, task) {
  const id = [...Data.get().taskById.values()].find((entry) => entry.displayName === task).id;
  for (const [name, value] of [["slayer_target", id], ["slayer_count", 50], ["slayer_count_original", 50]]) {
    player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
  }
}

/** What the kill gave a player: the share of the monster's Slayer experience, and the kills off their task. */
const gained = (player) => ({ share: (slayerXp(player) - player.startXp) / HITPOINTS, kills: 50 - varp(player, "slayer_count") });
const HALF = { share: 0.5, kills: 1 }, WHOLE = { share: 1, kills: 1 }, NOTHING = { share: 0, kills: 0 };

function bloodveld(t) {
  const id = Array.from({ length: CacheDefinitions.getCounts().npcs }, (_, each) => each)
    .find((each) => CacheDefinitions.getNpc(each)?.name === "Bloodveld" && core.NpcDefinition.forId(each).getHitpoints() === HITPOINTS);
  const npc = api.spawnNpc({ id, x: AT[0] + 1, y: AT[1], z: AT[2], wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  npc.setFlag("combat:no-regen");
  t.after(() => { if (npc.isRegistered()) api.removeNpc(npc); });
  tick([]);
  assert.equal(npc.getHitpoints(), HITPOINTS);
  return npc;
}

/** World ticks, the players kept alive. */
function tick(players, n = 1) {
  for (let i = 0; i < n; i++) {
    for (const player of players) if (player.isRegistered() && !player.isDyingReturn()) player.setHitpoints(99);
    core.World.process();
  }
}

/** A player's attack that lands for `damage`, `delay` ticks further on than a neighbour's, through the engine's own queue. */
const strike = (player, npc, damage, delay = 0) => CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player),
  { delay, damage, rollAccuracy: false }));

/** Runs the monster's death out. */
function dies(players, npc) {
  for (let i = 0; i < 30 && npc.isRegistered(); i++) tick(players);
  assert.ok(!npc.isRegistered(), "gone");
  const death = deaths.find((event) => event.npc === npc);
  assert.ok(death, "a player's kill");
  return { killer: death.killer, loot: loot.filter((entry) => entry.npc === npc).map((entry) => entry.player) };
}

/** `blows` is [player, damage] in order, two ticks apart, 120 damage in all. */
function killedBy(t, blows) {
  const players = [...new Set(blows.map(([player]) => player))];
  const npc = bloodveld(t);
  for (const [player, damage] of blows) {
    strike(player, npc, damage);
    tick(players, 2);
  }
  return { npc, ...dies(players, npc) };
}

test("one player's own kill is all theirs", (t) => {
  const player = fighter(t);
  killedBy(t, [[player, 80], [player, 40]]);
  assert.deepEqual(gained(player), WHOLE);
});

test("the most damage and the last hit are half each, and a kill off both tasks", (t) => {
  const [most, last] = [fighter(t), fighter(t)];
  const kill = killedBy(t, [[last, 10], [most, 80], [last, 30]]);
  assert.deepEqual([gained(most), gained(last)], [HALF, HALF]);
  assert.equal(kill.killer, most);
  assert.deepEqual(kill.loot, [most], "the loot stays the top damager's");
});

test("both at once is the whole kill, whoever else hit it", (t) => {
  const [both, helper] = [fighter(t), fighter(t)];
  killedBy(t, [[both, 50], [helper, 30], [both, 40]]);
  assert.deepEqual([gained(both), gained(helper)], [WHOLE, NOTHING]);
});

test("three players: the most damage and the last hit, and nothing for the one between", (t) => {
  const [most, middle, last] = [fighter(t), fighter(t), fighter(t)];
  killedBy(t, [[most, 60], [middle, 50], [last, 10]]);
  assert.deepEqual([gained(most), gained(middle), gained(last)], [HALF, NOTHING, HALF]);
});

test("the last hit is the last attack made: a 0 while another player's arrow is still in the air", (t) => {
  const [archer, other] = [fighter(t), fighter(t)];
  const npc = bloodveld(t);
  strike(archer, npc, HITPOINTS, 4);
  tick([archer, other]);
  strike(other, npc, 0);
  dies([archer, other], npc);
  assert.deepEqual([gained(archer), gained(other)], [HALF, HALF]);
});

test("a burn that finishes it is no last hit", (t) => {
  const [most, burner] = [fighter(t), fighter(t)];
  const npc = bloodveld(t);
  strike(burner, npc, 0);
  tick([most, burner], 2);
  api.emitCustomEvent("combat:burn", { attacker: burner, target: npc, damage: 5, severity: "normal", applied: false });
  strike(most, npc, HITPOINTS - 2);
  tick([most, burner], 2);
  assert.ok(npc.getHitpoints() > 0, "the hit alone leaves it standing");
  dies([most, burner], npc);
  assert.equal(deaths.find((event) => event.npc === npc).lastDamager, burner, "the burn's damage came last");
  assert.deepEqual([gained(most), gained(burner)], [WHOLE, NOTHING]);
});

test("each half counts for its player's own task, or for nobody", (t) => {
  for (const [mostTask, lastTask] of [[TASK, "Gargoyles"], [TASK, null], ["Gargoyles", TASK], [null, TASK], [null, null]]) {
    const [most, last] = [fighter(t, { task: mostTask }), fighter(t, { task: lastTask })];
    killedBy(t, [[most, 80], [last, 40]]);
    for (const [player, task] of [[most, mostTask], [last, lastTask]]) {
      const { share, kills } = gained(player);
      assert.equal(share, task === TASK ? 0.5 : 0, `${mostTask} and ${lastTask}: ${task}`);
      if (task) assert.equal(kills, task === TASK ? 1 : 0);
    }
  }
});

test("one who left the world before the kill has no part in it", (t) => {
  const [gone, stays] = [fighter(t), fighter(t)];
  const npc = bloodveld(t);
  strike(gone, npc, 80);
  tick([gone, stays], 2);
  leave(gone);
  strike(stays, npc, 40);
  dies([stays], npc);
  assert.deepEqual([gained(gone), gained(stays)], [NOTHING, WHOLE]);
});

test("one who died before the kill keeps their half, as they keep its loot", (t) => {
  const [dead, stays] = [fighter(t), fighter(t)];
  const npc = bloodveld(t);
  strike(dead, npc, 80);
  tick([dead, stays], 2);
  dead.setHitpoints(0);
  dead.appendDeath();
  tick([stays]);
  strike(stays, npc, 40);
  assert.equal(dies([dead, stays], npc).killer, dead);
  assert.deepEqual([gained(dead), gained(stays)], [HALF, HALF]);
});

test("a player whose last attack dealt 0 is kept in the world until the kill is settled", (t) => {
  const [archer, other] = [fighter(t), fighter(t)];
  const npc = bloodveld(t);
  strike(archer, npc, HITPOINTS, 2);
  tick([archer, other]);
  strike(other, npc, 0);
  for (let i = 0; i < 10 && !npc.isDyingFunction(); i++) tick([archer, other]);
  assert.ok(npc.isDyingFunction());
  assert.equal(other.heldByRewards(), true, "as it falls");
  tick([archer, other]);
  assert.equal(other.heldByRewards(), true, "through its death");
  dies([archer, other], npc);
  assert.equal(other.heldByRewards(), false);
});

test("the bracelets of both can activate, and both may bring a superior; the key is the looter's", (t) => {
  const [most, last] = [fighter(t), fighter(t)];
  for (const player of [most, last]) player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(HYPER_EXPEDITIOUS, 1));
  const extra = require("../plugins/skills/slayer/ExpeditiousBracelet.Slayer");
  t.mock.method(extra, "extraKills", (player) => (player === most || player === last ? 1 : 0));
  const { npc } = killedBy(t, [[most, 80], [last, 40]]);
  assert.deepEqual([gained(most), gained(last)], [{ share: 0.5, kills: 2 }, { share: 0.5, kills: 2 }]);
  assert.deepEqual(superiorRolls.filter((rule) => rule.npc === npc).map((rule) => rule.player), [most, last]);
  const placed = [];
  api.onCustomEvent("npc-drops:place", ({ player, drops }) => { placed.push([player, drops.length]); });
  for (const player of [most, last]) player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), 8);
  for (const kill of taskKills.filter((each) => each.npc === npc)) Keys.taskKill(kill, () => 0);
  assert.deepEqual(placed, [[most, 1]]);
});

test("Slayer partners who split a kill each lose one from their count, not two", (t) => {
  const [a, b, stranger] = [fighter(t), fighter(t), fighter(t)];
  Store.pair({ key: Partner.identity(a), name: a.getUsername() }, { key: Partner.identity(b), name: b.getUsername() });
  t.after(() => Store.unpair(Partner.identity(a)));
  Tasks.setPartnerTask(a, Partner.identity(b));
  Tasks.setPartnerTask(b, Partner.identity(a));
  killedBy(t, [[a, 80], [b, 40]]);
  assert.deepEqual([gained(a), gained(b)], [HALF, HALF]);
  // Shared with someone else instead, the kill still counts for the partner, without experience.
  killedBy(t, [[a, 80], [stranger, 40]]);
  assert.deepEqual([gained(a), gained(b), gained(stranger)], [{ share: 1, kills: 2 }, { share: 0.5, kills: 2 }, HALF]);
});

test("an Ironman another player helped gets half, even with the most damage and the last hit", (t) => {
  const [iron, helper] = [fighter(t, { mode: "ironman" }), fighter(t)];
  killedBy(t, [[helper, 20], [iron, 100]]);
  assert.deepEqual([gained(iron), gained(helper)], [HALF, NOTHING]);
  const alone = fighter(t, { mode: "ironman" });
  killedBy(t, [[alone, HITPOINTS]]);
  assert.deepEqual(gained(alone), WHOLE);
});

test("a group mate's help costs a Group Ironman nothing", (t) => {
  const [iron, mate] = [fighter(t, { mode: "group" }), fighter(t, { mode: "group" })];
  for (const player of [iron, mate]) mates.add(player.getUsername());
  killedBy(t, [[mate, 20], [iron, 100]]);
  assert.deepEqual([gained(iron), gained(mate)], [WHOLE, NOTHING]);
});
