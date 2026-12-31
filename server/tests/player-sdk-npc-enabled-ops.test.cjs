// Run after `yarn build`: node --test tests/player-sdk-npc-enabled-ops.test.cjs
//
// An NPC with a per-NPC enabled-ops mask (NPC update bit 0x2, one byte straight after the mask) must not shift the SDK client
// scene's decode of the NPCs after it in the same NPC_INFO frame (the downed Colosseum bee swarm, the post-win Minimus).
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { encodeNpcSync, createNpcSyncState } = require("../dist/net/protocol/ClientProtocol");
const { NpcUpdateDecoder } = require("../plugins/player-sdk/client/mirror/Sync.PlayerSdk.js");

const TILE = { x: 1830, y: 3103, level: 0 };
const npc = (index, extra) => ({ ...TILE, index, typeId: 12808, rotation: 0, walkDirection: -1, runDirection: -1, ...extra });

function decode(npcs) {
  const frame = Buffer.from(encodeNpcSync(1, TILE, npcs, createNpcSyncState()));
  const body = frame.subarray(14); // 3-byte packet header + 11-byte NPC_INFO header
  return new NpcUpdateDecoder().decode(body, { localTileX: TILE.x, localTileY: TILE.y, level: 0, clientCycle: 0 });
}

test("an NPC's enabled-ops byte is read and the next NPC's blocks still decode", () => {
  const { updateBlocks } = decode([npc(9, { enabledOps: 4 }), npc(10, { interactionIndex: 5 })]);
  assert.equal(updateBlocks.get(9).enabledOps, 4);
  assert.equal(updateBlocks.get(10).faceEntity, 5);
});

test("enabled ops of 0 (a downed swarm: no ops) keep the stream aligned", () => {
  const { updateBlocks } = decode([npc(9, { enabledOps: 0 }), npc(10, { interactionIndex: 5 })]);
  assert.equal(updateBlocks.get(9).enabledOps, 0);
  assert.equal(updateBlocks.get(10).faceEntity, 5);
});

test("forceInteraction resends the same face entity that the wire would otherwise dedupe", () => {
  const state = createNpcSyncState(), decoder = new NpcUpdateDecoder();
  const read = (views) => {
    const frame = Buffer.from(encodeNpcSync(1, TILE, views, state));
    return decoder.decode(frame.subarray(14), { localTileX: TILE.x, localTileY: TILE.y, level: 0, clientCycle: 0 });
  };
  const base = npc(9, { interactionIndex: 5 });
  assert.equal(read([base]).updateBlocks.get(9).faceEntity, 5);
  assert.equal(read([base]).updateBlocks.get(9), undefined, "unchanged interaction is not resent");
  assert.equal(read([{ ...base, forceInteraction: true }]).updateBlocks.get(9).faceEntity, 5, "forced resend");
  assert.equal(read([base]).updateBlocks.get(9), undefined, "and the state is updated afterwards");
});
