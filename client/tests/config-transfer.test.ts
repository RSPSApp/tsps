import { strict as assert } from "node:assert";

import { ConfigChanged } from "@runelite/api/events";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import type { ConfigStorage } from "@runelite/client/config/ConfigStorage";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import {
    MAX_TRANSFER_BYTES,
    MAX_TRANSFER_ENTRIES,
    MAX_TRANSFER_VALUE_LENGTH,
    SETTINGS_TRANSFER_FORMAT,
    SETTINGS_TRANSFER_VERSION,
    exportSettings,
    importSettings,
    parseSettings,
    serializeSettings,
} from "@runelite/client/config/ConfigTransfer";
import { EventBus } from "@runelite/client/eventbus/EventBus";

class MemoryStorage implements ConfigStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null {
        return this.values.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.values.set(key, value);
    }
    removeItem(key: string): void {
        this.values.delete(key);
    }
    key(index: number): string | null {
        return [...this.values.keys()][index] ?? null;
    }
    get length(): number {
        return this.values.size;
    }
}

const TransferConfig = ConfigGroup("transfer", {
    enabled: ConfigItem({ name: "Enabled", default: true }),
    size: ConfigItem({ name: "Size", default: 1 }),
    label: ConfigItem({ name: "Label", default: "" }),
});

const SecretConfig = ConfigGroup("secretplugin", {
    token: ConfigItem({ name: "Token", default: "", secret: true }),
});

function manager(initial: Record<string, string> = {}) {
    const storage = new MemoryStorage();
    for (const [key, value] of Object.entries(initial)) storage.setItem(key, value);
    const bus = new EventBus();
    const config = new ConfigManager(bus, storage);
    config.getConfig(TransferConfig);
    config.getConfig(SecretConfig);
    return { storage, bus, config };
}

// A full round-trip keeps ordinary values, keeps dotted key names, and excludes local-only data.
{
    const source = manager({
        "rl.config.transfer.enabled": "false",
        "rl.config.transfer.size": "55",
        "rl.config.transfer.label": "a.b",
        "rl.config.group.key.with.dot": "value",
        "rl.config.runelite.xpglobesplugin": "true",
        "rl.config.migrated.xpglobes": "true",
        "rl.config.secretplugin.token": "private",
    });
    const file = exportSettings(source.config, new Date("2026-12-01T12:00:00Z"));
    assert.equal(file.format, SETTINGS_TRANSFER_FORMAT);
    assert.equal(file.version, SETTINGS_TRANSFER_VERSION);
    assert.equal(file.exportedAt, "2026-12-01T12:00:00.000Z");
    assert.deepEqual(file.entries, [
        { group: "group", key: "key.with.dot", value: "value" },
        { group: "runelite", key: "xpglobesplugin", value: "true" },
        { group: "transfer", key: "enabled", value: "false" },
        { group: "transfer", key: "label", value: "a.b" },
        { group: "transfer", key: "size", value: "55" },
    ], "migrated flags and secret items are not exported");

    const target = manager({ "rl.config.transfer.size": "1", "rl.config.local.keep": "yes" });
    const changes: string[] = [];
    target.bus.subscribe(ConfigChanged, (event) => changes.push(`${event.getGroup()}.${event.getKey()}`));
    const result = importSettings(target.config, serializeSettings(file));
    assert.deepEqual(result, { applied: 5, skipped: 0 });
    assert.equal(target.config.getConfiguration("transfer", "enabled"), "false");
    assert.equal(target.config.getConfiguration("transfer", "size"), "55");
    assert.equal(target.config.getConfiguration("transfer", "label"), "a.b");
    assert.equal(target.config.getConfiguration("group", "key.with.dot"), "value");
    assert.equal(target.config.getConfiguration("runelite", "xpglobesplugin"), "true");
    assert.equal(target.config.getConfiguration("local", "keep"), "yes", "the import merges over local settings");
    assert.equal(target.config.getConfiguration("migrated", "xpglobes"), undefined);
    assert.equal(target.config.getConfiguration("secretplugin", "token"), undefined);
    assert.ok(changes.includes("transfer.size"), "imported values post ConfigChanged");
}

// A crafted file cannot bring back local-only or secret entries.
{
    const target = manager();
    const text = serializeSettings({
        format: SETTINGS_TRANSFER_FORMAT,
        version: SETTINGS_TRANSFER_VERSION,
        exportedAt: "",
        entries: [
            { group: "migrated", key: "x", value: "true" },
            { group: "secretplugin", key: "token", value: "private" },
            { group: "transfer", key: "label", value: "kept" },
            { group: "unknown", key: "value", value: "forward-compatible" },
        ],
    });
    const result = importSettings(target.config, text);
    assert.deepEqual(result, { applied: 2, skipped: 2 });
    assert.equal(target.config.getConfiguration("migrated", "x"), undefined);
    assert.equal(target.config.getConfiguration("secretplugin", "token"), undefined);
    assert.equal(target.config.getConfiguration("transfer", "label"), "kept");
    assert.equal(target.config.getConfiguration("unknown", "value"), "forward-compatible");
}

// An empty export is valid and imports nothing.
{
    const empty = manager();
    const file = exportSettings(empty.config);
    assert.deepEqual(file.entries, []);
    const target = manager({ "rl.config.transfer.label": "keep" });
    assert.deepEqual(importSettings(target.config, serializeSettings(file)), { applied: 0, skipped: 0 });
    assert.equal(target.config.getConfiguration("transfer", "label"), "keep");
}

// Malformed and oversized files are refused before anything is written.
{
    assert.throws(() => parseSettings(""), /empty/);
    assert.throws(() => parseSettings("not json"), /valid JSON/);
    assert.throws(() => parseSettings(JSON.stringify({ format: "other", version: 1, entries: [] })), /not a TSPS/);
    assert.throws(() => parseSettings(JSON.stringify({ format: SETTINGS_TRANSFER_FORMAT, version: 99, entries: [] })), /version/);
    assert.throws(() => parseSettings(JSON.stringify({ format: SETTINGS_TRANSFER_FORMAT, version: 1 })), /entries list/);
    assert.throws(() => parseSettings(JSON.stringify({
        format: SETTINGS_TRANSFER_FORMAT, version: 1, entries: [{ group: "a", key: "b" }],
    })), /invalid entry/);
    assert.throws(() => parseSettings(JSON.stringify({
        format: SETTINGS_TRANSFER_FORMAT, version: 1, entries: [{ group: "a.b", key: "c", value: "d" }],
    })), /invalid entry/);
    assert.throws(() => parseSettings(JSON.stringify({
        format: SETTINGS_TRANSFER_FORMAT, version: 1,
        entries: [{ group: "a", key: "b", value: "x".repeat(MAX_TRANSFER_VALUE_LENGTH + 1) }],
    })), /invalid entry/);
    assert.throws(() => parseSettings(JSON.stringify({
        format: SETTINGS_TRANSFER_FORMAT, version: 1,
        entries: Array.from({ length: MAX_TRANSFER_ENTRIES + 1 }, () => ({ group: "a", key: "b", value: "c" })),
    })), /too many entries/);
    assert.throws(() => parseSettings("x".repeat(MAX_TRANSFER_BYTES + 1)), /too large/);
}

console.info("Client settings transfer round-trips, merges, filters and validates");
