"use strict";

// The file formats of a custom animation or graphic, as the Blender add-ons export them
// (data/models/README.md), shared by the cache editor's asset store (which checks a folder before
// storing it) and the CustomAnimations plugin (which loads the stored folders):
//   animation: seq.dat, framemap-<id>.dat, frames/<group>-<file>.dat
//   skeletal animation: seq.dat, framemap-<id>.dat (with bones), keyframes.dat
//   graphic:   spotanim.dat (its model and its animation are stored as their own assets)

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/** A custom animation's or graphic's name: what plugins look it up by (getSeqId, getCustomSpotanimId). */
const NAME = /^[a-z0-9_]+$/;

function fail(message) {
  throw new Error(`[custom-animations] ${message}`);
}

/** Just past a zero-terminated string at `o`; past the end (so "truncated") when it has no terminator. */
function afterString(bytes, o) {
  while (o < bytes.length && bytes[o] !== 0) o++;
  return o + 1;
}

/** A sequence definition's opcodes (rev 226+), each with its raw payload. */
function readSeq(bytes, what) {
  const ops = [];
  let o = 0;
  const u16 = (p) => (bytes[p] << 8) | bytes[p + 1];
  while (o < bytes.length) {
    const op = bytes[o++];
    if (op === 0) return ops;
    const start = o;
    if (op === 1) o += 2 + u16(o) * 6;
    else if (op === 2 || op === 6 || op === 7) o += 2;
    else if (op === 3 || op === 17) o += 1 + bytes[o];
    else if (op === 4 || op === 19) { /* no payload */ }
    else if ([5, 8, 9, 10, 11, 16].includes(op)) o += 1;
    else if (op === 12) o += 1 + bytes[o] * 4;
    else if (op === 13) o += 4;
    else if (op === 14) o += 2 + u16(o) * 8;
    else if (op === 15) o += 4;
    else if (op === 18) o = afterString(bytes, o);
    else fail(`${what}: unknown sequence opcode ${op}`);
    if (o > bytes.length) fail(`${what}: seq.dat is truncated`);
    ops.push({ op, payload: bytes.subarray(start, o) });
  }
  fail(`${what}: seq.dat has no terminator`);
}

function frameList(payload) {
  const n = (payload[0] << 8) | payload[1];
  const u16 = (k) => (payload[2 + 2 * k] << 8) | payload[3 + 2 * k];
  const lengths = [], ids = [];
  for (let k = 0; k < n; k++) lengths.push(u16(k));
  for (let k = 0; k < n; k++) ids.push(u16(n + k) + u16(2 * n + k) * 65536);
  return { lengths, ids };
}

function framePayload(lengths, ids) {
  const out = Buffer.alloc(2 + ids.length * 6);
  out.writeUInt16BE(ids.length, 0);
  lengths.forEach((v, k) => out.writeUInt16BE(v, 2 + 2 * k));
  ids.forEach((v, k) => out.writeUInt16BE(v & 0xffff, 2 + 2 * (ids.length + k)));
  ids.forEach((v, k) => out.writeUInt16BE(Math.floor(v / 65536), 2 + 2 * (2 * ids.length + k)));
  return out;
}

function encodeOps(ops) {
  return Buffer.concat([...ops.flatMap(({ op, payload }) => [Buffer.from([op]), Buffer.from(payload)]), Buffer.from([0])]);
}

/**
 * A frame decodes as the client decodes it (rs/model/seq/SeqFrame.ts, Dat2SeqFrame): frame map id
 * (u16), slot count (u8, at most the frame map's), one flag byte a slot (bits 0-2: x, y, z), then
 * each flagged value as a smart (one byte under 128, else two), all within the file.
 */
