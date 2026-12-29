// Run after `yarn build`: node --test tests/biohazard-talks.test.cjs
//
// Which talk each of Biohazard's people gives, and that each has only their own page outside their part of the quest
// (the Wiki's Transcript:Biohazard and their own transcripts). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_AT = [2591, 3338, 0], NPC_AT = [2592, 3338, 0];
let N;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2591, 3338]], { definitions: true });
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

function meet(t, npc, stage, attributes = {}) {
  const f = h.actor(t, { at: PLAYER_AT, stage, done: ["plague_city"], attributes });
  return { f, npc: h.spawn(f, npc, NPC_AT) };
}
const answers = (f, npc, picks = []) => h.converse(f, () => h.talk(f, npc), picks);
/** The first line the NPC says (or the menu), which tells the talks apart. */
async function says(t, npc, stage, attributes) {
  const { f, npc: spoken } = meet(t, npc, stage, attributes);
  return (await answers(f, spoken)).find((line) => !line.startsWith("PLAYER: ")) ?? null;
}

test("Omart and Jerico speak of the distraction once Omart has asked for one", async (t) => {
  const { f, npc: omart } = meet(t, N.OMART, 2);
  const jerico = h.spawn(f, N.JERICO, [2590, 3338, 0]);
  assert.ok((await answers(f, jerico)).includes("PLAYER: Not yet."));
  await h.talk(f, omart);
  assert.equal(h.shown(f).text, "Omart, Jerico said you might be able to help me.");
  const met = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 9104 && c.args[1] === 1).length;
  while (!/^I reckon some of Jerico's pigeons/.test(h.shown(f).text)) {
    assert.equal(met(), 0, h.shown(f).text);
    await h.continueLine(f);
  }
  assert.equal(met(), 1); // biohazard_met_omart: 74938f9aaa0948ed964b0af3a92708aa t18983
  while (h.shown(f)) await h.continueLine(f);
  assert.equal((await answers(f, omart))[1], "Omart: Hello. Have you sorted that distraction yet?");
  assert.ok((await answers(f, jerico)).includes("PLAYER: I have. He told me to ask you about some pigeons."));
  assert.equal(h.stage(f), 2);
});

test("a talk with Omart left before he names the pigeons does not count", async (t) => {
  const { f, npc } = meet(t, N.OMART, 2);
  await h.talk(f, npc);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  await h.dispatch(f, { type: "move", worldX: 2591, worldY: 3336, modifierFlags: 0 });
  h.ticks(f, 3);
  assert.equal((await answers(f, npc))[0], "PLAYER: Omart, Jerico said you might be able to help me.");
});

test("each of them has only their own page outside their part of the quest", async (t) => {
  const own = [
    [N.JERICO, "Jerico: How's it going?", [0, 10, 14, 16]],
    [N.OMART, "Omart: Hello.", [0, 1]],
    [N.NURSE_SARAH, "Nurse Sarah: Hello my dear, how are you feeling?", [4, 16]],
    [N.MOURNER_12, "Mourner: Stand back citizen, do not approach me.", [4, 16]],
    [N.CHANCY, "Chancy: Hush - I'm trying to perfect the art of dealing off the bottom of the deck.", [10, 14, 16]],
    [N.CHANCY_2, "Chancy: Leave me alone. I'm trying to find my gambling buddies!", [10, 14, 16]],
    [N.HOPS, "Hops: Hops don't wanna talk now.", [10, 14, 16]],
    [N.HOPS_2, "Hops: Hops don't wanna talk now.", [10, 14, 16]],
    [N.CHEMIST, /^MENU\[.*\]: Yes\.\|No\.\|No, I'm more interested in impling jars\.$/, [7, 14, 16]],
  ];
  for (const [npc, line, stages] of own) for (const stage of stages) {
    // A vial left with each courier must not bring their part back.
    const said = await says(t, npc, stage, { "biohazard:given-vials": "da-vinci:415,chancy:416,hops:417", "biohazard:met-omart": 1 });
    if (line instanceof RegExp) assert.match(said, line, String(stage)); else assert.equal(said, line, String(stage));
  }
});

test("and in it they give the quest's talk", async (t) => {
  for (const [npc, stage, line] of [
    [N.JERICO, 1, "Jerico: Hello, I've been expecting you. Elena tells me you need to cross the wall."],
    [N.JERICO, 7, "Jerico: So you've returned traveller. Did you get what you wanted?"],
    [N.OMART, 15, "Omart: Hello adventurer. I'm afraid it's too risky to use the ladder again. You'll have to find another way into the city."],
    [N.OMART, 16, "Omart: Hello adventurer. I'm afraid it's too risky to use the ladder again. You'll have to find another way into the city."],
    [N.NURSE_SARAH, 5, "Nurse Sarah: I don't know how much longer I can cope here."],
    [N.MOURNER_12, 5, "Mourner: Back away citizen. Only mourners are allowed inside the headquarters."],
    [N.CHANCY, 12, "Chancy: Tssch... that chemist asks for a lot for the wages he pays."],
  ]) assert.equal(await says(t, npc, stage), line);
});

// Transcript:Omart, the standard dialogue: "Before Plague City and after SotE".
test("after Song of the Elves Omart has only his own page again", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: 16, done: ["plague_city", "song_of_the_elves"] });
  assert.equal((await answers(f, h.spawn(f, N.OMART, NPC_AT)))[1], "Omart: Hello.");
});

// Transcript:Guard (Combat Training Camp): the refusal until Biohazard is complete,
// then each guard kind's own talk (1111 mace, 1112 the three by the ogre cage, 1113 crossbow).
test("the camp guards refuse entry before Biohazard and each gives their own talk after it", async (t) => {
  const firstNpcLine = async (f, npc) => (await answers(f, npc)).find((line) => !line.startsWith("PLAYER: ")) ?? null;
  for (const id of [1111, 1112, 1113]) {
    const { f, npc } = meet(t, id, 0);
    assert.equal(await firstNpcLine(f, npc), "Guard: This is a restricted area. You can only enter under the authority of King Lathas.", String(id));
  }
  const after = [
    [1111, "Guard: What do you want? Leave us be!"],
    [1112, "Guard: Well hello brave warrior. These ogres have been terrorising the area, they've eaten four children this week alone."],
    [1113, "Guard: Hello soldier."],
  ];
  for (const [id, line] of after) {
    const f = h.actor(t, { at: PLAYER_AT, stage: 16, done: ["plague_city", "biohazard"] });
    assert.equal(await firstNpcLine(f, h.spawn(f, id, NPC_AT)), line, String(id));
  }
});

test("Elena asks about the king once, and wishes she knew more after that", async (t) => {
  const { f, npc } = meet(t, N.ELENA_2, 16);
  const FIRST = "Elena: Not bad, did you speak to the king?", AGAIN = "Elena: Not bad, I do wish you could tell me what's going on with the plague though.";
  await h.talk(f, npc);
  for (let i = 0; i < 3; i++) await h.continueLine(f);
  assert.equal(`Elena: ${h.shown(f).text}`, FIRST);
  await h.dispatch(f, { type: "move", worldX: 2591, worldY: 3336, modifierFlags: 0 });
  h.ticks(f, 3);
  assert.ok((await answers(f, npc)).includes(FIRST), "left before she had her answer");
  for (let i = 0; i < 2; i++) assert.ok((await answers(f, npc)).includes(AGAIN));
});
