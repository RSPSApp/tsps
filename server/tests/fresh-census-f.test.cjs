// Run after `yarn build`: node --test tests/fresh-census-f.test.cjs
// Fresh-census group F: Murphy's on-deck talks while the trawler is in port
// (first-time reminder offer, then the keep-reminding line), and Bartak
// stopping ore smelting at his Dorgesh-Kaan furnace. Wiki/dump evidence
// (Transcript:Murphy, Transcript:Bartak); no recordings checked. Real
// dispatch, cache and map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

// The playable docked trawler's Murphy (10707) at his configured deck spawn
// (data/definitions/npc-spawns.json: 2671,3172, level 1); he never transforms
// into the instanced-copy forms 5609/5610, which keep their own deck route.
const MURPHY_DECK = 10707, MURPHY_TILE = [2671, 3172, 1], MURPHY_PLAYER = [2671, 3171, 1];
const MURPHY_COPY = 5609, COPY_TILE = [2013, 4825, 0], COPY_PLAYER = [2013, 4824, 0];
const BARTOK_FURNACE = 22721, FURNACE_TILE = [2710, 5277], FURNACE_PLAYER = [2710, 5276, 0];
const BRONZE_ORE = 440;
before(() => h.setup([[2671, 3172], [2013, 4825], [2710, 5277]], { definitions: true }));
after(() => h.teardown());

/** A fresh spawn can miss the first Talk-to dispatch (zone sync race); retry while nothing was delivered. */
async function talkDelivered(f, npc) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const lines = await h.converse(f, () => h.talk(f, npc));
    if (lines.length) return lines;
    h.ticks(f, 3);
  }
  return [];
}

async function assertDeckTalk(t, murphyId, tile, playerTile) {
  const f = h.actor(t, { at: playerTile, stage: 0 });
  const npc = h.spawn(f, murphyId, tile);
  const first = await talkDelivered(f, npc);
  assert.ok(first.some((line) => line.includes("The ship's ready to depart.")), JSON.stringify(first));
  assert.ok(first.some((line) => line.includes("would you like me to remind you how the trawler works")), JSON.stringify(first));
  const second = await talkDelivered(f, npc);
  assert.ok(second.some((line) => line.includes("would you like me to keep reminding you")), JSON.stringify(second));
}

test("Murphy 10707 on the docked deck in port: first talk offers the reminder, the next asks again", async (t) => {
  await assertDeckTalk(t, MURPHY_DECK, MURPHY_TILE, MURPHY_PLAYER);
});

test("Murphy's instanced-copy form 5609 still takes the deck talk", async (t) => {
  await assertDeckTalk(t, MURPHY_COPY, COPY_TILE, COPY_PLAYER);
});

test("Murphy's deck No suppresses the start panel at arrival (HUD kept); Yes restores it", async (t) => {
  const Sea = require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler");
  const Shared = require("../plugins/minigames/fishingtrawler/Shared.FishingTrawler");
  const startId = Shared.ids().interfaces.start;
  const hudId = Shared.ids().interfaces.overlay;

  async function deckPick(pick) {
    const f = h.actor(t, { at: MURPHY_PLAYER, stage: 0 });
    const npc = h.spawn(f, MURPHY_DECK, MURPHY_TILE);
    let lines = [];
    for (let attempt = 0; attempt < 4 && !lines.some((line) => line.includes("Info interface on?")); attempt++) {
      lines = await h.converse(f, () => h.talk(f, npc), [pick]);
      if (!lines.length) h.ticks(f, 3);
    }
    assert.ok(lines.some((line) => line.includes("Info interface on?")), JSON.stringify(lines));
    return f;
  }

  /** Sails a voyage with `f` aboard and returns the interfaces its arrival opened. */
  async function arriveSent(f) {
    const sent = { interfaces: [], subInterfaces: [] };
    const sender = f.player.getPacketSender();
    const sendInterface = sender.sendInterface.bind(sender);
    const sendSubInterface = sender.sendSubInterface.bind(sender);
    sender.sendInterface = (id) => { sent.interfaces.push(id); return sendInterface(id); };
    sender.sendSubInterface = (uid, id, layer) => { sent.subInterfaces.push(id); return sendSubInterface(uid, id, layer); };
    const voyage = Sea.launch([f.player]);
    assert.ok(voyage, "the voyage launches");
    h.ticks(f, Shared.DATA.timing.sailTicks + 3);
    sender.sendInterface = sendInterface;
    sender.sendSubInterface = sendSubInterface;
    voyage.end("sunk");
    h.ticks(f, 3);
    assert.equal(Sea.sea.voyage, null, "the voyage finishes before the next launch");
    return sent;
  }

  const noPanel = await arriveSent(await deckPick("No"));
  assert.ok(!noPanel.interfaces.includes(startId), "No: the start panel does not open");
  assert.ok(noPanel.subInterfaces.includes(hudId), "No: the voyage HUD still opens");

  const yesPanel = await arriveSent(await deckPick("Yes"));
  assert.ok(yesPanel.interfaces.includes(startId), "Yes: the start panel opens");
  assert.ok(yesPanel.subInterfaces.includes(hudId), "Yes: the voyage HUD opens");
});

/** Bartak's warning lines delivered to this actor so far. */
function bartakTexts(f) {
  return [...f.said.map((s) => s.text), ...f.messages.map((m) => m.text)];
}

/** Native item-on-furnace dispatch from the tile south of his furnace. */
async function useOnBartakFurnace(f, itemId) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0, "the item is carried");
  await h.dispatch(f, {
    type: "item_on_object", objectId: BARTOK_FURNACE, x: FURNACE_TILE[0], y: FURNACE_TILE[1],
    itemId, slot, widgetId: 149 << 16,
  });
  h.ticks(f, 8);
}

test("ore used on Bartak's furnace is stopped by his warning, ore kept", async (t) => {
  const f = h.actor(t, { at: FURNACE_PLAYER, stage: 0, items: [BRONZE_ORE] });
  h.ticks(f, 2);
  await useOnBartakFurnace(f, BRONZE_ORE);
  const texts = bartakTexts(f);
  assert.ok(texts.some((text) => text.includes("Get away from that furnace!")), JSON.stringify(texts));
  assert.equal(f.player.getInventory().getAmount(BRONZE_ORE), 1, "the ore was not smelted");
});

test("glassmaking at Bartak's furnace keeps the molten-glass menu, no warning", async (t) => {
  const { BUCKET_OF_SAND, SODA_ASH } = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: FURNACE_PLAYER, stage: 0, items: [BUCKET_OF_SAND, SODA_ASH] });
  h.ticks(f, 2);
  await useOnBartakFurnace(f, BUCKET_OF_SAND);
  const texts = bartakTexts(f);
  assert.ok(!texts.some((text) => text.includes("Get away from that furnace!")), JSON.stringify(texts));
  assert.ok(f.player.getCreationMenu(), "the molten-glass menu opened");
  assert.equal(f.player.getInventory().getAmount(BUCKET_OF_SAND), 1, "sand untouched by the warning");
});
