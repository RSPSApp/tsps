import { GearVisualRegistry } from "../../custom/items/GearVisualRegistry";
import { SampledAnimationRegistry, type SampledAnimationRow } from "../../custom/animations/SampledAnimationRegistry";
import type {
    LeagueMasteryChallengeRow,
    LeagueMasteryNodeRow,
    LeagueRelicRow,
    LeagueTaskRow,
} from "./GamemodeDataTypes";
import { clearPluginContent, loadPluginContent } from "../../content/PluginContent";

export type WorldLocChangeRow = {
    oldId: number;
    newId: number;
    x: number;
    y: number;
    level: number;
    newRotation?: number;
    moveToX?: number;
    moveToY?: number;
    matchType?: number;
    matchRotation?: number;
};

export type WorldLocSpawnRow = {
    locId: number;
    x: number;
    y: number;
    level: number;
    shape: number;
    rotation: number;
};

export type WorldTerrainOverrideRow = {
    x: number;
    y: number;
    level: number;
    underlay?: number;
    overlay?: number;
    shape?: number;
    rotation?: number;
    renderFlags?: number;
};

let tasksByStructId: Map<number, LeagueTaskRow> | null = null;
let tasksByTaskId: Map<number, LeagueTaskRow> | null = null;
let relicsByStructId: Map<number, LeagueRelicRow> | null = null;
let masteryNodesByStructId: Map<number, LeagueMasteryNodeRow> | null = null;
let masteryChallengesByStructId: Map<number, LeagueMasteryChallengeRow> | null = null;

let customTasksByStructId: Map<number, any> | null = null;
let customTasksByTaskId: Map<number, any> | null = null;
let customChallengesByStructId: Map<number, any> | null = null;
let customEnumOverrides: Map<number, any[]> | null = null;
let replacedCacheStructIds: Set<number> = new Set();

/** A server-defined struct's params (or a cache struct's replaced ones), read by struct_param before the cache. */
export type StructOverrideRow = {
    structId: number;
    params: Record<string, number | string>;
};

/**
 * A server-defined enum (a new id, or a cache enum replaced whole), read by the enum ops before
 * the cache. `valueType` is "s" for strings, anything else for ints; entries are [key, value].
 */
export type EnumOverrideRow = {
    enumId: number;
    valueType?: string;
    defaultValue?: number | string;
    entries: Array<[number, number | string]>;
};

/**
 * A server-defined DB row (a new id, or a cache row replaced whole), read by the db ops before the
 * cache: `columns` maps a column id to its values, typed by the table's column definition.
 */
export type DbRowOverrideRow = {
    rowId: number;
    tableId: number;
    columns: Record<string, Array<number | string>>;
};

/** The shape the cs2 enum handlers read from a cache EnumType. */
export type EnumOverride = {
    keys: number[];
    intValues?: number[];
    stringValues?: string[];
    defaultInt: number;
    defaultString: string;
    outputCount: number;
};

let structOverrides: Map<number, Record<string, number | string>> | null = null;
/** Each sender's enum overrides (by payload gamemodeId), the latest sender first, so two don't clear each other. */
const enumOverridesBySender = new Map<string, Map<number, EnumOverride>>();
let dbRowOverrides: Map<number, DbRowOverrideRow> | null = null;

let dynamicWidgetGroups: Map<number, { root: any; widgets: Map<number, any> }> | null = null;
// Behaviour declarations for server-defined interfaces, keyed by group id. See
// widgets/custom/CustomInterfaceRuntime for what the client does with them.
let customInterfaces: Map<number, any> | null = null;
type MapWarpAction = { id: number; op: number; from: [number, number, number]; actionLabel: string };
const mapWarpActions = new Map<string, Map<number, string>>();
const warpObjectKey = (id: number, x: number, y: number, plane: number) => `${id}:${x}:${y}:${plane}`;

export function getMapWarpActions(id: number, x: number, y: number, plane: number): ReadonlyMap<number, string> | undefined {
    return mapWarpActions.size ? mapWarpActions.get(warpObjectKey(id, x, y, plane)) : undefined;
}

