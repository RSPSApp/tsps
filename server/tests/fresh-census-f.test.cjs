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

test("smelting at Bartak's furnace is stopped by his warning, ore kept", async (t) => {
  const f = h.actor(t, { at: FURNACE_PLAYER, stage: 0, items: [BRONZE_ORE] });
  h.ticks(f, 2);
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const object = MapObjects.getObjectsAt(new h.core.Location(FURNACE_TILE[0], FURNACE_TILE[1], 0))[0];
  assert.ok(object, "Bartak's furnace is present at his tile");
  h.spawn(f, 2294, [2708, 5275, 0]);
  const Smelting = require("../plugins/skills/smithing/Smelting.Smithing");
  Smelting.useOnFurnace({
    player: f.player, itemId: BRONZE_ORE, objectId: BARTOK_FURNACE, object,
    definition: object.getDefinition(), location: new h.core.Location(FURNACE_TILE[0], FURNACE_TILE[1], 0), handled: false,
  });
  h.ticks(f, 4);
  const texts = [...f.said.map((s) => s.text), ...f.messages.map((m) => m.text)];
  assert.ok(texts.some((text) => text.includes("Get away from that furnace!")), JSON.stringify(texts));
  assert.equal(f.player.getInventory().getAmount(BRONZE_ORE), 1, "the ore was not smelted");
});
