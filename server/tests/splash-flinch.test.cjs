// A splashed monster's flinch starts one tick after the cast, not when the spell would have landed. Wiki (Flinching): "If the
// opponent is attacked with a magical attack which splashes, the retaliation delay starts one tick after the attack instead
// of when the projectile lands on them." rsprox.com, both rev 242: a kalphite worker splashed from four tiles away
// (4487ef3bc22947f2b46496b584cf5619) faces the caster at t12546 and attacks at t12548 after the t12545 cast; a basilisk
// beside its caster (34d74acb07254b9fb1c3921d9cedfe00) at t154 and t156 after t153. docs/single-combat.md.
//
// Run after `yarn build`: node --test tests/splash-flinch.test.cjs
// Every plugin is loaded, the ticks are the world's own and the player really casts Fire Strike; only the accuracy is fixed.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Titans = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
const Elementals = require("../plugins/bosses/royaltitans/Minions.RoyalTitans");
const { FIRE_MINION_ID, ARENA_ENTRY, ARENA_MIDDLE } = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
const { tick, until, player, castNext } = world;

const [WORKER, BASILISK] = [956, 417];
/** Open ground east of Varrock (the recording's cave is for Slayer tasks), and the basilisk's own tiles. */
const WORKER_AT = [3275, 3440], FROM_FAR = [3274, 3444];
const BASILISK_AT = [2745, 9998], FROM_BESIDE = [2746, 9998];
/** Multi-combat in the Wilderness. */
const MULTI_AT = [3240, 3625];
const LUMBRIDGE = [3222, 3218], CAVE_ENTRANCE = [2437, 5166], CAVE = [2400, 5088];
const [HIT, MISS] = [true, false];
let core;
const attacks = [];

before(async () => {
  let api;
  ({ core, api } = await world.start([WORKER_AT, BASILISK_AT, MULTI_AT, CAVE_ENTRANCE, CAVE]));
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
  api.onCustomEvent("combat:attack-finished", ({ attacker }) => attacks.push({ attacker, at: core.World.getProcessCycle() }));
});
after(world.stop);

/** A player on `from` and a monster of their own on `at`; the player's next casts hit or miss as `rolls` says, in order. */
function scene(t, npcId, at, from, rolls) {
  attacks.length = 0;
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", (attacker) => attacker.isPlayer() && rolls.shift() === HIT);
  const it = player(t, from);
  const npc = core.NPC.create(npcId, new core.Location(at[0], at[1], 0));
  npc.setSpawnPosition(npc.getLocation().clone());
  core.World.getAddNPCQueue().push(npc);
  core.World.markActiveRegionsDirty();
  tick();
  assert.ok(npc.isRegistered());
  npc.setHitpoints(5000);
  assert.equal(core.CombatFactory.getMethod(npc).attackSpeed(npc), 4);
  t.after(() => { core.World.getRemoveNPCQueue().push(npc); tick(); });
  const by = (attacker) => attacks.filter((attack) => attack.attacker === attacker).map((attack) => attack.at);
  /** Casts once and puts the spell away. Returns the tick of the cast. */
  function cast() {
    const before = by(it).length;
    castNext(it, "FIRE_STRIKE");
    it.getCombat().attack(npc);
    assert.ok(until(() => by(it).length > before, 12), "the spell is cast");
    it.getCombat().reset();
    return by(it).at(-1);
  }
  return { it, npc, cast, answers: () => by(npc) };
}

for (const [what, ...place] of [
  ["from four tiles away, a kalphite worker", WORKER, WORKER_AT, FROM_FAR],
  ["beside it, a basilisk", BASILISK, BASILISK_AT, FROM_BESIDE],
]) {
  test(`splashed ${what} faces the caster the tick after the cast and attacks two later`, (t) => {
    const { it, npc, cast, answers } = scene(t, ...place, [MISS]);
    const castAt = cast();
    assert.ok(npc.getInteractingMobile() !== it, "not on the cast's own tick");
    tick();
    assert.ok(npc.getInteractingMobile() === it, "the tick after");
    assert.ok(until(() => answers().length > 0, 10));
    assert.equal(answers()[0] - castAt, 3);
  });
}

test("a spell that hits is still answered from its landing", (t) => {
  const { it, npc, cast, answers } = scene(t, WORKER, WORKER_AT, FROM_FAR, [HIT]);
  const landings = [];
  t.mock.method(npc.getCombat(), "setUnderAttack", (attacker) => { if (attacker === it) landings.push(core.World.getProcessCycle()); });
  const castAt = cast();
  assert.ok(until(() => answers().length > 0, 12));
  assert.ok(landings[0] - castAt >= 2, `it lands ${landings[0] - castAt} ticks after the cast`);
  assert.equal(answers()[0] - landings[0], 2);
});

