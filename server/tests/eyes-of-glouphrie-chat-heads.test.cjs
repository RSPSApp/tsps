// Run after `yarn build`: node --test tests/eyes-of-glouphrie-chat-heads.test.cjs
//
// The chat heads of The Eyes of Glouphrie, as five public rsprox.com recordings on normal worlds show them
// (docs/quests/eyes-of-glouphrie-chat-heads.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const BRIMSTAIL = [4913, [2409, 9817, 0]], HAZELMERE = [13610, [2678, 3086, 1]], NARNODE = [1423, [2466, 3497, 0]];
const LOOKED = { "quest.the_eyes_of_glouphrie.bits": 3 }, SPOKEN = { "quest.the_eyes_of_glouphrie.bits": 48 };

/** [talk, NPC, stage, picks, the recorded heads of its spoken pages in order, saved flags]. */
const TALKS = [
  ["the history and the start (0854cee5 t389-593)", BRIMSTAIL, 0,
    ["What's that cute creature wandering around?", "Yes, that sounds fascinating...", "Oh, yes I love a bit of History.", "Yes."],
    [567, 554, 588, 567, 590, 567, 590, 589, 568, 562, 569, 568, 568, 554, 589, 567, 568, 593, 594, 615, 590, 554, 590, 554,
      591, 555, 590, 589, 554, 570, 567, 593, 554, 589]],
  ["the other room (dcbee996 t532-643)", BRIMSTAIL, 1, ["I've had a look in the other room now.", "Of course, I'd love to!"],
    [567, 567, 554, 568, 568, 567, 567, 554, 568, 554, 588, 555, 588, 588, 554, 589, 554, 567, 567, 554, 568, 570, 567, 567, 588,
      555, 607, 575, 569, 576, 590, 567], LOOKED],
  // Live gives "this, maybe it will help you." to Hazelmere; the transcript gives it to the player, who has no recorded head for it.
  ["Hazelmere's story (dcbee996 t845-1324)", HAZELMERE, 2, [],
    [567, 554, 614, 554, 614, 589, 614, 590, 588, 589, 567, 567, 567, 567, 589, 562, 13982, 554, 13983, 13967, 13967, 13985, 13967,
      13983, 13967, 13967, 13967, 13967, 13983, 13985, 13985, 13983, 13983, 13985, 13983, 13983, 13985, 597, 597, 606, 13982, 13982,
      13983, 13985, 13985, 13983, 13983, 13983, 13985, 13985, 13985, 13985, 588, 588, 571, 614, 615, 614, 592, 614, 592, 614, 592,
      572, 592, 614, 615, 615, 615, 614, 592, 13985, 13967, 13985, 13982, 13967, 13982, 13967, 13985, DEFAULT_HEAD, 13967, 13985, 605]],
  ["back with Brimstail (dcbee996 t1458-1562)", BRIMSTAIL, 3, ["I've visited Hazelmere, he told me all sorts of interesting things."],
    // "He told me quite a story..." and its answer (568, 567) are not in the transcript. "Right. Well it starts..." (567) has no
    // continue, so it is not counted here.
    [567, 568, 568, 567, 567, 611, 568, 568, 571, 554, 571, 592]],
  ["the machine is mended (dcbee996 t1663-1706)", BRIMSTAIL, 7, ["I think I've fixed the machine now!"],
    [567, 567, 568, 570, 567, 554, 576, 568, 568, 589, 555, 589, 567]],
  ["the discs (7b489d53 t13299-13332)", BRIMSTAIL, 8, ["I can't work out what to do with these discs!"],
    [567, 556, 589, 590, 588, 568, 567]],
  ["the working machine (dcbee996 t2353-2408)", BRIMSTAIL, 10, ["Phew! I've got that machine working now. What do I need to do now?"],
    [567, 568, 572, 590, 588, 589, 590, 589, 590, 588, 590, 589, 572, 590, 615]],
  ["the King's thanks (dcbee996 t2665-2725)", NARNODE, 11, [],
    [614, 588, 569, 588, 568, 554, 590, 590, 588, 588, 589, 567, 588, 570, 567, 588, 568]],
];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2409, 9817], [2678, 3086], [2466, 3497]], { definitions: true });
});
after(h.teardown);

function meet(t, [npcId, [x, y, z]], stage, attributes = {}) {
  const { core } = h;
  const f = h.actor(t, { at: [x - 1, y, z], done: ["grand_tree"], attributes });
  for (const skill of [core.Skill.MAGIC, core.Skill.CONSTRUCTION]) {
    f.player.getSkillManager().setMaxLevels(skill, 60);
    f.player.getSkillManager().setCurrentLevel(skill, 60, false);
  }
  h.quest().setStage(f.player, stage);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return { f, npc: h.spawn(f, npcId, [x, y, z]) };
}

