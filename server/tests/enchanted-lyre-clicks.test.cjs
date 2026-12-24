// Run after `yarn build`: node --test tests/enchanted-lyre-clicks.test.cjs
// Everything a player can click between playing an enchanted lyre and landing, on every tick of it: Play again, a walk, a
// spell, a tablet and other objects, and leaving the game. Real packets and full ticks, with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HOME = [3222, 3218, 0];
const BESIDE_DEPOSIT_BOX = [2101, 3918, 0];
const IN_THE_BANK = [2097, 3918, 0];
const DEPOSIT_BOX = { id: 10529, x: 2102, y: 3917 };
const RELLEKKA = [2662, 3644];
const STRUM = 1320;
/** A click made after this many ticks comes too late: the charge is spent and the teleport under way. */
const CAST = 3;
const LANDS = 7;
const BUSY = "You cannot do that right now.";
let core;
let I;
let World;

before(async () => {
  h.key = "waterfall_quest";
  await h.setup([[3222, 3218], [2101, 3917], [2662, 3644], [3213, 3424]]);
  ({ core } = h);
  I = core.ItemIdentifiers;
  ({ World } = require("../dist/game/World"));
});
after(() => h.teardown());

const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
const inRellekka = (f) => RELLEKKA.every((at, axis) => Math.abs(tile(f)[axis] - at) <= 2);
/** The tick places the player, which a test has no client for. */
const tick = (f) => { h.tick(f); f.player.needsPlacement = false; };
const send = (f, packet) => f.connection.dispatch([packet]);
function useItem(f, itemId, option) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  return send(f, { type: "inventory_action", widgetId: 149 << 16, slot, itemId, option });
}
const play = (f) => useItem(f, amount(f, I.ENCHANTED_LYRE_5_) ? I.ENCHANTED_LYRE_5_ : I.ENCHANTED_LYRE_4_, "Play");
const walk = (f) => send(f, { type: "move", worldX: tile(f)[0] + 3, worldY: tile(f)[1] + 1, modifierFlags: 0, run: false });
const tablet = (f) => useItem(f, I.VARROCK_TELEPORT, "Break");
const object = (loc) => (f) => send(f, { type: "object_option", ...loc, clickType: 1 });
function spell(f) {
  const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
  return send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
}

/** Plays the lyre, making `click` after each tick in `on` (0 is the same tick), until the player has landed or stayed. */
async function playAnd(t, click, on, { at = HOME } = {}) {
  const f = h.actor(t, { at, done: [], stage: 1, items: [I.ENCHANTED_LYRE_5_] });
  for (const [id, count] of [[I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1], [I.VARROCK_TELEPORT, 1]]) f.player.getInventory().add(new core.Item(id, count), false);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  for (let i = 0; i < 3; i++) tick(f);
  f.messages.length = 0;
  f.strums = 0;
  const animate = f.player.performAnimation.bind(f.player);
  f.player.performAnimation = (animation) => { if (animation?.getId?.() === STRUM) f.strums++; return animate(animation); };
  await play(f);
  if (on.includes(0)) await click(f);
  for (let n = 1; n <= LANDS + 5; n++) {
    tick(f);
    if (on.includes(n) && !inRellekka(f)) await click(f);
  }
  return f;
}
/** One strum, one charge and one landing, whatever was clicked. */
function assertOneTeleport(f, label) {
  assert.ok(inRellekka(f), `${label}: ${tile(f)}`);
  assert.deepEqual([amount(f, I.ENCHANTED_LYRE_5_), amount(f, I.ENCHANTED_LYRE_4_), f.strums], [0, 1, 1], label);
  assert.ok(f.messages.filter(({ text }) => text === BUSY).length <= 1, label);
}
const EACH = [0, 1, 2, 3, 4, 5, 6];

test("Play again, on any tick or on all of them: one strum, one charge, one landing", async (t) => {
  for (const on of [...EACH.map((n) => [n]), EACH]) assertOneTeleport(await playAnd(t, play, on), `again on ${on}`);
});

test("a walk, a spell, a tablet or an object ends the strum with the charge kept, and comes too late after it", async (t) => {
  const VARROCK = (f) => tile(f)[1] > 3400;
  const clicks = {
    walk: [walk, (f) => tile(f)[0] === HOME[0] + 3],
    spell: [spell, (f) => VARROCK(f) && amount(f, I.LAW_RUNE) === 0],
    tablet: [tablet, (f) => VARROCK(f) && amount(f, I.VARROCK_TELEPORT) === 0],
    "deposit box": [object(DEPOSIT_BOX), (f) => Math.hypot(tile(f)[0] - DEPOSIT_BOX.x, tile(f)[1] - DEPOSIT_BOX.y) < 2, { at: IN_THE_BANK }],
  };
  for (const [name, [click, done, options]] of Object.entries(clicks)) {
    for (const n of EACH) {
      const f = await playAnd(t, click, [n], options);
      const label = `${name} on ${n}`;
      if (n < CAST) {
        assert.ok(done(f), `${label}: ${tile(f)}`);
        assert.equal(amount(f, I.ENCHANTED_LYRE_5_), 1, label);
      } else {
        assertOneTeleport(f, label);
        assert.deepEqual([amount(f, I.LAW_RUNE), amount(f, I.VARROCK_TELEPORT)], [1, 1], label);
      }
    }
  }
});

test("a window opened during the strum: no teleport and no charge", async (t) => {
  for (const n of EACH.slice(0, CAST)) {
    const f = await playAnd(t, object(DEPOSIT_BOX), [n], { at: BESIDE_DEPOSIT_BOX });
    assert.equal(inRellekka(f), false, `on ${n}`);
    assert.equal(amount(f, I.ENCHANTED_LYRE_5_), 1, `on ${n}`);
  }
});

test("leaving the game during the strum keeps the charge", async (t) => {
  for (const n of EACH.slice(0, CAST + 1)) {
    const f = await playAnd(t, (left) => World.removeNow(left.player), [n]);
    assert.equal(f.player.isRegistered(), false);
    assert.deepEqual([tile(f), amount(f, I.ENCHANTED_LYRE_5_)], [HOME, 1], `after ${n}`);
  }
});