test("held off, it flinches at the next splash cast 7 ticks after its attack was due, and not at one cast after 6", (t) => {
  for (const [wait, answered] of [[7, 3], [6, null]]) {
    const { npc, cast, answers } = scene(t, WORKER, WORKER_AT, FROM_FAR, [MISS, MISS]);
    npc.getMovementQueue().setBlockMovement(true);
    const due = cast() + 3;
    assert.ok(until(() => core.World.getProcessCycle() >= due + wait - 1, 20));
    const castAt = cast();
    assert.equal(castAt, due + wait);
    assert.deepEqual(answers(), [], "it can't reach the player");
    assert.equal(npc.getCombat().getAttackDelay() > 0, answered != null);
  }
});

/** The ticks of `attacker`'s attacks since the scene began. */
const attacksOf = (attacker) => attacks.filter((attack) => attack.attacker === attacker).map((attack) => attack.at);
const at = (it, x, y) => { it.moveTo(new core.Location(x, y, it.getLocation().getZ())); it.setNeedsPlacement(false); };

for (const [wait, turns] of [[7, true], [6, false]]) {
  test(`a second player's splash cast ${wait} ticks after its attack was due ${turns ? "turns it on them at once" : "doesn't turn it"}`, (t) => {
    const { it, npc } = scene(t, WORKER, WORKER_AT, [WORKER_AT[0] - 1, WORKER_AT[1]], [MISS]);
    npc.getCombat().attack(it);
    assert.ok(until(() => attacksOf(npc).length > 0, 10));
    // It can't follow the first player, who never hit it.
    npc.getMovementQueue().setBlockMovement(true);
    at(it, WORKER_AT[0], WORKER_AT[1] + 5);
    const due = attacksOf(npc)[0] + 4;
    const second = player(t, FROM_FAR);
    assert.ok(until(() => core.World.getProcessCycle() >= due + wait - 1, 20));
    assert.ok(npc.getCombat().getTarget() === it, "still set on the first player");
    castNext(second, "FIRE_STRIKE");
    second.getCombat().attack(npc);
    assert.ok(until(() => attacksOf(second).length > 0, 3));
    second.getCombat().reset();
    assert.equal(attacksOf(second)[0], due + wait);
    tick();
    assert.equal(npc.getCombat().getTarget() === second, turns);
  });
}

test("a splash cast on the tick another player's hit lands doesn't set the attack back", (t) => {
  const answered = [];
  for (const splash of [false, true]) {
    const { it, npc } = scene(t, WORKER, MULTI_AT, [MULTI_AT[0], MULTI_AT[1] + 1], [HIT, MISS]);
    const second = player(t, [MULTI_AT[0] + 1, MULTI_AT[1]]);
    castNext(it, "FIRE_STRIKE");
    it.getCombat().attack(npc);
    assert.ok(until(() => attacksOf(it).length > 0, 12));
    it.getCombat().reset();
    tick();
    if (splash) { castNext(second, "FIRE_STRIKE"); second.getCombat().attack(npc); }
    assert.equal(npc.getCombat().ticksSinceAttackedByPlayer(), Infinity, "the hit hasn't landed yet");
    tick();
    assert.equal(npc.getCombat().ticksSinceAttackedByPlayer(), 0, "it lands");
    second.getCombat().reset();
    if (splash) assert.deepEqual(attacksOf(second), [core.World.getProcessCycle()], "cast on that tick");
    assert.ok(until(() => attacksOf(npc).length > 0, 10));
    answered.push(attacksOf(npc)[0] - attacksOf(it)[0]);
  }
  assert.equal(answered[1], answered[0]);
});

