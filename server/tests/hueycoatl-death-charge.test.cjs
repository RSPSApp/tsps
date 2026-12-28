// Run after `yarn build`: node --test tests/hueycoatl-death-charge.test.cjs
// Wiki (The Hueycoatl/Strategies): "Death Charge only works if you get the last hit on the body or head; it does not work
// on the tail". The public fight, every plugin loaded, real players, casts, clicks and hits, ticked by World.process().
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { ArceuusSpells } = require("../dist/game/content/combat/magic/ArceuusSpells");
const Shared = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
const Fight = require("../plugins/bosses/hueycoatl/Fight.Hueycoatl");

const RESTORED = /Some of your special attack energy has been restored/;
let core, api;
before(async () => {
  ({ core, api } = await world.start([[1512, 3280], [1528, 3280], [1512, 3264], [1528, 3264], [1512, 3296]]));
});
after(() => world.stop());

/** A fresh public fight. */
function fresh() {
  const session = [...Shared.sessions].find((it) => !it.isPrivate());
  Fight.reset(session);
  assert.ok(world.until(() => session.fight.head?.isRegistered() && session.fight.segments.every(({ npc }) => npc.isRegistered()), 10));
  return session;
}

/** A player on `tile` with 50% energy who has cast Death Charge from the spellbook. */
const charged = (t, tile, options) => ready(world.player(t, [...tile, 0]), options);
async function ready(player, { cast = true } = {}) {
  world.wear(player, "MAGIC_SHORTBOW", "RUNE_ARROW");
  player.setSpecialPercentage(50);
  world.tick(2);
  if (!cast) return player;
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  await castSpell(player, "Death Charge", ["DEATH_RUNE", "BLOOD_RUNE", "SOUL_RUNE"]);
  assert.equal(ArceuusSpells.hasDeathCharge(player), true, `cast: ${player.messages.at(-1)}`);
  return player;
}

async function castSpell(player, name, runes) {
  for (const id of runes) player.getInventory().adds(core.ItemIdentifiers[id], 10);
  const { widgetId } = core.CacheDefinitions.getSpellByName(name);
  await world.send(player, { type: "widget_action", widgetId, groupId: widgetId >> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1, itemId: -1 });
  world.tick(1);
}

async function attack(player, npc, damage) {
  world.fixDice(player, npc, [damage]);
  const clickType = core.CacheDefinitions.getNpc(npc.getId()).actions.indexOf("Attack") + 1;
  await world.send(player, { type: "npc_option", index: npc.getIndex(), clickType });
}

/** The player clicks Attack on `npc` and lands `damage`; the energy comes a tick later. */
async function shoot(player, npc, damage) {
  const before = npc.getHitpoints();
  const id = npc.getId();
  await attack(player, npc, damage);
  const landed = world.until(() => npc.getHitpoints() !== before || npc.getId() !== id, 12);
  player.getCombat().reset();
  assert.ok(landed, `the arrow landed: ${player.messages.at(-1)}`);
  world.tick(1);
}

const energy = (player) => player.getSpecialPercentage();
const restored = (player) => player.messages.filter((line) => RESTORED.test(line)).length;
const FOOT = [1525, 3278];
const SUMMIT = [1508, 3285];

test("the last hit on a body segment restores 15%, once per cast", async (t) => {
  const session = fresh();
  const player = await charged(t, FOOT);
  const [first, second] = session.fight.segments;
  first.npc.setHitpoints(5);
  second.npc.setHitpoints(5);
  await shoot(player, first.npc, 5);
  assert.equal(first.npc.getId(), Shared.NPC.RUBBLE);
  assert.deepEqual([energy(player), restored(player), ArceuusSpells.hasDeathCharge(player)], [65, 1, false]);
  await shoot(player, second.npc, 5);
  assert.deepEqual([energy(player), restored(player)], [65, 1], "the charge is spent");
});

