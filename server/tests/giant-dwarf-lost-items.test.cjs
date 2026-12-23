// Run after `yarn build`: node --test tests/giant-dwarf-lost-items.test.cjs
// The Giant Dwarf's quest items can be lost (dropped, destroyed, left on a grave). Real client packets through the
// shared harness, real dialogue and real inventory. The OSRS Wiki's Exquisite clothes page: "If they are lost, they can
// be obtained from Vermundi for 200 coins." Its Dwarven battleaxe page: "Thurgo will supply you with another axe if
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
