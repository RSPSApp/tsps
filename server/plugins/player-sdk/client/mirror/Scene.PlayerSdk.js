"use strict";

// The client's scene, built from the frames the server sends it (the mirror's `state.scene`, fed by ClientView's frame tap): the
// scene base and instance palette (REBUILD_NORMAL / REBUILD_REGION), the locs changed in it (LOC_ADD_CHANGE / LOC_DEL), the boats
// (WORLDENTITY_INFO / REBUILD_WORLDENTITY), and every player and NPC in view (PLAYER_SYNC / NPC_INFO, decoded by the client's own
// decoders ported in Sync.PlayerSdk.js). Nothing here reads a server object: what a client was not sent, the scene does not have.
// Round-tripped against the real encoders in tests/player-sdk-sync.test.cjs.

const { PlayerSyncContext, PlayerUpdateDecoder, NpcUpdateDecoder, directionToDelta } = require("./Sync.PlayerSdk");

const OP = {
  TICK: 1, PLAYER_SYNC: 20, NPC_INFO: 21, LOC_ADD_CHANGE: 134, LOC_DEL: 135,
  REBUILD_REGION: 140, REBUILD_NORMAL: 141, REBUILD_WORLDENTITY: 142, WORLDENTITY_INFO: 143,
};
// The envelope of each frame the scene reads (net/protocol/ServerPackets.ts SERVER_PACKET_LENGTHS): fixed, -1 one-byte or -2 two-byte length.
const LENGTHS = {
  [OP.TICK]: 8, [OP.PLAYER_SYNC]: -2, [OP.NPC_INFO]: -2, [OP.LOC_ADD_CHANGE]: -1, [OP.LOC_DEL]: -1,
  [OP.REBUILD_REGION]: -2, [OP.REBUILD_NORMAL]: -2, [OP.REBUILD_WORLDENTITY]: -2, [OP.WORLDENTITY_INFO]: -1,
};
const CYCLES_PER_TICK = 30; // the client's 20 ms cycles in a 600 ms tick
const SCENE_TILES = 104;
const HITS_KEPT = 16;
const SPOTS_KEPT = 8;

function payloadOf(frame) {
  const length = LENGTHS[frame[0]];
  if (length === undefined) return null;
  if (length >= 0) return frame.subarray(1, 1 + length);
  if (length === -1) return frame.subarray(2, 2 + frame[1]);
  return frame.subarray(3, 3 + ((frame[1] << 8) | frame[2]));
}

/** A byte reader in the client's ServerPacketReader's terms (big-endian, signed where it reads signed). */
function reader(buffer) {
  let at = 0;
  const r = {
    get remaining() { return buffer.length - at; },
    u8: () => buffer[at++] & 0xff,
    s8: () => (buffer[at++] << 24) >> 24,
    u16: () => { at += 2; return (buffer[at - 2] << 8) | buffer[at - 1]; },
    s16: () => { const v = r.u16(); return v > 32767 ? v - 65536 : v; },
    s32: () => { at += 4; return buffer.readInt32BE(at - 4); },
    bytes: (n) => { at += n; return buffer.subarray(at - n, at); },
  };
  let bitPos = 0;
  r.initBits = () => { bitPos = at * 8; };
  r.readBits = (count) => {
    let value = 0;
    for (let i = 0; i < count; i++, bitPos++) value = (value << 1) | ((buffer[bitPos >> 3] >> (7 - (bitPos & 7))) & 1);
    return value >>> 0;
  };
  r.finishBits = () => { at = (bitPos + 7) >> 3; };
  return r;
}

function newScene() {
  const scene = {
    tick: -1, synced: false, syncs: 0, baseX: 0, baseY: 0, localIndex: -1,
    /** The map the client's scene is built from: `{ regionX, regionY, instance }` (`instance`: the palette, `[plane][x][y]` packed chunks). */
    region: null,
    players: new Map(), npcs: new Map(),
    // Which bar is a type of NPC's health: the one that comes with a hit, by type id.
    healthBarOf: new Map(),
    /** Locs the client was sent since its scene was built, by `x,y,z,layer`: `{ id, x, y, z, shape, rotation }`, `id` -1 when removed. */
    locs: new Map(),
    /** Boats in view, in the order the client keeps them, by entity index. */
    boats: new Map(), boatOrder: [],
  };
  const isWorldEntityTile = (x, y) => [...scene.boats.values()].some((boat) => boat.scene && inDeck(boat, x, y));
  scene.sync = { context: new PlayerSyncContext(), players: new PlayerUpdateDecoder({ isWorldEntityTile }), npcs: new NpcUpdateDecoder() };
  return scene;
}

