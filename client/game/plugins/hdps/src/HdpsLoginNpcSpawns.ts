import { ByteBuffer } from "../../../../rs/io/ByteBuffer";
import type { HdpsLoginNpc } from "./HdpsLoginCamera";

export type HdpsLoginNpcSpawns = ReadonlyMap<number, readonly HdpsLoginNpc[]>;

/** Native dM.D reads binary/npc_spawns and orders each region's actors from its center. */
export function parseHdpsLoginNpcSpawns(bytes: Int8Array): HdpsLoginNpcSpawns {
    const buffer = new ByteBuffer(bytes);
    const regionCount = buffer.readUnsignedShort();
    const regions = new Map<number, HdpsLoginNpc[]>();
    for (let region = 0; region < regionCount; region++) {
        const id = buffer.readInt();
        const count = buffer.readUnsignedShort();
        if (id < 0 || id > 65535 || regions.has(id) || count * 5 > buffer.remaining) {
            throw new Error("Invalid native login NPC region");
        }
        const baseX = (id >>> 8) * 64, baseZ = (id & 255) * 64;
        const npcs: HdpsLoginNpc[] = [];
        for (let actor = 0; actor < count; actor++) {
            const packed = buffer.readUnsignedShort(), typeId = buffer.readUnsignedShort(), flags = buffer.readUnsignedByte();
            const x = baseX + ((packed >>> 7) & 63), z = baseZ + (packed & 63);
            npcs.push([typeId, x, z, packed >>> 14, Math.min(7, (flags >>> 4) - 1), Math.min(6, flags & 15)]);
        }
        const distance = ([, x, z]: HdpsLoginNpc) => (x - baseX - 32) ** 2 + (z - baseZ - 32) ** 2;
        npcs.sort((a, b) => distance(a) - distance(b));
        regions.set(id, npcs);
    }
    if (buffer.remaining !== 0) throw new Error("Trailing native login NPC data");
    return regions;
}
