"use strict";

// Decoders for the frames the server sends a client, applied to the mirror (ClientView). A decoder reads the bytes of one
// frame exactly as the real client does (client/network/packet/ServerBinaryDecoder.ts); a frame it does not know is ignored.
// Round-tripped against the real encoders in tests/player-sdk-packet-roundtrip.test.cjs.

const GROUND_ITEMS = 54;
const GROUND_ITEMS_DELTA = 55;
const GROUND_ITEM_BYTES = 34;

/** The payload of a frame with a two-byte length (opcode, length hi, length lo, payload). */
function shortPayload(frame) {
  return frame.subarray(3, 3 + ((frame[1] << 8) | frame[2]));
}

function readStack(buffer, at) {
  const ownership = buffer[at + 32];
  const createdTick = buffer.readInt32BE(at + 15);
  const privateUntil = buffer.readInt32BE(at + 19);
  const expires = buffer.readInt32BE(at + 23);
  const ownerId = buffer.readInt32BE(at + 27);
  return {
    id: buffer.readInt32BE(at), itemId: buffer.readUInt16BE(at + 4), quantity: buffer.readInt32BE(at + 6),
    x: buffer.readUInt16BE(at + 10), y: buffer.readUInt16BE(at + 12), level: buffer[at + 14],
    createdTick: createdTick >= 0 ? createdTick : undefined,
    privateUntilTick: privateUntil > 0 ? privateUntil : undefined,
    expiresTick: expires > 0 ? expires : undefined,
    ownerId: ownerId >= 0 ? ownerId : undefined,
    isPrivate: buffer[at + 31] !== 0,
    ownership: ownership === 1 || ownership === 2 || ownership === 3 ? ownership : 0,
    enabledOps: buffer[at + 33] & 0x1f,
  };
}

/** Applies one frame to `state.ground` (a Map of stack id to stack). Returns true when it was a ground-item frame. */
function applyGround(state, frame) {
  const opcode = frame[0];
  if (opcode !== GROUND_ITEMS && opcode !== GROUND_ITEMS_DELTA) return false;
  const body = shortPayload(frame);
  let at = 4; // after the serial
  const count = body.readUInt16BE(at);
  at += 2;
  const stacks = [];
  for (let i = 0; i < count; i++, at += GROUND_ITEM_BYTES) stacks.push(readStack(body, at));
  if (opcode === GROUND_ITEMS) {
    state.ground.clear(); // a snapshot is the whole region
    for (const stack of stacks) state.ground.set(stack.id, stack);
    return true;
  }
  const removes = body.readUInt16BE(at);
  at += 2;
  for (let i = 0; i < removes; i++, at += 4) state.ground.delete(body.readInt32BE(at));
  for (const stack of stacks) state.ground.set(stack.id, stack);
  return true;
}

module.exports = { applyGround, GROUND_ITEMS, GROUND_ITEMS_DELTA };
