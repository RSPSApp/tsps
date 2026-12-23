// Run after `yarn build`: node --test tests/murder-mystery-chat-heads.test.cjs
//
// The chat heads of Murder Mystery, as six public rsprox.com recordings on normal worlds show them
// (docs/quests/murder-mystery/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const [NOT_STARTED, STARTED] = [0, 1];
const SUSPECT = { ANNA: 1, CAROL: 3, DAVID: 4, FRANK: 6 };
const NAMED = 1, PROOF = 3; // the poison: the buyers named, the murderer's place seen
const THREAD_AND_PRINTS = 6;
// The map's own spawns: the family and the inside guard stand there as nameless multis.
const GUARD = 4218, HOUSE_GUARD = 6194, GOSSIP = 4219, SALESMAN = 4227, CAROL = 6197, DAVID = 6198, FRANK = 6200, ELIZABETH = 6199;
const HOUSE = [2739, 3577, 0];
const WHY_POISON = "Why'd you buy poison the other day?";
const HAND_IN = [567, 567, 567, 589, 588, 568, 590, 588, 589, 589, 570, 591, 590, 567];

/** [talk, NPC, tile, what the player has done, picks, the heads of its spoken lines in order]. */
const TALKS = [
  // e044cb3f3e144241b5dc8ff3fa9357ec t113-134
  ["the start", GUARD, [2741, 3563, 0], { stage: NOT_STARTED }, ["Yes."], [588, 612, 610, 567, 567, 588, 590]],
  // t349-367
  ["Gossip", GOSSIP, [2742, 3557, 0], {}, ["Who do you think was responsible?"], [588, 588, 588, 590, 590]],
  // t449-477
  ["the poison salesman", SALESMAN, [2692, 3497, 0], {}, ["Who did you sell Poison to at the house?"], [588, 590, 588, 569, 568, 568, 575]],
  // t672-690
  ["Carol", CAROL, [2734, 3581, 1], { poison: NAMED }, [WHY_POISON], [588, 588, 588, 576, 615]],
  // f66c144a0f3241cda358df1275ca87e3 t1990-2013
  ["David", DAVID, [2739, 3581, 0], { poison: NAMED }, [WHY_POISON], [588, 589, 588, 616, 577]],
  // 405e745e2a6c492fba6f587a09b55965 t612-635
  ["Frank", FRANK, [2742, 3577, 0], { poison: NAMED }, [WHY_POISON], [588, 588, 611, 588, 590, 590]],
  // e044cb3f3e144241b5dc8ff3fa9357ec t737-797
  ["the hand-in, Carol", HOUSE_GUARD, HOUSE, { murderer: SUSPECT.CAROL, thread: "CRIMINALS_THREAD" }, ["I know who did it!"], HAND_IN],
  // f66c144a0f3241cda358df1275ca87e3 t2071-2156
  ["the hand-in, David", HOUSE_GUARD, HOUSE, { murderer: SUSPECT.DAVID, thread: "CRIMINALS_THREAD_2" }, ["I know who did it!"], HAND_IN],
  // 405e745e2a6c492fba6f587a09b55965 t672-740
  ["the hand-in, Frank", HOUSE_GUARD, HOUSE, { murderer: SUSPECT.FRANK, thread: "CRIMINALS_THREAD_3" }, ["I know who did it!"], HAND_IN],
  // Inferred: no public recording has Anna, Bob or Elizabeth the murderer.
  ["the hand-in, Anna (inferred)", HOUSE_GUARD, HOUSE, { murderer: SUSPECT.ANNA, thread: "CRIMINALS_THREAD_2" }, ["I know who did it!"], HAND_IN],
];

before(async () => {
  h.key = "murder_mystery";
  await h.setup([[2740, 3570], [2697, 3496]], { definitions: true });
});
after(h.teardown);

function meet(t, npcId, [x, y, z], { stage = STARTED, murderer = SUSPECT.FRANK, poison = 0, thread } = {}) {
  const f = h.actor(t, {
    stage, at: [x, y - 1, z], done: [],
    items: thread ? [thread, "KILLERS_PRINT"].map((name) => h.core.ItemIdentifiers[name]) : [],
    attributes: {
      "quest.murder_mystery.murderer": murderer,
      "quest.murder_mystery.evidence": thread ? THREAD_AND_PRINTS : 0,
      "quest.murder_mystery.poison": thread ? PROOF : poison,
    },
  });
  const npc = h.spawn(f, npcId, [x, y, z]);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return { f, npc };
}

/** Plays a talk: the head sent with each spoken line, and its words. */
async function heads({ f, npc }, picks = []) {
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

for (const [name, npcId, at, done, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const seen = await heads(meet(t, npcId, at, done), [...picks]);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

test("a recorded line has its head in a talk none of the recordings shows; that talk's own lines keep the default", async (t) => {
  const seen = await heads(meet(t, ELIZABETH, [2746, 3581, 1]), ["Who do you think was responsible?"]);
  assert.deepEqual(seen.slice(0, 1), [[588, "I'm here to help the guards with their investigation."]]);
  assert.deepEqual(seen.filter(([, text]) => text === "Who do you think was responsible?"), [[588, "Who do you think was responsible?"]]);
  const hers = seen.filter(([, text]) => !["I'm here to help the guards with their investigation.", "Who do you think was responsible?"].includes(text));
  assert.ok(hers.length > 0 && hers.every(([head]) => head === DEFAULT_HEAD), JSON.stringify(seen));
});

test("the heads stay on the quest's page", (t) => {
  const { f, npc } = meet(t, GUARD, [2741, 3563, 0]);
  const head = (page) => {
    const line = { player: f.player, npc, npcId: GUARD, step: { type: "line", speaker: "Guard", text: "Thanks a lot!" }, text: "Thanks a lot!", playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.deepEqual([head("Murder Mystery"), head("Guard")], [567, undefined]);
});
