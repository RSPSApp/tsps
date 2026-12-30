// Run after `yarn build`: node --test tests/ratpits-gamer-repeat-talk.test.cjs
// Rat Pits gamers: a first Talk-to plays that gamer's own appearance tale
// (1017 is the pink-beret woman, 1018 the man in leather; the other
// appearances continue into the shared tale), and only a completed tale
// counts as heard — closing early replays it. Later talks ask how the pits
// work, in the branch of the pit stood in (Transcript:Gamer, Wiki: Gamer
// appearance tabs by NPC id). Real dispatch, cache and map via
// quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [2905, 5094, 0], PLAYER = [2905, 5093, 0];
const PINK_LINE = "I've already won 5 thousand gold coins today";
const TALE_LINE = "all because of that stupid cat";
const AFTER_LINE = "So how do these rat pits work?";
before(() => h.setup([[2905, 5094]], { definitions: true }));
after(() => h.teardown());

test("pink-beret gamer (1017): her intro, the shared tale, then the pits talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const npc = h.spawn(f, 1017, TILE);
  const first = await h.converse(f, () => h.talk(f, npc));
  assert.ok(first.some((line) => line.includes(PINK_LINE)), JSON.stringify(first));
  assert.ok(first.some((line) => line.includes(TALE_LINE)), JSON.stringify(first));
  const second = await h.converse(f, () => h.talk(f, npc));
  assert.ok(second.some((line) => line.includes(AFTER_LINE)), JSON.stringify(second));
  assert.ok(second.some((line) => line.includes("whichever kills 7 rats first wins")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes(PINK_LINE)), JSON.stringify(second));
});

test("leather-body gamer (1018): the tale itself, then the pits talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const npc = h.spawn(f, 1018, TILE);
  const first = await h.converse(f, () => h.talk(f, npc));
  assert.ok(first.some((line) => line.includes(TALE_LINE)), JSON.stringify(first));
  assert.ok(!first.some((line) => line.includes(PINK_LINE)), JSON.stringify(first));
  const second = await h.converse(f, () => h.talk(f, npc));
  assert.ok(second.some((line) => line.includes(AFTER_LINE)), JSON.stringify(second));
});

test("closing the tale early does not count as heard, across a relogin", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const npc = h.spawn(f, 1017, TILE);
  await h.talk(f, npc);
  assert.ok(h.shown(f)?.text, "her opening line is showing");
  h.ticks(f, 2);
  const heard = f.player.getAttribute("ratpits:gamers-heard");
  assert.ok(!String(heard ?? "").includes("1017"), `early close must not record the tale (attr=${heard})`);

  const relogged = h.actor(t, { at: PLAYER, stage: 0, attributes: { "ratpits:gamers-heard": heard ?? "" } });
  const npc2 = h.spawn(relogged, 1017, TILE);
  const lines = await h.converse(relogged, () => h.talk(relogged, npc2));
  assert.ok(lines.some((line) => line.includes(PINK_LINE)), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
