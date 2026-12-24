// Run after `yarn build`: node --test tests/npc-dialogue-swallowed.test.cjs
// People who answered "That conversation isn't available right now." though data/definitions/npc-dialogues.json has their
// words, and speakers drawn with the head of the person clicked. Real clicks, every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");

const HALLOWVALE = "Darkness of Hallowvale";
const GRUDS_HERBLORE_STALL = 1151;
const DONE = { all: "complete" };
const NOBLE = ["Vyre noble top", "Vyre noble legs", "Vyre noble shoes"];
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** Clicks Talk-to on a fresh NPC (with one more standing `beside`) and plays it, taking `choices` in turn. Every page: { text, npcId? }, a menu's text being its options. */
async function talkTo(t, npcId, [x, y, z = 0], { beside, ...setup } = {}, ...choices) {
  const s = await scenario(t, { at: [x + 1, y, z], ...setup });
  const { core, player } = s;
  const people = [npcId, beside].filter(Boolean).map((id, index) => {
    const person = core.NPC.create(id, new core.Location(x, y + index, z));
    person.setScriptedMovement(true);
    assert.equal(core.World.getNpcs().add(person), true);
    t.after(() => core.World.getNpcs().remove(person));
    return person;
  });
  const [npc] = people;
  t.mock.method(player, "getLocalNpcs", () => people); // the server fills this list for a connected client only
  const definition = npc.getCurrentDefinition(player);
  const slot = definition.getActions().indexOf("Talk-to") + 1;
  assert.ok(slot > 0, `${definition.getName()} has no Talk-to`);
  NPCOptionPacketListener.dispatch(player, npc, npc.getIndex(), slot, definition, "talk-to");
  const pages = [];
  for (let page = 0; page < 60; page++) {
    const menu = core.MultiChatboxPrompt.getPending(player);
    const current = player.getDialogueManager().getCurrent();
    const options = (menu?.options ?? current?.getOptions?.())?.map(plain);
    if (options) {
      pages.push({ text: options.join(" | ") });
      const picked = options.findIndex((text) => text.includes(choices[0]));
      if (!choices.shift()) break;
      assert.ok(picked >= 0, `not in the menu: ${pages.at(-1).text}`);
      const buttonId = core.MultiChatboxPrompt.OPTIONS_WIDGET_ID;
      if (menu) core.MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId, slot: picked + 1, action: picked + 1 });
      else player.getDialogueManager().handleResume(buttonId, picked + 1);
    } else if (current) {
      pages.push({ text: plain(current.getText?.() ?? current.text), npcId: current.getNpcId?.() });
      const group = player.getPacketSender().getChatboxGroupId();
      player.getDialogueManager().handleResume(((group < 0 ? 231 : group) << 16) | (group === 231 || group === 217 ? 5 : 0), -1);
    }
    await s.ticks(1);
    if (!core.MultiChatboxPrompt.getPending(player) && !player.getDialogueManager().getCurrent()) break;
  }
  return { ...s, pages, texts: pages.map(({ text }) => text) };
}

test("each Factory Worker has his own conversation", async (t) => {
  const openings = [];
  for (const id of [2377, 2378, 2379, 2380]) {
    const { texts } = await talkTo(t, id, [2929, 10191], { quests: DONE });
    openings.push(texts[0]);
    assert.ok(texts.length >= 4 && texts.length <= 6, `${id}: ${texts}`);
  }
  assert.deepEqual(openings, ["I'm sorry, I'm looking for the blast furnace?", "Are you okay?",
    "What are you dwarves doing in this factory?", "Who owns this factory?"]);
});

test("the ogre merchant asks, and a Yes opens his shop", async (t) => {
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const open = t.mock.method(ShopManager, "open");
  const asked = await talkTo(t, 4402, [2528, 3048], { spawns: true }, "No I don't.");
  assert.deepEqual(asked.texts.slice(0, 2), ["Does the little creature want to buy sumfin'?", "Yes I do. | No I don't."]);
  assert.equal(open.mock.callCount(), 0);
  await talkTo(t, 4402, [2528, 3048], { spawns: true }, "Yes I do.");
  assert.deepEqual(open.mock.calls.map(({ arguments: [, id] }) => id), [GRUDS_HERBLORE_STALL]);
});

test("the Warrens' thieves talk", async (t) => {
  for (const id of [7914, 7915, 7916]) {
    const { texts } = await talkTo(t, id, [1763, 10154]);
    assert.ok(texts.length > 0 && !texts[0].includes("isn't available"), `${id}: ${texts}`);
  }
});

test("Siamun talks after Icthlarin's Little Helper", async (t) => {
  const { texts } = await talkTo(t, 4205, [3315, 2786], { quests: { "Icthlarin's Little Helper": "complete" } });
  assert.deepEqual(texts, ["Hello.", "Do you need something?", "No.", "Well I have lots to do, so good day."]);
});

