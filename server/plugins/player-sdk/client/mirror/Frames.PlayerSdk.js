"use strict";

// Decoders for the frames the server sends a client, applied to the mirror (ClientView). A decoder reads the bytes of one
// frame exactly as the real client does (client/network/packet/ServerBinaryDecoder.ts); a frame it does not know is ignored.
// Round-tripped against the real encoders in tests/player-sdk-packet-roundtrip.test.cjs.

const GROUND_ITEMS = 54;
const GROUND_ITEMS_DELTA = 55;
const GROUND_ITEM_BYTES = 34;

/** The characters of bytes 0x80 to 0x9f in CP1252, in which the server writes its strings (util/ClientText.ts). */
const CP1252_HIGH = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
const fromCp1252 = (bytes) => Buffer.from(bytes).toString("latin1").replace(/[\x80-\x9f]/g, (char) => CP1252_HIGH[char.charCodeAt(0) - 0x80]);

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

const CHAT_MESSAGE = 120;
/**
 * The chat types a chat frame carries that the mirror names (the client's chat types, as rsprox names them): game
 * messages (0) and the notices sent as game messages on their own types (11 friends chat notification, 30 friend
 * notification, which this server sends the friends channel setup notice on); public chat (1 modchat, 2 publicchat, 90/91 autochat); private messages (3 private, 7 mod private, 6 the
 * player's own sent line); friends chat (9); clan and guest clan chat (41, 44); and trade and duel requests (101, 103),
 * which the client makes clickable to answer the player.
 */
const CHAT_KINDS = {
  0: "game", 11: "game", 30: "game",
  1: "public", 2: "public", 90: "public", 91: "public",
  3: "private", 7: "private", 6: "private_out",
  9: "channel", 41: "clan", 44: "clan",
  101: "request", 103: "request",
};

/**
 * A chat line (CHAT_MESSAGE: text, chat type, from, channel prefix, the speaker's index), as the client decodes it, or null for
 * another frame. `kind` is "game", "typed" (a game line on another chat type), "public", "private", "private_out" (one this
 * player sent), "request" (a trade or duel request), "channel" (the friends chat), or "clan" (any line with a channel prefix:
 * a clan's, a guest's, a group's).
 */
function decodeChat(frame) {
  if (frame[0] !== CHAT_MESSAGE) return null;
  const body = shortPayload(frame);
  let at = 0;
  const text = () => {
    const end = body.indexOf(0, at);
    const value = fromCp1252(body.subarray(at, end < 0 ? body.length : end));
    at = end < 0 ? body.length : end + 1;
    return value;
  };
  const line = text();
  const chatType = body[at++];
  const from = text();
  const prefix = text();
  const fromIndex = at + 2 <= body.length ? body.readUInt16BE(at) : 0xffff;
  const kind = prefix && chatType !== 9 ? "clan" : (CHAT_KINDS[chatType] ?? "typed");
  return { kind, chatType, text: line, from: from || null, channel: prefix || null, fromIndex: fromIndex === 0xffff ? -1 : fromIndex };
}

const CLAN_SETTINGS_FULL = 124;
const CLAN_CHANNEL_FULL = 125;
const CLAN_CHANNEL_DELTA = 126;
const CLAN_SETTINGS_DELTA = 127;

/** A reader over one payload, as the client reads it: big-endian, strings ended by a zero byte (CP1252). */
function reader(body) {
  let at = 0;
  return {
    u8: () => body[at++],
    i8: () => body.readInt8(at++),
    i16: () => { const value = body.readInt16BE(at); at += 2; return value; },
    u16: () => { const value = body.readUInt16BE(at); at += 2; return value; },
    i32: () => { const value = body.readInt32BE(at); at += 4; return value; },
    str: () => { const end = body.indexOf(0, at); const value = fromCp1252(body.subarray(at, end < 0 ? body.length : end)); at = end < 0 ? body.length : end + 1; return value; },
  };
}

/**
 * The clan frames (CLAN_SETTINGS_FULL / _DELTA, CLAN_CHANNEL_FULL / _DELTA), applied to `state.clans[clanType]` as
 * `{ settings, channel }`: settings { name, ownerSlot, members: [{ name, rank, muted, extraInfo }], vars: { id: value } }, channel
 * { name, users: [{ name, rank, world }] }; a full frame with no clan clears it. True when the frame was one of them.
 */
