// Run after `yarn build`: node --test tests/custodian-stalker-bleed.test.cjs
//
// Custodian stalkers stomp spores at 20% health and make the player bleed (#8060). Wiki (Elder custodian
// stalker): "The attack can miss or be blocked by Protect from Magic, but if it hits, it will cause the player
// to bleed for 9 total damage". A real stalker fights a real player in the Stalker Den, every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const DEN = [1296, 9818, 0];
const START = "You have started bleeding!";
const BLEED_SPLAT = 67;
const STOMP_DAMAGE = 5;
const STALKERS = { juvenile: 14702, mature: 14703, elder: 14704, strange: 14706 };
const STOMPS = { juvenile: 12366, mature: 12374, elder: 12382, strange: 12366 };
const SPORES = { juvenile: 3363, mature: 3362, elder: 3361, strange: 3363 };
let core;

before(async () => {
  await h.setup([DEN]);
  new NpcDefinitionLoader().load();
  core = h.core;
});
after(() => h.teardown());

/** A stalker at `percent` of its hitpoints beside a player, fighting for `ticks`. */
function fight(t, size, { percent = 20, lands = true, prayer = null, ticks = 30 } = {}) {
  const f = h.actor(t, { at: DEN, done: [] });
  const { player } = f;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.setRegistered(true);
  player.getCombat().setAutoRetaliate?.(false);
  const seen = { messages: [], bleeds: [], hits: [], stomps: 0, spores: 0 };
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => lands);
  t.mock.method(player, "sendMessage", (text) => { if (String(text).includes(START)) seen.messages.push(tick); });
  const add = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (damage) => { (damage.getSplatType(true) === BLEED_SPLAT ? seen.bleeds : seen.hits).push([tick, damage.getDamage()]); add(damage); });
  const graphic = player.performGraphic.bind(player);
  t.mock.method(player, "performGraphic", (g) => { if (g?.getId?.() === SPORES[size]) { seen.spores++; seen.sporesAt = tick; seen.sporeDelay = g.getDelay(); } return graphic(g); });

  const npc = core.NPC.create(STALKERS[size], new core.Location(DEN[0] + 1, DEN[1], DEN[2]));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  npc.setHitpoints(Math.floor(npc.getMaxHitpoints() * percent / 100));
  const animate = npc.performAnimation.bind(npc);
  t.mock.method(npc, "performAnimation", (a) => { if (a?.getId?.() === STOMPS[size]) seen.stomps++; return animate(a); });
  if (prayer) player.setPrayerActive(core.PrayerHandler[prayer], true);

  let tick = 0;
  npc.getCombat().attack(player);
  for (; tick < ticks; tick++) {
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    f.connection.processTurnPackets();
    core.World.process();
  }
  return seen;
}

/** The damage of every hit on the tick the stomp lands, bleed apart. */
const stompHits = (seen) => seen.hits.filter(([at]) => at === seen.sporesAt + 1).map(([, damage]) => damage);

for (const size of Object.keys(STALKERS)) {
  test(`at 20% health the ${size} stalker stomps once for 5, and the player bleeds for 9 in three hits`, (t) => {
    const seen = fight(t, size);
    assert.deepEqual([seen.stomps, seen.spores, seen.messages.length], [1, 1, 1]);
    assert.equal(seen.sporeDelay, 60, "rsprox 242/912056: every spore spotanim has delay 60");
    assert.equal(seen.messages[0] - seen.sporesAt, 1, "the bleed starts a tick after the spores");
    assert.deepEqual(stompHits(seen), [STOMP_DAMAGE], "with the stomp's own hit");
    assert.deepEqual(seen.bleeds.map(([, damage]) => damage), [3, 3, 3]);
    assert.deepEqual(seen.bleeds.map(([at]) => at - seen.messages[0]), [6, 11, 16]);
  });
}

for (const size of ["elder", "strange"]) {
  test(`above 20% the ${size} stalker only fights with melee`, (t) => {
    const seen = fight(t, size, { percent: 21 });
    assert.deepEqual([seen.stomps, seen.messages.length], [0, 0]);
  });

  test(`a ${size} stalker stomp that misses shows a 0 and starts no bleed`, (t) => {
    const missed = fight(t, size, { lands: false });
    assert.deepEqual([missed.stomps, missed.messages.length, missed.bleeds.length], [1, 0, 0]);
    assert.deepEqual(stompHits(missed), [0]);
  });

  test(`Protect from Magic blocks the ${size} stalker stomp and Protect from Melee does not`, (t) => {
    const magic = fight(t, size, { prayer: "PROTECT_FROM_MAGIC" });
    assert.deepEqual([magic.stomps, magic.messages.length], [1, 0]);
    assert.deepEqual(stompHits(magic), [0]);
    t.mock.restoreAll();
    const melee = fight(t, size, { prayer: "PROTECT_FROM_MELEE" });
    assert.deepEqual([melee.stomps, melee.messages.length], [1, 1]);
    assert.deepEqual(stompHits(melee), [STOMP_DAMAGE]);
  });
}