/** A boat's own scene (13x13 zones from its region), where the client places what is on its deck. */
function inDeck(boat, x, y) {
  const baseX = (boat.scene.regionX - 6) * 8;
  const baseY = (boat.scene.regionY - 6) * 8;
  return x >= baseX && x < baseX + SCENE_TILES && y >= baseY && y < baseY + SCENE_TILES;
}

/** The loc layer of a shape (walls, wall decorations, interactive locs, ground decorations), as the client's scene keys them. */
function layerOf(shape) {
  if (shape <= 3) return 0;
  if (shape <= 8) return 1;
  if (shape <= 21) return 2;
  return 3;
}

/** Applies one frame to `scene`; returns whether it was a scene frame. */
function apply(scene, frame) {
  const body = payloadOf(frame);
  if (!body) return false;
  const opcode = frame[0];
  if (opcode === OP.TICK) {
    scene.tick = body.readInt32BE(0);
    scene.receivedAt = Date.now();
  }
  else if (opcode === OP.REBUILD_NORMAL) rebuild(scene, body.readUInt16BE(0), body.readUInt16BE(2), null);
  else if (opcode === OP.REBUILD_REGION) rebuildRegion(scene, body);
  else if (opcode === OP.LOC_ADD_CHANGE || opcode === OP.LOC_DEL) applyLoc(scene, opcode, body);
  else if (opcode === OP.REBUILD_WORLDENTITY) rebuildBoat(scene, body);
  else if (opcode === OP.WORLDENTITY_INFO) applyBoats(scene, body);
  else if (opcode === OP.PLAYER_SYNC) applyPlayers(scene, body);
  else if (opcode === OP.NPC_INFO) applyNpcs(scene, body);
  return true;
}

function rebuild(scene, regionX, regionY, instance) {
  scene.region = { regionX, regionY, instance };
  // A rebuilt scene is loaded from the map again: the changes made in it are sent again after it (ObjectManager.onRegionChange). A
  // boat's deck is its own scene and keeps its locs.
  for (const [key, loc] of scene.locs) {
    if (![...scene.boats.values()].some((boat) => boat.scene && inDeck(boat, loc.x, loc.y))) scene.locs.delete(key);
  }
}

function rebuildRegion(scene, body) {
  const r = reader(body);
  const regionY = r.u16();
  r.u8(); // force reload
  const regionX = r.u16();
  r.u16(); // xtea count
  rebuild(scene, regionX, regionY, readPalette(r));
}

/** A scene's palette: for each plane and 13x13 zones, the packed template chunk it copies, or -1. */
function readPalette(r) {
  r.initBits();
  const palette = [];
  for (let plane = 0; plane < 4; plane++) {
    palette.push([]);
    for (let x = 0; x < 13; x++) {
      palette[plane].push([]);
      for (let y = 0; y < 13; y++) palette[plane][x].push(r.readBits(1) === 1 ? r.readBits(26) : -1);
    }
  }
  r.finishBits();
  return palette;
}

function applyLoc(scene, opcode, body) {
  const r = reader(body);
  const id = opcode === OP.LOC_ADD_CHANGE ? r.u16() : -1;
  const x = r.u16();
  const y = r.u16();
  const z = r.u8();
  const shapeRot = r.u8();
  const shape = shapeRot >> 2;
  scene.locs.set(`${x},${y},${z},${layerOf(shape)}`, { id, x, y, z, shape, rotation: shapeRot & 3, tick: scene.tick });
}

function rebuildBoat(scene, body) {
  const r = reader(body);
  const entityIndex = r.u16();
  const configId = r.u16();
  const sizeX = r.u8();
  const sizeZ = r.u8();
  r.u16(); r.u16(); // zone x, z
  const regionY = r.u16();
  r.u8(); // force reload
  const regionX = r.u16();
  r.u16(); // xtea count
  const areas = r.u8();
  r.bytes(areas * 10); // build areas: source and destination bases, planes, rotation
  const boat = scene.boats.get(entityIndex) ?? { entityIndex };
  Object.assign(boat, { configId, sizeX, sizeZ, scene: { regionX, regionY, instance: readPalette(r) } });
  scene.boats.set(entityIndex, boat);
}