function checkFrame(data, slots, what) {
  if (data.length < 3) fail(`${what} is truncated`);
  const count = data[2];
  if (count > slots) fail(`${what} has ${count} slots; its frame map has ${slots}`);
  let o = 3 + count;
  if (o > data.length) fail(`${what} is truncated`);
  for (let i = 0; i < count; i++) {
    const flag = data[3 + i];
    if (flag > 7) fail(`${what}: slot ${i} has an unknown flag ${flag}`);
    for (let bit = 0; bit < 3; bit++) {
      if ((flag & (1 << bit)) === 0) continue;
      if (o >= data.length) fail(`${what} is truncated`);
      o += data[o] < 128 ? 1 : 2;
    }
  }
  if (o > data.length) fail(`${what} is truncated`);
  // The client refuses a frame with slots whose values don't end exactly at the end of the file.
  if (count !== 0 && o !== data.length) fail(`${what} has ${data.length - o} byte(s) after its last value`);
}

/** A graphic definition's opcodes (rev 241), each with its raw payload. */
function readSpotanim(bytes, what) {
  const ops = [];
  let o = 0;
  while (o < bytes.length) {
    const op = bytes[o++];
    if (op === 0) return ops;
    const start = o;
    if ([1, 2, 4, 5, 6, 42].includes(op)) o += 2;
    else if (op === 3) o += 4;
    else if (op === 7 || op === 8) o += 1;
    else if (op === 9) o = afterString(bytes, o);
    else if (op === 10) { /* no payload */ }
    else if (op === 40 || op === 41) o += 1 + bytes[o] * 4;
    else fail(`${what}: unknown graphic opcode ${op}`);
    if (o > bytes.length) fail(`${what}: spotanim.dat is truncated`);
    ops.push({ op, payload: bytes.subarray(start, o) });
  }
  fail(`${what}: spotanim.dat has no terminator`);
}

/** Sets an opcode's payload where the first of `replaces` was (dropping the others), or adds it. */
function setOp(ops, op, payload, replaces = [op]) {
  const out = [];
  let placed = false;
  for (const entry of ops) {
    if (!replaces.includes(entry.op)) out.push(entry);
    else if (!placed) { out.push({ op, payload }); placed = true; }
  }
  if (!placed) out.push({ op, payload });
  return out;
}

function u16(value) { const b = Buffer.alloc(2); b.writeUInt16BE(value); return b; }
function u32(value) { const b = Buffer.alloc(4); b.writeUInt32BE(value); return b; }

/** Every file under `dir` as `relative/path` (forward slashes) -> bytes. */
function readFolder(dir) {
  const files = new Map();
  const walk = (folder, prefix) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full, `${prefix}${entry.name}/`);
      else if (entry.isFile()) files.set(`${prefix}${entry.name}`, fs.readFileSync(full));
    }
  };
  walk(dir, "");
  return files;
}

/**
 * Frame maps (skeletons) of the animation's own, which the cache doesn't have: from this id, so a
 * cache revision that adds frame maps (about 2,800 today) never meets one. A frame names its frame
 * map in a u16, so they end at 65535.
 */
const FIRST_CUSTOM_FRAME_MAP = 30000;
const LAST_CUSTOM_FRAME_MAP = 0xffff;

/** The most bones a model can name: a vertex's bone is a u8. */
const MAX_BONES = 256;

/**
 * A frame map decodes as the client decodes it (rs/model/seq/SeqBase.ts, Dat2SeqBase): slot count
 * (u8), a transform type a slot (u8), a label count a slot (u8), then each slot's labels (u8), and
 * optionally a u16 bone count. Bones (SkeletalBase.ts) follow a count above 0: a pose count (u8), then
 * a bone's parent (i16, -1 for none) and, a pose, its matrix (16 floats) and 3 more floats.
 * Returns { slots, bones, poses }.
 */
