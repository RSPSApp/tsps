// Run after `yarn build`: node --test tests/fairytale-i-talks.test.cjs
//
// Fairytale I's start and the Godfather's menu where ours differed from live. rsprox.com, normal worlds:
// b85fec742e26406f99241ade6214c86a (revision 241) and e0026b105b1d48278e5baae56c8e26da (revision 243). Real packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { h, setup, enter, npc, sentAt, play } = require("./fairytale-i-harness.cjs");

const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"];
const BOX_TEXT = (229 << 16) | 3;
const QUEST = "Ask about the quest.", HELP = "Anything I can help with?", NOTICED = "Now that I think about it, you're right!";

before(setup);
after(h.teardown);

function fighter(f, level = 70) {
  for (const skill of COMBAT_SKILLS) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], level);
}
const said = (lines) => lines.map(({ who, text }) => [who, text]);

// b85fec74 tick 605 and e0026b10 tick 371; the second shares the menu and is inferred.
for (const [option, answer] of [
  [HELP, "I certainly could do with some help."],
  ["Oh dear. I hope you can sort them out by yourself.", "I'm not sure I can, but I guess I have to try."],
]) {
  test(`the player says "${option}" to Martin before he answers`, async (t) => {
    const f = enter(t);
    await h.talk(f, npc(f, "MARTIN_THE_MASTER_GARDENER", "martin"));
    const lines = said(await play(f, [QUEST, option]));
    const at = lines.findIndex(([, text]) => text === option);
    assert.deepEqual(lines.slice(at, at + 2), [["PLAYER", option], ["Martin the Master Gardener", answer]], JSON.stringify(lines));
    assert.equal(lines.filter(([, text]) => text === option).length, 1, "once");
  });
}

test("the player asks the Godfather \"Where's the Fairy Queen?\" aloud (b85fec74 tick 1470, e0026b10 tick 1191)", async (t) => {
  const f = enter(t, { stage: 20, place: "godfather" });
  await h.talk(f, npc(f, "FAIRY_GODFATHER", "godfather"));
  const lines = said(await play(f, ["Where's the Fairy Queen?"]));
  assert.deepEqual(lines[2], ["PLAYER", "Where's the Fairy Queen?"]);
  assert.match(lines[3][1], /^Ah, eet iz a trageec-a tale\./);
  assert.equal(h.stage(f), 30, "the talk still goes on to its end");
});

const LOW_SKILL = "Before starting this quest, be aware that one or more of your skill levels are lower than recommended."; // e0026b10 tick 433
const LOW_COMBAT = "Before starting this quest, be aware that your combat level is lower than the recommended level of 50.";
const LOW_BOTH = `${LOW_COMBAT} One or more of your skill levels are also lower than recommended.`; // the Wiki's transcript
for (const [name, farming, fights, warning] of [
  ["29 Farming, combat level 80", 29, true, LOW_SKILL],
  ["1 Farming, combat level 80", 1, true, LOW_SKILL],
  ["29 Farming, combat level 3", 29, false, LOW_BOTH],
  ["30 Farming, combat level 3", 30, false, LOW_COMBAT],
  ["30 Farming, combat level 80", 30, true, null],
]) {
  test(`the box before Martin's offer: ${name}`, async (t) => {
    const f = enter(t, { farming });
    if (fights) fighter(f);
    await h.talk(f, npc(f, "MARTIN_THE_MASTER_GARDENER", "martin"));
    const lines = await play(f, farming > 1 ? [QUEST, HELP, NOTICED] : [QUEST, HELP]);
    assert.equal(h.shown(f)?.title, "Start the Fairytale I - Growing Pains quest?");
    const boxes = lines.filter(({ who }) => who === "StatementDialogue").map(({ text }) => text);
    assert.deepEqual(boxes, warning ? [warning] : []);
    if (warning) assert.equal(lines.at(-1).text, warning, "last, right before the offer");
    assert.equal(f.messages.filter(({ text }) => text.startsWith("Before starting") && text !== warning).length, 0);
    await h.choose(f, "Yes.");
    await play(f);
    assert.equal(h.stage(f), 10, "a warning, not a refusal");
  });
}

test("the warning reaches the client as a box, not as a chat message alone", async (t) => {
  const f = enter(t, { farming: 1 });
  fighter(f);
  await h.talk(f, npc(f, "MARTIN_THE_MASTER_GARDENER", "martin"));
  await play(f, [QUEST, HELP]);
  assert.equal(sentAt(f, encodeWidgetSetText(BOX_TEXT, LOW_SKILL)).length, 1);
});
