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