function readFrameMap(data, what) {
  if (data.length < 1) fail(`${what} has no slots`);
  const count = data[0];
  let o = 1 + count;
  if (o + count > data.length) fail(`${what} is truncated`);
  let labels = 0;
  for (let i = 0; i < count; i++) labels += data[o + i];
  o += count + labels;
  if (o > data.length) fail(`${what} is truncated`);
  if (o === data.length) return { slots: count, bones: 0, poses: 0 };
  if (o + 2 > data.length) fail(`${what} has ${data.length - o} byte(s) after its labels`);
  const bones = (data[o] << 8) | data[o + 1];
  o += 2;
  if (bones === 0) {
    if (o !== data.length) fail(`${what} has ${data.length - o} byte(s) after its labels`);
    return { slots: count, bones, poses: 0 };
  }
  if (bones > MAX_BONES) fail(`${what} has ${bones} bones; a model can only name ${MAX_BONES}`);
  if (o >= data.length) fail(`${what} is a truncated skeletal frame map`);
  const poses = data[o++];
  if (poses === 0) fail(`${what} has bones without a pose`);
  const size = 2 + poses * 19 * 4;
  if (o + bones * size !== data.length) fail(`${what} has ${data.length - o} byte(s) of bones; ${bones} bones take ${bones * size}`);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let bone = 0; bone < bones; bone++, o += size) {
    const parent = view.getInt16(o);
    // The client works a bone out from its parent, so a loop would never end.
    if (parent < -1 || parent >= bones) fail(`${what}: bone ${bone} has an unknown parent ${parent}`);
    for (let at = o + 2; at < o + size; at += 4) if (!Number.isFinite(view.getFloat32(at))) fail(`${what}: bone ${bone} has a value that isn't a number`);
  }
  const parentOf = (bone) => view.getInt16(data.length - (bones - bone) * size);
  for (let bone = 0; bone < bones; bone++) {
    let at = bone;
    for (let steps = 0; at !== -1; steps++, at = parentOf(at)) if (steps === bones) fail(`${what}: bone ${bone} is its own parent`);
  }
  return { slots: count, bones, poses };
}

/** The slot count of a frame animation's frame map, which has slots and no bones. */
function checkFrameMapData(data, what) {
  const { slots, bones } = readFrameMap(data, what);
  if (slots === 0) fail(`${what} has no slots`);
  if (bones) fail(`${what} is a skeletal frame map; a frame animation can't use it`);
  return slots;
}

/**
 * The frame map `id` that an animation uses, as `read` reads it (its slot count, for frames). A cache
 * frame map is the cache's: a framemap-<id>.dat next to the frames must be the same bytes. Any other id
 * is a custom frame map, from FIRST_CUSTOM_FRAME_MAP, whose framemap-<id>.dat is checked and added to
 * `custom` (id -> bytes), so it ships with the animation.
 */
function checkFrameMap(files, id, what, CacheDefinitions, custom = new Map(), read = checkFrameMapData, fromCache = (data) => data[0] & 0xff) {
  const cached = CacheDefinitions.getFrameMapData(id);
  const own = files.get(`framemap-${id}.dat`);
  if (cached && cached.length >= 1) {
    if (own && !Buffer.from(cached).equals(own)) {
      fail(`${what}: framemap-${id}.dat differs from the cache's; give an edited frame map its own id, from ${FIRST_CUSTOM_FRAME_MAP}`);
    }
    return fromCache(cached);
  }
  if (id < FIRST_CUSTOM_FRAME_MAP || id > LAST_CUSTOM_FRAME_MAP) {
    fail(`${what} uses frame map ${id}, which the cache doesn't have (custom frame maps are ${FIRST_CUSTOM_FRAME_MAP}..${LAST_CUSTOM_FRAME_MAP})`);
  }
  if (!own) fail(`${what} uses custom frame map ${id} but has no framemap-${id}.dat`);
  const result = read(own, `${what} framemap-${id}.dat`);
  custom.set(id, own);
  return result;
}

/** What a keyframe curve can move: how many values each transform type has (client SkeletalTransformType.ts), and which one a curve type is (CurveType.ts). */
const CURVE_COUNTS = [0, 9, 3, 6, 1, 3];
const CURVE_INDICES = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 0];

/**
 * A keyframe file decodes as the client decodes it (rs/model/skeletal/SkeletalSeq.ts, Curve.ts): version
 * (u8), frame map id (u16), first and last tick (u16 each), pose (u8), curve count (u16), then each curve: transform type
 * (u8: 1 moves a bone, the others a slot; 4 is a fade), its bone or slot (smart), curve type (u8), point count (u16), 4 bytes, and
 * 22 bytes a point (tick i16, 5 floats). `frameMap` is readFrameMap's result.
 */
