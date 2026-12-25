// Run after `yarn build`: node --test tests/kings-ransom-investigation.test.cjs
// King's Ransom from Gossip to Anna's offer, as recording local 1003265 (ticks 160-1200) shows it.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, converse, actor, varbit, varbits, has, says, tile } = require("./kings-ransom-harness.cjs");

const GOSSIP = 4219, GUARD = 4218, ANNA = 1995, COURT_GUARD = 4335;
const FORM = 11680, NOTE = 11681, HELM = 11678, THREAD = 1809;
const YARD = [2742, 3565, 0];

before(() => h.setup([[2748, 3577], [2737, 3469]]));
after(() => h.teardown());

function talkTo(f, id, picks) {
  const [x, y, z] = tile(f);
  const npc = f.npcs.find((candidate) => candidate.getId() === id) ?? h.spawn(f, id, [x + 1, y, z]);
  return converse(f, () => h.talk(f, npc), picks);
}

test("the guard's talk, not its first line, opens the mansion up", async (t) => {
  const f = actor(t, 5, YARD);
  await talkTo(f, GUARD);
  assert.equal(h.stage(f), 10);
  assert.deepEqual(varbits(f, 3888).slice(-1), [10]);
});

test("each piece of evidence is taken, marked and dropped from the menu; the third closes the case", async (t) => {
  const f = actor(t, 10, YARD, { items: [FORM, HELM, NOTE] });
  const first = await talkTo(f, GUARD, ["I have proof that the Sinclairs have left."]);
  assert.ok(first.some((l) => l.includes("You present the guard with the change of address form.")));
  assert.deepEqual([has(f, FORM), varbit(f, 3890), h.stage(f)], [0, 1, 10]);
  const second = await talkTo(f, GUARD, ["I have proof of foul play."]);
  assert.ok(!second.some((l) => l.startsWith("MENU") && l.includes("Sinclairs have left")));
  assert.ok(second.some((l) => l.includes("the knights were there just for social reasons")), "without the note the armour proves little");
  assert.deepEqual([has(f, HELM), varbit(f, 3892), h.stage(f)], [0, 1, 10]);
  const third = await talkTo(f, GUARD, ["I have proof that links the Sinclairs to Camelot."]);
  assert.ok(third.some((l) => l.includes("With this evidence and the armour you brought me")));
  assert.deepEqual([has(f, NOTE), varbit(f, 3891), h.stage(f)], [0, 1, 15]);
});

for (const [option, shown] of [
  ["I have proof that the Sinclairs have left.", 3890], ["I have proof that links the Sinclairs to Camelot.", 3891], ["I have proof of foul play.", 3892],
]) {
  test(`evidence left behind is asked after and marks nothing: ${option}`, async (t) => {
    const f = actor(t, 10, YARD);
    const said = await talkTo(f, GUARD, [option]);
    assert.ok(said.at(-2).endsWith("Really? Where?"), said.at(-2));
    assert.ok(said.at(-1).includes("I seem to have left it somewhere"), said.at(-1));
    assert.deepEqual([varbit(f, shown) ?? 0, h.stage(f)], [0, 10]);
  });
}

test("a talk broken off after the third piece goes straight to his thanks", async (t) => {
  const f = actor(t, 10, YARD, { attributes: { "quest.kings_ransom.evidence": 7 } });
  const said = await talkTo(f, GUARD);
  assert.ok(said[0].includes("Thank you, "), said[0]);
  assert.equal(h.stage(f), 15);
});

test("Gossip: his topics open stage 20, Anna's closes the talk at 25 and is asked differently afterwards", async (t) => {
  const f = actor(t, 15, YARD);
  const said = await talkTo(f, GOSSIP, ["Tell me about the family.", "Tell me about the mansion.", "Tell me about Anna Sinclair."]);
  assert.ok(said.some((l) => l.includes("Oh what a lurid tale that is!")));
  assert.deepEqual(varbits(f, 3888).slice(-2), [20, 25]);
  assert.equal(h.stage(f), 25);
  const again = await talkTo(f, GOSSIP);
  assert.match(again[0], /^MENU.*Tell me where Anna Sinclair is being held\./);
});

test("Gossip is short with whoever would not tell him", async (t) => {
  const f = actor(t, 10, YARD);
  await talkTo(f, GOSSIP, ["Don't tell him."]);
  h.quest().setStage(f.player, 15);
  const said = await talkTo(f, GOSSIP);
  assert.ok(!said.some((l) => l.includes("lurid tale")), JSON.stringify(said.slice(0, 4)));
});

test("Anna: the offer advances as it is spoken, the thread follows, and a lost one is replaced", async (t) => {
  const f = actor(t, 25, [2737, 3466, 0]);
  await talkTo(f, ANNA, ["No, thank you."]);
  assert.equal(h.stage(f), 25);
  const said = await talkTo(f, ANNA, ["Okay, I guess I don't have much of a choice."]);
  assert.ok(said.some((l) => l.includes("She hands you a thread.")));
  assert.deepEqual([h.stage(f), has(f, THREAD)], [30, 1]);
  f.player.getInventory().deleteNumber(THREAD, 1);
  await talkTo(f, ANNA);
  assert.equal(has(f, THREAD), 1);
  await talkTo(f, ANNA);
  assert.equal(has(f, THREAD), 1, "one is enough");
});

