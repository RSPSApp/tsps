/**
 * ServerBinaryDecoder - Decode binary server packets
 *
 * Replaces JSON.parse for server-to-client messages.
 * Returns the same message format as the JSON protocol for compatibility.
 */
import { parsePluginMessage } from "../../common/network/PluginMessage";
import {
    INSTANCE_CHUNK_COUNT,
    PLANE_COUNT,
    deriveRegionsFromCenter,
    deriveRegionsFromTemplates,
} from "../../common/instance/InstanceTypes";
import { SERVER_PACKET_LENGTHS, ServerPacketId } from "../../common/packets/ServerPacketId";
import type { ProjectileLaunch } from "../../common/projectiles/ProjectileLaunch";
import type { ClanChannelDeltaEvent, ClanSettingsDeltaUpdate, KeyedClanChannel } from "../../common/social/Clans";
import type { FriendsChatSnapshot } from "../../common/social/FriendsChat";
import { Cs2ArrayObject } from "../../rs/cs2/Cs2ArrayObject";
import type { ClanSettings } from "../../rs/cs2/handlers/HandlerTypes";
import type { WorldEntityBuildArea } from "../../common/worldentity/WorldEntityTypes";

/** Camera easing ids, in the order the server encodes them (ClientProtocol CAMERA_EASINGS). */
const CAMERA_EASINGS = ["linear", "ease_in_out_sine", "ease_out_cubic", "ease_out_sine", "ease_in_sine"] as const;

/**
 * Binary packet buffer for client decoding
 */
function readFinePosition(reader: ServerPacketReader): import("../../common/movement/ContinuousMovementTypes").ContinuousMovementPosition {
    const index = reader.readShort(), seq = reader.readInt();
    const x = (reader.readInt() >>> 0) / 256, y = (reader.readInt() >>> 0) / 256;
    const rotation = reader.readShort(), level = reader.readByte(), flags = reader.readByte();
    return { index, seq, x, y, rotation, level, active: (flags & 1) !== 0,
        moving: (flags & 2) !== 0, running: (flags & 4) !== 0,
        blocked: (flags & 8) !== 0, snap: (flags & 16) !== 0 };
}

export class ServerPacketReader {
    readonly data: Uint8Array;
    offset: number = 0;
    private bitPos: number = 0;

    constructor(data: Uint8Array | ArrayBuffer) {
        this.data = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    }

    get remaining(): number {
        return this.data.length - this.offset;
    }

    initBitAccess(): void {
        this.bitPos = this.offset * 8;
    }

    readBits(count: number): number {
        let bytePos = this.bitPos >> 3;
        let bitOffset = 8 - (this.bitPos & 7);
        let value = 0;
        this.bitPos += count;
        while (count > bitOffset) {
            value += (this.data[bytePos++] & ((1 << bitOffset) - 1)) << (count - bitOffset);
            count -= bitOffset;
            bitOffset = 8;
        }
        if (count === bitOffset) {
            value += this.data[bytePos] & ((1 << bitOffset) - 1);
        } else {
            value += (this.data[bytePos] >> (bitOffset - count)) & ((1 << count) - 1);
        }
        return value;
    }

    finishBitAccess(): void {
        this.offset = (this.bitPos + 7) >> 3;
    }

    private ensureRemaining(bytes: number, op: string): void {
        if ((this.remaining | 0) < (bytes | 0)) {
            throw new RangeError(
                `Buffer exhausted (${op} need=${bytes} offset=${this.offset} len=${this.data.length})`,
            );
        }
    }

    // ========================================
    // READ METHODS
    // ========================================

    readByte(): number {
        this.ensureRemaining(1, "readByte");
        return this.data[this.offset++] & 0xff;
    }

    readSignedByte(): number {
        this.ensureRemaining(1, "readSignedByte");
        const v = this.data[this.offset++];
        return v > 127 ? v - 256 : v;
    }

    readShort(): number {
        this.ensureRemaining(2, "readShort");
        this.offset += 2;
        return ((this.data[this.offset - 2] & 0xff) << 8) | (this.data[this.offset - 1] & 0xff);
    }

    readSignedShort(): number {
        const v = this.readShort();
        return v > 32767 ? v - 65536 : v;
    }

    readUnsignedMediumIME(): number {
        this.ensureRemaining(3, "readUnsignedMediumIME");
        this.offset += 3;
        return (
            ((this.data[this.offset - 3] & 0xff) << 16) |
            ((this.data[this.offset - 1] & 0xff) << 8) |
            (this.data[this.offset - 2] & 0xff)
        );
    }

    readInt(): number {
        this.ensureRemaining(4, "readInt");
        this.offset += 4;
        return (
            ((this.data[this.offset - 4] & 0xff) << 24) |
            ((this.data[this.offset - 3] & 0xff) << 16) |
            ((this.data[this.offset - 2] & 0xff) << 8) |
            (this.data[this.offset - 1] & 0xff)
        );
    }

    /** A signed 64-bit big-endian value. */
    readLong(): bigint {
        const high = BigInt(this.readInt());
        const low = BigInt(this.readInt() >>> 0);
        return BigInt.asIntN(64, (high << 32n) | low);
    }

    readBoolean(): boolean {
        return this.readByte() !== 0;
    }

    readString(): string {
        let str = "";
        while (true) {
            this.ensureRemaining(1, "readString");
            const b = this.data[this.offset++] & 0xff;
            if (b === 0) break;
            str += String.fromCharCode(b);
        }
        return str;
    }

    readSmartByteShort(): number {
        this.ensureRemaining(1, "readSmartByteShort");
        const peek = this.data[this.offset] & 0xff;
        if (peek < 128) {
            return this.readByte();
        }
        return this.readShort() - 32768;
    }

    readBytes(length: number): Uint8Array {
        this.ensureRemaining(length | 0, "readBytes");
        const result = this.data.slice(this.offset, this.offset + length);
        this.offset += length;
        return result;
    }

    /** Read unsigned byte with ADD decoding: (value - 128) & 0xFF */
    readByteAdd(): number {
        return (this.data[this.offset++] - 128) & 0xff;
    }

    /** Read unsigned byte with NEG decoding: (0 - value) & 0xFF */
    readByteNeg(): number {
        return (0 - this.data[this.offset++]) & 0xff;
    }

    /** Read unsigned byte with SUB decoding: (128 - value) & 0xFF */
    readByteSub(): number {
        return (128 - this.data[this.offset++]) & 0xff;
    }

    /** Read signed byte with ADD decoding */
    readSignedByteAdd(): number {
        return ((this.data[this.offset++] - 128) << 24) >> 24;
    }

    /** Read signed byte with NEG decoding */
    readSignedByteNeg(): number {
        return ((0 - this.data[this.offset++]) << 24) >> 24;
    }

    /** Read signed byte with SUB decoding */
    readSignedByteSub(): number {
        return ((128 - this.data[this.offset++]) << 24) >> 24;
    }

    /** Read unsigned short little-endian: [low, high] */
    readShortLE(): number {
        this.offset += 2;
        return (this.data[this.offset - 2] & 0xff) | ((this.data[this.offset - 1] & 0xff) << 8);
    }

    /** Read unsigned short with ADD decoding: [high, low+128] -> big-endian */
    readShortAdd(): number {
        this.offset += 2;
        return (
            ((this.data[this.offset - 2] & 0xff) << 8) | ((this.data[this.offset - 1] - 128) & 0xff)
        );
    }

    /** Read unsigned short with ADD LE decoding: [low+128, high] -> little-endian */
    readShortAddLE(): number {
        this.offset += 2;
        return (
            ((this.data[this.offset - 2] - 128) & 0xff) | ((this.data[this.offset - 1] & 0xff) << 8)
        );
    }

    /** Read signed short little-endian */
    readSignedShortLE(): number {
        const v = this.readShortLE();
        return v > 32767 ? v - 65536 : v;
    }

    /** Read unsigned int little-endian: [b0, b1, b2, b3] */
    readIntLE(): number {
        this.offset += 4;
        return (
            ((this.data[this.offset - 4] & 0xff) |
                ((this.data[this.offset - 3] & 0xff) << 8) |
                ((this.data[this.offset - 2] & 0xff) << 16) |
                ((this.data[this.offset - 1] & 0xff) << 24)) >>>
            0
        );
    }

    /** Read unsigned int middle-endian: [b1, b0, b3, b2] */
    readIntME(): number {
        this.offset += 4;
        return (
            (((this.data[this.offset - 2] & 0xff) << 24) |
                ((this.data[this.offset - 1] & 0xff) << 16) |
                ((this.data[this.offset - 4] & 0xff) << 8) |
                (this.data[this.offset - 3] & 0xff)) >>>
            0
        );
    }

    /** Read unsigned int inverse middle-endian: [b2, b3, b0, b1] */
    readIntIME(): number {
        this.offset += 4;
        return (
            (((this.data[this.offset - 3] & 0xff) << 24) |
                ((this.data[this.offset - 4] & 0xff) << 16) |
                ((this.data[this.offset - 1] & 0xff) << 8) |
                (this.data[this.offset - 2] & 0xff)) >>>
            0
        );
    }
}

export interface CharacterSummary {
    name: string;
    combatLevel: number;
    totalLevel: number;
    lastPlayedAt: number;
    primary: boolean;
    hasSave: boolean;
}

export interface CharacterListPayload {
    maxCharacters: number;
    defaultIndex: number;
    characters: CharacterSummary[];
}

/**
 * Decoded message type (same format as JSON messages)
 */
export type DecodedServerMessage = {
    type: string;
    payload: any;
};

/**
 * Decode a single binary packet
 */
/**
 * One clientscript argument: a type byte, then 0 a string, 2 a long, 3 an int array or 4 a
 * string array (a u16 length, then the values), anything else an int. Arrays arrive as the
 * VM's array objects, so they go on the object stack like the cache's array arguments.
 */
function readScriptArg(reader: ServerPacketReader): number | string | bigint | Cs2ArrayObject {
    const type = reader.readByte();
    if (type === 0) return reader.readString();
    if (type === 2) return reader.readLong();
    if (type === 3 || type === 4) {
        const length = reader.readShort();
        const array = type === 3
            ? new Cs2ArrayObject("int", 0, length, length, true)
            : new Cs2ArrayObject("object", "", length, length, true);
        for (let i = 0; i < length; i++) array.setAt(i, type === 3 ? reader.readInt() : reader.readString());
        return array;
    }
    return reader.readInt();
}