function checkKeyframes(data, frameMap, what) {
  if (data.length < 10) fail(`${what} is truncated`);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data[7] >= frameMap.poses) fail(`${what} uses pose ${data[7]}; its frame map has ${frameMap.poses}`);
  const curves = view.getUint16(8);
  let o = 10;
  for (let i = 0; i < curves; i++) {
    if (o + 2 > data.length) fail(`${what} is truncated`);
    const transform = data[o++];
    // A signed smart: one byte (-64..63), or two.
    const target = data[o] < 128 ? data[o++] - 64 : o + 2 <= data.length ? view.getUint16((o += 2) - 2) - 0xc000 : fail(`${what} is truncated`);
    if (o + 7 > data.length) fail(`${what} is truncated`);
    const type = data[o++];
    const index = CURVE_INDICES[type];
    if (!(index >= 0 && index < CURVE_COUNTS[transform])) fail(`${what}: curve ${i} has an unknown type ${transform}/${type}`);
    const targets = transform === 1 ? frameMap.bones : frameMap.slots;
    if (target < 0 || target >= targets) fail(`${what}: curve ${i} moves ${transform === 1 ? "bone" : "slot"} ${target}; its frame map has ${targets}`);
    const points = view.getUint16(o);
    o += 6;
    if (points === 0) fail(`${what}: curve ${i} has no points`);
    if (o + points * 22 > data.length) fail(`${what} is truncated`);
    let last = -Infinity;
    for (let point = 0; point < points; point++, o += 22) {
      const tick = view.getInt16(o);
      if (tick < last) fail(`${what}: curve ${i}'s points aren't in order`);
      last = tick;
      for (let at = o + 2; at < o + 22; at += 4) if (!Number.isFinite(view.getFloat32(at))) fail(`${what}: curve ${i} has a value that isn't a number`);
    }
  }
  if (o !== data.length) fail(`${what} has ${data.length - o} byte(s) after its last curve`);
}

/** Every custom frame map id must name the same bytes in every animation that ships it. */
function checkSharedFrameMaps(rows) {
  const seen = new Map();
  for (const row of rows) {
    const hashes = row.mapHashes ?? Object.fromEntries(Object.entries(row.framemaps ?? {})
      .map(([id, bytes]) => [id, createHash("sha256").update(Buffer.from(bytes, "base64")).digest("hex")]));
    for (const [id, data] of Object.entries(hashes)) {
      const first = seen.get(id);
      if (first && first.data !== data) fail(`animations ${first.id} and ${row.id} use different frame maps under id ${id}`);
      if (!first) seen.set(id, { id: row.id, data });
    }
  }
}

/**
 * Reads and checks an animation's files: seq.dat, every frame it names (frames/<group>-<file>.dat)
 * and the frame maps they use. Returns its opcodes, its frame list, each distinct frame's bytes (by
 * its original frame id, in order of first use), the frame maps (skeletons) it moves and, of
 * those, the custom ones' bytes (customFrameMaps, id -> bytes).
 */
function animationFiles(files, what, CacheDefinitions) {
  const seq = files.get("seq.dat");
  if (!seq) fail(`${what} has no seq.dat`);
  const ops = readSeq(new Uint8Array(seq), what);
  if (ops.some(({ op }) => op === 13)) return skeletalFiles(files, ops, what, CacheDefinitions);
  const frameOp = ops.find(({ op }) => op === 1);
  if (!frameOp) fail(`${what} has no frames`);
  const { lengths, ids } = frameList(frameOp.payload);
  const frames = new Map();
  const framemaps = [];
  const customFrameMaps = new Map();
  // A frame map is read (and decompressed) from the cache once per animation, not once per frame.
  const slotsOf = new Map();
  for (const id of ids) {
    if (frames.has(id)) continue;
    const name = `frames/${Math.floor(id / 65536)}-${id & 0xffff}.dat`;
    const data = files.get(name);
    if (!data) fail(`${what} is missing ${name}`);
    const framemap = (data[0] << 8) | data[1];
    if (!slotsOf.has(framemap)) slotsOf.set(framemap, checkFrameMap(files, framemap, what, CacheDefinitions, customFrameMaps));
    const slots = slotsOf.get(framemap);
    checkFrame(data, slots, `${what} ${name}`);
    if (!framemaps.includes(framemap)) framemaps.push(framemap);
    frames.set(id, data);
  }
  return { ops, frameOp, lengths, ids, frames, framemaps, customFrameMaps };
}

