// Run after `yarn build`: node --test tests/sea-slug-kent.test.cjs
// Sea Slug: Kent's "wait!" against rsprox.com recordings (revisions 241 to 243, normal worlds). The player's clicks do
// nothing before it shows; walking off while it is up closes it and the grab never plays (82ae8a2e56814a0a9da1d437506f487b
// t594-602, 961aabd82f464a089db149b78f3ab163 t2002-2010); continuing it plays the grab, during which clicks do nothing
// (53fafec2fb674c3eb73e5a90199f92af t25158-25165, dc66ff420374457db30ec0894ac9cf87 t13950-13958).
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KENT = [5074, 2795, 3320, 0];
const TILE = [2795, 3321, 0];
const AWAY = [2797, 3321];
const SQUASH_ANIMATION = 4807;
let core;

before(async () => {
  h.key = "sea_slug";
  await h.setup([[2800, 3320]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const move = (f, [x, y] = AWAY) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const texts = (f) => f.messages.map(({ text }) => text).filter((text) => /slooop|pulls a sea slug/.test(text));
const slug = (f) => core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), core.ItemIdentifiers.SEA_SLUG, new core.Location(...TILE), null);
const grabs = (f) => f.squashes.length;

/** Kent's first talk, continued to its end: stage 6, and "wait!" three ticks away. */
async function talked(t) {
  const f = h.actor(t, { stage: 5, at: TILE, done: [] });
  f.npc = h.spawn(f, KENT[0], KENT.slice(1));
  f.squashes = [];
  const animate = f.npc.performAnimation.bind(f.npc);
  f.npc.performAnimation = (animation) => {
    if (animation.getId() === SQUASH_ANIMATION) f.squashes.push(f.tick);
    return animate(animation);
  };
  await h.talk(f, f.npc);
  for (let i = 0; i < 20 && h.stage(f) === 5; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 6);
  assert.equal(h.shown(f), null, "the talk closes");
  return f;
}
async function waiting(t) {
  const f = await talked(t);
  h.ticks(f, 3);
  assert.match(h.shown(f).text, / wait!$/);
  return f;
}
/** Nothing of the grab plays, and the player walks freely. */
async function assertLeft(f) {
  const seen = [grabs(f), texts(f).length];
  h.ticks(f, 10);
  assert.deepEqual([grabs(f), texts(f).length], seen);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
}

test("a click before \"wait!\" does nothing (t596-597)", async (t) => {
  const f = await talked(t);
  await move(f);
  h.ticks(f, 2);
  assert.deepEqual(at(f), TILE);
  h.tick(f);
  assert.match(h.shown(f).text, / wait!$/);
  assert.deepEqual(at(f), TILE);
});

test("walking off while \"wait!\" is up closes it and the grab never plays (t598-602)", async (t) => {
  const f = await waiting(t);
  await move(f);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [...AWAY, 0]);
  await assertLeft(f);
  assert.equal(grabs(f), 0);
  assert.deepEqual(texts(f), []);
  assert.equal(slug(f), null);
  assert.equal(h.stage(f), 6, "the quest has already moved on");
});

test("continuing \"wait!\" plays the whole grab with the player held", async (t) => {
  const f = await waiting(t);
  const from = f.tick;
  await h.continueLine(f);
  await move(f);
  h.ticks(f, 7);
  assert.deepEqual(at(f), TILE, "a click during the grab does nothing");
  assert.equal(grabs(f), 1);
  assert.ok(f.squashes[0] - from <= 2);
  assert.deepEqual(texts(f), ["*slooop*", "He pulls a sea slug from under your top."]);
  assert.ok(slug(f));
  assert.match(h.shown(f).text, /^A few more minutes/);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Yuck! Thanks Kent.");
  await h.continueLine(f);
  await move(f);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [...AWAY, 0], "free again");
});

const LEAVE = {
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "a death": (f) => f.player.appendDeath(),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} at any point of the scene ends it there`, async (t) => {
    for (const ticks of [1, 3, 4, 5, 7, 9]) { // before "wait!", at it, then through the grab
      const f = await talked(t);
      h.ticks(f, Math.min(ticks, 3));
      if (ticks > 3) {
        await h.continueLine(f);
        h.ticks(f, ticks - 4);
      }
      await leave(f);
      h.ticks(f, 8);
      assert.notDeepEqual(at(f), TILE, `${ticks}: gone`);
      const seen = f.said.length;
      await assertLeft(f);
      assert.equal(f.said.length, seen, `${ticks}: no line follows the player`);
    }
  });
}

test("a logout in the scene leaves nothing to run", async (t) => {
  for (const ticks of [1, 3]) {
    const f = await talked(t);
    h.ticks(f, ticks);
    if (ticks === 3) await h.continueLine(f);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.getDialogueManager().reset();
    h.ticks(f, 10);
    assert.equal(h.shown(f), null);
    assert.deepEqual(texts(f), []);
  }
});