export function decodeServerPacket(data: Uint8Array | ArrayBuffer): DecodedServerMessage | null {
    const reader = new ServerPacketReader(data);

    if (reader.remaining < 1) return null;

    const opcode = reader.readByte() as ServerPacketId;
    const fixedLength = SERVER_PACKET_LENGTHS[opcode];

    // Read length for variable packets
    let packetLength: number;
    if (fixedLength === -1) {
        if (reader.remaining < 1) return null;
        packetLength = reader.readByte();
    } else if (fixedLength === -2) {
        if (reader.remaining < 2) return null;
        packetLength = reader.readShort();
    } else {
        packetLength = fixedLength;
    }

    if (reader.remaining < packetLength) return null;

    const readGroundItemStack = (): any => {
        const id = reader.readInt();
        const itemId = reader.readShort();
        const quantity = reader.readInt();
        const tileX = reader.readShort();
        const tileY = reader.readShort();
        const tileLevel = reader.readByte();
        const createdTickRaw = reader.readInt();
        const privateUntilTickRaw = reader.readInt();
        const expiresTickRaw = reader.readInt();
        const ownerIdRaw = reader.readInt();
        const isPrivateRaw = reader.readBoolean();
        const ownershipRaw = reader.readByte();
        const enabledOps = reader.readByte() & 0x1f;

        const createdTick = createdTickRaw >= 0 ? createdTickRaw : undefined;
        const privateUntilTick = privateUntilTickRaw > 0 ? privateUntilTickRaw : undefined;
        const expiresTick = expiresTickRaw > 0 ? expiresTickRaw : undefined;
        const ownerId = ownerIdRaw >= 0 ? ownerIdRaw : undefined;
        const isPrivate = !!isPrivateRaw;
        const ownership = (
            ownershipRaw === 1 || ownershipRaw === 2 || ownershipRaw === 3 ? ownershipRaw : 0
        ) as 0 | 1 | 2 | 3;
        return {
            id,
            itemId,
            quantity,
            tile: {
                x: tileX,
                y: tileY,
                level: tileLevel,
            },
            createdTick,
            privateUntilTick,
            expiresTick,
            ownerId,
            isPrivate,
            ownership,
            enabledOps,
        };
    };

    switch (opcode) {
        case ServerPacketId.WELCOME:
            return {
                type: "welcome",
                payload: {
                    tickMs: reader.readInt(),
                    serverTime: reader.readInt(),
                },
            };

        case ServerPacketId.TICK:
            return {
                type: "tick",
                payload: {
                    tick: reader.readInt(),
                    time: reader.readInt(),
                },
            };

        case ServerPacketId.PLAYER_OPTION:
            return { type: "player_option", payload: { slot: reader.readByte(), priority: reader.readByte() !== 0, option: reader.readString() } };
        case ServerPacketId.DESTINATION:
            return {
                type: "destination",
                payload: {
                    worldX: reader.readShort(),
                    worldY: reader.readShort(),
                },
            };

        case ServerPacketId.ATTACK_TIMER:
            return { type: "attack_timer", payload: { ticks: reader.readByte() } };

        case ServerPacketId.HINT_ARROW:
            return {
                type: "hint_arrow",
                payload: {
                    arrowType: reader.readByte(),
                    a: reader.readShort(),
                    b: reader.readShort(),
                    c: reader.readByte(),
                    d: reader.readByte(),
                },
            };

        case ServerPacketId.REBUILD_REGION: {
            const rebuildRegionY = reader.readShort();
            const rebuildForceReload = reader.readByte() === 1;
            const rebuildRegionX = reader.readShort();
            const numXteaKeys = reader.readShort();

            const templateChunks: number[][][] = new Array(PLANE_COUNT);
            for (let p = 0; p < PLANE_COUNT; p++) {
                templateChunks[p] = new Array(INSTANCE_CHUNK_COUNT);
                for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
                    templateChunks[p][cx] = new Array(INSTANCE_CHUNK_COUNT);
                }
            }

            reader.initBitAccess();
            for (let p = 0; p < PLANE_COUNT; p++) {
                for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
                    for (let cy = 0; cy < INSTANCE_CHUNK_COUNT; cy++) {
                        const present = reader.readBits(1);
                        if (present === 1) {
                            templateChunks[p][cx][cy] = reader.readBits(26);
                        } else {
                            templateChunks[p][cx][cy] = -1;
                        }
                    }
                }
            }
            reader.finishBitAccess();

            const xteaKeys: number[][] = new Array(numXteaKeys);
            for (let i = 0; i < numXteaKeys; i++) {
                xteaKeys[i] = [
                    reader.readInt(),
                    reader.readInt(),
                    reader.readInt(),
                    reader.readInt(),
                ];
            }

            const mapRegions = deriveRegionsFromTemplates(templateChunks);

            return {
                type: "rebuild_region",
                payload: {
                    regionX: rebuildRegionX,
                    regionY: rebuildRegionY,
                    forceReload: rebuildForceReload,
                    templateChunks,
                    xteaKeys,
                    mapRegions,
                },
            };
        }

        case ServerPacketId.REBUILD_NORMAL: {
            const normalRegionX = reader.readShort();
            const normalRegionY = reader.readShort();
            const normalForceReload = reader.readByte() === 0;
            const normalNumXtea = reader.readShort();

            const normalXteaKeys: number[][] = new Array(normalNumXtea);
            for (let i = 0; i < normalNumXtea; i++) {
                normalXteaKeys[i] = [
                    reader.readInt(),
                    reader.readInt(),
                    reader.readInt(),
                    reader.readInt(),
                ];
            }

            const normalMapRegions = deriveRegionsFromCenter(normalRegionX, normalRegionY);

            return {
                type: "rebuild_normal",
                payload: {
                    regionX: normalRegionX,
                    regionY: normalRegionY,
                    forceReload: normalForceReload,
                    xteaKeys: normalXteaKeys,
                    mapRegions: normalMapRegions,
                },
            };
        }

        case ServerPacketId.WORLDENTITY_INFO: {
            const weInfoOldCount = reader.readByte() & 0xff;

            interface WeOldUpdate {
                updateType: number;
                positionDelta?: { x: number; y: number; z: number; orientation: number };
                mask?: { animationId?: number; sequenceFrame?: number; actionMask?: number };
            }
            const weOldUpdates: WeOldUpdate[] = [];
            for (let i = 0; i < weInfoOldCount; i++) {
                const updateType = reader.readByte() & 0xff;
                let positionDelta: WeOldUpdate["positionDelta"];
                if (updateType >= 2) {
                    positionDelta = readPositionDelta(reader);
                }
                let mask: WeOldUpdate["mask"];
                if (updateType !== 0) {
                    mask = readMaskUpdate(reader);
                }
                weOldUpdates.push({ updateType, positionDelta, mask });
            }

            interface WeNewSpawn {
                entityIndex: number;
                sizeX: number;
                sizeZ: number;
                configId: number;
                drawMode: number;
                position: { x: number; y: number; z: number; orientation: number };
                mask?: { animationId?: number; sequenceFrame?: number; actionMask?: number };
            }
            const weInfoNewSpawns: WeNewSpawn[] = [];
            while (reader.remaining > 0) {
                const entityIndex = reader.readShort() & 0xffff;
                const sizeX = reader.readByte() & 0xff;
                const sizeZ = reader.readByte() & 0xff;
                const configId = reader.readShort();
                const position = readPositionDelta(reader);
                const drawMode = reader.readByte() & 0xff;
                const mask = readMaskUpdate(reader);
                weInfoNewSpawns.push({
                    entityIndex,
                    sizeX,
                    sizeZ,
                    configId,
                    drawMode,
                    position,
                    mask,
                });
            }
            return {
                type: "worldentity_info",
                payload: {
                    oldCount: weInfoOldCount,
                    oldUpdates: weOldUpdates,
                    newSpawns: weInfoNewSpawns,
                },
            };
        }

        case ServerPacketId.REBUILD_WORLDENTITY: {
            const weEntityIndex = reader.readShort();
            const weConfigId = reader.readShort();
            const weSizeX = reader.readByte() & 0xff;
            const weSizeZ = reader.readByte() & 0xff;
            const weZoneX = reader.readShort();
            const weZoneZ = reader.readShort();
            const weRegionY = reader.readShort();
            const weForceReload = reader.readByte() === 1;
            const weRegionX = reader.readShort();
            const weNumXteaKeys = reader.readShort();

            // Build areas
            const weNumBuildAreas = reader.readByte() & 0xff;
            const weBuildAreas: WorldEntityBuildArea[] = [];
            for (let i = 0; i < weNumBuildAreas; i++) {
                weBuildAreas.push({
                    sourceBaseX: reader.readShort(),
                    sourceBaseY: reader.readShort(),
                    destBaseX: reader.readShort(),
                    destBaseY: reader.readShort(),
                    planes: reader.readByte() & 0xff,
                    rotation: reader.readByte() & 0xff,
                });
            }

            // Bit-packed template chunks: 4 planes × 13 × 13
            const weTemplateChunks: number[][][] = new Array(PLANE_COUNT);
            for (let p = 0; p < PLANE_COUNT; p++) {
                weTemplateChunks[p] = new Array(INSTANCE_CHUNK_COUNT);
                for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
                    weTemplateChunks[p][cx] = new Array(INSTANCE_CHUNK_COUNT);
                }
            }

            reader.initBitAccess();
            for (let p = 0; p < PLANE_COUNT; p++) {
                for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
                    for (let cy = 0; cy < INSTANCE_CHUNK_COUNT; cy++) {
                        const present = reader.readBits(1);
                        if (present === 1) {
                            weTemplateChunks[p][cx][cy] = reader.readBits(26);
                        } else {
                            weTemplateChunks[p][cx][cy] = -1;
                        }
                    }
                }
            }
            reader.finishBitAccess();

            const weXteaKeys: number[][] = new Array(weNumXteaKeys);
            for (let i = 0; i < weNumXteaKeys; i++) {
                weXteaKeys[i] = [
                    reader.readInt(),
                    reader.readInt(),
                    reader.readInt(),
                    reader.readInt(),
                ];
            }

            const weMapRegions = deriveRegionsFromTemplates(weTemplateChunks);

            return {
                type: "rebuild_worldentity",
                payload: {
                    entityIndex: weEntityIndex,
                    configId: weConfigId,
                    sizeX: weSizeX,
                    sizeZ: weSizeZ,
                    zoneX: weZoneX,
                    zoneZ: weZoneZ,
                    regionX: weRegionX,
                    regionY: weRegionY,
                    forceReload: weForceReload,
                    templateChunks: weTemplateChunks,
                    xteaKeys: weXteaKeys,
                    mapRegions: weMapRegions,
                    buildAreas: weBuildAreas,
                },
            };
        }

        case ServerPacketId.HANDSHAKE: {
            const id = reader.readInt();
            const name = reader.readString();
            const hasAppearance = reader.readBoolean();
            let appearance: any = undefined;
            if (hasAppearance) {
                appearance = { gender: reader.readByte() };
                const colorCount = reader.readByte();
                appearance.colors = [];
                for (let i = 0; i < colorCount; i++) {
                    appearance.colors.push(reader.readByte());
                }
                const kitCount = reader.readByte();
                appearance.kits = [];
                for (let i = 0; i < kitCount; i++) {
                    appearance.kits.push(reader.readSignedShort()); // kits can be -1
                }
                const equipCount = reader.readByte();
                appearance.equip = [];
                for (let i = 0; i < equipCount; i++) {
                    appearance.equip.push(reader.readSignedShort()); // equip uses -1 for empty
                }
            }
            let chatIcons: number[] | undefined = undefined;
            let chatPrefix: string | undefined = undefined;
            let isAdmin: boolean | undefined = undefined;
            let membersWorld: boolean | undefined = undefined;
            if (reader.remaining > 0) {
                const iconCount = reader.readByte() | 0;
                const icons: number[] = [];
                for (let i = 0; i < iconCount && reader.remaining > 0; i++) {
                    icons.push(reader.readByte() | 0);
                }
                chatIcons = icons;
                if (reader.remaining > 0) {
                    const prefix = reader.readString();
                    chatPrefix = prefix || undefined;
                }
                if (reader.remaining > 0) {
                    isAdmin = reader.readBoolean();
                }
                if (reader.remaining > 0) {
                    membersWorld = reader.readBoolean();
                }
            }
            return {
                type: "handshake",
                payload: { id, name: name || undefined, appearance, chatIcons, chatPrefix, isAdmin, membersWorld },
            };
        }

        case ServerPacketId.VARP_SMALL:
            return {
                type: "varp",
                payload: {
                    varpId: reader.readShort(),
                    value: reader.readByte(),
                },
            };

        case ServerPacketId.VARP_LARGE:
            return {
                type: "varp",
                payload: {
                    varpId: reader.readShort(),
                    value: reader.readInt(),
                },
            };

        case ServerPacketId.VARP_LONG:
            return {
                type: "varp_long",
                payload: {
                    varpId: reader.readShort(),
                    value: reader.readLong(),
                },
            };

        case ServerPacketId.VARBIT:
            return {
                type: "varbit",
                payload: {
                    varbitId: reader.readShort(),
                    value: reader.readInt(),
                },
            };

        case ServerPacketId.MOVEMENT_POSITION:
            return { type: "movement_position", payload: readFinePosition(reader) };

        case ServerPacketId.PLAYER_SYNC: {
            const baseX = reader.readShort();
            const baseY = reader.readShort();
            const localIndex = reader.readShort();
            const loopCycle = reader.readInt();
            const packetLen = reader.readShort();
            const packet = reader.readBytes(packetLen);
            const finePositions = [];
            if (reader.remaining >= 2) {
                const count = reader.readShort();
                for (let i = 0; i < count; i++) finePositions.push(readFinePosition(reader));
            }
            return {
                type: "player_sync",
                payload: { baseX, baseY, localIndex, loopCycle, packet, finePositions },
            };
        }

        case ServerPacketId.NPC_INFO: {
            const loopCycle = reader.readInt();
            const npcFlags = reader.readByte();
            const large = (npcFlags & 1) !== 0;
            const crossFloor = (npcFlags & 2) !== 0;
            const rootTileX = reader.readShort();
            const rootTileY = reader.readShort();
            const packetLen = reader.readShort();
            const packet = reader.readBytes(packetLen);
            return {
                type: "npc_info",
                payload: { loopCycle, large, crossFloor, rootTileX, rootTileY, packet },
            };
        }

        case ServerPacketId.NPC_ANIM_SPECIFIC: {
            const index = reader.readShort();
            const id = reader.readShort();
            return { type: "npc_specific_effect", payload: { kind: "animation", index, id: id === 65535 ? -1 : id, delay: reader.readByte() } };
        }
        case ServerPacketId.NPC_SPOTANIM_SPECIFIC: {
            const index = reader.readShort();
            const id = reader.readShort();
            return { type: "npc_specific_effect", payload: { kind: "spot", index, id: id === 65535 ? -1 : id,
                slot: reader.readByte(), height: reader.readShort(), delay: reader.readShort() } };
        }

        case ServerPacketId.NPC_HEADICON_SPECIFIC: {
            const index = reader.readShort();
            const slot = reader.readByte();
            const archiveId = reader.readShort();
            const spriteId = reader.readShort();
            return { type: "npc_specific_effect", payload: { kind: "headicon", index, slot,
                archiveId: archiveId === 65535 ? -1 : archiveId, spriteId: spriteId === 65535 ? -1 : spriteId } };
        }

        case ServerPacketId.INVENTORY_SNAPSHOT: {
            const count = reader.readShort();
            const slots: any[] = [];
            for (let i = 0; i < count; i++) {
                const slot = reader.readShort();
                const itemId = reader.readShort() - 1; // -1 for 0=empty convention
                let quantity = reader.readByte();
                if (quantity === 255) {
                    quantity = reader.readInt();
                }
                slots.push({ slot, itemId, quantity });
            }
            return {
                type: "inventory",
                payload: { kind: "snapshot", slots },
            };
        }

        case ServerPacketId.INVENTORY_SLOT: {
            const slot = reader.readShort();
            const itemId = reader.readShort() - 1;
            let quantity = reader.readByte();
            if (quantity === 255) {
                quantity = reader.readInt();
            }
            return {
                type: "inventory",
                payload: { kind: "slot", slot: { slot, itemId, quantity } },
            };
        }

        case ServerPacketId.SKILLS_SNAPSHOT:
        case ServerPacketId.SKILLS_DELTA: {
            const kind = opcode === ServerPacketId.SKILLS_SNAPSHOT ? "snapshot" : "delta";
            const count = reader.readByte();
            const skills: any[] = [];
            for (let i = 0; i < count; i++) {
                skills.push({
                    id: reader.readByte(),
                    xp: reader.readInt(),
                    baseLevel: reader.readByte(),
                    virtualLevel: reader.readByte(),
                    boost: reader.readByte() - 128, // unsigned -> signed
                    currentLevel: reader.readByte(),
                });
            }
            const totalLevel = reader.readShort();
            const combatLevel = reader.readByte();
            return {
                type: "skills",
                payload: { kind, skills, totalLevel, combatLevel },
            };
        }

        case ServerPacketId.RUN_ENERGY: {
            const percent = reader.readByte();
            const running = reader.readBoolean();
            const units = reader.readShort();
            const weight = reader.readSignedShort();
            const staminaTicks = reader.readShort();
            const staminaActive = reader.readShort();
            return {
                type: "run_energy",
                payload: staminaTicks > 0 && staminaActive > 0
                    ? { percent, running, units, weight, staminaTicks, staminaMultiplier: staminaActive }
                    : { percent, running, units, weight },
            };
        }

        case ServerPacketId.SPOT_ANIM: {
            const spotId = reader.readShort();
            const targetType = reader.readByte();
            let playerId: number | undefined;
            let npcId: number | undefined;
            let tile: { x: number; y: number; level: number } | undefined;
            if (targetType === 0) {
                playerId = reader.readShort();
            } else if (targetType === 1) {
                npcId = reader.readShort();
            } else if (targetType === 2) {
                tile = { x: reader.readShort(), y: reader.readShort(), level: reader.readByte() };
            }
            const height = reader.readByte();
            const delay = reader.readShort();
            return {
                type: "spot",
                payload: { spotId, playerId, npcId, tile, height, delay },
            };
        }

        case ServerPacketId.WIDGET_OPEN:
            return {
                type: "widget",
                payload: {
                    action: "open",
                    groupId: reader.readShort(),
                    modal: reader.readBoolean(),
                },
            };

        case ServerPacketId.WIDGET_CLOSE:
            return {
                type: "widget",
                payload: {
                    action: "close",
                    groupId: reader.readShort(),
                },
            };

        case ServerPacketId.WIDGET_SET_ROOT:
            return {
                type: "widget",
                payload: {
                    action: "set_root",
                    groupId: reader.readShort(),
                },
            };

        case ServerPacketId.WIDGET_OPEN_SUB: {
            const targetUid = reader.readInt();
            const groupId = reader.readShort();
            const type = reader.readByte();

            const varpCount = reader.readByte();
            const varps: Record<number, number> = {};
            for (let i = 0; i < varpCount; i++) {
                const id = reader.readShort();
                varps[id] = reader.readInt();
            }

            const varbitCount = reader.readByte();
            const varbits: Record<number, number> = {};
            for (let i = 0; i < varbitCount; i++) {
                const id = reader.readShort();
                varbits[id] = reader.readInt();
            }

            const hiddenUidCount = reader.readByte();
            const hiddenUids: number[] = [];
            for (let i = 0; i < hiddenUidCount; i++) {
                hiddenUids.push(reader.readInt() | 0);
            }

            const readScriptList = (): Array<{ scriptId: number; args: (number | string)[] }> => {
                const scriptCount = reader.readByte();
                const scripts: Array<{ scriptId: number; args: (number | string)[] }> = [];
                for (let i = 0; i < scriptCount; i++) {
                    const scriptId = reader.readInt();
                    const argCount = reader.readByte();
                    const args: any[] = [];
                    for (let j = 0; j < argCount; j++) args.push(readScriptArg(reader));
                    scripts.push({ scriptId, args });
                }
                return scripts;
            };

            const preScripts = readScriptList();
            const postScripts = readScriptList();

            return {
                type: "widget",
                payload: {
                    action: "open_sub",
                    targetUid,
                    groupId,
                    type,
                    varps: Object.keys(varps).length > 0 ? varps : undefined,
                    varbits: Object.keys(varbits).length > 0 ? varbits : undefined,
                    hiddenUids: hiddenUids.length > 0 ? hiddenUids : undefined,
                    preScripts: preScripts.length > 0 ? preScripts : undefined,
                    postScripts: postScripts.length > 0 ? postScripts : undefined,
                },
            };
        }

        case ServerPacketId.TRIGGER_ONDIALOGABORT:
            return { type: "widget", payload: { action: "trigger_ondialogabort" } };

        case ServerPacketId.WIDGET_CLOSE_SUB:
            return {
                type: "widget",
                payload: {
                    action: "close_sub",
                    targetUid: reader.readInt(),
                },
            };

        case ServerPacketId.WIDGET_SET_TEXT: {
            const end = reader.offset + packetLength;
            const uid = reader.readInt();
            const text = reader.readString();
            return {
                type: "widget",
                payload: {
                    action: "set_text",
                    uid,
                    text,
                    ...(reader.offset < end ? { serverOwned: reader.readByte() !== 0 } : {}),
                },
            };
        }

        case ServerPacketId.WIDGET_SET_ACTIONS: {
            const uid = reader.readInt();
            const count = reader.readByte();
            if (count > 32) throw new Error("Widget operation count exceeds 32");
            const actions = Array.from({ length: count }, () => reader.readString());
            return { type: "widget", payload: { action: "set_actions", uid, actions } };
        }

        case ServerPacketId.WIDGET_SET_HIDDEN:
            return {
                type: "widget",
                payload: {
                    action: "set_hidden",
                    uid: reader.readInt(),
                    hidden: reader.readBoolean(),
                },
            };

        case ServerPacketId.WIDGET_SET_MODEL:
            return {
                type: "widget",
                payload: { action: "set_model", uid: reader.readInt(), modelId: reader.readInt() },
            };

        case ServerPacketId.WIDGET_SET_COLOUR: {
            // IF_SETCOLOUR: 15-bit RGB widened as the game's client does.
            const uid = reader.readInt();
            const rgb15 = reader.readShort() & 0x7fff;
            const colour = (((rgb15 >> 10) & 31) << 19) | (((rgb15 >> 5) & 31) << 11) | ((rgb15 & 31) << 3);
            return { type: "widget", payload: { action: "set_colour", uid, colour } };
        }

        case ServerPacketId.WIDGET_SET_ANGLE:
            // IF_SETANGLE: the model's x and y angles and zoom, as the cs2 op sets them.
            return {
                type: "widget",
                payload: {
                    action: "set_angle",
                    uid: reader.readInt(),
                    angleX: reader.readShort(),
                    angleY: reader.readShort(),
                    zoom: reader.readShort(),
                },
            };

        case ServerPacketId.WIDGET_SET_ROTATE_SPEED: {
            // IF_SETROTATESPEED: uid, then y (yaw) speed in the high short and x in the low,
            // both signed graphics-cycle deltas (recording 1723).
            const uid = reader.readInt();
            const packed = reader.readInt();
            const signed = (value: number) => (value > 0x7fff ? value - 0x10000 : value);
            return {
                type: "widget",
                payload: {
                    action: "set_rotate_speed",
                    uid,
                    speedX: signed(packed & 0xffff),
                    speedY: signed((packed >>> 16) & 0xffff),
                },
            };
        }

        case ServerPacketId.WIDGET_SET_POSITION:
            return {
                type: "widget",
                payload: {
                    action: "set_position",
                    uid: reader.readInt(),
                    x: reader.readSignedShort(),
                    y: reader.readSignedShort(),
                },
            };

        case ServerPacketId.WIDGET_SET_ITEM: {
            const uid = reader.readInt();
            const itemId = reader.readShort();
            return {
                type: "widget",
                payload: {
                    action: "set_item",
                    uid,
                    itemId: itemId === 0xffff ? -1 : itemId,
                    quantity: reader.readInt(),
                },
            };
        }

        case ServerPacketId.WIDGET_SET_NPC_HEAD: {
            // Unsigned: custom NPC ids (50000-65534) are past a signed short. 0xffff is "no head".
            const uid = reader.readInt();
            const npcId = reader.readShort();
            return {
                type: "widget",
                payload: {
                    action: "set_npc_head",
                    uid,
                    npcId: npcId === 0xffff ? -1 : npcId,
                },
            };
        }

        case ServerPacketId.WIDGET_SET_FLAGS_RANGE:
            return {
                type: "widget",
                payload: {
                    action: "set_flags_range",
                    uid: reader.readInt(),
                    fromSlot: reader.readShort(),
                    toSlot: reader.readShort(),
                    flags: reader.readInt(),
                },
            };

        case ServerPacketId.WIDGET_SET_FLAGS_RANGE_V2:
            return {
                type: "widget",
                payload: {
                    action: "set_flags_range",
                    uid: reader.readInt(),
                    fromSlot: reader.readShort(),
                    toSlot: reader.readShort(),
                    flags: reader.readInt(),
                    opMask: reader.readInt(),
                },
            };

        case ServerPacketId.WIDGET_RUN_SCRIPT: {
            const scriptId = reader.readInt();
            const argCount = reader.readByte();
            const args: any[] = [];
            for (let i = 0; i < argCount; i++) args.push(readScriptArg(reader));
            const readVars = (): Record<number, number> | undefined => {
                if (reader.remaining < 2) return undefined;
                const count = reader.readShort();
                if (count <= 0) return undefined;
                const vars: Record<number, number> = {};
                for (let i = 0; i < count && reader.remaining >= 8; i++) {
                    vars[reader.readInt()] = reader.readInt();
                }
                return vars;
            };
            const varps = readVars();
            const varbits = readVars();
            const inventories: Record<
                number,
                { capacity: number; slots: any[] }
            > = {};
            if (reader.remaining > 0) {
                const inventoryCount = reader.readByte();
                for (let i = 0; i < inventoryCount; i++) {
                    const inventoryId = reader.readShort();
                    const capacity = reader.readShort();
                    const slotCount = reader.readShort();
                    const slots: any[] = [];
                    for (let slotIndex = 0; slotIndex < slotCount; slotIndex++) {
                        const slot = reader.readShort();
                        const itemId = reader.readShort() - 1;
                        let quantity = reader.readByte();
                        if (quantity === 255) {
                            quantity = reader.readInt();
                        }
                        slots.push({ slot, itemId, quantity });
                    }
                    inventories[inventoryId] = { capacity, slots };
                }
            }
            return {
                type: "widget",
                payload: {
                    action: "run_script",
                    scriptId,
                    args,
                    varps,
                    varbits,
                    inventories,
                },
            };
        }

        case ServerPacketId.WIDGET_SET_FLAGS:
            return {
                type: "widget",
                payload: {
                    action: "set_flags",
                    uid: reader.readInt(),
                    flags: reader.readInt(),
                },
            };

        case ServerPacketId.WIDGET_SET_ANIMATION:
            return {
                type: "widget",
                payload: {
                    action: "set_animation",
                    uid: reader.readInt(),
                    animationId: reader.readSignedShort(),
                },
            };

        case ServerPacketId.WIDGET_SET_PLAYER_HEAD:
            return {
                type: "widget",
                payload: {
                    action: "set_player_head",
                    uid: reader.readInt(),
                },
            };


        case ServerPacketId.CHAT_MESSAGE: {
            const messageTypes: Record<number, string> = {
                0: "game",
                1: "public",
                2: "public",
                3: "private_in",
                4: "trade",
                6: "private_out",
                7: "clan",
                9: "channel",
                11: "game",
                41: "clan",
                43: "game",
                44: "clan",
                46: "game",
                101: "trade",
            };
            const text = reader.readString();
            const chatType = reader.readByte();
            const messageType = messageTypes[chatType] || "game";
            const from = reader.readString() || undefined;
            const prefix = reader.readString() || undefined;
            const playerId = reader.readSignedShort();
            // Public chat's style (colour, effect, then a pattern's colours for colours 13-20).
            let style: { color: number; effect: number; pattern?: Uint8Array } | undefined;
            if (reader.remaining >= 2) {
                const color = reader.readByte();
                const effect = reader.readByte();
                const patternLength = color >= 13 && color <= 20 ? color - 12 : 0;
                const pattern = patternLength > 0 && reader.remaining >= patternLength ? reader.readBytes(patternLength) : undefined;
                style = { color, effect, pattern };
            }
            return {
                type: "chat",
                payload: {
                    messageType,
                    text,
                    from,
                    prefix,
                    playerId: playerId >= 0 ? playerId : undefined,
                    chatType,
                    style,
                },
            };
        }

        case ServerPacketId.FRIENDS_CHAT_UPDATE: {
            let channel: FriendsChatSnapshot["channel"];
            if (reader.readBoolean()) {
                const name = reader.readString();
                const owner = reader.readString();
                const minKickRank = reader.readSignedByte();
                const localRank = reader.readSignedByte();
                const memberCount = reader.readShort();
                const members = [];
                for (let i = 0; i < memberCount; i++) {
                    members.push({
                        name: reader.readString(),
                        world: reader.readShort(),
                        rank: reader.readSignedByte(),
                    });
                }
                channel = { name, owner, minKickRank, localRank, members };
            }
            const friendCount = reader.readShort();
            const friends = [];
            for (let i = 0; i < friendCount; i++) {
                friends.push({
                    name: reader.readString(),
                    previousName: reader.readString(),
                    world: reader.readShort(),
                    rank: reader.readSignedByte(),
                    isOnline: reader.readBoolean(),
                });
            }
            const ignoreCount = reader.readShort();
            const ignores = [];
            for (let i = 0; i < ignoreCount; i++) {
                ignores.push({
                    name: reader.readString(),
                    previousName: reader.readString(),
                });
            }
            return { type: "friends_chat", payload: { channel, friends, ignores } };
        }

        case ServerPacketId.CLAN_SETTINGS_FULL: {
            const clanType = reader.readSignedByte();
            if (!reader.readBoolean()) {
                return { type: "clan_settings", payload: { clanType, settings: null } };
            }
            reader.readInt(); // updateNum: a full update always replaces
            reader.readInt(); // creationTime: no client script reads it
            const name = reader.readString();
            const allowGuests = reader.readBoolean();
            const rankTalk = reader.readSignedByte();
            const rankKick = reader.readSignedByte();
            const currentOwnerSlot = reader.readSignedShort();
            const replacementOwnerSlot = reader.readSignedShort();
            const settings: ClanSettings = {
                name,
                allowGuests,
                rankTalk,
                rankKick,
                rankLootshare: 0,
                coinshare: false,
                currentOwnerSlot,
                replacementOwnerSlot,
                memberNames: [],
                memberRanks: [],
                memberExtraInfo: [],
                memberJoinDays: [],
                memberMuted: [],
                bannedNames: [],
                parameters: new Map(),
            };
            const memberCount = reader.readShort();
            for (let i = 0; i < memberCount; i++) {
                settings.memberNames.push(reader.readString());
                settings.memberRanks.push(reader.readSignedByte());
                settings.memberMuted.push(reader.readBoolean());
                settings.memberExtraInfo.push(reader.readInt());
                settings.memberJoinDays.push(reader.readShort());
            }
            const bannedCount = reader.readShort();
            for (let i = 0; i < bannedCount; i++) settings.bannedNames.push(reader.readString());
            const settingCount = reader.readShort();
            for (let i = 0; i < settingCount; i++) {
                const id = reader.readShort();
                settings.parameters!.set(id, reader.readInt());
            }
            return { type: "clan_settings", payload: { clanType, settings } };
        }

        case ServerPacketId.CLAN_SETTINGS_DELTA: {
            const clanType = reader.readSignedByte();
            reader.readInt(); // updateNum: every delta applies, in order
            const updates: ClanSettingsDeltaUpdate[] = [];
            const count = reader.readShort();
            for (let i = 0; i < count; i++) {
                const kind = reader.readByte();
                if (kind === 1) {
                    updates.push({ type: "add_member", name: reader.readString(), joinRuneDay: reader.readShort() });
                } else if (kind === 2) {
                    updates.push({ type: "delete_member", index: reader.readShort() });
                } else if (kind === 3) {
                    updates.push({ type: "member_rank", index: reader.readShort(), rank: reader.readSignedByte() });
                } else if (kind === 4) {
                    updates.push({ type: "member_muted", index: reader.readShort(), muted: reader.readBoolean() });
                } else if (kind === 5) {
                    updates.push({
                        type: "member_extra_info",
                        index: reader.readShort(),
                        value: reader.readInt(),
                        startBit: reader.readByte(),
                        endBit: reader.readByte(),
                    });
                } else {
                    updates.push({ type: "int_setting", setting: reader.readShort(), value: reader.readInt() });
                }
            }
            return { type: "clan_settings_delta", payload: { clanType, updates } };
        }

        case ServerPacketId.CLAN_VAR:
            return { type: "clan_var", payload: { id: reader.readShort(), value: reader.readInt() } };

        case ServerPacketId.CLAN_CHANNEL_FULL: {
            const clanType = reader.readSignedByte();
            if (!reader.readBoolean()) {
                return { type: "clan_channel", payload: { clanType, channel: null } };
            }
            const key = reader.readInt();
            const updateNum = reader.readInt();
            const channel: KeyedClanChannel = {
                key,
                updateNum,
                name: reader.readString(),
                rankTalk: reader.readSignedByte(),
                rankKick: reader.readSignedByte(),
                userNames: [],
                userRanks: [],
                userWorlds: [],
            };
            const userCount = reader.readShort();
            for (let i = 0; i < userCount; i++) {
                channel.userNames.push(reader.readString());
                channel.userRanks.push(reader.readSignedByte());
                channel.userWorlds.push(reader.readShort());
            }
            return { type: "clan_channel", payload: { clanType, channel } };
        }

        case ServerPacketId.CLAN_CHANNEL_DELTA: {
            const clanType = reader.readSignedByte();
            const key = reader.readInt();
            const updateNum = reader.readInt();
            const eventCount = reader.readShort();
            const events: ClanChannelDeltaEvent[] = [];
            for (let i = 0; i < eventCount; i++) {
                if (reader.readByte() === 1) {
                    events.push({
                        type: "add",
                        name: reader.readString(),
                        rank: reader.readSignedByte(),
                        world: reader.readShort(),
                    });
                } else {
                    events.push({ type: "delete", index: reader.readShort() });
                }
            }
            return { type: "clan_channel_delta", payload: { clanType, key, updateNum, events } };
        }

        case ServerPacketId.CHAT_FILTER_SETTINGS:
            return {
                type: "chat_filter_settings",
                payload: {
                    publicMode: reader.readByte(),
                    privateMode: reader.readByte(),
                    tradeMode: reader.readByte(),
                },
            };

        case ServerPacketId.SOUND: {
            const soundId = reader.readShort();
            const hasPosition = reader.readBoolean();
            let x: number | undefined;
            let y: number | undefined;
            let level: number | undefined;
            if (hasPosition) {
                x = reader.readShort();
                y = reader.readShort();
                level = reader.readByte();
            }
            const loops = reader.readByte();
            const delay = reader.readShort();
            const radius = reader.readByte();
            const attenuation = reader.readByte();
            return {
                type: "sound",
                payload: { soundId, x, y, level, loops, delay, radius, attenuation },
            };
        }

        case ServerPacketId.PLAY_JINGLE:
            return {
                type: "play_jingle",
                payload: {
                    jingleId: reader.readShort(),
                    delay: reader.readUnsignedMediumIME(),
                },
            };

        case ServerPacketId.PLAY_SONG:
            return {
                type: "play_song",
                payload: {
                    trackId: reader.readShort(),
                    fadeOutDelay: reader.readShort(),
                    fadeOutDuration: reader.readShort(),
                    fadeInDelay: reader.readShort(),
                    fadeInDuration: reader.readShort(),
                },
            };

        case ServerPacketId.RUN_CLIENT_SCRIPT: {
            const scriptId = reader.readShort();
            const argCount = reader.readByte();
            const args: any[] = [];
            for (let i = 0; i < argCount; i++) args.push(readScriptArg(reader));
            return {
                type: "runClientScript",
                payload: { scriptId, args },
            };
        }

        // ========================================
        // BANK
        // ========================================

        case ServerPacketId.INVENTORY_STOP_TRANSMIT:
            return { type: "widget", payload: { action: "inventory_stop_transmit", inventoryId: reader.readShort() } };

        case ServerPacketId.BANK_SNAPSHOT: {
            const capacity = reader.readShort();
            const count = reader.readShort();
            const slots: any[] = [];
            for (let i = 0; i < count; i++) {
                const slot = reader.readShort();
                const itemId = reader.readShort() - 1;
                let quantity = reader.readByte();
                if (quantity === 255) {
                    quantity = reader.readInt();
                }
                const flags = reader.readByte();
                const placeholder = (flags & 1) !== 0;
                const tab = flags >> 1;
                slots.push({ slot, itemId, quantity, placeholder, tab });
            }
            return {
                type: "bank",
                payload: { kind: "snapshot", capacity, slots },
            };
        }

        case ServerPacketId.BANK_SLOT: {
            const slot = reader.readShort();
            const itemId = reader.readShort() - 1;
            let quantity = reader.readByte();
            if (quantity === 255) {
                quantity = reader.readInt();
            }
            const flags = reader.readByte();
            const placeholder = (flags & 1) !== 0;
            const tab = flags >> 1;
            return {
                type: "bank",
                payload: { kind: "slot", slot: { slot, itemId, quantity, placeholder, tab } },
            };
        }

        // ========================================
        // GROUND ITEMS
        // ========================================

        case ServerPacketId.GROUND_ITEMS: {
            const serial = reader.readInt();
            const count = reader.readShort();
            const stacks: any[] = [];
            for (let i = 0; i < count; i++) {
                stacks.push(readGroundItemStack());
            }
            return {
                type: "ground_items",
                payload: { kind: "snapshot", serial, stacks },
            };
        }

        case ServerPacketId.GROUND_ITEMS_DELTA: {
            const serial = reader.readInt();
            const upsertCount = reader.readShort();
            const upserts: any[] = [];
            for (let i = 0; i < upsertCount; i++) {
                upserts.push(readGroundItemStack());
            }
            const removeCount = reader.readShort();
            const removes: number[] = [];
            for (let i = 0; i < removeCount; i++) {
                removes.push(reader.readInt());
            }
            return {
                type: "ground_items",
                payload: { kind: "delta", serial, upserts, removes },
            };
        }

        // ========================================
        // PROJECTILES
        // ========================================

        case ServerPacketId.PROJECTILES: {
            const count = reader.readShort();
            const list: ProjectileLaunch[] = [];
            const decodeActorRef = (
                actorType: number,
                serverId: number,
            ): ProjectileLaunch["source"]["actor"] | undefined => {
                if (actorType === 1) {
                    return { kind: "player", serverId };
                }
                if (actorType === 2) {
                    return { kind: "npc", serverId };
                }
                return undefined;
            };
            for (let i = 0; i < count; i++) {
                list.push({
                    projectileId: reader.readShort(),
                    source: {
                        tileX: reader.readShort(),
                        tileY: reader.readShort(),
                        plane: reader.readByte(),
                        actor: undefined,
                    },
                    sourceHeight: reader.readShort(),
                    target: {
                        tileX: reader.readShort(),
                        tileY: reader.readShort(),
                        plane: reader.readByte(),
                        actor: undefined,
                    },
                    endHeight: reader.readShort(),
                    slope: reader.readByte(),
                    startPos: reader.readShort(),
                    startCycleOffset: reader.readShort(),
                    endCycleOffset: reader.readShort(),
                });
                const sourceActorType = reader.readByte();
                const sourceActorId = reader.readShort();
                const targetActorType = reader.readByte();
                const targetActorId = reader.readShort();
                const launch = list[i];
                launch.source.actor = decodeActorRef(sourceActorType, sourceActorId);
                launch.target.actor = decodeActorRef(targetActorType, targetActorId);
            }
            return {
                type: "projectiles",
                payload: { list },
            };
        }

        // ========================================
        // LOC CHANGE
        // ========================================

        case ServerPacketId.LOC_CHANGE: {
            const oldId = reader.readShort();
            const newId = reader.readShort();
            const tile = { x: reader.readShort(), y: reader.readShort() };
            const level = reader.readByte();
            const oldRotation = reader.readByte();
            const newRotation = reader.readByte();
            const hasNewTile = reader.readBoolean();
            let newTile: { x: number; y: number } | undefined;
            if (hasNewTile) {
                newTile = { x: reader.readShort(), y: reader.readShort() };
            }
            return {
                type: "loc_change",
                payload: {
                    oldId,
                    newId,
                    tile,
                    level,
                    oldTile: tile,
                    newTile,
                    oldRotation,
                    newRotation,
                },
            };
        }

        case ServerPacketId.LOC_ADD_CHANGE: {
            const locId = reader.readShort();
            const addTile = { x: reader.readShort(), y: reader.readShort() };
            const addLevel = reader.readByte();
            const shapeRot = reader.readByte();
            // Optional op flags (loc_add_change_v2): only the ops whose bit is set are shown.
            const opFlags = packetLength >= 9 ? reader.readByte() : undefined;
            return {
                type: "loc_add_change",
                payload: {
                    locId,
                    tile: addTile,
                    level: addLevel,
                    shape: shapeRot >> 2,
                    rotation: shapeRot & 3,
                    ...(opFlags !== undefined ? { opFlags } : {}),
                },
            };
        }

        case ServerPacketId.LOC_DEL: {
            const delTile = { x: reader.readShort(), y: reader.readShort() };
            const delLevel = reader.readByte();
            const delShapeRot = reader.readByte();
            return {
                type: "loc_del",
                payload: {
                    tile: delTile,
                    level: delLevel,
                    shape: delShapeRot >> 2,
                    rotation: delShapeRot & 3,
                },
            };
        }

        case ServerPacketId.REGION_REPLACEMENT: {
            const regionId = reader.readShort();
            const allowReload = reader.readBoolean();
            const terrainLength = reader.readShort();
            const objectLength = reader.readShort();
            const terrainData = reader.readBytes(terrainLength);
            const objectData = objectLength > 0 ? reader.readBytes(objectLength) : undefined;
            if (reader.remaining !== 0) {
                throw new RangeError(
                    `Region replacement ${regionId} has ${reader.remaining} trailing bytes`,
                );
            }
            return {
                type: "region_replacement",
                payload: { regionId, allowReload, terrainData, objectData },
            };
        }

        case ServerPacketId.REGION_REPLACEMENT_COMPRESSED: {
            const regionId = reader.readShort();
            const allowReload = reader.readBoolean();
            const terrainLength = reader.readInt();
            const objectLength = reader.readInt();
            // Matches the server encoder's raw region budget.
            if (terrainLength <= 0 || objectLength < 0 || terrainLength + objectLength > 16 * 1024 * 1024) {
                throw new RangeError(`Region replacement ${regionId} has invalid section lengths`);
            }
            const pako = require("pako");
            const raw = new Uint8Array(terrainLength + objectLength);
            let length = 0;
            const inflater = new pako.Inflate({ chunkSize: 16384 });
            inflater.onData = (part: Uint8Array) => {
                if (length + part.length > raw.length) {
                    throw new RangeError(`Region replacement ${regionId} exceeds its declared length`);
                }
                raw.set(part, length);
                length += part.length;
            };
            inflater.push(reader.readBytes(reader.remaining), true);
            if (inflater.err || !inflater.ended) {
                throw new RangeError(`Region replacement ${regionId} has invalid compressed data`);
            }
            if (length !== raw.length) {
                throw new RangeError(
                    `Region replacement ${regionId} inflated to ${length} bytes, expected ${raw.length}`,
                );
            }
            return {
                type: "region_replacement",
                payload: {
                    regionId,
                    allowReload,
                    terrainData: raw.subarray(0, terrainLength),
                    objectData: objectLength > 0 ? raw.subarray(terrainLength) : undefined,
                },
            };
        }

        case ServerPacketId.SET_INTERACTION_MODE: {
            const worldId = reader.readSignedShort();
            const tileMode = reader.readByte() & 0xff;
            const entityMode = reader.readByte() & 0xff;
            return { type: "set_interaction_mode", payload: { worldId, tileMode, entityMode } };
        }

        case ServerPacketId.RESET_INTERACTION_MODE: {
            return { type: "reset_interaction_mode", payload: { worldId: reader.readSignedShort() } };
        }

        case ServerPacketId.HIDE_NPC_OPS: {
            return { type: "hide_npc_ops", payload: { hidden: (reader.readByte() & 0xff) !== 0 } };
        }

        case ServerPacketId.HIDE_OBJ_OPS: {
            return { type: "hide_obj_ops", payload: { hidden: (reader.readByte() & 0xff) !== 0 } };
        }

        case ServerPacketId.LOC_MERGE: {
            const locId = reader.readShort();
            const tile = { x: reader.readShort(), y: reader.readShort() };
            const level = reader.readByte();
            const shapeRot = reader.readByte();
            const playerIndex = reader.readShort();
            const start = reader.readShort();
            const end = reader.readShort();
            const minX = (reader.readByte() << 24) >> 24;
            const minZ = (reader.readByte() << 24) >> 24;
            const maxX = (reader.readByte() << 24) >> 24;
            const maxZ = (reader.readByte() << 24) >> 24;
            return { type: "loc_merge", payload: {
                locId, tile, level, shape: shapeRot >> 2, rotation: shapeRot & 3,
                playerIndex, start, end, minX, minZ, maxX, maxZ,
            } };
        }

        case ServerPacketId.LOC_ANIM: {
            const locId = reader.readShort();
            const tile = { x: reader.readShort(), y: reader.readShort() };
            const level = reader.readByte();
            const shapeRot = reader.readByte();
            const animId = reader.readShort();
            return {
                type: "loc_anim",
                payload: {
                    locId,
                    tile,
                    level,
                    shape: shapeRot >> 2,
                    rotation: shapeRot & 3,
                    animId,
                },
            };
        }

        case ServerPacketId.CAMERA_CONTROL: {
            const mode = reader.readByte();
            if (mode === 0) {
                return { type: "camera", payload: { mode: "reset" } };
            }
            if (mode === 1 || mode === 2) {
                return {
                    type: "camera",
                    payload: {
                        mode: mode === 1 ? "move" : "look",
                        x: reader.readShort(),
                        y: reader.readShort(),
                        height: reader.readShort(),
                        instant: reader.readBoolean(),
                    },
                };
            }
            if (mode === 3) {
                return {
                    type: "camera",
                    payload: {
                        mode: "shake",
                        slot: reader.readByte(),
                        randomAmplitude: reader.readShort(),
                        sineAmplitude: reader.readShort(),
                        sineFrequency: reader.readShort(),
                    },
                };
            }
            if (mode === 4 || mode === 5) {
                return {
                    type: "camera",
                    payload: {
                        mode: mode === 4 ? "move" : "look",
                        x: reader.readShort(), y: reader.readShort(), height: reader.readSignedShort(),
                        rate: reader.readByte(), rate2: reader.readByte(), heightRelative: reader.readBoolean(),
                    },
                };
            }
            if (mode === 8 || mode === 9) {
                const x = reader.readShort(), y = reader.readShort(), height = reader.readSignedShort();
                const cycles = reader.readShort(), easingId = reader.readByte(), flags = reader.readByte();
                const easing = CAMERA_EASINGS[easingId];
                if (!easing) return null;
                return { type: "camera", payload: { mode: mode === 8 ? "move" : "look", x, y, height, cycles, easing,
                    heightRelative: (flags & 1) !== 0, ignoreTerrain: (flags & 2) !== 0, trackTarget: (flags & 4) !== 0 } };
            }
            if (mode === 10) {
                const pitch = reader.readSignedShort(), yaw = reader.readSignedShort(), cycles = reader.readShort();
                const easing = CAMERA_EASINGS[reader.readByte()];
                if (!easing) return null;
                return { type: "camera", payload: { mode: "rotate", pitch, yaw, cycles, easing } };
            }
            if (mode === 13) {
                const x = reader.readShort(), y = reader.readShort(), height = reader.readSignedShort();
                const cycles = reader.readShort(), easing = CAMERA_EASINGS[reader.readByte()];
                reader.readByte(); // Reserved flags: coordinate rotations use absolute, fixed endpoints.
                if (!easing) return null;
                return { type: "camera", payload: { mode: "rotate_coordinate", x, y, height, cycles, easing } };
            }
            if (mode === 11) {
                const centreX = reader.readShort(), centreY = reader.readShort(), x = reader.readShort(), y = reader.readShort();
                const height = reader.readSignedShort(), cycles = reader.readShort();
                const easing = CAMERA_EASINGS[reader.readByte()];
                const flags = reader.readByte();
                if (!easing) return null;
                return { type: "camera", payload: { mode: "arc", centreX, centreY, x, y, height, cycles, easing, ignoreTerrain: (flags & 2) !== 0 } };
            }
            if (mode === 12) {
                // A tile, or an actor by index: a player (1), an NPC (2) or a world entity (3); a tile
                // glided to over client cycles (4).
                const sub = reader.readByte();
                if (sub === 1) return { type: "camera", payload: { mode: "target", player: reader.readShort() } };
                if (sub === 2) return { type: "camera", payload: { mode: "target", npc: reader.readShort() } };
                if (sub === 3) return { type: "camera", payload: { mode: "target", worldEntity: reader.readShort() } };
                const x = reader.readShort(), y = reader.readShort(), level = reader.readByte();
                if (sub === 4) return { type: "camera", payload: { mode: "target", x, y, level, cycles: reader.readShort() } };
                return { type: "camera", payload: { mode: "target", x, y, level } };
            }
            if (mode === 6) {
                return { type: "camera", payload: { mode: "unlock", unlock: reader.readBoolean() } };
            }
            if (mode === 7) {
                return { type: "camera", payload: { mode: "translate", dx: reader.readInt(), dy: reader.readInt() } };
            }
            if (mode === 14) {
                // cam_skybox: a cache model drawn as the sky; -1 clears it.
                return { type: "camera", payload: { mode: "skybox", model: reader.readInt() } };
            }
            return null;
        }

        // ========================================
        // COMBAT STATE
        // ========================================

        case ServerPacketId.COMBAT_STATE: {
            const weaponCategory = reader.readByte();
            const weaponItemId = reader.readSignedShort();
            const autoRetaliate = reader.readBoolean();
            const activeStyle = reader.readByte();
            const activeSpellId = reader.readSignedShort();
            const specialEnergy = reader.readByte();
            const specialActivated = reader.readBoolean();
            const quickPrayersEnabled = reader.readBoolean();
            const activePrayersStr = reader.readString();
            const quickPrayersStr = reader.readString();
            return {
                type: "combat",
                payload: {
                    weaponCategory,
                    weaponItemId: weaponItemId >= 0 ? weaponItemId : undefined,
                    autoRetaliate,
                    activeStyle,
                    activeSpellId: activeSpellId >= 0 ? activeSpellId : undefined,
                    specialEnergy,
                    specialActivated,
                    quickPrayersEnabled,
                    activePrayers: activePrayersStr ? activePrayersStr.split(",") : [],
                    quickPrayers: quickPrayersStr ? quickPrayersStr.split(",") : [],
                },
            };
        }

        // ========================================
        // PLAYER ANIMATIONS
        // ========================================

        case ServerPacketId.ANIM: {
            const readAnim = () => {
                const v = reader.readSignedShort();
                return v >= 0 ? v : undefined;
            };
            return {
                type: "anim",
                payload: {
                    idle: readAnim(),
                    walk: readAnim(),
                    walkBack: readAnim(),
                    walkLeft: readAnim(),
                    walkRight: readAnim(),
                    run: readAnim(),
                    runBack: readAnim(),
                    runLeft: readAnim(),
                    runRight: readAnim(),
                    turnLeft: readAnim(),
                    turnRight: readAnim(),
                },
            };
        }

        // ========================================
        // PATH RESPONSE
        // ========================================

        case ServerPacketId.PATH_RESPONSE: {
            const id = reader.readInt();
            const ok = reader.readBoolean();
            const waypointCount = reader.readShort();
            const waypoints: Array<{ x: number; y: number }> = [];
            for (let i = 0; i < waypointCount; i++) {
                waypoints.push({ x: reader.readShort(), y: reader.readShort() });
            }
            const message = reader.readString() || undefined;
            return {
                type: "path",
                payload: {
                    id,
                    ok,
                    waypoints: waypoints.length > 0 ? waypoints : undefined,
                    message,
                },
            };
        }

        // ========================================
        // LOGIN/LOGOUT RESPONSE
        // ========================================

        case ServerPacketId.CHARACTER_LIST: {
            const maxCharacters = reader.readByte();
            const defaultIndex = reader.readByte();
            const count = reader.readByte();
            const characters: CharacterSummary[] = [];
            for (let i = 0; i < count; i++) {
                const name = reader.readString();
                const combatLevel = reader.readByte();
                const totalLevel = reader.readShort();
                const lastPlayedAt = Number(reader.readLong());
                const flags = reader.readByte();
                characters.push({
                    name,
                    combatLevel,
                    totalLevel,
                    lastPlayedAt,
                    primary: (flags & 1) !== 0,
                    hasSave: (flags & 2) !== 0,
                });
            }
            return { type: "character_list", payload: { maxCharacters, defaultIndex, characters } };
        }

        case ServerPacketId.CHARACTER_RESULT: {
            const ok = reader.readBoolean();
            const code = reader.readByte();
            const message = reader.readString();
            return { type: "character_result", payload: { ok, code, message } };
        }

        case ServerPacketId.LOGIN_RESPONSE: {
            // What's left once this packet is read: a batch carries more packets after it.
            const remainingAfter = reader.remaining - packetLength;
            const success = reader.readBoolean();
            const errorCodeRaw = reader.readInt();
            const error = reader.readString() || undefined;
            const displayName = reader.readString() || undefined;
            // A "Stay logged in" token; servers from before it end the packet here.
            const loginToken =
                (reader.remaining > remainingAfter ? reader.readString() : "") || undefined;
            const errorCode = errorCodeRaw >= 0 ? errorCodeRaw | 0 : undefined;
            return {
                type: "login_response",
                payload: { success, errorCode, error, displayName, loginToken },
            };
        }

        case ServerPacketId.LOGOUT_RESPONSE: {
            const success = reader.readBoolean();
            const reason = reader.readString() || undefined;
            return {
                type: "logout_response",
                payload: { success, reason },
            };
        }

        // ========================================
        // SHOP
        // ========================================

        case ServerPacketId.SHOP_OPEN: {
            const shopId = reader.readString();
            const name = reader.readString();
            const currencyItemId = reader.readShort();
            const generalStore = reader.readBoolean();
            const buyMode = reader.readByte();
            const sellMode = reader.readByte();
            const stockCount = reader.readShort();
            const stock: any[] = [];
            for (let i = 0; i < stockCount; i++) {
                stock.push({
                    slot: reader.readShort(),
                    itemId: reader.readShort(),
                    quantity: reader.readInt(),
                    defaultQuantity: reader.readInt(),
                    priceEach: reader.readInt(),
                    sellPrice: reader.readInt(),
                });
            }
            // Trailing, optional: the live shop inventory the cache's shop scripts are given (absent: 516).
            const inventoryId = reader.remaining >= 2 ? reader.readShort() : undefined;
            return {
                type: "shop",
                payload: {
                    kind: "open",
                    shopId,
                    name,
                    currencyItemId,
                    generalStore,
                    buyMode,
                    sellMode,
                    stock,
                    inventoryId,
                },
            };
        }

        case ServerPacketId.SHOP_SLOT: {
            const shopId = reader.readString();
            return {
                type: "shop",
                payload: {
                    kind: "slot",
                    shopId,
                    slot: {
                        slot: reader.readShort(),
                        itemId: reader.readShort(),
                        quantity: reader.readInt(),
                        defaultQuantity: reader.readInt(),
                        priceEach: reader.readInt(),
                        sellPrice: reader.readInt(),
                    },
                },
            };
        }

        case ServerPacketId.SHOP_CLOSE:
            return {
                type: "shop",
                payload: { kind: "close" },
            };

        case ServerPacketId.SHOP_MODE: {
            const shopId = reader.readString();
            return {
                type: "shop",
                payload: {
                    kind: "mode",
                    shopId,
                    buyMode: reader.readByte(),
                    sellMode: reader.readByte(),
                },
            };
        }

        // ========================================
        // TRADE
        // ========================================

        case ServerPacketId.TRADE_REQUEST: {
            const fromId = reader.readShort();
            const fromName = reader.readString() || undefined;
            return {
                type: "trade",
                payload: { kind: "request", fromId, fromName },
            };
        }

        case ServerPacketId.TRADE_OPEN:
        case ServerPacketId.TRADE_UPDATE: {
            const sessionId = reader.readString();
            const stage = reader.readByte() === 0 ? "offer" : "confirm";
            const info = reader.readString() || undefined;

            const readParty = () => {
                const playerId = reader.readSignedShort();
                const name = reader.readString() || undefined;
                const accepted = reader.readBoolean();
                const confirmAccepted = reader.readBoolean();
                const offerCount = reader.readByte();
                const offers: any[] = [];
                for (let i = 0; i < offerCount; i++) {
                    offers.push({
                        slot: reader.readShort(),
                        itemId: reader.readShort(),
                        quantity: reader.readInt(),
                    });
                }
                return {
                    playerId: playerId >= 0 ? playerId : undefined,
                    name,
                    offers,
                    accepted,
                    confirmAccepted,
                };
            };

            const self = readParty();
            const other = readParty();

            return {
                type: "trade",
                payload: {
                    kind: opcode === ServerPacketId.TRADE_OPEN ? "open" : "update",
                    sessionId,
                    stage,
                    self,
                    other,
                    info,
                },
            };
        }

        case ServerPacketId.TRADE_CLOSE: {
            const reason = reader.readString() || undefined;
            return {
                type: "trade",
                payload: { kind: "close", reason },
            };
        }

        // ========================================
        // SPELL RESULT
        // ========================================

        case ServerPacketId.SPELL_RESULT: {
            const casterId = reader.readShort();
            const spellId = reader.readShort();
            const outcome = reader.readByte() === 1 ? "success" : "failure";
            const reason = reader.readString() || undefined;

            const targetTypes = ["npc", "player", "loc", "obj", "tile", "item"];
            const targetType = targetTypes[reader.readByte()] as
                | "npc"
                | "player"
                | "loc"
                | "obj"
                | "tile"
                | "item";
            const targetIdRaw = reader.readSignedShort();
            const targetId = targetIdRaw >= 0 ? targetIdRaw : undefined;

            const hasTile = reader.readBoolean();
            let tile: { x: number; y: number; plane?: number } | undefined;
            if (hasTile) {
                tile = {
                    x: reader.readShort(),
                    y: reader.readShort(),
                    plane: reader.readByte(),
                };
            }

            const modFlags = reader.readByte();
            const castMode = reader.readString() || undefined;
            const modifiers: any = {};
            if (modFlags & 1) modifiers.isAutocast = true;
            if (modFlags & 2) modifiers.defensive = true;
            if (modFlags & 4) modifiers.queued = true;
            if (castMode) modifiers.castMode = castMode;

            const consumedCount = reader.readByte();
            const runesConsumed: Array<{ itemId: number; quantity: number }> = [];
            for (let i = 0; i < consumedCount; i++) {
                runesConsumed.push({
                    itemId: reader.readShort(),
                    quantity: reader.readInt(),
                });
            }

            const refundedCount = reader.readByte();
            const runesRefunded: Array<{ itemId: number; quantity: number }> = [];
            for (let i = 0; i < refundedCount; i++) {
                runesRefunded.push({
                    itemId: reader.readShort(),
                    quantity: reader.readInt(),
                });
            }

            const hitDelay = reader.readSignedShort();
            const impactSpotAnim = reader.readSignedShort();
            const castSpotAnim = reader.readSignedShort();
            const splashSpotAnim = reader.readSignedShort();
            const damage = reader.readSignedShort();
            const maxHit = reader.readSignedShort();
            const accuracy = reader.readSignedShort();

            return {
                type: "spell_result",
                payload: {
                    casterId,
                    spellId,
                    outcome,
                    reason,
                    targetType,
                    targetId,
                    tile,
                    modifiers: Object.keys(modifiers).length > 0 ? modifiers : undefined,
                    runesConsumed: runesConsumed.length > 0 ? runesConsumed : undefined,
                    runesRefunded: runesRefunded.length > 0 ? runesRefunded : undefined,
                    hitDelay: hitDelay >= 0 ? hitDelay : undefined,
                    impactSpotAnim: impactSpotAnim >= 0 ? impactSpotAnim : undefined,
                    castSpotAnim: castSpotAnim >= 0 ? castSpotAnim : undefined,
                    splashSpotAnim: splashSpotAnim >= 0 ? splashSpotAnim : undefined,
                    damage: damage >= 0 ? damage : undefined,
                    maxHit: maxHit >= 0 ? maxHit : undefined,
                    accuracy: accuracy >= 0 ? accuracy : undefined,
                },
            };
        }

        // ========================================
        // SMITHING
        // ========================================

        case ServerPacketId.SMITHING_OPEN: {
            const mode = reader.readByte() === 1 ? "forge" : "smelt";
            const title = reader.readString();
            const optionCount = reader.readShort();
            const options: any[] = [];
            for (let i = 0; i < optionCount; i++) {
                const recipeId = reader.readString();
                const name = reader.readString();
                const level = reader.readByte();
                const itemId = reader.readShort();
                const outputQuantity = reader.readShort();
                const available = reader.readShort();
                const canMake = reader.readBoolean();
                const xp = reader.readShort();
                const ingredientsLabel = reader.readString() || undefined;
                const optMode = reader.readByte() === 1 ? "forge" : "smelt";
                const barItemId = reader.readSignedShort();
                const barCount = reader.readByte();
                const flags = reader.readByte();
                const requiresHammer = (flags & 1) !== 0;
                const hasHammer = (flags & 2) !== 0;
                options.push({
                    recipeId,
                    name,
                    level,
                    itemId,
                    outputQuantity,
                    available,
                    canMake,
                    xp: xp > 0 ? xp : undefined,
                    ingredientsLabel,
                    mode: optMode,
                    barItemId: barItemId >= 0 ? barItemId : undefined,
                    barCount: barCount > 0 ? barCount : undefined,
                    requiresHammer: requiresHammer || undefined,
                    hasHammer: hasHammer || undefined,
                });
            }
            const quantityMode = reader.readByte();
            const customQuantity = reader.readInt();
            return {
                type: "smithing",
                payload: {
                    kind: "open",
                    mode,
                    title,
                    options,
                    quantityMode,
                    customQuantity: customQuantity > 0 ? customQuantity : undefined,
                },
            };
        }

        case ServerPacketId.SMITHING_MODE: {
            const quantityMode = reader.readByte();
            const customQuantity = reader.readInt();
            return {
                type: "smithing",
                payload: {
                    kind: "mode",
                    quantityMode,
                    customQuantity: customQuantity > 0 ? customQuantity : undefined,
                },
            };
        }

        case ServerPacketId.SMITHING_CLOSE:
            return {
                type: "smithing",
                payload: { kind: "close" },
            };

        // ========================================
        // COLLECTION LOG
        // ========================================

        case ServerPacketId.COLLECTION_LOG_SNAPSHOT: {
            const count = reader.readShort();
            const slots: Array<{ slot: number; itemId: number; quantity: number }> = [];
            for (let i = 0; i < count; i++) {
                slots.push({
                    slot: reader.readShort(),
                    itemId: reader.readShort(),
                    quantity: reader.readInt(),
                });
            }
            return {
                type: "collection_log",
                payload: { kind: "snapshot", slots },
            };
        }

        // ========================================
        // NOTIFICATIONS
        // ========================================

        case ServerPacketId.NOTIFICATION: {
            const kinds = [
                "loot",
                "achievement",
                "level_up",
                "quest",
                "warning",
                "info",
                "league_task",
                "collection_log",
            ];
            const kind = kinds[reader.readByte()] || "info";
            const title = reader.readString();
            const message = reader.readString();
            const itemId = reader.readShort();
            const quantity = reader.readInt();
            const durationMs = reader.readShort();
            return {
                type: "notification",
                payload: {
                    kind,
                    title,
                    message,
                    itemId,
                    quantity,
                    durationMs,
                },
            };
        }

        // ========================================
        // DEBUG
        // ========================================

        case ServerPacketId.PLUGIN_MESSAGE:
            return { type: "plugin_message", payload: parsePluginMessage(reader.readBytes(reader.remaining)) };

        case ServerPacketId.DEBUG_PACKET: {
            const jsonStr = reader.readString();
            try {
                const payload = JSON.parse(jsonStr);
                return {
                    type: "debug",
                    payload,
                };
            } catch {
                return {
                    type: "debug",
                    payload: { raw: jsonStr },
                };
            }
        }

        case ServerPacketId.GAMEMODE_DATA: {
            const flags = reader.readByte();
            reader.readInt(); // jsonLength (reserved for pre-allocation)
            const compressed = (flags & 1) !== 0;
            const rawBytes = reader.readBytes(reader.remaining);
            let jsonStr: string;
            if (compressed) {
                const pako = require("pako");
                const inflated = pako.inflate(rawBytes);
                jsonStr = new TextDecoder().decode(inflated);
            } else {
                jsonStr = new TextDecoder().decode(rawBytes);
            }
            try {
                const payload = JSON.parse(jsonStr);
                return {
                    type: "gamemode_data",
                    payload,
                };
            } catch {
                console.log("[gamemode_data] failed to parse JSON payload");
                return null;
            }
        }

        // ========================================
        // SYSTEM
        // ========================================

        case ServerPacketId.SYSTEM_UPDATE:
            return {
                type: "system_update",
                payload: {
                    remainingCentis: reader.readInt() >>> 0,
                },
            };

        case ServerPacketId.URL_OPEN:
            return { type: "url_open", payload: { url: reader.readString() } };

        case ServerPacketId.CLIENT_CONFIG_SYNC: {
            const rawBytes = reader.readBytes(reader.remaining);
            try {
                const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
                if (
                    !parsed ||
                    typeof parsed !== "object" ||
                    Array.isArray(parsed) ||
                    typeof parsed.entries !== "object" ||
                    parsed.entries === null ||
                    Array.isArray(parsed.entries)
                ) {
                    console.warn("[client_config_sync] invalid JSON payload");
                    return null;
                }
                const entries = Object.create(null) as Record<string, string>;
                for (const [key, value] of Object.entries(parsed.entries)) {
                    if (typeof value === "string") entries[key] = value;
                }
                const account =
                    typeof parsed.account === "string" && parsed.account.trim().length > 0
                        ? parsed.account.trim().toLowerCase()
                        : undefined;
                return {
                    type: "client_config_sync",
                    payload: account !== undefined ? { account, entries } : { entries },
                };
            } catch {
                console.warn("[client_config_sync] failed to parse JSON payload");
                return null;
            }
        }

        default:
            console.warn(`Unknown server packet opcode: ${opcode}`);
            return null;
    }
}

