// Run after `yarn build`: node --test tests/giant-dwarf-lost-items.test.cjs
// The Giant Dwarf's quest items can be lost (dropped, destroyed, left on a grave). Real client packets through the
// shared harness, real dialogue and real inventory. The OSRS Wiki's Exquisite clothes page: "If they are lost, they can
// be obtained from Vermundi for 200 coins." The Giant Dwarf page: "Thurgo will supply you with another axe if
// lost, but it will require three sapphires to be added again."
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

before(h.boot);
after(h.shutdown);

const COINS = 995, CLOTHES = 5067, SAPPHIRE = 1607;
const AXE_RUSTY = 5056, AXE_SHARP = 5057, AXE_SAPPHIRES = 5058, AXE_RESTORED = 5059;
const VERMUNDI = 2367, THURGO = 4733;
const ASK = "Yes, about those special clothes again...";
const BLUE = "<col=000080>", RED = "<col=800000>";
// Quest Helper's lines for "ask Vermundi for the clothes" and "have the clothes", as the journal sends them.
const QH_ASK_VERMUNDI = `${BLUE}I should ask ${RED}Vermundi${BLUE}, the owner of the ${RED}clothes stall${BLUE} in the`;
const QH_HAVE_CLOTHES = `${BLUE}I have the ${RED}exquisite clothes${BLUE} that the ${RED}sculptor${BLUE} needs. Now I`;
const QH_GIVE_AXE = `${BLUE}I must give the ${RED}restored battleaxe${BLUE} to ${RED}Riki${BLUE}, the ${RED}sculptor's`;

const quest = () => QuestRuntime.getRegisteredQuests().findLast((q) => q.key === "giant_dwarf");
const count = (f, id) => f.player.getInventory().getAmount(id);
const attr = (f, key, value) => f.player.setAttribute(`quest.giant_dwarf.${key}`, value);
const journal = (f) => QuestRuntime.journalWidgets(quest(), f.player)[1].staticChildren.map((line) => line.text);

function actor(t, { attributes = {}, items = [], at }) {
  const f = h.actor(t, { items, at });
  quest().setStage(f.player, 20);
  for (const [key, value] of Object.entries(attributes)) attr(f, key, value);
  return f;
}

async function ask(f, buy) {
  await h.talk(f, h.spawn(f, VERMUNDI, [2883, 10188, 0]));
  await h.until(f, "Welcome to my clothes stall");
  await h.finishChat(f);
  const options = h.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  if (!options.includes(ASK)) return false;
  await h.choose(f, ASK);
  await h.until(f, "I'll pay");
  await h.choose(f, buy ? "I'll pay." : "I won't pay.");
  await h.finishChat(f);
  h.ticks(f, 16); // the machine spins
  await h.finishChat(f);
  return true;
}

test("clothes lost after Vermundi made them: she makes them again for 200 coins", async (t) => {
  const f = actor(t, { attributes: { clothes: 5, machine: 2 }, items: [[COINS, 1000]], at: [2883, 10188, 0] });
  assert.equal(journal(f).some((line) => line.includes(QH_ASK_VERMUNDI)), true, "the journal asks for the clothes again");
  assert.equal(await ask(f, true), true);
  assert.equal(count(f, CLOTHES), 1);
  assert.equal(count(f, COINS), 800);
  assert.equal(journal(f).some((line) => line.includes(QH_HAVE_CLOTHES)), true, "and has them again");
});

test("not enough coins, or refusing to pay: no clothes, nothing taken", async (t) => {
  const poor = actor(t, { attributes: { clothes: 5, machine: 2 }, items: [[COINS, 50]], at: [2883, 10188, 0] });
  assert.equal(await ask(poor, true), true);
  assert.equal(count(poor, CLOTHES), 0);
  assert.equal(count(poor, COINS), 50);
  const refuses = actor(t, { attributes: { clothes: 5, machine: 2 }, items: [[COINS, 1000]], at: [2883, 10188, 0] });
  assert.equal(await ask(refuses, false), true);
  assert.equal(count(refuses, CLOTHES), 0);
  assert.equal(count(refuses, COINS), 1000);
});

