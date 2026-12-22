// From server/: node --test tests/mad-angel-combat-achievements.test.cjs (after yarn build).
//
// The Mad Angel's own Combat Achievements, earned and failed in her cathedral in a real, headless world:
// the pew, the Wake click, her own swings and specials, the player's own attacks, and her death. Supplied:
// the account and gear, where the player stands each tick, their hitpoints, and hers (held at the start of
// the enrage until the killing hit, so the fight lasts).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const Common = require("../plugins/bosses/madangel/Common.MadAngel");
const Instance = require("../plugins/bosses/madangel/Instance.MadAngel");
const { NEXT_ATTACK_BUFF_ATTRIBUTE } = require("../plugins/bosses/madangel/Fight.MadAngel");
const PEW = { climb: 62250, exit: 62251, tile: [2538, 2215] };
const ENRAGED_HITPOINTS = 340;
const DIRECTIONS = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };
const LEFT_OF = { N: "W", E: "N", S: "E", W: "S" };
const RIGHT_OF = { N: "E", E: "S", S: "W", W: "N" };
/** Ticks from an enraged smite's start to each of its strikes; unenraged, only the first. */
const STRIKES = [6, 10, 12];
const OWN_TASKS = ["Dancing Queen", "Smite Fight", "Juggling Act", "Perfect Mad Angel", "Mad Angel Speed-Runner", "This Is Madness"];

async function enter(t, setup = {}) {
  const v = await bossVisit(t, { at: [2539, 2215], equipment: ["Abyssal whip"], ...setup });
  climb(v);
  return v;
}

