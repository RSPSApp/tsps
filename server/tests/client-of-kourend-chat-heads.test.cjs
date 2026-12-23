// Run after `yarn build`: node --test tests/client-of-kourend-chat-heads.test.cjs
//
// The chat heads of Client of Kourend, as seven public rsprox.com recordings on normal worlds show them
// (docs/quests/client-of-kourend/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
/** WIDGET_SET_ANIMATION (ServerPackets.ts): the component, then the animation. */
const SET_ANIMATION = 114;
const VEOS = [1825, 3691, 0];
const ALTAR = [1712, 3884, 0];
// The saved cities asked about: all but Arceuus (1 << 1).
const OTHER_CITIES = { "quest.client_of_kourend.houses": 0b11101 };
const CLIENT = "Let's talk about your client...";

/** [talk, NPC, its tile, stage, items, attributes, picks, the heads of its lines in order]. Ticks are 5c8ae8c829da478b939bae20312d2231's. */
const TALKS = [
  // 320-393
  ["the start", "VEOS_7", VEOS, 0, [], {}, ["Have you got any quests for me?", "Yes."],
    [554, 554, 592, 594, 594, 592, 554, 588, 594, 556, 554, 593, 555, 590, 589, 554, 590, 555, 592]],
  // 437-492
  ["Leenz", "LEENZ", [1806, 3723, 0], 1, ["ENCHANTED_SCROLL", "ENCHANTED_QUILL"], {},
    ["Can I ask you about Port Piscarilius?", "What is it that Port Piscarilius provides for Kourend?", "What is there to do in Port Piscarilius?"],
    [568, 554, 568, 555, 570, 568, 569, 554, 570, 567, 616, 596, 568]],
  // 618-661
  ["Horace", "HORACE", [1772, 3591, 0], 1, ["ENCHANTED_SCROLL", "ENCHANTED_QUILL"], {},
    ["Can I ask you about Hosidius?", "What is it that Hosidius provides for Great Kourend?", "What is there to do in Hosidius?"],
    [555, 554, 569, 554, 570, 570, 554, 569, 567, 568]],
  // 837-880
  ["Jennifer", "JENNIFER", [1520, 3592, 0], 1, ["ENCHANTED_SCROLL", "ENCHANTED_QUILL"], {},
    ["Can I ask you about Shayzien?", "What is it that Shayzien provides for Great Kourend?", "What is there to do in Shayzien?"],
    [567, 554, 569, 554, 570, 570, 554, 569, 567, 567]],
  // 1045-1092
  ["Munty", "MUNTY", [1549, 3751, 0], 1, ["ENCHANTED_SCROLL", "ENCHANTED_QUILL"], {},
    ["Can I ask you about Lovakengj?", "What is it that Lovakengj provides for Great Kourend?", "What is there to do in Lovakenj?"],
    [554, 554, 568, 554, 570, 590, 554, 589, 569, 568, 567, 567]],
  // 1228-1326, the fifth city
  ["Regath", "REGATH", [1720, 3723, 0], 1, ["ENCHANTED_SCROLL", "ENCHANTED_QUILL"], OTHER_CITIES,
    ["Can I ask you about Arceuus?", "So what exactly is it the people Arceuus bring to Great Kourend?", "What is there to do in Arceuus?"],
    [555, 554, 593, 592, 554, 569, 555, 593, 555, 595, 593, 554, 595, 593, 592, 596, 593, 595, 567, 595]],
  // 1449-1519
  ["back to Veos", "VEOS_7", VEOS, 2, ["ENCHANTED_SCROLL", "ENCHANTED_QUILL"], {}, [CLIENT],
    [554, 554, 588, 597, 593, 592, 616, 594, 592, 592, 616, 594, 555, 554, 592, 567, 594, 554, 592, 588]],
  // 2074-2121; "Veos' Client" speaks from Veos's place
  ["Veos possessed", "VEOS_7", VEOS, 4, [], {}, [CLIENT],
    [554, 554, 615, 554, 614, 555, 596, 597, 592, 596, 592, 614, 593, 592, 614, 593, 594]],
];

before(async () => {
  h.key = "client_of_kourend";
  await h.setup([ALTAR, ...TALKS.map(([, , tile]) => tile)].map(([x, y]) => [x, y]), { definitions: true });
});
after(h.teardown);

