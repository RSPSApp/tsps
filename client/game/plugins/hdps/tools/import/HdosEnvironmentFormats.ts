import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import type { VisualEnvironment } from "../../../../../common/cache/VisualEnvironment";
import { decodeHdosMapEnvironment } from "../../src/HdosMapMetadata";

export { decodeHdosEnvironment, decodeHdosMapEnvironment } from "../../src/HdosMapMetadata";

/** All native region names are derived; no location-specific replacement list is maintained. */
export function importHdosEnvironments(index: Pick<CacheIndex, "getArchiveId" | "getFile">): {
    environments: VisualEnvironment[]; report: { maps: number; imported: number; skipped: number; examples: string[] };
} {
    const environments: VisualEnvironment[] = [];
    const report = { maps: 0, imported: 0, skipped: 0, examples: [] as string[] };
    for (let regionId = 0; regionId < 65536; regionId++) {
        const archive = index.getArchiveId(`m${regionId >> 8}_${regionId & 255}`);
        if (archive < 0) continue;
        report.maps++;
        try {
            const bytes = index.getFile(archive, 0)?.data;
            if (!bytes) throw new Error("Missing native terrain data");
            const row = decodeHdosMapEnvironment(regionId, bytes);
            if (row) environments.push(row);
        } catch (error) {
            report.skipped++;
            if (report.examples.length < 5) report.examples.push(`${regionId}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    report.imported = environments.length;
    return { environments, report };
}
