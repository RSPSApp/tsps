// Run after `npx tsc --build`: node --test tests/dt2-blackstone-after-quest.test.cjs
//
// Desert Treasure II, after the quest: Ketla's workbench in the Lassar Undercity gives a blackstone fragment to a player who
// has none, carried or banked (Wiki, Blackstone fragment; rsprox 234/03285 ticks 20823-20830: "There's a Blackstone Fragment
// on the workbench." Take it. | Leave it.). The sinkhole and the exit down there stay as they were. Real plugins, cache,
// Player, packets and the player's own varbits.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const FRAGMENT = 28357, GLOWING = 28356;
const SINKHOLE = [2922, 5827], WORKBENCH = [2645, 6440], LASSAR = "desert-treasure-ii:lassar";
const FINISHED = { [LASSAR]: { entered: true, cameTo: true, ringShown: true, blackstone: true, ropeTied: true } };
const TAKE = "There's a Blackstone Fragment on the workbench.";

before(async () => {
  await h.setup([[2922, 5827], [2587, 6436], [2645, 6440]]);
  h.key = "desert_treasure_ii";
});
after(() => h.teardown());

const frags = (f) => f.player.getInventory().getAmount(FRAGMENT);
/** The player's own tick: the quest sends its varbits as it runs. */
const tick = (f, n = 1) => { for (let i = 0; i < n; i++) { PM.emitPlayerProcess({ player: f.player }); h.tick(f); } };
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

function actor(t, { stage = 12, attributes = {}, at: tile = [2646, 6440, 0], keep = () => {} } = {}) {
  const f = h.actor(t, { at: tile, stage, attributes, done: [] });
  keep(f.player);
  tick(f, 2);
  return f;
}
async function bench(f) {
  await h.clickObject(f, 49486, WORKBENCH);
  return h.shown(f);
}

for (const [name, attributes] of [["a finished quest", FINISHED], ["an auto-completed one", {}]]) {
  test(`${name}: the workbench gives a lost fragment once`, async (t) => {
    const f = actor(t, { attributes });
    assert.equal(h.stage(f), 12);
    assert.equal((await bench(f)).title, TAKE);
    await h.choose(f, "Take it.");
    for (let i = 0; i < 3 && h.shown(f); i++) await h.continueLine(f);
    assert.equal(frags(f), 1);
    assert.ok(f.said.some(({ text }) => text === "You take the Blackstone Fragment from the workbench."));
    assert.equal(await bench(f), null, "nothing left to take");
    assert.equal(frags(f), 1);
  });
}

test("leaving it takes nothing", async (t) => {
  const f = actor(t);
  await bench(f);
  await h.choose(f, "Leave it.");
  assert.equal(frags(f), 0);
});

test("a fragment carried, glowing or banked in any tab is not replaced; a placeholder is not a fragment", async (t) => {
  const carried = actor(t, { keep: (p) => p.getInventory().add(new h.core.Item(FRAGMENT, 1), false) });
  assert.equal(await bench(carried), null);
  const glowing = actor(t, { keep: (p) => p.getInventory().add(new h.core.Item(GLOWING, 1), false) });
  assert.equal(await bench(glowing), null);
  assert.equal(frags(glowing), 0);
  const banked = actor(t, { keep: (p) => p.getBank(3).add(new h.core.Item(FRAGMENT, 1)) });
  assert.equal(await bench(banked), null);
  assert.equal(frags(banked), 0);
  const placeholder = actor(t, { keep: (p) => p.getBank(0).add(new h.core.Item(FRAGMENT, 0)) });
  assert.ok(await bench(placeholder), "offered");
  await h.choose(placeholder, "Take it.");
  assert.equal(frags(placeholder), 1);
});

test("a full inventory takes nothing and says so", async (t) => {
  const f = actor(t, { keep: (p) => { while (p.getInventory().getFreeSlots() > 0) p.getInventory().add(new h.core.Item(1265, 1), false); } });
  await bench(f);
  await h.choose(f, "Take it.");
  assert.equal(frags(f), 0);
  assert.ok(f.said.some(({ text }) => text === "You don't have enough inventory space to do that.") || f.messages.some(({ text }) => text === "You don't have enough inventory space to do that."));
});

test("the benches' other items are not offered after the quest", async (t) => {
  const f = actor(t, { attributes: { [LASSAR]: { ...FINISHED[LASSAR], blockerDesigned: true, idolSchematic: true, animaSchematic: true, torchSchematic: true } } });
  assert.equal((await bench(f)).title, TAKE);
  await h.choose(f, "Take it.");
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.SHADOW_BLOCKER), 0);
});

for (const [name, attributes] of [["a finished quest", FINISHED], ["an auto-completed one", {}]]) {
  test(`${name}: the sinkhole rope and the way back up still work`, async (t) => {
    const f = actor(t, { attributes, at: [2922, 5826, 0] });
    await h.clickObject(f, 49477, SINKHOLE);
    tick(f, 5);
    assert.deepEqual(at(f), [2587, 6435, 0]);
    await h.clickObject(f, 48198, [2587, 6436]);
    tick(f, 5);
    assert.deepEqual(at(f), [2922, 5826, 0]);
  });
}

test("during the quest the workbench is unchanged: no fragment before Ketla gave one, the one she gave once", async (t) => {
  const early = actor(t, { stage: 7, attributes: { [LASSAR]: { entered: true, cameTo: true } } });
  assert.equal(await bench(early), null);
  const given = actor(t, { stage: 7, attributes: { [LASSAR]: { entered: true, cameTo: true, ringShown: true, blackstone: true } } });
  assert.equal((await bench(given)).title, "There's a blackstone fragment on the workbench.");
});