/**
 * animationFiles for a skeletal animation: seq.dat (which plays ticks start..end), keyframes.dat and the
 * frame map with its bones. `frames` is empty, and `keyframes` has the keyframe file.
 */
function skeletalFiles(files, ops, what, CacheDefinitions) {
  // The cache's own ones have an empty frame list.
  if (ops.some(({ op, payload }) => op === 1 && frameList(payload).ids.length)) fail(`${what} has both frames and keyframes`);
  const range = ops.find(({ op }) => op === 15);
  const length = range ? range.payload[2] * 256 + range.payload[3] - range.payload[0] * 256 - range.payload[1] : 0;
  if (length <= 0) fail(`${what} has no length: seq.dat needs the first and last tick (opcode 15)`);
  const keyframes = files.get("keyframes.dat");
  if (!keyframes) fail(`${what} is a skeletal animation but has no keyframes.dat`);
  if (keyframes.length < 3) fail(`${what} keyframes.dat is truncated`);
  const id = (keyframes[1] << 8) | keyframes[2];
  const customFrameMaps = new Map();
  const bonesOf = (data) => readFrameMap(Buffer.from(data), `${what} framemap-${id}.dat`);
  const frameMap = checkFrameMap(files, id, what, CacheDefinitions, customFrameMaps, bonesOf, bonesOf);
  if (!frameMap.bones) fail(`${what}: frame map ${id} has no bones, which a skeletal animation needs`);
  checkKeyframes(keyframes, frameMap, `${what} keyframes.dat`);
  return { ops, keyframes, length, ids: [], frames: new Map(), framemaps: [id], customFrameMaps };
}

/** Keyframes travel as pieces of this size, so a big file can be split over content packets like frames are. */
const KEYFRAME_PIECE = 16 * 1024;

/**
 * The row players get for an animation (dataset customAnimations): its frames renumbered into its
 * own frame group, its seq.dat pointed at them and, when it has any, its custom frame maps
 * (framemaps, id -> base64). `checked` is animationFiles' result. A skeletal animation's row has
 * `skeletal: true`, and `frames` are the pieces of its keyframe file, which is file 0 of its group.
 */
function animationRow(checked, id, name, group) {
  const { ops, frameOp, lengths, ids, frames: bytes, customFrameMaps } = checked;
  const fileOf = new Map([...bytes.keys()].map((frameId, file) => [frameId, file]));
  const frames = {};
  for (const [frameId, data] of bytes) frames[fileOf.get(frameId)] = data.toString("base64");
  if (checked.keyframes) {
    for (let at = 0; at < checked.keyframes.length; at += KEYFRAME_PIECE) {
      frames[at / KEYFRAME_PIECE] = checked.keyframes.subarray(at, at + KEYFRAME_PIECE).toString("base64");
    }
  } else frameOp.payload = framePayload(lengths, ids.map((frameId) => group * 65536 + fileOf.get(frameId)));
  const definition = checked.keyframes ? setOp(ops, 13, u32(group * 65536)) : ops;
  const row = { kind: "seq", id, name, data: encodeOps(definition).toString("base64"), group, frames };
  if (checked.keyframes) row.skeletal = true;
  if (customFrameMaps?.size) {
    row.framemaps = Object.fromEntries([...customFrameMaps].map(([framemap, data]) => [framemap, data.toString("base64")]));
  }
  return row;
}

