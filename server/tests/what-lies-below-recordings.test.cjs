// What Lies Below against public recordings: rsprox.com 3250b988 (the whole quest) and seven more, rsprox.net 3172, 3216,
// 3221 and 1636. Each test names the ticks it follows. Talks and clicks are packets; each tick runs as World.process does.
const { before, after, test } = require("node:test");
const { h, assert, RAT, LIBRARY, SHOP, STATUE, setup, enter, beside, play } = require("./what-lies-below-harness.cjs");

before(setup);
after(h.teardown);

const LETTER_GIVEN = 30, LETTER_BURNT = 40, SECRET = 45, BRIEFED = 50, COMPLETE = 150;
const STATUE_LOC = 23096, STATUE_LOC_TILE = [3283, 3468]; // the multiloc on the map
const EXCAVATE = 1;
const TUNNEL_ATTRIBUTE = "what-lies-below:tunnel";
/** Each line's chat head and words, as the client's packets had them. */
const heads = (lines) => lines.map(({ sent, head }) => [head, sent]);

test("Rat's talk after the quest has the recorded chat heads (3172 ticks 1989-1994)", async (t) => {
  const f = enter(t, { stage: COMPLETE, at: RAT, name: "ratfriend" });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.RAT_BURGISS));
  assert.deepEqual(heads(await play(f)), [
    [567, "Hi, Rat!"],
    [569, "Ah! ratfriend! You did a fine service for us. You might make a good member of the VPSG one day, with a little training and a bit more muscle!"],
    [554, "So, do you have any more jobs for me to do?"],
    [591, "At the moment, no. Things seem pretty quiet. However, I have heard a rumour about something strange going on in...hmm, no, I think we can handle this one for now."],
    [568, "But, who knows? We may need your assistance again soon. Thank you, ratfriend."],
    [567, "Any time, Rat!"],
  ]);
});

test("the talk as the tunnel opens has the recorded chat heads (28f8b7c0 ticks 1384-1388, 71635062 ticks 1429-1433)", async (t) => {
  const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"] });
  await h.clickObject(f, STATUE_LOC, STATUE_LOC_TILE, EXCAVATE);
  assert.deepEqual(heads(await play(f)), [
    [567, "You did it! Oh, well done! How exciting!"],
    [567, "Right, well, I better see what's down there, then."],
  ]);
});

test("Anna's talk after the dig has the recorded chat heads (3221 ticks 1908-1912)", async (t) => {
  const f = enter(t, { stage: COMPLETE, at: STATUE, attributes: { [TUNNEL_ATTRIBUTE]: 1 } });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.ANNA_JONES));
  assert.deepEqual(heads(await play(f)), [
    [567, "You opened the tunnel; well done!"],
    [554, "Aren't you going to go inside?"],
    [613, "I'd better not. My orders were to open up the entrance and wait for Surok to arrive. When he gets here, we'll go in together. He promised me a lot of gold for this job!"],
    [588, "Okay, then. I'm going in to have a look!"],
  ]);
});

test("Zaff's talk about battlestaves after the quest has the recorded chat heads (3216 ticks 1286-1287)", async (t) => {
  const battlestaves = "Have you any extra stock of battlestaffs I can buy?";
  const f = enter(t, { stage: COMPLETE, at: SHOP });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.ZAFF));
  const opening = await play(f);
  assert.ok(opening.menu?.split("|").includes(battlestaves), opening.menu);
  const lines = heads(await play(f, [battlestaves]));
  assert.deepEqual(lines.slice(0, 2), [
    [554, battlestaves],
    [593, "For you, my friend, maybe. Take a look in the barrel in the corner."],
  ]);
});

const RESEARCH = "In my research, I have uncovered a most astounding spell that will allow me to transform simple clay into solid gold bars!";
const GOLD = "Now I am ready to use the spell to create all the gold I...uh...the city wants. I would gladly share this gold with you; I simply need a few more things!";
const NEED = "Okay, what do you need?";

for (const [name, stage, items, picks] of [
  ["asked with \"Go on, then!\"", LETTER_GIVEN, ["LETTER_TO_SUROK"], ["Go on, then!"]],
  ["asked with \"Is it a BIG secret?\"", LETTER_GIVEN, ["LETTER_TO_SUROK"], ["Is it a BIG secret?"]],
  ["asked after the letter burnt in an earlier talk", LETTER_BURNT, [], ["Go on, then!"]],
  ["picked up where an earlier talk stopped", SECRET, [], []],
]) {
  test(`Surok tells of the gold once, ${name} (3250b988 ticks 15866-15880, 38f9b57f tick 745)`, async (t) => {
    const f = enter(t, { stage, at: LIBRARY, items });
    await h.talk(f, beside(f, h.core.NpcIdentifiers.SUROK_MAGIS));
    const lines = heads(await play(f, picks));
    const at = lines.findIndex(([, text]) => text === RESEARCH);
    assert.deepEqual(lines.slice(at, at + 3), [[590, RESEARCH], [590, GOLD], [588, NEED]]);
    assert.equal(lines.filter(([, text]) => text === GOLD).length, 1);
    assert.equal(h.stage(f), BRIEFED);
  });
}

const VARBIT_SUROK_VIS = 9654;
const SUROK_IN_LIBRARY = 6186; // the multinpc on the map
const DEFENDER = "defender_of_varrock", DREAM = 36, INVASION = 38, DEFENDER_COMPLETE = 56;

const surokVis = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === VARBIT_SUROK_VIS).at(-1)?.args[1];

test("Surok is gone from the library from the invasion in Defender of Varrock on (1636 tick 3534; 3172 and 482 at login)", async (t) => {
  const f = enter(t, { stage: COMPLETE, at: LIBRARY });
  const surok = beside(f, SUROK_IN_LIBRARY);
  h.quest(DEFENDER).setStage(f.player, DREAM);
  assert.equal(surokVis(f), 1);
  await h.talk(f, surok);
  assert.ok(h.shown(f), "he still answers before the invasion");
  await play(f);

  h.quest(DEFENDER).setStage(f.player, INVASION);
  assert.equal(surokVis(f), 2);
  await h.talk(f, surok);
  assert.equal(h.shown(f), null, "nobody is there to talk to");

  h.quest(DEFENDER).setStage(f.player, DEFENDER_COMPLETE);
  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(surokVis(f), 2);
});