function readPosition(r) {
  const flags = r.s8();
  const value = (shift) => {
    const encoding = (flags >> shift) & 3;
    return encoding === 3 ? r.s32() : encoding === 2 ? r.s16() : encoding === 1 ? r.s8() : 0;
  };
  if (flags === 0) return { x: 0, y: 0, z: 0, orientation: 0 };
  return { x: value(0), y: value(2), z: value(4), orientation: value(6) };
}

function skipMask(r) {
  const mask = r.u8();
  if (mask & 1) { r.u16(); r.u8(); }
  if (mask & 2) r.u8();
}

function applyBoats(scene, body) {
  const r = reader(body);
  const count = r.u8();
  const kept = [];
  for (let i = 0; i < count; i++) {
    const entityIndex = scene.boatOrder[i];
    const type = r.u8();
    const delta = type >= 2 ? readPosition(r) : null;
    if (type !== 0) skipMask(r);
    if (type === 0) {
      scene.boats.delete(entityIndex);
      continue;
    }
    kept.push(entityIndex);
    const boat = scene.boats.get(entityIndex);
    if (boat && delta) {
      boat.fineX += delta.x;
      boat.fineY += delta.z;
      boat.orientation = (boat.orientation + delta.orientation) & 2047;
    }
  }
  while (r.remaining > 0) {
    const entityIndex = r.u16();
    const sizeX = r.u8();
    const sizeZ = r.u8();
    const configId = r.u16();
    const position = readPosition(r);
    r.u8(); // draw mode
    skipMask(r);
    const boat = scene.boats.get(entityIndex) ?? { entityIndex, scene: null };
    Object.assign(boat, { sizeX, sizeZ, configId, fineX: position.x, fineY: position.z, orientation: position.orientation & 2047 });
    scene.boats.set(entityIndex, boat);
    kept.push(entityIndex);
  }
  scene.boatOrder = kept;
}

function actorRecord(map, index, kind) {
  let record = map.get(index);
  if (!record) {
    record = { kind, index, x: 0, y: 0, z: 0, worldView: -1, faces: -1, anim: null, spots: [], hits: [], bar: null, forcedUntil: -1, chat: null };
    map.set(index, record);
  }
  return record;
}

/** Applies a decoded update block to an actor's record (players' and NPCs' blocks share most fields under different names). */
function applyBlock(scene, record, block, cycle) {
  const tick = scene.tick;
  if (typeof block.faceEntity === "number") record.faces = block.faceEntity;
  for (const hit of block.hitsplats ?? []) {
    if (hit.type >= 0) record.hits.push({ type: hit.type, damage: hit.damage, tick });
    if (hit.type2 >= 0) record.hits.push({ type: hit.type2, damage: hit.damage2, tick });
  }
  while (record.hits.length > HITS_KEPT) record.hits.shift();
  // The first bar of a block with a hit is the health bar (the encoder writes it before any other headbar). An NPC's bar that comes
  // without one may be another meter (a boss's countdown): not its health until a hit has shown which bar that is.
  const bar = block.healthBars?.[0];
  if (bar && block.hitsplats?.length && record.kind === "npc") scene.healthBarOf.set(record.typeId, bar.id);
  if (bar && (record.kind !== "npc" || scene.healthBarOf.get(record.typeId) === bar.id)) {
    record.bar = bar.removed ? null : { id: bar.id, health: bar.health2 ?? bar.health, width: barType(bar.id).width, tick };
  }
  for (const meter of block.healthBars ?? []) {
    if (meter.removed) record.bars?.delete(meter.id);
    else {
      const before = meter.cycle > cycle ? record.bars?.get(meter.id) ?? null : null; // still up until this one starts
      const { width, stay } = barType(meter.id);
      const shown = { id: meter.id, from: meter.health, to: meter.health2 ?? meter.health, start: meter.cycle ?? cycle, length: meter.cycleOffset ?? 0, width, stay };
      (record.bars ??= new Map()).set(meter.id, { ...shown, before: before && { ...before, before: null } });
    }
  }
  const animation = block.animation ? block.animation.seqId : block.seq ? block.seq.id : undefined;
  if (animation !== undefined) record.anim = animation >= 0 ? { id: animation, tick } : null;
  for (const spot of block.spotAnimations ?? block.spotAnims ?? []) {
    if (spot.id >= 0) record.spots.push({ id: spot.id, tick, slot: spot.slot ?? 0, x: record.x, y: record.y }); // the tile it landed on them (ClientScene's frozen)
  }
  while (record.spots.length > SPOTS_KEPT) record.spots.shift();
  const forced = block.forcedMovement ?? block.exactMove;
  if (forced) record.forcedUntil = tick + Math.max(1, Math.ceil((forced.endCycle - cycle) / CYCLES_PER_TICK));
  const said = block.chat?.text ?? block.forcedChat ?? block.say;
  if (said) record.chat = { text: said, tick };
  if (block.appearance) record.appearance = block.appearance;
  if (block.headIcons) record.headIcons = block.headIcons;
  if (block.typeCustomisation) record.custom = block.typeCustomisation;
  if (block.faceTile) record.faceTile = block.faceTile;
  if (typeof block.enabledOps === "number") record.enabledOps = block.enabledOps;
}

