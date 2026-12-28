// Run after `yarn build`: node --test tests/zulrah-snake-rebound.test.cjs
// Snake Rebound: "Kill Zulrah by using the Vengeance spell as the finishing blow." Real fights on the shrine with
// every plugin loaded: Zulrah's own attacks and tail, the real spell, and World.process for every tick. Zulrah's
// hitpoints are lowered before the last hit, and the player's are kept up unless they are to die.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const Boss = require("./helpers/boss-world.cjs");
const { EffectSpells } = require("../dist/game/content/combat/magic/EffectSpells");
const Fight = require("../plugins/bosses/zulrah/Fight.Zulrah");
const Shared = require("../plugins/bosses/zulrah/Shared.Zulrah");

const TASK = "Snake Rebound";
/** On the shrine's east side, where the tail reaches (not beside a pillar). */
const IN_REACH = [2272, 3074];

let core;
before(async () => { ({ core } = await Boss.start()); });
after(() => Boss.stop());

const health = (player, amount) => player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, amount, false);
const kills = (player) => Number(player.getAttribute(Shared.ATTR.KILLS)) || 0;

const MELEE_FIRST = 0; // the opening clouds, then the red form
const RANGED_FIRST = 2; // the opening clouds, then the green form's ranged attacks

/** On the shrine with Zulrah risen and shot once: a monster hurt only by what is returned to it is nobody's kill. */
function fight(t, rotation) {
  const player = Boss.player(t, [2213, 3056]);
  const it = Fight.start(player, { rotation });
  Boss.tick(2);
  player.moveTo(new core.Location(...IN_REACH, 0));
  assert.ok(Boss.until(() => it.zulrah, 20), "Zulrah rises");
  t.after(() => it.end());
  Boss.wear(player, "MAGIC_SHORTBOW", "RUNE_ARROW");
  live(player, () => it.attackable, "the risen Zulrah", 20);
  shoot(player, it.zulrah);
  return { player, it, zulrah: it.zulrah };
}

/** One arrow, for 10. */
function shoot(player, zulrah) {
  const hitpoints = zulrah.getHitpoints();
  Boss.fixDice(player, zulrah, [10]);
  player.getCombat().attack(zulrah);
  live(player, () => zulrah.getHitpoints() < hitpoints, "the arrow", 20);
  player.getCombat().reset();
}

/** Ticks until `done()`, the player's hitpoints put back to `hitpoints` before each. */
function live(player, done, what, limit = 200, hitpoints = 99) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    if (player.getHitpoints() > 0) health(player, hitpoints);
    player.setPoisonDamage(0);
    Boss.tick();
  }
  assert.fail(`${what} within ${limit} ticks`);
}

/** Casts the spell from the Lunar spellbook, for its runes. */
function vengeance(player) {
  for (const rune of ["ASTRAL_RUNE", "DEATH_RUNE", "EARTH_RUNE"]) player.getInventory().adds(core.ItemIdentifiers[rune], 100);
  player.setSpellbook(EffectSpells.VENGEANCE.getSpellbook());
  EffectSpells.handleSpell(player, EffectSpells.VENGEANCE.spellId());
  assert.equal(player.hasVengeanceReturn(), true, `Vengeance cast: ${player.messages.at(-1)}`);
}

/** The red form has aimed its tail at the player, who stands where it reaches. */
function tailAimed(player, it) {
  live(player, () => it.form() === "red" && it.tailTarget, "the red form's tail", 300);
  assert.equal(it.tailTarget.getX() === player.getLocation().getX(), true, "aimed at the player");
}

/** Zulrah kept at 1 hitpoint until something it did is returned to it. */
function returnedToDeath(player, zulrah) {
  live(player, () => {
    if (zulrah.getHitpoints() > 0) zulrah.setHitpoints(1);
    return zulrah.getHitpoints() <= 0;
  }, "a hit on the player");
}

/** Few enough that the tail (20-30) kills, and enough for a venom cloud's tick not to. */
const WEAK = 15;

const blow = (zulrah) => zulrah.getCombat().getHitQueue().getLastAppliedHit();

test("earned when Vengeance returns one of Zulrah's attacks and that finishes it", (t) => {
  const { player, it, zulrah } = fight(t, RANGED_FIRST);
  player.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 1, false);
  vengeance(player);
  returnedToDeath(player, zulrah);
  assert.equal(it.form(), "green", "its ranged attack");
  assert.equal(blow(zulrah).getOrigin(), "vengeance");
  live(player, () => it.stage === "won", "its death", 20);
  assert.equal(kills(player), 1);
  assert.equal(player.completed.filter((name) => name === TASK).length, 1);
});

