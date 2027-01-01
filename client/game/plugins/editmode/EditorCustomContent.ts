import { CustomAnimationRegistry } from "../../../custom/animations/CustomAnimationRegistry";
import { resolveAssetRows } from "../../../custom/PluginAssets";
import { parseObjectSpawns } from "./hostProtocol/objectSpawnsMessage";
import { parseNpcSpawns } from "./hostProtocol/npcSpawnMessage";
import { parseRegionPack } from "./RegionPack";
import { parseCustomDefinitions, replaceCustomDefinitions } from "../../../custom/definitions/CustomDefinitionStore";
import { CustomModelRegistry } from "../../../custom/items/CustomModelRegistry";
import type { OsrsClient } from "../../OsrsClient";

export const EDITOR_CUSTOM_CONTENT_REQUEST = "elvarg:custom-content-request";
export const EDITOR_CUSTOM_CONTENT_MESSAGE = "elvarg:custom-content";

type MapAlias = { kind: "npc" | "loc"; id: number; alias: string };
type PluginMap = { definitions: unknown; assets: unknown[]; aliases: MapAlias[]; objects: unknown; afterWorldObjects?: unknown; npcs: unknown; regions: number[]; packs?: string[] };
let aliases: MapAlias[] = [];
export function mapAlias(kind: MapAlias["kind"], id: number) {
    return aliases.find(row => row.kind === kind && row.id === id)?.alias;
}

export function resolvePlacement<T extends { id: number; pluginAlias?: string }>(kind: MapAlias["kind"], row: T): T | undefined {
    if (row.pluginAlias === undefined) return row;
    const match = aliases.find(entry => entry.kind === kind && entry.alias === row.pluginAlias);
    if (!match) return;
    return { ...row, id: match.id };
}

export async function applyEditorCustomContent(client: OsrsClient, value: unknown) {
    const message = value as { type?: string; definitions?: unknown; models?: unknown; pluginMap?: PluginMap } | null;
    if (message?.type !== EDITOR_CUSTOM_CONTENT_MESSAGE) throw new Error("Invalid editor custom content");
    const map = message.pluginMap;
    const definitions = parseCustomDefinitions([...parseCustomDefinitions(message.definitions), ...parseCustomDefinitions(map?.definitions ?? [])]);
    if (!Array.isArray(message.models)) throw new Error("Invalid editor models");
    const objects = parseObjectSpawns(JSON.stringify(map?.objects ?? []));
    const afterWorldObjects = parseObjectSpawns(JSON.stringify(map?.afterWorldObjects ?? []));
    const npcs = parseNpcSpawns(JSON.stringify(map?.npcs ?? []));
    const packs = (map?.packs ?? []).map(data => parseRegionPack(Uint8Array.from(atob(data), c => c.charCodeAt(0))));
    const entries = map?.aliases ?? [];
    if (!Array.isArray(entries) || entries.some(entry => !/^[a-z][a-z0-9-]*:[a-z0-9_-]+$/.test(entry.alias)
        || !definitions.some(row => row.id === entry.id && row.kind === entry.kind))) throw new Error("Invalid editor alias");
    const datasets = map?.assets.length ? await resolveAssetRows(map.assets, () => {}) : [];
    const models = datasets.find(dataset => dataset.key === "customModels")?.rows ?? [];
    const animations = datasets.find(dataset => dataset.key === "customAnimations")?.rows ?? [];
    CustomModelRegistry.replace([...message.models, ...models]);
    CustomAnimationRegistry.clear();
    for (const row of animations) CustomAnimationRegistry.register(row);
    aliases = entries;
    replaceCustomDefinitions(definitions);
    client.npcTypeLoader?.clearCache();
    client.locTypeLoader?.clearCache();
    client.objTypeLoader?.clearCache();
    client.objModelLoader?.clearCache();
    const payload = { gamemodeId: "editor", datasets: [
        { key: "customModels", rows: [] },
        { key: "customModels", rows: CustomModelRegistry.getAll() },
        { key: "customDefinitions", rows: definitions },
        { key: "customAnimations", rows: [{ kind: "reset" }, ...animations] },
    ] };
    await client.workerPool?.runAll(worker => worker.setCustomContent(payload));
    client.renderer?.invalidateDefinitionCaches();
    return { objects, afterWorldObjects, npcs, packs, regions: map?.regions ?? [] };
}

/** Only the parent host can supply editor content; old hosts can ignore the bounded requests. */
export function connectEditorCustomContent(client: OsrsClient, host: WindowProxy, origin: string, ready: (map: Awaited<ReturnType<typeof applyEditorCustomContent>>) => void): () => void {
    let applying = false;
    let pending: unknown;
    let attempts = 0;
    const stop = () => {
        window.clearInterval(retry);
        window.removeEventListener("message", receive);
    };
    const receive = (event: MessageEvent) => {
        if (event.source !== host || event.origin !== origin || event.data?.type !== EDITOR_CUSTOM_CONTENT_MESSAGE) return;
        pending = event.data;
        if (applying) return;
        applying = true;
        void (async () => {
            while (pending) {
                const content = pending;
                pending = undefined;
                try {
                    const map = await applyEditorCustomContent(client, content);
                    window.clearInterval(retry);
                    ready(map);
                } catch (error) {
                    console.warn("[edit-mode] could not load custom content", error);
                }
            }
            applying = false;
        })();
    };
    const request = () => {
        if (applying) return;
        if (host.closed || attempts++ >= 5) { window.clearInterval(retry); return; }
        host.postMessage({ type: EDITOR_CUSTOM_CONTENT_REQUEST }, origin);
    };
    window.addEventListener("message", receive);
    const retry = window.setInterval(request, 2000);
    request();
    return stop;
}
