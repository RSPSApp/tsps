// Run after `yarn build`: node --test tests/tempoross-pudi-talks.test.cjs
// Captain Pudi at the Ruins of Unkah (10583 at (3153, 2840)): his initial talk branches
// on 35 Fishing (Wiki, Transcript:Captain Pudi), and once heard through at that level
// later talks are the subsequent greeting. Before this the level branch was unanswered,
// so a level-35 player was refused, and the initial talk replayed every time.
// Wiki evidence only; no recording checked.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_blood_moon_rises";

const PUDI = 10583;
const TILE = [3153, 2840], PLAYER = [3153, 2841];
before(() => h.setup([[3153, 2840]], { definitions: true }));
after(() => h.teardown());

async function talk(f, picks = []) {
  const npc = h.spawn(f, PUDI, TILE);
  return h.converse(f, () => h.talk(f, npc), picks);
}
const fishing = (f, level) => {
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FISHING, level);
  f.player.getSkillManager().setCurrentLevels(h.core.Skill.FISHING, level, false);
};
const said = (f) => f.messages.map((m) => String(m.text ?? m)).join("\n");

test("below 35 Fishing Pudi refuses with the level branch", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  fishing(f, 34);
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("Are you sure? It's pretty rough out there")), JSON.stringify(lines));
  assert.ok(said(f).includes("You need a Fishing level of 35 to fight Tempoross."), said(f));
  assert.ok(!lines.some((line) => line.includes("Excellent!")), JSON.stringify(lines));
});

test("at 35 Fishing Pudi briefs the player, then greets them as subsequent", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  fishing(f, 35);
  const first = await talk(f, ["Goodbye."]);
  assert.ok(first.some((line) => line.includes("Excellent!")), JSON.stringify(first));
  assert.ok(!first.some((line) => line.includes("Are you sure?")), JSON.stringify(first));
  const second = await talk(f);
  assert.ok(second.some((line) => line.includes("Hello again!")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("Hello, who are you?")), JSON.stringify(second));
});