let worldLocChanges: WorldLocChangeRow[] = [];
let worldLocSpawns: WorldLocSpawnRow[] = [];
let worldTerrainOverrides: WorldTerrainOverrideRow[] = [];

let ready = false;

export function isReady(): boolean {
    return ready;
}

type ContentDataset = { key: string; rows: unknown[] };
const MAX_CUSTOM_ITEMS = 65022 - 50000 + 1;
let pendingCustomItems: { count: number; rows: unknown[] } | undefined;

/** Short login packets carry one registry. Publish its rows only after the final batch. */
export function assembleCustomItemBatches(datasets: ContentDataset[]): ContentDataset[] {
    if (!datasets.some(({ key }) => key === "customItemsBatch")) {
        if (datasets.some(({ key }) => key === "customItems")) pendingCustomItems = undefined;
        return datasets;
    }
    const assembled: ContentDataset[] = [];
    for (const dataset of datasets) {
        if (dataset.key !== "customItemsBatch") {
            if (dataset.key === "customItems") pendingCustomItems = undefined;
            assembled.push(dataset);
            continue;
        }
        if (!Array.isArray(dataset.rows)) {
            pendingCustomItems = undefined;
            continue;
        }
        const [count] = dataset.rows;
        if (dataset.rows.length === 1 && typeof count === "number") {
            pendingCustomItems = Number.isInteger(count) && count > 0 && count <= MAX_CUSTOM_ITEMS
                ? { count, rows: [] }
                : undefined;
        } else if (pendingCustomItems && dataset.rows.length) {
            const pending = pendingCustomItems;
            if (pending.rows.length + dataset.rows.length > pending.count) {
                pendingCustomItems = undefined;
                continue;
            }
            pending.rows.push(...dataset.rows);
            if (pending.rows.length === pending.count) {
                assembled.push({ key: "customItems", rows: pending.rows });
                pendingCustomItems = undefined;
            }
        }
    }
    return assembled;
}

export type CustomModIconRow = {
    frame: number;
    width: number;
    height: number;
    rgba: string;
};

type CustomModIconEntry = { width: number; height: number; pixels: Uint8ClampedArray; canvas?: HTMLCanvasElement };
const customModIcons = new Map<number, CustomModIconEntry>();
let customModIconsRevision = 0;
/** An icon a client plugin set (`client.setModIcons`). It is drawn in place of the world's or the cache's. */
export type PluginModIcon = { readonly width: number; readonly canvas: HTMLCanvasElement | null };
let pluginModIcons: ReadonlyMap<number, PluginModIcon> = new Map();

export function setPluginModIcons(icons: ReadonlyMap<number, PluginModIcon>): void {
    pluginModIcons = icons;
    customModIconsRevision++;
}

/** The sizes of the icons the world sent, by frame. */
export function getWorldModIconSizes(): ReadonlyMap<number, { readonly width: number; readonly height: number }> {
    return customModIcons;
}

export function getCustomModIconsRevision(): number {
    return customModIconsRevision;
}

function decodeBase64Rgba(base64: string, expectedBytes: number): Uint8ClampedArray | null {
    try {
        if (typeof atob === "function") {
            const bin = atob(base64);
            if (bin.length !== expectedBytes) return null;
            const out = new Uint8ClampedArray(expectedBytes);
            for (let i = 0; i < expectedBytes; i++) out[i] = bin.charCodeAt(i);
            return out;
        }
        const buf = Buffer.from(base64, "base64");
        return buf.length === expectedBytes ? new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength) : null;
    } catch {
        return null;
    }
}

export function getCustomModIconWidth(frame: number): number | undefined {
    return (pluginModIcons.get(frame | 0) ?? customModIcons.get(frame | 0))?.width;
}

