import type { VisualKit } from "../../../../../common/cache/VisualKit";
import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import type { CacheInfo } from "../../../../../rs/cache/CacheInfo";
import { IdkType } from "../../../../../rs/config/idktype/IdkType";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import { crc32 } from "../../../../../rs/util/Crc32";
import { decodeHdosKit, decodeHdosKitDefinition } from "./HdosActorFormats";
import type { Mapping } from "./HdosFormats";
import type { HdosObjectAliases } from "./HdosObjectFormats";

type KitIndex = Pick<CacheIndex, "getFile" | "getFileIds">;

/** F3S.h/o/w: verified styles first, otherwise the first selectable native kit of that body part. */
export function importHdosKits(native: KitIndex, target: KitIndex, info: CacheInfo, mappings: readonly Mapping[],
    aliases: HdosObjectAliases, skipped: (reason: string, error?: unknown) => void): { kits: VisualKit[]; fallbacks: number; emptyFallbacks: number } {
    const kits: VisualKit[] = [];
    const defaults = new Array<number>(16).fill(-1);
    for (const id of Array.from(native.getFileIds(3) ?? []).sort((a, b) => a - b)) {
        try {
            const data = native.getFile(3, id)?.data;
            if (!data) continue;
            const kit = decodeHdosKitDefinition(data);
            if (!kit.nonSelectable && kit.bodyPartId >= 0 && kit.bodyPartId < defaults.length && defaults[kit.bodyPartId] === -1) {
                defaults[kit.bodyPartId] = id;
            }
        } catch (error) { skipped("native kit selection", error); }
    }
    const verified = new Map(mappings.map(row => [row.id, row]));
    let fallbacks = 0, emptyFallbacks = 0;
    for (const id of Array.from(target.getFileIds(3) ?? []).sort((a, b) => a - b)) {
        try {
            const original = target.getFile(3, id)?.data;
            if (!original) continue;
            const row = verified.get(id);
            const matched = row !== undefined && (crc32(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)) | 0) === row.crc;
            if (row && !matched) skipped("kit CRC mismatch");
            let nativeId: number;
            if (matched) nativeId = row!.target;
            else {
                const stock = new IdkType(id, info);
                stock.decode(new ByteBuffer(original));
                if (stock.bodyPartyId < 0 || stock.bodyPartyId >= defaults.length) continue;
                nativeId = defaults[stock.bodyPartyId];
            }
            if (nativeId === -1) {
                // F30.q intentionally suppresses parts whose native selection has no default.
                kits.push({ id, modelIds: [], ifModelIds: new Array<number>(5).fill(-1),
                    recolorFrom: [], recolorTo: [], retextureFrom: [], retextureTo: [] });
                fallbacks++; emptyFallbacks++;
                continue;
            }
            const data = native.getFile(3, nativeId)?.data;
            if (!data) throw new Error(`Missing native kit ${nativeId}`);
            kits.push(decodeHdosKit(id, data, aliases));
            if (!matched) fallbacks++;
        } catch (error) { skipped("kit definition", error); }
    }
    return { kits, fallbacks, emptyFallbacks };
}
