"use strict";

// The client's player and NPC sync decoders, ported line for line to the server's JavaScript so the SDK's mirror reads the
// PLAYER_SYNC and NPC_INFO frames exactly as the web client does. Sources (keep them in step):
//   client/game/sync/BitStream.ts, PlayerSyncContext.ts, PlayerUpdateDecoder.ts, NpcUpdateDecoder.ts,
//   ForcedMovementReader.ts, AppearanceDecoder.ts, client/common/Direction.ts (the direction tables).
// What the client does with a decoded frame (draw it) is not ported: the SDK keeps the decoded state (ClientScene). Round-tripped
// against the server's real encoders in tests/player-sdk-sync.test.cjs.

const SCENE_SIZE = 104;

// client/common/Direction.ts
const DIR_TO_DELTA = [
  { dx: -1, dy: -1 }, { dx: 0, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 0 },
  { dx: 1, dy: 0 }, { dx: -1, dy: 1 }, { dx: 0, dy: 1 }, { dx: 1, dy: 1 },
];
const RUN_CODE_DELTA = [
  [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [-2, -1], [2, -1], [-2, 0],
  [2, 0], [-2, 1], [2, 1], [-2, 2], [-1, 2], [0, 2], [1, 2], [2, 2],
];
const DIRECTION_TO_ORIENTATION = [256, 0, 1792, 512, 1536, 768, 1024, 1280];
const directionToDelta = (direction) => DIR_TO_DELTA[direction] ?? { dx: 0, dy: 0 };
const runDirectionToDelta = (code) => {
  const data = RUN_CODE_DELTA[code & 0xf];
  return data ? { dx: data[0], dy: data[1] } : undefined;
};

// client/game/sync/PlayerSyncTypes.ts (PlayerUpdateMask)
const PlayerUpdateMask = {
  ForcedChat: 0x01, FaceDirection: 0x02, Appearance: 0x04, Animation: 0x08, PublicChat: 0x10, Hitsplats: 0x20,
  FaceEntity: 0x40, ColorOverride: 0x200, ForceMovement: 0x400, Actions: 0x800, MovementType: 0x1000,
  MovementFlag: 0x2000, ExtendedPublicChat: 0x8000, SpotAnimation: 0x10000,
};

const cp1252 = new TextDecoder("windows-1252", { fatal: false });

// ------------------------------------------------------------------------------------------------
// BitStream (client/game/sync/BitStream.ts)
// ------------------------------------------------------------------------------------------------
class BitStream {
  constructor(buffer) {
    this.data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.bytePos = 0;
    this.bitPos = 0;
  }

  get length() { return this.data.length; }
  get remaining() { return Math.max(0, this.data.length - this.bytePos); }
  get bytePosition() { return this.bytePos; }

  initBitAccess() { this.bitPos = this.bytePos << 3; }
  finishBitAccess() { this.bytePos = (this.bitPos + 7) >>> 3; }

  readBits(count) {
    if (count <= 0 || count > 32) throw new RangeError(`Invalid bit count: ${count}`);
    let result = 0;
    let bitsToRead = count;
    let offset = this.bitPos;
    while (bitsToRead > 0) {
      const byteIndex = offset >>> 3;
      if (byteIndex >= this.data.length) {
        throw new RangeError(`Buffer exhausted (readBits count=${count} bitPos=${offset} len=${this.data.length})`);
      }
      const bitsInCurrentByte = 8 - (offset & 7);
      const bitsFromHere = Math.min(bitsToRead, bitsInCurrentByte);
      const shift = bitsInCurrentByte - bitsFromHere;
      const mask = (1 << bitsFromHere) - 1;
      result = (result * (1 << bitsFromHere)) + ((this.data[byteIndex] >>> shift) & mask);
      offset += bitsFromHere;
      bitsToRead -= bitsFromHere;
    }
    this.bitPos = offset;
    return result >>> 0;
  }

  readUnsignedByte() {
    if (this.bytePos >= this.data.length) throw new RangeError(`Buffer exhausted (readUnsignedByte bytePos=${this.bytePos} len=${this.data.length})`);
    return this.data[this.bytePos++] & 0xff;
  }
  readByte() { return (this.readUnsignedByte() << 24) >> 24; }
  readUnsignedByteA() { return (this.readUnsignedByte() - 128) & 0xff; }
  readUnsignedByteC() { return -this.readUnsignedByte() & 0xff; }
  readUnsignedByteS() { return (128 - this.readUnsignedByte()) & 0xff; }
  readUnsignedShortLE() { const low = this.readUnsignedByte(); return (this.readUnsignedByte() << 8) | low; }
  readUnsignedShortBE() { const high = this.readUnsignedByte(); return (high << 8) | this.readUnsignedByte(); }
  readUnsignedShortLEA() { const low = (this.readUnsignedByte() - 128) & 0xff; return (this.readUnsignedByte() << 8) | low; }
  readUnsignedShortBEA() { const high = this.readUnsignedByte(); return (high << 8) | ((this.readUnsignedByte() - 128) & 0xff); }
  readByteNeg() { return ((0 - this.readUnsignedByte()) << 24) >> 24; }
  readByteSub() { return ((128 - this.readUnsignedByte()) << 24) >> 24; }
  readUnsignedIntME() {
    const a = this.readUnsignedByte(); const b = this.readUnsignedByte(); const c = this.readUnsignedByte(); const d = this.readUnsignedByte();
    return (((c << 24) >>> 0) + ((d << 16) >>> 0) + ((a << 8) >>> 0) + (b >>> 0)) >>> 0;
  }
  readUnsignedIntIME() { return this.readUnsignedIntME(); }
  readUShortSmart() {
    if (this.bytePos >= this.data.length) throw new RangeError(`Buffer exhausted (readUShortSmart bytePos=${this.bytePos})`);
    return (this.data[this.bytePos] & 0xff) < 128 ? this.readUnsignedByte() : (this.readUnsignedShortBE() - 32768) | 0;
  }
  readStringCp1252NullTerminated() {
    const start = this.bytePos;
    while (this.bytePos < this.data.length && this.data[this.bytePos] !== 0) this.bytePos++;
    const text = this.bytePos > start ? cp1252.decode(this.data.subarray(start, this.bytePos)) : "";
    if (this.bytePos < this.data.length) this.bytePos++; // the terminator
    return text;
  }
  readBytes(length) {
    if (length < 0 || this.bytePos + length > this.data.length) throw new RangeError("Invalid byte length");
    const slice = this.data.subarray(this.bytePos, this.bytePos + length);
    this.bytePos += length;
    return slice;
  }
}

const toSignedByte = (value) => (value > 127 ? value - 256 : value);
const toSubCoord = (tile) => (tile << 7) + 64;

// client/game/sync/ForcedMovementReader.ts
function readForcedMovement(stream, cycleBase) {
  const startDeltaX = toSignedByte(stream.readUnsignedByteS());
  const startDeltaY = stream.readByte() | 0;
  const endDeltaX = stream.readByte() | 0;
  const endDeltaY = toSignedByte(stream.readUnsignedByteA());
  const startCycle = (cycleBase + (stream.readUnsignedShortBEA() | 0)) | 0;
  const endCycle = (cycleBase + (stream.readUnsignedShortBE() | 0)) | 0;
  const direction = stream.readUnsignedShortLEA() | 0;
  return { startDeltaX, startDeltaY, endDeltaX, endDeltaY, startCycle, endCycle, direction };
}

// ------------------------------------------------------------------------------------------------
// PlayerSyncContext (client/game/sync/PlayerSyncContext.ts)
// ------------------------------------------------------------------------------------------------
class PlayerSyncContext {
  constructor(maxPlayers = 2048) {
    this.maxPlayers = maxPlayers;
    this.flags = new Uint8Array(maxPlayers);
    this.states = new Array(maxPlayers); // each made when its player is first told of (stateFor)
    this.playersIndices = [];
    this.emptyIndices = [];
    this.pendingUpdateIndices = [];
    this.pendingRemovalIndices = [];
    this.localIndex = -1;
    this.baseX = 0;
    this.baseY = 0;
  }

  setBase(baseX, baseY) { this.baseX = baseX | 0; this.baseY = baseY | 0; }
  setLocalIndex(index) { this.localIndex = index | 0; this.ensureInitialIndexLists(); }
  beginCycle() { this.pendingUpdateIndices.length = 0; this.pendingRemovalIndices.length = 0; }
  stateFor(index) {
    const at = index & (this.maxPlayers - 1);
    return (this.states[at] ??= {
      index: at, active: false, tileX: 0, tileY: 0, level: 0, running: false, orientation: 0, hasKnownPosition: false, movementType: 1,
    });
  }

  deactivate(index) {
    const state = this.stateFor(index);
    if (!state.active) return;
    state.active = false;
    state.running = false;
    this.pendingRemovalIndices.push(index);
  }

  markForUpdate(index) {
    if (!this.states[index]?.active) return;
    if (!this.pendingUpdateIndices.includes(index)) this.pendingUpdateIndices.push(index);
  }

  ensureInitialIndexLists() {
    if (this.playersIndices.length > 0 || this.emptyIndices.length > 0) return;
    const local = this.localIndex | 0;
    if (local >= 0 && local < this.maxPlayers) this.stateFor(local).active = true;
    for (let i = 1; i < this.maxPlayers; i++) {
      if (i === local) this.playersIndices.push(i);
      else this.emptyIndices.push(i);
    }
  }

  endUpdatePlayersCycle() {
    for (let i = 1; i < this.maxPlayers; i++) this.flags[i] = (this.flags[i] >>> 1) & 0xff;
    this.playersIndices.length = 0;
    this.emptyIndices.length = 0;
    for (let i = 1; i < this.maxPlayers; i++) {
      if (this.states[i]?.active) this.playersIndices.push(i);
      else this.emptyIndices.push(i);
    }
  }
}

function clampTraversal(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const v = value | 0;
  return v < -1 || v > 2 ? undefined : v;
}
function resolveTraversalDefault(state) {
  const raw = clampTraversal(state.movementType);
  return raw === undefined || raw < 0 ? 1 : raw | 0;
}

// ------------------------------------------------------------------------------------------------
// PlayerUpdateDecoder (client/game/sync/PlayerUpdateDecoder.ts)
// ------------------------------------------------------------------------------------------------
class PlayerUpdateDecoder {
  /** `isWorldEntityTile(x, y)`: whether a tile is in a world entity's own scene (a boat deck), as ClientState answers. */
  constructor({ isWorldEntityTile = () => false } = {}) {
    this.isWorldEntityTile = isWorldEntityTile;
  }

  isOutsideScene(context, tileX, tileY) {
    if (this.isWorldEntityTile(tileX | 0, tileY | 0)) return false;
    const localX = (tileX | 0) - (context.baseX | 0);
    const localY = (tileY | 0) - (context.baseY | 0);
    return localX < 0 || localX >= SCENE_SIZE || localY < 0 || localY >= SCENE_SIZE;
  }

  decode(buffer, context, { packetSize, loopCycle, clientCycle = loopCycle }) {
    const stream = new BitStream(buffer);
    const movements = [];
    const spawns = [];
    const updateBlocks = new Map();
    context.beginCycle();
    context.ensureInitialIndexLists();
    stream.initBitAccess();
    this.readUpdatePlayers(stream, context, movements, spawns);
    stream.finishBitAccess();
    context.endUpdatePlayersCycle();
    this.readUpdateBlocks(stream, context, updateBlocks, movements, loopCycle, clientCycle);
    const expected = packetSize | 0 || stream.length;
    if ((stream.bytePosition | 0) !== (expected | 0)) {
      throw new RangeError(`player sync: packet offset=${stream.bytePosition | 0} expected=${expected | 0}`);
    }
    return {
      baseX: context.baseX, baseY: context.baseY, localIndex: context.localIndex | 0, loopCycle: loopCycle | 0, clientCycle,
      movements, spawns, removals: context.pendingRemovalIndices.map((index) => ({ index })), updateBlocks,
    };
  }

  readSkipCount(stream) {
    const kind = stream.readBits(2) & 0x3;
    if (kind === 0) return 0;
    if (kind === 1) return stream.readBits(5) & 0x1f;
    if (kind === 2) return stream.readBits(8) & 0xff;
    return stream.readBits(11) & 0x7ff;
  }

  readUpdatePlayers(stream, context, movements, spawns) {
    const flags = context.flags;
    const players = context.playersIndices.slice();
    const empty = context.emptyIndices.slice();
    let skip = 0;
    const processPlayers = (wantBit0) => {
      for (const index of players) {
        if ((flags[index] & 1) !== wantBit0) continue;
        if (skip > 0) { skip--; flags[index] = (flags[index] | 2) & 0xff; continue; }
        if (stream.readBits(1) === 0) {
          skip = this.readSkipCount(stream);
          flags[index] = (flags[index] | 2) & 0xff;
        } else {
          this.readPlayerUpdate(stream, context, index, movements, spawns);
        }
      }
      if (skip !== 0) throw new RangeError(`player sync: players pass skip=${skip}`);
    };
    const processEmpty = (wantBit0) => {
      for (const index of empty) {
        if ((flags[index] & 1) !== wantBit0) continue;
        if (skip > 0) { skip--; flags[index] = (flags[index] | 2) & 0xff; continue; }
        if (stream.readBits(1) === 0) {
          skip = this.readSkipCount(stream);
          flags[index] = (flags[index] | 2) & 0xff;
        } else if (this.readExternalPlayerUpdate(stream, context, index, spawns)) {
          flags[index] = (flags[index] | 2) & 0xff;
        }
      }
      if (skip !== 0) throw new RangeError(`player sync: empty pass skip=${skip}`);
    };
    processPlayers(0);
    stream.finishBitAccess();
    stream.initBitAccess();
    processPlayers(1);
    stream.finishBitAccess();
    stream.initBitAccess();
    processEmpty(1);
    stream.finishBitAccess();
    stream.initBitAccess();
    processEmpty(0);
  }

  readPlayerUpdate(stream, context, index, movements, spawns) {
    const needsUpdate = stream.readBits(1) === 1;
    if (needsUpdate) context.markForUpdate(index);
    const moveType = stream.readBits(2) & 0x3;
    const state = context.stateFor(index);
    if (!state.active) state.active = true;
    const isLocal = (context.localIndex | 0) === (index | 0);
    const localOutOfBounds = isLocal && !this.isWorldEntityTile(state.tileX | 0, state.tileY | 0) && (
      (state.tileX | 0) - (context.baseX | 0) < 12 || (state.tileX | 0) - (context.baseX | 0) >= 92
      || (state.tileY | 0) - (context.baseY | 0) < 12 || (state.tileY | 0) - (context.baseY | 0) >= 92);

    if (moveType === 0) {
      if (needsUpdate) { state.pendingMove = undefined; return; }
      if (isLocal) return;
      const plane = (state.level | 0) & 0x3;
      state.regionPacked = (plane << 28) | (((state.tileX >>> 13) & 0xff) << 14) | ((state.tileY >>> 13) & 0xff);
      state.cachedOrientation = state.orientation & 2047;
      state.targetIndex = typeof state.targetIndex === "number" ? state.targetIndex | 0 : -1;
      context.deactivate(index);
      if (stream.readBits(1) === 1) this.readExternalPlayerUpdate(stream, context, index, spawns);
      return;
    }
    if (moveType === 1) {
      const dir = stream.readBits(3) & 0x7;
      const delta = directionToDelta(dir);
      const targetX = (state.tileX + delta.dx) | 0;
      const targetY = (state.tileY + delta.dy) | 0;
      if (needsUpdate && !localOutOfBounds) {
        state.pendingMove = { tileX: targetX, tileY: targetY, directions: [dir], movedTwoTiles: false };
      } else {
        const traversal = resolveTraversalDefault(state);
        this.applyStep(context, state, dir, traversal === 2, traversal, index, movements);
      }
      return;
    }
    if (moveType === 2) {
      const delta = runDirectionToDelta(stream.readBits(4) & 0xf);
      if (!delta) return;
      const targetX = (state.tileX + delta.dx) | 0;
      const targetY = (state.tileY + delta.dy) | 0;
      if (needsUpdate && !localOutOfBounds) {
        state.pendingMove = { tileX: targetX, tileY: targetY, directions: [], movedTwoTiles: true };
      } else {
        this.applyMultiStepDelta(context, state, targetX, targetY, resolveTraversalDefault(state), index, movements);
      }
      return;
    }
    // moveType 3: a relative or absolute displacement.
    const absolute = stream.readBits(1) === 1;
    let targetX = state.tileX | 0;
    let targetY = state.tileY | 0;
    let targetPlane = state.level | 0;
    if (!absolute) {
      const packed = stream.readBits(12) & 0xfff;
      let dx = (packed >>> 5) & 0x1f;
      if (dx > 15) dx -= 32;
      let dy = packed & 0x1f;
      if (dy > 15) dy -= 32;
      targetX = (targetX + dx) | 0;
      targetY = (targetY + dy) | 0;
      targetPlane = (targetPlane + ((packed >>> 10) & 0x3)) & 0x3;
    } else {
      const packed = stream.readBits(30) >>> 0;
      targetX = (targetX + ((packed >>> 14) & 0x3fff)) & 0x3fff;
      targetY = (targetY + (packed & 0x3fff)) & 0x3fff;
      targetPlane = (targetPlane + ((packed >>> 28) & 0x3)) & 0x3;
    }
    state.level = targetPlane;
    if (localOutOfBounds) {
      Object.assign(state, { tileX: targetX, tileY: targetY, running: false, hasKnownPosition: true });
      movements.push({ index, mode: "teleport", tile: { x: targetX, y: targetY, level: targetPlane }, snap: true });
    } else if (needsUpdate) {
      state.pendingMove = { tileX: targetX, tileY: targetY, directions: [], movedTwoTiles: false, teleport: true };
    } else {
      this.applyMultiStepDelta(context, state, targetX, targetY, resolveTraversalDefault(state), index, movements);
    }
  }

  readExternalPlayerUpdate(stream, context, index, spawns) {
    const type = stream.readBits(2) & 0x3;
    const state = context.stateFor(index);
    const packed0 = state.regionPacked ?? 0;
    const plane0 = (packed0 >>> 28) & 0x3;
    const regionX0 = (packed0 >>> 14) & 0xff;
    const regionY0 = packed0 & 0xff;
    if (type === 0) {
      if (stream.readBits(1) === 1) this.readExternalPlayerUpdate(stream, context, index, spawns);
      const packed = state.regionPacked ?? 0;
      const plane = (packed >>> 28) & 0x3;
      const regionX = (packed >>> 14) & 0xff;
      const regionY = packed & 0xff;
      const coordX = stream.readBits(13) & 0x1fff;
      const coordY = stream.readBits(13) & 0x1fff;
      let worldViewId = -1;
      if (stream.readBits(1) === 1) {
        worldViewId = stream.readBits(16) & 0xffff;
        if (worldViewId === 0) worldViewId = -1;
      }
      const needsUpdate = stream.readBits(1) === 1;
      const worldX = (regionX << 13) | coordX;
      const worldY = (regionY << 13) | coordY;
      Object.assign(state, { active: true, tileX: worldX, tileY: worldY, level: plane, running: false, hasKnownPosition: true, pendingMove: undefined });
      if (typeof state.cachedOrientation === "number") state.orientation = state.cachedOrientation & 2047;
      if (needsUpdate) context.markForUpdate(index);
      spawns.push({ index, tile: { x: worldX, y: worldY, level: plane }, worldViewId });
      return true;
    }
    if (type === 1) {
      const plane = (plane0 + (stream.readBits(2) & 0x3)) & 0x3;
      state.regionPacked = (plane << 28) | (packed0 & 0x0fffffff);
      return false;
    }
    if (type === 2) {
      const packed = stream.readBits(5) & 0x1f;
      const dir = packed & 0x7;
      const step = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]][dir];
      const regionX = (regionX0 + step[0]) & 0xff;
      const regionY = (regionY0 + step[1]) & 0xff;
      const plane = (plane0 + ((packed >>> 3) & 0x3)) & 0x3;
      state.regionPacked = (plane << 28) | (regionX << 14) | regionY;
      return false;
    }
    const packed = stream.readBits(18) & 0x3ffff;
    const plane = (plane0 + ((packed >>> 16) & 0x3)) & 0x3;
    state.regionPacked = (plane << 28) | (((regionX0 + ((packed >>> 8) & 0xff)) & 0xff) << 14) | ((regionY0 + (packed & 0xff)) & 0xff);
    return false;
  }

  readUpdateBlocks(stream, context, blocks, movements, loopCycle, clientCycle) {
    for (const index of context.pendingUpdateIndices) {
      const state = context.stateFor(index);
      if (!state.active) continue;
      let mask = stream.readUnsignedByte();
      if ((mask & 0x80) !== 0) mask |= stream.readUnsignedByte() << 8;
      if ((mask & 0x4000) !== 0) mask |= stream.readUnsignedByte() << 16;
      const update = {};
      if (mask & PlayerUpdateMask.ForcedChat) update.forcedChat = stream.readStringCp1252NullTerminated();
      if (mask & PlayerUpdateMask.FaceDirection) update.faceDir = (stream.readUnsignedShortLE() | 0) & 2047;
      if (mask & PlayerUpdateMask.FaceEntity) {
        const low = stream.readUnsignedShortBE();
        const packed = ((stream.readUnsignedByte() << 16) | low) >>> 0;
        update.faceEntity = packed === 0xffffff ? -1 : packed;
        state.targetIndex = update.faceEntity;
      }
      if (mask & PlayerUpdateMask.PublicChat) {
        const chat = this.readChat(stream);
        if (chat) update.chat = chat;
      }
      if (mask & PlayerUpdateMask.Animation) {
        let seq = stream.readUnsignedShortLEA();
        if (seq === 65535) seq = -1;
        update.animation = { seqId: seq, delay: stream.readUnsignedByte() };
      }
      if (mask & PlayerUpdateMask.ExtendedPublicChat) {
        const chat = this.readExtendedChat(stream);
        if (chat) update.chat = chat;
      }
      if (mask & PlayerUpdateMask.Hitsplats) {
        const { hits, healthBars } = readHitsplats(stream, clientCycle, "player");
        if (hits.length > 0) update.hitsplats = hits;
        if (healthBars.length > 0) update.healthBars = healthBars;
      }
      if (mask & PlayerUpdateMask.MovementType) {
        update.movementType = toSignedByte(stream.readUnsignedByteC()) | 0;
        const normalized = clampTraversal(update.movementType);
        if (normalized !== undefined) state.movementType = normalized;
      }
      if (mask & PlayerUpdateMask.Appearance) {
        const length = stream.readUnsignedByteC();
        update.appearance = decodeAppearance(stream.readBytes(length));
      }
      if (mask & PlayerUpdateMask.Actions) {
        update.actions = [stream.readStringCp1252NullTerminated(), stream.readStringCp1252NullTerminated(), stream.readStringCp1252NullTerminated()];
      }
      if (mask & PlayerUpdateMask.ForceMovement) {
        const fm = readForcedMovement(stream, clientCycle);
        if (state.pendingMove?.teleport) {
          movements.push({ index, mode: "teleport", tile: { x: state.pendingMove.tileX, y: state.pendingMove.tileY, level: state.level }, snap: true });
        }
        const baseX = state.pendingMove ? state.pendingMove.tileX : state.tileX;
        const baseY = state.pendingMove ? state.pendingMove.tileY : state.tileY;
        fm.startTileX = (baseX + fm.startDeltaX) | 0;
        fm.startTileY = (baseY + fm.startDeltaY) | 0;
        fm.endTileX = (baseX + fm.endDeltaX) | 0;
        fm.endTileY = (baseY + fm.endDeltaY) | 0;
        update.forcedMovement = fm;
        Object.assign(state, { tileX: fm.endTileX, tileY: fm.endTileY, running: false, hasKnownPosition: true, pendingMove: undefined });
      }
      if (mask & PlayerUpdateMask.MovementFlag) update.movementFlag = toSignedByte(stream.readUnsignedByteS()) | 0;
      if (mask & PlayerUpdateMask.SpotAnimation) {
        const count = stream.readUnsignedByteA() | 0;
        const spots = [];
        for (let i = 0; i < count; i++) {
          const slot = stream.readUnsignedByte() | 0;
          const id = stream.readUnsignedShortBE() | 0;
          const packed = stream.readUnsignedIntIME() >>> 0;
          spots.push({ slot: slot & 0xff, id: id === 65535 ? -1 : id, height: (packed >>> 16) & 0xffff, delay: (packed & 0xffff) + (clientCycle | 0) });
        }
        if (spots.length > 0) update.spotAnimations = spots;
      }
      if (mask & PlayerUpdateMask.ColorOverride) {
        const startCycle = (clientCycle + (stream.readUnsignedShortLE() | 0)) | 0;
        const endCycle = (clientCycle + (stream.readUnsignedShortLE() | 0)) | 0;
        const hue = toSignedByte(stream.readUnsignedByteS());
        const sat = stream.readByte() | 0;
        const lum = toSignedByte(stream.readUnsignedByteA());
        const amount = toSignedByte(stream.readUnsignedByteC());
        update.colorOverride = { startCycle, endCycle, hue, sat, lum, amount };
      }
      blocks.set(index, update);
      if (state.pendingMove) {
        const pending = state.pendingMove;
        state.pendingMove = undefined;
        const override = typeof update.movementFlag === "number" ? update.movementFlag | 0 : -1;
        if (override === 127) {
          Object.assign(state, { tileX: pending.tileX | 0, tileY: pending.tileY | 0, running: false, hasKnownPosition: true });
          movements.push({ index, mode: "teleport", tile: { x: state.tileX, y: state.tileY, level: state.level }, snap: true });
          continue;
        }
        let traversal = override !== -1 ? clampTraversal(override) : clampTraversal(state.movementType);
        if (traversal === undefined || traversal < 0) traversal = 1;
        const running = traversal === 2;
        Object.assign(state, { tileX: pending.tileX | 0, tileY: pending.tileY | 0, running, hasKnownPosition: true });
        movements.push({ index, mode: running ? "run" : "walk", tile: { x: state.tileX, y: state.tileY, level: state.level }, running, directions: pending.directions });
      }
    }
  }

  applyStep(context, state, networkDir, running, traversal, index, movements) {
    const delta = directionToDelta(networkDir & 0x7);
    state.tileX += delta.dx;
    state.tileY += delta.dy;
    state.hasKnownPosition = true;
    if (this.isOutsideScene(context, state.tileX, state.tileY)) {
      state.running = false;
      movements.push({ index, mode: "teleport", tile: { x: state.tileX, y: state.tileY, level: state.level }, snap: true });
      return;
    }
    state.running = running;
    movements.push({ index, mode: running ? "run" : "walk", tile: { x: state.tileX, y: state.tileY, level: state.level }, running, directions: [networkDir & 7] });
  }

  applyMultiStepDelta(context, state, targetX, targetY, traversal, index, movements) {
    state.tileX = targetX | 0;
    state.tileY = targetY | 0;
    state.hasKnownPosition = true;
    if (this.isOutsideScene(context, state.tileX, state.tileY)) {
      state.running = false;
      movements.push({ index, mode: "teleport", tile: { x: state.tileX, y: state.tileY, level: state.level }, snap: true });
      return;
    }
    const run = traversal === 2;
    state.running = run;
    movements.push({ index, mode: run ? "run" : "walk", tile: { x: state.tileX, y: state.tileY, level: state.level }, running: run });
  }

  // Public chat in an update block (the server sends public chat as a chat packet instead, ChatPacketListener): the text is
  // Huffman-packed with the cache's table, which the server does not load; it is read as plain CP1252, as the client falls back to.
  readChat(stream) {
    const packedColor = stream.readUnsignedShortLE();
    const playerType = stream.readUnsignedByteS();
    const autoChat = (stream.readUnsignedByteS() | 0) === 1;
    const payload = stream.readBytes(stream.readUnsignedByteC());
    if (payload.length === 0) return undefined;
    return { color: packedColor >>> 8, effect: packedColor & 0xff, playerType, autoChat, text: cp1252.decode(payload) };
  }

  readExtendedChat(stream) {
    const packedColor = stream.readUnsignedShortLE();
    const playerType = stream.readUnsignedByteC();
    const autoChat = (stream.readUnsignedByteS() | 0) === 1;
    const length = stream.readUnsignedByteC();
    const colorId = packedColor >>> 8;
    const extraLen = colorId >= 13 && colorId <= 20 ? colorId - 12 : 0;
    const payload = stream.readBytes(length);
    if (payload.length === 0) return undefined;
    for (let i = 0; i < extraLen; i++) stream.readUnsignedByteA();
    return { color: colorId, effect: packedColor & 0xff, playerType, autoChat, text: cp1252.decode(payload) };
  }
}