/** Undefined where the cache's own icon is drawn, null for one that a plugin left empty. */
export function getCustomModIconCanvas(frame: number): HTMLCanvasElement | null | undefined {
    const plugins = pluginModIcons.get(frame | 0);
    if (plugins) return plugins.canvas;
    const entry = customModIcons.get(frame | 0);
    if (!entry) return undefined;
    if (entry.canvas) return entry.canvas;
    if (typeof document === "undefined") return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = entry.width;
    canvas.height = entry.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const imageData = ctx.createImageData(entry.width, entry.height);
    imageData.data.set(entry.pixels);
    ctx.putImageData(imageData, 0, 0);
    entry.canvas = canvas;
    return canvas;
}

/** The ground a league character may not enter yet, for the world map's shading. */
let leagueLockedAreas: Array<[number, number, number, number]> = [];

export function getLeagueLockedAreas(): ReadonlyArray<[number, number, number, number]> {
    return leagueLockedAreas;
}

/** A new connection clears the old world's overlays, including legacy worlds without datasets. */
export function clearWorldOverlays(): void {
    leagueLockedAreas = [];
    clearPluginContent();
    mapWarpActions.clear();
    if (customModIcons.size > 0) {
        customModIcons.clear();
        customModIconsRevision++;
    }
    pendingCustomItems = undefined;
    GearVisualRegistry.clear();
    worldLocChanges = [];
    worldLocSpawns = [];
    worldTerrainOverrides = [];
}

export function isDefinitionDataset({ key }: { key: string }): boolean {
    return key === "definitionArchives" || key === "customDefinitions" || key === "customDefinitionsAppend";
}

export type SampledAnimationDataset = { key: "customSampledAnimations"; rows: SampledAnimationRow[] };

