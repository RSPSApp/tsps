// Run after `yarn build`: node --test tests/elemental-workshop-i-stairs.test.cjs
// The Elemental Workshop's spiral staircase with real packets, against public rsprox.com recordings.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./elemental-workshop-harness.cjs");

const { BIT } = h;
const ENTERED = BIT.book | BIT.key | BIT.wall;
const DOWN = [3415, 2710, 3497];
const UP = [3416, 2714, 9887];
const WORKSHOP = [2716, 9888];
const SURFACE = [2709, 3497];
const EXPLORE = "Now to explore this area thoroughly, to find what forgotten secrets it contains.";

before(h.start);
after(h.stop);

const said = (f) => f.p.getDialogueManager().getCurrent()?.getText?.();

// c6dc7c40 t1911-1912, 6b75afd3 t13394-13395: walked up. f1b34443 t1133: already there. 6e2a6d89 too: last step t584, click
// logged t585 and acted on at t586 (its map-flag reset), landing t586.
for (const [name, from, ticks] of [["walked up", [2709, 3496], 2], ["already there", [2709, 3498], 1]]) {
  test(`climbing down, ${name}: lands ${ticks === 1 ? "on the click's tick" : "the tick after the step"} with the line and the varbit`, async (t) => {
    const f = h.actor(t, from, { stage: ENTERED });
    const clicked = f.clock;
    await h.click(f, ...DOWN);
    h.tick(f, ticks);
    assert.deepEqual(h.at(f), WORKSHOP);
    assert.equal(said(f), EXPLORE);
    assert.deepEqual(h.since(f, clicked, /^varp 299/), [`${ticks} varp 299=${BIT.book | BIT.key | BIT.stairs | 1 << 15}`]);
  });
}

// 6e2a6d89 t903-904, f1b34443 t1396-1397: walked up. 6b75afd3 t13716, c6dc7c40 t2261: already there since t13711 and t2256.
for (const [name, from, ticks] of [["walked up", [2716, 9889], 2], ["already there", [2716, 9887], 1]]) {
  test(`climbing up, ${name}: lands ${ticks === 1 ? "on the click's tick" : "the tick after the step"}`, async (t) => {
    const f = h.actor(t, from, { stage: ENTERED | BIT.stairs });
    await h.click(f, ...UP);
    h.tick(f, ticks);
    assert.deepEqual(h.at(f), SURFACE);
  });
}

test("the line is said on the first climb down only", async (t) => {
  const f = h.actor(t, [2709, 3498], { stage: ENTERED | BIT.stairs });
  await h.click(f, ...DOWN);
  h.tick(f);
  assert.deepEqual(h.at(f), WORKSHOP);
  assert.equal(said(f), undefined);
});

test("a teleport, a death or another walk before the player reaches the staircase leaves them off it", async (t) => {
  const { Location } = h.core;
  const ends = {
    teleport: (f) => f.p.moveTo(new Location(3222, 3218, 0)),
    death: (f) => f.p.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(99, h.core.HitMask.RED)]),
    walk: (f) => h.walk(f, 2709, 3496),
    logout: (f) => h.logout(f),
  };
  for (const [name, stop] of Object.entries(ends)) {
    const f = h.actor(t, [2709, 3496], { stage: ENTERED });
    await h.click(f, ...DOWN);
    h.tick(f);
    await stop(f);
    h.tick(f, 3);
    assert.notDeepEqual(h.at(f), WORKSHOP, name);
    assert.equal(h.stage(f), ENTERED, name);
    h.logout(f);
  }
});
