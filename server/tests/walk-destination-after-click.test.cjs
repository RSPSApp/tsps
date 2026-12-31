// Run after `yarn build`: node --test tests/walk-destination-after-click.test.cjs
//
// A click on the world makes the client mark the clicked tile as the walk's destination: the minimap's flag and "Highlight
// destination tile" (docs/settings.md). A click that walks nowhere gets the destination the player really has, or none, by
// the end of their turn. Real clicks as the client sends them, every plugin loaded, the packets to the client read.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { encodeDestination } = require("../dist/net/protocol/ClientProtocol");

const HOME = [3222, 3218, 0], NONE = [0, 0], MAN = 3106;
const BOOTH = { id: 18491, x: 3208, y: 3221, z: 2 }; // Lumbridge Castle's bank
const PACKET = encodeDestination(1, 1);
const HEADER = PACKET.length - 4;
let core;

const ANIMATOR = { id: 23955, x: 2851, y: 3536 }; // Warriors' Guild

before(async () => { ({ core } = await boss.start([HOME, [BOOTH.x, BOOTH.y], [ANIMATOR.x, ANIMATOR.y]])); });
after(() => boss.stop());

/** A walking player with every destination their client gets in `destinations`. */
function player(t, at = HOME) {
  const it = boss.player(t, at);
  it.setRunning(false);
  const session = it.getSession(), send = session.sendClientPacket.bind(session);
  // As a real connection sets it.
  session.setTurnPacketProcessor(() => it.client.processTurnPackets(), undefined, undefined, () => it.client.holdsWorldClick());
  it.destinations = [];
  session.sendClientPacket = (frame) => {
    if (frame[0] === PACKET[0] && frame.length === PACKET.length) it.destinations.push([frame.readUInt16BE(HEADER), frame.readUInt16BE(HEADER + 2)]);
    return send(frame);
  };
  boss.tick(2);
  it.destinations.length = 0;
  return it;
}
const walk = (it, worldX, worldY) => boss.send(it, { type: "move", worldX, worldY, modifierFlags: 0, run: false });
/** The destinations sent in the next `ticks`, tick by tick. */
const next = (it, ticks = 1) => Array.from({ length: ticks }, () => {
  it.destinations.length = 0;
  boss.tick(1);
  return it.destinations.slice();
});
const where = (it) => [it.getLocation().getX(), it.getLocation().getY()];

function npcBeside(t, it) {
  const npc = core.NPC.create(MAN, it.getLocation().transform(1, 0));
  npc.getMovementQueue().setBlockMovement(true);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  boss.tick(1);
  return npc;
}

test("a walk gets its destination once, and none on arrival", async (t) => {
  const it = player(t);
  await walk(it, 3225, 3218);
  assert.deepEqual(next(it, 5), [[[3225, 3218]], [], [NONE], [], []]);
});

test("a click on an NPC beside the player leaves no destination", async (t) => {
  const it = player(t);
  const npc = npcBeside(t, it);
  for (const again of [1, 2]) {
    await boss.send(it, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    assert.deepEqual(next(it, 2), [[NONE], []], `click ${again}`);
  }
  assert.deepEqual(where(it), [3222, 3218]);
});

test("a click on an object beside the player leaves no destination", async (t) => {
  const it = player(t, [BOOTH.x, BOOTH.y - 1, BOOTH.z]);
  await boss.send(it, { type: "object_option", id: BOOTH.id, x: BOOTH.x, y: BOOTH.y, clickType: 1 });
  assert.deepEqual(next(it, 2), [[NONE], []]);
});

test("a click on the player's own tile, while frozen or in a scene's hold leaves no destination", async (t) => {
  const it = player(t);
  await walk(it, 3222, 3218);
  assert.deepEqual(next(it, 2), [[NONE], []], "own tile");
  it.getMovementQueue().setBlockMovement(true);
  await walk(it, 3226, 3218);
  assert.deepEqual(next(it, 2), [[NONE], []], "held");
  it.getMovementQueue().setBlockMovement(false);
  it.getTimers().registers(core.TimerKey.FREEZE, 20);
  await walk(it, 3226, 3218);
  assert.deepEqual(next(it, 2), [[NONE], []], "frozen");
  assert.deepEqual(where(it), [3222, 3218]);
});

test("a second click on the same tile keeps the destination, one on an NPC beside the player ends it", async (t) => {
  const it = player(t);
  await walk(it, 3222, 3224);
  assert.deepEqual(next(it), [[[3222, 3224]]]);
  await walk(it, 3222, 3224);
  assert.deepEqual(next(it).flat().at(-1), [3222, 3224]);
  const npc = npcBeside(t, it);
  await boss.send(it, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  assert.deepEqual(next(it).flat().at(-1), NONE);
});

test("a click held until an animation ends keeps its tile until then, one dropped by a scene doesn't", async (t) => {
  const it = player(t);
  it.getCombat().setAnimationStall(3);
  await walk(it, 3226, 3218);
  assert.deepEqual(next(it, 2), [[], []], "held");
  assert.deepEqual(next(it, 2).flat()[0], [3226, 3218], "and then walked");
  boss.tick(5);
  it.getCombat().holdFullStall(false);
  await walk(it, 3222, 3218);
  assert.deepEqual(next(it, 2), [[NONE], []], "dropped");
  it.getCombat().releaseFullStall();
  assert.deepEqual(where(it), [3226, 3218]);
});

test("a click that starts an animation itself is answered at once", async (t) => {
  const it = player(t, [ANIMATOR.x, ANIMATOR.y + 1]);
  const { BLACK_FULL_HELM, BLACK_PLATEBODY, BLACK_PLATELEGS } = core.ItemIdentifiers;
  for (const id of [BLACK_FULL_HELM, BLACK_PLATEBODY, BLACK_PLATELEGS]) it.getInventory().adds(id, 1);
  await boss.send(it, { type: "object_option", id: ANIMATOR.id, x: ANIMATOR.x, y: ANIMATOR.y, clickType: 1 });
  assert.deepEqual(next(it), [[NONE]]);
  assert.equal(it.getCombat().isAnimationStalled(), true, "locked by the animation");
});

test("without a click nothing is sent", (t) => {
  const it = player(t);
  assert.deepEqual(next(it, 3), [[], [], []]);
});