export function loadFromPayload(payload: {
    gamemodeId: string;
    datasets: Array<{ key: string; rows: unknown[] }>;
}): SampledAnimationDataset[] {
    const sampledChanges: SampledAnimationDataset[] = [];
    for (const dataset of payload.datasets) {
        switch (dataset.key) {
            case "mapWarpActions":
            case "mapWarpActionsAppend": {
                if (dataset.key === "mapWarpActions") mapWarpActions.clear();
                for (const row of dataset.rows as MapWarpAction[]) {
                    if (!row || !Array.isArray(row.from) || row.from.length !== 3 ||
                        !Number.isInteger(row.id) || !Number.isInteger(row.op) || row.op < 1 || row.op > 5 ||
                        typeof row.actionLabel !== "string" || !row.actionLabel) continue;
                    const key = warpObjectKey(row.id, ...row.from);
                    let options = mapWarpActions.get(key);
                    if (!options) mapWarpActions.set(key, options = new Map());
                    options.set(row.op - 1, row.actionLabel);
                }
                break;
            }
            case "interfacePack": {
                const hash = dataset.rows?.[0];
                confirmedInterfaceHash = typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash) ? hash : undefined;
                break;
            }
            case "pluginContent":
                loadPluginContent(dataset.rows);
                break;
            case "customDefinitions": {
                const { replaceCustomDefinitions } = require("../../custom/definitions/CustomDefinitionStore");
                replaceCustomDefinitions(dataset.rows);
                break;
            }
            case "customDefinitionsAppend": {
                const { appendCustomDefinitions } = require("../../custom/definitions/CustomDefinitionStore");
                appendCustomDefinitions(dataset.rows);
                break;
            }
            case "definitionArchives": {
                const { replaceDefinitionArchives } = require("../../custom/archives/ArchivedDefinitionStore");
                replaceDefinitionArchives(dataset.rows);
                break;
            }
            case "leagueLockedAreas":
                leagueLockedAreas = (dataset.rows as unknown[]).filter((row): row is [number, number, number, number] =>
                    Array.isArray(row) && row.length === 4 && row.every(Number.isInteger));
                break;
            case "leagueTasks":
                tasksByStructId = new Map();
                tasksByTaskId = new Map();
                for (const row of dataset.rows as LeagueTaskRow[]) {
                    const taskId = row.taskId | 0;
                    if (taskId >= 0) tasksByTaskId.set(taskId, row);
                    const structId = typeof row.structId === "number" ? row.structId | 0 : -1;
                    if (structId >= 0) tasksByStructId.set(structId, row);
                }
                break;
            case "leagueRelics":
                relicsByStructId = new Map();
                for (const row of dataset.rows as LeagueRelicRow[]) {
                    relicsByStructId.set(row.structId | 0, row);
                }
                break;
            case "leagueMasteryNodes":
                masteryNodesByStructId = new Map();
                for (const row of dataset.rows as LeagueMasteryNodeRow[]) {
                    masteryNodesByStructId.set(row.structId | 0, row);
                }
                break;
            case "leagueMasteryChallenges":
                masteryChallengesByStructId = new Map();
                for (const row of dataset.rows as LeagueMasteryChallengeRow[]) {
                    masteryChallengesByStructId.set(row.structId | 0, row);
                }
                break;
            // The override datasets are replaced whole when sent: the server sends one complete payload
            // (a league's relics, ranks and tasks together), so a payload without the dataset keeps
            // the last set and an empty one clears it. Enum overrides are kept per sender (gamemodeId),
            // so another plugin's (Grouping's enum 850) doesn't clear a league's.
            case "structOverrides":
                structOverrides = new Map();
                for (const row of dataset.rows as StructOverrideRow[]) {
                    if (row?.structId == null || !row.params || typeof row.params !== "object") continue;
                    structOverrides.set(row.structId | 0, row.params);
                }
                break;
            case "dbRowOverrides":
                dbRowOverrides = new Map();
                for (const row of dataset.rows as DbRowOverrideRow[]) {
                    if (row?.rowId == null || row.tableId == null || !row.columns || typeof row.columns !== "object") continue;
                    dbRowOverrides.set(row.rowId | 0, row);
                }
                break;
            case "enumOverrides": {
                const enumOverrides = new Map<number, EnumOverride>();
                enumOverridesBySender.delete(payload.gamemodeId);
                enumOverridesBySender.set(payload.gamemodeId, enumOverrides);
                for (const row of dataset.rows as EnumOverrideRow[]) {
                    if (row?.enumId == null || !Array.isArray(row.entries)) continue;
                    const strings = row.valueType === "s";
                    const keys: number[] = [];
                    const values: Array<number | string> = [];
                    for (const entry of row.entries) {
                        if (!Array.isArray(entry) || entry.length < 2) continue;
                        keys.push(entry[0] | 0);
                        values.push(strings ? String(entry[1]) : (entry[1] as number) | 0);
                    }
                    enumOverrides.set(row.enumId | 0, {
                        keys,
                        intValues: strings ? undefined : (values as number[]),
                        stringValues: strings ? (values as string[]) : undefined,
                        defaultInt: typeof row.defaultValue === "number" ? row.defaultValue | 0 : -1,
                        defaultString: typeof row.defaultValue === "string" ? row.defaultValue : "null",
                        outputCount: keys.length,
                    });
                }
                break;
            }
            case "customTasks":
                customTasksByStructId = new Map();
                customTasksByTaskId = new Map();
                customEnumOverrides = new Map();
                for (const row of dataset.rows as any[]) {
                    if (row.structId != null) customTasksByStructId.set(row.structId | 0, row);
                    if (row.taskId != null) customTasksByTaskId.set(row.taskId | 0, row);
                    if (row.enumGroupId != null) {
                        const group = customEnumOverrides.get(row.enumGroupId) ?? [];
                        group.push(row);
                        customEnumOverrides.set(row.enumGroupId, group);
                    }
                }
                break;
            case "customChallenges":
                customChallengesByStructId = new Map();
                replacedCacheStructIds = new Set();
                if (!customEnumOverrides) customEnumOverrides = new Map();
                for (const row of dataset.rows as any[]) {
                    if (row.structId != null) customChallengesByStructId.set(row.structId | 0, row);
                    if (row.replacesStructId != null)
                        replacedCacheStructIds.add(row.replacesStructId | 0);
                }
                // Register challenges into enum 5695 overrides (prepended)
                if (customChallengesByStructId.size > 0) {
                    const challengeEntries = Array.from(customChallengesByStructId.values());
                    const existing = customEnumOverrides.get(5695) ?? [];
                    customEnumOverrides.set(5695, [...challengeEntries, ...existing]);
                }
                break;
            case "customWidgets":
                try {
                    dynamicWidgetGroups = new Map();
                    for (const group of dataset.rows as any[]) {
                        if (!group?.groupId || !Array.isArray(group.widgets)) continue;
                        const widgets = new Map<number, any>();
                        let root: any = undefined;
                        for (const w of group.widgets) {
                            if (w.uid != null) widgets.set(w.uid, w);
                            if (w.parentUid === -1 || w.parentUid === undefined) root = w;
                        }
                        dynamicWidgetGroups.set(group.groupId | 0, { root, widgets });
                    }
                    console.log(
                        `[GamemodeContentStore] registered ${dynamicWidgetGroups.size} custom widget group(s)`,
                    );
                } catch (err) {
                    console.log("[GamemodeContentStore] failed to load custom widgets", err);
                }
                break;
            case "customInterfaces":
                try {
                    customInterfaces = new Map();
                    for (const declaration of dataset.rows as any[]) {
                        if (declaration?.groupId == null) continue;
                        customInterfaces.set(declaration.groupId | 0, declaration);
                    }
                    console.log(
                        `[GamemodeContentStore] registered ${customInterfaces.size} custom interface(s)`,
                    );
                } catch (err) {
                    console.log("[GamemodeContentStore] failed to load custom interfaces", err);
                }
                break;
            case "customModIcons":
                customModIcons.clear();
                for (const row of dataset.rows as CustomModIconRow[]) {
                    const frame = Number(row?.frame);
                    const width = Number(row?.width);
                    const height = Number(row?.height);
                    if (!Number.isInteger(frame) || frame < 0 || frame > 255 ||
                        !Number.isInteger(width) || width <= 0 || width > 32 ||
                        !Number.isInteger(height) || height <= 0 || height > 32 ||
                        typeof row?.rgba !== "string") continue;
                    const pixels = decodeBase64Rgba(row.rgba, width * height * 4);
                    if (pixels) customModIcons.set(frame, { width, height, pixels });
                }
                customModIconsRevision++;
                break;
            case "customItems":
                try {
                    const { CustomItemRegistry } = require("../../custom/items/CustomItemRegistry");
                    CustomItemRegistry.replaceAll(dataset.rows as any[]);
                    console.log(
                        `[GamemodeContentStore] registered ${dataset.rows.length} custom item(s)`,
                    );
                } catch (err) {
                    console.log("[GamemodeContentStore] failed to register custom items", err);
                }
                break;
            case "customSampledAnimations": {
                if (!dataset.rows.length) {
                    const revision = SampledAnimationRegistry.revision;
                    SampledAnimationRegistry.clear();
                    if (SampledAnimationRegistry.revision !== revision) {
                        sampledChanges.push({ key: dataset.key, rows: [] });
                    }
                    break;
                }
                const installed: SampledAnimationRow[] = [];
                for (const row of dataset.rows as SampledAnimationRow[]) {
                    try {
                        const completed = SampledAnimationRegistry.accept(row);
                        if (completed) installed.push(...completed);
                    } catch (err) {
                        console.log("[GamemodeContentStore] bad sampled animation", row?.id, row?.part, err);
                    }
                }
                if (installed.length) sampledChanges.push({ key: dataset.key, rows: installed });
                break;
            }
            case "customAnimations": {
                const { CustomAnimationRegistry } = require("../../custom/animations/CustomAnimationRegistry");
                if (dataset.rows.length === 0) CustomAnimationRegistry.clear();
                for (const row of dataset.rows as any[]) {
                    try {
                        CustomAnimationRegistry.register(row);
                    } catch (err) {
                        console.log("[GamemodeContentStore] bad custom animation", row?.kind, row?.id, err);
                    }
                }
                break;
            }
            case "customModels": {
                const { CustomModelRegistry } = require("../../custom/items/CustomModelRegistry");
                if (dataset.rows.length === 0) CustomModelRegistry.clear();
                for (const row of dataset.rows) CustomModelRegistry.register(row);
                break;
            }
            case "worldLocChanges":
                worldLocChanges = (dataset.rows as WorldLocChangeRow[]).filter(
                    (row) =>
                        typeof row?.oldId === "number" &&
                        typeof row?.newId === "number" &&
                        typeof row?.x === "number" &&
                        typeof row?.y === "number" &&
                        typeof row?.level === "number",
                );
                break;
            case "worldLocSpawns":
                worldLocSpawns = (dataset.rows as WorldLocSpawnRow[]).filter(
                    (row) =>
                        typeof row?.locId === "number" &&
                        typeof row?.x === "number" &&
                        typeof row?.y === "number" &&
                        typeof row?.level === "number" &&
                        typeof row?.shape === "number" &&
                        typeof row?.rotation === "number",
                );
                break;
            case "worldTerrainOverrides":
                worldTerrainOverrides = (dataset.rows as WorldTerrainOverrideRow[]).filter(
                    (row) =>
                        typeof row?.x === "number" &&
                        typeof row?.y === "number" &&
                        typeof row?.level === "number",
                );
                break;
        }
    }
    ready = true;
    console.log(
        `[GamemodeContentStore] loaded: ${tasksByTaskId?.size ?? 0} tasks, ${
            relicsByStructId?.size ?? 0
        } relics, ${masteryNodesByStructId?.size ?? 0} mastery nodes, ${
            customTasksByStructId?.size ?? 0
        } custom tasks`,
    );
    return sampledChanges;
}