test("a cast upgraded by the Rite of vile transference pays for two segments", async (t) => {
  const session = fresh();
  const player = world.player(t, [...FOOT, 0]);
  player.setAttribute(ArceuusSpells.DEATH_CHARGE_UPGRADED_ATTRIBUTE, true);
  await ready(player);
  for (const [at, { npc }] of session.fight.segments.slice(0, 3).entries()) {
    npc.setHitpoints(5);
    await shoot(player, npc, 5);
    assert.equal(energy(player), [65, 80, 80][at]);
  }
});

test("it goes to the last hitter, not to whoever did the most damage", async (t) => {
  const session = fresh();
  const most = await charged(t, FOOT);
  const last = await charged(t, [FOOT[0], FOOT[1] + 1]);
  const { npc } = session.fight.segments[0];
  npc.setHitpoints(20);
  await shoot(most, npc, 15);
  await shoot(last, npc, 5);
  assert.deepEqual([energy(last), energy(most)], [65, 50]);
  assert.equal(ArceuusSpells.hasDeathCharge(most), true, "the other keeps the charge");
});

// Wiki (Death Charge): "In a multicombat scenario, the restoration effect is triggered for the last player to queue a hit
// against the creature before it died."
test("of two players' arrows landing in one tick, the last one shot pays, though the other took the last hitpoints", async (t) => {
  const session = fresh();
  const players = [await charged(t, FOOT), await charged(t, [FOOT[0], FOOT[1] + 1])];
  const { npc } = session.fight.segments[0];
  npc.setHitpoints(5);
  const queued = [];
  const noteQueued = ({ player, target }) => { if (target === npc) queued.push(player); };
  api.onCustomEvent("combat:hit-queued", noteQueued);
  const landed = [];
  const take = npc.decrementHealth.bind(npc);
  t.mock.method(npc, "decrementHealth", (hit) => {
    const applied = take(hit);
    landed.push({ player: hit.getSource(), lost: hit.getHealthLost(), tick: core.World.getProcessCycle() });
    return applied;
  });
  for (const player of players) await attack(player, npc, 5);
  assert.ok(world.until(() => landed.length === 2, 12), "both arrows landed");
  world.tick(1);
  const [killer, last] = landed.map(({ player }) => player);
  assert.notEqual(killer, last);
  assert.deepEqual(queued.map((it) => it.getUsername()), [killer, last].map((it) => it.getUsername()), "the order they were shot in");
  assert.equal(landed[0].tick, landed[1].tick);
  assert.deepEqual(landed.map(({ lost }) => lost), [5, 0]);
  assert.deepEqual([energy(killer), energy(last)], [50, 65]);
  assert.equal(ArceuusSpells.hasDeathCharge(killer), true, "the other keeps the charge");
});

test("a thrall's last hit pays its owner, though another player hit last before it", async (t) => {
  const session = fresh();
  const owner = await charged(t, FOOT);
  const other = await charged(t, [FOOT[0], FOOT[1] + 1]);
  owner.getInventory().adds(core.ItemIdentifiers.BOOK_OF_THE_DEAD, 1);
  await castSpell(owner, "Resurrect Greater Ghost", ["FIRE_RUNE", "COSMIC_RUNE", "BLOOD_RUNE"]);
  world.tick(10);
  assert.ok(owner.messages.some((line) => /You resurrect a/.test(line)), owner.messages.at(-1));
  const { npc } = session.fight.segments[0];
  const landed = [];
  const take = npc.decrementHealth.bind(npc);
  t.mock.method(npc, "decrementHealth", (hit) => {
    const from = hit.getOrigin() === "thrall" ? "thrall" : hit.getSource() === other ? "other" : "owner";
    // The thrall's roll: its first hit after the other player's arrow takes all that is left.
    if (from === "thrall") hit.setDamage(landed.at(-1) === "other" ? npc.getHitpoints() : 1);
    landed.push(from);
    return take(hit);
  });
  await shoot(owner, npc, 5);
  await attack(other, npc, 5);
  assert.ok(world.until(() => landed.at(-1) === "other", 12), `the other's arrow landed: ${landed}`);
  other.getCombat().reset();
  assert.ok(world.until(() => npc.getId() === Shared.NPC.RUBBLE, 12), `beaten: ${landed}`);
  world.tick(1);
  assert.deepEqual(landed.slice(-2), ["other", "thrall"]);
  assert.deepEqual([energy(owner), energy(other)], [65, 50]);
  assert.equal(ArceuusSpells.hasDeathCharge(other), true, "the other keeps the charge");
});

