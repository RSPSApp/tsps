import { isSocketOpen } from "../../../network/serverConnection/connection/send";
import {
    sendClientConfigSync,
    subscribeBeforeLogout,
    subscribeClientConfigSync,
    type ClientConfigDelta,
    type ClientConfigSnapshot,
} from "../../../network/serverConnection/domain/clientConfigSync";
import { subscribeLogoutResponse } from "../../../network/serverConnection/login";
import {
    subscribeDisconnect,
    subscribeReconnectFailed,
} from "../../../network/serverConnection/subscriptions/connection";
import { CONFIG_PREFIX, type ConfigManager, type ConfigWriteEvent } from "./ConfigManager";
import type { PluginManager } from "../plugins/PluginManager";

export const CLIENT_CONFIG_MIGRATED_PREFIX = `${CONFIG_PREFIX}migrated.`;
export const ACCOUNT_SYNC_OWNER_KEY = "account_sync_owner";
export const ACCOUNT_SYNC_LOCAL_ONLY_KEY = "account_sync_local_only";
export const ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX = "account_sync_local_only_stash.";
export const ACCOUNT_SYNC_OFFLINE_PENDING_KEY = "account_sync_offline_pending";
export const CLIENT_CONFIG_MAX_KEY_LENGTH = 160;
export const CLIENT_CONFIG_MAX_VALUE_LENGTH = 4096;
export const CLIENT_CONFIG_MAX_ENTRIES = 512;
export const CLIENT_CONFIG_MAX_DELTA_OPS = 512;
export const CLIENT_CONFIG_MAX_JSON_BYTES = 56_000;
export const DEFAULT_SYNC_DEBOUNCE_MS = 250;

const FORBIDDEN_KEY_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);
const UTF8_ENCODER = new TextEncoder();
const ENTRIES_WRAPPER_BYTES = utf8ByteLength('{"entries":{}}');
const DELTA_SET_WRAPPER_BYTES = utf8ByteLength('{"set":{}}');
const DELTA_REMOVE_WRAPPER_BYTES = utf8ByteLength('{"remove":[]}');
const DELTA_BOTH_WRAPPER_BYTES = utf8ByteLength('{"set":{},"remove":[]}');

export interface AccountConfigTransport {
    subscribeSnapshot(listener: (snapshot: ClientConfigSnapshot) => void): () => void;
    sendDelta(delta: ClientConfigDelta): void;
    isConnected(): boolean;
    subscribeBeforeLogout?(listener: () => void): () => void;
    subscribeLogout?(listener: (info: { success: boolean; reason?: string }) => void): () => void;
    subscribeDisconnect?(listener: (evt: { code: number; reason: string; willReconnect: boolean }) => void): () => void;
    subscribeReconnectFailed?(listener: () => void): () => void;
}

export interface AccountConfigSyncOptions {
    debounceMs?: number;
    transport?: AccountConfigTransport;
}

interface OfflinePendingRecord {
    owner: string;
    set: Record<string, string>;
    remove: string[];
}

export function isSyncableConfigKey(key: unknown): key is string {
    if (typeof key !== "string") return false;
    if (key.length <= CONFIG_PREFIX.length || key.length > CLIENT_CONFIG_MAX_KEY_LENGTH) return false;
    if (!key.startsWith(CONFIG_PREFIX)) return false;
    if (key.startsWith(CLIENT_CONFIG_MIGRATED_PREFIX)) return false;
    if (key.includes("\0")) return false;
    const suffix = key.slice(CONFIG_PREFIX.length);
    const dot = suffix.indexOf(".");
    if (dot <= 0 || dot >= suffix.length - 1) return false;
    for (const segment of key.split(".")) {
        if (FORBIDDEN_KEY_SEGMENTS.has(segment)) return false;
    }
    return true;
}

export function isSyncableConfigValue(value: unknown): value is string {
    return typeof value === "string" && value.length <= CLIENT_CONFIG_MAX_VALUE_LENGTH;
}

function utf8ByteLength(text: string): number {
    return UTF8_ENCODER.encode(text).byteLength;
}

function entryJsonBytes(key: string, value: string): number {
    return utf8ByteLength(JSON.stringify(key)) + 1 + utf8ByteLength(JSON.stringify(value));
}

function computeEntriesJsonBytes(entriesBytes: number, count: number): number {
    return ENTRIES_WRAPPER_BYTES + entriesBytes + (count > 1 ? count - 1 : 0);
}

