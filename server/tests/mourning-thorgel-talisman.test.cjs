// Run after `yarn build`: node --test tests/mourning-thorgel-talisman.test.cjs
// Mourning's End Part II: handing Thorgel the last items on his list gives the death talisman.
// The conversation is played through ClientConnection.dispatch as decoded packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { startServer, stopServer, fixture, choose, nextLine, registeredQuest } = require("./helpers/npc-dialogue-event-entrypoints.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");

const LIST = "quest.mournings_end_part_ii.thorgel-list";
let core;
before(async () => { ({ core } = await startServer()); });
after(stopServer);

async function pick(f, text) {
  for (let i = 0; i < 20; i++) {
    const pending = MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      const n = pending.options.indexOf(text);
      assert.ok(n >= 0, `"${text}" in ${pending.options.join(" / ")}`);
      return choose(f, n + 1);
    }
    await nextLine(f);
  }
  assert.fail(`no menu with "${text}"`);
}

async function handIn(t, carried) {
  const f = fixture(t);
  const quest = registeredQuest("mournings_end_part_ii");
  quest.setStage(f.player, 8);
  const wanted = [I.ROPE, I.HAMMER];
  f.player.setAttribute(LIST, wanted.join(","));
  for (const id of wanted.slice(0, carried)) f.player.getInventory().adds(id, 1);
  const npc = core.NPC.create(NpcIdentifiers.THORGEL, new core.Location(1860, 4637));
  PM.emitCustomEvent("npc-dialogue:start", {
    player: f.player, npc, npcId: NpcIdentifiers.THORGEL, exact: true,
    variant: { page: "Mourning's End Part II", variant: "the-temple-of-light-retrieving-items-for-thorgel" },
  });
  await pick(f, "I've got some of them with me.");
  await pick(f, "Yeah sure.");
  for (let i = 0; i < 12 && f.player.getDialogueManager().getCurrent(); i++) await nextLine(f);
  const inventory = f.player.getInventory();
  return { talisman: inventory.getAmount(I.DEATH_TALISMAN), left: inventory.getAmount(I.ROPE) + inventory.getAmount(I.HAMMER), stage: quest.getStage(f.player) };
}

test("handing over everything gives the death talisman and moves the quest on", async (t) => {
  assert.deepEqual(await handIn(t, 2), { talisman: 1, left: 0, stage: 9 });
});

test("handing over part of the list takes those items and gives no talisman yet", async (t) => {
  assert.deepEqual(await handIn(t, 1), { talisman: 0, left: 0, stage: 8 });
});

const TURNED_IN = "quest.mournings_end_part_ii.thorgel-turned-in";
const ALTAR = 34823, BLACKENED_CRYSTAL = 10014;

/** Someone on the list stage whose list is one rope. */
function onTheList(t) {
  const f = fixture(t);
  f.quest = registeredQuest("mournings_end_part_ii");
  f.quest.setStage(f.player, 8);
  f.player.setAttribute(LIST, String(I.ROPE));
  f.items = f.player.getInventory();
  f.talismans = () => f.items.getAmount(I.DEATH_TALISMAN);
  f.wanted = () => {
    const done = String(f.player.getAttribute(TURNED_IN) ?? "").split(",");
    return String(f.player.getAttribute(LIST) ?? "").split(",").filter((id) => id && !done.includes(id)).map(Number);
  };
  f.handOver = async () => {
    PM.emitCustomEvent("npc-dialogue:start", {
      player: f.player, npc: core.NPC.create(NpcIdentifiers.THORGEL, new core.Location(1860, 4637)),
      npcId: NpcIdentifiers.THORGEL, exact: true,
      variant: { page: "Mourning's End Part II", variant: "the-temple-of-light-retrieving-items-for-thorgel" },
    });
    await pick(f, "I've got some of them with me.");
    await pick(f, "Yeah sure.");
    for (let i = 0; i < 12 && f.player.getDialogueManager().getCurrent(); i++) await nextLine(f);
  };
  f.use = async (itemId, objectId) => {
    const location = new core.Location(1859, 4638);
    const object = { getId: () => objectId, getLocation: () => location, getDefinition: () => ({ getName: () => "" }) };
    PM.emitItemOnObject({ player: f.player, itemId, objectId, object, location });
    for (let i = 0; i < 12 && f.player.getDialogueManager().getCurrent(); i++) await nextLine(f);
  };
  return f;
}

test("each finished list gives one death talisman; a lost one takes a new list, and the quest goes on", async (t) => {
  const f = onTheList(t);
  f.items.adds(I.ROPE, 1);
  await f.handOver();
  assert.equal(f.talismans(), 1);

  f.items.deleteNumber(I.DEATH_TALISMAN, 1);
  await f.handOver();
  assert.equal(f.talismans(), 0, "nothing was handed in for another");
  assert.equal(f.wanted().length, 50, "Thorgel wants a whole new list");

  for (let trip = 0; trip < 2; trip++) {
    assert.equal(f.talismans(), 0);
    for (const id of f.wanted().slice(0, 28)) f.items.adds(id, 1);
    await f.handOver();
  }
  assert.deepEqual([f.talismans(), f.quest.getStage(f.player)], [1, 9]);

  f.items.adds(I.NEWLY_MADE_CRYSTAL, 1);
  await f.use(I.NEWLY_MADE_CRYSTAL, ALTAR);
  assert.equal(f.quest.getStage(f.player), 10, "the crystal is charged");
  await f.use(I.NEWLY_MADE_CRYSTAL_2, BLACKENED_CRYSTAL);
  assert.equal(f.quest.getStage(f.player), 11, "and the temple sealed");
  PM.emitCustomEvent("npc-dialogue:start", {
    player: f.player, npc: core.NPC.create(NpcIdentifiers.ARIANWYN, new core.Location(2354, 3170)), npcId: NpcIdentifiers.ARIANWYN, exact: true,
    variant: { page: "Mourning's End Part II", variant: "informing-arianwyn" },
  });
  for (let i = 0; i < 30 && !f.quest.isComplete(f.player) && f.player.getDialogueManager().getCurrent(); i++) await nextLine(f);
  assert.ok(f.quest.isComplete(f.player), "Arianwyn hears of it");
});

test("with a full pack the talisman waits until there is room", async (t) => {
  const f = onTheList(t);
  f.player.setAttribute(LIST, String(I.IRON_NAILS)); // They stack, so handing one in frees no space.
  f.items.adds(I.IRON_NAILS, 5);
  f.items.adds(I.ROPE, 27);
  await f.handOver();
  assert.deepEqual([f.talismans(), f.items.getAmount(I.IRON_NAILS), f.quest.getStage(f.player)], [0, 4, 8]);
  f.items.deleteNumber(I.ROPE, 1);
  await f.handOver();
  assert.deepEqual([f.talismans(), f.items.getAmount(I.IRON_NAILS), f.quest.getStage(f.player)], [1, 4, 9]);
});
