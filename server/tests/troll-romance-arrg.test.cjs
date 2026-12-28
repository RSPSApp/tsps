// Run after `yarn build`: node --test tests/troll-romance-arrg.test.cjs
// The fight with Arrg as five rsprox.com recordings send it: the hint arrow on the tick of arrival, the
// sounds of his swings, his rock's flight, and his fall the tick after the last hit
// (0fa27169aa2042b38b4e7adc9fb0ff7b ticks 26548-26662, 6a2e12566b9e46298af1fce846130f3c 4272-4279,
// 8fa6a7185b82467daaa48024ce01b99b 2369-2375, b42dff9d4d424090bf7645134461ba64 2650-2777,
// 78796958eaa94c7f876c99f2734fd7cf 6386-6509). Real packets, whole world ticks, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const { encodeHintArrow, encodeProjectiles, encodeSound, encodeVarbit } = require("../dist/net/protocol/ClientProtocol");

const ARRG = 643;
const ARENA_ENTRY = "2914,3611,0";
const HINT_VARBIT = 14192;
const PROJECTILES = encodeProjectiles([])[0];
const BURTHORPE = [2899, 3555, 0];
let core;

before(async () => {
  h.key = "troll_romance";
  await h.setup([[2914, 3611], [2828, 10095], [2899, 3555]], { definitions: true });
  core = h.core;
  core.CombatPoisonData.init(); // GameBuilder does this at startup
});
after(() => h.teardown());

const where = (mobile) => `${mobile.getLocation().getX()},${mobile.getLocation().getY()},${mobile.getLocation().getZ()}`;
const findArrg = (f) => {
  const npcs = core.World.getNpcs();
  for (let i = 1; i < npcs.capacityReturn(); i++) {
    const npc = npcs.get(i);
    if (npc?.getId() === ARRG && npc.getOwner?.() === f.player) return npc;
  }
  return null;
};

async function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    await core.World.process();
    f.each?.();
  }
}

/** Projectiles in a PROJECTILES packet, by the fields of ClientProtocol's encodeProjectiles. */
function projectiles(packet) {
  const read = (at) => packet.readUInt16BE(at);
  return Array.from({ length: read(3) }, (_, i) => 5 + i * 29).map((at) => ({
    id: read(at), from: [read(at + 2), read(at + 4)], to: [read(at + 9), read(at + 11)], heights: [read(at + 7), read(at + 14)],
    angle: packet[at + 16], progress: read(at + 17), start: read(at + 19), end: read(at + 21),
  }));
}

/** Challenges Arrg through his dialogue; returns on the tick the player lands in the arena. */
async function challenge(t, chance) {
  t.mock.method(Math, "random", () => chance);
  const f = h.actor(t, { stage: 35, at: [2828, 10097, 1], done: ["death_plateau", "troll_stronghold"] });
  const link = f.connection;
  const session = f.player.getSession();
  session.setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  f.player.setAutoRetaliate(false);
  f.packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push([f.tick, Buffer.from(packet)]); return send(packet); };
  f.heard = [];
  const sender = f.player.getPacketSender();
  const synth = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.heard.push([f.tick, id]); return synth(id, ...rest); };
  const area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, x, y, ...rest) => { f.heard.push([f.tick, id, x, y]); return area(id, x, y, ...rest); };

  await h.talk(f, h.spawn(f, core.NpcIdentifiers.ARRG, [2828, 10095, 1]));
  for (let i = 0; i < 40 && where(f.player) !== ARENA_ENTRY; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "I am here to kill you!");
    else if (line) await h.continueLine(f);
    else await tick(f);
  }
  assert.equal(where(f.player), ARENA_ENTRY);
  f.arrived = f.tick;
  f.arrg = findArrg(f);
  assert.ok(f.arrg, "Arrg is in the arena");
  return f;
}
const sentOn = (f, packet) => f.packets.filter(([, sent]) => sent.equals(packet)).map(([at]) => at);
const noises = (f, ids) => f.heard.filter(([, id]) => ids.includes(id));

/** Fights with real clicks until the last hit has landed on Arrg; returns that tick. */
async function kill(f) {
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 3);
  f.arrg.setHitpoints(1);
  await f.connection.dispatch([{ type: "npc_option", index: f.arrg.getIndex(), clickType: f.arrg.getDefinition().getActions().indexOf("Attack") + 1 }]);
  for (let i = 0; i < 60 && f.arrg.getHitpoints() > 0; i++) await tick(f);
  assert.equal(f.arrg.getHitpoints(), 0, "the last hit landed");
  return f.tick;
}

