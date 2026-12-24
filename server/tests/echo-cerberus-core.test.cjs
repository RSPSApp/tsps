// Run after `yarn build`: node --test tests/echo-cerberus-core.test.cjs
// The Echo Cerberus on the real core: every plugin loaded, the real encounter (`echo-boss:start` at
// the north winch, the winch's passage run by the real task manager), a real Player and the real
// Cerberus NPC, her hits and the floor's damage through the real hit queues, and her death through
// the real NPC death event. Wiki: Cerberus (Echo) - lava "around 50" as it spreads, ghosts 30 each
// "can be prayed against to fully negate it", "they do not drain prayer".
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
const Echo = require("../plugins/bosses/cerberus/Echo.Cerberus");
const Common = require("../plugins/bosses/cerberus/Common.Cerberus");
const FireWall = require("../plugins/bosses/cerberus/FireWall.Cerberus");

let core;
let next = 9500;
let cycle = 70000;
const completions = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1304, 1290);
  core.RegionManager.loadMapFiles(1309, 1269);
  PM.emitServerStartup({});
  PM.createApi("EchoCerberusCoreTest").onCustomEvent("echo-boss:completed", (event) => completions.push(event));
});
after(() => PM.emitServerShutdown({}));

const AreaManager = () => require("../dist/game/model/areas/AreaManager").AreaManager;
const tick = () => { cycle += 1; core.TaskManager.process(); };

