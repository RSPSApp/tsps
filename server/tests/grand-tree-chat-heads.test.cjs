// Run after `yarn build`: node --test tests/grand-tree-chat-heads.test.cjs
//
// The chat heads of The Grand Tree, as five public rsprox.com recordings on normal worlds show them
// (docs/quests/grand-tree/README.md, "Chat heads"). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const GATE = 190, GLOUGHS_TRAPDOOR = 2444;
const KEY = "grand_tree";
const CHARLIE = 122, ANITA = 7180;
const BY_TRAPDOOR = [2466, 3496, 0], BELOW = [2464, 9898, 0], CELL = [2464, 3495, 3], GLOUGH_AT = [2480, 3463, 1],
  HAZELMERE_AT = [2678, 3087, 1], ERRDO_AT = [2465, 3501, 3], FOREMAN_AT = [3000, 3044, 0], GATE_AT = [2944, 3041, 0], FEMI_AT = [2457, 3382, 0], ANITA_AT = [2389, 3513, 1];

/** [talk, NPC, tile, stage, items, picks, the heads of its spoken lines in order, up to the first unpicked menu]. */
const TALKS = [
  ["the start, up by the tree", "KING_NARNODE_SHAREEN", BY_TRAPDOOR, 0, [], ["You seem worried, what's up?", "Yes."],
    [568, 567, 596, 554, 610, 588, 592, 554, 588, 588, 590, 588, 599, 554, 589, 567, 567, 588, 554, 590, 554,
     591, 588, 554, 591, 588]],
  ["the bark sample to Hazelmere", 13610, HAZELMERE_AT, 10, ["BARK_SAMPLE"], [],
    [567, 588, 588, 554]],
  ["the translation", "KING_NARNODE_SHAREEN", BY_TRAPDOOR, 20, ["HAZELMERES_SCROLL"], ["I think so!", "None of the above.", "None of the above.",
    "A man came to me with the King's seal.", "I gave the man Daconia rocks.", "And Daconia rocks will kill the tree!"],
    [588, 588, 588, 554, 567, 554, 588, 588, 588, 612, 554, 590, 571, 588, 590, 589, 588]],
  ["Glough hears of it", 1424, GLOUGH_AT, 30, [], [],
    [588, 614, 611, 571, 589, 614, 571, 615]],
  ["the King has a prisoner", "KING_NARNODE_SHAREEN", BY_TRAPDOOR, 40, [], [],
    [555, 590, 571, 589, 610, 610, 589]],
  ["Charlie", CHARLIE, CELL, 50, [], [],
    [588, 571, 606, 610, 575, 590, 611, 614, 589, 588, 588]],
  ["the journal, the arrest and the cell", 1424, GLOUGH_AT, 70, ["GLOUGHS_JOURNAL"], [],
    [615, 614, 615, 614, 614, 614, 612, 589, 590, 590, 588, 610]],
  ["Captain Errdo", 6091, ERRDO_AT, 80, [], ["Take me to Karamja please!"],
    [588, 610, 614, 610, 588, 567, 568, 610, 589, 589, 589, 589, 589, 589, 589, 589]],
  ["the shipyard password", "SHIPYARD_WORKER", GATE_AT, 80, [], ["Glough sent me.", "Ka.", "Lu.", "Min."],
    [614, 575, 588, 588, 575, 614, 588, 588, 588, 588, 588]],
  ["the shipyard foreman", "FOREMAN", FOREMAN_AT, 80, [], ["Sadly his wife is no longer with us!", "He loves worm holes.", "Anita."],
    [588, 554, 588, 554, 588, 588, 554, 575, 554, 610, 567, 588, 589, 588, 589, 588, 588, 588, 590, 588, 589,
     554, 589, 554, 591, 588]],
  ["Femi's cart", "FEMI", FEMI_AT, 90, [], [],
    [614, 590, 589, 589, 588, 589, 588, 567, 588]],
  ["Charlie's clue", CHARLIE, CELL, 90, ["LUMBER_ORDER"], [],
    [554, 588, 614, 610, 588, 591, 588]],
  ["Anita", ANITA, ANITA_AT, 100, [], ["I suppose so."],
    [588, 567, 588, 554, 592, 554, 592, 567, 588, 592]],
  ["the invasion plans", "KING_NARNODE_SHAREEN", BY_TRAPDOOR, 110, ["INVASION_PLANS"], [],
    [588, 590, 588, 571, 591, 591, 615]],
  ["the King below", "KING_NARNODE_SHAREEN", BELOW, 140, [], [],
    [610, 614, 571, 616, 614, 614, 588, 588, 615, 606, 611, 614, 614, 588, 611, 613]],
  ["the end", "KING_NARNODE_SHAREEN", BELOW, 150, ["DACONIA_ROCK"], [],
    [554, 554, 567, 568, 610, 568, 605, 569, 567, 605, 590, 554, 590, 554, 605, 567, 567]],
  // On Femi's own page: eight recordings, among them e8be9229 ticks 919-946 and 84756ca9 2450-2476.
  ["Femi's boxes", "FEMI", FEMI_AT, 0, [], ["Okay then."],
    [567, 567, 555, 567, 567, 567]],
];