test("without the spell the last hit restores nothing", async (t) => {
  const session = fresh();
  const player = await charged(t, FOOT, { cast: false });
  const { npc } = session.fight.segments[0];
  npc.setHitpoints(5);
  await shoot(player, npc, 5);
  assert.deepEqual([energy(player), restored(player)], [50, 0]);
});

test("breaking the tail restores nothing and keeps the charge, and the last hit on the head restores 15%", async (t) => {
  const session = fresh();
  const player = await charged(t, SUMMIT);
  const { fight } = session;
  for (const { npc } of fight.segments) Fight.segmentDown(session, npc);
  fight.head.setHitpoints(Shared.SHIELD_AT);
  assert.ok(world.until(() => fight.tailUp, 60), "the tail came up");
  fight.tail.setNeedsPlacement(false); // The client update does this after the tail comes up elsewhere.
  fight.tail.setHitpoints(1);
  await shoot(player, fight.tail, 1);
  assert.equal(fight.phase, "final-pending");
  assert.deepEqual([energy(player), ArceuusSpells.hasDeathCharge(player)], [50, true]);
  assert.ok(world.until(() => fight.phase === "final", 40), "the shield fell");
  player.setHitpoints(99);
  fight.head.setHitpoints(5);
  await shoot(player, fight.head, 5);
  assert.equal(fight.phase, "defeated");
  assert.deepEqual([energy(player), restored(player), ArceuusSpells.hasDeathCharge(player)], [65, 1, false]);
});

test("of two thralls landing on the head in one tick, the one that beats it pays its owner", async (t) => {
  const session = fresh();
  const { fight } = session;
  const { head } = fight;
  for (const { npc } of fight.segments) Fight.segmentDown(session, npc);
  Fight.setPhase(session, "final");
  fight.nextAttack = fight.nextSymbols = Infinity;
  const owners = [await charged(t, SUMMIT), await charged(t, [SUMMIT[0] + 1, SUMMIT[1]])];
  // A thrall rises on a random tile beside its caster, and its shot's flight depends on it: the same tile for both.
  const random = t.mock.method(Math, "random", () => 0);
  for (const owner of owners) {
    owner.getInventory().adds(core.ItemIdentifiers.BOOK_OF_THE_DEAD, 1);
    await castSpell(owner, "Resurrect Greater Ghost", ["FIRE_RUNE", "COSMIC_RUNE", "BLOOD_RUNE"]);
  }
  random.mock.restore();
  world.tick(12);
  const landed = [];
  let together = false;
  const take = head.decrementHealth.bind(head);
  t.mock.method(head, "decrementHealth", (hit) => {
    const thrall = hit.getOrigin() === "thrall";
    // Once both thralls keep the same tick, the first to land takes all that is left.
    hit.setDamage(!thrall ? 0 : together && fight.phase === "final" ? head.getHitpoints() : 1);
    if (thrall) landed.push({ owner: hit.getSource(), tick: core.World.processCycle });
    return take(hit);
  });
  const lastTwo = () => landed.length > 1 && landed.at(-1).tick === landed.at(-2).tick;
  for (const owner of owners) await attack(owner, head, 1);
  assert.ok(world.until(lastTwo, 12), "both thralls land in one tick");
  together = true;
  landed.length = 0;
  assert.ok(world.until(() => fight.phase === "defeated", 12));
  world.tick(1);
  assert.equal(landed.length, 2);
  assert.equal(landed[0].tick, landed[1].tick);
  const [killer, late] = landed.map(({ owner }) => owner);
  assert.notEqual(killer, late);
  assert.deepEqual([energy(killer), energy(late)], [65, 50]);
  assert.equal(ArceuusSpells.hasDeathCharge(late), true, "the other keeps the charge");
});

