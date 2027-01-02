// Run after `yarn build`: node --test tests/giant-dwarf-thurgo-iron-bar.test.cjs
// The Giant Dwarf: a player who has given Thurgo his pie and comes back with the iron bar. The OSRS Wiki's transcript
// has it as "Talking to Thurgo after being asked for an iron bar": "Can you repair that axe now?" - "Do you have a bar
// of iron for me?", with no second pie. Real packets, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

before(h.boot);
after(h.shutdown);

const THURGO = 4733, FORGE = [3000, 3145, 0], IRON_BAR = 2351;
const AXE_RUSTY = 5056, AXE_SHARP = 5057, AXE_SAPPHIRES = 5058, AXE_RESTORED = 5059;
const REPAIR = "Can you repair that axe now?", HELP = "Can you help me with this ancient axe?";

const quest = () => QuestRuntime.getRegisteredQuests().findLast((q) => q.key === "giant_dwarf");
const count = (f, id) => f.player.getInventory().getAmount(id);
const options = (f) => h.MultiChatboxPrompt.getPending(f.player)?.options ?? [];

async function atThurgo(t, items, attributes = { pie: true }) {
  const f = h.actor(t, { items, at: FORGE });
  quest().setStage(f.player, 20);
  for (const [key, value] of Object.entries({ "axe-started": true, ...attributes })) {
    f.player.setAttribute(`quest.giant_dwarf.${key}`, value);
  }
  await h.talk(f, h.spawn(f, THURGO, FORGE));
  await h.finishChat(f);
  return f;
}

for (const [name, axe, repaired] of [["rusty", AXE_RUSTY, AXE_SHARP], ["sapphire", AXE_SAPPHIRES, AXE_RESTORED]]) {
  test(`back with the iron bar, the ${name} axe is repaired without a second pie`, async (t) => {
    const f = await atThurgo(t, [axe, IRON_BAR]);
    assert.ok(options(f).includes(REPAIR), JSON.stringify(options(f)));
    await h.choose(f, REPAIR);
    await h.finishChat(f, 80);
    h.ticks(f, 6); // he works with the screen dark
    await h.finishChat(f, 80);
    assert.equal(count(f, axe), 0);
    assert.equal(count(f, repaired), 1);
    assert.equal(count(f, IRON_BAR), 0);
    assert.ok(options(f).includes("Return to Keldagrim immediately."), JSON.stringify(options(f)));
  });
}

test("back without one, he sends the player for it and keeps nothing", async (t) => {
  const f = await atThurgo(t, [AXE_RUSTY]);
  await h.choose(f, REPAIR);
  await h.until(f, "Better go get one then, huh?");
  assert.equal(count(f, AXE_RUSTY), 1);
});

test("before the pie he is still asked for help first", async (t) => {
  const f = await atThurgo(t, [AXE_RUSTY, IRON_BAR], {});
  assert.ok(options(f).includes(HELP), JSON.stringify(options(f)));
  assert.ok(!options(f).includes(REPAIR));
});