/**
 * Check if data is binary (starts with valid opcode) or JSON (starts with '{')
 */
export function isBinaryPacket(data: ArrayBuffer | string): boolean {
    if (typeof data === "string") {
        return false;
    }
    const view = new Uint8Array(data);
    if (view.length === 0) return false;
    // JSON starts with '{' (0x7B)
    return view[0] !== 0x7b;
}

/**
 * Result of decoding a batched server message.
 */
export interface BatchDecodeResult {
    messages: DecodedServerMessage[];
    /**
     * True when the stream could not be consumed cleanly (unknown opcode or
     * truncated packet). The caller must resync (reconnect) - continuing to
     * consume the socket in this state keeps every later batch corrupt.
     */
    stalled: boolean;
}

/**
 * Decode multiple batched packets from a single ArrayBuffer
 * Server may concatenate multiple packets into one message for efficiency
 */
export function decodeBatchedServerPackets(data: Uint8Array | ArrayBuffer): BatchDecodeResult {
    const messages: DecodedServerMessage[] = [];
    let stalled = false;
    const buffer = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    let offset = 0;

    while (offset < buffer.length) {
        const remaining = buffer.length - offset;
        if (remaining < 1) break;

        const opcode = buffer[offset] as ServerPacketId;
        const fixedLength = SERVER_PACKET_LENGTHS[opcode];

        let packetLength: number;
        let headerSize: number;

        if (fixedLength === undefined) {
            // Unknown opcode - the client/server packet tables are out of sync
            // (or the stream is corrupt). Continuing would desync everything
            // after this point, so stop and let the caller resync.
            console.warn(`[batch] Unknown opcode ${opcode} at offset ${offset}; stalling stream`);
            stalled = true;
            break;
        } else if (fixedLength === -1) {
            // Variable byte length
            if (remaining < 2) {
                stalled = true;
                break;
            }
            packetLength = buffer[offset + 1];
            headerSize = 2;
        } else if (fixedLength === -2) {
            // Variable short length
            if (remaining < 3) {
                stalled = true;
                break;
            }
            packetLength = (buffer[offset + 1] << 8) | buffer[offset + 2];
            headerSize = 3;
        } else {
            // Fixed length
            packetLength = fixedLength;
            headerSize = 1;
        }

        const totalPacketSize = headerSize + packetLength;
        if (remaining < totalPacketSize) {
            console.warn(
                `[batch] Incomplete packet at offset ${offset}, need ${totalPacketSize}, have ${remaining}; stalling stream`,
            );
            stalled = true;
            break;
        }

        // Extract this packet and decode it
        const packetData = buffer.slice(offset, offset + totalPacketSize);
        let decoded: DecodedServerMessage | null;
        try {
            decoded = decodeServerPacket(packetData);
        } catch (error) {
            // Retain a valid greeting prefix: a malformed later packet must not
            // erase a known mismatch and let a subsequent WELCOME release auth.
            console.warn(`[batch] Malformed packet at offset ${offset}; stalling stream`, error);
            stalled = true;
            break;
        }
        if (decoded) {
            messages.push(decoded);
        }

        offset += totalPacketSize;
    }

    return { messages, stalled };
}