test("the arrow is over Arrg from the tick of arrival, and his first swing comes two ticks later", async (t) => {
  const f = await challenge(t, 0.9);
  assert.deepEqual(sentOn(f, encodeHintArrow(1, f.arrg.getIndex(), 0, 0)), [f.arrived]);
  assert.deepEqual(sentOn(f, encodeVarbit(HINT_VARBIT, 7)), [f.arrived]);
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 11);
  assert.equal(where(f.arrg), "2912,3611,0");
  assert.deepEqual(noises(f, [2567, 870, 860]), [[f.arrived + 2, 2567], [f.arrived + 6, 2567], [f.arrived + 10, 2567]], "a melee swing's sound, every four ticks");
});

test("he keeps after a challenger 13 tiles from his start (rsprox 243/923636 t4336-4372)", async (t) => {
  const f = await challenge(t, 0.1);
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 3);
  PathFinder.calculateWalkRoute(f.player, 2897, 3619);
  await tick(f, 40);
  assert.equal(where(f.player), "2897,3619,0");
  assert.equal(where(f.arrg), "2901,3619,0", "the recorded safespot: he stands there and faces the challenger");
});

test("a thrown rock is heard at both ends and flies as recorded", async (t) => {
  const f = await challenge(t, 0.1);
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 3);
  const at = f.arrived + 2;
  assert.deepEqual(noises(f, [2567, 870, 860]), [[at, 870, 2912, 3611], [at, 860, 2914, 3611]]);
  const rocks = f.packets.filter(([, packet]) => packet[0] === PROJECTILES).flatMap(([sent, packet]) => projectiles(packet).map((rock) => [sent, rock]));
  assert.deepEqual(rocks, [[at, { id: 276, from: [2912, 3611], to: [2914, 3611], heights: [146, 146], angle: 8, progress: 128, start: 31, end: 48 }]]);
});

test("Arrg falls the tick after the last hit: his cry, his sound and the stage together, then he is gone", async (t) => {
  const f = await challenge(t, 0.9);
  const cries = [];
  const chat = f.arrg.forceChat.bind(f.arrg);
  f.arrg.forceChat = (text) => { cries.push([f.tick, text]); return chat(text); };
  const animations = [];
  const animate = f.arrg.performAnimation.bind(f.arrg);
  f.arrg.performAnimation = (animation) => { if (animation?.getId() === 287) animations.push(f.tick); return animate(animation); };
  const last = await kill(f);
  assert.equal(h.stage(f), 35, "not on the tick of the hit");
  await tick(f);
  assert.equal(h.stage(f), 40);
  assert.deepEqual(cries, [[last + 1, "Arrg!"]]);
  assert.deepEqual(animations, [last + 1]);
  assert.deepEqual(noises(f, [866]), [[last + 1, 866]]);
  assert.equal(findArrg(f), f.arrg, "still falling");
  await tick(f, 6);
  assert.equal(findArrg(f), null);
  assert.equal(sentOn(f, encodeHintArrow(0, 0, 0, 0)).length > 0, true, "the arrow is taken down");
  assert.deepEqual(cries.length, 1);
});

