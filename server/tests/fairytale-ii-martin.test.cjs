// Run after `yarn build`: node --test tests/fairytale-ii-martin.test.cjs
//
// Martin's wait against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, ATTR, setup, watchHooks, enter, npc, until, varbit, texts } = require("./fairytale-ii-harness.cjs");

before(setup);
watchHooks(before, after);

test("Martin: 5 with 2333 as his first talk ends, 10 by itself 510 ticks later, and the start (31ae t8787-9543)", async (t) => {
  const f = enter(t, { place: "martin" });
  const martin = npc(f, "MARTIN_THE_MASTER_GARDENER", "martin");
  await h.talk(f, martin);
  await until(f, "Ask about the quest.");
  await h.choose(f, "Ask about the quest.");
  await until(f, "Great! I'll see you soon then.");
  assert.equal(h.stage(f), 0, "not as he is asked (t8787)");
  await h.continueLine(f);
  const ended = f.tick;
  assert.deepEqual([h.stage(f), varbit(f, 2326), varbit(f, 2333)], [5, 5, 1], "t8823");
  await h.talk(f, martin);
  await until(f, "Ask about the quest.");
  await h.choose(f, "Ask about the quest.");
  assert.equal(h.shown(f).text, "So, have your vegetables grown yet?");
  h.ticks(f, 509 - (f.tick - ended));
  assert.equal(h.stage(f), 5);
  h.tick(f);
  assert.deepEqual([f.tick - ended, h.stage(f)], [510, 10], "t9333");
  assert.equal(h.quest().isStarted(f.player), false);
  await h.talk(f, martin);
  await until(f, "Ask about the quest.");
  await h.choose(f, "Ask about the quest.");
  await until(f, "Yes.|No.");
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), 20, "t9543");
  assert.equal(h.quest().isStarted(f.player), true);
  assert.equal(texts(f).filter((text) => /^You've started a new quest: .*Fairytale II - Cure a Queen/.test(text)).length, 1);
});

test("Martin's crops grow only while the player is logged in, and an older save's wait goes on by the clock", (t) => {
  const f = enter(t, { place: "martin", stage: 5, attributes: { [ATTR.wait]: 100 } });
  h.ticks(f, 39);
  const left = f.player.getAttribute(ATTR.wait);
  assert.ok(left <= 61 && left >= 59, `${left}`);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 50);
  assert.deepEqual([f.player.getAttribute(ATTR.wait), h.stage(f)], [left, 5], "no time passes logged out");
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, left);
  assert.equal(h.stage(f), 10);

  const old = enter(t, { place: "martin", stage: 5, attributes: { [ATTR.talkAt]: Date.now() - 60 * 600 } });
  const wait = old.player.getAttribute(ATTR.wait);
  assert.ok(wait > 440 && wait <= 450, `${wait}`);
  assert.equal(old.player.getAttribute(ATTR.talkAt), 0);
  const done = enter(t, { place: "martin", stage: 5, attributes: { [ATTR.talkAt]: Date.now() - 3600_000 } });
  h.ticks(done, 3);
  assert.equal(h.stage(done), 10);
});