before(async () => {
  h.key = KEY;
  await h.setup([[2466, 3496], [2678, 3086], [2482, 3463], [2945, 3041], [3000, 3044], [2458, 3383], [2391, 3513],
    [2464, 9897], [2918, 3058], [2955, 3033], [2459, 3409]], { definitions: true });
});
after(h.teardown);

function meet(t, npc, [x, y, z], stage, items = []) {
  const { core } = h;
  const f = h.actor(t, { at: [x + 1, y, z], done: [] });
  f.player.getSkillManager().setMaxLevels(core.Skill.AGILITY, 99);
  h.quest(KEY).setStage(f.player, stage);
  for (const name of items) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
  // The heads as the client is sent them: a WIDGET_SET_ANIMATION packet ends in the component and the animation.
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.heads = {};
  session.sendClientPacket = (packet) => {
    const bytes = Buffer.from(packet);
    if (bytes.length > 6) {
      const [uid, animation] = [bytes.readInt32BE(bytes.length - 6), bytes.readInt16BE(bytes.length - 2)];
      if (bytes.equals(Buffer.from(encodeWidgetSetAnimation(uid, animation)))) f.heads[uid] = animation;
    }
    return send(packet);
  };
  return { f, npc: h.spawn(f, typeof npc === "string" ? core.NpcIdentifiers[npc] : npc, [x, y, z]) };
}

/** Plays a talk, its scenes included; the head sent with each spoken line, and its words. */
async function heads(f, start, picks = []) {
  const seen = [];
  await (typeof start === "function" ? start() : h.talk(f, start));
  for (let i = 0, quiet = 0; i < 260 && quiet < 30; i++) {
    const line = h.shown(f);
    if (!line) { quiet++; h.tick(f); continue; }
    quiet = 0;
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

test("a talk no public recording shows keeps the default head", async (t) => {
  const { f, npc } = meet(t, "KING_NARNODE_SHAREEN", BY_TRAPDOOR, 60);
  const seen = await heads(f, npc);
  assert.ok(seen.length > 5);
  assert.deepEqual([...new Set(seen.map(([head]) => head))], [DEFAULT_HEAD], JSON.stringify(seen));
});

test("a wrong shipyard password's own line keeps the default head", async (t) => {
  const { f, npc } = meet(t, "SHIPYARD_WORKER", GATE_AT, 80);
  const seen = await heads(f, npc, ["Glough sent me.", "Ka.", "Lu.", "Mon."]);
  assert.deepEqual(seen.at(-1), [DEFAULT_HEAD, "You have no idea!"], JSON.stringify(seen));
});

// 6f2576e1 ticks 12209-12264, e8be9229 and 84756ca9 alike.
test("Glough's cutscene with the demon: every line has its recorded head", async (t) => {
  const { f } = meet(t, "FEMI", [2486, 3465, 2], 130);
  const seen = await heads(f, () => h.clickObject(f, GLOUGHS_TRAPDOOR, [2487, 3464]));
  assert.deepEqual(seen.map(([head]) => head), [554, 617, 614, 617, 614, 605], JSON.stringify(seen));
});

test("the first click on the stronghold's gate brings Femi's talk about her boxes with the same heads", async (t) => {
  const { f } = meet(t, "FEMI", FEMI_AT, 0);
  const seen = await heads(f, () => h.clickObject(f, GATE, [2459, 3383]), ["Okay then."]);
  assert.deepEqual(seen.map(([head]) => head), [567, 567, 555, 567, 567, 567], JSON.stringify(seen));
});

test("turning Femi down has no public recording: those lines keep the default head", async (t) => {
  const { f, npc } = meet(t, "FEMI", FEMI_AT, 0);
  const seen = await heads(f, npc, ["Sorry, I'm a bit busy."]);
  assert.deepEqual(seen.slice(3), [[DEFAULT_HEAD, "Sorry, I'm a bit busy."], [DEFAULT_HEAD, "Oh, okay, I'll do it myself."]], JSON.stringify(seen));
});

test("the heads stay on the quest's page: the same words on another page keep their own", async (t) => {
  const { f, npc } = meet(t, "FEMI", FEMI_AT, 90);
  const say = (page) => {
    const event = { player: f.player, npc, npcId: npc.getId(), text: "Thanks again!", step: { player: "Thanks again!" }, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  assert.deepEqual([say("The Grand Tree"), say("Femi")], [567, undefined]);
});