/** The players' dataset of custom animations and graphics, and the most one content packet holds. */
const DATASET = "customAnimations";
const PACKET_LIMIT = 0xffff;
/** The most rows one animation is split into (the client refuses more): well past the 1 MiB asset cap. */
const MAX_PARTS = 64;
/**
 * Frame groups above the cache's (index 0 has about 13,000): one per custom animation, by its
 * position by id. A frame id is group << 16 | file in a signed 32-bit int (client and server), so
 * groups stay below 32768.
 */
const FIRST_FRAME_GROUP = 30000;

/** Whether one row fits a content packet on its own (the encoder throws past a packet's length field). */
function fitsPacket(encodeContentData, row) {
  try {
    return encodeContentData("server", [{ key: DATASET, rows: [row] }]).length <= PACKET_LIMIT;
  } catch {
    return false;
  }
}

/**
 * The rows players get for an animation: animationRow's, when it fits one content packet.
 * Otherwise that row carries the frames that fit and `parts` (how many rows the animation is), and
 * "frames" rows `{ kind, id, group, part, frames }` carry the rest, each fitting a packet on its own.
 * The client installs the animation once every part has arrived.
 */
function animationRows(encodeContentData, checked, id, name, group) {
  const whole = animationRow(checked, id, name, group);
  if (fitsPacket(encodeContentData, whole)) return [whole];
  const files = Object.entries(whole.frames);
  // `parts` is measured at its largest, so the final count never pushes the first row over.
  const first = { ...whole, frames: {}, parts: MAX_PARTS };
  const rows = [];
  let next = 0;
  while (rows.length === 0 || next < files.length) {
    if (rows.length === MAX_PARTS) fail(`animation ${id} needs more than ${MAX_PARTS} content packets`);
    const shell = rows.length === 0 ? first : { kind: "frames", id, group, part: rows.length, frames: {} };
    const withFrames = (count) => ({ ...shell, frames: Object.fromEntries(files.slice(next, next + count)) });
    const fits = (count) => fitsPacket(encodeContentData, withFrames(count));
    const count = mostThatFit(fits, files.length - next);
    if (count === 0 && (rows.length > 0 || !fits(0))) {
      fail(`animation ${id}: ${rows.length > 0 ? `frame file ${files[next][0]}` : "its definition"} is too big for one content packet`);
    }
    rows.push(withFrames(count));
    next += count;
  }
  rows[0].parts = rows.length;
  return rows;
}

/**
 * The largest count up to `limit` for which `fits(count)` holds, `fits` being true up to some count
 * and false after it. It doubles, then halves, so a row costs a few encodings rather than one a frame.
 */
function mostThatFit(fits, limit) {
  let low = 0;
  let high = 1;
  while (high <= limit && fits(high)) {
    low = high;
    high *= 2;
  }
  high = Math.min(high - 1, limit);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** The files an animation's asset keeps: the ones animationFiles read, plus info.json for Blender. */
function animationKeeps(files, checked) {
  const keep = new Map([["seq.dat", files.get("seq.dat")]]);
  for (const id of checked.frames.keys()) {
    const name = `frames/${Math.floor(id / 65536)}-${id & 0xffff}.dat`;
    keep.set(name, files.get(name));
  }
  if (checked.keyframes) keep.set("keyframes.dat", checked.keyframes);
  for (const framemap of checked.framemaps) {
    const name = `framemap-${framemap}.dat`;
    if (files.has(name)) keep.set(name, files.get(name));
  }
  if (files.has("info.json")) keep.set("info.json", files.get("info.json"));
  return keep;
}

module.exports = {
  NAME, fail, readSeq, frameList, framePayload, encodeOps, checkFrame, readSpotanim, setOp, u16, u32,
  readFolder, checkFrameMap, checkFrameMapData, readFrameMap, checkKeyframes, checkSharedFrameMaps, animationFiles, animationKeeps, animationRow,
  animationRows, fitsPacket, DATASET, PACKET_LIMIT, MAX_PARTS, FIRST_FRAME_GROUP, FIRST_CUSTOM_FRAME_MAP,
  LAST_CUSTOM_FRAME_MAP,
};