test("a Meiyerditch citizen answers strangers, nobles and the freed ghetto; the quest's talk stays its own", async (t) => {
  const citizen = (setup) => talkTo(t, 3780, [3627, 3223], setup);
  const stranger = "What're you doin' in here? You don't belong here! Go back to where you came from, 'fore the vyrewatch sees ya.";
  assert.deepEqual((await citizen({})).texts, [stranger]);
  assert.deepEqual((await citizen({ quests: { [HALLOWVALE]: 40 } })).texts, [stranger]);
  // Each stage's own option, which only the quest's menu has; noble clothing changes nothing here.
  for (const [stage, option] of [[50, "(whisper) Do you know about the Myreque?"], [52, "(whisper) I really need to meet the Myreque."],
    [54, "Can you introduce me to Old Man Ral?"]]) {
    for (const equipment of [[], NOBLE]) {
      const { texts } = await citizen({ quests: { [HALLOWVALE]: stage }, equipment });
      assert.ok(texts.at(-1).includes(option), `stage ${stage}: ${texts}`);
    }
  }
  const after = await citizen({ quests: { [HALLOWVALE]: "complete" } });
  assert.match(after.texts.at(-1), /^What do you do here\? \| I'm lost\.\.\./);
  assert.deepEqual((await citizen({ quests: DONE })).texts.slice(0, 2), ["Hello.", "Hello there."]);
  assert.deepEqual((await citizen({ quests: DONE, equipment: NOBLE })).texts, ["Hello.", "Oh... Sorry, we're not meant to talk to the nobles."]);
});

test("after the quest a citizen agrees before the menu, whichever greeting it was", async (t) => {
  const greetings = new Set();
  for (let click = 0; click < 60 && greetings.size < 4; click++) {
    const { texts } = await talkTo(t, 3780, [3627, 3223], { quests: { [HALLOWVALE]: "complete" } });
    greetings.add(texts[0]);
    assert.equal(texts.length, 4, texts.join(" / "));
    assert.equal(texts[2], "Well, I guess so.", texts.join(" / ")); // rsprox 395:18, 25, 126, 182
  }
  assert.deepEqual([...greetings].sort(), ["Hello?", "Hey, don't sneak up on me like that!", "Oh, hello. How's everything?", "What? What's wrong?"]);
});

test("the ghetto's talks end where the ghetto does: Ver Sinhaza's people keep their own", async (t) => {
  const THEATRE = ["It can't be that hard can it?", "I guess this will be my last day of blood tithes, one way or another.",
    "I will survive the Theatre! Just like Serafina did!", "Soon I will be free!", "I'm starting to think I made a mistake coming here.",
    "Can't talk. I need to prepare myself."];
  const TO_NOBLE = "Oh... Sorry, we're not meant to talk to the nobles.";
  for (const quests of [{}, { [HALLOWVALE]: 50 }, { [HALLOWVALE]: 80 }, { [HALLOWVALE]: "complete" }]) {
    // The citizen beside the bank walks x 3646-3652.
    for (const [id, x, y] of [[8331, 3649, 3215], [8331, 3646, 3215], [8329, 3652, 3226]]) {
      const { texts } = await talkTo(t, id, [x, y], { quests });
      assert.ok(texts.length === 1 && THEATRE.includes(texts[0]), `${id} at ${x}: ${texts}`);
      assert.equal((await talkTo(t, id, [x, y], { quests, equipment: NOBLE })).texts.at(-1), TO_NOBLE, `${id} at ${x}`);
    }
    // The bank's vyrewatch, who had the ghetto's words while the quest makes contact.
    assert.deepEqual((await talkTo(t, 8251, [3647, 3208], { quests })).texts, ["Clear off food sack.", "Could you send me to the mines? | Sorry."]);
  }
  // The ghetto's own, as far east and north as they walk.
  for (const [id, x, y] of [[3784, 3643, 3282], [3788, 3631, 3328]]) {
    assert.match((await talkTo(t, id, [x, y])).texts[0], /^What're you doin' in here\?/, `${id} at ${x}, ${y}`);
  }
});

test("the vyrewatch in Slepe say the recorded lines, and take a noble for one of theirs", async (t) => {
  // rsprox 391 (2025-06-28), 12 clicks; the disguised line is from 406.
  const RECORDED = ["Get lost, food sack!", "Get out of my face, food sack, I don't 'play' with my food.", "Go away!"];
  for (let click = 0; click < 8; click++) {
    const { texts } = await talkTo(t, 8300, [3722, 3369], { quests: DONE });
    assert.equal(texts.length, 1);
    assert.ok(RECORDED.includes(texts[0]), texts[0]);
  }
  assert.deepEqual((await talkTo(t, 8307, [3722, 3369], { quests: DONE, equipment: NOBLE })).texts,
    ["Watch yourself out here. These humans are nasty pieces of work."]);
});

test("a second speaker is drawn with their own head", async (t) => {
  const draynars = await talkTo(t, 9710, [3608, 3382], { quests: DONE, equipment: NOBLE, beside: 9714 });
  const pipistrelle = draynars.pages.find(({ text }) => text.startsWith("I don't know, darling."));
  assert.equal(pipistrelle?.npcId, 9714);
  assert.equal(draynars.pages.find(({ text }) => text === "Darling, who's this?")?.npcId, 9710);
  const maria = await talkTo(t, 1883, [2644, 3710], { quests: DONE }, "geography");
  const mord = maria.pages.find(({ text }) => text.startsWith("Well, as I have mentioned, I am from an island called Jatizso"));
  assert.equal(mord?.npcId, 1900, maria.texts.join(" / "));
});