/** The hitsplat and health bar lists of a player's (`kind` "player") or an NPC's update block; their byte transforms differ. */
function readHitsplats(stream, clientCycle, kind) {
  const npc = kind === "npc";
  const hits = [];
  const count = (npc ? stream.readUnsignedByteS() : stream.readUnsignedByteC()) | 0;
  for (let i = 0; i < count; i++) {
    let type = -1;
    let damage = -1;
    let type2 = -1;
    let damage2 = -1;
    const first = stream.readUShortSmart() | 0;
    if (first === 32767) {
      type = stream.readUShortSmart() | 0;
      damage = stream.readUShortSmart() | 0;
      type2 = stream.readUShortSmart() | 0;
      damage2 = stream.readUShortSmart() | 0;
    } else if (first !== 32766) {
      type = first;
      damage = stream.readUShortSmart() | 0;
    }
    hits.push({ type, damage, type2, damage2, delayCycles: stream.readUShortSmart() | 0 });
  }
  const healthBars = [];
  const healthCount = (npc ? stream.readUnsignedByteA() : stream.readUnsignedByteC()) | 0;
  for (let i = 0; i < healthCount; i++) {
    const id = stream.readUShortSmart() | 0;
    const value = stream.readUShortSmart() | 0;
    if (value !== 32767) {
      const delayCycles = stream.readUShortSmart() | 0;
      const health = (npc ? stream.readUnsignedByteC() : stream.readUnsignedByte()) | 0;
      const health2 = value > 0 ? (npc ? stream.readUnsignedByteS() : stream.readUnsignedByteA()) | 0 : health;
      healthBars.push({ id, cycle: ((clientCycle | 0) + delayCycles) | 0, health, health2, cycleOffset: value });
    } else {
      healthBars.push({ id, cycle: clientCycle | 0, health: 0, health2: 0, cycleOffset: 0, removed: true });
    }
  }
  return { hits, healthBars };
}

