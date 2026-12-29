// Run after `yarn build`: node --test tests/curse-of-arrav-first-talk.test.cjs
//
// The Curse of Arrav: Elias' first talk plays one greeting, not both transcript greetings.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DONE = ["defender_of_varrock", "troll_romance"];
const OASIS_ELIAS = 14123;

before(async () => {
  h.key = "curse_of_arrav";
  await h.setup([[3505, 3037]], { definitions: true });
});
after(h.teardown);

test("Elias' first talk greets once", async (t) => {
  const f = h.actor(t, { stage: 0, at: [3505, 3036, 0], done: DONE });
  const skills = f.player.getSkillManager(), { Skill } = h.core;
  for (const skill of [Skill.MINING, Skill.THIEVING, Skill.RANGED, Skill.AGILITY, Skill.STRENGTH, Skill.SLAYER]) {
    skills.setMaxLevels(skill, 70);
    skills.setCurrentLevel(skill, 70, false);
  }
  const elias = [...h.core.World.getNpcs()].find((npc) => npc?.getId() === OASIS_ELIAS);
  assert.ok(elias, "Elias waits at the Uzer Oasis");
  const said = await h.converse(f, () => h.talk(f, elias));
  const greetings = said.filter((line) => /Ah, hello there/.test(line));
  assert.equal(greetings.length, 1, `one greeting, got: ${JSON.stringify(said.slice(0, 4))}`);
  assert.match(greetings[0], /Good to see you\./);
  assert.ok(!said.some((line) => /recived my message/.test(line)), JSON.stringify(said.slice(0, 4)));
});