function actor(t, { at, stage, items = [], done = ["x_marks_the_spot"], attributes = {} }) {
  const f = h.actor(t, { stage, items: items.map((name) => h.core.ItemIdentifiers[name]), at, done, attributes });
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.heads = {};
  session.sendClientPacket = (frame) => {
    if (frame[0] === SET_ANIMATION) f.heads[frame.readInt32BE(1)] = frame.readUInt16BE(5);
    return send(frame);
  };
  return f;
}

/** Plays a talk; the head sent with each spoken line, and its words. */
async function heads(f, start, picks = []) {
  const seen = [];
  const left = [...picks];
  await start();
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      const next = left.findIndex((pick) => line.text.split("|").includes(pick));
      if (next < 0) break;
      await h.choose(f, left.splice(next, 1)[0]);
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}

function meet(t, name, [x, y, z], options) {
  const f = actor(t, { ...options, at: [x, y - 1, z] });
  return { f, npc: h.spawn(f, h.core.NpcIdentifiers[name], [x, y, z]) };
}

for (const [name, npcName, at, stage, items, attributes, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, npcName, at, { stage, items, attributes });
    const seen = await heads(f, () => h.talk(f, npc), picks);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

// The heads of 362027ef58c84ec5be3910eb33fc1a60 ticks 696 to 704, on the line that keeps the player there too: live's player sails to
// Port Piscarilius from Port Sarim, ours is in Port Piscarilius already.
for (const [stage, items] of [[0, []], [1, ["ENCHANTED_SCROLL"]], [2, []], [3, ["MYSTERIOUS_ORB"]], [4, []]]) {
  test(`Veos's offer of a trip at stage ${stage}: the question, his answer and "As you wish." have their recorded heads`, async (t) => {
    const { f, npc } = meet(t, "VEOS_7", VEOS, { stage, items });
    const seen = await heads(f, () => h.talk(f, npc), ["Can you take me somewhere?", "Stay where you are."]);
    assert.deepEqual(seen.slice(1), [
      [554, "Can you take me somewhere?"], [554, "Where would you like to go?"],
      [DEFAULT_HEAD, "Actually I'd like to stay here."], [567, "As you wish."],
    ]);
  });
}

// a6d139491b9347aba9bc1bfa4d65f92c tick 375, after the arrival talk
for (const [name, stage, picks] of [
  ["after the talk about Kourend", 1, ["Could you tell me more about Kourend?", "Goodbye."]],
  ["from the first menu", 3, ["More...", "Goodbye."]],
]) {
  test(`the player's "Goodbye." ${name} has its recorded head`, async (t) => {
    const { f, npc } = meet(t, "VEOS_7", VEOS, { stage, items: stage === 3 ? ["MYSTERIOUS_ORB"] : ["ENCHANTED_SCROLL"] });
    const seen = await heads(f, () => h.talk(f, npc), picks);
    assert.deepEqual(seen.at(-1), [588, "Goodbye."], JSON.stringify(seen));
  });
}

// 68af9cfd89fc42c7ba5ec91a8eedd215 tick 5272
test("the orb shattered: the player's line has its recorded head", async (t) => {
  const f = actor(t, { at: ALTAR, stage: 3, items: ["MYSTERIOUS_ORB"] });
  const { ItemIdentifiers, CacheDefinitions } = h.core;
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === ItemIdentifiers.MYSTERIOUS_ORB);
  const seen = await heads(f, async () => {
    await h.dispatch(f, { type: "inventory_action", widgetId: CacheDefinitions.getComponentId("inventory:items"), itemId: ItemIdentifiers.MYSTERIOUS_ORB, slot, option: "Activate", optionIndex: 2 });
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  });
  assert.deepEqual(seen, [[615, "I really wish I would be warned about these things earlier..."]]);
});

test("a line no public recording shows keeps the default head", async (t) => {
  const { f, npc } = meet(t, "HORACE", [1772, 3591, 0], { stage: 1 });
  const seen = await heads(f, () => h.talk(f, npc), ["Who are you?"]);
  const answer = seen.find(([, text]) => text.startsWith("Hello my friend, my name is Horace!"));
  assert.equal(answer?.[0], DEFAULT_HEAD, JSON.stringify(seen));
});

test("the heads stay on the quest's page: Regath's own greeting before the quest keeps the head it has on main", async (t) => {
  const { f, npc } = meet(t, "REGATH", [1720, 3723, 0], { stage: 0 });
  const seen = await heads(f, () => h.talk(f, npc));
  assert.equal(seen[0]?.[1], "What do you require, traveller? I deal in many things.");
  assert.equal(seen[0][0], DEFAULT_HEAD, JSON.stringify(seen));
});