// ------------------------------------------------------------------------------------------------
// NpcUpdateDecoder (client/game/sync/NpcUpdateDecoder.ts)
// ------------------------------------------------------------------------------------------------
class NpcUpdateDecoder {
  constructor() {
    this.npcIndices = [];
    this.typeIds = new Map();
  }

  reset() {
    this.npcIndices.length = 0;
    this.typeIds.clear();
  }

  decode(buffer, opts) {
    const stream = new BitStream(buffer);
    const removals = [];
    const spawns = [];
    const movements = [];
    const updateBlocks = new Map();
    stream.initBitAccess();
    const count = stream.readBits(8) | 0;
    if (count < this.npcIndices.length) {
      for (let i = count; i < this.npcIndices.length; i++) removals.push(this.npcIndices[i] | 0);
    }
    if (count !== this.npcIndices.length) {
      // A desync: the client drops its list and the server adds everything back.
      for (const id of this.npcIndices) removals.push(id | 0);
      this.npcIndices = [];
      this.typeIds.clear();
      return { spawns: [], removals, movements: [], updateBlocks: new Map(), localNpcIds: [] };
    }
    const nextIndices = [];
    const needsUpdateIds = [];
    for (let i = 0; i < count; i++) {
      const npcId = this.npcIndices[i] | 0;
      if ((stream.readBits(1) | 0) === 0) { nextIndices.push(npcId); continue; }
      const moveType = stream.readBits(2) | 0;
      if (moveType === 0) {
        nextIndices.push(npcId);
        needsUpdateIds.push(npcId);
      } else if (moveType === 1) {
        nextIndices.push(npcId);
        const dir = stream.readBits(3) & 7;
        movements.push({ npcId, directions: [dir], traversals: [1] });
        if ((stream.readBits(1) | 0) === 1) needsUpdateIds.push(npcId);
      } else if (moveType === 2) {
        nextIndices.push(npcId);
        if ((stream.readBits(1) | 0) === 1) {
          const d0 = stream.readBits(3) & 7;
          const d1 = stream.readBits(3) & 7;
          movements.push({ npcId, directions: [d0, d1], traversals: [2, 2] });
        } else {
          movements.push({ npcId, directions: [stream.readBits(3) & 7], traversals: [0] });
        }
        if ((stream.readBits(1) | 0) === 1) needsUpdateIds.push(npcId);
      } else {
        removals.push(npcId);
      }
    }
    for (;;) {
      const npcId = stream.readBits(16) | 0;
      if (npcId === 0xffff) break;
      const needsUpdate = (stream.readBits(1) | 0) === 1;
      let worldViewId = -1;
      if ((stream.readBits(1) | 0) === 1) {
        worldViewId = stream.readBits(32) & 0xffff;
        if (worldViewId === 0) worldViewId = -1;
      }
      const teleport = (stream.readBits(1) | 0) === 1;
      const signed5 = () => { let v = stream.readBits(5) | 0; if (v > 15) v -= 32; return v; };
      const dy = opts.large ? (stream.readBits(8) << 24) >> 24 : signed5();
      const dx = opts.large ? (stream.readBits(8) << 24) >> 24 : signed5();
      const rot = (DIRECTION_TO_ORIENTATION[(stream.readBits(3) | 0) & 7] ?? 0) & 2047;
      const typeId = stream.readBits(16) | 0;
      const level = opts.crossFloor ? stream.readBits(2) : opts.level;
      const inMainWorld = worldViewId < 0;
      const viewBase = inMainWorld ? undefined : opts.worldViewBase?.(worldViewId);
      const baseX = inMainWorld ? (opts.rootTileX ?? opts.localTileX) : (viewBase?.x ?? opts.localTileX);
      const baseY = inMainWorld ? (opts.rootTileY ?? opts.localTileY) : (viewBase?.y ?? opts.localTileY);
      spawns.push({ npcId, typeId, tileX: (baseX | 0) + dx, tileY: (baseY | 0) + dy, level: level | 0, rot, teleport, worldViewId });
      nextIndices.push(npcId);
      if (needsUpdate) needsUpdateIds.push(npcId);
    }
    stream.finishBitAccess();
    for (const npcId of needsUpdateIds) {
      let mask = stream.readUnsignedByte() | 0;
      if (mask & 0x80) mask |= (stream.readUnsignedByte() | 0) << 8;
      if (mask & 0x4000) mask |= (stream.readUnsignedByte() | 0) << 16;
      const block = {};
      // ENABLED_OPS (0x2): one byte straight after the mask (as client NpcUpdateDecoder reads it).
      if (mask & 0x2) block.enabledOps = stream.readUnsignedByteA() & 0x1f;
      if (mask & 0x8) {
        let target = stream.readUnsignedShortLEA() & 0xffff;
        target |= stream.readUnsignedByteA() << 16;
        block.faceEntity = target === 0xffffff ? -1 : target;
      }
      if (mask & 0x20) {
        const { hits, healthBars } = readHitsplats(stream, opts.clientCycle, "npc");
        if (hits.length > 0) block.hitsplats = hits;
        if (healthBars.length > 0) block.healthBars = healthBars;
      }
      if (mask & 0x40) block.say = stream.readStringCp1252NullTerminated();
      if (mask & 0x100) {
        const startCycle = ((opts.clientCycle | 0) + (stream.readUnsignedShortBEA() | 0)) | 0;
        const endCycle = ((opts.clientCycle | 0) + (stream.readUnsignedShortBEA() | 0)) | 0;
        const hue = stream.readByteNeg();
        const sat = stream.readByteSub();
        const lum = stream.readByteNeg();
        const amount = (stream.readUnsignedByteS() << 24) >> 24;
        block.colorOverride = { startCycle, endCycle, hue, sat, lum, amount };
      }
      if (mask & 0x20000) {
        const list = [];
        const spotCount = stream.readUnsignedByte() | 0;
        for (let i = 0; i < spotCount; i++) {
          const slot = stream.readUnsignedByteA() | 0;
          const raw = stream.readUnsignedShortLE() | 0;
          const packed = stream.readUnsignedIntME() >>> 0;
          list.push({ slot: slot & 0xff, id: raw === 65535 ? -1 : raw, height: (packed >>> 16) & 0xffff, delayCycles: packed & 0xffff });
        }
        if (list.length > 0) block.spotAnims = list;
      }
      if (mask & 0x10) {
        let seqId = stream.readUnsignedShortBE() | 0;
        if (seqId === 65535) seqId = -1;
        block.seq = { id: seqId, delay: stream.readUnsignedByte() & 0xff };
      }
      if (mask & 0x200) {
        const icons = [];
        const iconCount = stream.readUnsignedByte() | 0;
        for (let i = 0; i < iconCount; i++) icons.push({ archiveId: stream.readUnsignedShortBE() | 0, spriteId: stream.readUnsignedByte() | 0 });
        block.headIcons = icons;
      }
      if (mask & 0x400) block.exactMove = readForcedMovement(stream, opts.clientCycle | 0);
      if (mask & 0x800) block.faceTile = { x: stream.readUnsignedShortBE() | 0, y: stream.readUnsignedShortBE() | 0 };
      if (mask & 0x1000) {
        const entries = [];
        const n = stream.readUnsignedByte() | 0;
        for (let i = 0; i < n; i++) entries.push({ slot: stream.readUnsignedByte() | 0, modelId: stream.readUnsignedShortLE() | 0 });
        block.modelCustomisation = entries;
      }
      if (mask & 0x2000) {
        const entries = [];
        const n = stream.readUnsignedByte() | 0;
        for (let i = 0; i < n; i++) {
          const slot = stream.readUnsignedByte() | 0;
          const seqId = stream.readUnsignedShortBE() | 0;
          entries.push({ slot, seqId: seqId === 0xffff ? -1 : seqId });
        }
        block.baseAnimations = entries;
      }
      if (mask & 0x8000) {
        const start = stream.readUnsignedShortBE() | 0;
        const end = stream.readUnsignedShortBE() | 0;
        const from = stream.readUnsignedShortBE() | 0;
        const to = stream.readUnsignedByte() | 0;
        block.transparency = { startCycle: (opts.clientCycle + start) | 0, endCycle: (opts.clientCycle + end) | 0, from: from === 0xffff ? -1 : from & 0xff, to };
      }
      if (mask & 0x40000) {
        const flags = stream.readUnsignedByte() | 0;
        const custom = {};
        if (flags & 0x1) {
          custom.models = [];
          const n = stream.readUnsignedByte() | 0;
          for (let i = 0; i < n; i++) { const model = stream.readUnsignedShortBE() | 0; custom.models.push(model === 0xffff ? -1 : model); }
        }
        if (flags & 0x2) {
          custom.recolours = [];
          const n = stream.readUnsignedByte() | 0;
          for (let i = 0; i < n; i++) custom.recolours.push({ from: stream.readUnsignedShortBE() | 0, to: stream.readUnsignedShortBE() | 0 });
        }
        if (flags & 0x4) custom.name = stream.readStringCp1252NullTerminated();
        if (flags & 0x8) custom.combatLevel = stream.readUnsignedShortBE() | 0;
        if (flags & 0x10) custom.noOps = true;
        block.typeCustomisation = custom;
      }
      if (mask & 0x80000) {
        const angle = stream.readUnsignedShortBE() & 2047;
        block.faceAngle = { angle, instant: (stream.readUnsignedByte() | 0) !== 0 };
      }
      if (Object.keys(block).length > 0) updateBlocks.set(npcId, block);
    }
    this.npcIndices = nextIndices.slice(0, 255);
    // A teleport is a removal and an add of the same NPC; the client keeps the NPC, as here.
    const readded = new Set(spawns.filter((spawn) => this.typeIds.get(spawn.npcId) === spawn.typeId).map((spawn) => spawn.npcId));
    const kept = removals.filter((npcId) => !readded.has(npcId));
    for (const npcId of kept) this.typeIds.delete(npcId);
    for (const spawn of spawns) this.typeIds.set(spawn.npcId, spawn.typeId);
    return { spawns, removals: kept, movements, updateBlocks, localNpcIds: this.npcIndices.slice() };
  }
}

