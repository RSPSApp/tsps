// Run after `yarn build`: node --test tests/dream-mentor-cyrisus-bank.test.cjs
//
// 'Bird's-Eye' Jack opens Cyrisus's bank (interface 260), whose armour goes into the chest one piece a place, and
// Cyrisus says what he thinks of it. The guide reads the pieces from varbits 3627-3631 as bank slots (Quest Helper's
// CyrisusBankItem); accounts past the quest hold 15, 2, 27, 30 and 19 (rsprox 235/00997). Real plugins and packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CHEST = 11158, WHIP = 4151, BANK = 260, BANK_LAYER = 42, CHEST_LAYER = 45;
const MELEE = [15, 2, 27, 30, 19]; // head, body, legs, feet, weapon
const REFUSED = "Cyrisus isn't going to want to wear that!";
const ABOUT_HIM = "Cyrisus in the mine", ARMAMENT = "Talk about the Armament";

before(async () => {
  h.key = "dream_mentor";
  await h.setup([[2099, 3919], [2341, 10356]], { definitions: true });
});
after(h.teardown);

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id) ?? 0;
const pieces = (f) => [3627, 3628, 3629, 3630, 3631].map((id) => varbit(f, id));
const click = (f, childId, slot) => h.dispatch(f, { type: "widget_action", widgetId: (BANK << 16) | childId, groupId: BANK, childId, slot, buttonNum: 1 });
const count = (f, id) => f.player.getInventory().getAmount(id);
const bankOpen = (f) => f.player.getInterfaceId() === BANK;

/** The last contents sent for each inventory. */
function watchInventories(f) {
  const sender = f.player.getPacketSender(), send = sender.sendInventory, sent = {};
  sender.sendInventory = function (id, capacity, items, owner) {
    sent[id] = items.map((item) => item?.id ?? null);
    return send.call(this, id, capacity, items, owner);
  };
  return sent;
}

function atJack(t, options = {}) {
  const f = h.actor(t, { at: [2099, 3918, 0], stage: 16, done: [], ...options });
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH]) f.player.getSkillManager().setMaxLevels(skill, 70);
  const jack = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 3472 && npc.getOwner?.() === f.player);
  assert.ok(jack, "Jack is there for him");
  return { f, jack, ask: (picks = [ABOUT_HIM]) => h.converse(f, () => h.talk(f, jack), picks) };
}
function atCyrisus(f) {
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(2347, 10361, 2));
  h.ticks(f, 2);
  const man = h.spawn(f, h.core.NpcIdentifiers.FALLEN_MAN, [2348, 10362, 2]);
  return (picks) => h.converse(f, () => h.talk(f, man), picks);
}

test("Jack, the bank, the picks and Cyrisus's answer", async (t) => {
  const { f, ask } = atJack(t);
  const sent = watchInventories(f);
  await ask();
  assert.equal(count(f, CHEST), 1);
  assert.ok(bankOpen(f), "the bank opens once the chest is handed over");
  assert.equal(sent[514].length, 36);
  assert.deepEqual(MELEE.map((slot) => sent[514][slot]), [1149, 4712, 4714, 2577, WHIP]);
  assert.deepEqual(sent[515], Array(5).fill(null));

  await click(f, BANK_LAYER, 8); // a hammer
  assert.equal(f.messages.at(-1).text, REFUSED);
  for (const slot of [16, 2, 27, 30, 21]) await click(f, BANK_LAYER, slot);
  assert.deepEqual(pieces(f), [16, 2, 27, 30, 21]);
  assert.deepEqual(sent[515], [861, 3385, 4712, 4714, 2577], "weapon, head, body, legs, feet");
  assert.equal(count(f, WHIP) + count(f, 3385), 0, "nothing of his is ever the player's");

  let talk = atCyrisus(f);
  let said = await talk([ARMAMENT]);
  const text = said.join("\n");
  assert.match(text, /headgear/);
  assert.match(text, /type of weapon/);
  assert.doesNotMatch(text, /body armour|protecting my legs|footwear|Perfect!/, "only what is wrong is named");
  assert.equal(h.stage(f), 16);

  f.player.moveTo(new h.core.Location(2099, 3918, 0));
  h.ticks(f, 2);
  const jack = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 3472 && npc.getOwner?.() === f.player);
  said = await h.converse(f, () => h.talk(f, jack), [ABOUT_HIM]);
  assert.doesNotMatch(said.join("\n"), /full health/);
  assert.ok(bankOpen(f), "he opens it again for a player with the chest");
  await click(f, CHEST_LAYER, 0); // the bow goes back
  assert.deepEqual(pieces(f), [16, 2, 27, 30, 0]);
  assert.equal(sent[514][21], 861);
  await click(f, BANK_LAYER, 19);
  await click(f, BANK_LAYER, 15); // takes the other helmet's place
  assert.deepEqual(pieces(f), MELEE);
  assert.equal(sent[514][16], 3385);

  talk = atCyrisus(f);
  said = (await talk([ARMAMENT])).join("\n");
  assert.match(said, /Perfect! I couldn't ask for a better set-up!/);
  assert.doesNotMatch(said, /not too good either|any tips/);
  assert.equal(h.stage(f), 18);
  assert.equal(varbit(f, 3623), 100);
  assert.deepEqual(pieces(f), MELEE, "kept after he is dressed, as live");
});