/** A server-sent struct param, or undefined to read the cache. */
export function getStructOverride(structId: number, paramId: number): number | string | undefined {
    return structOverrides?.get(structId | 0)?.[paramId | 0];
}

/** A server-sent enum (the latest sender's, when two send one), or undefined to read the cache. */
export function getEnumOverride(enumId: number): EnumOverride | undefined {
    const senders = [...enumOverridesBySender.values()];
    for (let i = senders.length - 1; i >= 0; i--) {
        const override = senders[i].get(enumId | 0);
        if (override) return override;
    }
    return undefined;
}

/** What a struct's param is in place of the cache's: server-sent first (a league's relics, say), then custom content, league tasks and relics. */
export function getStructParamOverride(structId: number, paramId: number): number | string | undefined {
    return getStructOverride(structId, paramId) ?? getCustomStructParam(structId, paramId)
        ?? getLeagueTaskStructParam(structId, paramId) ?? getRelicOrMasteryStructParam(structId, paramId);
}

/** A server-sent DB row, or undefined to read the cache. */
export function getDbRowOverride(rowId: number): DbRowOverrideRow | undefined {
    return dbRowOverrides?.get(rowId | 0);
}

export function getLeagueTaskStructParam(
    structId: number,
    paramId: number,
): number | string | undefined {
    const row = tasksByStructId?.get(structId | 0);
    if (!row) return undefined;
    const pid = paramId | 0;
    switch (pid) {
        case 873:
            return row.taskId | 0;
        case 874:
            return row.name ?? "";
        case 875:
            return row.description ?? "";
        case 1016:
            return typeof row.category === "number" ? row.category | 0 : 0;
        case 1017:
            return typeof row.area === "number" ? row.area | 0 : 0;
        case 1018:
            return typeof row.skill === "number" ? row.skill | 0 : 0;
        case 2044:
        case 1849:
        case 1850:
        case 1851:
        case 1852:
            return row.tier | 0;
        default:
            return undefined;
    }
}

