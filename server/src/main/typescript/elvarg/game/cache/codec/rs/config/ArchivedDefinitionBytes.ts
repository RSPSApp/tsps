import { ByteBuffer } from "../io/ByteBuffer";
import type { ArchivedDefinitionKind } from "./ArchivedDefinitionRegistry";
import { decodeArchivedType } from "./ArchivedTypeLoader";
import type { ArchivedTypeSource } from "./ArchivedTypeLoader";
import { LocType } from "./loctype/LocType";
import { NpcType } from "./npctype/NpcType";
import { ObjType } from "./objtype/ObjType";
import { SeqType } from "./seqtype/SeqType";
import type { Type } from "./Type";
import type { TypeConstructor } from "./TypeLoader";

const constructors: Record<ArchivedDefinitionKind, TypeConstructor<Type>> = {
    npc: NpcType, loc: LocType, obj: ObjType, seq: SeqType,
};

/** Where an opcode keeps its ids: the byte offsets of its u16 ids after the opcode byte. */
type IdOffsets = (segment: Uint8Array) => number[];
const at = (...offsets: number[]): IdOffsets => () => offsets;
/** A morph opcode (loc 77/92, NPC 106/118): varbit, varp, [default,] count, then count + 1 ids. */
const morph = (withDefault: boolean): IdOffsets => (segment) => {
    const countAt = withDefault ? 7 : 5;
    const count = segment[countAt];
    const ids = Array.from({ length: count + 1 }, (_, i) => countAt + 1 + 2 * i);
    return withDefault ? [5, ...ids] : ids;
};

/**
 * The opcodes whose ids the registry rebinds, per kind, for an OSRS cache (u16 ids): `self` ids
 * name a definition of the same kind (morphs, note and placeholder links, count objects), `seq` ids
 * name an animation.
 */
const referenceOpcodes: Record<ArchivedDefinitionKind, Map<number, { kind: "self" | "seq"; offsets: IdOffsets }>> = {
    loc: new Map([
        [24, { kind: "seq", offsets: at(1) }],
        [77, { kind: "self", offsets: morph(false) }],
        [92, { kind: "self", offsets: morph(true) }],
    ]),
    npc: new Map([
        [13, { kind: "seq", offsets: at(1) }], [14, { kind: "seq", offsets: at(1) }],
        [15, { kind: "seq", offsets: at(1) }], [16, { kind: "seq", offsets: at(1) }],
        [17, { kind: "seq", offsets: at(1, 3, 5, 7) }],
        [114, { kind: "seq", offsets: at(1) }], [115, { kind: "seq", offsets: at(1, 3, 5, 7) }],
        [116, { kind: "seq", offsets: at(1) }], [117, { kind: "seq", offsets: at(1, 3, 5, 7) }],
        [106, { kind: "self", offsets: morph(false) }],
        [118, { kind: "self", offsets: morph(true) }],
    ]),
    obj: new Map([
        [97, { kind: "self", offsets: at(1) }], [98, { kind: "self", offsets: at(1) }],
        [139, { kind: "self", offsets: at(1) }], [140, { kind: "self", offsets: at(1) }],
        [148, { kind: "self", offsets: at(1) }], [149, { kind: "self", offsets: at(1) }],
        ...Array.from({ length: 10 }, (_, i) => [100 + i, { kind: "self" as const, offsets: at(1) }] as const),
    ]),
    seq: new Map(),
};

/** The fields each reference kind of a definition kind covers, as the registry rebinds them. */
const referenceFields: Record<ArchivedDefinitionKind, { self: string[]; seq: string[] }> = {
    loc: { self: ["transforms"], seq: ["seqId"] },
    npc: {
        self: ["transforms"],
        seq: ["idleSeqId", "turnLeftSeqId", "turnRightSeqId", "walkSeqId", "walkBackSeqId", "walkLeftSeqId",
            "walkRightSeqId", "runSeqId", "runBackSeqId", "runLeftSeqId", "runRightSeqId", "crawlSeqId",
            "crawlBackSeqId", "crawlLeftSeqId", "crawlRightSeqId"],
    },
    obj: { self: ["note", "noteTemplate", "notedId", "unnotedId", "placeholder", "placeholderTemplate", "countObj"], seq: [] },
    seq: { self: [], seq: [] },
};

const toU16 = (id: number) => (id === -1 ? 65535 : id);
const fromU16 = (value: number) => (value === 65535 ? -1 : value);

/** Pairs each source id with the id the registry bound it to, field by field. */
function idMap(fields: readonly string[], source: Type, bound: Type): Map<number, number> {
    const map = new Map<number, number>();
    const add = (from: unknown, to: unknown) => {
        if (typeof from !== "number" || typeof to !== "number" || from === to) return;
        if (map.has(from) && map.get(from) !== to) throw new Error(`Archived id ${from} is bound to two ids`);
        map.set(from, to);
    };
    for (const field of fields) {
        const from = (source as unknown as Record<string, unknown>)[field];
        const to = (bound as unknown as Record<string, unknown>)[field];
        if (Array.isArray(from) && Array.isArray(to)) from.forEach((id, i) => add(id, to[i]));
        else add(from, to);
    }
    return map;
}

/**
 * An archived definition's bytes as a client cache holds them: the source bytes, with the ids the
 * registry rebinds (morphs, animations, note and placeholder links) written in. Decoding the result
 * with no references gives the same definition as the registry's source, or this throws.
 */
export function archivedDefinitionBytes(kind: ArchivedDefinitionKind, id: number, source: ArchivedTypeSource): Uint8Array {
    const data = Uint8Array.from(atob(source.dataBase64), (character) => character.charCodeAt(0));
    if (!source.references || !Object.keys(source.references).length) return data;
    const constructor = constructors[kind];
    const plain = decodeArchivedType(constructor, id, { cacheInfo: source.cacheInfo, dataBase64: source.dataBase64 });
    const bound = decodeArchivedType(constructor, id, source);
    const maps = {
        self: idMap(referenceFields[kind].self, plain, bound),
        seq: idMap(referenceFields[kind].seq, plain, bound),
    };
    const out = Uint8Array.from(data);
    const walker = new constructor(id, { ...source.cacheInfo });
    const buffer = new ByteBuffer(Int8Array.from(data));
    while (buffer.remaining > 0) {
        const start = buffer.offset;
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) break;
        walker.decodeOpcode(opcode, buffer);
        const rule = referenceOpcodes[kind].get(opcode);
        if (!rule) continue;
        const map = maps[rule.kind];
        for (const offset of rule.offsets(data.subarray(start, buffer.offset))) {
            const position = start + offset;
            const value = fromU16((data[position] << 8) | data[position + 1]);
            const next = toU16(map.get(value) ?? value);
            out[position] = next >> 8;
            out[position + 1] = next & 0xff;
        }
    }
    const written = decodeArchivedType(constructor, id, { cacheInfo: source.cacheInfo, dataBase64: btoa(String.fromCharCode(...out)) });
    if (JSON.stringify(written) !== JSON.stringify(bound)) {
        throw new Error(`Archived ${kind} ${id}: its rebound ids can't be written into its bytes`);
    }
    return out;
}
