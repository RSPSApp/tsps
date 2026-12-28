// Run after `yarn build`: node --test tests/scripted-hits-logout.test.cjs
// A hit from a fight's script counts for the logout timer as an ordinary attack does (docs/logout.md): the button is
// refused for 16 ticks after it lands. Real players in a real world, with the monsters' own specials.
const assert = require('node:assert/strict');
const { before, after, beforeEach, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const REFUSAL = "You can't log out until 10 seconds after the end of combat.";
const HOLD_TICKS = 16;
const HERE = [2985, 3850, 0], SAFE = [3222, 3218, 0], LAIR = [3358, 10335, 0];
const plugin = (file) => require(`../plugins/${file}`);
let core, api, it;

before(async () => { ({ core, api } = await World.start([HERE, SAFE, LAIR])); });
after(() => World.stop());

/** A monster's combat method, made as its plugin makes it. */
const method = (file) => new (plugin(file)._test.combatClass(api))();
const refusal = () => it.logoutRefusal();
const combat = () => it.getCombat();
const queue = (...hits) => combat().getHitQueue().addPendingDamage(hits);
const red = (amount = 3) => new core.HitDamage(amount, core.HitMask.RED);

function monster(t, name, [x, y, z] = HERE) {
  const npc = api.spawnNpc({ id: core.NpcIdentifiers[name], x: x + 3, y, z, wanderRadius: 0 });
  assert.ok(npc, name);
  npc.getMovementQueue().setBlockMovement(true);
  npc.setNeverAttacks?.(true);
  t.after(() => { api.removeNpc(npc); World.tick(); });
  return npc;
}

/** The hit lands within `limit` ticks, on this very tick; the button is refused until 16 ticks later. */
function heldFor16(limit = 10) {
  assert.ok(World.until(() => combat().ticksSinceAttacked() === 0, limit), 'the hit counts as it lands');
  assert.ok(combat().getAttacker() == null, 'nobody becomes the one they are fighting');
  assert.equal(refusal(), REFUSAL);
  World.tick(HOLD_TICKS - 1);
  assert.equal(refusal(), REFUSAL);
  World.tick();
  assert.equal(refusal(), null);
}

function doesNotHold() {
  const before = it.getHitpoints();
  assert.ok(World.until(() => it.getHitpoints() < before, 10), 'the damage lands');
  assert.equal(refusal(), null);
}

beforeEach((t) => { it = World.player(t, HERE); World.tick(); assert.equal(refusal(), null); });

test("the logout button is refused after a monster's special, as after its ordinary attack", async (t) => {
  const fanatic = monster(t, 'CHAOS_FANATIC');
  method('bosses/ChaosFanatic.plugin').explode(fanatic, it);
  assert.ok(World.until(() => combat().ticksSinceAttacked() === 0, 10));
  const told = t.mock.method(it.getSession(), 'refuseLogout', () => {});
  await World.send(it, { type: 'logout' });
  World.tick(2);
  assert.deepEqual(told.mock.calls.map(({ arguments: [line] }) => line), [REFUSAL]);
  assert.ok(it.isRegistered());
});

test('explosions on the tile a player stands on', (t) => {
  const fanatic = monster(t, 'CHAOS_FANATIC');
  method('bosses/ChaosFanatic.plugin').explode(fanatic, it);
  heldFor16();
  const archaeologist = monster(t, 'CRAZY_ARCHAEOLOGIST');
  const at = it.getLocation();
  method('bosses/CrazyArchaeologist.plugin').explodeBooks(archaeologist, it, [{ x: at.getX(), y: at.getY() }], 0);
  heldFor16();
});

test('a knockback', () => {
  it.moveTo(new core.Location(...LAIR));
  const { BEARS, knockBack } = plugin('bosses/wildernessbosses/Bears.WildernessBosses')._test;
  const [id, bear] = Object.entries(BEARS)[0];
  const npc = new core.NPC(Number(id), new core.Location(LAIR[0] + 3, LAIR[1], 0));
  knockBack(npc, bear, it);
  heldFor16();
});

test("damage a boss's script deals by itself", () => {
  for (const [file, land] of [
    ['bosses/cerberus/Common.Cerberus', (m) => m.hurtPlayer(it, 5)],
    ['bosses/grotesqueguardians/Common.GrotesqueGuardians', (m) => m.hurtPlayer(it, 5)],
    ['bosses/shellbane/Common.ShellbaneGryphon', (m) => m.hurtPlayer(it, 5)],
    ['bosses/zalcano/Common.Zalcano', (m) => m.hurtPlayer(it, 5)],
    ['bosses/alchemicalhydra/Common.AlchemicalHydra', (m) => m.hurtPlayer(it, 5)],
    ['bosses/nex/Common.Nex', (m) => m.damage(it, 5)],
    ['bosses/nightmare/Common.Nightmare', (m) => m.damage(it, 5)],
    ['bosses/phantommuspah/Hits.PhantomMuspah', (m) => m.damage(it, 5)],
    ['bosses/tormenteddemons/Shared.TormentedDemons', (m) => m.damage(it, 5)],
    ['bosses/vardorvis/Common.Vardorvis', (m) => m.damage(it, 5)],
    ['bosses/doom/Shared.DoomOfMokhaiotl', (m) => m.damage(it, 5)],
    ['bosses/moonsofperil/Attacks.MoonsOfPeril', (m) => m.miss(it)],
    ['minigames/tfa/Shared.FracturedArchive', (m) => m.damage(it, 5)],
    ['minigames/tfa/Shared.FracturedArchive', (m) => m.damageNow(it, 5)],
  ]) {
    land(plugin(file));
    heldFor16();
    it.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  }
});

test('a hit whose script names the monster, and one that does no damage', (t) => {
  const npc = monster(t, 'CHAOS_FANATIC');
  queue(red().setSource(npc));
  heldFor16();
  queue(red(0).markAttack());
  heldFor16();
});

test("poison, venom and a boss's poison splats don't hold it", (t) => {
  const npc = monster(t, 'CHAOS_FANATIC');
  core.CombatFactory.poisonEntity(it, 30);
  assert.ok(World.until(() => it.getHitpoints() < 99, 60), 'the poison lands');
  assert.equal(refusal(), null);
  it.setPoisonDamage(0);
  queue(new core.HitDamage(6, core.HitMask.GREEN).setSource(npc));
  doesNotHold();
  plugin('bosses/alchemicalhydra/Common.AlchemicalHydra').hurtPlayer(it, 6, true);
  doesNotHold();
  plugin('bosses/doom/Shared.DoomOfMokhaiotl').damage(it, 6, 'GREEN');
  doesNotHold();
  const Archive = plugin('minigames/tfa/Shared.FracturedArchive');
  Archive.damageNow(it, 6, 'GREEN');
  Archive.damageNow(it, 6, 'RED', { attack: false });
  assert.ok(it.getHitpoints() < 88, 'the damage lands');
  World.tick();
  assert.equal(refusal(), null);
});

test("nor do the raids' boss hits, which are marked for Dinh's bulwark alone: leaving a raid has rules of its own", () => {
  for (const raid of ['tob/Shared.TheatreOfBlood', 'toa/Shared.TombsOfAmascut', 'cox/Shared.ChambersOfXeric']) {
    plugin(`minigames/${raid}`).bossHit(it, 5);
    doesNotHold();
  }
});

test("nor do a trap, a rebound, the player's own damage or a bystander's", (t) => {
  const npc = monster(t, 'CHAOS_FANATIC');
  queue(red());
  doesNotHold();
  queue(red().setSource(it));
  doesNotHold();
  queue(red().markReflected().setSource(npc));
  doesNotHold();
  plugin('bosses/nex/Common.Nex').damage(it, 5, { own: true });
  doesNotHold();
  npc.setFlag(core.CombatFactory.BYSTANDER_FLAG);
  queue(red().setSource(npc));
  doesNotHold();
});

test('the one a player is fighting, retaliation and the time since a player hit them stay as they were', (t) => {
  const npc = monster(t, 'CHAOS_FANATIC');
  it.setAutoRetaliate(true);
  queue(red().setSource(npc), red().markAttack());
  World.tick(3);
  assert.ok(combat().ticksSinceAttacked() <= 2);
  assert.ok(combat().getAttacker() == null);
  assert.ok(combat().getTarget() == null);
  assert.equal(combat().ticksSinceAttackedByPlayer(), Infinity);
  assert.equal(npc.getCombat().ticksSinceAttacked(), Infinity);
});

test('a player whose connection is gone leaves within 60 seconds, however long they stand in a hazard', () => {
  queue(red(1).markAttack());
  World.tick();
  it.requestLogout();
  let ticks = 0;
  for (; it.isRegistered() && ticks < 150; ticks++) {
    it.setHitpoints(99);
    queue(red(1).markAttack());
    World.tick();
  }
  assert.ok(ticks > HOLD_TICKS && ticks <= 102, `gone after ${ticks} ticks`);
});