/**
 * Read a position delta using the OSRS typed-value tag format.
 * Flags byte packs encoding width (0=zero, 1=byte, 2=short, 3=int)
 * for x (bits 0-1), y (bits 2-3), z (bits 4-5), orientation (bits 6-7).
 */
function readPositionDelta(reader: ServerPacketReader): {
    x: number;
    y: number;
    z: number;
    orientation: number;
} {
    const flags = reader.readSignedByte();
    if (flags === 0) return { x: 0, y: 0, z: 0, orientation: 0 };
    const x = readTypedValue(reader, flags, 0);
    const y = readTypedValue(reader, flags, 2);
    const z = readTypedValue(reader, flags, 4);
    const orientation = readTypedValue(reader, flags, 6);
    return { x, y, z, orientation };
}

function readTypedValue(reader: ServerPacketReader, flags: number, bitShift: number): number {
    const encoding = (flags >> bitShift) & 3;
    if (encoding === 3) return reader.readInt();
    if (encoding === 2) return reader.readSignedShort();
    if (encoding === 1) return reader.readSignedByte();
    return 0;
}

function readMaskUpdate(
    reader: ServerPacketReader,
): { animationId?: number; sequenceFrame?: number; actionMask?: number } | undefined {
    const maskByte = reader.readByte() & 0xff;
    if (maskByte === 0) return undefined;
    let animationId: number | undefined;
    let sequenceFrame: number | undefined;
    let actionMask: number | undefined;
    if (maskByte & 1) {
        animationId = reader.readShort() & 0xffff;
        sequenceFrame = reader.readByte() & 0xff;
    }
    if (maskByte & 2) {
        actionMask = reader.readByte() & 0xff;
    }
    return { animationId, sequenceFrame, actionMask };
}
