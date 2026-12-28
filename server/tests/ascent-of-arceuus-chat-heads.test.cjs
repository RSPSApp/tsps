// Run after `yarn build`: node --test tests/ascent-of-arceuus-chat-heads.test.cjs
//
// The chat heads of The Ascent of Arceuus, as six public rsprox.com recordings on normal worlds show them
// (docs/quests/the-ascent-of-arceuus/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const HEADS = require("../plugins/quests/data/ascent-of-arceuus-chatheads.json");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589, PLAYER_DEFAULT_HEAD = 588; // main's, for an NPC and the player
const HUNTER_LEVEL = 12;
const MORI = [1699, 3742, 0], ANDREWS = [1621, 3673, 1], MAGE = [1597, 3818, 0], ASTEROS = [1579, 3818, 1], TASAKAAL = [1311, 10210, 0],
  TROBIN = [1577, 3820, 1];

/** [talk, NPC, tile, stage, picks, the heads of its lines in order]: c8df92f4cf4b4463ae64a527ce666da5, at the ticks above each. */
const TALKS = [
  // 383-442
  ["the start", "MORI", MORI, 0, ["What can I do to help?", "We should let someone know about this.", "Yes."],
    [571, 610, 554, 610, 589, 610, 612, 610, 554, 613, 588, 611, 588, 612, 588]],
  // 486-518
  ["Councillor Andrews", "COUNCILLOR_ANDREWS_2", ANDREWS, 1, ["There's been a death in Arceuus."], [567, 567, 588, 576, 589, 577, 554, 589, 588]],
  // 611-639
  ["back to Mori", "MORI", MORI, 2, ["What should we do now?"], [588, 610, 588, 611, 554, 613, 554, 610]],
  // 718-731
  ["the Tower Mage", "TOWER_MAGE", MAGE, 3, [], [588, 589, 588, 556]],
  // 873-982
  ["Asteros", "ASTEROS_ARCEUUS", ASTEROS, 5, [],
    [589, 554, 590, 589, 589, 590, 590, 611, 573, 610, 610, 612, 610, 591, 612, 591, 554, 591, 589, 554, 590, 589, 554, 590, 591, 554, 591, 588, 589]],
  // 1126-1299
  ["the Tasakaal", "KAAL_XIL_DAR", TASAKAAL, 7, [],
    [8286, 8286, 8286, 589, 8286, 8286, 8286, 554, 8286, 8286, 8286, 8286, 8286, 554, 8286, 8286, 8286, 554, 8286, 8286, 8286, 8286, 575, 8286,
      8286, 557, 8286, 8286, 8286, 589, 589, 8286, 589, 8286, 588, 8286, 8286, 8286, 8286, 554, 8286, 8286, 8286, 554, 8286, 8286, 8286, 588,
      8286, 8286, 8286, 8286, 575]],
  // 1580-1639
  ["the Tasakaal again", "KAAL_KET_JOR", TASAKAAL, 11, [],
    [8286, 588, 8286, 8286, 8286, 8286, 8286, 554, 8286, 8286, 8286, 554, 8286, 8286, 8286, 8286, 589, 8286, 8286, 8286]],
];
/** Lord Trobin, 1863-1920: every line to the scroll. */
const TROBIN_HEADS = [554, 8202, 554, 8202, 8202, 591, 8202, 589, 8202, 8202, 590, 8202, 589, 8202, 8202, 8202];

before(async () => {
  h.key = "the_ascent_of_arceuus";
  await h.setup([MORI, ANDREWS, MAGE, TASAKAAL], { definitions: true });
});
after(h.teardown);

function meet(t, name, [x, y, z], stage) {
  const { core } = h;
  const f = h.actor(t, { stage, at: [x, y - 1, z], done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(core.Skill.HUNTER, HUNTER_LEVEL);
  const npc = h.spawn(f, core.NpcIdentifiers[name], [x, y, z]);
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

for (const [name, npcName, at, stage, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, npcName, at, stage);
    const seen = await heads(f, npc, [...picks]);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

test("Lord Trobin: every line to the scroll has its recorded head", async (t) => {
  const { f, npc } = meet(t, "LORD_TROBIN_ARCEUUS_2", TROBIN, 13);
  const seen = await heads(f, npc);
  assert.deepEqual(seen.slice(0, TROBIN_HEADS.length).map(([head]) => head), TROBIN_HEADS, JSON.stringify(seen));
});

// rsprox 243/970867 tick 8792.
test("Lord Trobin's greeting after the quest has its recorded head", async (t) => {
  const { f, npc } = meet(t, "LORD_TROBIN_ARCEUUS_2", TROBIN, 14);
  await h.talk(f, npc);
  assert.deepEqual([h.shown(f).text, f.heads[NPC_HEAD]], ["Good day friend.", 8202]);
});

// c8df92f4 tick 1786.
test("the player's line over the smashed device has its recorded head", async (t) => {
  const f = h.actor(t, { stage: 12, at: [1577, 3819, 1], done: ["client_of_kourend"] });
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  const sent = [];
  sender.sendInterfaceAnimation = (uid, animation) => { sent.push([uid, animation]); return animate(uid, animation); };
  h.QuestRuntime.startTranscript(h.PM.createApi("AscentHeads"), f.player, h.core.NpcIdentifiers.KAAL_XIL_DAR, "The Ascent of Arceuus", "the-tasakaal-smashing-the-device");
  for (let i = 0; i < 5 && !h.shown(f)?.text.startsWith("There. That's the device destroyed."); i++) await h.continueLine(f);
  assert.deepEqual(sent.at(-1), [PLAYER_HEAD, 590]);
});

test("every recorded line is one of the quest's page, so none is lost to a changed word", () => {
  const page = require("../data/definitions/npc-dialogues.json")["The Ascent of Arceuus"];
  const spoken = new Set();
  (function walk(node) {
    if (!node || typeof node !== "object") return;
    if (typeof node.player === "string") spoken.add(`player|${node.player.toLowerCase()}`);
    if (node.type === "line") spoken.add(`${node.speaker}|${node.text.toLowerCase()}`);
    Object.values(node).forEach(walk);
  })(page);
  const lines = Object.entries(HEADS).flatMap(([speaker, words]) => Object.keys(words).map((text) => `${speaker}|${text.toLowerCase()}`));
  assert.equal(lines.length, 158);
  assert.deepEqual(lines.filter((line) => !spoken.has(line)), []);
});

// 9405d6837b8244138374f753124a1f84 ticks 11860 and 12110 have the line in A Kingdom Divided; its head here is inferred.
test("Kaal-Mej-San's \"The human returns.\" has its recorded head in both talks that remind the player of the task", async (t) => {
  for (const stage of [8, 12]) {
    const { f, npc } = meet(t, "KAAL_KET_JOR", TASAKAAL, stage);
    await h.talk(f, npc);
    assert.deepEqual([h.shown(f).who, h.shown(f).text, f.heads[NPC_HEAD]], ["Kaal-Mej-San", "The human returns.", 8286]);
  }
});

// "Not yet." and "Please hurry...." are in no public recording; the two lines before them are recorded in another talk.
test("a line no public recording shows keeps its head, and a recorded one has its own in any talk", async (t) => {
  const { f, npc } = meet(t, "MORI", MORI, 1);
  const seen = await heads(f, npc);
  assert.deepEqual(seen.map(([head]) => head), [588, 610, PLAYER_DEFAULT_HEAD, DEFAULT_HEAD], JSON.stringify(seen));
});
