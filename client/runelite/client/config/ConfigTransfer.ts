import type { ConfigManager } from "./ConfigManager";

/** The JSON file the client's settings transfer writes and reads. */
export const SETTINGS_TRANSFER_FORMAT = "tsps-client-settings";
export const SETTINGS_TRANSFER_VERSION = 1;
export const MAX_TRANSFER_ENTRIES = 4096;
export const MAX_TRANSFER_VALUE_LENGTH = 1024 * 1024;
export const MAX_TRANSFER_BYTES = 4 * 1024 * 1024;
export const MAX_TRANSFER_STORES = 16;
const LOCAL_ONLY_GROUPS = new Set(["migrated", "rsprofile"]);
const isLocalOnly = (group: string, key: string): boolean =>
    LOCAL_ONLY_GROUPS.has(group) || key.startsWith("rsprofile.");
/** Non-`rl.config` stores that carry settings, e.g. Menu Entry Swapper's swaps. */
export const TRANSFER_STORE_KEYS = ["osrs.plugin.menu_swapper.v1"] as const;
export type SettingsTransferStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SettingsTransferStore {
    key: string;
    value: string;
}

export interface SettingsTransferEntry {
    group: string;
    key: string;
    value: string;
}

export interface SettingsTransferFile {
    format: string;
    version: number;
    exportedAt: string;
    entries: SettingsTransferEntry[];
    /** Non-`rl.config` stores (menu swaps); absent in files from before this field. */
    stores?: SettingsTransferStore[];
}

export interface SettingsImportResult {
    applied: number;
    skipped: number;
}

/**
 * Every stored `rl.config.*` value except the local `migrated.*` flags and `secret` items.
 * This is deliberately the whole config, including renderer/display settings: the file is
 * user-chosen, and the transfer view warns before it is applied on another device.
 */
export function exportSettings(
    config: ConfigManager,
    now: Date = new Date(),
    storage?: SettingsTransferStorage,
): SettingsTransferFile {
    const entries: SettingsTransferEntry[] = [];
    for (const full of config.getConfigurationKeys("")) {
        const split = splitStoredKey(full);
        if (!split || isLocalOnly(split.group, split.key) || isSecret(config, full)) continue;
        const value = config.getConfiguration(split.group, split.key);
        if (value === undefined) continue;
        entries.push({ group: split.group, key: split.key, value });
    }
    entries.sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
    const stores: SettingsTransferStore[] = [];
    for (const key of TRANSFER_STORE_KEYS) {
        const value = storage?.getItem(key);
        if (value !== undefined && value !== null) stores.push({ key, value });
    }
    return {
        format: SETTINGS_TRANSFER_FORMAT,
        version: SETTINGS_TRANSFER_VERSION,
        exportedAt: now.toISOString(),
        entries,
        ...(stores.length > 0 ? { stores } : {}),
    };
}

export function serializeSettings(file: SettingsTransferFile): string {
    return `${JSON.stringify(file, null, 2)}\n`;
}

/**
 * Applies the file's values through `ConfigManager.setConfiguration`, so `ConfigChanged` fires
 * and the settings UI and running plugins react. This is a merge: local settings the file does
 * not mention stay as they are.
 */
export function importSettings(
    config: ConfigManager,
    text: string,
    storage?: SettingsTransferStorage,
): SettingsImportResult {
    const file = parseSettings(text);
    const rollback: Array<() => void> = [];
    let applied = 0;
    let skipped = 0;
    try {
        for (const entry of file.entries) {
            const full = `${entry.group}.${entry.key}`;
            if (isLocalOnly(entry.group, entry.key) || isSecret(config, full)) {
                skipped++;
                continue;
            }
            const previous = config.getConfiguration(entry.group, entry.key);
            config.setConfiguration(entry.group, entry.key, entry.value);
            rollback.push(() => {
                if (previous === undefined) config.unsetConfiguration(entry.group, entry.key);
                else config.setConfiguration(entry.group, entry.key, previous);
            });
            applied++;
        }
        for (const store of file.stores ?? []) {
            if (!storage) continue;
            const previous = storage.getItem(store.key);
            storage.setItem(store.key, store.value);
            rollback.push(() => {
                if (previous === null) storage.removeItem(store.key);
                else storage.setItem(store.key, previous);
            });
        }
        return { applied, skipped };
    } catch (error) {
        for (const undo of rollback.reverse()) {
            try { undo(); } catch {}
        }
        const quota = error instanceof Error && (
            error.name === "QuotaExceededError" ||
            error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
            (error as { code?: number }).code === 22 ||
            (error as { code?: number }).code === 1014
        );
        if (quota) throw new Error("Nothing was imported: this browser's storage is full.");
        throw error;
    }
}