/** Plays a talk, its scenes included: the head sent with each spoken page, and its words. */
async function heads(f, npc, picks = []) {
  const seen = [];
  await h.talk(f, npc);
  for (let i = 0, quiet = 0; i < 1500 && quiet < 40; i++) {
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

for (const [name, npc, stage, picks, expected, attributes] of TALKS) {
  test(`${name}: every page has its recorded head`, async (t) => {
    const met = meet(t, npc, stage, attributes);
    const seen = await heads(met.f, met.npc, [...picks]);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

test("the control panel's talk has the recorded heads (7b489d53 t13521-13538)", async (t) => {
  const { VIOLET_PENTAGON } = h.core.ItemIdentifiers;
  const met = meet(t, BRIMSTAIL, 9);
  met.f.player.getInventory().add(new h.core.Item(VIOLET_PENTAGON, 3), false); // enough points that he has no discs to add
  const seen = await heads(met.f, met.npc, ["I think Oaknock's machine is now unlocked, what do I do now?"]);
  assert.deepEqual(seen.slice(0, 4).map(([head]) => head), [567, 588, 568, 589], JSON.stringify(seen));
});

test("talks no public recording shows keep the default head", async (t) => {
  for (const [npc, stage, picks, attributes] of [
    [BRIMSTAIL, 4, ["The machine is broken, I suspect sabotage...!"]],
    [BRIMSTAIL, 5, ["Something's happened to the machine! It's broken!"]],
    [NARNODE, 10, []],
    [BRIMSTAIL, 10, ["What should we do about these creatures?"], SPOKEN],
  ]) {
    const met = meet(t, npc, stage, attributes);
    const seen = (await heads(met.f, met.npc, picks)).filter(([, text]) => !text.startsWith("Hello adventurer"));
    assert.ok(seen.length >= 2, JSON.stringify(seen));
    assert.deepEqual([...new Set(seen.map(([head]) => head))], [DEFAULT_HEAD], JSON.stringify(seen));
  }
});

test("the heads stay on the quest's page: the same words elsewhere keep their own", async (t) => {
  const { f, npc } = meet(t, BRIMSTAIL, 1);
  const say = (page) => {
    const event = { player: f.player, npc, npcId: npc.getId(), text: "What does it do?", step: { player: "What does it do?" }, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  assert.deepEqual([say("The Eyes of Glouphrie"), say("Brimstail")], [554, undefined]);
});

const AFTER = 12, CHAT = "Hello, just wanted a chat.";
test("Brimstail after the quest: the lost seed's talk, its heads and its item box (rsprox.net 310 t1525-1541)", async (t) => {
  const { f, npc } = meet(t, BRIMSTAIL, AFTER);
  const seen = await heads(f, npc, [CHAT]);
  assert.deepEqual(seen.map(([head]) => head), [567, 567, 568, 568, 567, 568, 567], JSON.stringify(seen));
  const SEED = h.core.ItemIdentifiers.CRYSTAL_SAW_SEED;
  assert.deepEqual(f.said.filter((line) => line.who === "ItemStatementDialogue").map((line) => line.text), ["Brimstail shows you a small crystal seed."]);
  assert.deepEqual(f.calls.filter(({ name }) => name === "sendItemOnInterfaces").map(({ args }) => args.slice(0, 3)), [[(193 << 16) | 1, SEED, 400]]);
  assert.equal(f.player.getInventory().getAmount(SEED), 1);
});

test("Brimstail after the quest with the crystal saw in hand: he is asked about it, with the recorded heads (rsprox.net 310 t1419-1433)", async (t) => {
  const { f, npc } = meet(t, BRIMSTAIL, AFTER);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.CRYSTAL_SAW, 1), false);
  const seen = await heads(f, npc, [CHAT]);
  // Live's last answer is one page of three rows, 569; the transcript has it as two lines.
  assert.deepEqual(seen.map(([head]) => head), [567, 567, 568, 567, 555, 568, 554, 569, 569, 567], JSON.stringify(seen));
  assert.equal(seen.at(-1)[1], "Excellent idea, I'll do that. Thanks.");
});

test("Brimstail greets a player who cannot start the quest with the same head", async (t) => {
  const { f, npc } = meet(t, BRIMSTAIL, 0);
  h.quest("grand_tree").setStage(f.player, 0);
  const seen = await heads(f, npc);
  assert.deepEqual(seen.map(([head]) => head), [567], JSON.stringify(seen));
});
