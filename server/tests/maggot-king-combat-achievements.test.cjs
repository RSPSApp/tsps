// From server/: node --test tests/maggot-king-combat-achievements.test.cjs (after yarn build).
//
// The Maggot King's own Combat Achievements, earned and failed in his lair in a real, headless world: the
// Darkwood trees, his spits, screech, carrion, larvae and slams, the player's own punishes, and his death.
// Supplied: the account and gear, where the player stands each tick, their hitpoints, his (set so the slams come
// after the first screech, and held until the killing hit), and one spit before that screech, not four to eight.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const { bossVisit } = require("./helpers/boss-visit.cjs");

// Every kill here would otherwise write the world's records in data/saves.
const Scoreboard = require("../plugins/bosses/maggotking/Scoreboard.MaggotKing");
const SCOREBOARD_FILE = path.join(os.tmpdir(), `maggot-ca-scoreboard-${process.pid}.json`);
Scoreboard._useFile(SCOREBOARD_FILE);
after(() => fs.rmSync(SCOREBOARD_FILE, { force: true }));

const Common = require("../plugins/bosses/maggotking/Common.MaggotKing");
const Instance = require("../plugins/bosses/maggotking/Instance.MaggotKing");
const Rewards = require("../plugins/bosses/maggotking/Rewards.MaggotKing");
const { FLOOR, CARRION, BILE_POISON, BILE_STICKY } = require("../plugins/bosses/maggotking/Fight.MaggotKing");
/** Low enough for his melee phase after a screech, high enough for the screech to hurt through a protection prayer. */
const HITPOINTS = 900;
/** Ticks a warning shadow's tile stays dangerous: the longest wait, the falling carrion's, is four. */
const SHADOW_TICKS = 5;
const SPEED_CHASER_TICKS = 900;
const FIGHT_TASKS = ["Cordoned Off", "Digging in", "King-sized clobbering", "Perfect Maggot King", "Trying to fit in"];

async function enter(t, setup = {}) {
  const v = await bossVisit(t, {
    at: Common.data.outside, quests: { "The Blood Moon Rises": "complete" }, equipment: ["Sunspear"], poisonImmunity: 3600, ...setup,
  });
  /** Where a shadow has warned of something falling: the lair tile -> the tick it was shown. */
  v.shadows = new Map();
  const sender = v.player.getPacketSender();
  const sendGraphic = sender.sendGraphic.bind(sender);
  sender.sendGraphic = (graphic, location, ...rest) => {
    if (v.session) v.shadows.set(v.session.worldTile(location).join(), v.core.World.getProcessCycle());
    return sendGraphic(graphic, location, ...rest);
  };
  goIn(v);
  return v;
}

function goIn(v) {
  v.input(() => v.clickObject(v.core.ObjectIdentifiers.DARKWOOD_TREES_4, Common.data.entrance, "Enter"));
  v.until(() => Instance.sessionOf(v.player)?.boss, 12, "he is there");
  v.session = Instance.sessionOf(v.player);
}

const at = (v) => v.session.worldTile(v.player.getLocation());

/**
 * The nearest tile of the row with no shadow, no bile and no larva on it; where the player already is, if it can be,
 * but in front of him once he slams, to reach him. With every tile under a shadow, the one that will fall last.
 */
function safeTile(v, row) {
  const { fight } = v.session;
  const now = v.core.World.getProcessCycle();
  const larvae = [...fight.larvae].map(({ npc }) => v.session.worldTile(npc.getLocation()).join());
  /** Ticks until what its shadow warned of has fallen; none, and it is safe. */
  const danger = (x) => Math.max(0, (v.shadows.get([x, row].join()) ?? -Infinity) + SHADOW_TICKS - now);
  const clear = (x) => {
    const tile = [x, row];
    const floor = fight.floor.get(fight.key(v.session.tile(tile)));
    return (!floor || floor.getId() === CARRION) && !larvae.includes(tile.join());
  };
  const [x] = at(v);
  const row15 = Array.from({ length: FLOOR.maxX - FLOOR.minX + 1 }, (_, i) => FLOOR.minX + i);
  const [bossX] = v.session.worldTile(v.session.boss.getLocation());
  const outOfReach = (tile) => (fight.phase === "melee" ? Math.max(0, bossX - tile, tile - (bossX + v.session.boss.getSize() - 1)) : 0);
  const tiles = row15.filter(clear);
  const safe = tiles.filter((tile) => danger(tile) === 0)
    .sort((a, b) => outOfReach(a) - outOfReach(b) || Math.abs(a - x) - Math.abs(b - x));
  return safe[0] ?? tiles.sort((a, b) => danger(b) - danger(a))[0];
}

