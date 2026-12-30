// Run after `yarn build`: node --test tests/tale-of-the-righteous-chat-heads.test.cjs
//
// The chat heads of Tale of the Righteous, as public rsprox.com recordings on normal worlds show them
// (docs/quests/tale-of-the-righteous/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const RECORDED = require("../plugins/quests/data/tale-of-the-righteous-chatheads.json");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const ANIMATION_PACKET = encodeWidgetSetAnimation(0, 0); // opcode, uid, animation
const SCROLL = 153, SCROLL_CLOSE = (SCROLL << 16) | 16;
const STRENGTH_LEVEL = 16, MINING_LEVEL = 10;
const UNSTABLE_ALTAR = 32508, CELL_SKELETON = 31962;
const PHILEAS = [1543, 3571, 0], PAGIDA = [1554, 10221, 0], LORD = [1486, 3635, 1], SUMMIT = [1277, 3562, 0], CAVE = [1171, 9935, 0];
const ALTAR = [1171, 9928, 0], ALTAR_FRONT = [1172, 9931, 0];
const SKELETON = [1576, 10213, 0], SKELETON_FRONT = [1576, 10212, 0];
const ARCHEIO = [1624, 3808, 0], STREET = [1530, 3570, 0], IN_HOUSE = [1542, 3570, 0];
const HELP = "Do you need help with anything?";

/** [talk, NPC, tile, stage, picks, the heads of its lines in order]. Ticks are 44d8e050b28d435994838b4c3f8d6dbf's unless said. */
const TALKS = [
  // 393-491
  ["the start", "PHILEAS_RIMOR", PHILEAS, 0, [HELP, "Yes."],
    [567, 589, 554, 588, 589, 554, 590, 591, 611, 555, 590, 554, 590, 589, 576, 589, 590, 554, 557, 588, 590, 554, 591, 588]],
  // 4489e72b748545f59b1bfe4957adf49f ticks 2013-2076, without the teleport
  ["Pagida's prison", "PAGIDA", PAGIDA, 1, ["I have a question about King Shayzien VII."],
    [588, 554, 554, 589, 590, 555, 589, 591, 589, 554, 577, 554, 590, 556]],
  // 2cb95ba6b64e4410b2a93b7bb350556b ticks 909-941: asked again, head 556 on the warning.
  ["Pagida's prison again", "PAGIDA", PAGIDA, 2, ["I have a question about King Shayzien VII."],
    [588, 554, 556]],
  // 4489e72b748545f59b1bfe4957adf49f ticks 2322-2399
  ["Phileas hears of the writing", "PHILEAS_RIMOR", PHILEAS, 3, [],
    [567, 554, 591, 589, 554, 589, 573, 588, 611, 589, 554, 569, 555, 617, 555, 590, 610, 591, 588, 588]],
  // 1057-1118
  ["Lord Shayzien's approval", "LORD_SHIRO_SHAYZIEN_4", LORD, 4, [],
    [567, 554, 589, 590, 554, 590, 554, 590, 589, 554, 591, 555, 589, 588, 591, 588]],
  // 1187-1249
  ["Duffy's crevice", "HISTORIAN_DUFFY_2", SUMMIT, 5, [],
    [554, 554, 589, 605, 588, 554, 590, 555, 589, 589, 591, 590, 554, 589, 554, 590, 588]],
  // 1556-1573
  ["Duffy hears of the altar", "HISTORIAN_DUFFY_2", SUMMIT, 11, [], [588, 554, 589, 554, 588, 588]],
  // 1686-1731
  ["Duffy in the cave", "HISTORIAN_DUFFY", CAVE, 12, [], [589, 554, 590, 554, 590, 554, 590, 554, 590, 555, 591, 590]],
  // 1740-1811
  ["Gnosi in the cave", "GNOSI", CAVE, 13, [], [554, 591, 590, 591, 554, 589, 555, 588, 554, 590, 589, 554, 591, 588, 590, 589, 589, 588]],
  // 1934-2015
  ["the report to Lord Shayzien", "LORD_SHIRO_SHAYZIEN_4", LORD, 14, [],
    [567, 554, 588, 554, 590, 589, 589, 554, 590, 554, 588, 554, 591, 589, 588, 588, 589, 591, 555, 588, 589, 588]],
  // 2158-2194
  ["the end", "LORD_SHIRO_SHAYZIEN_4", LORD, 16, [], [567, 554, 589, 554, 554, 589, 554, 589, 591, 554, 590]],
  // 580-588: his ordinary talk, which is on his own page
  ["Archeio's offer", "ARCHEIO", ARCHEIO, 1, ["Yes please!"], [555, 567]],
];

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([[1543, 3571], [1554, 10221], [1486, 3635], [1277, 3562], [1171, 9935], [1576, 10213], [1624, 3808]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, at, attributes = {}) {
  const f = h.actor(t, { stage, at, attributes, done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.STRENGTH, STRENGTH_LEVEL);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, MINING_LEVEL);
  // The heads as the client gets them: read back from the bytes of each widget animation packet.
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.heads = {};
  session.sendClientPacket = (frame, ...rest) => {
    const bytes = Buffer.from(frame);
    if (bytes.length === ANIMATION_PACKET.length && bytes[0] === ANIMATION_PACKET[0]) f.heads[bytes.readInt32BE(1)] = bytes.readInt16BE(5);
    return send(frame, ...rest);
  };
  return f;
}
function meet(t, npcId, [x, y, z], stage) {
  const f = actor(t, stage, [x, y - 1, z]);
  return { f, npc: h.spawn(f, h.core.NpcIdentifiers[npcId], [x, y, z]) };
}

/** Goes on with the talk on screen: the head sent with each spoken line, and its words. */
async function heads(f, picks = [], limit = 90) {
  const seen = [], queue = [...picks];
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text, line.who]);
    f.heads = {}; // each line brings its own
    await h.continueLine(f);
  }
  return seen;
}
/**
 * A player in front of the skeleton in the prison's cell. The cell is shut until the crystals are clean: on live the
 * gates open (varbit 6358 = 4) before the skeleton is reached (44d8e050 t772, then the skeleton at t787).
 */
