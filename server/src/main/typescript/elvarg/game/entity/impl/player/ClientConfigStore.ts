import type { Player } from "./Player";

export const CLIENT_CONFIG_ATTRIBUTE = "client:config";
export const CLIENT_CONFIG_KEY_PREFIX = "rl.config.";
export const CLIENT_CONFIG_MIGRATED_PREFIX = "rl.config.migrated.";
export const CLIENT_CONFIG_MAX_KEY_LENGTH = 160;
export const CLIENT_CONFIG_MAX_VALUE_LENGTH = 4096;
export const CLIENT_CONFIG_MAX_ENTRIES = 512;
export const CLIENT_CONFIG_MAX_DELTA_OPS = 512;
export const CLIENT_CONFIG_MAX_JSON_BYTES = 56_000;

const ENTRIES_WRAPPER_BYTES = Buffer.byteLength('{"entries":{}}', "utf8");
const FORBIDDEN_KEY_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

export interface ClientConfigDelta {
    set?: Record<string, string>;
    remove?: string[];
}

export interface ClientConfigApplyResult {
    next: Record<string, string>;
    changed: boolean;
}

interface SanitizedClientConfigState {
    entries: Record<string, string>;
    count: number;
    entriesBytes: number;
}

function createNullProtoMap(): Record<string, string> {
    return Object.create(null) as Record<string, string>;
}

export function isValidClientConfigKey(key: unknown): key is string {
    if (typeof key !== "string") return false;
    if (key.length <= CLIENT_CONFIG_KEY_PREFIX.length || key.length > CLIENT_CONFIG_MAX_KEY_LENGTH) return false;
    if (!key.startsWith(CLIENT_CONFIG_KEY_PREFIX)) return false;
    if (key.startsWith(CLIENT_CONFIG_MIGRATED_PREFIX)) return false;
    if (key.includes("\0")) return false;
    const suffix = key.slice(CLIENT_CONFIG_KEY_PREFIX.length);
    const dot = suffix.indexOf(".");
    if (dot <= 0 || dot >= suffix.length - 1) return false;
    for (const segment of key.split(".")) {
        if (FORBIDDEN_KEY_SEGMENTS.has(segment)) return false;
    }
    return true;
}

export function isValidClientConfigValue(value: unknown): value is string {
    return typeof value === "string" && value.length <= CLIENT_CONFIG_MAX_VALUE_LENGTH;
}

export function entryJsonBytes(key: string, value: string): number {
    return Buffer.byteLength(JSON.stringify(key), "utf8") + 1 + Buffer.byteLength(JSON.stringify(value), "utf8");
}

export function computeEntriesJsonBytes(entriesBytes: number, count: number): number {
    return ENTRIES_WRAPPER_BYTES + entriesBytes + (count > 1 ? count - 1 : 0);
}

function sanitizeClientConfigState(raw: unknown): SanitizedClientConfigState {
    const entries = createNullProtoMap();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { entries, count: 0, entriesBytes: 0 };
    }
    let count = 0;
    let entriesBytes = 0;
    for (const [key, value] of Object.entries(raw)) {
        if (count >= CLIENT_CONFIG_MAX_ENTRIES) break;
        if (!isValidClientConfigKey(key) || !isValidClientConfigValue(value)) continue;
        const pairBytes = entryJsonBytes(key, value);
        const nextCount = count + 1;
        const nextEntriesBytes = entriesBytes + pairBytes;
        if (computeEntriesJsonBytes(nextEntriesBytes, nextCount) > CLIENT_CONFIG_MAX_JSON_BYTES) {
            continue;
        }
        entries[key] = value;
        count = nextCount;
        entriesBytes = nextEntriesBytes;
    }
    return { entries, count, entriesBytes };
}

export function sanitizeClientConfigEntries(raw: unknown): Record<string, string> {
    return sanitizeClientConfigState(raw).entries;
}

export function applyClientConfigDelta(
    current: unknown,
    delta: ClientConfigDelta | null | undefined,
): ClientConfigApplyResult {
    const state = sanitizeClientConfigState(current);
    const next = state.entries;
    if (!delta || typeof delta !== "object" || Array.isArray(delta)) {
        return { next, changed: false };
    }
    let changed = false;
    let count = state.count;
    let entriesBytes = state.entriesBytes;
    let ops = 0;

    if (Array.isArray(delta.remove)) {
        for (const key of delta.remove) {
            if (ops >= CLIENT_CONFIG_MAX_DELTA_OPS) break;
            ops++;
            if (!isValidClientConfigKey(key)) continue;
            if (Object.prototype.hasOwnProperty.call(next, key)) {
                entriesBytes -= entryJsonBytes(key, next[key]);
                delete next[key];
                count--;
                changed = true;
            }
        }
    }

    if (delta.set && typeof delta.set === "object" && !Array.isArray(delta.set)) {
        for (const [key, value] of Object.entries(delta.set)) {
            if (ops >= CLIENT_CONFIG_MAX_DELTA_OPS) break;
            ops++;
            if (!isValidClientConfigKey(key) || !isValidClientConfigValue(value)) continue;
            const existed = Object.prototype.hasOwnProperty.call(next, key);
            if (existed && next[key] === value) continue;
            if (!existed && count >= CLIENT_CONFIG_MAX_ENTRIES) continue;
            const newPairBytes = entryJsonBytes(key, value);
            const oldPairBytes = existed ? entryJsonBytes(key, next[key]) : 0;
            const nextCount = existed ? count : count + 1;
            const nextEntriesBytes = entriesBytes - oldPairBytes + newPairBytes;
            if (computeEntriesJsonBytes(nextEntriesBytes, nextCount) > CLIENT_CONFIG_MAX_JSON_BYTES) {
                continue;
            }
            next[key] = value;
            count = nextCount;
            entriesBytes = nextEntriesBytes;
            changed = true;
        }
    }

    return { next, changed };
}

export function readPlayerClientConfig(player: Player): Record<string, string> {
    return sanitizeClientConfigEntries(player.getAttribute(CLIENT_CONFIG_ATTRIBUTE));
}
