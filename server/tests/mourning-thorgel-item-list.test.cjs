// Run after `yarn build`: node --test tests/mourning-thorgel-item-list.test.cjs
// Mourning's End Part II: Read on Thorgel's item list, and the slashed book he takes for the battered one.
// The window is rsprox_transcripts/243/960001.txt, ticks 4442 (ball of wool carried), 4455 (dropped) and 4569 (handed in).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { startServer, stopServer, fixture, choose, nextLine, registeredQuest } = require("./helpers/npc-dialogue-event-entrypoints.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");

const LIST = "quest.mournings_end_part_ii.thorgel-list", TURNED_IN = "quest.mournings_end_part_ii.thorgel-turned-in";
const WINDOW = 969, SLASHED = 1 << 2;
const TRIO = ["Agility arena ticket", "Slashed book", "Dusty key"];
const FIXED = ["Rope", "Spade", "Iron pickaxe", "Iron axe", "Knife", "Plank", "Pie dish", "Potatoes(10)", "Pot of flour", "Bucket of milk",
  "Ball of wool", "Oak logs", "Chisel", "Shears", "Needle", "Thread", "Cooked meat", "Iron nails", "Unicorn horn dust", "Bronze bar",
  "White berries", "Hammer", "Potato cactus", "Skull", "Babydragon bones", "Facemask", "Pure essence", "Lobster pot", "Fishing rod",
  "Tinderbox", "Lockpick", "Bronze med helm", "White apron", "Jug of wine", "Kebab", "Leather boots", "Swamp paste", "Redberries",
  "Cheese", "Vial of water", "Flax", "Gold ring", "Egg", "Leather gloves", "Cake tin", "Necklace mould", "Rotten tomato"];
const text = (names) => names.map((name) => `${name}<br><br>`).join("");
let core;
before(async () => { ({ core } = await startServer()); });
after(stopServer);

function listed(t, { slashed = true } = {}) {
  const f = fixture(t);
  registeredQuest("mournings_end_part_ii").setStage(f.player, 8);
  registeredQuest("elemental_workshop_i").setStage(f.player, slashed ? SLASHED | 2 : 2);
  f.items = f.player.getInventory();
  f.items.adds(I.ITEM_LIST, 1);
  return f;
}

/** Read as the client sends it; the window's text. */
async function read(f) {
  const sender = f.player.getPacketSender(), seen = [];
  for (const [name, note] of [["sendString", (line, id) => ["text", id, line]], ["sendInterface", (id) => ["open", id]]]) {
    const real = sender[name];
    sender[name] = function (...args) { seen.push(note(...args)); return real.apply(this, args); };
  }
  await f.connection.dispatch([{ type: "inventory_action", slot: f.items.getItems().findIndex((item) => item.getId() === I.ITEM_LIST), itemId: I.ITEM_LIST, widgetId: 3214, option: "Read" }]);
  f.connection.processTurnPackets();
  delete sender.sendString;
  delete sender.sendInterface;
  const shown = seen.filter(([, id]) => id >> 16 === WINDOW || id === WINDOW);
  assert.deepEqual(shown.map(([kind, id]) => [kind, id]), [["text", (WINDOW << 16) | 5], ["open", WINDOW]]);
  return shown[0][2];
}
async function pick(f, wanted) {
  for (let i = 0; i < 20; i++) {
    const pending = MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      const n = pending.options.indexOf(wanted);
      assert.ok(n >= 0, `"${wanted}" in ${pending.options.join(" / ")}`);
      return choose(f, n + 1);
    }
    await nextLine(f);
  }
  assert.fail(`no menu with "${wanted}"`);
}

function talk(f) {
  PM.emitCustomEvent("npc-dialogue:start", {
    player: f.player, npc: core.NPC.create(NpcIdentifiers.THORGEL, new core.Location(1860, 4637)), npcId: NpcIdentifiers.THORGEL, exact: true,
    variant: { page: "Mourning's End Part II", variant: "the-temple-of-light-retrieving-items-for-thorgel" },
  });
}

async function handOver(f) {
  talk(f);
  await pick(f, "I've got some of them with me.");
  await pick(f, "Yeah sure.");
  for (let i = 0; i < 12 && f.player.getDialogueManager().getCurrent(); i++) await nextLine(f);
}

/** The recorded player's rolls: the first of each trio, with the book in the middle. */
async function recordedList(f) {
  await read(f); // rolls a list
  const fixed = String(f.player.getAttribute(LIST)).split(",").slice(3);
  f.player.setAttribute(LIST, [I.AGILITY_ARENA_TICKET, I.BATTERED_BOOK, I.DUSTY_KEY, ...fixed].join(","));
}

test("the list reads as recorded: all 50, a carried item struck through, a handed-in one left out", async (t) => {
  const f = listed(t);
  await recordedList(f);
  assert.equal(await read(f), text([...TRIO, ...FIXED]), "tick 4455");
  f.items.adds(I.BALL_OF_WOOL, 1);
  assert.equal(await read(f), text([...TRIO, ...FIXED.map((name) => (name === "Ball of wool" ? "<str>Ball of wool</str>" : name))]), "tick 4442");
  await handOver(f);
  assert.equal(f.items.getAmount(I.BALL_OF_WOOL), 0);
  assert.equal(await read(f), text([...TRIO, ...FIXED.filter((name) => name !== "Ball of wool")]), "tick 4569");
});

test("a list saved in the old order reads in the recorded one", async (t) => {
  const f = listed(t);
  f.player.setAttribute(LIST, [I.ROTTEN_TOMATO, I.BALL_OF_WOOL, I.ROPE, I.JAIL_KEY].join(","));
  assert.equal(await read(f), text(["Jail key", "Rope", "Ball of wool", "Rotten tomato"]));
});

test("reading again keeps the same list", async (t) => {
  const f = listed(t);
  assert.equal(await read(f), await read(f));
});

test("Thorgel wants the slashed book from a player who has slashed theirs, and the battered one from others", async (t) => {
  for (const [slashed, name, wanted, other] of [[true, "Slashed book", I.SLASHED_BOOK, I.BATTERED_BOOK], [false, "Battered book", I.BATTERED_BOOK, I.SLASHED_BOOK]]) {
    const f = listed(t, { slashed });
    f.player.setAttribute(LIST, [I.BATTERED_BOOK, I.ROPE].join(","));
    assert.equal(await read(f), text([name, "Rope"]));
    f.items.adds(wanted, 1);
    f.items.adds(other, 1);
    await handOver(f);
    assert.deepEqual([f.items.getAmount(wanted), f.items.getAmount(other)], [0, 1], name);
    assert.equal(await read(f), text(["Rope"]));
  }
});

test("a battered book handed in before the player slashed one stays handed in", async (t) => {
  const f = listed(t);
  f.player.setAttribute(LIST, [I.BATTERED_BOOK, I.ROPE].join(","));
  f.player.setAttribute(TURNED_IN, String(I.BATTERED_BOOK));
  assert.equal(await read(f), text(["Rope"]));
});

test("his question menu still says Battered book for the slashed one (tick 4476)", async (t) => {
  const f = listed(t);
  f.player.setAttribute(LIST, [I.AGILITY_ARENA_TICKET, I.BATTERED_BOOK, I.DUSTY_KEY, I.ROPE].join(","));
  talk(f);
  await pick(f, "What do you need all this stuff for?");
  await pick(f, "So why do you want the Battered book?");
});