function computeDeltaJsonBytes(
    setBytes: number,
    setCount: number,
    removeBytes: number,
    removeCount: number,
): number {
    if (setCount === 0 && removeCount === 0) return 2;
    if (setCount > 0 && removeCount > 0) {
        return (
            DELTA_BOTH_WRAPPER_BYTES +
            setBytes +
            (setCount > 1 ? setCount - 1 : 0) +
            removeBytes +
            (removeCount > 1 ? removeCount - 1 : 0)
        );
    }
    if (setCount > 0) {
        return DELTA_SET_WRAPPER_BYTES + setBytes + (setCount > 1 ? setCount - 1 : 0);
    }
    return DELTA_REMOVE_WRAPPER_BYTES + removeBytes + (removeCount > 1 ? removeCount - 1 : 0);
}

function splitConfigKey(fullKey: string): [string, string] {
    const suffix = fullKey.slice(CONFIG_PREFIX.length);
    const dot = suffix.indexOf(".");
    return [suffix.slice(0, dot), suffix.slice(dot + 1)];
}

function sanitizeEntries(raw: Record<string, string> | undefined): Record<string, string> {
    const out = Object.create(null) as Record<string, string>;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    let count = 0;
    let entriesBytes = 0;
    for (const [key, value] of Object.entries(raw)) {
        if (count >= CLIENT_CONFIG_MAX_ENTRIES) break;
        if (!isSyncableConfigKey(key) || !isSyncableConfigValue(value)) continue;
        const pairBytes = entryJsonBytes(key, value);
        const nextCount = count + 1;
        const nextEntriesBytes = entriesBytes + pairBytes;
        if (computeEntriesJsonBytes(nextEntriesBytes, nextCount) > CLIENT_CONFIG_MAX_JSON_BYTES) {
            continue;
        }
        out[key] = value;
        count = nextCount;
        entriesBytes = nextEntriesBytes;
    }
    return out;
}

export function defaultAccountConfigTransport(): AccountConfigTransport {
    return {
        subscribeSnapshot: subscribeClientConfigSync,
        sendDelta: sendClientConfigSync,
        isConnected: isSocketOpen,
        subscribeBeforeLogout,
        subscribeLogout: subscribeLogoutResponse,
        subscribeDisconnect,
        subscribeReconnectFailed,
    };
}

/**
 * Synchronises `rl.config.*` settings (excluding `rl.config.migrated.*`) with the player's
 * account on the server so settings survive origin/device switches and account switches.
 */
export class AccountConfigSync {
    private readonly transport: AccountConfigTransport;
    private readonly debounceMs: number;
    private readonly unsubscribers: Array<() => void> = [];
    private readonly pendingSet = new Map<string, string>();
    private readonly pendingRemove = new Set<string>();
    private readonly syncedEntries = new Map<string, string>();
    private syncedEntriesBytes = 0;
    private readonly localOnlyKeys = new Set<string>();
    private readonly lastAccountKeys = new Set<string>();
    private flushTimer: ReturnType<typeof setTimeout> | null = null;
    private sessionActive = false;
    private hasSyncedAccount = false;
    private activeAccount: string | null = null;
    private reconnecting = false;
    private suppressAutoFlush = false;
    private lastSyncPromise: Promise<void> = Promise.resolve();
    private readonly pageUnloadHandler?: () => void;

