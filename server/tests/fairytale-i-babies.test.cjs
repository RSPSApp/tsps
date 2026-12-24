// Run after `yarn build`: node --test tests/fairytale-i-babies.test.cjs
//
// What the baby tanglefootii do as the Tanglefoot goes, as four public rsprox.com recordings on normal worlds show it:
// b85fec742e26406f99241ade6214c86a ticks 3100-3115 (revision 241), e0026b105b1d48278e5baae56c8e26da ticks 3496-3507,
// 39e3bdf7192f4aca8656d74c4aab3351 ticks 230-246 and cb8f268e2ce7447ab66be3701d09505d ticks 10877-10894 (revision 243).
// Whole world ticks, real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { h, OUTSIDE_GROVE, GROVE_WALL, GROVE_WALL_LOC, setup, enterGrove, sentAt, worldTicks, owned } = require("./fairytale-i-harness.cjs");

/** tanglefoot_death and tanglefoot_attack, which the babies share, and tanglewood_small_death. */
const DEATH = 3263, ATTACK = 3262, BABY_DEATH_SOUND = 826;
const MAX_FIGHT = 200;

before(setup);
after(h.teardown);

/** In the copy, next to the Tanglefoot, with what each NPC of it plays recorded. */
async function arena(t) {
  const f = await enterGrove(t);
  const { Skill, Location } = h.core;
  for (const skill of [Skill.HITPOINTS, Skill.DEFENCE, Skill.ATTACK]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  f.animated = [];
  f.faced = [];
  f.areaSounds = [];
  for (const npc of owned(f)) {
    const play = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => { f.animated.push({ tick: f.tick, npc, id: animation.getId() }); return play(animation); };
    const face = npc.setPositionToFace.bind(npc);
    npc.setPositionToFace = (tile) => { if (tile) f.faced.push({ tick: f.tick, npc, x: tile.getX(), y: tile.getY(), distance: npc.getLocation().getDistance(tile) }); return face(tile); };
  }
  const sender = f.player.getPacketSender(), send = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, x, y, level, loops, delay, radius, ...rest) => {
    f.areaSounds.push({ tick: f.tick, id, x, y, radius });
    return send(id, x, y, level, loops, delay, radius, ...rest);
  };
  const tile = f.tanglefoot.getLocation();
  f.player.moveTo(new Location(tile.getX() + 1, tile.getY(), 0));
  await worldTicks(f, 6);
  f.babies = owned(f).filter((npc) => npc !== f.tanglefoot);
  return f;
}

/** Fights with the weapon in hand until the Tanglefoot is gone; returns the tick it went. */
async function untilGone(f) {
  f.tanglefoot.setHitpoints(1);
  await f.connection.dispatch([{ type: "npc_option", index: f.tanglefoot.getIndex(), clickType: 2 }]);
  for (let i = 0; i < MAX_FIGHT && f.tanglefoot.isRegistered(); i++) await worldTicks(f);
  assert.equal(f.tanglefoot.isRegistered(), false, "the Tanglefoot is dead");
  return f.tick;
}

// The last two: a second baby comes too, the nearest and the farthest of the rest (cb8f268e ticks 10879-10891).
for (const [which, delay, second] of [[0, 0], [1, 0], [3, 1], [5, 2], [6, 2], [2, 0, 0], [4, 1, 4]]) {
  test(`the Tanglefoot goes: baby ${which} dies ${delay} ticks later, ${second === undefined ? "the nearest other attacks" : `the nearest other and rest ${second} come`}, and all turn to the player`, async (t) => {
    const f = await arena(t);
    const random = h.core.Misc.randomInclusive;
    // The scene's draws: which of the seven dies, how much later, whether a second of the rest comes, and which.
    t.mock.method(h.core.Misc, "randomInclusive", (min, max) => {
      if (f.tanglefoot.getHitpoints() > 0) return random(min, max);
      if (min === 1 && max === 4) return second === undefined ? 4 : 1;
      if (min !== 0) return random(min, max);
      return { 6: which, 2: delay, 4: second }[max] ?? random(min, max);
    });
    const gone = await untilGone(f);
    t.mock.restoreAll(); // the fight after it draws freely
    const [dying, ...more] = f.babies.filter((npc) => npc.getEnabledOps() === 0), at = f.player.getLocation();
    assert.ok(dying && !more.length, "one baby can no longer be clicked");
    const near = (npc) => npc.getLocation().getDistance(at);
    // As they stood when they turned: the nearest may have stepped since.
    const stood = (npc) => f.faced.find((e) => e.npc === npc && e.tick === gone).distance;
    const others = f.babies.filter((npc) => npc !== dying).sort((a, b) => stood(a) - stood(b));
    const attackers = others.filter((npc) => npc.getCombat().getTarget() === f.player);
    assert.deepEqual(attackers, second === undefined ? [others[0]] : [others[0], others[1 + second]]);
    const [x, y] = [at.getX(), at.getY()];
    for (const npc of f.babies) assert.ok(f.faced.some((e) => e.npc === npc && e.tick === gone && e.x === x && e.y === y), "it turns to the player");
    const deathHeard = near(dying) <= 15;
    await worldTicks(f, 4);
    assert.deepEqual(f.animated.filter(({ npc, id }) => npc === dying && id === DEATH).map(({ tick }) => tick - gone), [delay]);
    // Sent to players within 15 tiles; recorded from 1, 2, 2 and 13 tiles away.
    assert.deepEqual(f.areaSounds.filter(({ id }) => id === BABY_DEATH_SOUND).map(({ tick, radius }) => [tick - gone, radius]), deathHeard ? [[delay, 10]] : []);
    assert.deepEqual(f.babies.filter((npc) => !npc.isRegistered()), [dying], "and is gone, alone");
  });
}

