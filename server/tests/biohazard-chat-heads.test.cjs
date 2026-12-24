// Run after `yarn build`: node --test tests/biohazard-chat-heads.test.cjs
//
// The chat heads of Biohazard, as eight public rsprox.com and two rsprox.net recordings on normal worlds show them
// (docs/quests/biohazard/README.md, "Chat heads"). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HEADS = require("../plugins/quests/data/biohazard-chatheads.json");
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const [ELENA, JERICO, OMART, KILRON, LATHAS] = [4257, 1145, 9002, 9001, 9005];
const [CHEMIST, DA_VINCI, DA_VINCI_2, CHANCY, CHANCY_2, HOPS, HOPS_2, GUIDOR, JULIE, GUARD] = [1146, 1103, 1104, 1105, 1106, 1107, 1108, 1110, 1109, 1147];
const VIALS = ["ETHENEA", "LIQUID_HONEY", "SULPHURIC_BROLINE"];
const HONEY = "You give him the vial of liquid honey...";
const EAST = [2559, 3267, 0], WEST = [2556, 3267, 0];

const beside = ([x, y, z]) => [x, y - 1, z];
const talkTo = (npcId, at) => ({ at, start: (f) => h.talk(f, h.spawn(f, npcId, beside(at))) });
const open = (id, at, object) => ({ at, start: (f) => h.clickObject(f, id, object) });
const cupboard = { at: [2611, 3325, 0], start: async (f) => { await h.clickObject(f, 2056, [2611, 3326, 0]); h.ticks(f, 3); await h.clickObject(f, 2057, [2611, 3326, 0]); } };
const carrying = (role, vial) => ({ "biohazard:given-vials": `${role}:${h.core.ItemIdentifiers[vial]}` });

/** [talk, how it starts, stage, picks, the heads of its spoken lines in order, { items, worn, attributes }]. Ticks: 3dbbd0ed unless named. */
const TALKS = [
  // t271-300
  ["Elena, the start", talkTo(ELENA, [2592, 3338, 0]), 0, ["Yes."],
    [567, 567, 611, 554, 590, 556, 588, 590, 554, 590]],
  // t379-401
  ["Jerico", talkTo(JERICO, [2614, 3325, 0]), 1, [],
    [567, 589, 588, 589, 590, 593, 588]],
  // t416
  ["the bird feed", cupboard, 2, [],
    [588]],
  // 74938f9aaa0948ed964b0af3a92708aa t18970-18990
  ["Omart asks for a distraction", talkTo(OMART, EAST), 2, [],
    [588, 590, 567, 612, 554, 591, 554, 589]],
  // t530-560
  ["Omart's ladder, and Kilron's welcome", talkTo(OMART, EAST), 4, ["Okay, lets do it."],
    [568, 588, 589, 555, 589], { worn: { HEAD_SLOT: "GAS_MASK" } }],
  ["Omart, once the player has been over", talkTo(OMART, EAST), 5, ["Okay, let's do it."],
    [589, 589, 588], { worn: { HEAD_SLOT: "GAS_MASK" } }],
  ["Kilron's ladder", talkTo(KILRON, WEST), 7, ["Yes I do."],
    [567, 554, 588, 592], { worn: { HEAD_SLOT: "GAS_MASK" } }],
  ["the stew", open(37327, [2543, 3331, 0], [2543, 3332, 0]), 5, [],
    [589], { items: ["ROTTEN_APPLE"] }],
  // t731-738
  ["the mourner at the headquarters' door", open(2036, [2551, 3320, 0], [2551, 3320, 0]), 6, [],
    [589, 555, 588], { worn: { BODY_SLOT: "MEDICAL_GOWN" }, head: 9009 }],
  ["Elena and the distillator", talkTo(ELENA, [2592, 3338, 0]), 7, [],
    [554, 567, 567, 576, 554, 591, 591, 591, 554, 590, 588], { items: ["DISTILLATOR"] }],
  ["the chemist", talkTo(CHEMIST, [2933, 3210, 0]), 10, ["Your quest."],
    [589, 588, 589, 555, 589, 590, 555, 591, 576, 591, 590, 568]],
  ["Chancy in Rimmington", talkTo(CHANCY, [2929, 3221, 0]), 12, [HONEY],
    [588, 572, 588, 592, 568], { items: VIALS }],
  ["Da Vinci in Rimmington", talkTo(DA_VINCI, [2929, 3221, 0]), 12, [HONEY],
    [588, 555, 589, 592, 589], { items: VIALS }],
  ["Hops in Rimmington", talkTo(HOPS, [2929, 3221, 0]), 12, [HONEY],
    [588, 562, 588, 592, 588, 568], { items: VIALS }],
  ["the guard at Varrock's gate", open(2050, [3263, 3405, 0], [3264, 3405, 0]), 12, [],
    [590, 588]],
  ["Chancy in Varrock", talkTo(CHANCY_2, [3270, 3389, 0]), 12, [],
    [567, 567, 611, 588], { attributes: () => carrying("chancy", "LIQUID_HONEY") }],
  ["Da Vinci in Varrock", talkTo(DA_VINCI_2, [3270, 3389, 0]), 12, [],
    [568, 567, 567, 567], { attributes: () => carrying("da-vinci", "ETHENEA") }],
  ["Hops in Varrock", talkTo(HOPS_2, [3270, 3389, 0]), 12, [],
    [567, 588, 554, 571, 588, 588], { attributes: () => carrying("hops", "SULPHURIC_BROLINE") }],
  // d9ad5cd6336d405b9846d3c12ce75460 t6100-6119, 2a5cc9796b6a4f60bf2b342fa6e7fe89 t1136-1145
  ["Asyff, before the gown", talkTo(2887, [3270, 3389, 0]), 12, [],
    [568, 575, 568, 556]],
  ["Guidor", talkTo(GUIDOR, [3284, 3381, 0]), 12, ["I've come to ask your assistance in stopping a plague."],
    [589, 616, 588, 588, 588, 571, 589, 554, 589, 567, 567, 589, 567, 567, 576, 589, 576, 554, 577, 576], { items: [...VIALS, "PLAGUE_SAMPLE", "TOUCH_PAPER"], worn: { BODY_SLOT: "PRIEST_GOWN", LEG_SLOT: "PRIEST_GOWN_3" } }],
  ["Elena hears there is no plague", talkTo(ELENA, [2592, 3338, 0]), 14, [],
    [567, 575, 575, 576, 571, 589, 589, 554, 591, 588, 588]],
  // rsprox.net 3218 t3784
  ["Varrock's guard, the quest done", talkTo(GUARD, [3263, 3406, 0]), 16, [],
    [589]],
  // rsprox.net 3218 t6621
  ["Hops in Varrock, the quest done", talkTo(HOPS_2, [3270, 3389, 0]), 16, [],
    [600]],
  ["Julie at the bedroom door", open(2032, [3281, 3382, 0], [3282, 3382, 0]), 12, [],
    [611, 554, 610, 554]],
  // rsprox.net 3220 t180-188
  ["Julie at the bedroom door, the quest done", open(2032, [3281, 3382, 0], [3282, 3382, 0]), 16, [],
    [611, 554, 610, 554]],
  // rsprox.net 3220 t78-80
  ["Julie, the quest done", talkTo(JULIE, [3281, 3383, 0]), 16, [],
    [588, 611, 610]],
  ["King Lathas", talkTo(LATHAS, [2578, 3293, 1]), 15, ["I don't think so."],
    [554, 615, 588, 575, 588, 589, 554, 611, 575, 613, 613, 613, 612, 554, 611, 613, 613, 554, 590, 554, 567, 591, 590, 591, 554, 588, 589]],
];