export function getRelicOrMasteryStructParam(
    structId: number,
    paramId: number,
): number | string | undefined {
    const relic = relicsByStructId?.get(structId | 0);
    if (relic) {
        const pid = paramId | 0;
        switch (pid) {
            case 879:
                return relic.name ?? "";
            case 880:
                return relic.description ?? "";
            case 1855:
                return relic.hasItem ? 1 : 0;
            default:
                return undefined;
        }
    }
    const node = masteryNodesByStructId?.get(structId | 0);
    if (node) {
        const pid = paramId | 0;
        switch (pid) {
            case 2026:
                return node.name ?? "";
            case 2027:
                return node.category ?? 0;
            case 2028:
                return node.description ?? "";
            default:
                return undefined;
        }
    }
    const challenge = masteryChallengesByStructId?.get(structId | 0);
    if (challenge) {
        const pid = paramId | 0;
        switch (pid) {
            case 2028:
                return challenge.description ?? "";
            default:
                return undefined;
        }
    }
    return undefined;
}

export function getCustomStructParam(
    structId: number,
    paramId: number,
): number | string | undefined {
    const task = customTasksByStructId?.get(structId | 0);
    if (task?.params) {
        const val = task.params[paramId];
        if (val !== undefined) return val;
    }
    const challenge = customChallengesByStructId?.get(structId | 0);
    if (challenge?.params) {
        const val = challenge.params[paramId];
        if (val !== undefined) return val;
    }
    return undefined;
}