/**
 * Plays the fight a tick at a time, perfectly unless told otherwise, until `until` holds: on the back row, off
 * every shadow, pool and larva, Protect from Missiles against his spits and no protection through the screech,
 * larvae killed as they appear, and one attack on him on each slam's impact tick. The faults: `row` to stand on,
 * `stay` in place whatever falls, `standOn` a kind of bile once there is some, skipPunish(slam number), larvaeLive,
 * and unprotected against the spits.
 */
function play(v, until, { row = FLOOR.minY, stay = false, standOn = null, skipPunish = () => false, larvaeLive = false, unprotected = false, limit = 300 } = {}) {
  const { core, session } = v;
  const { fight, boss } = session;
  const { PROTECT_FROM_MISSILES } = core.PrayerHandler;
  let impact = -1;
  v.slams ??= 0;
  for (let i = 0; i < limit && !until(); i++) {
    if (fight.phase === "ranged") fight.attacksLeft = Math.min(fight.attacksLeft, 1);
    if (boss.getHitpoints() > 0) boss.setHitpoints(HITPOINTS);
    if (!larvaeLive) for (const { npc } of fight.larvae) if (npc.getHitpoints() > 0) v.lethalHit(npc);
    const bile = standOn && [...fight.floor.values()].find((object) => object.getId() === standOn);
    if (bile) {
      v.stand(bile.getLocation());
    } else if (!stay) {
      const x = safeTile(v, row);
      assert.ok(x, "a safe tile");
      v.stand(session.tile([x, row, 0]));
    }
    let punish = false;
    if (fight.impactCycle !== impact && fight.impactCycle === core.World.getProcessCycle() + 1) {
      impact = fight.impactCycle;
      punish = !skipPunish(++v.slams);
    }
    v.tick(() => {
      v.pray(PROTECT_FROM_MISSILES, fight.phase === "ranged" && !unprotected);
      if (punish) v.clickNpc(boss, "Attack");
      else v.player.getCombat().reset();
    });
  }
  assert.ok(until(), `not reached: ${JSON.stringify({ tick: fight.tick, phase: fight.phase, slams: v.slams })}`);
}

/** One spit, the screech and `slams` slams, each a tick past its impact; then the killing hit. */
function fightOn(v, faults, slams = 3) {
  const { fight } = v.session;
  play(v, () => fight.phase === "melee", faults);
  v.slams = 0;
  play(v, () => v.slams >= slams && v.core.World.getProcessCycle() > fight.impactCycle, faults);
}

function kill(v) {
  const { session } = v;
  const { campingKills } = session;
  v.lethalHit(session.boss);
  v.until(() => session.campingKills === campingKills + 1, 20, "he dies");
}

/** Claims his corpse, as its Take-eggs does (killed on his far row it lies out of reach), and waits for the next king. */
function nextKing(v) {
  const { session } = v;
  v.until(() => session.corpse, 10, "his corpse is there");
  v.input(() => Rewards.takeEggs({ player: v.player, npc: session.corpse }));
  v.until(() => session.boss, 60, "the next king is there");
}

const own = (v) => v.earned.filter((task) => FIGHT_TASKS.includes(task)).sort();

test("a clean fight on the back row, every slam punished with a Sunspear, earns the five fight tasks at the kill", async (t) => {
  const v = await enter(t);
  fightOn(v);
  assert.deepEqual(own(v), [], "nothing before the kill");
  kill(v);
  assert.deepEqual(own(v), FIGHT_TASKS);
  assert.deepEqual(v.failed, []);
});

test("a slam that isn't punished on its impact tick fails King-sized clobbering for that fight only", async (t) => {
  const v = await enter(t);
  fightOn(v, { skipPunish: (slam) => slam === 2 });
  kill(v);
  assert.deepEqual(own(v), FIGHT_TASKS.filter((task) => task !== "King-sized clobbering"));
  nextKing(v);
  fightOn(v);
  kill(v);
  assert.ok(v.earned.includes("King-sized clobbering"));
});