test("no second set while the clothes are carried or after Riki has them", async (t) => {
  const carried = actor(t, { attributes: { clothes: 5, machine: 2 }, items: [[COINS, 1000], CLOTHES], at: [2883, 10188, 0] });
  assert.equal(await ask(carried, true), false);
  assert.equal(count(carried, CLOTHES), 1);
  const given = actor(t, { attributes: { clothes: 5, machine: 2, model: 1 }, items: [[COINS, 1000]], at: [2883, 10188, 0] });
  assert.equal(await ask(given, true), false);
  assert.equal(count(given, CLOTHES), 0);
  assert.equal(count(given, COINS), 1000);
});

const SANTIRI = 2357, ASK_AXE = "Yes, I'm looking for a particular battleaxe.", LOST_RESTORED = "I've lost that axe you repaired for me.";
const open = (f) => journal(f).filter((line) => line && !line.startsWith("<str>")).join(" ");

async function santiri(f) {
  await h.talk(f, h.spawn(f, SANTIRI, [2845, 10208, 0]));
  await h.until(f, "Welcome, human, to the Quality Weapons Shop");
  await h.finishChat(f);
  await h.choose(f, ASK_AXE);
  await h.finishChat(f, 80);
}

test("the restored axe lost: Santiri sends the player to Thurgo, who returns the sharpened axe, and the sapphires go on again", async (t) => {
  const f = actor(t, { attributes: { "axe-started": true, "fixed-axe": true }, items: [[SAPPHIRE, 3]], at: [2845, 10208, 0] });
  assert.equal(journal(f).some((line) => line.includes(QH_GIVE_AXE)), false, "the journal does not claim the axe is carried");
  assert.match(open(f), /original axe/);
  await santiri(f);
  assert.equal(count(f, AXE_RUSTY) + count(f, AXE_SHARP) + count(f, AXE_RESTORED), 0, "Santiri sends the player on, he does not give it");
  // The same player at Thurgo's forge in Asgarnia: a second actor carries the same quest state.
  const g = actor(t, { attributes: { "axe-started": true, "fixed-axe": true }, items: [[SAPPHIRE, 3]], at: [3000, 3145, 0] });
  await h.talk(g, h.spawn(g, THURGO, [3000, 3145, 0]));
  await h.choose(g, LOST_RESTORED);
  await h.finishChat(g, 40);
  assert.equal(count(g, AXE_SHARP), 1);
  assert.equal(count(g, AXE_RESTORED), 0, "not the restored axe: the sapphires have to be set again");
  assert.match(open(g), /three sapphires/);
  g.player.getSkillManager().setCurrentLevel(h.core.Skill.CRAFTING, 99);
  const inventory = g.player.getInventory();
  const sapphireSlot = inventory.getSlotForItemId(SAPPHIRE);
  const axeSlot = inventory.getSlotForItemId(AXE_SHARP);
  h.PM.emitItemOnItem({
    player: g.player,
    usedItem: inventory.get(sapphireSlot), usedItemId: SAPPHIRE, usedItemSlot: sapphireSlot,
    usedWithItem: inventory.get(axeSlot), usedWithItemId: AXE_SHARP, usedWithItemSlot: axeSlot,
    handled: false,
  });
  assert.equal(count(g, SAPPHIRE), 0);
  assert.equal(count(g, AXE_RESTORED), 1);
  assert.equal(count(g, AXE_SHARP), 0);
  assert.equal(journal(g).some((line) => line.includes(QH_GIVE_AXE)), true);
});

test("the rusty axe lost: Santiri gives another, and the journal follows what is carried", async (t) => {
  const f = actor(t, { attributes: { "axe-started": true }, at: [2845, 10208, 0] });
  assert.match(open(f), /original axe/);
  await santiri(f);
  assert.equal(count(f, AXE_RUSTY), 1);
  assert.doesNotMatch(open(f), /original axe/);
});


// The transcript's two refusals, played by a real ground click (a second set of clothes, a second axe).
const CLOTHES_REFUSAL = "You're not sure what those clothes are for, but you don't need them.";
const AXE_REFUSAL = "You already have King Alvis' axe.";

async function takeFromGround(t, f, itemId) {
  const at = f.player.getLocation();
  const pile = h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(itemId, 1));
  t.after(() => { if (!pile.isPendingRemoval()) h.core.ItemOnGroundManager.deregister(pile); });
  f.messages.length = 0;
  await f.connection.dispatch([{ type: "ground_item_action", itemId, x: at.getX(), y: at.getY(), option: "Take" }]);
  h.ticks(f, 4);
  return pile;
}
const said = (f, text) => f.messages.some((message) => message.text.includes(text));