export function getCustomEnumCountOverride(enumId: number): number {
    const entries = customEnumOverrides?.get(enumId);
    if (!entries || entries.length === 0) return 0;
    // Replacement challenges take the place of cache entries, so they don't
    // increase the total count. Only genuinely new entries add to the count.
    const newEntries = entries.filter((e: any) => e.replacesStructId === undefined).length;
    return newEntries;
}

export function getCustomEnumValueOverride(
    enumId: number,
    key: number,
    baseCount: number,
): { custom: number } | { shiftedKey: number } | undefined {
    const customCount = customEnumOverrides?.get(enumId)?.length ?? 0;
    if (customCount === 0) return undefined;
    const tasks = customEnumOverrides!.get(enumId)!;
    if (key < customCount) {
        return { custom: tasks[key].structId };
    }
    return { shiftedKey: key - customCount };
}

export function getReplacedChallengeStructIds(): ReadonlySet<number> {
    return replacedCacheStructIds;
}

/**
 * Installs a definition fetched from /api/interfaces/<groupId>: its widgets become a
 * loadable group and the rest of the document becomes the behaviour declaration.
 */
export function setCustomInterface(definition: any): boolean {
    const groupId = definition?.groupId | 0;
    if (!groupId || !Array.isArray(definition?.widgets)) {
        return false;
    }
    const widgets = new Map<number, any>();
    let root: any = undefined;
    for (const widget of definition.widgets) {
        if (widget?.uid != null) widgets.set(widget.uid, widget);
        if (widget?.parentUid === -1 || widget?.parentUid === undefined) root = widget;
    }
    if (!dynamicWidgetGroups) dynamicWidgetGroups = new Map();
    dynamicWidgetGroups.set(groupId, { root, widgets });
    if (!customInterfaces) customInterfaces = new Map();
    customInterfaces.set(groupId, definition);
    return true;
}

let confirmedInterfaceHash: string | undefined;

export function getConfirmedInterfaceHash(): string | undefined {
    return confirmedInterfaceHash;
}

export function clearCustomInterfaces(): void {
    confirmedInterfaceHash = undefined;
    dynamicWidgetGroups = null;
    customInterfaces = null;
}

export function getCustomInterface(groupId: number): any | undefined {
    return customInterfaces?.get(groupId | 0);
}

export function getDynamicWidgetGroup(
    groupId: number,
): { root: any; widgets: Map<number, any> } | undefined {
    return dynamicWidgetGroups?.get(groupId | 0);
}

export function getWorldLocChanges(): readonly WorldLocChangeRow[] {
    return worldLocChanges;
}

export function getWorldLocSpawns(): readonly WorldLocSpawnRow[] {
    return worldLocSpawns;
}

export function getWorldTerrainOverrides(): readonly WorldTerrainOverrideRow[] {
    return worldTerrainOverrides;
}
