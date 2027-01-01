import { DIRECTION_TO_ORIENTATION } from "../../common/Direction";
import { BitStream } from "./BitStream";
import { readForcedMovement } from "./ForcedMovementReader";
import type { ForcedMovementUpdate, HealthBarUpdate, HitsplatUpdate } from "./PlayerSyncTypes";
import type { NpcTypeCustomisation } from "../../custom/npcs/NpcModelOverrideRegistry";

/** TYPE_CUSTOMISATION (0x40000)'s leading flags: which fields follow. */
const TYPE_MODELS = 0x1;
const TYPE_RECOLOURS = 0x2;
const TYPE_NAME = 0x4;
const TYPE_COMBAT_LEVEL = 0x8;
const TYPE_NO_OPS = 0x10;
const TYPE_SIZE = 0x20;
const TYPE_LIKE = 0x40;

export type NpcSpotAnimUpdate = {
    slot: number;
    id: number;
    height: number;
    delayCycles: number;
};

export type NpcSpawn = {
    npcId: number;
    typeId: number;
    tileX: number;
    tileY: number;
    level: number;
    rot: number;
    teleport: boolean;
    worldViewId: number;
};

export type NpcMovement = {
    npcId: number;
    directions: number[];
    traversals: number[];
};

export type NpcUpdateBlock = {
    faceEntity?: number;
    hitsplats?: HitsplatUpdate[];
    healthBars?: HealthBarUpdate[];
    spotAnims?: NpcSpotAnimUpdate[];
    seq?: { id: number; delay: number };
    /** Overhead icons set by the server (an empty list clears them), each a sprite group and index. */
    headIcons?: Array<{ archiveId: number; spriteId: number }>;
    /** A glide between two tiles relative to the NPC (OSRS npc exact_move), cycles absolute. */
    exactMove?: ForcedMovementUpdate;
    /** A world tile to turn to once (OSRS npc face coord). */
    faceTile?: { x: number; y: number };
    /** A held facing (OSRS npc face angle); instant snaps to it, even an NPC that never turns. */
    faceAngle?: { angle: number; instant: boolean };
    /** Body-model slot overrides (OSRS npc model customisation); an empty list resets them. */
    modelCustomisation?: Array<{ slot: number; modelId: number }>;
    /**
     * This NPC's type as the server changed it (OSRS npc body customisation, name and level
     * change): a whole model list, recolours, name and combat level. No fields resets it.
     */
    typeCustomisation?: NpcTypeCustomisation;
    /** Which of the type's five options this one NPC offers (bit i set means option i+1). */
    enabledOps?: number;
    /** Stand / walk / turn sequence overrides (slots 0 idle, 1 walk, 2 turn left, 3 turn right); empty resets them. */
    baseAnimations?: Array<{ slot: number; seqId: number }>;
    /** A fade of its model: transparency `from` (-1: its current) to `to` (0 opaque, 255 invisible). */
    transparency?: { startCycle: number; endCycle: number; from: number; to: number };
    say?: string;
    colorOverride?: {
        startCycle: number;
        endCycle: number;
        hue: number;
        sat: number;
        lum: number;
        amount: number;
    };
};

export type NpcInfoFrame = {
    spawns: NpcSpawn[];
    removals: number[];
    movements: NpcMovement[];
    updateBlocks: Map<number, NpcUpdateBlock>;
    localNpcIds: number[];
};

/**
 * Decodes the NPC update packet.
 *
 * Notes:
 * - Maintains a local NPC id list internally.
 * - Only decodes the subset of update blocks that our server currently emits:
 *   FACE_ENTITY (0x8), HIT_MASK (0x20), COLOR_OVERRIDE (0x100), SPOTANIM2 (0x20000), SEQUENCE (0x10),
 *   HEAD_ICONS (0x200), EXACT_MOVE (0x400), FACE_TILE (0x800), MODEL_CUSTOMISATION (0x1000),
 *   BASE_ANIMATIONS (0x2000), TRANSPARENCY (0x8000), TYPE_CUSTOMISATION (0x40000),
 *   ENABLED_OPS (0x2, read straight after the mask).
 */