test("over NPC Contact he judges each piece", async (t) => {
  const { f } = atJack(t, { items: [CHEST], attributes: { "quest.dream_mentor.chest-taken": true, "quest.dream_mentor.chest-items": { head: 1149, feet: 4129 } } });
  const contact = () => h.PM.emitCustomEvent("magic:npc-contact-selected", { player: f.player, name: "Cyrisus", contactId: 13, handled: false });
  const said = await h.converse(f, contact);
  const from = said.findIndex((line) => line.endsWith("There is..."));
  assert.deepEqual(said.slice(from + 1).map((line) => line.replace(/^.*?: /, "")),
    ["Dragon med helm", "Perfect!", "Adamant boots", "Not too sure about that.", "I'm glad you know what you want."]);
});

test("a chest filled before his bank was built still counts, and a banked or lost one is asked for", async (t) => {
  const saved = { head: 2581, body: 2513, legs: 2497, feet: 6920, weapon: 4675 };
  const { f, ask } = atJack(t, { attributes: { "quest.dream_mentor.chest-taken": true, "quest.dream_mentor.chest-items": saved } });
  assert.deepEqual(pieces(f), [17, 1, 28, 29, 20]);
  f.player.getBank(0).add(new h.core.Item(CHEST, 1), false);
  assert.match((await ask()).join("\n"), /left it in my bank account/);
  assert.equal(bankOpen(f), false);
  f.player.getBank(0).deleteNumber(CHEST, 1);
  assert.match((await ask()).join("\n"), /I have lost it[^]*Thanks!/);
  assert.equal(count(f, CHEST), 1);
  assert.ok(bankOpen(f));
});

test("Jack hears of full health only once it is true", async (t) => {
  const { f, ask } = atJack(t, { stage: 18, items: [CHEST], attributes: { "quest.dream_mentor.chest-taken": true, "quest.dream_mentor.health": 70 } });
  assert.doesNotMatch((await ask([])).join("\n"), /Cyrisus/);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.setAttribute("quest.dream_mentor.health", 100);
  f.player.setAttribute("quest.dream_mentor.spirit", 100);
  assert.match((await ask()).join("\n"), /Back to full health/);
  assert.equal(bankOpen(f), false);
});

test("his spirit can be raised during the armour errand, and the journal asks for what is still short once he is dressed", async (t) => {
  const Q = "quest.dream_mentor.";
  const { f } = atJack(t, { attributes: { [`${Q}chest-taken`]: true, [`${Q}health`]: 70, [`${Q}spirit`]: 80 } });
  const talk = atCyrisus(f);
  const journal = () => h.quest().buildJournal(f.player, h.quest()).join(" ");
  const spirit = () => f.player.getAttribute(`${Q}spirit`);
  for (const [items, expected] of [[[], 90], [[CHEST], 100]]) {
    for (const id of items) f.player.getInventory().adds(id, 1);
    f.player.setAttribute(`${Q}chest-items`, items.length ? { head: 1149 } : null);
    await talk(["Try and raise his Spirit"]);
    const menu = h.shown(f);
    assert.equal(menu?.who, "menu", "a conversation opens");
    await h.choose(f, menu.text.split("|")[0]);
    assert.equal(spirit(), expected);
    f.player.getDialogueManager().reset();
  }
  h.quest().setStage(f.player, 18);
  assert.match(journal(), /not well yet/);
  f.player.setAttribute(`${Q}health`, 100);
  assert.match(journal(), /fear of combat/);
});