// ------------------------------------------------------------------------------------------------
// Appearance (client/game/sync/AppearanceDecoder.ts)
// ------------------------------------------------------------------------------------------------
const WIRE_TO_EQUIP_SLOT = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 7: 6, 9: 7, 10: 8 };

/** A player's appearance block: name, combat level, head icons and worn items as a client draws them. Null when too short. */
function decodeAppearance(buffer) {
  if (!buffer || buffer.length < 10) return null;
  let at = 0;
  const u8 = () => (at < buffer.length ? buffer[at++] & 0xff : 0);
  const s8 = () => (u8() << 24) >> 24;
  const u16 = () => ((u8() << 8) | u8()) & 0xffff;
  const s32 = () => (u8() << 24) | (u8() << 16) | (u8() << 8) | u8() | 0;
  const text = () => {
    const start = at;
    while (at < buffer.length && buffer[at] !== 0) at++;
    const value = cp1252.decode(buffer.subarray(start, at));
    if (at < buffer.length) at++;
    return value;
  };
  const slot = () => {
    const high = u8();
    if (high === 0) return { type: "empty", value: -1, raw: 0 };
    const value = (high << 8) | u8();
    if (value >= 2048) return { type: "item", value: value - 2048, raw: value };
    if (value >= 256) return { type: "kit", value: value - 256, raw: value };
    return { type: "empty", value: -1, raw: value };
  };
  const gender = u8();
  const headIconPk = s8();
  const headIconPrayer = s8();
  const equipment = new Array(12).fill(-1);
  let npcTransformationId = -1;
  for (let wire = 0; wire < 12; wire++) {
    const result = slot();
    if (wire === 0 && result.raw === 65535) { npcTransformationId = u16(); break; }
    if (result.type === "item" && WIRE_TO_EQUIP_SLOT[wire] !== undefined) equipment[WIRE_TO_EQUIP_SLOT[wire]] = result.value;
  }
  if (npcTransformationId === -1) for (let wire = 0; wire < 12; wire++) slot(); // the secondary (worn-over) set
  for (let i = 0; i < 5; i++) u8(); // body colours
  for (let i = 0; i < 7; i++) u16(); // idle, turn, walk, walk back, walk left, walk right, run
  const name = text();
  const combatLevel = u8();
  const skillLevel = u16();
  const isHidden = u8() === 1;
  const overrideFlags = u16();
  if (overrideFlags > 0 && overrideFlags !== 32768) {
    for (let wire = 0; wire < 12; wire++) if (((overrideFlags >> (12 - wire)) & 1) === 1) u16();
  }
  const actions = [text(), text(), text()];
  if (at < buffer.length) s8(); // pronouns
  const ammoQuantity = at < buffer.length ? Math.max(0, s32()) : 0;
  const ammoItemId = at < buffer.length ? s32() : -1;
  const ringItemId = at < buffer.length ? s32() : -1;
  if (ringItemId >= 0) equipment[9] = ringItemId;
  const weaponQuantity = at < buffer.length ? Math.max(0, s32()) : 0;
  return { gender, headIconPk, headIconPrayer, npcTransformationId, equipment, name, combatLevel, skillLevel, isHidden, actions,
    ammoQuantity, ammoItemId, ringItemId, weaponQuantity };
}

module.exports = {
  BitStream, PlayerSyncContext, PlayerUpdateDecoder, NpcUpdateDecoder, decodeAppearance, readForcedMovement,
  directionToDelta, DIRECTION_TO_ORIENTATION,
};