test("a kill before any slam has no punish in it: no King-sized clobbering", async (t) => {
  const v = await enter(t);
  play(v, () => v.session.fight.phase === "screech");
  kill(v);
  assert.deepEqual(own(v), FIGHT_TASKS.filter((task) => task !== "King-sized clobbering"));
});

test("a step off the back row fails Cordoned Off, in chat and at the kill", async (t) => {
  const v = await enter(t);
  fightOn(v, { row: FLOOR.minY + 1 });
  kill(v);
  assert.deepEqual(v.failed, ["Cordoned Off"]);
  assert.deepEqual(own(v), FIGHT_TASKS.filter((task) => task !== "Cordoned Off"));
});

/** Walks the back row until the fight has seen `total` tiles of movement. */
function walk(v, total) {
  while (v.walked < total) {
    const [x] = at(v);
    const step = Math.min(total - v.walked, 5);
    v.stand(v.session.tile([x + step > FLOOR.maxX ? x - step : x + step, FLOOR.minY, 0]));
    v.tick();
  }
}

test("Digging in: forty tiles walked is still a pass, one more fails it", async (t) => {
  for (const [tiles, passes] of [[40, true], [41, false]]) {
    const v = await enter(t);
    v.tick();
    v.walked = 0;
    fightOn(v);
    assert.ok(v.walked < 40, `the fight itself took ${v.walked}`);
    walk(v, tiles);
    kill(v);
    assert.equal(v.earned.includes("Digging in"), passes, `${tiles} tiles`);
    assert.deepEqual(v.failed, passes ? [] : ["Digging in"]);
  }
});

test("Trying to fit in fails with the wrong weapon in hand as he comes, or with one attack of one later", async (t) => {
  const started = await enter(t, { equipment: ["Abyssal whip"], inventory: ["Sunspear"] });
  assert.deepEqual(started.failed, ["Trying to fit in"]);
  started.input(() => started.clickItem(started.core.ItemIdentifiers.SUNSPEAR, "Wield"));
  fightOn(started);
  kill(started);
  assert.ok(!started.earned.includes("Trying to fit in"));

  const swapped = await enter(t, { inventory: ["Abyssal whip"] });
  fightOn(swapped);
  swapped.input(() => swapped.clickItem(swapped.core.ItemIdentifiers.ABYSSAL_WHIP, "Wield"));
  swapped.ticks(1);
  assert.equal(swapped.player.getEquipment().get(swapped.core.Equipment.WEAPON_SLOT).getId(), swapped.core.ItemIdentifiers.ABYSSAL_WHIP);
  fightOn(swapped, {}, 1);
  kill(swapped);
  assert.deepEqual(own(swapped), FIGHT_TASKS.filter((task) => task !== "Trying to fit in"));

  const larva = await enter(t, { inventory: ["Magic shortbow", ["Rune arrow", 100]] });
  const { core, player, session } = larva;
  larva.input(() => larva.clickItem(core.ItemIdentifiers.MAGIC_SHORTBOW, "Wield"));
  larva.input(() => larva.clickItem(core.ItemIdentifiers.RUNE_ARROW, "Wield"));
  let shot = false;
  larva.PM.createApi("MaggotLarvaShot").onCustomEvent("combat:attack-finished", ({ attacker, target }) => {
    if (attacker === player && target.__maggotLarva) shot = true;
  });
  play(larva, () => session.fight.larvae.size > 0, { larvaeLive: true });
  for (let i = 0; i < 12 && !shot; i++) {
    larva.input(() => {
      const [target] = session.fight.larvae;
      if (target && !player.getCombat().getTarget()) larva.clickNpc(target.npc, "Attack");
    });
  }
  assert.ok(shot, "a larva shot at");
  larva.input(() => larva.clickItem(core.ItemIdentifiers.SUNSPEAR, "Wield"));
  fightOn(larva, {}, 1);
  kill(larva);
  assert.ok(!larva.earned.includes("Trying to fit in"), "one attack on a larva counts too");
});

