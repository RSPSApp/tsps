// Run after `yarn build`: node --test tests/lunar-clothing-intros.test.cjs
// Lunar Diplomacy, the ceremonial clothes: a player who has heard Meteora (the amulet) or Rimae (the clothes) out is shown as
// having heard it at that line, and not only after the next login; a talk left before it changes nothing. The real plugins and dialogue.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_STAFF_GIVEN = 155;
const AT = [2083, 3893, 0];
const SEAL_OF_PASSAGE = 9083; // nobody on the isle talks to a player without it
const METEORA = { id: 3839, varbit: 2446 };
const RIMAE = { id: 3842, varbit: 2447 };
const SUQAH_HIDE = 9080;
const CLOTHES = "You know the ceremonial clothes?";

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[AT[0], AT[1]]], { definitions: true });
});
after(() => h.teardown());

const sent = (f, varbit) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === varbit).map((call) => call.args[1]);

const heard = (f) => f.player.getAttribute("quest.lunar_diplomacy.rimae-intro") === true;

function meet(t, { id }, items = []) {
  const f = h.actor(t, { stage: STAGE_STAFF_GIVEN, at: AT, items: [SEAL_OF_PASSAGE, ...items] });
  const npc = h.spawn(f, id, [AT[0], AT[1] - 1, AT[2]]);
  f.calls.length = 0;
  return { f, npc };
}
/** Continues to the line that has `text` on it (null: never shown). */
async function continueTo(f, text) {
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line?.text?.includes(text)) return line;
    if (!line || line.who === "menu") return null;
    await h.continueLine(f);
  }
  return null;
}

test("Meteora sends varbit 2446 with the line about the stolen tiara, not before", async (t) => {
  const { f, npc } = meet(t, METEORA);
  await h.talk(f, npc);
  assert.ok(await continueTo(f, "is a replacmant for me lucky tiara"), JSON.stringify(f.said));
  assert.deepEqual(sent(f, METEORA.varbit), [], "she has not said what happened to it");
  assert.ok(await continueTo(f, "One o doews Suqah did nick it"));
  assert.deepEqual(sent(f, METEORA.varbit), [1]);
});

test("a talk with Meteora left early is had again from the start", async (t) => {
  const { f, npc } = meet(t, METEORA);
  await h.talk(f, npc);
  assert.ok(await continueTo(f, "Wot?"));
  f.player.getDialogueManager().reset();
  await h.talk(f, npc);
  assert.ok(await continueTo(f, "is a replacmant for me lucky tiara"), "still the first talk");
  assert.deepEqual(sent(f, METEORA.varbit), []);
});

for (const [name, items] of [["with nothing", []], ["with suqah hides", [SUQAH_HIDE]]]) {
  test(`Rimae, ${name}: varbit 2447 comes once she has told of the clothes, not with another topic`, async (t) => {
    const { f, npc } = meet(t, RIMAE, items);
    await h.converse(f, () => h.talk(f, npc), ["I'm good thanks, bye."]);
    assert.deepEqual(sent(f, RIMAE.varbit), [], "left without asking");
    await h.converse(f, () => h.talk(f, npc), ["It's a very interesting island you have here."]);
    assert.deepEqual(sent(f, RIMAE.varbit), [], "asked about the island");
    f.player.getDialogueManager().reset();
    await h.converse(f, () => h.talk(f, npc));
    await h.choose(f, CLOTHES);
    assert.ok(await continueTo(f, "made from the hides of the Suqah monsters"), JSON.stringify(f.said));
    assert.deepEqual(sent(f, RIMAE.varbit), [], "still explaining");
    assert.equal((await continueTo(f, "Interesting."))?.who, "PLAYER", JSON.stringify(f.said));
    assert.deepEqual([heard(f), sent(f, RIMAE.varbit)], [false, []], "the player's last reply is still on screen");
    await h.converse(f, async () => {});
    assert.deepEqual([heard(f), sent(f, RIMAE.varbit)], [true, [1]], "once, as it is continued");
    const next = await h.converse(f, () => h.talk(f, npc), [CLOTHES]);
    assert.ok(next.some((line) => line.includes("Got any Suqah hides you want me to tan?")), JSON.stringify(next));
  });
}
