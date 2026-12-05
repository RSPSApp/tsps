import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { CacheFiles } from "../../../../rs/cache/CacheFiles";
import { pluginCacheFileReader } from "../../../../rs/cache/PluginCacheMount";
import { withVisualAssets, visualFrameId } from "../../../../rs/cache/loader/VisualAssetLoaders";
import { VISUAL_MODEL_NAMESPACE } from "../../../../common/cache/VisualObject";
import { visualBytes } from "../../../../common/cache/VisualFile";
import { ModelData } from "../../../../rs/model/ModelData";
import { isVisualSequenceId, type VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import type { HdpsLoginNpcAssets } from "../src/HdpsLoginNpcPoses";

/** Release check: resolve every translated model, texture and frame through the shipped full cache. */
function main(): void {
    const root = process.argv[2];
    if (!root || !path.isAbsolute(root)) throw new Error("Usage: audit-cache.ts /absolute/prepared-cache-version [report.json]");
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
    const buffers = new Map<string, ArrayBuffer>();
    for (const file of manifest.files) {
        if (!/^cache\/main_file_cache\.(?:dat2|idx\d+)$/.test(file.path)) continue;
        const bytes = fs.readFileSync(path.join(root, file.path));
        buffers.set(path.basename(file.path), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    }
    const bundle: VisualAssetBundle & HdpsLoginNpcAssets =
        JSON.parse(gunzipSync(fs.readFileSync(path.join(root, "translations.json.gz"))).toString());
    const read = pluginCacheFileReader(new Map([["hdps", { format: "dat2" as const, identity: manifest.version, files: new CacheFiles(buffers) }]]))!;
    const empty = { load: () => undefined, clearCache() {}, getCount: () => 0 };
    const factory: any = { getModelLoader: () => ({ getModel: () => undefined }), getSeqTypeLoader: () => empty,
        getSeqFrameLoader: () => empty, getTextureLoader: () => ({ getTextureIds: () => [] }),
        getUnderlayTypeLoader: () => empty, getOverlayTypeLoader: () => empty,
        getLocTypeLoader: () => empty, getIdkTypeLoader: () => empty, getNpcTypeLoader: () => empty, getObjTypeLoader: () => empty };
    const info: any = { name: bundle.target.cacheName, game: bundle.target.game, revision: bundle.target.revision };
    const loaders = withVisualAssets(factory, info, bundle, read);
    const failures: string[] = [];
    let models = 0, faces = 0, frames = 0, textures = 0, failed = 0;
    const check = (label: string, run: () => void) => {
        try { run(); } catch (error) { failed++; if (failures.length < 20) failures.push(`${label}: ${String(error)}`); }
    };
    const aliasByBacking = new Map((bundle.modelAliases ?? []).map(([alias, backing]) => [backing, alias]));
    for (const row of bundle.models) check(`model ${row.id}`, () => {
        const alias = row.id >= VISUAL_MODEL_NAMESPACE ? row.id : aliasByBacking.get(row.id);
        const model = alias === undefined ? ModelData.decode(visualBytes(row.data, read)) : loaders.getModelLoader().getModel(alias);
        if (!model) throw new Error("No model");
        models++; faces += model.faceCount;
    });
    for (const row of [...bundle.frames, ...bundle.frameSources ?? []]) check(`frame ${row.id}`, () => {
        if (!loaders.getSeqFrameLoader().load(visualFrameId(row.id))) throw new Error("No frame"); frames++;
    });
    const authoredSequences = new Set<number>();
    for (const object of bundle.objects ?? []) {
        if (object.visualSequenceId !== undefined) authoredSequences.add(object.visualSequenceId);
    }
    for (const npc of bundle.npcs ?? []) {
        if (npc.visualIdleSequenceId !== undefined) authoredSequences.add(npc.visualIdleSequenceId);
        if (npc.visualWalkSequenceId !== undefined) authoredSequences.add(npc.visualWalkSequenceId);
    }
    for (const [, idle, walk] of bundle.titleNpcPoses ?? []) {
        if (idle !== -1) authoredSequences.add(idle);
        if (walk !== -1) authoredSequences.add(walk);
    }
    for (const id of authoredSequences) check(`authored sequence ${id}`, () => {
        if (!isVisualSequenceId(id)) throw new Error("Sequence is outside the visual namespace");
        const sequence = loaders.getSeqTypeLoader().load(id);
        if (!sequence?.frameIds.length || sequence.frameIds.some(frame => !loaders.getSeqFrameLoader().load(frame))) {
            throw new Error("Missing pose data");
        }
    });
    for (const row of bundle.textures) check(`texture ${row.id}`, () => {
        const pixels = loaders.getTextureLoader().getPixelsArgb(row.id, row.size, false, 1);
        if (pixels.length !== row.size ** 2) throw new Error("Incorrect pixel count"); textures++;
    });
    const report = { cacheVersion: manifest.version, translationHash: bundle.contentHash,
        models, faces, frames, textures, authoredSequences: authoredSequences.size, failed, failures };
    const json = JSON.stringify(report, null, 2) + "\n";
    if (process.argv[3]) fs.writeFileSync(process.argv[3], json);
    process.stdout.write(json);
    if (failed) process.exitCode = 1;
}
try { main(); } catch (error) { console.error(error); process.exitCode = 1; }
