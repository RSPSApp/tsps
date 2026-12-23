// Run after `yarn build`: node --test tests/dream-mentor-cave.test.cjs
//
// The fallen man who starts Dream Mentor lies in a cave off the Lunar Isle mine; its entrance did nothing.
// rsprox 3027 ticks 1268-1313. Real plugins, map and Player, and the client's own object and continue packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ENTRANCE = 11399;
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

before(async () => {
  h.key = "dream_mentor";
  await h.setup([[2335, 10346], [2341, 10356]], { definitions: true });
});
after(h.teardown);

test("the mine's cave entrance warns, then leads to the fallen man, and back out", async (t) => {
  const f = h.actor(t, { at: [2335, 10345, 2], done: [] });
  await h.clickObject(f, ENTRANCE, [2335, 10346]);
  assert.match(h.shown(f)?.text ?? "", /If you leave any items in the cave/);
  assert.deepEqual(at(f), [2335, 10345, 2], "nothing before it is read");
  await h.continueLine(f);
  assert.equal(f.animations.at(-1)?.id, 6300);
  h.ticks(f, 12);
  assert.deepEqual(at(f), [2341, 10356, 2]);
  const man = h.spawn(f, h.core.NpcIdentifiers.FALLEN_MAN, [2348, 10362, 2]);
  await h.talk(f, man);
  assert.ok(h.shown(f), "the man who starts the quest can be reached on foot");
  while (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
  f.player.getDialogueManager().reset?.();
  f.player.moveTo(new h.core.Location(2341, 10356, 2));
  h.ticks(f, 2);
  await h.clickObject(f, ENTRANCE, [2341, 10355]);
  h.ticks(f, 10);
  assert.deepEqual(at(f), [2335, 10345, 2], "the way out asks nothing");
});