test("a player who leaves the grove as the Tanglefoot falls leaves no baby behind", async (t) => {
  const f = await arena(t);
  f.tanglefoot.setHitpoints(0);
  await worldTicks(f, 1);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  await worldTicks(f, 6);
  assert.deepEqual(f.babies.filter((npc) => npc.isRegistered()), []);
  assert.equal(f.areaSounds.filter(({ id }) => id === BABY_DEATH_SOUND).length, 0);
});

test("a baby's own death stirs no other baby", async (t) => {
  const f = await arena(t);
  const [first, ...rest] = f.babies;
  first.setHitpoints(0);
  await worldTicks(f, 6);
  assert.deepEqual(rest.filter((npc) => npc.getEnabledOps() === 0 || npc.getCombat().getTarget()), []);
});

// The Wiki: only magic secateurs hurt it, "with the exception of a ring of recoil" (Tanglefoot), and "NPCs killed with only
// ring of recoil damage will typically not drop any loot" (Ring of recoil).
test("a Tanglefoot killed by a ring of recoil alone drops nothing, its babies answer too, and the way in brings another", async (t) => {
  const f = await arena(t);
  const { Equipment, Item, ItemIdentifiers, Location } = h.core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(-1, 0));
  f.player.getEquipment().setItem(Equipment.RING_SLOT, new Item(ItemIdentifiers.RING_OF_RECOIL, 1));
  await untilGone(f);
  assert.ok(f.messages.some(({ text }) => text === "I can't deal any damage..."), "bare hands do nothing");
  assert.ok(!f.messages.some(({ text }) => text.includes("Untradeable drop")));
  assert.equal(f.babies.filter((npc) => npc.getEnabledOps() === 0).length, 1);
  assert.equal(h.stage(f), 70);
  f.player.moveTo(new Location(...OUTSIDE_GROVE));
  f.player.getInventory().add(new Item(ItemIdentifiers.MAGIC_SECATEURS, 1), false);
  await worldTicks(f, 12);
  await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
  await h.continueLine(f);
  await h.continueLine(f);
  h.ticks(f, 2);
  const again = owned(f).find((npc) => npc.getId() === h.core.NpcIdentifiers.TANGLEFOOT);
  assert.ok(again && again !== f.tanglefoot && again.getHitpoints() > 1, "a new Tanglefoot");
});

// b85fec742e26406f99241ade6214c86a ticks 2957-3002, with the secateurs (2958, 2985) and with magic (2992-3002).
test("the tan baby's own sounds: 827 as a hit lands on it, 825 as it attacks", async (t) => {
  const f = await arena(t);
  const { NpcIdentifiers } = h.core;
  const baby = f.babies.find((npc) => npc.getId() === NpcIdentifiers.BABY_TANGLEFOOT);
  f.player.moveTo(baby.getLocation().clone()); // the tile beside it may be behind scenery
  await worldTicks(f, 2);
  f.packets.length = 0;
  await f.connection.dispatch([{ type: "npc_option", index: baby.getIndex(), clickType: 2 }]);
  const heard = (id) => sentAt(f, encodeSound(id, { loops: 1, delay: 0 }));
  for (let i = 0; i < MAX_FIGHT && !(heard(827).length && heard(825).length); i++) await worldTicks(f);
  assert.ok(heard(827).length, "tanglewood_small_hit");
  const attacks = f.animated.filter(({ npc, id }) => npc === baby && id === ATTACK).map(({ tick }) => tick);
  assert.ok(attacks.length && attacks.every((tick) => heard(825).includes(tick)), "tanglewood_small_attack with every attack");
});
