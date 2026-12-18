import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import type { VisualSky } from "../../../../../common/cache/VisualSky";

/** FHf.P/FHf.w, recovered from client-main.jar 12a601bdc0114bb8. */
export const HDOS_SKY_MODEL_IDS = new Map([[6683, 50677], [74845, 50678], [92025, 50679], [116184, 50680]]);
export const HDOS_SKY_TEXTURE_IDS = new Map([[2707, 970], [4038, 971], [8163, 972], [9389, 973], [9391, 974], [10974, 975]]);

/** Ftc.c decodes native index2/group29. Opcode6 is consumed but unused by Yr. */
export function decodeHdosSky(id: number, bytes: Int8Array): VisualSky {
    const buffer = new ByteBuffer(bytes);
    const row: VisualSky = { id, textureId: -1, modelId: -1, decorationIds: [], dominantDecoration: -1, fillMode: "tile" };
    for (;;) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) break;
        if (opcode === 1) row.textureId = buffer.readUnsignedShort();
        else if (opcode === 2) row.decorationIds = Array.from({ length: buffer.readUnsignedByte() }, () => buffer.readUnsignedShort());
        else if (opcode === 3) row.dominantDecoration = buffer.readUnsignedByte();
        else if (opcode === 4) {
            const mode = buffer.readUnsignedByte();
            if (mode > 1) throw new Error(`Unsupported native sky fill mode ${mode}`);
            row.fillMode = mode === 0 ? "tile" : "fit";
        } else if (opcode === 5) row.modelId = buffer.readBigSmart();
        else if (opcode === 6) buffer.readBigSmart();
        else throw new Error(`Unsupported native sky opcode ${opcode}`);
    }
    if (buffer.remaining !== 0) throw new Error("Trailing native sky data");
    // These are global client remaps, installed by F3S into _g.F/_g.v.
    row.textureId = HDOS_SKY_TEXTURE_IDS.get(row.textureId) ?? row.textureId;
    row.modelId = HDOS_SKY_MODEL_IDS.get(row.modelId) ?? row.modelId;
    return row;
}

/** Definitions are discovered from the supplied cache, never assigned to hand-picked regions. */
export function importHdosSkies(index: Pick<CacheIndex, "getFileIds" | "getFile">): {
    skies: VisualSky[]; report: { definitions: number; imported: number; skipped: number; examples: string[] };
} {
    const ids = index.getFileIds(29) ?? [];
    const skies: VisualSky[] = [];
    const report = { definitions: ids.length, imported: 0, skipped: 0, examples: [] as string[] };
    for (const id of ids) {
        try {
            const bytes = index.getFile(29, id)?.data;
            if (!bytes) throw new Error("Missing native sky data");
            skies.push(decodeHdosSky(id, bytes));
        } catch (error) {
            report.skipped++;
            if (report.examples.length < 5) report.examples.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    report.imported = skies.length;
    return { skies, report };
}
