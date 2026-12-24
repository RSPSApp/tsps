// Run after `yarn build`: node --test tests/queen-of-thieves-chat-heads.test.cjs
//
// The chat heads of The Queen of Thieves, as five public rsprox.com recordings on normal worlds show them
// (docs/quests/the-queen-of-thieves/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const THIEVING_LEVEL = 20;
const TOMAS = [1798, 3781, 0], CITIZEN = [1804, 3742, 0], ROBERT = [1794, 3758, 0], DEVAN = [1766, 10147, 0], QUEEN = [1764, 10158, 0];
// The map's own spawns: Tomas and the Queen stand there as their varbit parents.
const TOMAS_SPAWN = 7926, QUEEN_SPAWN = 7929;

/** [talk, stage, items, picks, the heads of its lines in order]. Ticks are 217b60fcdf4c450c8b336b8448cf4714's unless said. */
const TALKS = [
  // 427e2a86dee6450c859eca6217a36def ticks 3655-3738
  ["the start", TOMAS_SPAWN, TOMAS, 0, [], ["I'm looking for a quest.", "What are you investigating?", "Yes."],
    [567, 588, 567, 590, 554, 590, 554, 590, 554, 591, 590, 568, 590, 567, 591, 589, 590, 554, 588, 610, 590, 554, 567, 591]],
  // 379-397
  ["a poor looking woman", "POOR_LOOKING_WOMAN_3", CITIZEN, 1, [], [], [555, 615, 593, 614, 594, 567]],
  // 430-476
  ["Robert's stew", "ROBERT_OREILLY", ROBERT, 2, ["STEW"], ["Okay."], [555, 592, 554, 612, 567, 588, 567, 588, 567, 590, 567]],
  // 543-623
  ["Devan's task", "DEVAN_RUTTER", DEVAN, 4, [], ["Nope, sounds good to me."],
    [555, 615, 588, 605, 589, 554, 590, 588, 554, 614, 589, 589, 591, 554, 588, 554, 588, 554, 614, 554, 567, 590, 567]],
  // 785
  ["back to Devan", "DEVAN_RUTTER", DEVAN, 6, [], [], [594]],
  // 804-929
  ["the Queen", QUEEN_SPAWN, QUEEN, 7, [], [],
    [589, 588, 590, 589, 588, 605, 591, 588, 614, 591, 554, 590, 590, 555, 590, 554, 591, 555, 591, 590, 591, 588, 591, 554, 589, 590, 591, 589,
      591, 590, 614]],
  // 427e2a86dee6450c859eca6217a36def ticks 4600-4638
  ["the letter", TOMAS_SPAWN, TOMAS, 9, ["LETTER_7"], ["Let's talk about my quest.", "Great! So can I have a reward?"],
    [567, 588, 588, 554, 590, 591, 567, 569, 610, 588]],
  // 1274-1297
  ["the reward", QUEEN_SPAWN, QUEEN, 10, [], [], [589, 588, 588, 555, 588, 590, 590]],
];

before(async () => {
  h.key = "the_queen_of_thieves";
  await h.setup([[1798, 3780], [1765, 10149], [1813, 3745]], { definitions: true });
});
after(h.teardown);

function meet(t, npcId, [x, y, z], stage, items) {
  const { core } = h;
  const f = h.actor(t, { stage, items: items.map((name) => core.ItemIdentifiers[name]), at: [x, y - 1, z], done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(core.Skill.THIEVING, THIEVING_LEVEL);
  const npc = h.spawn(f, typeof npcId === "string" ? core.NpcIdentifiers[npcId] : npcId, [x, y, z]);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return { f, npc };
}

/** Plays a talk; the head sent with each spoken line, and its words. */
async function heads(f, npc, picks = []) {
  const seen = [];
  await h.talk(f, npc);
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}

for (const [name, npcId, at, stage, items, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, npcId, at, stage, items);
    const seen = await heads(f, npc, [...picks]);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

// Inferred: no public recording shows the stew brought later. Its two own lines keep the default head.
test("a recorded line repeated in an unrecorded talk has its recorded head there too", async (t) => {
  const { f, npc } = meet(t, "ROBERT_OREILLY", ROBERT, 3, ["STEW"]);
  const seen = await heads(f, npc, ["Okay."]);
  assert.deepEqual(seen.map(([head]) => head), [DEFAULT_HEAD, DEFAULT_HEAD, 588, 567, 590, 567], JSON.stringify(seen));
});

test("a line no public recording shows keeps the default head", async (t) => {
  const { f, npc } = meet(t, "DEVAN_RUTTER", DEVAN, 5, []);
  const seen = await heads(f, npc);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], DEFAULT_HEAD);
});

test("the heads stay on the quest's page: \"Hello.\" to another NPC keeps the head it has on main", async (t) => {
  const { f, npc } = meet(t, "SANI", TOMAS, 1, []);
  const seen = await heads(f, npc);
  assert.deepEqual(seen[0], [588, "Hello."]);
});