/**
 * Whether the client shows an NPC's option in `slot` (0-based, the type's five options): the NPC's enabled-ops byte (bit i = option
 * i+1) hides the ones it clears, as the official client's menu does; with no byte sent the type's own options all show.
 */
function opShown(enabledOps, slot) {
  return typeof enabledOps !== "number" || slot > 4 || (enabledOps & (1 << slot)) !== 0;
}

function applyPlayers(scene, body) {
  const r = reader(body);
  const baseX = r.u16();
  const baseY = r.u16();
  const localIndex = r.u16();
  const loopCycle = r.s32();
  const packet = r.bytes(r.u16());
  const { context, players: decoder } = scene.sync;
  context.setBase(baseX, baseY);
  context.setLocalIndex(localIndex);
  scene.baseX = baseX;
  scene.baseY = baseY;
  scene.localIndex = localIndex;
  const cycle = scene.tick * CYCLES_PER_TICK;
  const frame = decoder.decode(packet, context, { packetSize: packet.length, loopCycle, clientCycle: cycle });
  for (const { index } of frame.removals) scene.players.delete(index);
  for (const spawn of frame.spawns) actorRecord(scene.players, spawn.index, "player").worldView = spawn.worldViewId;
  for (const index of context.playersIndices) {
    const state = context.stateFor(index);
    const record = actorRecord(scene.players, index, "player");
    record.x = state.tileX;
    record.y = state.tileY;
    record.z = state.level;
  }
  for (const [index, block] of frame.updateBlocks) {
    const record = scene.players.get(index);
    if (record) applyBlock(scene, record, block, cycle);
  }
  scene.synced = true;
  scene.syncs += 1;
}

function applyNpcs(scene, body) {
  const r = reader(body);
  const loopCycle = r.s32();
  const flags = r.u8();
  const rootTileX = r.u16();
  const rootTileY = r.u16();
  const packet = r.bytes(r.u16());
  const me = scene.players.get(scene.localIndex);
  if (!me) return;
  const cycle = scene.tick * CYCLES_PER_TICK;
  const decoded = scene.sync.npcs.decode(packet, {
    large: (flags & 1) !== 0, crossFloor: (flags & 2) !== 0, loopCycle, clientCycle: cycle,
    localTileX: me.x, localTileY: me.y, rootTileX, rootTileY, level: me.z,
    worldViewBase: (id) => {
      const boat = scene.boats.get(id);
      return boat?.scene ? { x: boat.scene.regionX * 8, y: boat.scene.regionY * 8 } : undefined;
    },
  });
  for (const index of decoded.removals) scene.npcs.delete(index);
  for (const spawn of decoded.spawns) {
    const record = actorRecord(scene.npcs, spawn.npcId, "npc");
    if (record.typeId !== spawn.typeId) Object.assign(record, { faces: -1, anim: null, spots: [], hits: [], bar: null, bars: null, headIcons: null, custom: null, enabledOps: undefined, faceTile: null });
    Object.assign(record, { typeId: spawn.typeId, x: spawn.tileX, y: spawn.tileY, z: spawn.level, worldView: spawn.worldViewId });
  }
  for (const move of decoded.movements) {
    const record = scene.npcs.get(move.npcId);
    for (const direction of record ? move.directions : []) {
      const delta = directionToDelta(direction);
      record.x += delta.dx;
      record.y += delta.dy;
    }
  }
  for (const [index, block] of decoded.updateBlocks) {
    const record = scene.npcs.get(index);
    if (record) applyBlock(scene, record, block, cycle);
  }
}