test("a splash no cast announced, on the elementals beside a Royal Titans water spell's target, is answered as it arrives", (t) => {
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  t.mock.method(Math, "random", () => 0.99); // the elementals' own roll
  attacks.length = 0;
  const it = player(t, LUMBRIDGE);
  const session = Titans._test.createSession(it);
  t.after(() => session.area.destroy());
  session.players.push(it);
  Titans._test.placeInArena(session, it);
  it.setNeedsPlacement(false);
  tick(4);
  at(it, it.getLocation().getX() - ARENA_ENTRY[0] + ARENA_MIDDLE[0], it.getLocation().getY() - ARENA_ENTRY[1] + ARENA_MIDDLE[1] - 2);
  const [x, y] = [it.getLocation().getX(), it.getLocation().getY()];
  Elementals.spawnTrio(session, FIRE_MINION_ID, [[x + 1, y + 4], [x, y + 4], [x - 1, y + 4]]);
  const trio = [...session.minions];
  assert.equal(trio.length, 3);
  tick();
  for (const elemental of trio) {
    session.minions.add(elemental); // the fight's own task drops those it didn't call itself for a tick
    elemental.getMovementQueue().reset();
    elemental.getMovementQueue().setBlockMovement(true);
    elemental.setHitpoints(500);
  }
  const middle = trio.find((elemental) => trio.every((other) => Math.abs(other.getLocation().getX() - elemental.getLocation().getX()) <= 1));
  const beside = trio.find((elemental) => elemental !== middle);
  const arrivals = [], delays = [];
  const combat = beside.getCombat(), extend = combat.extendAttackDelay.bind(combat), under = combat.setUnderAttack.bind(combat);
  t.mock.method(combat, "setUnderAttack", (attacker) => { arrivals.push(core.World.getProcessCycle()); return under(attacker); });
  t.mock.method(combat, "extendAttackDelay", (ticks) => { delays.push([core.World.getProcessCycle(), ticks]); return extend(ticks); });
  castNext(it, "WATER_STRIKE");
  it.getCombat().attack(middle);
  assert.ok(until(() => delays.length > 0, 14));
  assert.deepEqual(delays[0], [arrivals[0], Math.floor(core.CombatFactory.getMethod(beside).attackSpeed(beside) / 2)]);
});

test("a Fight Caves healer splashed from ten tiles away comes for a player who steps back", (t) => {
  attacks.length = 0;
  let lands = true;
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", (attacker) => attacker.isPlayer() && lands);
  const { TZTOK_JAD, YT_HURKOT } = core.NpcIdentifiers;
  const it = player(t, [CAVE_ENTRANCE[0] + 1, CAVE_ENTRANCE[1] + 2]);
  it.setAttribute("tzhaar:fight-cave-start-wave", 63);
  const entrance = core.ObjectIdentifiers.CAVE_ENTRANCE_44, tile = new core.Location(...CAVE_ENTRANCE, 0);
  PluginManager.emitObjectInteraction({ player: it, objectId: entrance, clickType: 1, location: tile, object: new core.GameObject(entrance, tile, 10, 0, null) });
  tick(3);
  it.getPacketSender().sendInterfaceRemoval();
  const mine = (id) => world.npcs((npc) => npc.getId() === id && npc.getPrivateArea() === it.getPrivateArea());
  assert.ok(until(() => mine(TZTOK_JAD).length > 0, 60), "Jad comes");
  const [jad] = mine(TZTOK_JAD);
  t.mock.method(jad.getCombat(), "performNewAttack", () => false); // he keeps still, so the player lives
  const wait = (ticks) => tick(ticks, () => { it.setHitpoints(99); jad.setHitpoints(120); });
  wait(1);
  at(it, jad.getLocation().getX() + 2, jad.getLocation().getY() - 4);
  castNext(it, "FIRE_STRIKE");
  it.getCombat().attack(jad);
  assert.ok(until(() => mine(YT_HURKOT).length > 0, 25), "the healers come");
  it.getCombat().reset();
  wait(30);

  // A spot ten tiles from a healer that reaches it, with room to step back.
  const area = it.getPrivateArea();
  const open = (x, y) => (core.RegionManager.getClipping(x, y, jad.getLocation().getZ(), area) & core.RegionManager.BLOCKED_MASK) === 0;
  let spot = null;
  for (const healer of mine(YT_HURKOT)) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const from = healer.getLocation();
    if (spot || ![9, 10, 11, 12].every((far) => open(from.getX() + dx * far, from.getY() + dy * far))) continue;
    at(it, from.getX() + dx * 10, from.getY() + dy * 10);
    if (it.getCombat().resolveCanReachForCurrentCycle(core.CombatFactory.MAGIC_COMBAT, healer)) spot = { healer, dx, dy };
  }
  assert.ok(spot, "a spot ten tiles from a healer");
  const { healer, dx, dy } = spot;
  lands = false;
  const before = attacksOf(it).length;
  castNext(it, "FIRE_STRIKE");
  it.getCombat().attack(healer);
  assert.ok(until(() => attacksOf(it).length > before, 8), "the spell is cast");
  it.getCombat().reset();
  const from = it.getLocation();
  core.PathFinder.calculateWalkRoute(it, from.getX() + dx, from.getY() + dy);
  wait(12);
  assert.ok(healer.getCombat().getTarget() === it);
});