test("a second set of clothes is not picked up while a set is carried; a player with none takes his own", async (t) => {
  const carried = actor(t, { attributes: { clothes: 5, machine: 2 }, items: [CLOTHES], at: [2883, 10188, 0] });
  const pile = await takeFromGround(t, carried, CLOTHES);
  assert.equal(count(carried, CLOTHES), 1);
  assert.equal(pile.isPendingRemoval(), false, "the set stays on the ground");
  assert.equal(said(carried, CLOTHES_REFUSAL), true);
  const none = actor(t, { attributes: { clothes: 5, machine: 2 }, at: [2883, 10188, 0] });
  await takeFromGround(t, none, CLOTHES);
  assert.equal(count(none, CLOTHES), 1);
  assert.equal(said(none, CLOTHES_REFUSAL), false);
});

for (const [name, carriedId] of [["rusty", AXE_RUSTY], ["sharpened", AXE_SHARP], ["with sapphires", AXE_SAPPHIRES], ["restored", AXE_RESTORED]]) {
  test(`a second axe is not picked up while the ${name} axe is carried; a player with none takes his own`, async (t) => {
    const carried = actor(t, { attributes: { "axe-started": true }, items: [carriedId], at: [2845, 10208, 0] });
    const pile = await takeFromGround(t, carried, carriedId === AXE_SHARP ? AXE_RUSTY : AXE_SHARP);
    assert.equal([AXE_RUSTY, AXE_SHARP, AXE_SAPPHIRES, AXE_RESTORED].reduce((sum, id) => sum + count(carried, id), 0), 1, "still one axe");
    assert.equal(pile.isPendingRemoval(), false, "the axe stays on the ground");
    assert.equal(said(carried, AXE_REFUSAL), true);
  });
}

test("a player with no axe picks up his own axe from the ground", async (t) => {
  const none = actor(t, { attributes: { "axe-started": true }, at: [2845, 10208, 0] });
  await takeFromGround(t, none, AXE_SHARP);
  assert.equal(count(none, AXE_SHARP), 1);
  assert.equal(said(none, AXE_REFUSAL), false);
});

const LEFT_BOOT = 5062, RIGHT_BOOT = 5063, EXQUISITE_BOOTS = 5064, BRONZE_DAGGER = 1205, PICK_UP_SOUND = 2582;
const PAIR = "You now have the perfect pair of boots to bring to the sculptor's model!";
const SIMILAR = "you already have one that looks similar";
const boots = (f) => [LEFT_BOOT, RIGHT_BOOT, EXQUISITE_BOOTS].map((id) => count(f, id));

/** A thief in Dromund's house with one boot, and Dromund looking away. */
function thief(t, held) {
  const f = actor(t, { attributes: { boots: 1 }, items: [held], at: [2838, 10220, 0] });
  t.mock.method(f.player.getPacketSender(), "sendSoundEffect");
  f.player.getSkillManager().setMaxLevel(h.core.Skill.THIEVING, 14).setCurrentLevel(h.core.Skill.THIEVING, 14);
  t.mock.method(Math, "random", () => 0.9);
  return f;
}

test("the second boot, either one, is picked up as any item is and makes the pair", async (t) => {
  for (const [boot, held] of [[LEFT_BOOT, RIGHT_BOOT], [RIGHT_BOOT, LEFT_BOOT]]) {
    const f = thief(t, held);
    await takeFromGround(t, f, boot);
    assert.deepEqual(boots(f), [0, 0, 1]);
    assert.equal(h.shown(f)?.text, PAIR);
    assert.ok(f.player.getPacketSender().sendSoundEffect.mock.calls.some((call) => call.arguments[0] === PICK_UP_SOUND), "the pick-up sound");
  }
});

test("a full inventory leaves the second boot lying there, and a second left boot is refused", async (t) => {
  const full = thief(t, RIGHT_BOOT);
  while (full.player.getInventory().getFreeSlots() > 0) full.player.getInventory().adds(BRONZE_DAGGER, 1);
  const pile = await takeFromGround(t, full, LEFT_BOOT);
  assert.deepEqual([boots(full), pile.isPendingRemoval()], [[0, 1, 0], false]);
  const second = thief(t, LEFT_BOOT);
  await takeFromGround(t, second, LEFT_BOOT);
  assert.deepEqual(boots(second), [1, 0, 0]);
  assert.equal(said(second, SIMILAR), true);
});
