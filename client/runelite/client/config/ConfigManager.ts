import { AccountHashChanged, ConfigChanged, RuneScapeProfileChanged, WorldChanged } from "../../api/events";
import type { Client } from "../../api/Client";
import type { EventBus } from "../eventbus/EventBus";
import {
    type ConfigGroupDescriptor,
    type ConfigItemDef,
    type ConfigOf,
    isConfigGroupDescriptor,
} from "./ConfigItem";
import { type ConfigStorage, defaultConfigStorage } from "./ConfigStorage";
import { CONFIG_PREFIX, ConfigProfiles, storedProfilePrefix } from "./ConfigProfiles";
import { FontType } from "./FontType";
import { Keybind, keybindLike } from "./Keybind";
import { Notification } from "./Notification";
import type { RuneScapeProfile } from "./RuneScapeProfile";
import { createProfile, findProfile, readProfile, RSPROFILE_DISPLAY_NAME, RSPROFILE_GROUP, RSPROFILE_TYPE } from "./RuneScapeProfiles";
import { RuneScapeProfileType } from "./RuneScapeProfileType";

export { CONFIG_PREFIX };
export const HUB_STATE_GROUP = "pluginHub";
/** Settings per character. They are the same in every config profile. */
const RSPROFILE_PREFIX = "rl.rsprofile.";

type ConfigValue = string | number | boolean;
/** What to read a value as, for Java's `Integer.class`: `Number`, `Boolean`, `String`, or an enum. */
export type ConfigType<T> = ((value: any) => T) | { readonly [name: string]: T };

function readAs<T>(raw: string | undefined, type: ConfigType<T>): T | undefined {
    if (!raw) return undefined;
    if (type === (Boolean as unknown)) return (raw.toLowerCase() === "true") as T;
    if (typeof type !== "function") {
        // By value, as it was written, or by name. A number enum also has its names by number.
        const names = Object.keys(type).filter((name) => !/^-?\d/.test(name));
        const name = names.find((at) => String(type[at]) === raw) ?? names.find((at) => at === raw);
        return name === undefined ? undefined : type[name];
    }
    const value = type(raw);
    return Number.isNaN(value) ? undefined : value;
}

/** "group.rsprofile.<8 characters>.key" */
const PROFILE_KEY = /^([^.]+)\.(rsprofile\.[^.]+)\.(.+)$/s;