    constructor(
        private readonly configManager: ConfigManager,
        private readonly pluginManager: PluginManager,
        options: AccountConfigSyncOptions = {},
    ) {
        this.transport = options.transport ?? defaultAccountConfigTransport();
        this.debounceMs = options.debounceMs ?? DEFAULT_SYNC_DEBOUNCE_MS;

        this.unsubscribers.push(
            this.transport.subscribeSnapshot((snapshot) => this.handleSnapshot(snapshot)),
            this.configManager.onWrite((event) => this.handleLocalWrite(event)),
        );
        if (this.transport.subscribeBeforeLogout) {
            this.unsubscribers.push(this.transport.subscribeBeforeLogout(() => this.flush()));
        }
        if (this.transport.subscribeLogout) {
            this.unsubscribers.push(
                this.transport.subscribeLogout((info) => {
                    if (info.success) this.endSession();
                }),
            );
        }
        if (this.transport.subscribeDisconnect) {
            this.unsubscribers.push(
                this.transport.subscribeDisconnect((evt) => {
                    if (evt?.willReconnect === true && this.sessionActive) {
                        this.reconnecting = true;
                        this.clearFlushTimer();
                        return;
                    }
                    this.endSession();
                }),
            );
        }
        if (this.transport.subscribeReconnectFailed) {
            this.unsubscribers.push(this.transport.subscribeReconnectFailed(() => this.endSession()));
        }

        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            this.pageUnloadHandler = () => this.flush();
            window.addEventListener("pagehide", this.pageUnloadHandler);
            window.addEventListener("beforeunload", this.pageUnloadHandler);
        }
    }

    /** Resolves when the latest remote snapshot's plugin reconciliation has finished. */
    whenSynced(): Promise<void> {
        return this.lastSyncPromise;
    }

    /** Sends any queued local deltas immediately while the session is active and connected. */
    flush(): void {
        this.clearFlushTimer();
        if (!this.sessionActive || this.reconnecting || !this.transport.isConnected()) return;
        if (this.pendingSet.size === 0 && this.pendingRemove.size === 0) return;

        const setEntries = [...this.pendingSet.entries()];
        const removeKeys = [...this.pendingRemove];
        this.pendingSet.clear();
        this.pendingRemove.clear();

        this.sendChunkedDelta(setEntries, removeKeys);
    }

    destroy(): void {
        this.clearFlushTimer();
        this.pendingSet.clear();
        this.pendingRemove.clear();
        this.clearSyncedEntries();
        this.localOnlyKeys.clear();
        this.lastAccountKeys.clear();
        this.sessionActive = false;
        this.reconnecting = false;
        this.activeAccount = null;
        for (const unsubscribe of this.unsubscribers) unsubscribe();
        this.unsubscribers.length = 0;
        if (this.pageUnloadHandler && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
            window.removeEventListener("pagehide", this.pageUnloadHandler);
            window.removeEventListener("beforeunload", this.pageUnloadHandler);
        }
    }

    private clearSyncedEntries(): void {
        this.syncedEntries.clear();
        this.syncedEntriesBytes = 0;
    }

    private resetSyncedEntries(entries: Record<string, string>): void {
        this.clearSyncedEntries();
        for (const [key, value] of Object.entries(entries)) {
            this.syncedEntries.set(key, value);
            this.syncedEntriesBytes += entryJsonBytes(key, value);
        }
    }

    private canFitInSyncedEntries(key: string, value: string): boolean {
        if (!isSyncableConfigKey(key) || !isSyncableConfigValue(value)) return false;
        const existed = this.syncedEntries.has(key);
        if (!existed && this.syncedEntries.size >= CLIENT_CONFIG_MAX_ENTRIES) return false;
        const newPairBytes = entryJsonBytes(key, value);
        const oldPairBytes = existed ? entryJsonBytes(key, this.syncedEntries.get(key)!) : 0;
        const nextCount = existed ? this.syncedEntries.size : this.syncedEntries.size + 1;
        const nextEntriesBytes = this.syncedEntriesBytes - oldPairBytes + newPairBytes;
        return computeEntriesJsonBytes(nextEntriesBytes, nextCount) <= CLIENT_CONFIG_MAX_JSON_BYTES;
    }

    private setSyncedEntry(key: string, value: string): void {
        const prev = this.syncedEntries.get(key);
        if (prev !== undefined) {
            if (prev === value) return;
            this.syncedEntriesBytes -= entryJsonBytes(key, prev);
        }
        this.syncedEntries.set(key, value);
        this.syncedEntriesBytes += entryJsonBytes(key, value);
    }

    private deleteSyncedEntry(key: string): boolean {
        const prev = this.syncedEntries.get(key);
        if (prev === undefined) return false;
        this.syncedEntriesBytes -= entryJsonBytes(key, prev);
        this.syncedEntries.delete(key);
        return true;
    }

    private readSyncOwner(): string | null {
        const raw = this.configManager.getMigratedEntry(ACCOUNT_SYNC_OWNER_KEY);
        if (!raw || raw.trim().length === 0) return null;
        return raw;
    }

    private writeSyncOwner(owner: string): void {
        try {
            this.configManager.setMigratedEntry(ACCOUNT_SYNC_OWNER_KEY, owner);
        } catch (error) {
            console.warn("[AccountConfigSync] Failed to persist sync owner metadata:", error);
        }
    }

    private localOnlyStashKey(owner: string): string {
        return `${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}${encodeURIComponent(owner)}`;
    }

    private readLocalOnlyStash(owner: string): Record<string, string> {
        const out = Object.create(null) as Record<string, string>;
        const raw = this.configManager.getMigratedEntry(this.localOnlyStashKey(owner));
        if (!raw) return out;
        try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
            for (const [key, value] of Object.entries(parsed)) {
                if (isSyncableConfigKey(key) && typeof value === "string") {
                    out[key] = value;
                }
            }
        } catch {
            // Corrupt stash metadata: ignore safely without throwing.
        }
        return out;
    }

    private writeLocalOnlyStash(owner: string, entries: Record<string, string>): void {
        const stashKey = this.localOnlyStashKey(owner);
        try {
            if (Object.keys(entries).length === 0) {
                this.configManager.removeMigratedEntry(stashKey);
                return;
            }
            this.configManager.setMigratedEntry(stashKey, JSON.stringify(entries));
        } catch (error) {
            console.warn(`[AccountConfigSync] Failed to write local-only stash for ${owner}:`, error);
        }
    }

    private removeLocalOnlyStash(owner: string): void {
        try {
            this.configManager.removeMigratedEntry(this.localOnlyStashKey(owner));
        } catch (error) {
            console.warn(`[AccountConfigSync] Failed to remove local-only stash for ${owner}:`, error);
        }
    }

    private readOfflinePending(): OfflinePendingRecord | null {
        const raw = this.configManager.getMigratedEntry(ACCOUNT_SYNC_OFFLINE_PENDING_KEY);
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
            if (typeof parsed.owner !== "string" || parsed.owner.trim().length === 0) return null;

            const set = Object.create(null) as Record<string, string>;
            if (parsed.set && typeof parsed.set === "object" && !Array.isArray(parsed.set)) {
                for (const [key, value] of Object.entries(parsed.set)) {
                    if (isSyncableConfigKey(key) && typeof value === "string") {
                        set[key] = value;
                    }
                }
            }

            const removeSet = new Set<string>();
            if (Array.isArray(parsed.remove)) {
                for (const item of parsed.remove) {
                    if (isSyncableConfigKey(item) && !Object.prototype.hasOwnProperty.call(set, item)) {
                        removeSet.add(item);
                    }
                }
            }

            return {
                owner: parsed.owner,
                set,
                remove: [...removeSet],
            };
        } catch {
            return null;
        }
    }

    private clearOfflinePending(): void {
        try {
            this.configManager.removeMigratedEntry(ACCOUNT_SYNC_OFFLINE_PENDING_KEY);
        } catch (error) {
            console.warn("[AccountConfigSync] Failed to clear offline pending metadata:", error);
        }
    }

    private writeOfflinePending(record: OfflinePendingRecord): void {
        const hasSet = Object.keys(record.set).length > 0;
        const hasRemove = record.remove.length > 0;
        if (!hasSet && !hasRemove) {
            this.clearOfflinePending();
            return;
        }
        try {
            this.configManager.setMigratedEntry(ACCOUNT_SYNC_OFFLINE_PENDING_KEY, JSON.stringify(record));
        } catch (error) {
            console.warn("[AccountConfigSync] Failed to write offline pending metadata:", error);
        }
    }

    private recordOfflinePendingWrite(event: ConfigWriteEvent): void {
        if (!isSyncableConfigKey(event.key)) return;
        const storedOwner = this.readSyncOwner();
        if (!storedOwner) return;

        const existing = this.readOfflinePending();
        const record: OfflinePendingRecord =
            existing && existing.owner === storedOwner
                ? existing
                : { owner: storedOwner, set: Object.create(null) as Record<string, string>, remove: [] };

        if (event.value === null) {
            delete record.set[event.key];
            if (!record.remove.includes(event.key)) {
                record.remove.push(event.key);
            }
        } else {
            const removeIdx = record.remove.indexOf(event.key);
            if (removeIdx !== -1) {
                record.remove.splice(removeIdx, 1);
            }
            if (isSyncableConfigValue(event.value)) {
                record.set[event.key] = event.value;
            } else {
                // Over-limit values (> 4,096 chars) stay protected directly in localStorage
                // on same-account login and are stashed on account switch; never duplicate them here.
                delete record.set[event.key];
            }
        }
        this.writeOfflinePending(record);
    }

    private readLocalOnlyKeys(): Set<string> {
        const out = new Set<string>();
        const raw = this.configManager.getMigratedEntry(ACCOUNT_SYNC_LOCAL_ONLY_KEY);
        if (!raw) return out;
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return out;
            for (const item of parsed) {
                if (isSyncableConfigKey(item)) out.add(item);
            }
        } catch {
            // Corrupt metadata: fall back to empty set; oversized values remain protected by value-length check.
        }
        return out;
    }

    private writeLocalOnlyKeys(keys: Set<string>): void {
        const sorted = [...keys].filter((key) => isSyncableConfigKey(key)).sort();
        const serialized = JSON.stringify(sorted);
        const current = this.configManager.getMigratedEntry(ACCOUNT_SYNC_LOCAL_ONLY_KEY);
        if (sorted.length === 0 && (current === null || current === "[]")) return;
        if (current === serialized) return;
        try {
            this.configManager.setMigratedEntry(ACCOUNT_SYNC_LOCAL_ONLY_KEY, serialized);
        } catch (error) {
            console.warn("[AccountConfigSync] Failed to write local-only keys metadata:", error);
        }
    }

    private sendChunkedDelta(setEntries: Array<[string, string]>, removeKeys: string[]): void {
        if (!this.transport.isConnected()) return;
        if (setEntries.length === 0 && removeKeys.length === 0) return;

        // Split into bounded chunks using O(1) incremental UTF-8 JSON byte accounting.
        let batchSet = Object.create(null) as Record<string, string>;
        let batchRemove: string[] = [];
        let batchSetCount = 0;
        let batchSetBytes = 0;
        let batchRemoveBytes = 0;
        let batchOps = 0;

        const sendCurrentBatch = (): void => {
            if (batchSetCount === 0 && batchRemove.length === 0) return;
            const delta: ClientConfigDelta = {};
            if (batchSetCount > 0) delta.set = batchSet;
            if (batchRemove.length > 0) delta.remove = batchRemove;
            this.transport.sendDelta(delta);
            batchSet = Object.create(null) as Record<string, string>;
            batchRemove = [];
            batchSetCount = 0;
            batchSetBytes = 0;
            batchRemoveBytes = 0;
            batchOps = 0;
        };

        for (const key of removeKeys) {
            const keyBytes = utf8ByteLength(JSON.stringify(key));
            const nextRemoveCount = batchRemove.length + 1;
            const nextRemoveBytes = batchRemoveBytes + keyBytes;
            const nextTotalBytes = computeDeltaJsonBytes(
                batchSetBytes,
                batchSetCount,
                nextRemoveBytes,
                nextRemoveCount,
            );
            if (
                batchOps > 0 &&
                (batchOps >= CLIENT_CONFIG_MAX_DELTA_OPS || nextTotalBytes > CLIENT_CONFIG_MAX_JSON_BYTES)
            ) {
                sendCurrentBatch();
            }
            batchRemove.push(key);
            batchRemoveBytes += keyBytes;
            batchOps++;
        }

        for (const [key, value] of setEntries) {
            const pairBytes = entryJsonBytes(key, value);
            const nextSetCount = batchSetCount + 1;
            const nextSetBytes = batchSetBytes + pairBytes;
            const nextTotalBytes = computeDeltaJsonBytes(
                nextSetBytes,
                nextSetCount,
                batchRemoveBytes,
                batchRemove.length,
            );
            if (
                batchOps > 0 &&
                (batchOps >= CLIENT_CONFIG_MAX_DELTA_OPS || nextTotalBytes > CLIENT_CONFIG_MAX_JSON_BYTES)
            ) {
                sendCurrentBatch();
            }
            batchSet[key] = value;
            batchSetCount++;
            batchSetBytes += pairBytes;
            batchOps++;
        }

        sendCurrentBatch();
    }

    private handleSnapshot(snapshot: ClientConfigSnapshot): void {
        this.clearFlushTimer();

        const snapshotAccount =
            typeof snapshot?.account === "string" && snapshot.account.trim().length > 0
                ? snapshot.account.trim().toLowerCase()
                : null;

        const preservePending =
            (this.reconnecting || this.sessionActive) &&
            snapshotAccount !== null &&
            snapshotAccount === this.activeAccount &&
            (this.pendingSet.size > 0 || this.pendingRemove.size > 0);

        const preservedSet = preservePending ? new Map(this.pendingSet) : null;
        const preservedRemove = preservePending ? new Set(this.pendingRemove) : null;

        this.pendingSet.clear();
        this.pendingRemove.clear();
        this.reconnecting = false;
        this.sessionActive = true;
        this.activeAccount = snapshotAccount;

        const remoteEntries = sanitizeEntries(snapshot?.entries);
        const remoteKeys = Object.keys(remoteEntries);

        const localRaw = this.configManager.getRawEntries(CONFIG_PREFIX);
        const localSyncableKeys = Object.keys(localRaw).filter((key) => isSyncableConfigKey(key));
        const storedOwner = this.readSyncOwner();
        const ownerValue = snapshotAccount ?? "__synced__";

        const offlinePending = this.readOfflinePending();
        if (
            offlinePending !== null ||
            this.configManager.getMigratedEntry(ACCOUNT_SYNC_OFFLINE_PENDING_KEY) !== null
        ) {
            this.clearOfflinePending();
        }

        if (remoteKeys.length === 0 && storedOwner === null && !this.hasSyncedAccount) {
            // True one-time first-login migration on a browser that has never synced an account yet.
            this.hasSyncedAccount = true;
            this.clearSyncedEntries();
            this.localOnlyKeys.clear();
            this.lastAccountKeys.clear();

            const seedEntries: Array<[string, string]> = [];
            for (const key of localSyncableKeys) {
                const value = localRaw[key];
                if (this.canFitInSyncedEntries(key, value)) {
                    this.setSyncedEntry(key, value);
                    seedEntries.push([key, value]);
                } else {
                    this.localOnlyKeys.add(key);
                }
            }

            this.writeSyncOwner(ownerValue);
            this.writeLocalOnlyKeys(this.localOnlyKeys);
            if (seedEntries.length > 0) {
                if (this.transport.isConnected()) {
                    this.sendChunkedDelta(seedEntries, []);
                } else {
                    for (const [key, value] of seedEntries) {
                        this.pendingRemove.delete(key);
                        this.pendingSet.set(key, value);
                    }
                }
            }
            return;
        }

        const isSameAccount =
            storedOwner !== null && snapshotAccount !== null && storedOwner === snapshotAccount;
        const isAccountSwitch =
            storedOwner !== null && snapshotAccount !== null && storedOwner !== snapshotAccount;
        const isNeverSynced = storedOwner === null && !this.hasSyncedAccount;

        const persistedLocalOnly = this.readLocalOnlyKeys();
        const prevSyncedKeys = [...this.syncedEntries.keys()];

        this.hasSyncedAccount = true;
        const protectedKeys = new Set<string>();
        const mergeEntries: Array<[string, string]> = [];
        this.localOnlyKeys.clear();
        this.resetSyncedEntries(remoteEntries);

        let outgoingStashEntries: Record<string, string> | null = null;
        if (isAccountSwitch && storedOwner !== "__synced__") {
            // Capture outgoing owner's local-only values in memory; write the stash only after
            // applyRemoteSnapshot deletes outgoing rl.config.* keys to free storage quota first.
            outgoingStashEntries = Object.create(null) as Record<string, string>;
            for (const key of localSyncableKeys) {
                const value = localRaw[key];
                if (persistedLocalOnly.has(key) || !isSyncableConfigValue(value)) {
                    outgoingStashEntries[key] = value;
                }
            }
        }

        // Restore any previously stashed local-only values belonging to the incoming account.
        let restoredStashEntries: Record<string, string> | null = null;
        if (snapshotAccount !== null) {
            const stashKey = this.localOnlyStashKey(snapshotAccount);
            if (this.configManager.getMigratedEntry(stashKey) !== null) {
                restoredStashEntries = this.readLocalOnlyStash(snapshotAccount);
                this.removeLocalOnlyStash(snapshotAccount);
            }
        }

        if (isSameAccount) {
            for (const key of localSyncableKeys) {
                if (persistedLocalOnly.has(key) || !isSyncableConfigValue(localRaw[key])) {
                    protectedKeys.add(key);
                    this.localOnlyKeys.add(key);
                }
            }
        } else if (isNeverSynced) {
            // First login on a never-synced browser into an account with existing server entries:
            // union-merge non-conflicting local keys (server still wins on syncable key conflicts).
            for (const key of localSyncableKeys) {
                const value = localRaw[key];
                if (Object.prototype.hasOwnProperty.call(remoteEntries, key)) {
                    if (persistedLocalOnly.has(key) || !isSyncableConfigValue(value)) {
                        protectedKeys.add(key);
                        this.localOnlyKeys.add(key);
                    }
                    continue;
                }
                protectedKeys.add(key);
                if (isSyncableConfigValue(value) && this.canFitInSyncedEntries(key, value)) {
                    this.setSyncedEntry(key, value);
                    mergeEntries.push([key, value]);
                } else {
                    this.localOnlyKeys.add(key);
                }
            }
        }

        const activeOfflinePending =
            isSameAccount && offlinePending !== null && offlinePending.owner === snapshotAccount
                ? offlinePending
                : null;
        const offlinePendingKeys = new Set<string>();
        if (activeOfflinePending) {
            for (const key of activeOfflinePending.remove) offlinePendingKeys.add(key);
            for (const key of Object.keys(activeOfflinePending.set)) offlinePendingKeys.add(key);
        }

        const entriesToApply = Object.create(null) as Record<string, string>;
        let hasEntriesToApply = false;

        if (restoredStashEntries) {
            for (const [key, value] of Object.entries(restoredStashEntries)) {
                protectedKeys.add(key);
                this.localOnlyKeys.add(key);
                if (
                    isSameAccount &&
                    (Object.prototype.hasOwnProperty.call(localRaw, key) || offlinePendingKeys.has(key))
                ) {
                    continue;
                }
                entriesToApply[key] = value;
                hasEntriesToApply = true;
            }
        }

        const keysToRemove = new Set<string>();
        for (const key of localSyncableKeys) {
            if (
                !Object.prototype.hasOwnProperty.call(remoteEntries, key) &&
                !protectedKeys.has(key) &&
                !offlinePendingKeys.has(key)
            ) {
                keysToRemove.add(key);
            }
        }
        for (const key of this.lastAccountKeys) {
            if (
                !Object.prototype.hasOwnProperty.call(remoteEntries, key) &&
                !protectedKeys.has(key) &&
                !offlinePendingKeys.has(key)
            ) {
                keysToRemove.add(key);
            }
        }
        for (const key of prevSyncedKeys) {
            if (
                !Object.prototype.hasOwnProperty.call(remoteEntries, key) &&
                !protectedKeys.has(key) &&
                !offlinePendingKeys.has(key)
            ) {
                keysToRemove.add(key);
            }
        }

        for (const [key, value] of Object.entries(remoteEntries)) {
            if (protectedKeys.has(key) || offlinePendingKeys.has(key)) continue;
            entriesToApply[key] = value;
            hasEntriesToApply = true;
        }

        this.lastAccountKeys.clear();

        if (keysToRemove.size > 0 || hasEntriesToApply) {
            this.configManager.applyRemoteSnapshot(entriesToApply, keysToRemove);
        }
        this.writeSyncOwner(ownerValue);
        this.writeLocalOnlyKeys(this.localOnlyKeys);
        if (outgoingStashEntries !== null && storedOwner !== null) {
            this.writeLocalOnlyStash(storedOwner, outgoingStashEntries);
        }
        if (mergeEntries.length > 0) {
            if (this.transport.isConnected()) {
                this.sendChunkedDelta(mergeEntries, []);
            } else {
                for (const [key, value] of mergeEntries) {
                    this.pendingRemove.delete(key);
                    this.pendingSet.set(key, value);
                }
            }
        }
        if (activeOfflinePending) {
            this.applyOfflinePending(activeOfflinePending);
        }
        if (preservePending) {
            this.reapplyPreservedPending(preservedSet!, preservedRemove!);
        }
        this.lastSyncPromise = this.pluginManager.syncFromConfig();
    }

    private applyOfflinePending(offlinePending: OfflinePendingRecord): void {
        const prevSuppress = this.suppressAutoFlush;
        this.suppressAutoFlush = true;
        try {
            for (const fullKey of offlinePending.remove) {
                if (!isSyncableConfigKey(fullKey)) continue;
                const [group, key] = splitConfigKey(fullKey);
                if (this.configManager.getConfiguration(group, key) !== undefined) {
                    this.configManager.unsetConfiguration(group, key);
                } else {
                    this.applyLocalWriteToSyncState(fullKey, null);
                }
            }
            for (const [fullKey, value] of Object.entries(offlinePending.set)) {
                if (!isSyncableConfigKey(fullKey) || typeof value !== "string") continue;
                const [group, key] = splitConfigKey(fullKey);
                if (this.configManager.getConfiguration(group, key) !== value) {
                    this.configManager.setConfiguration(group, key, value);
                } else {
                    this.applyLocalWriteToSyncState(fullKey, value);
                }
            }
        } finally {
            this.suppressAutoFlush = prevSuppress;
        }
        this.flush();
    }

    private reapplyPreservedPending(
        preservedSet: Map<string, string>,
        preservedRemove: Set<string>,
    ): void {
        const prevSuppress = this.suppressAutoFlush;
        this.suppressAutoFlush = true;
        try {
            for (const fullKey of preservedRemove) {
                if (!isSyncableConfigKey(fullKey)) continue;
                const [group, key] = splitConfigKey(fullKey);
                this.configManager.unsetConfiguration(group, key);
            }
            for (const [fullKey, value] of preservedSet) {
                if (!isSyncableConfigKey(fullKey) || !isSyncableConfigValue(value)) continue;
                const [group, key] = splitConfigKey(fullKey);
                this.configManager.setConfiguration(group, key, value);
            }
        } finally {
            this.suppressAutoFlush = prevSuppress;
        }
        this.flush();
    }

    private applyLocalWriteToSyncState(key: string, value: string | null): boolean {
        if (!isSyncableConfigKey(key)) return false;

        if (value === null) {
            if (this.localOnlyKeys.delete(key)) {
                this.writeLocalOnlyKeys(this.localOnlyKeys);
            }
            this.pendingSet.delete(key);
            if (this.deleteSyncedEntry(key)) {
                this.pendingRemove.add(key);
                return true;
            }
            return false;
        }

        if (!this.canFitInSyncedEntries(key, value)) {
            if (!this.localOnlyKeys.has(key)) {
                this.localOnlyKeys.add(key);
                this.writeLocalOnlyKeys(this.localOnlyKeys);
            }
            this.pendingSet.delete(key);
            return false;
        }
        if (this.localOnlyKeys.delete(key)) {
            this.writeLocalOnlyKeys(this.localOnlyKeys);
        }
        if (!this.pendingSet.has(key) && this.syncedEntries.get(key) === value) {
            this.pendingRemove.delete(key);
            return false;
        }
        this.setSyncedEntry(key, value);
        this.pendingRemove.delete(key);
        this.pendingSet.set(key, value);
        return true;
    }

    private handleLocalWrite(event: ConfigWriteEvent): void {
        if (!this.sessionActive) {
            this.recordOfflinePendingWrite(event);
            return;
        }
        if (!this.applyLocalWriteToSyncState(event.key, event.value)) return;
        if (this.suppressAutoFlush || this.reconnecting || !this.transport.isConnected()) return;
        this.scheduleFlush();
    }

    private scheduleFlush(): void {
        this.clearFlushTimer();
        if (this.debounceMs <= 0) {
            this.flush();
            return;
        }
        const timer = setTimeout(() => {
            this.flushTimer = null;
            this.flush();
        }, this.debounceMs);
        if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") {
            timer.unref();
        }
        this.flushTimer = timer;
    }

    private clearFlushTimer(): void {
        if (this.flushTimer !== null) {
            clearTimeout(this.flushTimer);
            this.flushTimer = null;
        }
    }

    private persistPendingToOffline(): void {
        if (!this.activeAccount) return;
        if (this.pendingSet.size === 0 && this.pendingRemove.size === 0) return;

        const existing = this.readOfflinePending();
        const record: OfflinePendingRecord =
            existing && existing.owner === this.activeAccount
                ? existing
                : {
                      owner: this.activeAccount,
                      set: Object.create(null) as Record<string, string>,
                      remove: [],
                  };

        for (const key of this.pendingRemove) {
            if (!isSyncableConfigKey(key)) continue;
            delete record.set[key];
            if (!record.remove.includes(key)) {
                record.remove.push(key);
            }
        }
        for (const [key, value] of this.pendingSet) {
            if (!isSyncableConfigKey(key) || !isSyncableConfigValue(value)) continue;
            const removeIdx = record.remove.indexOf(key);
            if (removeIdx !== -1) {
                record.remove.splice(removeIdx, 1);
            }
            record.set[key] = value;
        }
        this.writeOfflinePending(record);
    }

    private endSession(): void {
        this.clearFlushTimer();
        this.persistPendingToOffline();
        this.pendingSet.clear();
        this.pendingRemove.clear();
        for (const key of this.syncedEntries.keys()) this.lastAccountKeys.add(key);
        this.clearSyncedEntries();
        this.localOnlyKeys.clear();
        this.sessionActive = false;
        this.reconnecting = false;
        this.activeAccount = null;
    }
}