export class NpcUpdateDecoder {
    private npcIndices: number[] = [];
    /** Each local NPC's type, to tell a teleport (removed and re-added as itself) from a removal. */
    private typeIds = new Map<number, number>();

    reset(): void {
        this.npcIndices.length = 0;
        this.typeIds.clear();
    }

    decode(
        buffer: Uint8Array,
        opts: {
            large: boolean;
            crossFloor?: boolean;
            loopCycle: number;
            clientCycle: number;
            localTileX: number;
            localTileY: number;
            /** Reference for main-world NPCs; the local tile unless the player is on a boat. */
            rootTileX?: number;
            rootTileY?: number;
            /** Deck-scene base of a world view (the boat's deckBase); main-world NPCs use root. */
            worldViewBase?: (worldViewId: number) => { x: number; y: number } | undefined;
            level: number;
        },
    ): NpcInfoFrame {
        const stream = new BitStream(buffer);
        const removals: number[] = [];
        const spawns: NpcSpawn[] = [];
        const movements: NpcMovement[] = [];
        const updateBlocks = new Map<number, NpcUpdateBlock>();

        stream.initBitAccess();
        const count = stream.readBits(8) | 0;
        if (count < this.npcIndices.length) {
            for (let i = count; i < this.npcIndices.length; i++) {
                removals.push(this.npcIndices[i] | 0);
            }
        }
        if (count !== this.npcIndices.length) {
            // Desync detected — reset local list and let server re-add everything
            for (const id of this.npcIndices) removals.push(id | 0);
            this.npcIndices = [];
            this.typeIds.clear();
            return {
                spawns: [],
                removals,
                movements: [],
                updateBlocks: new Map(),
                localNpcIds: [],
            };
        }

        const nextIndices: number[] = [];
        const needsUpdateIds: number[] = [];

        for (let i = 0; i < count; i++) {
            const npcId = this.npcIndices[i] | 0;
            const flag = stream.readBits(1) | 0;
            if (flag === 0) {
                nextIndices.push(npcId);
                continue;
            }
            const moveType = stream.readBits(2) | 0;
            if (moveType === 0) {
                nextIndices.push(npcId);
                needsUpdateIds.push(npcId);
                continue;
            }
            if (moveType === 1) {
                nextIndices.push(npcId);
                const netDir = stream.readBits(3) | 0;
                const dir = netDir & 7;
                const needs = (stream.readBits(1) | 0) === 1;
                movements.push({
                    npcId,
                    directions: [dir],
                    traversals: [1],
                });
                if (needs) needsUpdateIds.push(npcId);
                continue;
            }
            if (moveType === 2) {
                nextIndices.push(npcId);
                const runFlag = (stream.readBits(1) | 0) === 1;
                if (runFlag) {
                    const net0 = stream.readBits(3) | 0;
                    const net1 = stream.readBits(3) | 0;
                    const d0 = net0 & 7;
                    const d1 = net1 & 7;
                    movements.push({
                        npcId,
                        directions: [d0, d1],
                        traversals: [2, 2],
                    });
                } else {
                    const net0 = stream.readBits(3) | 0;
                    const d0 = net0 & 7;
                    movements.push({
                        npcId,
                        directions: [d0],
                        traversals: [0],
                    });
                }
                const needs = (stream.readBits(1) | 0) === 1;
                if (needs) needsUpdateIds.push(npcId);
                continue;
            }
            if (moveType === 3) {
                removals.push(npcId);
                continue;
            }
        }

        // Add new NPCs.
        while (true) {
            // Server guarantees a 16-bit sentinel (65535).
            const npcId = stream.readBits(16) | 0;
            if (npcId === 0xffff) break;

            const needsUpdate = (stream.readBits(1) | 0) === 1;
            const hasExtra32 = (stream.readBits(1) | 0) === 1;
            let worldViewId = -1;
            if (hasExtra32) {
                worldViewId = stream.readBits(32) & 0xffff;
                if (worldViewId === 0) worldViewId = -1;
            }
            const teleport = (stream.readBits(1) | 0) === 1;

            const dy = opts.large
                ? ((stream.readBits(8) << 24) >> 24) | 0
                : (() => {
                      let v = stream.readBits(5) | 0;
                      if (v > 15) v -= 32;
                      return v | 0;
                  })();
            const dx = opts.large
                ? ((stream.readBits(8) << 24) >> 24) | 0
                : (() => {
                      let v = stream.readBits(5) | 0;
                      if (v > 15) v -= 32;
                      return v | 0;
                  })();

            const rotIdx = stream.readBits(3) | 0;
            const defaultRot = DIRECTION_TO_ORIENTATION[rotIdx & 7];
            const rot = (typeof defaultRot === "number" ? defaultRot : 0) & 2047;
            const typeId = stream.readBits(16) | 0;
            const level = opts.crossFloor ? stream.readBits(2) : opts.level;

            // Main-world NPCs are relative to the viewer's root tile; deck NPCs to the deck
            // scene base of their own world view (not necessarily the player's boat).
            const inMainWorld = worldViewId < 0;
            const viewBase = inMainWorld ? undefined : opts.worldViewBase?.(worldViewId);
            const baseX = inMainWorld
                ? (opts.rootTileX ?? opts.localTileX)
                : (viewBase?.x ?? opts.localTileX);
            const baseY = inMainWorld
                ? (opts.rootTileY ?? opts.localTileY)
                : (viewBase?.y ?? opts.localTileY);
            const tileX = (baseX | 0) + (dx | 0);
            const tileY = (baseY | 0) + (dy | 0);

            spawns.push({
                npcId,
                typeId,
                tileX,
                tileY,
                level: level | 0,
                rot,
                teleport,
                worldViewId,
            });
            nextIndices.push(npcId);
            if (needsUpdate) needsUpdateIds.push(npcId);
        }

        stream.finishBitAccess();

        // Update blocks (subset, in mask order for the bits we emit).
        for (const npcId of needsUpdateIds) {
            let mask = stream.readUnsignedByte() | 0;
            if ((mask & 0x80) !== 0) {
                mask |= (stream.readUnsignedByte() | 0) << 8;
            }
            if ((mask & 0x4000) !== 0) {
                mask |= (stream.readUnsignedByte() | 0) << 16;
            }

            const block: NpcUpdateBlock = {};

            // ENABLED_OPS (0x2): one byte, written straight after the mask. The menu leaves out the
            // options that are off.
            if ((mask & 0x2) !== 0) {
                block.enabledOps = stream.readUnsignedByteA();
            }

            // FACE_ENTITY (0x8)
            if ((mask & 0x8) !== 0) {
                let targetIndex = (stream.readUnsignedShortAddLE() | 0) & 0xffff;
                targetIndex |= (stream.readUnsignedByteAdd() & 0xff) << 16;
                if ((targetIndex | 0) === 0xffffff) targetIndex = -1;
                block.faceEntity = targetIndex | 0;
            }

            // HIT_MASK (0x20) (semantics differ from player HIT_MASK).
            if ((mask & 0x20) !== 0) {
                const hits: HitsplatUpdate[] = [];
                const hitCount = stream.readUnsignedByteSub() | 0;
                for (let i = 0; i < hitCount; i++) {
                    let type = stream.readUShortSmart() | 0;
                    let damage = -1;
                    let type2 = -1;
                    let damage2 = -1;
                    const raw = type | 0;
                    if (raw === 32767) {
                        type = stream.readUShortSmart() | 0;
                        damage = stream.readUShortSmart() | 0;
                        type2 = stream.readUShortSmart() | 0;
                        damage2 = stream.readUShortSmart() | 0;
                    } else if (raw !== 32766) {
                        damage = stream.readUShortSmart() | 0;
                    } else {
                        type = -1;
                    }
                    const delayCycles = stream.readUShortSmart() | 0;
                    hits.push({
                        type,
                        damage,
                        type2,
                        damage2,
                        delayCycles,
                    });
                }

                const bars: HealthBarUpdate[] = [];
                const barCount = stream.readUnsignedByteAdd() | 0;
                for (let i = 0; i < barCount; i++) {
                    const id = stream.readUShortSmart() | 0;
                    const cycleOffset = stream.readUShortSmart() | 0;
                    if (cycleOffset !== 32767) {
                        // OSRS: this delay is already in client cycles (Client.cycle units).
                        const delayCycles = stream.readUShortSmart() | 0;
                        const health = stream.readUnsignedByteNeg() | 0;
                        const health2 = cycleOffset > 0 ? stream.readUnsignedByteSub() | 0 : health;
                        bars.push({
                            id,
                            cycle: ((opts.clientCycle | 0) + delayCycles) | 0,
                            health,
                            health2,
                            cycleOffset,
                        });
                    } else {
                        bars.push({
                            id,
                            cycle: opts.clientCycle | 0,
                            health: 0,
                            health2: 0,
                            cycleOffset: 0,
                            removed: true,
                        });
                    }
                }

                if (hits.length > 0) block.hitsplats = hits;
                if (bars.length > 0) block.healthBars = bars;
            }

            // SAY (0x40) — NPC forced overhead chat
            if ((mask & 0x40) !== 0) {
                block.say = stream.readStringCp1252NullTerminated();
            }

            // COLOR_OVERRIDE (0x100)
            if ((mask & 0x100) !== 0) {
                const startCycle =
                    ((opts.clientCycle | 0) + (stream.readUnsignedShortAdd() | 0)) | 0;
                const endCycle = ((opts.clientCycle | 0) + (stream.readUnsignedShortAdd() | 0)) | 0;
                const hue = stream.readByteNeg();
                const sat = stream.readByteSub();
                const lum = stream.readByteNeg();
                const amount = (stream.readUnsignedByteSub() << 24) >> 24; // cast to signed byte
                block.colorOverride = { startCycle, endCycle, hue, sat, lum, amount };
            }

            // SPOT_ANIM2 list (0x20000)
            if ((mask & 0x20000) !== 0) {
                const list: NpcSpotAnimUpdate[] = [];
                const count = stream.readUnsignedByte() | 0;
                for (let i = 0; i < count; i++) {
                    const slot = stream.readUnsignedByteAdd() | 0;
                    const spotIdRaw = stream.readUnsignedShortLE() | 0;
                    const packed = stream.readUnsignedIntME() >>> 0;
                    const height = (packed >>> 16) & 0xffff;
                    const delayCycles = packed & 0xffff;
                    const spotId = spotIdRaw === 65535 ? -1 : spotIdRaw;
                    list.push({
                        slot: slot & 0xff,
                        id: spotId,
                        height: height | 0,
                        delayCycles: delayCycles | 0,
                    });
                }
                if (list.length > 0) block.spotAnims = list;
            }

            // SEQUENCE (0x10)
            if ((mask & 0x10) !== 0) {
                let seqId = stream.readUnsignedShortBE() | 0;
                if (seqId === 65535) seqId = -1;
                const delay = stream.readUnsignedByte() | 0;
                block.seq = { id: seqId | 0, delay: delay & 0xff };
            }

            // HEAD_ICONS (0x200): overhead prayers the server sets (the Hunllef's protection).
            if ((mask & 0x200) !== 0) {
                const count = stream.readUnsignedByte() | 0;
                const icons: Array<{ archiveId: number; spriteId: number }> = [];
                for (let i = 0; i < count; i++) {
                    const archiveId = stream.readUnsignedShortBE() | 0;
                    const spriteId = stream.readUnsignedByte() | 0;
                    icons.push({ archiveId, spriteId });
                }
                block.headIcons = icons;
            }

            // EXACT_MOVE (0x400): a glide between two tiles, laid out as players' forced movement.
            if ((mask & 0x400) !== 0) {
                block.exactMove = readForcedMovement(stream, opts.clientCycle | 0);
            }

            // FACE_TILE (0x800): a world tile to turn to once.
            if ((mask & 0x800) !== 0) {
                const x = stream.readUnsignedShortBE() | 0;
                const y = stream.readUnsignedShortBE() | 0;
                block.faceTile = { x, y };
            }

            // MODEL_CUSTOMISATION (0x1000): body-model slot replacements (empty = reset).
            if ((mask & 0x1000) !== 0) {
                const count = stream.readUnsignedByte() | 0;
                const entries: Array<{ slot: number; modelId: number }> = [];
                for (let i = 0; i < count; i++) {
                    const slot = stream.readUnsignedByte() | 0;
                    const modelId = stream.readUnsignedShortLE() | 0;
                    entries.push({ slot, modelId });
                }
                block.modelCustomisation = entries;
            }

            // BASE_ANIMATIONS (0x2000): the stand / walk / turn sequences to use instead of the type's.
            if ((mask & 0x2000) !== 0) {
                const count = stream.readUnsignedByte() | 0;
                const entries: Array<{ slot: number; seqId: number }> = [];
                for (let i = 0; i < count; i++) {
                    const slot = stream.readUnsignedByte() | 0;
                    const seqId = stream.readUnsignedShortBE() | 0;
                    entries.push({ slot, seqId: seqId === 0xffff ? -1 : seqId });
                }
                block.baseAnimations = entries;
            }

            // TRANSPARENCY (0x8000): a fade of the model (OSRS npc transparency).
            if ((mask & 0x8000) !== 0) {
                const start = stream.readUnsignedShortBE() | 0;
                const end = stream.readUnsignedShortBE() | 0;
                const from = stream.readUnsignedShortBE() | 0;
                const to = stream.readUnsignedByte() | 0;
                block.transparency = {
                    startCycle: ((opts.clientCycle | 0) + start) | 0,
                    endCycle: ((opts.clientCycle | 0) + end) | 0,
                    from: from === 0xffff ? -1 : from & 0xff,
                    to,
                };
            }

            // TYPE_CUSTOMISATION (0x40000): flags, then a whole model list, recolour pairs, a name
            // and a combat level, each when flagged. No flags resets the customisation.
            if ((mask & 0x40000) !== 0) {
                const flags = stream.readUnsignedByte() | 0;
                const custom: NpcTypeCustomisation = {};
                if ((flags & TYPE_MODELS) !== 0) {
                    const count = stream.readUnsignedByte() | 0;
                    custom.models = [];
                    for (let i = 0; i < count; i++) {
                        // 0xffff is -1: no model, so the NPC is drawn as nothing (the Hueycoatl's sunk tail).
                        const model = stream.readUnsignedShortBE() | 0;
                        custom.models.push(model === 0xffff ? -1 : model);
                    }
                }
                if ((flags & TYPE_RECOLOURS) !== 0) {
                    const count = stream.readUnsignedByte() | 0;
                    custom.recolours = [];
                    for (let i = 0; i < count; i++) {
                        const from = stream.readUnsignedShortBE() | 0;
                        const to = stream.readUnsignedShortBE() | 0;
                        custom.recolours.push({ from, to });
                    }
                }
                if ((flags & TYPE_NAME) !== 0) custom.name = stream.readStringCp1252NullTerminated();
                if ((flags & TYPE_COMBAT_LEVEL) !== 0) custom.combatLevel = stream.readUnsignedShortBE() | 0;
                if ((flags & TYPE_NO_OPS) !== 0) custom.noOps = true;
                if ((flags & TYPE_SIZE) !== 0) custom.size = (stream.readUnsignedShortBE() | 0) / 1000;
                if ((flags & TYPE_LIKE) !== 0) custom.like = stream.readUnsignedShortBE() | 0;
                block.typeCustomisation = custom;
            }

            // FACE_ANGLE (0x80000): an angle (0 south, 512 west, 1024 north, 1536 east) and whether to snap to it.
            if ((mask & 0x80000) !== 0) {
                const angle = stream.readUnsignedShortBE() & 2047;
                block.faceAngle = { angle, instant: (stream.readUnsignedByte() | 0) !== 0 };
            }

            if (Object.keys(block).length > 0) {
                updateBlocks.set(npcId | 0, block);
            }
        }

        this.npcIndices = nextIndices.slice(0, 255);
        // A teleport is sent as a removal and an add of the same NPC; like the game's client, keep
        // the NPC (its model, animation and any exact move) rather than destroying and rebuilding it.
        const readded = new Set(
            spawns.filter((spawn) => this.typeIds.get(spawn.npcId) === spawn.typeId).map((spawn) => spawn.npcId),
        );
        const kept = removals.filter((npcId) => !readded.has(npcId));
        for (const npcId of kept) this.typeIds.delete(npcId);
        for (const spawn of spawns) this.typeIds.set(spawn.npcId, spawn.typeId);
        return {
            spawns,
            removals: kept,
            movements,
            updateBlocks,
            localNpcIds: this.npcIndices.slice(),
        };
    }
}