for (const [name, faults, setup = {}, done] of [
  ["a spit without its prayer", { unprotected: true }, {}, (v) => v.hurt > 0],
  ["sticky bile walked into", { standOn: BILE_STICKY }, {}, (v) => v.messages.some((text) => text.includes("sticky acid"))],
  ["a larva left to feed him", { larvaeLive: true }, {}, (v) => v.session.fight.tick > 2 && v.session.boss.getHitpoints() > HITPOINTS],
  ["his poison, with nothing against it", {}, { poisonImmunity: 0 }, (v) => v.player.getCombat().getHitQueue().getPoisonSplatCount() > 0],
]) {
  test(`${name} fails Perfect Maggot King`, async (t) => {
    const v = await enter(t, setup);
    v.hurt = 0;
    v.PM.createApi("MaggotPerfectHurt").onCombatHitResolved(({ target, hit }) => { if (target === v.player) v.hurt += hit.getTotalDamage(); });
    play(v, () => done(v), faults);
    kill(v);
    assert.ok(!v.earned.includes("Perfect Maggot King"));
    assert.ok(v.earned.includes("Cordoned Off") || faults.standOn, "the rest of the fight counts");
  });
}

test("bile that falls on the player fails Perfect Maggot King even when a serpentine helm takes all its damage", async (t) => {
  const v = await enter(t, { equipment: ["Sunspear", "Serpentine helm"], inventory: ["Anti-venom+(4)"], poisonImmunity: 0 });
  const { core, player } = v;
  player.getEquipment().get(core.Equipment.HEAD_SLOT).setMetaValue("serpentine-helm", 11000);
  v.input(() => v.clickItem(core.ItemIdentifiers.ANTI_VENOM_4__3, "Drink"));
  v.hurt = 0;
  v.PM.createApi("MaggotHelm").onCombatHitResolved(({ target, hit }) => { if (target === player) v.hurt += hit.getTotalDamage(); });
  const { fight } = v.session;
  play(v, () => fight.phase === "screech", { stay: true });
  assert.equal(v.hurt + player.getCombat().getHitQueue().getPoisonSplatCount(), 0, "nothing hurt");
  kill(v);
  assert.deepEqual(own(v), ["Cordoned Off", "Digging in", "Trying to fit in"]);

  nextKing(v);
  const next = v.session.fight;
  const removeFloor = next.removeFloor.bind(next);
  let walkedInto = 0;
  next.removeFloor = (tile) => {
    const gone = removeFloor(tile);
    if (gone?.getId() === BILE_POISON && tile.equals(player.getLocation())) walkedInto++;
    return gone;
  };
  play(v, () => walkedInto > 0, { standOn: BILE_POISON });
  assert.equal(v.hurt + player.getCombat().getHitQueue().getPoisonSplatCount(), 0, "nothing hurt");
  kill(v);
  assert.ok(v.earned.includes("Perfect Maggot King"), "poisonous bile already on the ground is allowed through the helm");
});

test("Maggot King Speed Chaser: the first five fights of a visit in nine minutes, the time between them not counted", async (t) => {
  for (const late of [0, 1]) {
    const v = await enter(t);
    const { session } = v;
    let deathTicks = 0;
    for (let n = 1; n <= 5; n++) {
      if (n > 1) {
        v.ticks(60); // time out of combat
        nextKing(v);
      }
      if (n === 5) {
        const strikeAt = SPEED_CHASER_TICKS + late - session.combatTicks - deathTicks;
        v.until(() => session.fightTicks() === strikeAt, SPEED_CHASER_TICKS, "time to strike");
      }
      const before = session.fightTicks();
      const combatTicks = session.combatTicks;
      kill(v);
      deathTicks = session.combatTicks - combatTicks - before;
      assert.equal(v.earned.includes("Maggot King Speed Chaser"), n === 5 && late === 0, `kill ${n}`);
    }
    assert.equal(session.combatTicks, SPEED_CHASER_TICKS + late);
  }
});

test("Maggot King Speed Chaser starts again with each visit", async (t) => {
  const v = await enter(t);
  for (let n = 1; n <= 4; n++) {
    if (n > 1) nextKing(v);
    kill(v);
  }
  const left = v.session;
  const [x, y] = [2910, 8028];
  v.input(() => v.clickObject(Common.data.exit.id, left.tile([x, y, 0]), "Quick-exit"));
  v.until(() => left.ended, 12, "outside");
  v.ticks(6);
  goIn(v);
  kill(v);
  assert.ok(!v.earned.includes("Maggot King Speed Chaser"), "the fifth kill, but the first of this visit");
  for (let n = 2; n <= 5; n++) {
    nextKing(v);
    kill(v);
  }
  assert.ok(v.earned.includes("Maggot King Speed Chaser"));
});
