// Run after `yarn build`: node --test tests/grasp-bind-of-a-dead-caster.test.cjs
// A Grasp rolls its bind at the cast and shows it at once: the streak marks "indicate a successful bind" (Wiki, Grasp
// spells). If its caster dies before it lands, that roll goes with it, and the next Grasp on the same target goes by its
// own. Real clicks between players in the multi-way Wilderness, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const SPOT = [3240, 3640];
/** The target's graphic for a bind and for none (CombatSpells). */
const SHOWS = { "Undead Grasp": { true: 1863, false: 1864 }, "Ghostly Grasp": { true: 1857, false: 1858 } };
/** The Wiki's bind times, in ticks. held() reads one fewer: it looks after each tick, and the bind ends within its last. */
const HOLDS = { "Undead Grasp": 4, "Ghostly Grasp": 2 };
let core;

before(async () => {
  let api;
  ({ core, api } = await World.start([SPOT]));
  api.onCombatHitRoll((roll) => { if (roll.attacker?.isPlayer?.()) roll.forceAccurate = true; });
});
after(() => World.stop());

function mage(t, tilesEast) {
  const player = World.player(t, [SPOT[0] + tilesEast, SPOT[1]]);
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  for (const rune of ["FIRE_RUNE", "BLOOD_RUNE", "AIR_RUNE", "CHAOS_RUNE"]) player.getInventory().adds(core.ItemIdentifiers[rune], 100);
  return player;
}

/** Two casters, their target and what is shown on it. */
function fight(t) {
  const [first, second, target] = [0, 1, 3].map((tiles) => mage(t, tiles));
  World.tick(2);
  const shown = [];
  const { performGraphic } = target;
  t.mock.method(target, "performGraphic", function (graphic) { shown.push(graphic.getId()); return performGraphic.call(this, graphic); });
  const dice = t.mock.method(Math, "random", () => 0.99).mock;
  const click = (caster, name) => {
    const spell = core.CacheDefinitions.getSpellByName(name);
    return World.send(caster, { type: "spell_on_player", targetIndex: target.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId });
  };
  /** Casts by a click, rolling a bind or none, and leaves the spell on its way. */
  const cast = async (caster, name, binds) => {
    dice.mockImplementation(() => (binds ? 0.0001 : 0.99));
    shown.length = 0;
    await click(caster, name);
    assert.ok(World.until(() => target.getCombat().getHitQueue().hasPendingHitFrom(caster), 8), caster.messages.at(-1));
    assert.deepEqual(shown, [SHOWS[name][binds]]);
  };
  return { first, second, target, shown, dice, click, cast };
}

/** After how many of the next ticks the target is held. */
function held(target, ticks) {
  let count = 0;
  for (let i = 0; i < ticks; i++) {
    World.tick(1);
    if (target.getTimers().has(core.TimerKey.FREEZE)) count++;
  }
  return count;
}

for (const binds of [true, false]) {
  test(`a Grasp that ${binds ? "binds" : "doesn't bind"} goes with its dead caster, and the next one goes by its own roll`, async (t) => {
    const { first, second, target, cast } = fight(t);
    await cast(first, "Undead Grasp", binds);
    const hitpoints = target.getHitpoints();
    // Damage that comes after the caster's turn of the tick it cast in: the target hasn't had its turn with the hit yet.
    first.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
    first.getCombat().getHitQueue().landDueNow(core.World.getProcessCycle());
    assert.equal(first.getHitpoints(), 0, "dead before it lands");
    assert.equal(held(target, 10), 0);
    assert.ok(target.getHitpoints() >= hitpoints, "it never landed");

    await cast(second, "Ghostly Grasp", !binds);
    assert.equal(held(target, 6) > 0, !binds);
  });
}

test("two Grasps on their way at once each go by their own roll and their own length", async (t) => {
  const { first, second, target, shown, dice, click } = fight(t);
  for (const firstBinds of [true, false]) {
    shown.length = 0;
    dice.mockImplementation(() => ((shown.length === 0) === firstBinds ? 0.0001 : 0.99));
    await click(first, "Ghostly Grasp");
    await click(second, "Undead Grasp");
    assert.ok(World.until(() => shown.length === 2, 8));
    // Which caster the tick handles first is random.
    const bound = Object.keys(SHOWS).find((name) => shown.includes(SHOWS[name].true));
    assert.equal(shown.indexOf(SHOWS[bound].true), firstBinds ? 0 : 1);
    assert.equal(held(target, 16), HOLDS[bound] - 1, bound); // past the freeze and the immunity after it
  }
});