function applyClan(state, frame) {
  const opcode = frame[0];
  if (opcode < CLAN_SETTINGS_FULL || opcode > CLAN_SETTINGS_DELTA) return false;
  const read = reader(shortPayload(frame));
  const type = read.u8();
  const clan = (state.clans[type] ??= { settings: null, channel: null });
  if (opcode === CLAN_SETTINGS_FULL) {
    if (!read.u8()) { clan.settings = null; return true; }
    read.i32(); read.i32(); // update number, creation time
    const name = read.str();
    read.u8(); read.i8(); read.i8(); // guests, talk rank, kick rank
    const ownerSlot = read.i16();
    read.i16(); // the replacement owner
    const members = Array.from({ length: read.u16() }, () => { const member = { name: read.str(), rank: read.i8(), muted: read.u8() === 1, extraInfo: read.i32() }; read.u16(); return member; });
    const banned = read.u16();
    for (let i = 0; i < banned; i++) read.str();
    const vars = {};
    for (let i = read.u16(); i > 0; i--) { const id = read.u16(); vars[id] = read.i32(); }
    clan.settings = { name, ownerSlot, members, vars };
  } else if (opcode === CLAN_CHANNEL_FULL) {
    if (!read.u8()) { clan.channel = null; return true; }
    read.i32(); read.i32(); // key, update number
    const name = read.str();
    read.u8(); read.u8();
    const users = Array.from({ length: read.u16() }, () => ({ name: read.str(), rank: read.i8(), world: read.u16() }));
    clan.channel = { name, users };
  } else if (opcode === CLAN_CHANNEL_DELTA) {
    read.i32(); read.i32();
    for (let i = read.u16(); i > 0 && clan.channel; i--) {
      if (read.u8() === 1) clan.channel.users.push({ name: read.str(), rank: read.i8(), world: read.u16() });
      else clan.channel.users.splice(read.u16(), 1);
    }
  } else {
    read.i32();
    const members = clan.settings?.members ?? [];
    for (let i = read.u16(); i > 0; i--) {
      const kind = read.u8();
      if (kind === 1) { const name = read.str(); read.u16(); members.push({ name, rank: 0, muted: false, extraInfo: 0 }); }
      else if (kind === 2) members.splice(read.u16(), 1);
      else if (kind === 3) { const member = members[read.u16()]; const rank = read.i8(); if (member) member.rank = rank; }
      else if (kind === 4) { const member = members[read.u16()]; const muted = read.u8() === 1; if (member) member.muted = muted; }
      else if (kind === 5) {
        const member = members[read.u16()]; const value = read.i32(); const start = read.u8(); const end = read.u8();
        if (member) { const width = end - start + 1; const mask = (width >= 32 ? -1 : ((1 << width) - 1)) << start; member.extraInfo = (member.extraInfo & ~mask) | ((value << start) & mask); }
      } else { const id = read.u16(); const value = read.i32(); if (clan.settings) clan.settings.vars[id] = value; }
    }
  }
  return true;
}

const FRIENDS_CHAT_UPDATE = 121;

/**
 * The chat-channel's part of the friends chat frame (FRIENDS_CHAT_UPDATE, always whole), applied to `state.chatChannel`:
 * { name, owner, kickRank, rank (the player's own), members: [{ name, world, rank }] }, or null outside one. True when it was that frame.
 */
function applyChatChannel(state, frame) {
  if (frame[0] !== FRIENDS_CHAT_UPDATE) return false;
  const read = reader(shortPayload(frame));
  state.chatChannel = read.u8() === 0 ? null : {
    name: read.str(), owner: read.str(), kickRank: read.i8(), rank: read.i8(),
    members: Array.from({ length: read.u16() }, () => ({ name: read.str(), world: read.u16(), rank: read.i8() })),
  };
  return true;
}

module.exports = { fromCp1252, applyGround, applyClan, applyChatChannel, decodeChat, CHAT_KINDS, GROUND_ITEMS, GROUND_ITEMS_DELTA, CHAT_MESSAGE, CLAN_SETTINGS_FULL, CLAN_CHANNEL_FULL };
