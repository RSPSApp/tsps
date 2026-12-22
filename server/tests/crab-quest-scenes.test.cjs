// Run after `yarn build`: node --test tests/crab-quest-scenes.test.cjs
//
// Crab Quest where the engine itself matters: a real Player, real plugins, cache and map, clicks as
// packets and every tick as World.process runs it. The ticks are those of rsprox local 1003242.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
h.key = 'crab_quest';

const BOTTLE = 62438;
const MOORING = 59870;
before(() => h.setup([[3055, 2639], [3040, 2650]]));
after(() => h.teardown());

const area = (f) => f.player.getArea()?.getName?.() ?? null;
const owned = (f, id) => {
  const found = [];
  h.core.World.getNpcs().forEach((npc) => { if (npc?.getOwner?.() === f.player && npc.getId() === id) found.push(npc); });
  return found;
};

/** A player who drank the bottle at `stage`; `f.src()` is where they stand on the real island's tiles. */
async function dreaming(t, stage, options = {}) {
  const f = h.actor(t, { at: [3054, 2639, 0], done: ['pandemonium'], stage, ...options });
  for (const skill of [h.core.Skill.SAILING, h.core.Skill.FISHING]) f.player.getSkillManager().setMaxLevels(skill, 40);
  await h.clickObject(f, BOTTLE, [3055, 2639]);
  if (stage === 0) {
    for (let i = 0; i < 5 && h.shown(f)?.who !== 'menu'; i++) h.tick(f);
    await h.choose(f, 'Yes.');
  }
  for (let i = 0; i < 18 && area(f) !== 'Crab Quest dream'; i++) h.tick(f);
  assert.equal(area(f), 'Crab Quest dream');
  const at = f.player.getLocation();
  const [dx, dy] = [at.getX() - 3054, at.getY() - 2639];
  f.at = (x, y) => [x + dx, y + dy];
  f.src = () => { const here = f.player.getLocation(); return [here.getX() - dx, here.getY() - dy]; };
  return f;
}

/** Continues every line until `text` is showing. */
async function until(f, text) {
  for (let i = 0; i < 60; i++) {
    if (h.shown(f)?.text === text) return;
    if (h.shown(f) && h.shown(f).who !== 'menu') await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never showed "${text}"; last: ${JSON.stringify(h.shown(f))}`);
}

test('the player goes over to the crab as the talk goes on (tick 1230)', async (t) => {
  const f = await dreaming(t, 25);
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  h.ticks(f, 4);
  const crab = owned(f, 16469)[0].getLocation();
  const here = f.player.getLocation();
  assert.equal(Math.abs(crab.getX() - here.getX()) + Math.abs(crab.getY() - here.getY()), 1, 'straight beside him');
  assert.ok(h.shown(f), 'and the talk stays open');
});

test('the player goes over to the crab after the first words of all (ticks 660-661)', async (t) => {
  const f = await dreaming(t, 0);
  await until(f, "I feel like I've just been kicked off Entrana.");
  const crab = owned(f, 16469)[0].getLocation();
  const away = () => Math.abs(crab.getX() - f.player.getLocation().getX()) + Math.abs(crab.getY() - f.player.getLocation().getY());
  assert.ok(away() > 1, 'not before');
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(away(), 1, 'straight beside him');
});

test('Board and its other options at the dream\'s mooring point answer with the headache (tick 1145)', async (t) => {
  const f = await dreaming(t, 30);
  h.ticks(f, 12);
  while (h.shown(f)) await h.continueLine(f);
  for (const clickType of [1, 2]) {
    await h.clickObject(f, MOORING, f.at(3061, 2638), clickType);
    assert.match(h.shown(f)?.text ?? '', /^The headache from drinking from the bottle on the beach makes it difficult to find your boat\./, `option ${clickType}`);
    await h.continueLine(f);
  }
});

/** A player at the start of the ceremony; `f.start` is where they stand then, live's 3047,2648. */
async function atCeremony(t) {
  const f = await dreaming(t, 60);
  h.ticks(f, 12);
  while (h.shown(f)) await h.continueLine(f);
  const crab = owned(f, 16470)[0];
  await h.talk(f, crab);
  await until(f, 'Of course!');
  await h.continueLine(f);
  for (let i = 0; i < 10 && area(f) !== 'Crab Quest ceremony'; i++) h.tick(f);
  assert.equal(area(f), 'Crab Quest ceremony');
  f.start = f.player.getLocation();
  return f;
}

test('the ceremony walks the player down to the crabs, to the penguin and back, and over to the couple', async (t) => {
  const f = await atCeremony(t);
  const start = f.start;
  const src = () => { const at = f.player.getLocation(); return `${at.getX() - start.getX() + 3047},${at.getY() - start.getY() + 2648}`; };
  const stood = [src()];
  const click = async () => { await f.connection.dispatch([{ type: 'move', worldX: start.getX(), worldY: start.getY(), modifierFlags: 0, run: false }]); };
  let blushing = 0;
  for (let i = 0; i < 600 && area(f) === 'Crab Quest ceremony'; i++) {
    await click(); // a player who keeps clicking to walk changes nothing
    if (h.shown(f) && h.shown(f).who !== 'menu') await h.continueLine(f);
    else h.tick(f);
    if (area(f) !== 'Crab Quest ceremony') break;
    if (stood.at(-1) !== src()) stood.push(src());
    blushing = Math.max(blushing, owned(f, 16472).length + owned(f, 16481).filter((npc) => npc.getNpcTransformationId() === 16472).length);
  }
  assert.deepEqual(stood, [
    '3047,2648', '3047,2647', '3048,2646', '3049,2645', '3050,2644', '3050,2643', '3050,2642', '3051,2641', '3052,2640', '3053,2639',
    '3054,2638', '3055,2638', '3056,2638', '3055,2636', '3055,2635', '3055,2636', '3055,2637', '3056,2638',
    '3050,2643', '3050,2644', '3049,2645', '3048,2646', '3047,2646', '3046,2646', '3045,2646',
  ]);
  assert.equal(blushing, 2, 'both crabs blush at the end (tick 4791)');
  h.ticks(f, 8);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'and the player can walk again');
});

/** Plays on until `when()`. */
async function playUntil(f, when) {
  for (let i = 0; i < 300 && !when(); i++) {
    if (h.shown(f) && h.shown(f).who !== 'menu') await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(when(), 'never got there');
}

test('a player taken out of the ceremony on its run keeps neither the hold nor the forced run', async (t) => {
  const f = await atCeremony(t);
  const queue = f.player.getMovementQueue();
  await playUntil(f, () => queue.scriptedRun);
  f.player.moveTo(new h.core.Location(3056, 2639, 0));
  h.ticks(f, 3);
  assert.notEqual(area(f), 'Crab Quest ceremony');
  assert.equal(queue.scriptedRun, false);
  assert.equal(queue.isMovementBlocked(), false);
});

test('a step the ceremony had ready is dropped when the player is taken out of it', async (t) => {
  const f = await atCeremony(t);
  const queue = f.player.getMovementQueue();
  const step = queue.stepWhileHeld;
  let out = false;
  queue.stepWhileHeld = function (...args) {
    const taken = step.apply(this, args);
    if (!out) { out = true; f.player.moveTo(new h.core.Location(3056, 2639, 0)); }
    return taken;
  };
  await playUntil(f, () => out);
  h.ticks(f, 3);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3056, 2639]);
});
