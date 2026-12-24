// Run after `yarn build`: node --test tests/eyes-of-glouphrie-creatures.test.cjs
//
// The six creatures of the Gnome Stronghold, as public rsprox.com recordings on normal worlds show them
// (docs/quests/eyes-of-glouphrie-creatures.md). Real packets, every plugin, the server's boot order and spawn table.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const BITS = "quest.the_eyes_of_glouphrie.bits", SPOKEN = 1 << 5, killed = (index) => 1 << (6 + index);
const ALL_KILLED = [0, 1, 2, 3, 4, 5].reduce((bits, index) => bits | killed(index), 0);
const REVEALED = 2503;
const CUTE = 0, EVIL = 1, GONE = 2;
/** [multinpc, its varbit, cute form, evil form, where it was recorded: x from, to, y from, to, plane]. */
const CREATURES = [
  [1239, 2504, 1240, 1241, [2403, 2411, 9815, 9825, 0]],
  [1242, 2505, 1243, 1244, [2464, 2467, 3493, 3498, 0]],
  [1245, 2506, 1246, 1247, [2464, 2467, 3494, 3501, 3]],
  [1248, 2507, 1249, 1250, [2416, 2426, 3521, 3531, 0]],
  [1254, 2509, 1255, 1256, [2457, 2467, 3439, 3449, 0]],
  [1251, 2508, 1252, 1253, [2457, 2464, 3384, 3389, 0]],
];
const OPERATIONAL = 10, SPIES_DEFEATED = 11;

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2408, 9820], [2466, 3496], [2466, 3479], [2421, 3526], [2462, 3444], [2461, 3385]], { definitions: true });
});
after(h.teardown);

const spawnOf = (id) => SPAWNS.find((spawn) => spawn.id === id);
function actor(t, stage, bits = 0, at = [2408, 9819, 0], items = []) {
  const f = h.actor(t, { stage: 0, at, done: ["grand_tree"], items });
  f.player.setAttribute(BITS, bits);
  h.quest().setStage(f.player, stage);
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH, h.core.Skill.MAGIC]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  return f;
}
const forms = (f) => CREATURES.map(([, varbit]) => f.player.getPacketSender().getVarbit(varbit));
/** The creature as the spawn table puts it there. */
function creature(f, index) {
  const { x, y, level, id } = spawnOf(CREATURES[index][0]);
  const npc = h.spawn(f, id, [x, y, level]);
  f.player.moveTo(new h.core.Location(x - 1, y, level));
  return npc;
}
/** Clicks Attack and lets the whole world run until the creature has fallen, or a minute has passed. */
async function attack(f, npc) {
  h.core.World.process();
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 100 && npc.isRegistered(); i++) h.core.World.process();
}

// First, as the other tests' creatures come back too.
test("a killed creature is back after the recorded 19 ticks, still gone for who killed it", async (t) => {
  const f = actor(t, OPERATIONAL, SPOKEN);
  const npc = creature(f, 1);
  await attack(f, npc);
  const here = () => [...h.core.World.getNpcs()].find((other) => other?.getId?.() === 1242 && other.isRegistered());
  assert.equal(here(), undefined);
  let ticks = 0;
  while (!here() && ticks < 40) { h.core.World.process(); ticks++; }
  const back = here();
  f.npcs.push(back);
  assert.equal(ticks, 19, "dcbee996 ticks 2644 to 2663");
  assert.deepEqual([back.getLocation().getX(), back.getLocation().getY()], [2466, 3496]);
  assert.equal(h.core.CacheDefinitions.resolveNpc(1242, f.player.getPacketSender()).id, 716, "the form without a model or a name");
});

test("each creature spawns where it was recorded, for everyone, on a tile the player can stand on", (t) => {
  for (const [id, , , , [x1, x2, y1, y2, z]] of CREATURES) {
    const { x, y, level } = spawnOf(id);
    assert.ok(x >= x1 && x <= x2 && y >= y1 && y <= y2 && level === z, `${id} at ${x},${y},${level}`);
    const at = new h.core.Location(x, y, level);
    assert.equal(h.core.RegionManager.blocked(at, null), false, `${id} stands on a blocked tile`);
  }
  assert.equal(SPAWNS.filter((spawn) => spawn.id === 1239).length, 3, "Izzie's multinpc also stands south of the Grand Tree and up it");
  const { x, y } = spawnOf(1248);
  assert.deepEqual([x, y], [2421, 3526], "five tiles each way in rsprox.net 4155 and 4263");
});

