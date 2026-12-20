import { ConfigChanged } from "../../api/events";
import type { EventBus } from "../eventbus/EventBus";
import {
    type ConfigGroupDescriptor,
    type ConfigItemDef,
    type ConfigOf,
    isConfigGroupDescriptor,
} from "./ConfigItem";
import { type ConfigStorage, defaultConfigStorage } from "./ConfigStorage";
import { FontType } from "./FontType";
import { Keybind, keybindLike } from "./Keybind";

export const CONFIG_PREFIX = "rl.config.";
export const HUB_STATE_GROUP = "pluginHub";

export interface ConfigWriteEvent {
    readonly key: string;
    readonly value: string | null;
}

function keyPath(group: string, key: string): string {
    return `${CONFIG_PREFIX}${group}.${key}`;
}

// A new hub choice always wins, including an explicit removal.
export function readHubState(storage: ConfigStorage, key: string): string | undefined {
    const saved = storage.getItem(keyPath(HUB_STATE_GROUP, key)) ?? storage.getItem(keyPath("runelite", key));
    return saved === "true" || saved === "false" || saved === "removed" ? saved : undefined;
}

function itemKey(item: ConfigItemDef, property: string): string {
    return item.keyName ?? property;
}

export function serializeConfigValue(item: ConfigItemDef, value: unknown): string {
    if (value === undefined || value === null) return "";
    if (item.keybind) return String(value instanceof Keybind ? value : Keybind.parse(String(value)));
    if (item.fontType) {
        const fallback = item.default instanceof FontType ? item.default : FontType.REGULAR;
        return String(value instanceof FontType ? value : FontType.parse(String(value), fallback));
    }
    if (item.color) {
        // Unsigned: an alpha of 0x80 or more would turn negative with "| 0".
        const color = Math.max(0, Math.floor(Number(value))) >>> 0;
        const hasAlpha = item.alpha && (color & 0xff000000) !== 0;
        const hex = (color >>> 0).toString(16).padStart(8, "0");
        return hasAlpha ? `#${hex}` : `#${hex.slice(2)}`;
    }
    if (item.enum) {
        for (const [name, enumValue] of Object.entries(item.enum)) {
            if (enumValue === value) return name;
        }
        return String(value);
    }
    return String(value);
}

export function parseConfigValue(item: ConfigItemDef, raw: string | null | undefined): unknown {
    if (raw === null || raw === undefined) return item.default;
    // A text setting saved empty stays empty (a cleared list), as in RuneLite.
    if (raw === "") return typeof item.default === "string" && !item.enum && !item.keybind ? "" : item.default;
    if (item.keybind) {
        return keybindLike(item.default, Keybind.parse(raw, item.default instanceof Keybind ? item.default : Keybind.NOT_SET));
    }
    if (item.fontType) return FontType.parse(raw, item.default instanceof FontType ? item.default : FontType.REGULAR);
    if (item.color) {
        if (raw.startsWith("#")) {
            const hex = raw.slice(1);
            return parseInt(hex, 16) >>> 0;
        }
        const numeric = Number(raw);
        return Number.isFinite(numeric) ? numeric >>> 0 : item.default;
    }
    if (item.enum) {
        if (Object.prototype.hasOwnProperty.call(item.enum, raw)) {
            return item.enum[raw];
        }
        const numeric = Number(raw);
        return Number.isFinite(numeric) ? numeric : raw;
    }
    switch (typeof item.default) {
        case "boolean":
            return raw === "true";
        case "number": {
            const numeric = Number(raw);
            return Number.isFinite(numeric) ? numeric : item.default;
        }
        default:
            return raw;
    }
}

/**
 * RuneLite-shaped configuration: values live in localStorage one key per item
 * under `rl.config.<group>.<key>`, are serialised to strings, and changes post
 * `ConfigChanged`.
 */
export class ConfigManager {
    private readonly descriptors = new Map<string, ConfigGroupDescriptor>();
    private readonly accessors = new Map<ConfigGroupDescriptor, ConfigOf<ConfigGroupDescriptor>>();
    private readonly listeners = new Set<(event: ConfigChanged) => void>();
    private readonly writeListeners = new Set<(event: ConfigWriteEvent) => void>();
    private suppressWriteNotifications = 0;
    private readonly storageEventHandler?: (event: StorageEvent) => void;
    /** Changes another tab made (localStorage `storage` events), which RuneLite's one-client config never sees. */
    private readonly fromOtherTabs = new WeakSet<ConfigChanged>();