test("a click on Attack is refused while the tail is sunk, and taken while it is up", async (t) => {
  const session = fresh();
  const player = await charged(t, SUMMIT, { cast: false });
  const { fight } = session;
  for (const { npc } of fight.segments) Fight.segmentDown(session, npc);
  fight.head.setHitpoints(Shared.SHIELD_AT);
  assert.ok(world.until(() => fight.tailUp, 60), "the tail came up");
  const { tail } = fight;
  tail.setNeedsPlacement(false);
  const targeted = async () => {
    player.getCombat().reset();
    await attack(player, tail, 1);
    world.tick(1);
    return player.getCombat().getTarget() === tail;
  };
  assert.equal(await targeted(), true);
  player.getCombat().reset();
  assert.ok(world.until(() => !fight.tailUp, 60), "the tail sank");
  assert.equal(await targeted(), false);
});

/** The summit with the whole tail up, nothing else hurting anyone, and the tick it sinks on. */
function tailUp(session) {
  const { fight } = session;
  for (const { npc } of fight.segments) Fight.segmentDown(session, npc);
  fight.head.setHitpoints(Shared.SHIELD_AT);
  fight.tailUp = false; // a test before this one may have ended with it up
  assert.ok(world.until(() => fight.tailUp, 60), "the tail came up");
  fight.nextAttack = fight.nextSymbols = Infinity;
  fight.tail.setNeedsPlacement(false);
  return fight.tail;
}
const arrows = (player) => player.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount();
/** Ticks until the next one is the tail's sink. */
function untilSink({ fight }) {
  // The slam is played first; the last of the tail's own events is the sink.
  const sinksAt = Math.max(...fight.events.filter(({ tag }) => tag === "tail").map(({ at }) => at));
  assert.ok(world.until(() => core.World.getProcessCycle() === sinksAt - 1, 60));
  assert.equal(fight.tailUp, true);
}

test("the tail's sink ends a fight on it before the next shot, and nobody else's", async (t) => {
  const session = fresh();
  const player = await charged(t, SUMMIT, { cast: false });
  const other = await charged(t, [SUMMIT[0] + 1, SUMMIT[1]], { cast: false });
  const { fight } = session;
  const tail = tailUp(session);
  await attack(player, tail, 1);
  await attack(other, fight.head, 0);
  untilSink(session);
  for (const it of [player, other]) {
    it.setHitpoints(99);
    it.getCombat().setAttackDelay(1); // ready on the tick of the sink
  }
  assert.equal(player.getCombat().getTarget() === tail, true);
  const [left, othersLeft] = [arrows(player), arrows(other)];
  world.tick(1);
  assert.equal(fight.tailUp, false);
  assert.equal(player.getCombat().getTarget() === null, true, "the fight is over on the tick of the sink");
  assert.equal(other.getCombat().getTarget() === fight.head, true, "the other goes on with the head");
  world.tick(1);
  assert.equal(arrows(player), left, "no arrow at the sunk tail");
  assert.ok(arrows(other) < othersLeft, "the other shot");
  assert.ok(world.until(() => fight.tailUp, 10), "the tail came up again");
  tail.setNeedsPlacement(false);
  await attack(player, tail, 1);
  assert.ok(world.until(() => arrows(player) < left, 20), "a new click attacks it");
});

test("a spell waiting to be cast on the tail is dropped with the fight as it sinks", async (t) => {
  const session = fresh();
  const player = await charged(t, SUMMIT, { cast: false });
  const tail = tailUp(session);
  untilSink(session);
  const combat = player.getCombat();
  combat.setAttackDelay(5);
  world.castNext(player, "FIRE_BLAST"); // with its runes
  combat.castSpellOn(tail, core.CombatSpells.FIRE_BLAST);
  world.tick(1);
  assert.equal(session.fight.tailUp, false);
  assert.deepEqual([combat.getTarget() === null, combat.getCastSpell() === null], [true, true]);
});