// A bar as the cache's healthbar config (archive 33) has it: the width its fill is a fraction of (opcode 14, else 30), and the client
// cycles it stays up once it is where it moves to (opcode 5, else 70).
const barTypes = new Map();
let healthBarArchive;
function barType(id) {
  if (barTypes.has(id)) return barTypes.get(id);
  const type = { width: 30, stay: 70 };
  try {
    if (healthBarArchive === undefined) {
      const { CacheIndexDat2 } = require("../../../../src/main/typescript/elvarg/game/cache/codec/rs/cache/CacheIndex");
      const { IndexType } = require("../../../../src/main/typescript/elvarg/game/cache/codec/rs/cache/IndexType");
      const { ConfigType } = require("../../../../src/main/typescript/elvarg/game/cache/codec/rs/cache/ConfigType");
      const { CachePipeline } = require("../../../../src/main/typescript/elvarg/game/cache/CachePipeline");
      healthBarArchive = CacheIndexDat2.fromStore(IndexType.DAT2.configs, CachePipeline.getStore()).getArchive(ConfigType.OSRS.healthBar);
    }
    const data = healthBarArchive?.getFile(id)?.data;
    if (data) Object.assign(type, decodeBarType(Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength ?? data.length)));
  } catch {
    healthBarArchive = null; // no cache (some tests): every bar is the default one
  }
  barTypes.set(id, type);
  return type;
}

function decodeBarType(data) {
  let at = 0;
  const type = {};
  const bigSmart = () => { at += data[at] >= 0x80 ? 4 : 2; };
  while (at < data.length) {
    const opcode = data[at++];
    if (opcode === 0) break;
    if (opcode === 5) { type.stay = data.readUInt16BE(at); at += 2; }
    else if (opcode === 1 || opcode === 11) at += 2;
    else if (opcode === 2 || opcode === 3 || opcode === 6 || opcode === 15) at += 1;
    else if (opcode === 7 || opcode === 8) bigSmart();
    else if (opcode === 14) type.width = data[at++];
    else if (opcode !== 4) break;
  }
  return type;
}

/**
 * What the client draws of an actor's bars at `cycle`, `[{ id, percent }]`: each fills evenly to where it moves, stays, and is gone.
 * A script looks once a tick, so one that is up for less than a tick can still be read on the next.
 */
function barsAt(record, cycle) {
  const drawn = [];
  for (const latest of record.bars?.values() ?? []) {
    const bar = latest.start > cycle ? latest.before : latest;
    const elapsed = bar ? cycle - bar.start : -1;
    if (elapsed < 0 || elapsed >= Math.max(bar.length + bar.stay, CYCLES_PER_TICK + 1)) continue;
    const fill = elapsed < bar.length ? bar.from + (bar.to - bar.from) * elapsed / bar.length : bar.to;
    drawn.push({ id: bar.id, percent: Math.min(100, Math.round((100 * fill) / (bar.width || 30))) });
  }
  return drawn;
}

/**
 * The locs the map puts on a tile of a palette scene (an instance, or a boat's deck): the cache map's locs of the template chunk it
 * copies, turned with it, as the client builds that scene (TemplatedInstanceArea.placeChunkLocs). `region` is `{ regionX, regionY,
 * instance }`. Placed once per palette.
 */
function paletteLocsAt(region, x, y, z) {
  if (!region.placed) region.placed = placePalette(region);
  return region.placed.get(`${x},${y},${z}`) ?? [];
}

const SETTING_BRIDGE = 2;
const SETTING_BLOCKED = 1;
const BLOCKED_TILE = 0x200000;
const UNMAPPED_TILE = BLOCKED_TILE | 0x100;