before(async () => {
  h.key = "biohazard";
  await h.setup([[2592, 3337], [2614, 3324], [2559, 3267], [2550, 3322], [2933, 3211], [3264, 3405], [3270, 3389], [3283, 3381], [2578, 3293]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, at, { items = [], worn = {}, attributes = {} } = {}) {
  const { ItemIdentifiers: I, Equipment, Item } = h.core;
  const f = h.actor(t, { stage, at, items: items.map((name) => I[name]), done: ["plague_city"], attributes: typeof attributes === "function" ? attributes() : attributes });
  for (const [slot, name] of Object.entries(worn)) f.player.getEquipment().setItem(Equipment[slot], new Item(I[name], 1));
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Plays the open talk to its end: the head sent with each spoken line, its speaker and its words. */
async function heads(f, picks) {
  const seen = [];
  for (let i = 0; i < 80; i++) {
    for (let wait = 0; wait < 10 && !h.shown(f); wait++) {
      if (f.player.getInterfaceId() > 0) await f.connection.dispatch([{ type: "interface_close" }]); // the quest scroll
      h.tick(f);
    }
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    const player = line.who === "PLAYER";
    if (player || line.npcId !== undefined) seen.push([f.heads[player ? PLAYER_HEAD : NPC_HEAD], player ? "player" : line.who, line.text, line.npcId]);
    await h.continueLine(f);
  }
  return seen;
}

const played = new Set();
for (const [name, { at, start }, stage, picks, expected, how] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const f = actor(t, stage, at, how);
    await start(f);
    const seen = await heads(f, [...picks]);
    for (const [head, who, text] of seen) played.add(`${who}: ${text}: ${head}`);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
    if (how?.head) assert.ok(seen.every(([, who, , npcId]) => who === "player" || npcId === how.head), "whose head");
  });
}

test("the talks above play every recorded line", () => {
  const recorded = Object.entries(HEADS).flatMap(([who, lines]) => Object.entries(lines).map(([text, head]) => `${who}: ${text}: ${head}`));
  assert.deepEqual(recorded.filter((line) => !played.has(line)), []);
});

test("the heads stay on the quest's page", (t) => {
  const f = actor(t, 0, [2614, 3325, 0]);
  const npc = h.spawn(f, JERICO, [2614, 3324, 0]);
  const text = Object.keys(HEADS.Jerico)[0];
  const head = (page) => {
    const line = { player: f.player, npc, npcId: JERICO, step: { type: "line", speaker: "Jerico", text }, text, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.deepEqual([head("Biohazard"), head("Jerico")], [HEADS.Jerico[text], undefined]);
});

// rsprox.net 3220 t180-187
test("Julie's request at the door counts after the quest too", async (t) => {
  const f = actor(t, 16, [3281, 3382, 0]);
  const met = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 9105 && c.args[1] === 1).length;
  await h.clickObject(f, 2032, [3282, 3382, 0]);
  await h.continueLine(f);
  assert.equal(met(), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Thank you, but I just want him to see a priest.");
  assert.equal(met(), 1);
});
