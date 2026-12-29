// Run after `yarn build`: node --test tests/plague-city-mourner-wall-postquest.test.cjs
// Plague City: at the Ardougne wall gate (2557,3299), the Mourner (8970) talks from the
// wall variants (Transcript:Mourner (Plague City)): before/during the quest he guards the
// border, after completion the after-completion wall talk plays. Away from the wall the
// generic page talk stands (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "plague_city";

const MOURNER = 8970, STAGE_COMPLETE = 29;
const WALL_TILE = [2557, 3299, 0], WALL_PLAYER = [2557, 3298, 0];
const EAST_TILE = [2658, 3279, 0], EAST_PLAYER = [2658, 3278, 0];
before(() => h.setup([[2557, 3298], [2658, 3278]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage, npcTile, playerTile) {
  const f = h.actor(t, { at: playerTile, stage });
  const npc = h.spawn(f, MOURNER, npcTile);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), MOURNER);
  return h.converse(f, () => h.talk(f, npc));
}

test("at the wall after completion the Mourner gives the after-completion talk", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE, WALL_TILE, WALL_PLAYER);
  assert.ok(lines.some((line) => line.includes("What are you up to?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Do you have a problem traveller?")), JSON.stringify(lines));
});

test("at the wall before the quest the Mourner guards the border", async (t) => {
  const lines = await talk(t, 0, WALL_TILE, WALL_PLAYER);
  assert.ok(lines.some((line) => line.includes("Can I help you?")), JSON.stringify(lines));
});

test("control: away from the wall the generic Mourner talk stands", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE, EAST_TILE, EAST_PLAYER);
  assert.ok(lines.some((line) => line.includes("Do you have a problem traveller?")), JSON.stringify(lines));
});
