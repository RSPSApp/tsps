// Run after `yarn build`: node --test tests/wgs-thaerisk-seed-offer.test.cjs
// While Guthix Sleeps: once the truth serum has broken, Thaerisk still has his snapdragon seed and his teleport to offer. A
// player who turned them down in the first talk is told so, and has to be given the menu for them.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const THAERISK = 13511, SEED = 5300, TILE = [2972, 3341, 0];
const FREE_SEED = "while-guthix-sleeps:free-seed", SARIM = "while-guthix-sleeps:sarim-teleport";
const OFFER = "Could I have that seed?|Could you teleport me to Port Sarim?|I'll make my own way there.";

before(() => h.setup([[2972, 3341]], { definitions: true }));
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const ask = (f, picks) => h.converse(f, () => h.talk(f, h.spawn(f, THAERISK, [2972, 3342, 0])), picks);
const menus = (lines) => lines.filter((line) => line.startsWith("MENU")).map((line) => line.replace(/^MENU\[.*?\]: /, ""));

test("his later talk offers the seed, once, and then the way to Port Sarim", async (t) => {
  const f = h.actor(t, { stage: 250, at: TILE });
  const lines = await ask(f, ["Could I have that seed?", "No."]);
  assert.deepEqual(menus(lines), [OFFER, "Yes.|No."]);
  assert.equal(f.player.getInventory().getAmount(SEED), 1);
  assert.equal(f.player.getAttribute(FREE_SEED), 1);
});

test("the teleport is there without the seed", async (t) => {
  const f = h.actor(t, { stage: 250, at: TILE });
  await ask(f, ["Could you teleport me to Port Sarim?"]);
  assert.deepEqual(at(f), [3013, 3258, 0]);
  assert.equal(f.player.getInventory().getAmount(SEED), 0);
});

test("a player who had the seed is not offered another", async (t) => {
  const f = h.actor(t, { stage: 250, at: TILE, attributes: { [FREE_SEED]: 1 } });
  const lines = await ask(f, ["Could you teleport me to Port Sarim?"]);
  assert.deepEqual(menus(lines), ["Could you teleport me to Port Sarim?|I'll make my own way there."]);
  assert.deepEqual(at(f), [3013, 3258, 0]);
});

test("the journey is made once (live keeps wgs_sarim_teleport_used): the seed is all he has left, and then nothing", async (t) => {
  const f = h.actor(t, { stage: 250, at: TILE, attributes: { [SARIM]: 1 } });
  assert.deepEqual(menus(await ask(f, ["Could I have that seed?"])), ["Could I have that seed?|I'll make my own way there."]);
  assert.equal(f.player.getInventory().getAmount(SEED), 1);
  const last = await ask(f, []);
  assert.deepEqual(menus(last), []);
  assert.ok(last.length > 0, "he still says what to do");
});