/** Validates a settings file before anything is written. Throws a user-readable error. */
export function parseSettings(text: string): SettingsTransferFile {
    if (typeof text !== "string" || text.trim().length === 0) {
        throw new Error("The settings text is empty.");
    }
    if (text.length > MAX_TRANSFER_BYTES) {
        throw new Error("The settings text is too large.");
    }
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        throw new Error("The settings text is not valid JSON.");
    }
    if (!isRecord(value) || value.format !== SETTINGS_TRANSFER_FORMAT) {
        throw new Error("This is not a TSPS client settings file.");
    }
    if (value.version !== SETTINGS_TRANSFER_VERSION) {
        throw new Error(`Unsupported settings file version ${String(value.version)}.`);
    }
    if (!Array.isArray(value.entries)) {
        throw new Error("The settings file has no entries list.");
    }
    if (value.entries.length > MAX_TRANSFER_ENTRIES) {
        throw new Error("The settings file has too many entries.");
    }
    const entries: SettingsTransferEntry[] = [];
    let bytes = 0;
    for (const raw of value.entries) {
        const entry = parseEntry(raw);
        if (!entry) {
            throw new Error("The settings file contains an invalid entry.");
        }
        bytes += entry.group.length + entry.key.length + entry.value.length + 8;
        if (bytes > MAX_TRANSFER_BYTES) {
            throw new Error("The settings file is too large.");
        }
        entries.push(entry);
    }
    let stores: SettingsTransferStore[] | undefined;
    if (value.stores !== undefined) {
        if (!Array.isArray(value.stores) || value.stores.length > MAX_TRANSFER_STORES) {
            throw new Error("The settings file contains an invalid store list.");
        }
        stores = [];
        for (const raw of value.stores) {
            if (!isRecord(raw) || typeof raw.key !== "string" || typeof raw.value !== "string") {
                throw new Error("The settings file contains an invalid store.");
            }
            if (!(TRANSFER_STORE_KEYS as readonly string[]).includes(raw.key)) {
                throw new Error("The settings file contains an unknown store.");
            }
            if (raw.value.length > MAX_TRANSFER_VALUE_LENGTH) {
                throw new Error("The settings file is too large.");
            }
            bytes += raw.key.length + raw.value.length + 8;
            if (bytes > MAX_TRANSFER_BYTES) {
                throw new Error("The settings file is too large.");
            }
            stores.push({ key: raw.key, value: raw.value });
        }
    }
    return {
        format: SETTINGS_TRANSFER_FORMAT,
        version: SETTINGS_TRANSFER_VERSION,
        exportedAt: typeof value.exportedAt === "string" ? value.exportedAt : "",
        entries,
        ...(stores && stores.length > 0 ? { stores } : {}),
    };
}

function parseEntry(raw: unknown): SettingsTransferEntry | undefined {
    if (!isRecord(raw)) return undefined;
    const { group, key, value } = raw;
    if (typeof group !== "string" || !group || group.length > 64 || group.includes(".")) return undefined;
    if (typeof key !== "string" || !key || key.length > 200) return undefined;
    if (typeof value !== "string" || value.length > MAX_TRANSFER_VALUE_LENGTH) return undefined;
    return { group, key, value };
}

function splitStoredKey(full: string): { group: string; key: string } | undefined {
    const dot = full.indexOf(".");
    if (dot <= 0 || dot === full.length - 1) return undefined;
    return { group: full.slice(0, dot), key: full.slice(dot + 1) };
}

/** A `secret` item is never written to a file; it stays in this browser's storage. */
function isSecret(config: ConfigManager, full: string): boolean {
    const split = splitStoredKey(full);
    if (!split) return false;
    const descriptor = config.getConfigDescriptor(split.group);
    if (!descriptor) return false;
    for (const [property, item] of Object.entries(descriptor.items)) {
        if ((item.keyName ?? property) === split.key) return item.secret === true;
    }
    return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
