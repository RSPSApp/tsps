// Run after `yarn build`: node --test tests/myreques-rest.test.cjs
// Myreque's Rest, the inn of Burgh de Rott after The Blood Moon Rises: Veliaf Hurtz keeps the bar and Dr Harlow has
// moved there from the Blue Moon Inn (Wiki, Veliaf Hurtz 15304652, Dr Harlow 15388169 and their transcripts). The cache
// shows both only at myq6 178, where it hides the Dr Harlow of Varrock. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VELIAF = 15876, HARLOW = 16276, VARROCK_HARLOW = 3480;
const MYQ6 = 15464;
const TALK_TO = 1, TRADE = 3;
const TOMES = [9656, 9657, 9658];
const WELCOME = "Veliaf Hurtz: Well met, [player name]. Fancy a drink?";
const spawns = require("../data/definitions/npc-spawns.json");
let core;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3494, 3227]]);
  core = h.core;
});
after(() => h.teardown());

const spawnOf = (id) => {
  const rows = spawns.filter((spawn) => spawn.id === id);
  assert.equal(rows.length, 1, `one spawn of ${id}`);
  return rows[0];
};

/** A player beside `id`'s spawn in the inn with The Blood Moon Rises complete, and `done` too. */
function actor(t, id, { done = [], attributes = {} } = {}) {
  const { x, y, level } = spawnOf(id);
  const f = h.actor(t, { stage: h.quest().completionValue, at: [x + 1, y, level], done, attributes });
  f.npc = h.spawn(f, id, [x, y, level]);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  f.player.getPacketSender().sendInterfaceRemoval(); // the completion scroll
  return f;
}
const talk = async (f, picks = []) => (await h.converse(f, () => h.talk(f, f.npc, TALK_TO), picks))
  .map((line) => line.replaceAll(f.player.getUsername(), "[player name]").replace(/Fairy\d+/g, "[player name]"));

test("the inn shows Veliaf and Dr Harlow only after the quest, and Varrock's Dr Harlow only before", () => {
  const shown = (id, value) => core.CacheDefinitions.resolveNpc(id, { getVarbit: (varbit) => (varbit === MYQ6 ? value : 0), getVarp: () => 0 })?.id;
  for (const value of [0, 176]) assert.deepEqual([VELIAF, HARLOW, VARROCK_HARLOW].map((id) => shown(id, value)), [undefined, undefined, 16277]);
  assert.deepEqual([VELIAF, HARLOW, VARROCK_HARLOW].map((id) => shown(id, 178)), [15879, 16277, undefined]);
  assert.equal(spawnOf(VELIAF).direction, 6, "north, toward the bar");
  for (const id of [VELIAF, HARLOW]) {
    const { x, y, level } = spawnOf(id);
    assert.equal(core.RegionManager.blocked(new core.Location(x, y, level), null), false, `${id} stands on free floor`);
  }
});

test("a completed quest sends the value that shows them", (t) => {
  const f = actor(t, VELIAF);
  assert.equal(f.player.getPacketSender().getVarbit(MYQ6), 178);
});

for (const done of [[], ["darkness_of_hallowvale", "in_search_of_the_myreque", "sins_of_the_father"]]) {
  test(`Veliaf has his bar talk${done.length ? " after his older quests too" : ""}`, async (t) => {
    const f = actor(t, VELIAF, { done, attributes: { "darkness-of-hallowvale:tome-chapters": 3 } });
    const said = await talk(f, ["No thanks."]);
    assert.equal(said[0], WELCOME);
    assert.equal(said.at(-1), "Veliaf Hurtz: Fair enough.");
    assert.ok(!f.calls.some(({ name, args }) => name === "sendString" && args[0] === "null"), "his name, not his spawn's");
  });
}

test("Veliaf's Trade opens Myreque's Rest", async (t) => {
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const opened = [];
  const open = ShopManager.open;
  t.mock.method(ShopManager, "open", function (player, shopId, ...rest) { opened.push(shopId); return open.call(this, player, shopId, ...rest); });
  const f = actor(t, VELIAF);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: TRADE }]);
  h.ticks(f, 4);
  assert.deepEqual(opened, [1420]);
});

test("Veliaf replaces a lost Tome of Experience first (ours: the order), then has his bar talk", async (t) => {
  const f = actor(t, VELIAF, { done: ["darkness_of_hallowvale"], attributes: { "darkness-of-hallowvale:tome-chapters": 1 } });
  for (const id of TOMES) f.player.getInventory().deleteNumber(id, 1);
  assert.deepEqual(await talk(f), [
    "Veliaf Hurtz: Well met!",
    "PLAYER: I've lost my Tome of Experience.",
    "Veliaf Hurtz: Hmm, okay, let's see if I have another one for you... Ah, here we go!",
  ]);
  assert.deepEqual(TOMES.map((id) => f.player.getInventory().getAmount(id)), [0, 1, 0], "at its charge");
  assert.equal((await talk(f))[0], WELCOME);
});

for (const done of [[], ["vampyre_slayer"]]) {
  test(`Dr Harlow says what he does in Morytania${done.length ? " after Vampyre Slayer too" : ""}`, async (t) => {
    const said = await talk(actor(t, HARLOW, { done }));
    assert.equal(said[0], "PLAYER: Dr Harlow? What are you doing here?");
    assert.equal(said.at(-1), "PLAYER: I see...");
  });
}