const killCount = (v) => Number(v.player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0;

function climb(v) {
  v.input(() => v.clickObject(PEW.climb, PEW.tile, "Climb"));
  v.until(() => v.player.getAttribute(Common.INSIDE_ATTRIBUTE), 30, "in the cathedral");
  v.session = Instance.sessionOf(v.player);
  v.enteredCycle = v.core.World.getProcessCycle();
  v.killsBefore = killCount(v);
  v.ticks(2);
}

function wake(v) {
  const boss = v.session.boss;
  v.stand(v.session.tile([2535, 2216, 0]));
  // Protected before her first swing, four ticks after the click.
  v.input(() => {
    v.pray(v.core.PrayerHandler.PROTECT_FROM_MELEE, true);
    v.clickNpc(boss, "Wake");
  });
  v.until(() => v.session.fight?.startTick >= 0, 6, "she is up");
  return boss;
}

/** The tile level with her on the side away from the sword, next to her; or straight behind her. */
function dodgeTile(v, fight, behind) {
  const [cx, cy] = fight.centre();
  const { front, side } = fight.special;
  const [dx, dy] = behind ? DIRECTIONS[front].map((step) => -step) : DIRECTIONS[side === "right" ? LEFT_OF[front] : RIGHT_OF[front]];
  return new v.core.Location(cx + dx * 2, cy + dy * 2, 0);
}

/**
 * Plays the fight a tick at a time, perfectly unless told otherwise, until `until` holds. Each tick: out of the
 * coming cleave and beside her, on the ball's tile as it lands, Protect from Magic turned on for a strike's own
 * tick and Protect from Melee otherwise. Attacks whenever the weapon is ready, but in an enraged smite holds
 * each attack for the strike's reward. The faults, by the cleave, throw or strike they happen at (from 1):
 * behindAt stands behind her, missBall leaves the ball, earlyPrayerAt has the prayer on a tick early; holdFire
 * is a special in which the player never attacks, sweepFrom the tick of a sweep they first attack in, unprotected
 * leaves Protect from Melee off, and flicked turns it on only in the ticks she swings, after she has. `special`
 * makes every attack a special. Her hitpoints are held at `hitpoints`, so she lasts.
 */
function play(v, until, { behindAt, missBall, earlyPrayerAt, holdFire, sweepFrom = 0, unprotected = false, flicked = false, special: useSpecial = false, hitpoints = ENRAGED_HITPOINTS, limit = 500 } = {}) {
  const { core, player, session } = v;
  const { PROTECT_FROM_MAGIC, PROTECT_FROM_MELEE } = core.PrayerHandler;
  const { fight, boss } = session;
  const seen = { special: null, startedAt: 0, throws: 0, ballAt: null };
  for (let i = 0; i < limit && !until(); i++) {
    const { special } = fight;
    if (special !== seen.special) Object.assign(seen, { special, startedAt: fight.tick, throws: 0, ballAt: null });
    const next = fight.tick + 1;
    let magic = false;
    let attack = !special || special.kind !== holdFire;
    if (special?.kind === "sweep") {
      const cleave = (fight.enraged ? 6 : 4) - special.cleaves + 1;
      v.stand(dodgeTile(v, fight, cleave === behindAt));
      attack &&= next >= seen.startedAt + sweepFrom;
    } else if (special?.kind === "blast") {
      if (special.throws !== seen.throws) Object.assign(seen, { throws: special.throws, ballAt: fight.tick + (fight.enraged ? 5 : 6) });
      if (next === seen.ballAt && special.throws !== missBall) v.stand(special.target);
    } else if (special?.kind === "smite") {
      const strikes = (fight.enraged ? STRIKES : STRIKES.slice(0, 1)).map((ticks) => seen.startedAt + ticks);
      magic = strikes.includes(next) || strikes.indexOf(next + 1) + 1 === earlyPrayerAt;
      if (fight.enraged) attack &&= strikes.includes(next) || !!player.getAttribute(NEXT_ATTACK_BUFF_ATTRIBUTE);
    }
    if (boss.getHitpoints() > 0) boss.setHitpoints(hitpoints);
    const swings = fight.attacks;
    v.tick(() => {
      v.pray(PROTECT_FROM_MAGIC, magic);
      if (!magic) v.pray(PROTECT_FROM_MELEE, flicked ? fight.attacks > swings : !unprotected);
      if (attack && useSpecial && !player.isSpecialActivated()) {
        player.setSpecialPercentage(100);
        core.CombatSpecial.activate(player);
      }
      if (!attack) player.getCombat().reset();
      else if (player.getCombat().getTarget() !== boss) v.clickNpc(boss, "Attack");
    });
  }
  assert.ok(until(), `not reached: ${JSON.stringify({ tick: fight.tick, enraged: fight.enraged, special: fight.special?.kind })}`);
}

/** Plays until each of her three specials has come and gone and its last reward is spent, with the same faults in every one. */
function playSpecials(v, faults) {
  const { fight } = v.session;
  const left = new Set(["sweep", "blast", "smite"]);
  let current = null;
  play(v, () => {
    if (current && fight.special !== current) left.delete(current.kind);
    current = fight.special;
    return left.size === 0;
  }, faults);
  const end = fight.tick + 5;
  play(v, () => fight.tick >= end, faults);
}

/** Down to the hitpoints she enrages at, and on to her first enraged special. */
function enrage(v, faults) {
  const { fight, boss } = v.session;
  boss.setHitpoints(ENRAGED_HITPOINTS);
  play(v, () => fight.enraged && !!fight.special, faults);
}

function kill(v) {
  const kills = killCount(v);
  v.lethalHit(v.session.boss);
  v.until(() => killCount(v) === kills + 1, 20, "she dies");
}

const own = (v) => v.earned.filter((task) => OWN_TASKS.includes(task)).sort();

/** The player's attacks on her as they land: the reward each was made with, its hitsplats as [damage, max hit], and for claws the roll that hit. */
function watchAttacks(v) {
  const landed = [];
  const rewards = new WeakMap();
  let reward = null;
  const api = v.PM.createApi("MadAngelAttacks");
  api.onCustomEvent("combat:attack-started", ({ attacker }) => {
    if (attacker === v.player) reward = v.player.getAttribute(NEXT_ATTACK_BUFF_ATTRIBUTE) ?? null;
  });
  api.onCustomEvent("combat:hit-queued", ({ player, hit }) => { if (player === v.player) rewards.set(hit, reward); });
  api.onCombatHitResolved(({ attacker, hit }) => {
    if (attacker === v.player && rewards.has(hit)) {
      const splats = hit.getHits().map((splat) => [splat.getDamage(), splat.getRolledMaximum()]);
      landed.push({ reward: rewards.get(hit), splats, firstRoll: hit.getFirstSuccessfulRangeIndex() });
    }
  });
  return landed;
}

test("one enraged turn of her specials, played out, earns the four fight tasks at the kill", async (t) => {
  const v = await enter(t);
  wake(v);
  enrage(v);
  playSpecials(v);
  assert.deepEqual(own(v), [], "nothing before the kill");
  kill(v);
  assert.deepEqual(own(v), ["Dancing Queen", "Juggling Act", "Perfect Mad Angel", "Smite Fight"]);
});

test("a swing made the tick before a cleave leaves that cleave's reward to the next attack", async (t) => {
  const v = await enter(t);
  const landed = watchAttacks(v);
  wake(v);
  enrage(v);
  playSpecials(v, { sweepFrom: 3 });
  const enhanced = landed.filter(({ reward }) => reward === "accurate");
  kill(v);
  assert.ok(v.earned.includes("Dancing Queen"));
  assert.ok(enhanced.length >= 6);
  for (const { splats: [[damage, max]] } of enhanced) assert.ok(damage >= Math.floor(max / 2) && damage <= max, `${damage} of ${max}`);
});

test("a cleave's reward raises each hitsplat to half its own max hit; a smite's makes the first hitsplat a max hit", async (t) => {
  const v = await enter(t, { equipment: ["Dual macuahuitl"] });
  const landed = watchAttacks(v);
  wake(v);
  enrage(v);
  playSpecials(v);
  const after = (reward) => landed.filter((attack) => attack.reward === reward);
  assert.ok(after("accurate").length >= 6);
  for (const { splats } of after("accurate")) {
    assert.equal(splats.length, 2);
    for (const [damage, max] of splats) assert.ok(max > 0 && damage >= Math.floor(max / 2) && damage <= max, `${damage} of ${max}`);
  }
  assert.ok(after("max").length >= 3);
  for (const { splats: [first, second] } of after("max")) {
    assert.ok(first[1] > 0 && first[0] === first[1], `${first}`);
    assert.ok(second[0] <= second[1], `${second}`);
  }
});

test("Dragon claws' special, which rolls until one hits, hits on its first roll with a cleave's reward", async (t) => {
  const v = await enter(t, { equipment: ["Dragon claws"] });
  const landed = watchAttacks(v);
  wake(v);
  enrage(v);
  playSpecials(v, { special: true });
  const enhanced = landed.filter(({ reward }) => reward === "accurate");
  assert.ok(enhanced.length >= 6);
  assert.deepEqual(enhanced.map(({ firstRoll }) => firstRoll), enhanced.map(() => 0));
});

const FOUR = ["Dancing Queen", "Juggling Act", "Perfect Mad Angel", "Smite Fight"];
for (const [name, faults, missed] of [
  ["a cleave dodged behind her breaks Dancing Queen's row, but costs no damage", { behindAt: 4 }, ["Dancing Queen"]],
  ["rewards from the cleaves that no attack uses earn no Dancing Queen", { holdFire: "sweep" }, ["Dancing Queen"]],
  ["bounces with no attack between them earn no Juggling Act", { holdFire: "blast" }, ["Juggling Act"]],
  ["a dropped ball fails Juggling Act, and its explosion Perfect Mad Angel", { missBall: 3 }, ["Juggling Act", "Perfect Mad Angel"]],
  ["Protect from Magic turned on a tick early fails Smite Fight, and the strike Perfect Mad Angel", { earlyPrayerAt: 2 }, ["Perfect Mad Angel", "Smite Fight"]],
]) {
  test(name, async (t) => {
    const v = await enter(t);
    wake(v);
    enrage(v);
    playSpecials(v, faults);
    kill(v);
    assert.deepEqual(own(v), FOUR.filter((task) => !missed.includes(task)));
  });
}

test("her specials before the enrage earn none of the enrage tasks", async (t) => {
  const v = await enter(t);
  const boss = wake(v);
  const { fight } = v.session;
  playSpecials(v, { hitpoints: boss.getHitpoints() });
  assert.equal(fight.enraged, false);
  kill(v);
  assert.deepEqual(own(v), ["Perfect Mad Angel"]);
});

test("a standard swing that hurts without Protect from Melee fails Perfect Mad Angel; the next fight starts clean", async (t) => {
  const v = await enter(t);
  wake(v);
  const { fight } = v.session;
  const full = { hitpoints: v.session.boss.getHitpoints() };
  let hurt = false;
  const observer = v.PM.createApi("MadAngelSwings");
  observer.onCombatHitResolved(({ target, hit }) => {
    if (target === v.player && !fight.special && hit.getTotalDamage() > 0) hurt = true;
  });
  play(v, () => hurt, { ...full, unprotected: true });
  kill(v);
  assert.deepEqual(own(v), []);

  v.until(() => v.session.boss && !v.session.fight, 60, "she is back");
  wake(v);
  play(v, () => v.session.fight.tick > 30, full);
  kill(v);
  assert.deepEqual(own(v), ["Perfect Mad Angel"], "protected swings through the prayer cost nothing");
});

test("Protect from Melee turned on in the tick she swings lowers that swing and keeps Perfect Mad Angel", async (t) => {
  const v = await enter(t);
  wake(v);
  const swings = [];
  v.PM.createApi("MadAngelFlicks").onCombatHitResolved(({ target, hit }) => { if (target === v.player) swings.push(hit.getTotalDamage()); });
  play(v, () => swings.length >= 12, { flicked: true, hitpoints: v.session.boss.getHitpoints() });
  assert.ok(swings.every((damage) => damage <= 5), `${swings}`);
  kill(v);
  assert.deepEqual(own(v), ["Perfect Mad Angel"]);
});

/** Wakes and kills her until the visit has `total` kills; `last` runs before the last lethal hit. */
function killUpTo(v, total, last = () => {}) {
  const { session } = v;
  while (killCount(v) - v.killsBefore < total) {
    v.until(() => session.boss && !session.fight, 60, "she is back");
    wake(v);
    if (killCount(v) - v.killsBefore === total - 1) last();
    kill(v);
  }
}

test("Mad Angel Speed-Runner: the fifth kill at ten minutes from entering earns it, a tick later doesn't", async (t) => {
  const TEN_MINUTES = 1000;
  for (const late of [0, 1]) {
    const v = await enter(t);
    const { session } = v;
    const now = () => v.core.World.getProcessCycle() - v.enteredCycle;
    let deathTicks = 0;
    killUpTo(v, 1, () => { deathTicks = -now(); });
    deathTicks += now();
    killUpTo(v, 4);
    assert.ok(!v.earned.includes("Mad Angel Speed-Runner"));
    killUpTo(v, 5, () => v.until(() => now() === TEN_MINUTES + late - deathTicks, TEN_MINUTES, "time to strike"));
    assert.equal(now(), TEN_MINUTES + late);
    assert.equal(v.earned.includes("Mad Angel Speed-Runner"), late === 0);
  }
});

test("This Is Madness and Mad Angel Speed-Runner count one visit: leaving starts both again", async (t) => {
  const v = await enter(t);
  killUpTo(v, 4);
  const left = v.session;
  v.input(() => v.clickObject(PEW.exit, left.tile([...PEW.tile, 0]), "Quick-exit"));
  v.until(() => left.ended, 20, "outside");
  v.ticks(8);
  climb(v);
  killUpTo(v, 4);
  assert.ok(!v.earned.includes("Mad Angel Speed-Runner"), "eight kills, but four a visit");
  killUpTo(v, 5);
  assert.ok(v.earned.includes("Mad Angel Speed-Runner"));
  killUpTo(v, 14);
  assert.ok(!v.earned.includes("This Is Madness"), "eighteen kills, but fourteen this visit");
  killUpTo(v, 15);
  assert.ok(v.earned.includes("This Is Madness"));
});