function cellSkeleton(t) {
  const f = actor(t, 2, SKELETON_FRONT, { "tale-of-the-righteous:prison-solved": 1 });
  h.core.ObjectManager?.register?.(new h.core.GameObject(CELL_SKELETON, new h.core.Location(...SKELETON), 10, 0, null), true);
  return f;
}
const assertHeads = (seen, expected) => assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));

for (const [name, npcId, at, stage, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, npcId, at, stage);
    await h.talk(f, npc);
    assertHeads((await heads(f, picks)).slice(0, expected.length), expected);
  });
}

// 1435-1446
test("the altar's voice and the player's answers have their recorded heads", async (t) => {
  const f = actor(t, 10, ALTAR_FRONT);
  await h.clickObject(f, UNSTABLE_ALTAR, ALTAR);
  assertHeads(await heads(f), [571, 554, 554, 589]);
});

// 795
test("the thought at the skeleton has its recorded head", async (t) => {
  const f = cellSkeleton(t);
  await h.clickObject(f, CELL_SKELETON, SKELETON);
  assertHeads(await heads(f), [588]);
});

// Inferred: no public recording shows this talk. Its own two lines keep the default head.
test("a recorded line repeated in an unrecorded talk has its recorded head there too", async (t) => {
  const { f, npc } = meet(t, "PHILEAS_RIMOR", PHILEAS, 4);
  await h.talk(f, npc);
  assertHeads(await heads(f), [567, 554, DEFAULT_HEAD, DEFAULT_HEAD]);
});

test("the heads stay on the quest's page: \"Hello.\" to another NPC keeps the head it has on main", async (t) => {
  const { f, npc } = meet(t, "SANI", PHILEAS, 1);
  await h.talk(f, npc);
  assert.deepEqual((await heads(f, [], 1))[0].slice(0, 2), [588, "Hello."]);
});

/** The recorded lines the talks above leave out: their heads as recorded, not as the data file has them. */
const OTHER_LINES = [
  ["player", "Yes please.", 588],
  ["player", "Err, this doesn't look good. I'd better tell Lord Shayzien.", 589],
  ["Pagida", "Very well, prepare yourself.", 588],
  ["Lord Shiro Shayzien", "Need anything else citizen?", 554],
];

test("each of the 165 recorded lines reaches the client with its head, whichever page its talk is on", async (t) => {
  const lines = [];
  const play = async (f, picks) => lines.push(...await heads(f, picks));
  for (const [, npcId, at, stage, picks] of TALKS) {
    const { f, npc } = meet(t, npcId, at, stage);
    await h.talk(f, npc);
    await play(f, npcId === "PAGIDA" ? [...picks, "Yes please."] : picks);
    // The completion scroll: the talk may stop for it and go on once it is closed.
    if (f.player.getInterfaceId() !== SCROLL) continue;
    await h.dispatch(f, { type: "widget_action", widgetId: SCROLL_CLOSE, groupId: SCROLL, childId: SCROLL_CLOSE & 0xffff, buttonNum: 1 });
    await play(f);
  }
  const altar = actor(t, 10, ALTAR_FRONT);
  await h.clickObject(altar, UNSTABLE_ALTAR, ALTAR);
  await play(altar);
  const cell = cellSkeleton(t);
  await h.clickObject(cell, CELL_SKELETON, SKELETON);
  await play(cell);
  const house = actor(t, 15, STREET);
  h.ticks(house, 3);
  house.player.moveTo(new h.core.Location(...IN_HOUSE));
  h.ticks(house, 2);
  await play(house);

  const recorded = Object.entries(RECORDED).flatMap(([who, texts]) => Object.entries(texts).map(([text, head]) => [who, text, head]));
  assert.equal(recorded.length, 165);
  for (const [who, text, head] of [...recorded, ...OTHER_LINES]) {
    const sent = lines.filter(([, words, speaker]) => words === text && speaker === (who === "player" ? "PLAYER" : who)).map(([id]) => id);
    assert.deepEqual([...new Set(sent)], [head], `${who}: ${text}`);
  }
});
