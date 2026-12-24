// Run after `yarn build`: node --test tests/forsaken-tower-chat-heads.test.cjs
//
// The Forsaken Tower's chat heads and their animations as rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5 sends them, where
// no other recording is named (revision 243, a normal world; docs/quests/the-forsaken-tower/README.md). Real packets, every plugin, the real
// transcripts: what is compared is what the client is sent with each line.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const HEADS = require("../plugins/quests/data/the-forsaken-tower-chatheads.json");

const NPC = { VULCANA: 11145, UNKAR: 11146, JORRA: 11147, UNDOR: 8626, IGNISIA: 7374 };
const NAMES = { [NPC.VULCANA]: "Lady Vulcana Lovakengj", [NPC.UNKAR]: "Councillor Unkar", [NPC.JORRA]: "Jorra", [NPC.UNDOR]: "Undor", [NPC.IGNISIA]: "Ignisia" };
const PLAYER = "P";
const ASSEMBLY = [1483, 3746, 0], CAMP = [1627, 3943, 0], IGNISIA = [1631, 3947, 0];
const AT = { [NPC.VULCANA]: [1483, 3749, 0], [NPC.UNKAR]: [1482, 3747, 0], [NPC.JORRA]: [1484, 3747, 0], [NPC.UNDOR]: [1626, 3943, 0], [NPC.IGNISIA]: [1632, 3948, 0] };
const HAMMER = 22761;
const MET_IGNISIA = { "forsaken-tower:talked-to-ignisia": 1 };
const { VULCANA: V, UNKAR: K, JORRA: J, UNDOR: U, IGNISIA: G } = NPC;
const P = PLAYER;

/** [talk, its ticks, NPC, the player's tile, stage, picks, [head, animation] of every spoken line in order]. */
const TALKS = [
  ["the start", "203-265", V, ASSEMBLY, 0, ["Yes."], [
    [K, 588], [V, 555], [P, 567], [V, 555], [K, 589], [V, 575], [K, 554], [P, 588], [K, 588], [V, 575], [K, 589], [V, 575], [K, 589], [V, 590],
    [V, 588], [J, 588], [K, 588], [P, 567], [K, 591], [K, 590]]],
  ["Undor before Ignisia", "283-292", U, CAMP, 2, [], [[P, 567], [U, 567], [P, 567], [U, 590]]],
  ["Ignisia's first talk", "307-374", G, IGNISIA, 2, [], [
    [G, 588], [P, 554], [G, 589], [P, 575], [P, 554], [G, 589], [P, 554], [G, 590], [P, 588], [G, 591], [G, 589], [P, 555], [G, 590], [G, 590],
    [G, 589], [P, 554], [G, 590], [P, 554], [G, 591], [G, 588]]],
  // 1782b288b9004348bfb07c657de11ee6, whose player has less than 50 Firemaking.
  ["Ignisia's first talk below 50 Firemaking, to its end", "26825-26962", G, IGNISIA, 2, ["That's all thanks."], [
    [G, 588], [P, 554], [G, 589], [P, 575], [P, 554], [G, 589], [P, 554], [G, 590], [P, 588], [G, 591], [G, 589], [P, 555], [G, 590], [G, 590],
    [G, 588], [P, 588], [G, 588]], { firemaking: 1 }],
  ["Undor's briefing", "384-468", U, CAMP, 2, ["I've been sent to help you."], [
    [U, 588], [P, 567], [U, 555], [P, 567], [U, 569], [P, 554], [U, 616], [P, 554], [U, 588], [P, 571], [U, 589], [U, 590], [P, 554], [U, 569],
    [P, 554], [U, 567], [P, 606], [U, 617], [P, 554], [U, 590], [U, 616], [U, 589], [P, 555], [U, 589], [P, 588]], { attributes: MET_IGNISIA }],
  ["the hammer handed over in talk", "1724-1762", U, CAMP, 9, ["Let's talk about my quest.", "Yes."], [
    [U, 588], [P, 588], [U, 554], [P, 567], [U, 588], [U, 569], [P, 555], [U, 591], [U, 589], [U, 590]], { attributes: MET_IGNISIA, items: [HAMMER] }],
  ["the reward", "1900-1958", V, ASSEMBLY, 10, [], [
    [V, 576], [P, 567], [V, 575], [K, 589], [V, 589], [P, 570], [V, 554], [P, 568], [K, 569], [V, 568], [V, 588], [J, 588], [V, 13967], [V, 554],
    [K, 588], [V, 575], [K, 588], [V, 575], [V, 575]]],
  // rsprox.net 3265 (revision 233, a normal world), the quest complete.
  ["Undor's own topics", "864-1830", U, CAMP, 11, ["Tell me about the Wintertodt.", "Tell me about the Doors of Dinh.", "Tell me about yourself.", "Goodbye."], [
    [U, 588], [P, 554], [U, 567], [P, 575], [U, 567], [U, 568], [P, 554], [U, 569], [P, 554], [U, 569], [P, 554], [U, 568], [U, 568], [P, 554],
    [U, 569], [P, 588], [U, 567]], { attributes: MET_IGNISIA }],
  // rsprox.net 727 (revision 233, a normal world), the quest complete.
  ["Ignisia's later talk", "2856-4087", G, IGNISIA, 11, ["Tell me about the Wintertodt.", "Tell me about the Pyromancers.", "Tell me about yourself.",
    "What can I do to help?", "I'm fine thanks."], [
    [G, 588], [P, 554], [G, 591], [G, 590], [G, 588], [P, 554], [G, 590], [G, 591], [G, 588], [P, 554], [G, 590], [G, 588], [P, 554], [G, 591],
    [P, 554], [G, 590], [P, 554], [G, 591], [G, 588], [P, 588], [G, 588]], { attributes: MET_IGNISIA }],
];