// A new hub choice always wins, including an explicit removal.
export function readHubState(storage: ConfigStorage, key: string, prefix = storedProfilePrefix(storage)): string | undefined {
    const saved = storage.getItem(prefix + HUB_STATE_GROUP + "." + key) ?? storage.getItem(prefix + "runelite." + key);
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
    if (item.default instanceof Notification) return Notification.parse(raw, item.default);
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
 * under the active profile prefix, are serialised to strings, and changes post
 * `ConfigChanged`.
 */
export class ConfigManager {
    readonly profiles: ConfigProfiles;
    private readonly descriptors = new Map<string, ConfigGroupDescriptor>();
    private readonly accessors = new Map<ConfigGroupDescriptor, ConfigOf<ConfigGroupDescriptor>>();
    private readonly listeners = new Set<(event: ConfigChanged) => void>();
    private readonly storageEventHandler?: (event: StorageEvent) => void;
    /** Changes another tab made (localStorage `storage` events), which RuneLite's one-client config never sees. */
    private readonly fromOtherTabs = new WeakSet<ConfigChanged>();
    private rsProfileKey: string | null = null;
    /** Who is logged in, for settings per character. */
    client?: Pick<Client, "getAccountHash" | "getLocalPlayer" | "getWorldType">;
    static readonly RSPROFILE_GROUP = RSPROFILE_GROUP;
    static readonly RSPROFILE_DISPLAY_NAME = RSPROFILE_DISPLAY_NAME;
    static readonly RSPROFILE_TYPE = RSPROFILE_TYPE;

    constructor(
        private readonly events?: EventBus,
        private readonly storage: ConfigStorage = defaultConfigStorage(),
    ) {
        this.profiles = new ConfigProfiles(storage);
        // Before any plugin hears of it.
        for (const event of [AccountHashChanged, WorldChanged]) events?.subscribe(event, () => this.updateRSProfile());
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            this.storageEventHandler = (event) => {
                const values = [event.oldValue ?? undefined, event.newValue ?? undefined] as const;
                let changed: ConfigChanged;
                if (event.key?.startsWith(this.profiles.prefix)) {
                    const [group, ...rest] = event.key.slice(this.profiles.prefix.length).split(".");
                    changed = new ConfigChanged(group, rest.join("."), ...values);
                } else if (event.key?.startsWith(RSPROFILE_PREFIX)) {
                    const match = PROFILE_KEY.exec(event.key.slice(RSPROFILE_PREFIX.length));
                    // Another character's are no news to plugins.
                    if (!match || match[2] !== this.rsProfileKey) return;
                    changed = new ConfigChanged(match[1], match[3], ...values, match[2]);
                } else return;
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

    /** The active config profile. Its id is text here. */
    getProfile(): { getId(): string; getName(): string } {
        const { active, list } = this.profiles;
        return { getId: () => active, getName: () => list.find((profile) => profile.id === active)?.name ?? "" };
    }

    switchProfile(id: string): void {
        const before = this.profiles.settings(this.profiles.active);
        const after = this.profiles.settings(id);
        this.profiles.select(id);
        for (const key of new Set([...before.keys(), ...after.keys()])) {
            if (before.get(key) === after.get(key)) continue;
            const dot = key.indexOf(".");
            this.emit(new ConfigChanged(key.slice(0, dot), key.slice(dot + 1), before.get(key), after.get(key)));
        }
    }

    getHubState(key: string): string | undefined {
        return readHubState(this.storage, key, this.profiles.prefix);
    }

    /** Where a setting is stored: a character's own, or the active config profile's. */
    private storageKey(group: string, profile: string | null | undefined, key: string): string {
        return profile ? `${RSPROFILE_PREFIX}${group}.${profile}.${key}` : `${this.profiles.prefix}${group}.${key}`;
    }

    getConfiguration(group: string, key: string): string | undefined;
    getConfiguration(group: string, profile: string | null, key: string): string | undefined;
    getConfiguration<T>(group: string, key: string, type: ConfigType<T>): T | undefined;
    getConfiguration<T>(group: string, profile: string | null, key: string, type: ConfigType<T>): T | undefined;
    getConfiguration<T>(group: string, ...rest: unknown[]): string | T | undefined {
        // The type is last, and the only one that is no text. A profile can be null.
        const last = rest.at(-1);
        const type = rest.length > 1 && typeof last !== "string" ? (rest.pop() as ConfigType<T>) : undefined;
        const key = rest.pop() as string;
        const raw = this.storage.getItem(this.storageKey(group, rest[0] as string | null | undefined, key)) ?? undefined;
        return type ? readAs(raw, type) : raw;
    }

    setConfiguration(group: string, key: string, value: ConfigValue): void;
    setConfiguration(group: string, profile: string | null, key: string, value: ConfigValue): void;
    setConfiguration(group: string, ...rest: unknown[]): void {
        const value = rest.length > 1 ? rest.pop() : undefined;
        const key = rest.pop() as string, profile = rest[0] as string | null | undefined;
        const at = this.storageKey(group, profile, key);
        const previous = this.storage.getItem(at) ?? undefined;
        if (previous === undefined && value === undefined) return;
        const serialized = String(value);
        if (previous === serialized) return;
        this.storage.setItem(at, serialized);
        this.emit(new ConfigChanged(group, key, previous, serialized, profile));
    }

    /** The logged-in character, or the last one. Null before the first login. */
    getRSProfileKey(): string | null {
        return this.rsProfileKey;
    }

    /** Every character that has settings on this computer. */
    getRSProfiles(): RuneScapeProfile[] {
        const keys = new Set(this.storedKeys(`${RSPROFILE_PREFIX}${RSPROFILE_GROUP}.`).map((key) => PROFILE_KEY.exec(`${RSPROFILE_GROUP}.${key}`)?.[2]));
        return [...keys].filter((key) => key !== undefined).sort().map((key) => readProfile(this, key));
    }

    getRSProfileConfiguration(group: string, key: string): string | undefined;
    getRSProfileConfiguration<T>(group: string, key: string, type: ConfigType<T>): T | undefined;
    getRSProfileConfiguration<T>(group: string, key: string, type?: ConfigType<T>): string | T | undefined {
        const profile = this.rsProfileKey;
        if (profile === null) return undefined;
        return type ? this.getConfiguration(group, profile, key, type) : this.getConfiguration(group, profile, key);
    }

    /** Saves a setting for this character alone. Does nothing before the first login. */
    setRSProfileConfiguration(group: string, key: string, value: ConfigValue): void {
        const { client } = this;
        if (this.rsProfileKey === null) {
            const hash = client?.getAccountHash() ?? -1;
            if (!client || hash === -1) return;
            const type = RuneScapeProfileType.getCurrent(client), profiles = this.getRSProfiles();
            const profile = findProfile(profiles, hash, type) ?? createProfile(this, profiles, hash, type, client.getLocalPlayer()?.getName() ?? undefined);
            this.changeRSProfile(profile.getKey());
        }
        this.setConfiguration(group, this.rsProfileKey, key, value);
    }

    unsetRSProfileConfiguration(group: string, key: string): void {
        if (this.rsProfileKey !== null) this.unsetConfiguration(group, this.rsProfileKey, key);
    }

    /** The keys a character has in a group that start with `keyPrefix`, without the group. */
    getRSProfileConfigurationKeys(group: string, profile: string | null, keyPrefix: string): string[] {
        if (profile === null) return [];
        return this.storedKeys(`${RSPROFILE_PREFIX}${group}.${profile}.`).filter((key) => key.startsWith(keyPrefix));
    }

    private updateRSProfile(): void {
        const { client } = this;
        if (!client) return;
        const profile = findProfile(this.getRSProfiles(), client.getAccountHash(), RuneScapeProfileType.getCurrent(client));
        this.changeRSProfile(profile?.getKey() ?? null);
    }

    private changeRSProfile(key: string | null): void {
        const previous = this.rsProfileKey;
        if (key === previous) return;
        this.rsProfileKey = key;
        if (this.events?.hasSubscribers(RuneScapeProfileChanged)) this.events.post(new RuneScapeProfileChanged(previous, key));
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

    unsetConfiguration(group: string, key: string): void;
    unsetConfiguration(group: string, profile: string | null, key: string): void;
    unsetConfiguration(group: string, ...rest: (string | null)[]): void {
        const key = rest.pop() as string, profile = rest[0];
        const at = this.storageKey(group, profile, key);
        const previous = this.storage.getItem(at) ?? undefined;
        if (previous === undefined) return;
        this.storage.removeItem(at);
        this.emit(new ConfigChanged(group, key, previous, undefined, profile));
    }

    /** RuneLite's `getConfigurationKeys(prefix)`: every stored "group.key" starting with `prefix`. */
    getConfigurationKeys(prefix: string): string[] {
        return this.storedKeys(this.profiles.prefix).filter((key) => key.startsWith(prefix));
    }

    /** What is stored under a prefix, without that prefix. */
    private storedKeys(prefix: string): string[] {
        const keys: string[] = [];
        for (let i = 0; i < this.storage.length; i++) {
            const key = this.storage.key(i);
            if (key?.startsWith(prefix)) keys.push(key.slice(prefix.length));
        }
        return keys;
    }

    /** Legacy keys were JSON blobs; migration flags keep the shim one-shot. */
    isMigrated(name: string): boolean {
        return this.profiles.prefix !== CONFIG_PREFIX || this.storage.getItem(`${CONFIG_PREFIX}migrated.${name}`) === "true";
    }

    markMigrated(name: string): void {
        this.storage.setItem(`${CONFIG_PREFIX}migrated.${name}`, "true");
    }

    /** Raw storage access for the legacy migration shim. */
    readStorageItem(key: string): string | null {
        return this.storage.getItem(key);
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
    }

    private emit(event: ConfigChanged): void {
        for (const listener of this.listeners) listener(event);
        this.events?.post(event);
    }
}

export { isConfigGroupDescriptor };