    constructor(
        private readonly events?: EventBus,
        private readonly storage: ConfigStorage = defaultConfigStorage(),
    ) {
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            this.storageEventHandler = (event) => {
                if (!event.key || !event.key.startsWith(CONFIG_PREFIX)) return;
                const [group, ...rest] = event.key.slice(CONFIG_PREFIX.length).split(".");
                const changed = new ConfigChanged(group, rest.join("."), event.oldValue ?? undefined, event.newValue ?? undefined);
                this.fromOtherTabs.add(changed);
                this.emit(changed);
            };
            window.addEventListener("storage", this.storageEventHandler);
        }
    }

    /** Whether another browser tab made this change. */
    isFromOtherTab(event: ConfigChanged): boolean {
        return this.fromOtherTabs.has(event);
    }

    registerConfig(descriptor: ConfigGroupDescriptor): void {
        this.descriptors.set(descriptor.group, descriptor);
    }

    getConfigDescriptor(group: string): ConfigGroupDescriptor | undefined {
        return this.descriptors.get(group);
    }

    getConfigDescriptors(): ConfigGroupDescriptor[] {
        return [...this.descriptors.values()];
    }

    /** `getConfig(GroupDescriptor)` mirrors RuneLite's `getConfig(Class)`. */
    getConfig<D extends ConfigGroupDescriptor>(descriptor: D): ConfigOf<D> {
        this.registerConfig(descriptor);
        const cached = this.accessors.get(descriptor);
        if (cached) return cached as ConfigOf<D>;
        const accessor: Record<string, () => unknown> = {};
        for (const [property, item] of Object.entries(descriptor.items)) {
            accessor[property] = () =>
                parseConfigValue(item, this.getConfiguration(descriptor.group, itemKey(item, property)));
        }
        const config = accessor as ConfigOf<D>;
        this.accessors.set(descriptor, config as ConfigOf<ConfigGroupDescriptor>);
        return config;
    }

    getHubState(key: string): string | undefined {
        return readHubState(this.storage, key);
    }

    getConfiguration(group: string, key: string): string | undefined {
        const raw = this.storage.getItem(keyPath(group, key));
        return raw === null ? undefined : raw;
    }

    setConfiguration(group: string, key: string, value: string | number | boolean): void {
        const previous = this.getConfiguration(group, key);
        if (previous === undefined && value === undefined) return;
        const serialized = String(value);
        if (previous === serialized) return;
        const fullKey = keyPath(group, key);
        this.storage.setItem(fullKey, serialized);
        this.notifyWrite(fullKey, serialized);
        this.emit(new ConfigChanged(group, key, previous, serialized));
    }

    /** Writes a typed config value through the descriptor's serialisation. */
    setConfigValue(descriptor: ConfigGroupDescriptor, property: string, value: unknown): void {
        const item = descriptor.items[property];
        if (!item) return;
        this.setConfiguration(
            descriptor.group,
            item.keyName ?? property,
            serializeConfigValue(item, value),
        );
    }

    /**
     * RuneLite's `setDefaultConfiguration(config, override)`: with `override`, every item of the
     * group goes back to its default (the stored values are removed); without it, nothing
     * changes, as values never stored already read as their defaults.
     */
    setDefaultConfiguration(descriptor: ConfigGroupDescriptor, override: boolean): void {
        if (!override) return;
        for (const [property, item] of Object.entries(descriptor.items)) {
            this.unsetConfiguration(descriptor.group, itemKey(item, property));
        }
    }

    unsetConfiguration(group: string, key: string): void {
        const previous = this.getConfiguration(group, key);
        if (previous === undefined) return;
        const fullKey = keyPath(group, key);
        this.storage.removeItem(fullKey);
        this.notifyWrite(fullKey, null);
        this.emit(new ConfigChanged(group, key, previous, undefined));
    }

    /** RuneLite's `getConfigurationKeys(prefix)`: every stored "group.key" starting with `prefix`. */
    getConfigurationKeys(prefix: string): string[] {
        const keys: string[] = [];
        for (let i = 0; i < this.storage.length; i++) {
            const key = this.storage.key(i);
            if (key?.startsWith(CONFIG_PREFIX + prefix)) keys.push(key.slice(CONFIG_PREFIX.length));
        }
        return keys;
    }

    /** Legacy keys were JSON blobs; migration flags keep the shim one-shot. */
    isMigrated(name: string): boolean {
        return this.storage.getItem(`${CONFIG_PREFIX}migrated.${name}`) === "true";
    }

    markMigrated(name: string): void {
        this.storage.setItem(`${CONFIG_PREFIX}migrated.${name}`, "true");
    }

    /** Local-only metadata stored under `rl.config.migrated.<name>` (never synced to the server). */
    getMigratedEntry(name: string): string | null {
        return this.storage.getItem(`${CONFIG_PREFIX}migrated.${name}`);
    }

    setMigratedEntry(name: string, value: string | null): void {
        const key = `${CONFIG_PREFIX}migrated.${name}`;
        if (value === null) {
            this.storage.removeItem(key);
        } else {
            this.storage.setItem(key, value);
        }
    }

    removeMigratedEntry(name: string): void {
        this.storage.removeItem(`${CONFIG_PREFIX}migrated.${name}`);
    }

    /** Raw storage access for the legacy migration shim. */
    readStorageItem(key: string): string | null {
        return this.storage.getItem(key);
    }

    /** Returns all raw storage entries whose keys start with `prefix`. */
    getRawEntries(prefix: string = CONFIG_PREFIX): Record<string, string> {
        const entries = Object.create(null) as Record<string, string>;
        for (let i = 0; i < this.storage.length; i++) {
            const key = this.storage.key(i);
            if (!key || !key.startsWith(prefix)) continue;
            const value = this.storage.getItem(key);
            if (value !== null) entries[key] = value;
        }
        return entries;
    }

    /**
     * Subscribes to local configuration writes (set/unset) with full `rl.config.*` keys.
     * Remote snapshot applications suppress these notifications so remote writes never echo.
     */
    onWrite(listener: (event: ConfigWriteEvent) => void): () => void {
        this.writeListeners.add(listener);
        return () => this.writeListeners.delete(listener);
    }

    /** Executes `fn` while suppressing `onWrite` notifications. */
    runWithoutWriteNotifications<T>(fn: () => T): T {
        this.suppressWriteNotifications++;
        try {
            return fn();
        } finally {
            this.suppressWriteNotifications--;
        }
    }

    /**
     * Applies a remote account config snapshot into storage without triggering `onWrite`,
     * then emits `ConfigChanged` for every key whose value actually changed.
     */
    applyRemoteSnapshot(
        entries: Record<string, string>,
        keysToRemove: Iterable<string> = [],
    ): ConfigChanged[] {
        const changes = this.runWithoutWriteNotifications(() => {
            const collected: ConfigChanged[] = [];
            const migratedPrefix = `${CONFIG_PREFIX}migrated.`;

            for (const fullKey of keysToRemove) {
                if (!fullKey.startsWith(CONFIG_PREFIX) || fullKey.startsWith(migratedPrefix)) continue;
                if (Object.prototype.hasOwnProperty.call(entries, fullKey)) continue;
                const previous = this.storage.getItem(fullKey);
                if (previous === null) continue;
                this.storage.removeItem(fullKey);
                const [group, ...rest] = fullKey.slice(CONFIG_PREFIX.length).split(".");
                collected.push(new ConfigChanged(group, rest.join("."), previous, undefined));
            }

            for (const [fullKey, value] of Object.entries(entries)) {
                if (!fullKey.startsWith(CONFIG_PREFIX) || fullKey.startsWith(migratedPrefix)) continue;
                const previous = this.storage.getItem(fullKey);
                if (previous === value) continue;
                this.storage.setItem(fullKey, value);
                const [group, ...rest] = fullKey.slice(CONFIG_PREFIX.length).split(".");
                collected.push(new ConfigChanged(group, rest.join("."), previous ?? undefined, value));
            }

            return collected;
        });

        for (const event of changes) {
            this.emit(event);
        }
        return changes;
    }

    /** Used by the plugin manager for its own keys. */
    addListener(listener: (event: ConfigChanged) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    destroy(): void {
        if (this.storageEventHandler && typeof window !== "undefined") {
            window.removeEventListener("storage", this.storageEventHandler);
        }
        this.listeners.clear();
        this.writeListeners.clear();
    }

    private notifyWrite(key: string, value: string | null): void {
        if (this.suppressWriteNotifications > 0) return;
        for (const listener of this.writeListeners) listener({ key, value });
    }

    private emit(event: ConfigChanged): void {
        for (const listener of this.listeners) listener(event);
        this.events?.post(event);
    }
}

export { isConfigGroupDescriptor };
