// Run after `yarn build`: node --test tests/ribbiting-tale-chat-heads.test.cjs
//
// The chat heads of The Ribbiting Tale of a Lily Pad Labour Dispute, as four public rsprox.com recordings on normal
// worlds show them (docs/quests/the-ribbiting-tale-of-a-lily-pad-labour-dispute/README.md). Real packets, every plugin,
// the real transcripts. The ticks below are 00f9e47ab3884a55b2c1fd82c66653b4's; the other three have the same heads.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const WOODCUTTING_LEVEL = 20;
const MAX_LINES = 90, MAX_IDLE = 12;
// The map's own spawns: they stand there as their varbit parents.
const MARCELLUS = [13401, [1684, 2974, 0]], SUE = [13404, [1694, 2996, 0]], JANE = [13405, [1696, 2984, 0]];

/** [talk, NPC, stage, items, the heads of its lines in order]. */
const TALKS = [
  ["the start, ticks 369-400", MARCELLUS, 0, [], [567, 614, 575, 614, 575, 615, 576, 616, 575, 616, 576]],
  ["the frogs, ticks 433-541", SUE, 2, [], [567, 575, 568, 575, 569, 575, 570, 567, 567, 554, 575, 567, 575, 568, 575, 577, 577, 617, 568, 617, 576,
    568, 611, 556, 576, 571, 615, 575, 615, 571, 577, 576, 567, 575]],
  ["back to Marcellus, ticks 568-626", MARCELLUS, 4, [], [575, 576, 615, 576, 575, 13967, 575, 13967, 575, 13967, 575, 554, 615, 571, 576, 572, 576,
    614, 576, 614, 575, 615, 576]],
  ["the election plan, ticks 658-742", SUE, 6, [], [568, 577, 567, 569, 575, 576, 570, 575, 575, 569, 575, 569, 576, 568, 575, 570, 569, 591, 610,
    575, 569, 588, 568, 576, 569, 575, 568]],
  // Without its last line, "Look! Oranges!" at tick 812, which the orange tree gives.
  ["Jane, ticks 760-802", JANE, 8, [], [568, 577, 568, 590, 570, 577, 567, 575, 569, 554, 569, 610, 575]],
  ["the hop-off and Sue's terms, ticks 839-973", SUE, 14, [], [568, 588, 567, 554, 567, 568, 554, 567, 570, 568, 567, 567, 567, 571, 568, 572, 569,
    568, 571, 569, 567, 575, 567, 554, 575, 554, 568, 556, 568, 554, 568, 554, 568, 554, 567, 567, 575, 590]],
  ["the terms to Marcellus, ticks 1000-1039", MARCELLUS, 18, [], [615, 576, 614, 576, 575, 575, 576, 615, 571, 576, 614, 575, 616, 576]],
  ["the plan to steal, ticks 1072-1099", SUE, 20, [], [567, 589, 568, 555, 575, 567, 575, 568, 568, 588]],
  ["the plushy shown to Sue, ticks 1212-1219", SUE, 24, ["PLUSHY"], [567, 588, 568, 567]],
  ["the proof, ticks 1285-1292 and 1301-1304", MARCELLUS, 28, [], [614, 590, 571, 611, 610]],
  ["the end, ticks 1333-1365", SUE, 30, [], [567, 567, 567, 575, 567, 575, 575, 568, 568, 569, 567, 575, 569]],
];

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([[1690, 2985], [1676, 2974]], { definitions: true });
});
after(h.teardown);

function meet(t, [npcId, [x, y, z]], stage, items, name) {
  const { core } = h;
  const f = h.actor(t, { stage, items: items.map((item) => core.ItemIdentifiers[item]), at: [x, y - 1, z], done: ["children_of_the_sun"] });
  if (name) f.player.setUsername(name);
  f.player.getSkillManager().setMaxLevels(core.Skill.WOODCUTTING, WOODCUTTING_LEVEL);
  const npc = h.spawn(f, npcId, [x, y, z]);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return { f, npc };
}

/** Plays a talk, through the scenes in it; the head sent with each spoken line, and its words. */
async function heads(f, npc) {
  const seen = [];
  await h.talk(f, npc);
  for (let i = 0, idle = 0; i < MAX_LINES && idle < MAX_IDLE;) {
    const line = h.shown(f);
    if (line?.who === "menu") { await h.choose(f, "Yes."); continue; }
    if (!line || (line.npcId === undefined && line.who !== "PLAYER")) {
      idle++;
      if (line?.text) await h.continueLine(f); // a box with words waits for the player
      else h.tick(f);
      continue;
    }
    idle = 0;
    i++;
    seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}

for (const [name, npc, stage, items, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const met = meet(t, npc, stage, items);
    const seen = await heads(met.f, met.npc);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

// 00f9e47a tick 1353 and ebad4536 tick 5498 have the name on the second row, 5c233a3a tick 1286 and 1cd8a386 tick 8660 on a third.
for (const [name, head] of [["ab", 568], ["wwwwwwwwwwww", 569]]) {
  test(`Gary's thanks to a player with a ${name.length} letter name has head ${head}`, async (t) => {
    const met = meet(t, SUE, 30, [], name);
    const seen = await heads(met.f, met.npc);
    assert.equal(seen.find(([, text]) => text.startsWith("Well said!"))?.[0], head, JSON.stringify(seen));
  });
}

test("a line no public recording shows keeps the default head", async (t) => {
  const met = meet(t, MARCELLUS, 2, []);
  const seen = await heads(met.f, met.npc);
  assert.equal(seen[0][1], "You didn't go near those frogs yet, did you?");
  assert.equal(seen[0][0], DEFAULT_HEAD);
});