for (const [how, leave] of [
  ["logging out", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
  ["teleporting", async (f) => { f.player.moveTo(new core.Location(...BURTHORPE)); await tick(f); }],
  ["dying", async (f) => { f.each = null; f.player.setHitpoints(0); f.player.appendDeath(); await tick(f, 12); }],
]) {
  test(`${how} between the last hit and Arrg's fall keeps the win; before the last hit it ends the fight`, async (t) => {
    const f = await challenge(t, 0.9);
    await kill(f);
    await leave(f);
    assert.equal(h.stage(f), 40);
    f.each = null;
    await tick(f, 8);
    assert.equal(h.stage(f), 40);
    assert.equal(findArrg(f), null);

    const g = await challenge(t, 0.9);
    g.each = () => g.player.setHitpoints(99);
    await tick(g, 3);
    await leave(g);
    await tick(g, 2);
    assert.equal(h.stage(g), 35);
    assert.equal(findArrg(g), null, "Arrg goes with the challenger");
    assert.ok(sentOn(g, encodeVarbit(HINT_VARBIT, 0)).length > 0, "and so does the arrow");
  });
}

// Whatever kills him, and whoever leaves: one win, one cry, one death sound, one arrow removal, no fight left.

const ARROW_GONE = encodeHintArrow(0, 0, 0, 0);
const DEATH_SOUND = encodeSound(866, { loops: 1, delay: 0 });
const heal = (f) => () => f.player.setHitpoints(99);
const clickArrg = (f) => f.connection.dispatch([{ type: "npc_option", index: f.arrg.getIndex(), clickType: f.arrg.getDefinition().getActions().indexOf("Attack") + 1 }]);

/** A challenge whose cries and moves to stage 40 are kept with their ticks. */
async function fight(t, chance = 0.9) {
  const f = await challenge(t, chance);
  f.cries = [];
  f.wins = [];
  const chat = f.arrg.forceChat.bind(f.arrg);
  f.arrg.forceChat = (text) => { f.cries.push([f.tick, text]); return chat(text); };
  const quest = h.quest();
  const setStage = quest.setStage;
  quest.setStage = function (player, stage, ...rest) {
    if (player === f.player && stage === 40) f.wins.push(f.tick);
    return setStage.call(this, player, stage, ...rest);
  };
  t.after(() => { quest.setStage = setStage; });
  return f;
}

/** Whole world ticks until Arrg's hitpoints are gone; returns that tick. */
async function untilKilled(f, most) {
  for (let i = 0; i < most && f.arrg.getHitpoints() > 0; i++) await tick(f);
  assert.equal(f.arrg.getHitpoints(), 0, "the last hit landed");
  return f.tick;
}

const fallen = (f) => [f.wins.length, f.cries.map(([, text]) => text), sentOn(f, DEATH_SOUND).length, sentOn(f, ARROW_GONE).length];

/** Until he is gone: the counts, and that leaving the arena afterwards finds no fight to end. */
async function settled(f) {
  for (let i = 0; i < 12 && findArrg(f); i++) await tick(f);
  assert.equal(findArrg(f), null, "Arrg is gone");
  assert.equal(h.stage(f), 40);
  assert.deepEqual(fallen(f), [1, ["Arrg!"], 1, 1], "one win, cry, death sound and arrow removal");
  f.player.moveTo(new core.Location(...BURTHORPE));
  await tick(f, 2);
  assert.deepEqual(fallen(f), [1, ["Arrg!"], 1, 1], "no fight was left to end");
}

const wearRing = (f) => f.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL, 1));

/** Each kills Arrg in a played fight and returns the tick his hitpoints were gone. */
const KILLS = {
  "an ordinary hit": kill,
  "a ring of recoil alone": async (f) => {
    f.each = heal(f);
    wearRing(f);
    f.arrg.setHitpoints(1);
    return untilKilled(f, 20);
  },
  "Vengeance alone": async (f) => {
    f.each = heal(f);
    f.player.setHasVengeance(true);
    f.arrg.setHitpoints(1);
    return untilKilled(f, 20);
  },
  poison: async (f) => {
    f.each = heal(f);
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER_P_PLUS_PLUS_, 1));
    await tick(f, 3);
    await clickArrg(f);
    for (let i = 0; i < 40 && !f.arrg.isPoisoned(); i++) await tick(f);
    assert.ok(f.arrg.isPoisoned(), "the dagger poisoned him");
    const at = f.player.getLocation();
    await f.connection.dispatch([{ type: "move", worldX: at.getX() + 1, worldY: at.getY(), modifierFlags: 0, run: false }]);
    await tick(f, 3);
    f.arrg.setHitpoints(1);
    const from = f.tick;
    await tick(f, 5);
    assert.equal(f.arrg.getHitpoints(), 1, "the challenger has stopped attacking");
    const last = await untilKilled(f, 40);
    assert.ok(last > from);
    return last;
  },
};

for (const [how, killed] of Object.entries(KILLS)) {
  test(`killed by ${how}, he falls and takes the arrow with him`, async (t) => {
    const f = await fight(t, how === "poison" ? 0.1 : 0.9);
    const last = await killed(f);
    await tick(f, 8);
    const fell = f.cries[0]?.[0];
    assert.ok(fell > last && fell <= last + 3, `fell on ${fell}, last hit on ${last}`);
    if (how === "an ordinary hit") assert.equal(fell, last + 1);
    assert.deepEqual(f.wins, [fell]);
    assert.deepEqual(sentOn(f, DEATH_SOUND), [fell]);
    assert.deepEqual(sentOn(f, ARROW_GONE), [fell + f.arrg.getDefinition().getDeathTicks()], "the arrow goes on the tick he does");
    await settled(f);
  });
}

/** Records the tick of the challenger's death. */
function watchDeath(f) {
  const died = [];
  const die = f.player.appendDeath.bind(f.player);
  f.player.appendDeath = () => { if (!died.length) died.push(f.tick); return die(); };
  return died;
}