/**
 * The collision a client builds for a palette scene from its map alone (the template chunks it copies, turned with them), as the
 * server builds an instance's (TemplatedInstanceArea): a blocked tile's flag (a plane lower under a bridge), every template loc's
 * clipping, and a tile no chunk was copied to blocked. `clipAt(x, y, z)`; the loc frames the client was sent go over it
 * (ClientCollision). Built once per palette.
 */
function paletteClipAt(region, x, y, z) {
  if (!region.clips) region.clips = clipPalette(region);
  const baseX = (region.regionX - 6) * 8;
  const baseY = (region.regionY - 6) * 8;
  if (x < baseX || y < baseY || x >= baseX + SCENE_TILES || y >= baseY + SCENE_TILES || z < 0 || z > 3) return UNMAPPED_TILE;
  return region.clips.get(`${x},${y},${z}`) ?? 0;
}

function clipPalette(region) {
  const { RegionManager } = require("../../../../src/main/typescript/elvarg/game/collision/RegionManager");
  const { GameObject } = require("../../../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
  const { Location } = require("../../../../src/main/typescript/elvarg/game/model/Location");
  const { rotateChunkTile } = require("../../../../src/main/typescript/elvarg/game/model/areas/impl/TemplatedInstanceArea");
  const clips = new Map();
  const keyOf = (location) => `${location.getX()},${location.getY()},${location.getZ()}`;
  // A clip layer the server's own clipping rules write to, as the instance's own grid is.
  const layer = { hasClip: () => true, getClip: (location) => clips.get(keyOf(location)) ?? 0, setClip: (location, value) => { clips.set(keyOf(location), value); } };
  const baseChunkX = region.regionX - 6;
  const baseChunkY = region.regionY - 6;
  const chunkAt = templateChunkReader(region);
  const settingAt = (plane, x, y) => {
    const chunk = chunkAt(plane, (x >> 3) - baseChunkX, (y >> 3) - baseChunkY);
    if (!chunk) return null;
    const [fromX, fromY] = rotateChunkTile(x & 7, y & 7, (4 - chunk.rotation) & 3);
    return chunk.template.settings[(chunk.plane << 12) | (((chunk.chunkX & 7) * 8 + fromX) << 6) | ((chunk.chunkY & 7) * 8 + fromY)];
  };
  const baseX = baseChunkX * 8;
  const baseY = baseChunkY * 8;
  for (let plane = 0; plane < 4; plane++) {
    for (let x = baseX; x < baseX + SCENE_TILES; x++) {
      for (let y = baseY; y < baseY + SCENE_TILES; y++) {
        const setting = settingAt(plane, x, y);
        if (setting === null) { clips.set(`${x},${y},${plane}`, (clips.get(`${x},${y},${plane}`) ?? 0) | UNMAPPED_TILE); continue; }
        if ((setting & SETTING_BLOCKED) === 0) continue;
        const level = ((settingAt(1, x, y) ?? 0) & SETTING_BRIDGE) === SETTING_BRIDGE ? plane - 1 : plane;
        if (level >= 0) clips.set(`${x},${y},${level}`, (clips.get(`${x},${y},${level}`) ?? 0) | BLOCKED_TILE);
      }
    }
  }
  if (!region.placed) region.placed = placePalette(region);
  for (const locs of region.placed.values()) {
    for (const loc of locs) {
      const object = new GameObject(loc.id, new Location(loc.x, loc.y, loc.z), loc.type, loc.face, null);
      object.getPrivateArea = () => layer; // clips onto the layer, registered nowhere
      RegionManager.addObjectClipping(object);
    }
  }
  return clips;
}

/** A palette entry's template chunk, or null for none. */
function unpackChunk(packed) {
  if (packed === undefined || packed < 0) return null;
  return { plane: (packed >> 24) & 3, chunkX: (packed >> 14) & 0x3ff, chunkY: (packed >> 3) & 0x7ff, rotation: (packed >> 1) & 3 };
}

/** `(plane, chunkX, chunkY)` → the template chunk a palette scene copies there, turned, or null. */
function templateChunkReader(region) {
  const { getTemplateRegion } = require("../../../../src/main/typescript/elvarg/game/collision/TemplateRegionData");
  return (plane, chunkX, chunkY) => {
    const chunk = unpackChunk(region.instance[plane]?.[chunkX]?.[chunkY]);
    if (!chunk) return null;
    chunk.template = getTemplateRegion(((chunk.chunkX >> 3) << 8) | (chunk.chunkY >> 3));
    return chunk.template ? chunk : null;
  };
}

function placePalette(region) {
  const { templateChunkKey } = require("../../../../src/main/typescript/elvarg/game/collision/TemplateRegionData");
  const { rotateChunkLoc, rotateChunkTile } = require("../../../../src/main/typescript/elvarg/game/model/areas/impl/TemplatedInstanceArea");
  const { ObjectDefinition } = require("../../../../src/main/typescript/elvarg/game/definition/ObjectDefinition");
  const placed = new Map();
  const baseChunkX = region.regionX - 6;
  const baseChunkY = region.regionY - 6;
  const chunkAt = templateChunkReader(region);
  // A loc over a bridge (plane 1's tile setting, copied and turned with its chunk) sits a plane lower.
  const bridge = (x, y) => {
    const chunk = chunkAt(1, (x >> 3) - baseChunkX, (y >> 3) - baseChunkY);
    if (!chunk) return false;
    const [fromX, fromY] = rotateChunkTile(x & 7, y & 7, (4 - chunk.rotation) & 3);
    const setting = chunk.template.settings[(chunk.plane << 12) | (((chunk.chunkX & 7) * 8 + fromX) << 6) | ((chunk.chunkY & 7) * 8 + fromY)];
    return (setting & SETTING_BRIDGE) === SETTING_BRIDGE;
  };
  for (let plane = 0; plane < 4; plane++) {
    for (let chunkX = 0; chunkX < 13; chunkX++) {
      for (let chunkY = 0; chunkY < 13; chunkY++) {
        const chunk = chunkAt(plane, chunkX, chunkY);
        for (const loc of chunk?.template.chunks[templateChunkKey(chunk.plane, chunk.chunkX, chunk.chunkY)] ?? []) {
          const definition = ObjectDefinition.forId(loc.id);
          const [toX, toY] = rotateChunkLoc(loc.localX & 7, loc.localY & 7, chunk.rotation, definition?.getSizeX() ?? 1, definition?.getSizeY() ?? 1, loc.face);
          // As the client: a loc lands wherever its turned anchor falls in the scene (into an unmapped chunk next door too), except the
          // scene's outer ring (client SceneBuilder); the server's instance keeps only those inside the instance.
          if (chunkX * 8 + toX <= 0 || chunkY * 8 + toY <= 0 || chunkX * 8 + toX >= SCENE_TILES - 1 || chunkY * 8 + toY >= SCENE_TILES - 1) continue;
          const x = (baseChunkX + chunkX) * 8 + toX;
          const y = (baseChunkY + chunkY) * 8 + toY;
          const z = bridge(x, y) ? plane - 1 : plane;
          if (z < 0) continue;
          const key = `${x},${y},${z}`;
          const list = placed.get(key) ?? [];
          list.push({ id: loc.id, x, y, z, type: loc.type, face: (loc.face + chunk.rotation) & 3 });
          placed.set(key, list);
        }
      }
    }
  }
  return placed;
}

/** The world tile an instance tile shows (the palette's source chunk, turned), or null outside the palette. */
function instanceSource(scene, x, y, z) {
  const region = scene.region;
  if (!region?.instance) return null;
  const chunkX = (x >> 3) - (region.regionX - 6);
  const chunkY = (y >> 3) - (region.regionY - 6);
  const packed = region.instance[z]?.[chunkX]?.[chunkY];
  if (packed === undefined || packed < 0) return null;
  const plane = (packed >> 24) & 3;
  const sourceChunkX = (packed >> 14) & 0x3ff;
  const sourceChunkY = (packed >> 3) & 0x7ff;
  const rotation = (packed >> 1) & 3;
  return { plane, chunkX: sourceChunkX, chunkY: sourceChunkY, rotation };
}

module.exports = { SCENE_TILES, newScene, apply, opShown, payloadOf, layerOf, inDeck, instanceSource, paletteLocsAt, paletteClipAt, unpackChunk, barType, barsAt, OP, CYCLES_PER_TICK };