test("its tail sets off Vengeance too, for three quarters of what it rolled", (t) => {
  const { player, it, zulrah } = fight(t, MELEE_FIRST);
  tailAimed(player, it);
  vengeance(player);
  live(player, () => blow(zulrah).getOrigin() === "vengeance", "the tail's hit", 12);
  const returned = blow(zulrah).getDamage();
  assert.ok(returned >= 15 && returned <= 22, `20-30 returns 15-22: ${returned}`);
  assert.equal(player.hasVengeanceReturn(), false, "spent");
  assert.ok(!player.completed.includes(TASK), "Zulrah lives");
});

test("earned by a tail that kills the player and, returned, Zulrah", (t) => {
  const { player, it, zulrah } = fight(t, MELEE_FIRST);
  tailAimed(player, it);
  vengeance(player);
  live(player, () => {
    if (zulrah.getHitpoints() > 0) zulrah.setHitpoints(15); // a roll of 20 returns 15; the 15 hitpoints they have left would return 11
    return player.getHitpoints() <= 0;
  }, "the tail killing them", 12, WEAK);
  assert.ok(Boss.until(() => it.stage === "ended", 12), "back at the respawn");
  assert.equal(zulrah.getHitpoints(), 0);
  assert.equal(player.completed.filter((name) => name === TASK).length, 1);
});

test("earned however long ago the player's last attack was", (t) => {
  const { player, it, zulrah } = fight(t, MELEE_FIRST);
  const shot = it.ticks;
  live(player, () => it.ticks - shot > 110, "the wait"); // elsewhere, damage counts towards a kill for 100 ticks
  let ready = it.ticks;
  live(player, () => {
    // Cast again each time it is spent (a snakeling's hit takes it as well), 50 ticks after the last cast.
    if (!player.hasVengeanceReturn() && it.ticks >= ready) {
      player.getVengeanceTimer().stop(); // it runs on real seconds, and these ticks take far less
      vengeance(player);
      ready = it.ticks + 50;
    }
    if (zulrah.getHitpoints() > 0) zulrah.setHitpoints(1);
    return zulrah.getHitpoints() <= 0;
  }, "one of Zulrah's hits, answered", 1000);
  assert.equal(blow(zulrah).getOrigin(), "vengeance");
  live(player, () => it.stage === "won", "its death", 20);
  assert.equal(kills(player), 1);
  assert.equal(player.completed.filter((name) => name === TASK).length, 1);
});

test("not when the player dies and Zulrah doesn't, nor when something else finished it", (t) => {
  const survived = fight(t, MELEE_FIRST);
  tailAimed(survived.player, survived.it);
  vengeance(survived.player);
  live(survived.player, () => survived.player.getHitpoints() <= 0, "the tail killing them", 12, WEAK);
  assert.ok(Boss.until(() => survived.it.stage === "ended", 12), "back at the respawn");
  assert.ok(survived.zulrah.getHitpoints() > 0);
  assert.ok(!survived.player.completed.includes(TASK), "Zulrah lived");

  // A ring of recoil returns damage as well, but isn't the spell.
  const ring = fight(t, MELEE_FIRST);
  Boss.wear(ring.player, "RING_OF_RECOIL");
  returnedToDeath(ring.player, ring.zulrah);
  assert.equal(blow(ring.zulrah).getOrigin(), "recoil");
  live(ring.player, () => ring.it.stage === "won", "its death", 20);
  assert.equal(kills(ring.player), 1);
  assert.ok(!ring.player.completed.includes(TASK), "a ring of recoil");

  // Their own arrow, with the spell still up.
  const bow = fight(t, MELEE_FIRST);
  vengeance(bow.player);
  bow.zulrah.setHitpoints(5); // and a hitpoint or so it regenerates
  shoot(bow.player, bow.zulrah);
  assert.equal(bow.zulrah.getHitpoints(), 0);
  assert.equal(blow(bow.zulrah).getOrigin?.() ?? null, null, "the arrow finished it");
  live(bow.player, () => bow.it.stage === "won", "its death", 20);
  assert.ok(!bow.player.completed.includes(TASK), "their own arrow");
});