test("the forms follow the quest: cute, Izzie with the machine, all six with Brimstail's talk, and gone", (t) => {
  const f = actor(t, 9);
  assert.deepEqual(forms(f), [CUTE, CUTE, CUTE, CUTE, CUTE, CUTE]);
  h.quest().setStage(f.player, OPERATIONAL);
  assert.deepEqual(forms(f), [EVIL, CUTE, CUTE, CUTE, CUTE, CUTE]);
  f.player.setAttribute(BITS, SPOKEN | killed(3));
  for (const [, varbit] of CREATURES) f.player.getPacketSender().sendVarbit(varbit, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(forms(f), [EVIL, EVIL, EVIL, GONE, EVIL, EVIL], "a login restores them");
  assert.equal(f.player.getPacketSender().getVarbit(REVEALED), 1);
  h.quest().setStage(f.player, 12);
  assert.deepEqual(forms(f), [GONE, GONE, GONE, GONE, GONE, GONE]);
});

test("Brimstail's talk turns the other five as \"Phew!\" is picked, also when Izzie is already dead", async (t) => {
  for (const bits of [0, killed(0)]) {
    const f = actor(t, OPERATIONAL, bits, [2409, 9816, 0]);
    const npc = h.spawn(f, 4913, [2409, 9817, 0]);
    await h.talk(f, npc);
    await h.continueLine(f);
    assert.deepEqual(forms(f).slice(1), [CUTE, CUTE, CUTE, CUTE, CUTE]);
    await h.choose(f, "Phew! I've got that machine working now. What do I need to do now?");
    assert.deepEqual(forms(f), [bits ? GONE : EVIL, EVIL, EVIL, EVIL, EVIL, EVIL]);
  }
});

for (const [index, [id, varbit, cuteId, evilId]] of CREATURES.entries()) {
  test(`creature ${id}: a real attack kills it for this player only`, async (t) => {
    const f = actor(t, OPERATIONAL, SPOKEN), other = actor(t, 9);
    const npc = creature(f, index);
    assert.deepEqual([npc.getContentId(f.player), npc.getContentId(other.player)], [evilId, cuteId]);
    assert.equal(npc.getHitpoints(), 1);
    await attack(f, npc);
    assert.equal(f.player.getPacketSender().getVarbit(varbit), GONE);
    assert.equal(other.player.getPacketSender().getVarbit(varbit), CUTE);
    assert.deepEqual(f.messages.map((m) => m.text).filter((text) => /spying/.test(text)), ["I've killed 1 spying creatures so far, maybe there are more to find..."]);
    assert.equal(npc.isRegistered(), false);
  });
}

/** One swing, then the player walks a step off without fighting back: true if what the creature took back killed it, not the swing. */
async function reboundKills(f, npc, prepare) {
  prepare(f.player);
  f.player.setAutoRetaliate(false);
  h.core.World.process();
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
  f.connection.processTurnPackets();
  const combat = f.player.getCombat();
  for (let i = 0; i < 10 && !f.animations.length; i++) h.core.World.process();
  combat.reset();
  for (let i = 0; i < 150 && npc.isRegistered(); i++) h.core.World.process();
  assert.equal(npc.isRegistered(), false, "it has fallen");
  return npc.getCombat().getHitQueue().getLastAppliedHit()?.isReflected() === true;
}
for (const [name, prepare] of [
  ["a ring of recoil", (player) => player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL))],
  ["Vengeance", (player) => player.setHasVengeance(true)],
]) {
  test(`a creature killed by ${name} counts like any other kill, once, and drops nothing more`, async (t) => {
    let rebounds = 0;
    for (let fight = 0; fight < 40 && rebounds < 5; fight++) {
      const f = actor(t, OPERATIONAL, SPOKEN);
      for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH]) f.player.getSkillManager().setCurrentLevel(skill, 1, false);
      f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
      f.player.setHitpoints(99);
      const npc = creature(f, 4);
      if (await reboundKills(f, npc, prepare)) rebounds++;
      assert.equal(f.player.getPacketSender().getVarbit(2509), GONE, `fight ${fight}`);
      assert.equal(f.messages.filter((m) => /spying/.test(m.text)).length, 1);
    }
    assert.equal(rebounds, 5, "five of the fights ended by it");
  });
}

test("a creature that is cute to the player cannot be attacked", async (t) => {
  const f = actor(t, 9);
  const npc = creature(f, 0);
  await attack(f, npc);
  assert.equal(npc.getHitpoints(), 1);
  assert.equal(h.core.CombatFactory.canAttackByPolicy?.(f.player, npc) === h.core.CanAttackResponse.CAN_ATTACK, false);
});

test("the sixth kill opens the box and makes 50", async (t) => {
  const f = actor(t, OPERATIONAL, SPOKEN | (ALL_KILLED & ~killed(1)));
  const npc = creature(f, 1);
  await attack(f, npc);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["StatementDialogue", "You've killed all the creatures now, you'd better tell the King..."]);
  assert.equal(h.stage(f), SPIES_DEFEATED);
  assert.equal(f.player.getPacketSender().getVarbit(2497), 50);
  assert.deepEqual(forms(f), [GONE, GONE, GONE, GONE, GONE, GONE]);
});