before(async () => {
  h.key = "the_forsaken_tower";
  await h.setup([ASSEMBLY, CAMP], { definitions: true });
});
after(h.teardown);

const NPC_NAME = (231 << 16) | 4, NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;

function meet(t, id, at, stage, { attributes = {}, items = [], firemaking = 50 } = {}) {
  const f = h.actor(t, { at, stage, attributes, items, done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FIREMAKING, firemaking);
  const npc = h.spawn(f, id, AT[id]);
  const sender = f.player.getPacketSender();
  f.sent = {};
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.sent[uid] = animation; return animate(uid, animation); };
  const head = sender.sendNpcHeadOnInterface.bind(sender);
  sender.sendNpcHeadOnInterface = (npcId, uid) => { f.sent.npc = npcId; return head(npcId, uid); };
  const string = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { if (uid === NPC_NAME) f.sent.name = text; return string(text, uid); };
  return { f, npc };
}

/** Plays a talk to the picks' end; [head, animation, words] sent with each spoken line. */
async function spoken(f, npc, picks = []) {
  const seen = [];
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (line.who === "PLAYER") seen.push([PLAYER, f.sent[PLAYER_HEAD], line.text]);
    else if (line.npcId !== undefined) {
      assert.equal(f.sent.name, NAMES[f.sent.npc], line.text);
      seen.push([f.sent.npc, f.sent[NPC_HEAD], line.text]);
    }
    await h.continueLine(f);
  }
  return seen;
}

for (const [name, ticks, id, at, stage, picks, expected, options] of TALKS) {
  test(`${name} (${ticks}): every line has its recorded head and animation`, async (t) => {
    const { f, npc } = meet(t, id, at, stage, options);
    const seen = await spoken(f, npc, picks);
    assert.deepEqual(seen.map(([head, animation]) => [head, animation]), expected, JSON.stringify(seen));
  });
}

// 9405d6837b8244138374f753124a1f84 tick 9084: her greeting with the quest complete, in A Kingdom Divided. The other three
// NPCs' heads after the quest are inferred from it and from the quest's own talks.
test("after the quest the spawned NPC's head is still the one sent", async (t) => {
  const { f, npc } = meet(t, V, ASSEMBLY, 11);
  const [greeting, ...rest] = await spoken(f, npc, ["Tell me about your plans.", "Goodbye."]);
  assert.deepEqual(greeting, [V, 588, "Oh look, it's the human. Hello human."]);
  assert.deepEqual([...new Set(rest.map(([head]) => head))].sort(), [V, J, P].sort());
  for (const [id, at, stage] of [[K, ASSEMBLY, 11], [J, ASSEMBLY, 11], [U, CAMP, 11], [U, CAMP, 0]]) {
    const { f: other, npc: talker } = meet(t, id, at, stage);
    assert.equal((await spoken(other, talker))[0]?.[0], id, `NPC ${id} at stage ${stage}`);
  }
});

// rsprox.net 727 tick 2738.
test("Ignisia's Exchange asks with its recorded animation", async (t) => {
  const { f, npc } = meet(t, G, IGNISIA, 11);
  await h.talk(f, npc, 3);
  assert.equal(h.shown(f)?.text, "Do you have something for me?");
  assert.deepEqual([f.sent.npc, f.sent[NPC_HEAD]], [G, 554]);
});

test("every line in the data file is one its NPC or the player says on these pages", () => {
  const pages = require("../data/definitions/npc-dialogues.json");
  const said = new Set(["player|That's all thanks."]); // the plugin's word for the Wiki's "I'm fine thanks."
  const walk = (node, npc) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.player === "string") said.add(`player|${node.player}`);
    if (typeof node.npc === "string") said.add(`${npc}|${node.npc}`);
    if (node.type === "line") said.add(`${node.speaker}|${node.text}`);
    Object.values(node).forEach((child) => walk(child, npc));
  };
  for (const page of ["The Forsaken Tower", "Ignisia", "Lady Vulcana Lovakengj"]) walk(pages[page], page);
  const lines = Object.entries(HEADS).flatMap(([speaker, words]) => Object.keys(words).map((text) => `${speaker}|${text}`));
  assert.ok(lines.length > 0);
  assert.deepEqual(lines.filter((line) => !said.has(line)), []);
});