/** A Leagues VI character with 91 Slayer and the Asgarnia echo orb, at the north arena's entrance after the winch. */
function arrive(t) {
  t.mock.method(World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`echocerbcore${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(1309, 1269, 0));
  player.setProfile("league");
  player.setAttribute("league:type", 6);
  // Cerberus's Lair is an Asgarnia square since #8134, so the Varlamore-only default would lock the arena.
  player.setAttribute("league:areas", [require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks").areaAt(6, 1309, 1269)]);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.ASGARNIA_ECHO_ORB, 1));
  PM.emitCustomEvent("echo-boss:start", { player, boss: "cerberus", handled: false });
  assert.equal(Echo._test.sessions.has(player), false, "the winch turns first");
  for (let i = 0; i < 3 && !Echo._test.sessions.has(player); i++) tick();
  const session = Echo._test.sessions.get(player);
  assert.ok(session, "let in after the winch's passage");
  t.after(() => {
    if (!session.ended) Echo._test.release(session);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, session };
}

/** The player's input in their turn: a click elsewhere closes the chatbox (and its dialogue). */
function click(player) {
  player.getDialogueManager().reset();
  AreaManager().process(player);
}

/** Inside, the box closed by a click, Cerberus there, and the player past the fire wall. */
function encounter(t) {
  const { player, session } = arrive(t);
  tick();
  click(player);
  tick();
  assert.ok(session.arena.cerberus, "she appears the tick after the box closes");
  player.setLocation(new core.Location(1304, 1308, 0));
  player.needsPlacement = false;
  return { player, session, npc: session.arena.cerberus, fight: session.fight };
}

const drain = (player, npc) => {
  for (let i = 0; i < 2; i++) {
    player.getCombat().getHitQueue().process(cycle);
    npc.getCombat().getHitQueue().process(cycle);
    cycle += 1;
  }
};

test("the orb's Echo is the normal Cerberus in the north arena's copy, dressed: 1,620 hitpoints, sitting behind the fire wall", (t) => {
  const { player, session, npc } = encounter(t);
  assert.equal(player.getPrivateArea(), session.area);
  assert.equal(npc.getPrivateArea(), session.area);
  assert.equal(npc.getMaxHitpoints(), 1620);
  assert.equal(npc.getId(), Common.ids.npcs.sitting, "sitting until the player crosses the fire");
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [1302, 1312]);
  assert.equal(npc.getMovementQueue().isMovementBlocked(), true, "the sitting form owns its anchor too");
  assert.equal(npc.getAttribute("echo-boss:encounter") != null, true, "marked as the Echo");
});

test("the Echo stays anchored when a landed hit makes her retaliate under a stationary player", (t) => {
  const { player, session, npc, fight } = encounter(t);
  // Unlike tick() above, run the World's actual hit/retaliation/pre-movement/movement order.
  World.getProcessCycle.mock.restore();
  player.setRegistered(false);
  assert.equal(World.getPlayers().add(player), true);
  player.setAutoRetaliate(false);
  player.setHitpoints(990); // Survive the real attacks while observing several World cycles.
  const worldTicks = (count = 1) => { for (let i = 0; i < count; i++) World.process(); };
  t.after(() => { if (player.isRegistered()) World.getPlayers().removes(player); worldTicks(); });
  worldTicks();
  assert.equal(npc.isRegistered(), true);
  const anchor = npc.getLocation().clone();
  // Crossing the wall wakes the real encounter; no forced form or direct engage call.
  player.setLocation(new core.Location(anchor.getX() + 2, anchor.getY() - 1, 0));
  player.setNeedsPlacement(false);
  worldTicks(20);
  assert.equal(fight.engaged, true);
  assert.equal(npc.getId(), Common.ids.npcs.attacking);
  const hit = new core.PendingHit(player, npc, new core.MeleeCombatMethod(), {
    damage: 1, rollAccuracy: false, handleAfterHitEffects: false, experience: false,
  });
  core.CombatFactory.addPendingHit(hit);
  worldTicks(5);
  assert.equal(npc.getHitpoints(), 1619, "the real queued hit landed");
  assert.equal(npc.getCombat().getTarget(), player, "ordinary retaliation selected the player");
  player.setLocation(new core.Location(anchor.getX() + 2, anchor.getY() + 2, 0));
  player.setNeedsPlacement(false);
  const positions = [];
  for (let i = 0; i < 6; i++) {
    worldTicks();
    positions.push([npc.getLocation().getX(), npc.getLocation().getY(), npc.getMovementQueue().size()]);
  }
  assert.deepEqual(positions, Array.from({ length: 6 }, () => [anchor.getX(), anchor.getY(), 0]),
    "overlap retaliation must not walk the Echo away from her anchor");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "only the boss is held");
  player.getMovementQueue().requestWalk(new core.Location(anchor.getX() + 2, anchor.getY() - 1, 0));
  worldTicks(4);
  assert.ok(player.getLocation().getY() < anchor.getY(), "the player can walk out normally");
  // The encounter's attack owner is independent of generic movement/overlap reach.
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  t.mock.method(Math, "random", () => 0.5);
  for (const style of ["magic", "ranged", "melee"]) {
    player.setHitpoints(990);
    fight.attack(style);
    worldTicks(8);
    assert.ok(player.getHitpoints() < 990, `${style} still lands from the held boss`);
    assert.ok(npc.getLocation().equals(anchor));
  }
});

test("lava hurts the player without an attacker: no recoil or Vengeance into Cerberus, no auto-retaliate", (t) => {
  const { player, npc, fight } = encounter(t);
  player.getEquipment().set(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL));
  player.setHasVengeance(true);
  player.setAutoRetaliate(true);
  const at = player.getLocation();
  fight.layPool({ x: at.getX(), y: at.getY(), z: at.getZ() }, 0);
  const hitpoints = player.getHitpoints();
  fight.tick();
  drain(player, npc);
  assert.equal(hitpoints - player.getHitpoints(), 13, "13 standing in a pool (recorded)");
  assert.equal(npc.getHitpoints(), 1620, "nothing reflected");
  assert.equal(player.hasVengeanceReturn(), true, "Vengeance waits for a real hit");
  assert.equal(player.getCombat().getTarget(), null, "the player doesn't turn on her");
});

test("a soul hits 30 unprayed, and nothing (no drain) against the matching protection prayer", (t) => {
  const { player, npc, fight } = encounter(t);
  const prayers = PM.getCoreApi().PrayerHandler;
  fight.awake = true;
  fight.howl();
  const soul = fight.souls.find((entry) => entry.kind === "magic");
  const hitpoints = player.getHitpoints();
  fight.soulAttack(soul);
  for (let i = 0; i < 8; i++) { fight.tickCount += 1; fight.tickSouls(); }
  drain(player, npc);
  assert.equal(hitpoints - player.getHitpoints(), 30);
  player.getPrayerActive()[prayers.PROTECT_FROM_MAGIC] = true;
  assert.equal(prayers.isActivated(player, prayers.PROTECT_FROM_MAGIC), true);
  const prayer = player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
  const before = player.getHitpoints();
  fight.soulAttack(soul);
  for (let i = 0; i < 8; i++) { fight.tickCount += 1; fight.tickSouls(); }
  drain(player, npc);
  assert.equal(player.getHitpoints(), before);
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.PRAYER), prayer, "no prayer drained");
});

test("a prayer switched on in the player's turn on the soul's tick blocks it (the arena's process), and the souls glide in view", (t) => {
  const { player, npc, fight } = encounter(t);
  const prayers = PM.getCoreApi().PrayerHandler;
  fight.awake = true;
  fight.howl();
  const soul = fight.souls.find((entry) => entry.kind === "magic");
  const before = player.getHitpoints();
  fight.soulAttack(soul);
  // The player's turn that tick: their click lands, then their area is processed.
  player.getPrayerActive()[prayers.PROTECT_FROM_MAGIC] = true;
  require("../dist/game/model/areas/AreaManager").AreaManager.process(player);
  assert.equal(soul.launch, null, "decided in the player's turn");
  for (let i = 0; i < 8; i++) { fight.tickCount += 1; fight.tickSouls(); }
  drain(player, npc);
  assert.equal(player.getHitpoints(), before, "blocked");
  const walker = fight.souls.find((entry) => !entry.attacked);
  assert.equal(walker.npc.isTeleportingWithoutJump(), true, "a real NPC moved in view, without the jump flag");
  // Within the player's view, the World's own sync keeps a soul in their NPC list on a tick it moves.
  while (walker.npc.getLocation().getY() > player.getLocation().getY() + 12) { fight.tickCount += 1; fight.tickSouls(); }
  assert.equal(walker.npc.isNeedsPlacement(), true, "it moved this tick");
  player.getLocalNpcs().length = 0;
  World.updateLocalNpcs(player, [walker.npc]);
  assert.ok(player.getLocalNpcs().includes(walker.npc), "seen while it moves");
});

test("she appears, with her fire wall, the tick after the player's first input closes the entry box: a click at once, Continue the tick after", (t) => {
  // A click elsewhere.
  {
    const { player, session } = arrive(t);
    tick();
    assert.equal(player.getDialogueManager().isActive(), true, "the box again, the tick after the move");
    for (let i = 0; i < 5; i++) { AreaManager().process(player); tick(); }
    assert.equal(session.arena.cerberus ?? null, null, "not before the player's input");
    click(player);
    assert.equal(session.arena.cerberus ?? null, null);
    tick();
    assert.ok(session.arena.cerberus, "the tick after the box closed");
    assert.equal(session.arena.cerberus.getNpcTransformationId(), Common.ids.npcs.sitting);
    assert.ok(session.fight, "her fight begins as she appears");
  }
  // Continue: the box closes on the player's next turn, and she comes the tick after that.
  {
    const { player, session } = arrive(t);
    tick();
    player.getDialogueManager().advance();
    AreaManager().process(player);
    assert.equal(player.getDialogueManager().isActive(), true, "Continue leaves the box up for the tick");
    tick();
    AreaManager().process(player);
    assert.equal(player.getDialogueManager().isActive(), false, "closed the tick after Continue");
    assert.equal(session.arena.cerberus ?? null, null);
    tick();
    assert.ok(session.arena.cerberus);
  }
});

test("after a kill she comes back 20 ticks after despawning, sitting behind a new fire wall, as a new encounter; not without the orb", (t) => {
  const { player, npc, session } = encounter(t);
  npc.setHitpoints(0);
  session.fight.tick();
  const killed = { killer: player, damagers: [player], lastDamager: player, npc, npcId: npc.getId(), location: { x: 1302, y: 1312, z: 0 }, remains: null };
  const token = session.token;
  PM.emitNpcDeath(killed);
  assert.equal(FireWall.isUp(session.arena), false, "her fire wall goes as she despawns");
  for (let i = 0; i < 19; i++) tick();
  assert.ok(session.arena.cerberus === npc, "not yet at 19 ticks");
  tick();
  const back = session.arena.cerberus;
  assert.ok(back && back !== npc, "a new Cerberus at 20 ticks");
  assert.equal(back.getNpcTransformationId(), Common.ids.npcs.sitting);
  assert.equal(back.getMovementQueue().isMovementBlocked(), true, "a respawn owns a fresh stationary queue");
  assert.equal(FireWall.isUp(session.arena), true, "and the fire wall with her");
  assert.ok(back.__echoCerberus === session);
  assert.notEqual(session.token, token, "her own claim");
  assert.equal(session.completed, false);
  assert.ok(session.fight.npc === back && session.fight.awake === false, "a new fight, waiting at the fire wall");
  // Without the orb, the next kill brings no new encounter.
  player.getInventory().delete(core.ItemIdentifiers.ASGARNIA_ECHO_ORB, 1);
  assert.equal(player.getInventory().contains(core.ItemIdentifiers.ASGARNIA_ECHO_ORB), false);
  back.setHitpoints(0);
  session.fight.tick();
  PM.emitNpcDeath({ ...killed, npc: back, npcId: back.getId() });
  for (let i = 0; i < 20; i++) tick();
  assert.ok(session.arena.cerberus === back, "she doesn't come back without the orb");
});

test("on the real map, a spray with north blocked and east inside her runs west first (recorded: 2000490 tick 2142)", (t) => {
  const { player, fight } = encounter(t);
  player.setLocation(new core.Location(1301, 1316, 0));
  player.needsPlacement = false;
  fight.spray();
  for (let i = 0; i < 4; i++) fight.runEvents(fight.tickCount += 1);
  const tiles = new Set([...fight.pools.values()].map((pool) => `${pool.x},${pool.y}`));
  assert.ok(tiles.has("1296,1316"), "the west line's target");
  assert.equal(tiles.has("1301,1321"), false, "not north: the wall");
});

test("her magic is a real magic attack at up to 79, stopped by Protect from Magic", (t) => {
  const { player, npc, fight } = encounter(t);
  npc.setNpcTransformationId(Common.ids.npcs.attacking);
  let most = 0;
  for (let i = 0; i < 40; i++) {
    player.setHitpoints(99);
    fight.attack("magic");
    for (let tick = 0; tick < 8; tick++) { player.getCombat().getHitQueue().process(cycle); cycle += 1; }
    most = Math.max(most, 99 - player.getHitpoints());
  }
  assert.ok(most > 0 && most <= 79, `largest hit ${most}`);
  const prayers = PM.getCoreApi().PrayerHandler;
  player.getPrayerActive()[prayers.PROTECT_FROM_MAGIC] = true;
  player.setHitpoints(99);
  for (let i = 0; i < 20; i++) {
    fight.attack("magic");
    for (let tick = 0; tick < 8; tick++) { player.getCombat().getHitQueue().process(cycle); cycle += 1; }
  }
  assert.equal(player.getHitpoints(), 99);
});

test("her death completes the Echo once, with the loot on her middle tile", (t) => {
  const { player, npc, session } = encounter(t);
  completions.length = 0;
  const where = { player, npc, npcId: npc.getId(), location: npc.getLocation(), public: false };
  PM.emitCustomEvent("npc-drops:location", where);
  assert.deepEqual([where.location.getX(), where.location.getY()], [1304, 1314]);
  npc.setHitpoints(0);
  session.fight.tick();
  assert.equal(session.fight.over, true);
  const death = { killer: player, damagers: [player], lastDamager: player, npc, npcId: npc.getId(), location: { x: 1302, y: 1312, z: 0 }, remains: null };
  PM.emitNpcDeath(death);
  PM.emitNpcDeath(death);
  assert.equal(completions.length, 1);
  assert.deepEqual([completions[0].location.getX(), completions[0].location.getY()], [1304, 1314]);
  assert.equal(completions[0].endedAt, session.fight.diedAt);
});

for (const how of ["logout", "server shutdown"]) test(`a ${how} while crossing the fire wall saves the player outside the arena`, (t) => {
  const { player, session } = encounter(t);
  const players = World.getPlayers();
  player.setRegistered(false); // the world's list registers it
  assert.equal(players.add(player, false), true);
  t.after(() => players.remove(player));
  player.setLocation(new core.Location(1304, 1305, 0));
  assert.equal(FireWall.pass({ player, objectId: Common.ids.locs.flames, location: { x: 1304, y: 1306, z: 0 } }), true);
  assert.notEqual(player.getAttribute("agility.obstacle"), null, "crossing");

  if (how === "logout") players.remove(player);
  else PM.emitServerShutdown({ timestamp: Date.now() });
  const [x, y] = session.arena.def.outside;
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [x, y]);
  assert.equal(player.getAttribute("agility.obstacle"), null, "and free");
  assert.equal(session.ended, true);
});