test("the servants know nothing about the evidence", async (t) => {
  const f = actor(t, 10, YARD, { items: [HELM] });
  const npc = h.spawn(f, 4214, [2743, 3565, 0]);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: HELM, slot: f.player.getInventory().getSlotForItemId(HELM), widgetId: 149 << 16 });
  h.ticks(f, 3);
  assert.ok(f.said.some((l) => l.text === "I don't know anything about that."), JSON.stringify(f.said));
});

test("the court is shut before Anna is taken on and after she is cleared", async (t) => {
  for (const stage of [10, 35, 40]) {
    const f = actor(t, stage, [2737, 3470, 0]);
    await h.clickObject(f, 26017, [2737, 3469]);
    assert.equal(h.shown(f)?.text, "Court is not in session today.");
  }
});

test("the bookcase gives one helmet", async (t) => {
  const f = actor(t, 10, [2738, 3579, 1]);
  const search = () => converse(f, () => h.clickObject(f, 26053, [2738, 3580]));
  assert.ok((await search()).some((l) => l.includes("You find a piece of Black Knight armour")));
  assert.equal(has(f, HELM), 1);
  assert.ok((await search()).some((l) => l.includes("already searched this bookcase")));
  assert.equal(has(f, HELM), 1);
});

test("breaking the window: smashed first, then climbed, and it stays broken", async (t) => {
  const f = actor(t, 10, [2748, 3577, 0]);
  await h.clickObject(f, 26123, [2748, 3577], 3);
  h.ticks(f, 6);
  assert.ok(f.animations.some((a) => a.id === 6923));
  assert.deepEqual([tile(f), varbit(f, 3889)], [[2747, 3577, 0], 1]);
  h.ticks(f, 4);
  await h.clickObject(f, 26123, [2748, 3577], 2);
  assert.ok(says(f, "A broken window. Could be a way in and out."));
  const smashed = f.animations.filter((a) => a.id === 6923).length;
  await h.clickObject(f, 26123, [2748, 3577], 3);
  h.ticks(f, 6);
  assert.deepEqual([tile(f), f.animations.filter((a) => a.id === 6923).length], [[2748, 3577, 0], smashed]);
});

test("the courthouse guards know Anna's visitor", async (t) => {
  const f = actor(t, 25, [2737, 3472, 0]);
  assert.ok((await talkTo(f, COURT_GUARD)).length > 1);
});

test("Louisa and Donovan are asked from one menu of five, which comes back", async (t) => {
  for (const id of [h.core.NpcIdentifiers.LOUISA, h.core.NpcIdentifiers.DONOVAN_THE_FAMILY_HANDYMAN]) {
    const f = actor(t, 30, [2740, 3560, 0]);
    const topics = ["Tell me about the dagger.", "Tell me about the night of the murder.", "Tell me about the poison."];
    const said = await converse(f, () => h.talk(f, h.spawn(f, id, [2741, 3560, 0])), topics);
    for (const asked of ["embedded in Lord Sinclair's body?", "What can you tell me about the night", "What can you tell me about the poison?"]) {
      assert.ok(said.some((line) => line.includes(asked)), asked);
    }
  }
});

test("Yes to Gossip starts the quest and says so", async (t) => {
  const f = actor(t, 0, YARD);
  const { questNamed } = require("../plugins/quests/QuestRuntime");
  for (const skill of h.core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 80, false).setCurrentLevels(skill, 80, false);
  for (const name of ["Black Knights' Fortress", "Holy Grail", "Murder Mystery", "One Small Favour"]) {
    questNamed(name).setStage(f.player, questNamed(name).completedStage ?? 1000);
  }
  h.PM.emitCustomEvent("npc-dialogue:hook", { player: f.player, npcId: h.core.NpcIdentifiers.GOSSIP, hook: "quest:king-s-ransom:start" });
  assert.equal(questNamed("King's Ransom").getStage(f.player), 5);
  assert.ok(f.messages.some((m) => m.text.startsWith("You've started a new quest: ") && m.text.includes("King's Ransom")));
});

test("the fortress guards have news of the King for one of their own", async (t) => {
  const I = h.core.ItemIdentifiers, { Equipment, Item } = h.core;
  const f = actor(t, 75, [3012, 3515, 0]);
  const talk = () => converse(f, () => h.talk(f, h.spawn(f, h.core.NpcIdentifiers.FORTRESS_GUARD_3, [3013, 3515, 0])));
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(I.BRONZE_MED_HELM, 1));
  f.player.getEquipment().setItem(Equipment.BODY_SLOT, new Item(I.IRON_CHAINBODY, 1));
  assert.ok((await talk()).some((l) => l.includes("I heard something happened to King Arthur")));
  h.quest().setStage(f.player, 25);
  assert.ok((await talk()).some((l) => l.includes("Get back on duty")));
});

test("Kay thanks the player once the King is free, before the quest is over", async (t) => {
  const f = actor(t, 80, [2760, 3500, 0]);
  const kay = h.spawn(f, h.core.NpcIdentifiers.SIR_KAY, [2761, 3500, 0]);
  const quests = require("../plugins/quests/QuestRuntime");
  quests.questNamed("Merlin's Crystal").setStage(f.player, quests.questNamed("Merlin's Crystal").completedValue ?? 7);
  assert.ok((await converse(f, () => h.talk(f, kay))).some((l) => l.includes("We owe you a great debt")));
});