/** Both are dead: the counts, once the challenger is back in the world and Arrg out of it. */
async function bothDead(f, last) {
  await tick(f, 14);
  assert.equal(findArrg(f), null, "Arrg is gone");
  assert.equal(h.stage(f), 40);
  assert.deepEqual([f.wins, f.cries, sentOn(f, DEATH_SOUND)], [[last + 1], [[last + 1, "Arrg!"]], [last + 1]]);
  assert.equal(sentOn(f, ARROW_GONE).length, 1);
  await settled(f);
}

test("the challenger dying on the tick of the last hit wins once", async (t) => {
  const f = await fight(t);
  f.each = heal(f);
  await tick(f, 5);
  const died = watchDeath(f);
  await clickArrg(f);
  await tick(f);
  f.each = null;
  f.arrg.setHitpoints(1);
  // Whoever dies first takes his own hits in the air with him, so the challenger's death is not by Arrg's.
  f.player.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.GREEN)]);
  await tick(f);
  assert.equal(f.arrg.getHitpoints(), 0, "the last hit landed");
  assert.deepEqual(died, [f.tick], "on the tick he died");
  await bothDead(f, f.tick);
});

test("Arrg's own swing kills the challenger and, off the ring a tick later, himself: the win counts once", async (t) => {
  const f = await fight(t);
  f.each = heal(f);
  await tick(f, 3);
  const died = watchDeath(f);
  f.each = null;
  wearRing(f);
  f.arrg.setHitpoints(1);
  f.player.setHitpoints(1);
  const last = await untilKilled(f, 8);
  assert.deepEqual(died, [last - 1]);
  await bothDead(f, last);
});

/** Leaves the world as a logout does; returns how many arrow removals that sent. */
function logOut(f) {
  const before = sentOn(f, ARROW_GONE).length;
  core.World.getPlayers().remove(f.player);
  assert.equal(f.player.isRegistered(), false);
  return sentOn(f, ARROW_GONE).length - before;
}

for (const when of ["the last hit", "the fall"]) {
  for (const how of ["an ordinary hit", "a ring of recoil alone"]) {
    test(`logging out on the tick of ${when} (${how}) wins once and takes the arrow down once`, async (t) => {
      // Rum Deal takes an arrow down on every logout: what it sends without a fight is not Arrg's.
      const idle = await fight(t);
      idle.player.moveTo(new core.Location(...BURTHORPE));
      await tick(idle, 2);
      const others = logOut(idle);

      const f = await fight(t);
      await KILLS[how](f);
      // He falls up to three ticks later when he had been walking.
      for (let i = 0; when === "the fall" && i < 4 && !f.cries.length; i++) await tick(f);
      assert.equal(logOut(f) - others, 1, "Arrg's arrow, once");
      const sent = sentOn(f, ARROW_GONE).length;
      f.each = null;
      await tick(f, 10);
      assert.equal(findArrg(f), null, "Arrg is gone");
      assert.equal(h.stage(f), 40);
      assert.equal(sentOn(f, ARROW_GONE).length, sent, "and nothing after it");
      // Out of the world before he falls, the challenger is not there for his cry and sound.
      const heard = when === "the fall" ? 1 : 0;
      assert.deepEqual([f.wins.length, f.cries.length, sentOn(f, DEATH_SOUND).length], [1, heard, heard]);
    });
  }
}

test("two challengers at once: one's Arrg killed by recoil leaves the other's fight alone", async (t) => {
  const f = await fight(t);
  f.player.setHitpoints(99);
  const g = await fight(t);
  f.player.setHitpoints(99);
  assert.notEqual(f.arrg, g.arrg);
  assert.equal(findArrg(f), f.arrg, "both fights are on");
  const both = () => { f.player.setHitpoints(99); g.player.setHitpoints(99); g.tick = f.tick; };
  g.tick = f.tick;
  f.each = both;
  const health = g.arrg.getHitpoints();
  wearRing(f);
  f.arrg.setHitpoints(1);
  await untilKilled(f, 20);
  await tick(f, 8);
  await settled(f);
  assert.deepEqual([h.stage(g), g.arrg.getHitpoints(), findArrg(g), ...fallen(g)], [35, health, g.arrg, 0, [], 0, 0]);

  g.player.setHasVengeance(true);
  g.arrg.setHitpoints(1);
  g.each = both;
  await untilKilled(g, 20);
  await settled(g);
  assert.deepEqual(fallen(f), [1, ["Arrg!"], 1, 1], "nor does the second touch the first");
});
