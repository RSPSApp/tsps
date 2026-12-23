// Run after `yarn build`: node --test tests/echo-dagannoth-kings-core.test.cjs
// The Echo Dagannoth Kings on the real core: every plugin loaded, the real encounter
// (`echo-boss:start`), real Players and king NPCs, real hits through CombatFactory and the real hit
// queues. Wiki: Dagannoth Kings (Echo) - standing on poison deals 6-7 a tick and poisons; "The player
// must deal at least 1 damage to each of the Kings in order to receive the full amount of loot".
// Wiki: Vengeance - "not activated on poison" hits.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { MeleeCombatMethod } = require("../dist/game/content/combat/method/impl/MeleeCombatMethod");
const Echo = require("../plugins/bosses/dagannothkings/Echo.DagannothKings");

let core;
let next = 9300;
let cycle = 50000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2900, 4449);
  core.RegionManager.loadMapFiles(1910, 4367);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A Leagues VI character with the Fremennik echo orb, in the Echo encounter; time stands still until `advance`. */
function encounter(t) {
  t.mock.method(World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`echokingscore${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(1910, 4367, 0));
  player.setProfile("league");
  player.setAttribute("league:type", 6);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.FREMENNIK_ECHO_ORB, 1));
  PM.emitCustomEvent("echo-boss:start", { player, boss: "dagannoth-kings", handled: false });
  const session = Echo._test.sessions.get(player);
  assert.ok(session, "the encounter started");
  // The room's entry tile (the move into the room is applied by the game loop, not run here).
  player.setLocation(new core.Location(2900, 4449, 0));
  player.needsPlacement = false;
  t.after(() => {
    if (!session.ended) Echo._test.end(session);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, session, kings: session.kings, fight: session.fight };
}

const advance = (ticks) => { cycle += ticks; };

/** The player's melee hit of `damage` on `king`, through the real queue, landing next tick (through a protection prayer). */
function strike(player, king, damage) {
  CombatFactory.addPendingHit(new PendingHit(player, king, new MeleeCombatMethod(), { delay: 0, damage, rollAccuracy: false, experience: false, bypassProtectionPrayer: true }));
  advance(1);
  king.getCombat().getHitQueue().process(cycle);
}

/** Puts poison under the player and runs the floor's tick, then both sides' queues for two ticks. */
function standOnPoison({ player, kings, fight }) {
  const at = player.getLocation();
  fight.land(at.getX(), at.getY());
  fight.poisonDamage();
  for (let i = 0; i < 2; i++) {
    player.getCombat().getHitQueue().process(cycle);
    for (const king of Object.values(kings)) king.getCombat().getHitQueue().process(cycle);
    advance(1);
  }
}

test("the poison floor hurts the player without an attacker: no recoil or Vengeance into the pool, no auto-retaliate", (t) => {
  const run = encounter(t);
  const { player, kings } = run;
  player.getEquipment().set(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
  player.setHasVengeance(true);
  player.setAutoRetaliate(true);
  player.getCombat().reset?.();
  const hitpoints = player.getHitpoints();
  standOnPoison(run);
  const taken = hitpoints - player.getHitpoints();
  assert.ok(taken >= 6 && taken <= 7, `6-7 off the player: ${taken}`);
  assert.deepEqual(["prime", "supreme", "rex"].map((role) => kings[role].getHitpoints()), [1800, 1800, 1800], "nothing reflected into the pool");
  assert.equal(player.hasVengeanceReturn(), true, "Vengeance waits for a real hit");
  assert.equal(player.getCombat().getTarget(), null, "the player doesn't turn on a king");
  assert.equal(player.isPoisoned(), true, "poisoned");
});

test("a king the player hit only early still drops: credit for each king damaged lasts the whole encounter", (t) => {
  const { player, kings, fight } = encounter(t);
  const deaths = new Map();
  PM.createApi("EchoKingsCreditTest").onNpcDeath((event) => { if (Object.values(kings).includes(event.npc)) deaths.set(event.npc, event); });
  strike(player, kings.supreme, 1);
  assert.equal(kings.prime.getHitpoints(), 1799, "the pool");
  advance(101);
  strike(player, kings.prime, 1799);
  assert.equal(fight.over, true, "the pool ran out");
  fight.process();
  assert.equal(kings.supreme.getHitpoints(), 0, "the other two die with him");
  for (let i = 0; i < 5; i++) { advance(1); core.TaskManager.process(); }
  for (const role of ["prime", "supreme"]) {
    assert.ok(deaths.get(kings[role])?.damagers.includes(player), `${role} credits the player`);
    assert.ok(deaths.get(kings[role]).killer === player, `${role} is the player's kill`);
  }
  assert.equal(deaths.has(kings.rex), false, "Rex, never damaged, credits nobody");
});
