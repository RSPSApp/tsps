import { strict as assert } from "node:assert";

import { ConfigChanged, PluginChanged } from "@runelite/api/events";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import type { ConfigStorage } from "@runelite/client/config/ConfigStorage";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import {
    ACCOUNT_SYNC_LOCAL_ONLY_KEY,
    ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX,
    ACCOUNT_SYNC_OFFLINE_PENDING_KEY,
    ACCOUNT_SYNC_OWNER_KEY,
    AccountConfigSync,
    CLIENT_CONFIG_MAX_DELTA_OPS,
    CLIENT_CONFIG_MAX_ENTRIES,
    CLIENT_CONFIG_MAX_JSON_BYTES,
    CLIENT_CONFIG_MAX_VALUE_LENGTH,
    isSyncableConfigKey,
    isSyncableConfigValue,
    type AccountConfigTransport,
} from "@runelite/client/config/AccountConfigSync";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin, type PluginClass } from "@runelite/client/plugins/Plugin";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { ClientPacketId } from "../common/packets/ClientPacketId";
import { ServerPacketId } from "../common/packets/ServerPacketId";
import { encodeClientMessage } from "../network/packet/ClientBinaryEncoder";
import { decodeBatchedServerPackets, decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import type {
    ClientConfigDelta,
    ClientConfigSnapshot,
} from "../network/serverConnection/domain/clientConfigSync";

class OriginStorage implements ConfigStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null {
        return this.values.has(key) ? (this.values.get(key) as string) : null;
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
    dump(): Record<string, string> {
        return Object.fromEntries([...this.values.entries()].sort(([a], [b]) => a.localeCompare(b)));
    }
}

const UTF8 = new TextEncoder();
const ENTRIES_WRAPPER_BYTES = UTF8.encode('{"entries":{}}').byteLength;

function testEntryJsonBytes(key: string, value: string): number {
    return UTF8.encode(JSON.stringify(key)).byteLength + 1 + UTF8.encode(JSON.stringify(value)).byteLength;
}

function testComputeEntriesJsonBytes(entriesBytes: number, count: number): number {
    return ENTRIES_WRAPPER_BYTES + entriesBytes + (count > 1 ? count - 1 : 0);
}

class MockAccountServer {
    private readonly accounts = new Map<string, Record<string, string>>();

    getEntries(account: string): Record<string, string> {
        return { ...(this.accounts.get(account) ?? {}) };
    }

    applyDelta(account: string, delta: ClientConfigDelta): void {
        const current = Object.create(null) as Record<string, string>;
        let count = 0;
        let entriesBytes = 0;
        for (const [key, value] of Object.entries(this.accounts.get(account) ?? {})) {
            if (count >= CLIENT_CONFIG_MAX_ENTRIES) break;
            if (!isSyncableConfigKey(key) || !isSyncableConfigValue(value)) continue;
            const pairBytes = testEntryJsonBytes(key, value);
            if (testComputeEntriesJsonBytes(entriesBytes + pairBytes, count + 1) > CLIENT_CONFIG_MAX_JSON_BYTES) {
                continue;
            }
            current[key] = value;
            count++;
            entriesBytes += pairBytes;
        }

        let ops = 0;
        for (const key of delta.remove ?? []) {
            if (ops >= CLIENT_CONFIG_MAX_DELTA_OPS) break;
            ops++;
            if (!isSyncableConfigKey(key)) continue;
            if (Object.prototype.hasOwnProperty.call(current, key)) {
                entriesBytes -= testEntryJsonBytes(key, current[key]);
                delete current[key];
                count--;
            }
        }
        for (const [key, value] of Object.entries(delta.set ?? {})) {
            if (ops >= CLIENT_CONFIG_MAX_DELTA_OPS) break;
            ops++;
            if (!isSyncableConfigKey(key) || !isSyncableConfigValue(value)) continue;
            const existed = Object.prototype.hasOwnProperty.call(current, key);
            if (existed && current[key] === value) continue;
            if (!existed && count >= CLIENT_CONFIG_MAX_ENTRIES) continue;
            const newPairBytes = testEntryJsonBytes(key, value);
            const oldPairBytes = existed ? testEntryJsonBytes(key, current[key]) : 0;
            const nextCount = existed ? count : count + 1;
            const nextEntriesBytes = entriesBytes - oldPairBytes + newPairBytes;
            if (testComputeEntriesJsonBytes(nextEntriesBytes, nextCount) > CLIENT_CONFIG_MAX_JSON_BYTES) {
                continue;
            }
            current[key] = value;
            count = nextCount;
            entriesBytes = nextEntriesBytes;
        }
        this.accounts.set(account, current);
    }
}

class MockTransport implements AccountConfigTransport {
    private snapshotListeners = new Set<(snapshot: ClientConfigSnapshot) => void>();
    private beforeLogoutListeners = new Set<() => void>();
    private logoutListeners = new Set<(info: { success: boolean; reason?: string }) => void>();
    private disconnectListeners = new Set<(evt: { code: number; reason: string; willReconnect: boolean }) => void>();
    private reconnectFailedListeners = new Set<() => void>();
    private connected = false;
    private currentAccount: string | null = null;
    readonly sentDeltas: ClientConfigDelta[] = [];

    constructor(private readonly server: MockAccountServer) {}

    subscribeSnapshot(listener: (snapshot: ClientConfigSnapshot) => void): () => void {
        this.snapshotListeners.add(listener);
        return () => this.snapshotListeners.delete(listener);
    }

    subscribeBeforeLogout(listener: () => void): () => void {
        this.beforeLogoutListeners.add(listener);
        return () => this.beforeLogoutListeners.delete(listener);
    }

    subscribeLogout(listener: (info: { success: boolean; reason?: string }) => void): () => void {
        this.logoutListeners.add(listener);
        return () => this.logoutListeners.delete(listener);
    }

    subscribeDisconnect(listener: (evt: { code: number; reason: string; willReconnect: boolean }) => void): () => void {
        this.disconnectListeners.add(listener);
        return () => this.disconnectListeners.delete(listener);
    }

    subscribeReconnectFailed(listener: () => void): () => void {
        this.reconnectFailedListeners.add(listener);
        return () => this.reconnectFailedListeners.delete(listener);
    }

    isConnected(): boolean {
        return this.connected;
    }

    sendDelta(delta: ClientConfigDelta): void {
        this.sentDeltas.push(delta);
        if (this.currentAccount) {
            this.server.applyDelta(this.currentAccount, delta);
        }
    }

    login(account: string): void {
        const normalized = account.trim().toLowerCase();
        this.currentAccount = normalized;
        this.connected = true;
        const snapshot: ClientConfigSnapshot = {
            account: normalized,
            entries: this.server.getEntries(normalized),
        };
        for (const listener of this.snapshotListeners) listener(snapshot);
    }

    disconnect(willReconnect: boolean): void {
        this.connected = false;
        if (!willReconnect) {
            this.currentAccount = null;
        }
        for (const listener of this.disconnectListeners) {
            listener({ code: 1006, reason: "drop", willReconnect });
        }
    }

    failReconnect(): void {
        this.connected = false;
        this.currentAccount = null;
        for (const listener of this.reconnectFailedListeners) listener();
    }

    logout(): void {
        for (const listener of this.beforeLogoutListeners) listener();
        for (const listener of this.logoutListeners) listener({ success: true });
        this.connected = false;
        this.currentAccount = null;
        for (const listener of this.disconnectListeners) {
            listener({ code: 1000, reason: "logout", willReconnect: false });
        }
    }
}

const XpGlobesConfig = ConfigGroup("xpglobes", {
    orbSize: ConfigItem({ name: "Orb size", keyName: "Orb size", default: 40 }),
});

function createOrigin(server: MockAccountServer, debounceMs = 15, sharedStorage?: OriginStorage) {
    const lifecycle: string[] = [];
    const configEvents: ConfigChanged[] = [];
    const pluginEvents: Array<{ name: string; enabled: boolean }> = [];

    class XpGlobesPlugin extends Plugin {
        static descriptor = {
            name: "XP Globes",
            configKey: "xpglobesplugin",
            enabledByDefault: false,
        };
        static config = XpGlobesConfig;
        protected async startUp(): Promise<void> {
            lifecycle.push("xpglobes:start");
        }
        protected async shutDown(): Promise<void> {
            lifecycle.push("xpglobes:stop");
        }
    }

    class HubDemoImpl extends Plugin {
        static descriptor = {
            name: "Hub Demo",
            configKey: "hubdemo",
            enabledByDefault: false,
        };
        protected async startUp(): Promise<void> {
            lifecycle.push("hubdemo:start");
        }
        protected async shutDown(): Promise<void> {
            lifecycle.push("hubdemo:stop");
        }
    }

    class HubDemoListing extends Plugin {
        static descriptor = HubDemoImpl.descriptor;
        static load = async (): Promise<PluginClass> => HubDemoImpl;
    }

    const storage = sharedStorage ?? new OriginStorage();
    const bus = new EventBus();
    const configManager = new ConfigManager(bus, storage);
    const pluginManager = new PluginManager(bus, configManager);
    const transport = new MockTransport(server);

    bus.subscribe(ConfigChanged, (e) => configEvents.push(e));
    bus.subscribe(PluginChanged, (e) => {
        const cls = pluginManager.getPluginClass(e.getPlugin());
        pluginEvents.push({ name: cls?.descriptor.name ?? "", enabled: e.isEnabled() });
    });

    pluginManager.loadCorePlugins([XpGlobesPlugin, HubDemoListing]);
    const sync = new AccountConfigSync(configManager, pluginManager, { debounceMs, transport });

    return {
        storage,
        bus,
        configManager,
        pluginManager,
        transport,
        sync,
        lifecycle,
        configEvents,
        pluginEvents,
        XpGlobesPlugin,
        HubDemoListing,
        destroy() {
            sync.destroy();
            configManager.destroy();
        },
    };
}

function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
    // 0. Binary client encoder & server decoder round-trip
    {
        const encoded = encodeClientMessage({
            type: "client_config_sync",
            payload: { set: { "rl.config.xpglobes.Orb size": "55" }, remove: ["rl.config.a.b"] },
        });
        assert.equal(encoded[0], ClientPacketId.CLIENT_CONFIG_SYNC);
        const bodyLen = (encoded[1] << 8) | encoded[2];
        assert.equal(bodyLen, encoded.length - 3);
        const body = JSON.parse(new TextDecoder().decode(encoded.subarray(3)));
        assert.deepEqual(body, { set: { "rl.config.xpglobes.Orb size": "55" }, remove: ["rl.config.a.b"] });

        const serverBody = new TextEncoder().encode(
            JSON.stringify({ account: "  Alice  ", entries: { "rl.config.xpglobes.Orb size": "55" } }),
        );
        const serverPacket = new Uint8Array(serverBody.length + 3);
        serverPacket[0] = ServerPacketId.CLIENT_CONFIG_SYNC;
        serverPacket[1] = serverBody.length >> 8;
        serverPacket[2] = serverBody.length & 0xff;
        serverPacket.set(serverBody, 3);

        const decoded = decodeServerPacket(serverPacket);
        assert.equal(decoded?.type, "client_config_sync");
        assert.equal(decoded?.payload.account, "alice");
        assert.deepEqual({ ...decoded?.payload.entries }, { "rl.config.xpglobes.Orb size": "55" });

        const batched = decodeBatchedServerPackets(serverPacket);
        assert.equal(batched.stalled, false);
        assert.equal(batched.messages.length, 1);
        assert.equal(batched.messages[0].type, "client_config_sync");

        // Malformed / invalid CLIENT_CONFIG_SYNC payloads return null (never empty-snapshot wipe)
        for (const badJson of ["{not-json", "[]", "null", '{"entries":[]}', '{"account":"a"}']) {
            const badBody = new TextEncoder().encode(badJson);
            const badPacket = new Uint8Array(badBody.length + 3);
            badPacket[0] = ServerPacketId.CLIENT_CONFIG_SYNC;
            badPacket[1] = badBody.length >> 8;
            badPacket[2] = badBody.length & 0xff;
            badPacket.set(badBody, 3);
            assert.equal(decodeServerPacket(badPacket), null, `expected null for ${badJson}`);
            const badBatch = decodeBatchedServerPackets(badPacket);
            assert.equal(badBatch.stalled, false);
            assert.equal(badBatch.messages.length, 0);
        }

        // Key validation requires <group>.<key> dot after rl.config.
        assert.equal(isSyncableConfigKey("rl.config.group.key"), true);
        assert.equal(isSyncableConfigKey("rl.config.nodot"), false);
        assert.equal(isSyncableConfigKey("rl.config..key"), false);
        assert.equal(isSyncableConfigKey("rl.config.group."), false);
        assert.equal(isSyncableConfigKey("rl.config.migrated.account_sync_owner"), false);
    }

    // 1 & 2. Cross-origin persistence (localhost:3000 -> 127.0.0.1:3000) without echo
    {
        const server = new MockAccountServer();
        const originA = createOrigin(server, 20);
        const originB = createOrigin(server, 20);

        // Origin A logs into fresh account "alice"
        originA.transport.login("alice");
        await originA.sync.whenSynced();
        assert.equal(originA.transport.sentDeltas.length, 0, "empty browser sends no seed delta");

        // Enable core plugin, install & enable hub plugin, change config setting
        await originA.pluginManager.setPluginEnabled(originA.XpGlobesPlugin, true);
        await originA.pluginManager.install(originA.HubDemoListing);
        await originA.pluginManager.setPluginEnabled(originA.HubDemoListing, true);
        originA.configManager.setConfiguration("xpglobes", "Orb size", "52");
        originA.configManager.setConfiguration("xpglobes", "Orb size", "55");
        assert.equal(originA.transport.sentDeltas.length, 0, "writes are debounced");

        await wait(45);
        assert.equal(originA.transport.sentDeltas.length, 1, "rapid edits coalesce into a single debounced delta");
        assert.deepEqual({ ...server.getEntries("alice") }, {
            "rl.config.pluginHub.hubdemo": "true",
            "rl.config.runelite.xpglobesplugin": "true",
            "rl.config.xpglobes.Orb size": "55",
        });

        // Origin B has only origin-local migration flag
        originB.storage.setItem("rl.config.migrated.xpglobes", "true");
        assert.equal(originB.pluginManager.isEnabled(originB.XpGlobesPlugin), false);
        assert.equal(originB.pluginManager.isEnabled(originB.HubDemoListing), false);

        originB.transport.login("alice");
        await originB.sync.whenSynced();
        await wait(40);

        assert.equal(originB.transport.sentDeltas.length, 0, "remote snapshot must never echo back to server");
        assert.equal(originB.storage.getItem("rl.config.migrated.xpglobes"), "true", "migration flag preserved");
        assert.equal(originB.configManager.getConfig(XpGlobesConfig).orbSize(), 55);
        assert.equal(originB.pluginManager.isEnabled(originB.XpGlobesPlugin), true);
        assert.equal(originB.pluginManager.getPlugin(originB.XpGlobesPlugin)!.isStarted(), true);
        assert.equal(originB.pluginManager.isInstalled(originB.HubDemoListing), true);
        assert.equal(originB.pluginManager.isEnabled(originB.HubDemoListing), true);
        assert.equal(originB.pluginManager.getPlugin(originB.HubDemoListing)!.isStarted(), true);
        assert.ok(
            originB.configEvents.some((e) => e.getGroup() === "xpglobes" && e.getKey() === "Orb size" && e.getNewValue() === "55"),
            "ConfigChanged posted for synced setting",
        );
        assert.deepEqual(originB.lifecycle, ["xpglobes:start", "hubdemo:start"]);

        // 5. Removal (unsetConfiguration) propagates and restores default on Origin B
        originA.configManager.unsetConfiguration("xpglobes", "Orb size");
        // Logout flushes immediately without waiting for debounce timer!
        originA.transport.logout();
        assert.equal(originA.transport.sentDeltas.length, 2, "logout flushes pending removal before closing");
        assert.deepEqual(originA.transport.sentDeltas[1], { remove: ["rl.config.xpglobes.Orb size"] });
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], undefined);

        // Origin B relogs and sees default orb size again
        originB.transport.logout();
        originB.transport.login("alice");
        await originB.sync.whenSynced();
        assert.equal(originB.configManager.getConfig(XpGlobesConfig).orbSize(), 40, "removed key restores default");
        assert.equal(originB.transport.sentDeltas.length, 0, "re-sync still produces zero echo");

        originA.destroy();
        originB.destroy();
    }

    // 3. First-login seeding from pre-existing localStorage (excluding rl.config.migrated.*)
    {
        const server = new MockAccountServer();
        const originA = createOrigin(server, 20);

        originA.storage.setItem("rl.config.xpglobes.Orb size", "62");
        originA.storage.setItem("rl.config.runelite.pinnedPlugins", "XP Globes");
        originA.storage.setItem("rl.config.migrated.xpglobes", "true");
        originA.storage.setItem("osrs.sidebar.state", '{"open":true}');

        originA.transport.login("newuser");
        await originA.sync.whenSynced();

        assert.equal(originA.transport.sentDeltas.length, 1, "seeds server once on first login to empty account");
        assert.deepEqual({ ...server.getEntries("newuser") }, {
            "rl.config.runelite.pinnedPlugins": "XP Globes",
            "rl.config.xpglobes.Orb size": "62",
        });
        assert.equal(server.getEntries("newuser")["rl.config.migrated.xpglobes"], undefined);
        assert.equal(server.getEntries("newuser")["osrs.sidebar.state"], undefined);

        originA.destroy();
    }

    // 4. Account switch on same origin (Account A -> logout -> Account B -> logout -> empty Account C)
    {
        const server = new MockAccountServer();
        server.applyDelta("accounta", {
            set: {
                "rl.config.runelite.xpglobesplugin": "true",
                "rl.config.xpglobes.Orb size": "64",
                "rl.config.runelite.pinnedPlugins": "XP Globes",
            },
        });
        server.applyDelta("accountb", {
            set: {
                "rl.config.xpglobes.Orb size": "48",
                "rl.config.notes.notes": "account B note",
            },
        });

        const origin = createOrigin(server, 20);
        origin.storage.setItem("rl.config.migrated.xpglobes", "true");

        origin.transport.login("accounta");
        await origin.sync.whenSynced();
        assert.equal(origin.pluginManager.isEnabled(origin.XpGlobesPlugin), true);
        assert.equal(origin.configManager.getConfig(XpGlobesConfig).orbSize(), 64);
        assert.equal(origin.configManager.getConfiguration("runelite", "pinnedPlugins"), "XP Globes");

        // Pre-existing/out-of-band local-only key in storage before account switch
        origin.storage.setItem("rl.config.custom.localOnly", "stale");

        // Account A also makes a live edit before logging out
        origin.configManager.setConfiguration("notes", "notes", "account A live note");
        origin.transport.logout();
        assert.equal(server.getEntries("accounta")["rl.config.notes.notes"], "account A live note");

        // Switch to Account B on same origin
        origin.transport.login("accountb");
        await origin.sync.whenSynced();
        await wait(35);

        assert.equal(origin.pluginManager.isEnabled(origin.XpGlobesPlugin), false, "Account A plugin stops on switch to Account B");
        assert.equal(origin.pluginManager.getPlugin(origin.XpGlobesPlugin)!.isStarted(), false);
        assert.equal(origin.configManager.getConfig(XpGlobesConfig).orbSize(), 48);
        assert.equal(origin.configManager.getConfiguration("runelite", "pinnedPlugins"), undefined, "Account A-only key removed");
        assert.equal(origin.configManager.getConfiguration("custom", "localOnly"), undefined, "pre-existing local-only key cleared on switch");
        assert.equal(origin.configManager.getConfiguration("notes", "notes"), "account B note");
        assert.equal(origin.storage.getItem("rl.config.migrated.xpglobes"), "true", "migration flag stays intact");
        assert.equal(origin.transport.sentDeltas.length, 1, "Account B login sends zero echo (only Account A's edit was sent)");

        // Switch to brand-new empty Account C on same origin: must clear Account B keys and NOT leak them into C
        origin.transport.logout();
        origin.transport.login("accountc");
        await origin.sync.whenSynced();
        await wait(35);

        assert.equal(origin.configManager.getConfig(XpGlobesConfig).orbSize(), 40, "Account B key cleared on switch to empty Account C");
        assert.equal(origin.configManager.getConfiguration("notes", "notes"), undefined);
        assert.deepEqual(server.getEntries("accountc"), {}, "Account B settings must never leak into empty Account C");

        origin.destroy();
    }

    // 5. Page-reload cross-account isolation (Account A -> reload -> fresh empty Account B)
    {
        const server = new MockAccountServer();
        const sharedStorage = new OriginStorage();
        const sessionA = createOrigin(server, 15, sharedStorage);

        sessionA.transport.login("accounta");
        await sessionA.sync.whenSynced();
        await sessionA.pluginManager.setPluginEnabled(sessionA.XpGlobesPlugin, true);
        sessionA.configManager.setConfiguration("friendNotes", "note_SomePlayer", "secret friend note");
        sessionA.transport.logout();
        assert.equal(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OWNER_KEY}`), "accounta");
        assert.equal(sharedStorage.getItem("rl.config.friendNotes.note_SomePlayer"), "secret friend note");
        sessionA.destroy();

        // Simulate full page reload with fresh ConfigManager/PluginManager/AccountConfigSync on same storage
        const sessionB = createOrigin(server, 15, sharedStorage);
        sessionB.transport.login("accountb");
        await sessionB.sync.whenSynced();
        await wait(35);

        assert.equal(sessionB.transport.sentDeltas.length, 0, "fresh Account B must upload ZERO deltas after reload");
        assert.deepEqual(server.getEntries("accountb"), {}, "Account A keys must never leak to Account B");
        assert.equal(sharedStorage.getItem("rl.config.friendNotes.note_SomePlayer"), null, "Account A friendNote wiped");
        assert.equal(sharedStorage.getItem("rl.config.runelite.xpglobesplugin"), null, "Account A plugin state wiped");
        assert.equal(sessionB.pluginManager.isEnabled(sessionB.XpGlobesPlugin), false);
        assert.equal(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OWNER_KEY}`), "accountb");
        sessionB.destroy();
    }

    // 6. Page-reload cross-device deletion & full-clear on Device B
    {
        const server = new MockAccountServer();
        server.applyDelta("accounta", {
            set: {
                "rl.config.xpglobes.Orb size": "60",
                "rl.config.notes.notes": "to be deleted",
            },
        });
        const sharedStorage = new OriginStorage();

        // Device A syncs { k1, k2 }
        const session1 = createOrigin(server, 15, sharedStorage);
        session1.transport.login("accounta");
        await session1.sync.whenSynced();
        assert.equal(session1.configManager.getConfiguration("notes", "notes"), "to be deleted");
        session1.destroy();

        // Device B deletes k2 on the server
        server.applyDelta("accounta", { remove: ["rl.config.notes.notes"] });

        // Device A reloads page and logs back into accounta
        const session2 = createOrigin(server, 15, sharedStorage);
        session2.transport.login("accounta");
        await session2.sync.whenSynced();
        assert.equal(session2.configManager.getConfiguration("xpglobes", "Orb size"), "60");
        assert.equal(session2.configManager.getConfiguration("notes", "notes"), undefined, "k2 deleted across reload");
        assert.equal(session2.transport.sentDeltas.length, 0);
        session2.destroy();

        // Device B now clears ALL remaining settings on server
        server.applyDelta("accounta", { remove: ["rl.config.xpglobes.Orb size"] });

        // Device A reloads page and logs back into accounta with empty snapshot
        const session3 = createOrigin(server, 15, sharedStorage);
        session3.transport.login("accounta");
        await session3.sync.whenSynced();
        await wait(35);
        assert.equal(session3.configManager.getConfiguration("xpglobes", "Orb size"), undefined, "k1 deleted on empty snapshot");
        assert.equal(session3.transport.sentDeltas.length, 0, "cleared settings must NOT resurrect/re-upload");
        assert.deepEqual(server.getEntries("accounta"), {});
        session3.destroy();
    }

    // 7. Short reconnect preserves pending local edits; permanent disconnect/reconnectFailed
    //    persists pending edits to account_sync_offline_pending for same-account relogin.
    {
        const server = new MockAccountServer();
        server.applyDelta("accounta", {
            set: {
                "rl.config.xpglobes.Orb size": "50",
                "rl.config.notes.notes": "old note",
            },
        });
        const origin = createOrigin(server, 50);

        origin.transport.login("accounta");
        await origin.sync.whenSynced();

        // Transient disconnect (willReconnect: true)
        origin.transport.disconnect(true);
        // Edits made while reconnecting are buffered without sending
        origin.configManager.setConfiguration("xpglobes", "Orb size", "72");
        origin.configManager.unsetConfiguration("notes", "notes");
        await wait(70);
        assert.equal(origin.transport.sentDeltas.length, 0, "no send while disconnected");

        // Reconnects to same account -> snapshot arrives, pending edits re-applied and flushed
        origin.transport.login("accounta");
        await origin.sync.whenSynced();
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "72", "local edit survives reconnect");
        assert.equal(origin.configManager.getConfiguration("notes", "notes"), undefined, "local removal survives reconnect");
        assert.equal(origin.transport.sentDeltas.length, 1, "preserved edits flushed on reconnect");
        assert.deepEqual(server.getEntries("accounta"), { "rl.config.xpglobes.Orb size": "72" });

        // Disconnect with willReconnect: false persists pending edit for same-account relogin
        origin.configManager.setConfiguration("xpglobes", "Orb size", "80");
        origin.transport.disconnect(false);
        origin.transport.login("accounta");
        await origin.sync.whenSynced();
        await wait(70);
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "80", "willReconnect=false persists pending edit");
        assert.equal(server.getEntries("accounta")["rl.config.xpglobes.Orb size"], "80");
        assert.equal(origin.transport.sentDeltas.length, 2);

        // Disconnect with willReconnect: true followed by reconnectFailed persists pending edit
        origin.transport.disconnect(true);
        origin.configManager.setConfiguration("xpglobes", "Orb size", "90");
        origin.transport.failReconnect();
        origin.transport.login("accounta");
        await origin.sync.whenSynced();
        await wait(70);
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "90", "reconnectFailed persists pending edit");
        assert.equal(server.getEntries("accounta")["rl.config.xpglobes.Orb size"], "90");
        assert.equal(origin.transport.sentDeltas.length, 3);

        origin.destroy();
    }

    // 8. ConfigChanged listeners run outside write suppression (derived writes sync, remote entries don't echo)
    {
        const server = new MockAccountServer();
        server.applyDelta("derived", {
            set: { "rl.config.xpglobes.Orb size": "66" },
        });
        const origin = createOrigin(server, 10);
        origin.configManager.addListener((event) => {
            if (event.getGroup() === "xpglobes" && event.getKey() === "Orb size" && event.getNewValue() === "66") {
                origin.configManager.setConfiguration("derived", "synced", "yes");
            }
        });

        origin.transport.login("derived");
        await origin.sync.whenSynced();
        await wait(30);

        assert.equal(origin.transport.sentDeltas.length, 1, "derived listener write syncs to server");
        assert.deepEqual({ ...origin.transport.sentDeltas[0].set }, { "rl.config.derived.synced": "yes" });
        assert.equal(origin.transport.sentDeltas[0].remove, undefined);
        origin.destroy();
    }

    // 9. Regression Case 1: 5,000-char value present at first login is skipped from upload,
    //    preserved on same account's second login (after reload), and wiped on Account B login.
    {
        const server = new MockAccountServer();
        const sharedStorage = new OriginStorage();
        const longNote = "N".repeat(5000);
        assert.ok(longNote.length > CLIENT_CONFIG_MAX_VALUE_LENGTH);

        sharedStorage.setItem("rl.config.notes.notesData", longNote);
        sharedStorage.setItem("rl.config.xpglobes.Orb size", "58");

        const session1 = createOrigin(server, 15, sharedStorage);
        session1.transport.login("accounta");
        await session1.sync.whenSynced();
        await wait(30);

        // Long note skipped from upload, normal key seeded, local-only metadata persisted
        assert.equal(server.getEntries("accounta")["rl.config.notes.notesData"], undefined);
        assert.equal(server.getEntries("accounta")["rl.config.xpglobes.Orb size"], "58");
        assert.equal(sharedStorage.getItem("rl.config.notes.notesData"), longNote);
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            ["rl.config.notes.notesData"],
        );
        session1.destroy();

        // Simulated page reload -> same Account A logs back in -> 5,000-char note preserved
        const session2 = createOrigin(server, 15, sharedStorage);
        session2.transport.login("accounta");
        await session2.sync.whenSynced();
        await wait(30);

        assert.equal(session2.configManager.getConfiguration("notes", "notesData"), longNote, "5,000-char note preserved on same-account reload");
        assert.equal(session2.configManager.getConfiguration("xpglobes", "Orb size"), "58");
        assert.equal(session2.transport.sentDeltas.length, 0);
        session2.destroy();

        // Different Account B logs in -> 5,000-char note wiped and local-only metadata cleared
        const session3 = createOrigin(server, 15, sharedStorage);
        session3.transport.login("accountb");
        await session3.sync.whenSynced();
        await wait(30);

        assert.equal(sharedStorage.getItem("rl.config.notes.notesData"), null, "Account A's oversized note wiped on Account B login");
        assert.equal(sharedStorage.getItem("rl.config.xpglobes.Orb size"), null);
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            [],
        );
        assert.deepEqual(server.getEntries("accountb"), {});
        session3.destroy();
    }

    // 10. Regression Case 2: 3-char value synced to server, grows to 5,000 chars during session ->
    //     stays 5,000 chars on same account's next login (NOT reverted to 3 chars), and when later
    //     shortened back to 10 chars, syncs cleanly to server again.
    {
        const server = new MockAccountServer();
        const sharedStorage = new OriginStorage();
        const longNote = "L".repeat(5000);

        const session1 = createOrigin(server, 10, sharedStorage);
        session1.transport.login("accounta");
        await session1.sync.whenSynced();

        session1.configManager.setConfiguration("notes", "notesData", "abc");
        await wait(30);
        assert.equal(server.getEntries("accounta")["rl.config.notes.notesData"], "abc");

        // Now grows past 4,096 chars during session
        session1.configManager.setConfiguration("notes", "notesData", longNote);
        await wait(30);
        assert.equal(sharedStorage.getItem("rl.config.notes.notesData"), longNote);
        assert.equal(server.getEntries("accounta")["rl.config.notes.notesData"], "abc", "server keeps old copy without crashing");
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            ["rl.config.notes.notesData"],
        );
        session1.destroy();

        // Same account logs back in after reload -> 5,000-char note is NOT reverted to "abc"
        const session2 = createOrigin(server, 10, sharedStorage);
        session2.transport.login("accounta");
        await session2.sync.whenSynced();
        await wait(30);

        assert.equal(
            session2.configManager.getConfiguration("notes", "notesData"),
            longNote,
            "grown 5,000-char value stays intact and is not reverted to stale 3-char server value",
        );
        assert.equal(session2.transport.sentDeltas.length, 0);

        // Shorten back to 10 chars -> syncs cleanly to server again and clears local-only entry
        session2.configManager.setConfiguration("notes", "notesData", "0123456789");
        await wait(30);

        assert.equal(server.getEntries("accounta")["rl.config.notes.notesData"], "0123456789", "shortened value syncs back to server");
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            [],
        );
        session2.destroy();
    }

    // 11. Regression Case 3: 600 settings at first login -> server stores 512, all 88 overflow
    //     settings remain intact on same account's next login (after reload), and all 600 are
    //     wiped when Account B logs in. Also verify UTF-8 byte budget (> 56,000 bytes) overflow.
    {
        const server = new MockAccountServer();
        const sharedStorage = new OriginStorage();

        for (let i = 0; i < 600; i++) {
            sharedStorage.setItem(`rl.config.bulk.k${String(i).padStart(3, "0")}`, `val-${i}`);
        }

        const session1 = createOrigin(server, 15, sharedStorage);
        session1.transport.login("accounta");
        await session1.sync.whenSynced();
        await wait(30);

        assert.equal(Object.keys(server.getEntries("accounta")).length, CLIENT_CONFIG_MAX_ENTRIES, "server stores 512 entries");
        const localOnlyAfterSeed: string[] = JSON.parse(
            sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]",
        );
        assert.equal(localOnlyAfterSeed.length, 600 - CLIENT_CONFIG_MAX_ENTRIES, "88 overflow keys recorded as local-only");
        // Verify each chunk sent respects byte and op ceilings
        for (const delta of session1.transport.sentDeltas) {
            const ops = Object.keys(delta.set ?? {}).length + (delta.remove?.length ?? 0);
            assert.ok(ops <= CLIENT_CONFIG_MAX_DELTA_OPS, `chunk ops ${ops} <= ${CLIENT_CONFIG_MAX_DELTA_OPS}`);
            assert.ok(
                UTF8.encode(JSON.stringify(delta)).byteLength <= CLIENT_CONFIG_MAX_JSON_BYTES,
                "chunk JSON bytes within limit",
            );
        }
        session1.destroy();

        // Reload and log back into Account A -> all 600 settings remain intact (512 synced + 88 overflow)
        const session2 = createOrigin(server, 15, sharedStorage);
        session2.transport.login("accounta");
        await session2.sync.whenSynced();
        await wait(30);

        for (let i = 0; i < 600; i++) {
            assert.equal(
                session2.configManager.getConfiguration("bulk", `k${String(i).padStart(3, "0")}`),
                `val-${i}`,
                `setting ${i} preserved across reload`,
            );
        }
        assert.equal(session2.transport.sentDeltas.length, 0);
        session2.destroy();

        // Switch to Account B -> all 600 settings wiped
        const session3 = createOrigin(server, 15, sharedStorage);
        session3.transport.login("accountb");
        await session3.sync.whenSynced();
        await wait(30);

        for (let i = 0; i < 600; i++) {
            assert.equal(
                sharedStorage.getItem(`rl.config.bulk.k${String(i).padStart(3, "0")}`),
                null,
                `setting ${i} wiped on Account B`,
            );
        }
        assert.deepEqual(server.getEntries("accountb"), {});
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            [],
        );
        session3.destroy();

        // Byte-budget (> 56,000 UTF-8 bytes) live write overflow is also protected on same-account reload
        const byteStorage = new OriginStorage();
        const byteSession1 = createOrigin(server, 10, byteStorage);
        byteSession1.transport.login("byteuser");
        await byteSession1.sync.whenSynced();

        const chunk3000 = "b".repeat(3000);
        for (let i = 0; i < 25; i++) {
            byteSession1.configManager.setConfiguration("big", `item${i}`, chunk3000);
        }
        await wait(30);
        const storedOnServer = Object.keys(server.getEntries("byteuser")).length;
        assert.ok(storedOnServer > 0 && storedOnServer < 25, `byte cap stores partial set (${storedOnServer}/25)`);
        const byteLocalOnly: string[] = JSON.parse(
            byteStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]",
        );
        assert.equal(byteLocalOnly.length, 25 - storedOnServer);
        byteSession1.destroy();

        const byteSession2 = createOrigin(server, 10, byteStorage);
        byteSession2.transport.login("byteuser");
        await byteSession2.sync.whenSynced();
        for (let i = 0; i < 25; i++) {
            assert.equal(
                byteSession2.configManager.getConfiguration("big", `item${i}`),
                chunk3000,
                `byte-budget item ${i} preserved on reload`,
            );
        }
        byteSession2.destroy();
    }

    // 12. Regression Case 4 (control): Normal synced key unset on Device B is still deleted on
    //     Device A on next login even when Device A also has a protected local-only key.
    {
        const server = new MockAccountServer();
        const sharedStorageA = new OriginStorage();
        const longNote = "P".repeat(5000);

        sharedStorageA.setItem("rl.config.notes.notesData", longNote);
        sharedStorageA.setItem("rl.config.xpglobes.Orb size", "62");
        sharedStorageA.setItem("rl.config.custom.removable", "present");

        // Device A first login
        const deviceA1 = createOrigin(server, 10, sharedStorageA);
        deviceA1.transport.login("accounta");
        await deviceA1.sync.whenSynced();
        await wait(30);
        assert.equal(server.getEntries("accounta")["rl.config.custom.removable"], "present");
        deviceA1.destroy();

        // Device B logs in and unsets custom.removable
        const deviceB = createOrigin(server, 10);
        deviceB.transport.login("accounta");
        await deviceB.sync.whenSynced();
        assert.equal(deviceB.configManager.getConfiguration("custom", "removable"), "present");
        deviceB.configManager.unsetConfiguration("custom", "removable");
        deviceB.transport.logout();
        assert.equal(server.getEntries("accounta")["rl.config.custom.removable"], undefined);
        deviceB.destroy();

        // Device A reloads and logs back in -> custom.removable is deleted, while longNote stays intact
        const deviceA2 = createOrigin(server, 10, sharedStorageA);
        deviceA2.transport.login("accounta");
        await deviceA2.sync.whenSynced();
        await wait(30);

        assert.equal(
            deviceA2.configManager.getConfiguration("custom", "removable"),
            undefined,
            "normal synced key unset on Device B is deleted on Device A",
        );
        assert.equal(deviceA2.configManager.getConfiguration("xpglobes", "Orb size"), "62");
        assert.equal(
            deviceA2.configManager.getConfiguration("notes", "notesData"),
            longNote,
            "protected local-only key stays intact alongside cross-device deletion",
        );
        assert.equal(deviceA2.transport.sentDeltas.length, 0);
        deviceA2.destroy();
    }

    // 13. Finding 1a: Unknown owner on Origin B logging into an account with existing server entries
    //     must preserve over-limit / non-syncable local values (e.g. 5,000-char notes.notes) while
    //     applying the remote synced entries.
    {
        const server = new MockAccountServer();
        const originA = createOrigin(server, 10);
        originA.transport.login("alice");
        await originA.sync.whenSynced();
        originA.configManager.setConfiguration("xpglobes", "Orb size", "55");
        originA.configManager.setConfiguration("notes", "notes", "short remote note");
        await wait(30);
        assert.deepEqual(server.getEntries("alice"), {
            "rl.config.xpglobes.Orb size": "55",
            "rl.config.notes.notes": "short remote note",
        });

        // Origin B has NO account_sync_owner and has a 5,000-char notes.notes locally
        const longNote = "n".repeat(5000);
        assert.ok(longNote.length > CLIENT_CONFIG_MAX_VALUE_LENGTH);
        const originB = createOrigin(server, 10);
        originB.storage.setItem("rl.config.notes.notes", longNote);
        assert.equal(originB.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OWNER_KEY}`), null);

        originB.transport.login("alice");
        await originB.sync.whenSynced();
        await wait(30);

        assert.equal(
            originB.configManager.getConfiguration("notes", "notes"),
            longNote,
            "Origin B 5,000-char notes.notes must survive login into existing server account",
        );
        assert.equal(
            originB.configManager.getConfiguration("xpglobes", "Orb size"),
            "55",
            "remote synced Orb size still applies on Origin B",
        );
        assert.deepEqual(
            JSON.parse(originB.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            ["rl.config.notes.notes"],
            "over-limit local value recorded in account_sync_local_only",
        );
        assert.equal(originB.transport.sentDeltas.length, 0, "Origin B sends zero echo deltas");

        originA.destroy();
        originB.destroy();
    }

    // 14. Finding 1b: Account switch stashes outgoing owner's local-only values without leaking
    //     them to Account B, restores them intact on switch back (even across simulated reload),
    //     clears the stash entry once restored, and safely ignores malformed stash JSON.
    {
        const server = new MockAccountServer();
        const sharedStorage = new OriginStorage();
        const longNote = "n".repeat(5000);

        const sessionAlice1 = createOrigin(server, 10, sharedStorage);
        sessionAlice1.transport.login("alice");
        await sessionAlice1.sync.whenSynced();
        await sessionAlice1.pluginManager.setPluginEnabled(sessionAlice1.XpGlobesPlugin, true);
        sessionAlice1.configManager.setConfiguration("notes", "notes", longNote);
        await wait(30);
        assert.equal(sessionAlice1.configManager.getConfiguration("notes", "notes"), longNote);
        assert.equal(sessionAlice1.pluginManager.isEnabled(sessionAlice1.XpGlobesPlugin), true);
        sessionAlice1.transport.logout();

        // Switch to "bob" on same origin -> bob sees neither key
        sessionAlice1.transport.login("bob");
        await sessionAlice1.sync.whenSynced();
        await wait(30);

        assert.equal(sessionAlice1.configManager.getConfiguration("notes", "notes"), undefined, "bob must not see alice's notes.notes");
        assert.equal(sessionAlice1.pluginManager.isEnabled(sessionAlice1.XpGlobesPlugin), false, "bob must not inherit alice's xpglobesplugin");
        assert.equal(sharedStorage.getItem("rl.config.notes.notes"), null);
        assert.equal(sharedStorage.getItem("rl.config.runelite.xpglobesplugin"), null);
        assert.ok(
            sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}alice`) !== null,
            "alice's local-only values are stashed under alice's stash key",
        );
        assert.deepEqual(server.getEntries("bob"), {});
        sessionAlice1.transport.logout();
        sessionAlice1.destroy();

        // Simulated page reload -> switch back to "alice" -> 5,000-char notes.notes restored intact
        const sessionAlice2 = createOrigin(server, 10, sharedStorage);
        sessionAlice2.transport.login("alice");
        await sessionAlice2.sync.whenSynced();
        await wait(30);

        assert.equal(
            sessionAlice2.configManager.getConfiguration("notes", "notes"),
            longNote,
            "alice's 5,000-char notes.notes restored intact after account switch + reload",
        );
        assert.equal(sessionAlice2.pluginManager.isEnabled(sessionAlice2.XpGlobesPlugin), true);
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            ["rl.config.notes.notes"],
        );
        assert.equal(
            sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}alice`),
            null,
            "stash key cleared once restored",
        );
        assert.equal(sessionAlice2.transport.sentDeltas.length, 0, "restoring stash sends zero echo deltas");
        sessionAlice2.transport.logout();
        sessionAlice2.destroy();

        // Malformed stash JSON must not throw on login and must be cleaned up
        sharedStorage.setItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}charlie`, "{not valid json");
        const sessionCharlie = createOrigin(server, 10, sharedStorage);
        sessionCharlie.transport.login("charlie");
        await sessionCharlie.sync.whenSynced();
        assert.equal(
            sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}charlie`),
            null,
            "malformed stash JSON cleaned up safely",
        );
        sessionCharlie.destroy();
    }

    // 15. Finding 2a: Logged-out edits (update + new key + over-limit value) persist and replay
    //     when the same account logs back in (including across page reload).
    {
        const server = new MockAccountServer();
        const sharedStorage = new OriginStorage();

        const session1 = createOrigin(server, 10, sharedStorage);
        session1.transport.login("alice");
        await session1.sync.whenSynced();
        session1.configManager.setConfiguration("xpglobes", "Orb size", "55");
        await wait(30);
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "55");

        // Log out, then edit while logged out
        session1.transport.logout();
        const longOfflineNote = "o".repeat(5000);
        session1.configManager.setConfiguration("xpglobes", "Orb size", "70");
        session1.configManager.setConfiguration("xpglobes", "newKey", "yes");
        session1.configManager.setConfiguration("notes", "offlineLong", longOfflineNote);
        assert.ok(
            sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null,
            "offline writes persisted in account_sync_offline_pending",
        );

        // Log back into "alice" -> both normal edits preserved locally and sent to server; over-limit stays local-only
        session1.transport.login("alice");
        await session1.sync.whenSynced();
        await wait(30);

        assert.equal(session1.configManager.getConfiguration("xpglobes", "Orb size"), "70");
        assert.equal(session1.configManager.getConfiguration("xpglobes", "newKey"), "yes");
        assert.equal(session1.configManager.getConfiguration("notes", "offlineLong"), longOfflineNote);
        assert.deepEqual(server.getEntries("alice"), {
            "rl.config.xpglobes.Orb size": "70",
            "rl.config.xpglobes.newKey": "yes",
        });
        assert.deepEqual(
            JSON.parse(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            ["rl.config.notes.offlineLong"],
        );
        assert.equal(
            sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`),
            null,
            "offline pending cleared after replay",
        );
        session1.destroy();

        // Malformed offline pending JSON must not throw on login and must be cleaned up
        sharedStorage.setItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`, "{bad-json");
        const session2 = createOrigin(server, 10, sharedStorage);
        session2.transport.login("alice");
        await session2.sync.whenSynced();
        assert.equal(sharedStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`), null);
        assert.equal(session2.configManager.getConfiguration("xpglobes", "Orb size"), "70");
        session2.destroy();
    }

    // 16. Finding 2b: Logged-out unset stays removed locally and is removed on the server on relogin.
    {
        const server = new MockAccountServer();
        const origin = createOrigin(server, 10);

        origin.transport.login("alice");
        await origin.sync.whenSynced();
        origin.configManager.setConfiguration("xpglobes", "Orb size", "55");
        await wait(30);
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "55");

        // Log out and unset Orb size
        origin.transport.logout();
        origin.configManager.unsetConfiguration("xpglobes", "Orb size");
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), undefined);

        // Log back into "alice" -> stays undefined and removed on server
        origin.transport.login("alice");
        await origin.sync.whenSynced();
        await wait(30);

        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), undefined);
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], undefined);
        origin.destroy();
    }

    // 17. Finding 2c: Logged-out edit by Account A must NOT leak to Account B when Account B logs in.
    {
        const server = new MockAccountServer();
        const origin = createOrigin(server, 10);

        origin.transport.login("alice");
        await origin.sync.whenSynced();
        origin.configManager.setConfiguration("xpglobes", "Orb size", "55");
        await wait(30);
        origin.transport.logout();

        // Alice makes an offline edit after logging out
        origin.configManager.setConfiguration("xpglobes", "Orb size", "70");
        assert.ok(origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null);

        // Bob logs in instead -> bob must NOT receive Orb size = 70 locally or on server
        origin.transport.login("bob");
        await origin.sync.whenSynced();
        await wait(30);

        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), undefined);
        assert.deepEqual(server.getEntries("bob"), {});
        assert.equal(origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`), null);
        origin.destroy();
    }

    // 18. Quota-limited storage on account switch:
    //     (a) Outgoing rl.config.* keys are deleted BEFORE account_sync_local_only_stash.* is written.
    //     (b) QuotaExceededError on account_sync_local_only_stash.* does NOT abort handleSnapshot:
    //         alice's keys are still wiped, bob's remote settings & plugins apply, and owner updates to bob.
    {
        class SpyStorage extends OriginStorage {
            constructor(private readonly onSetItem: (key: string, value: string, storage: OriginStorage) => void) {
                super();
            }
            override setItem(key: string, value: string): void {
                this.onSetItem(key, value, this);
                super.setItem(key, value);
            }
        }

        // (a) Verify outgoing keys are deleted BEFORE stash is written
        {
            const server = new MockAccountServer();
            server.applyDelta("bob", {
                set: { "rl.config.xpglobes.Orb size": "44" },
            });
            const stashKey = `rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}alice`;
            let observedAtStashWrite: {
                aliceNote: string | null;
                alicePlugin: string | null;
                aliceOnly: string | null;
                orbSize: string | null;
            } | null = null;

            const spyStorage = new SpyStorage((key, _value, storage) => {
                if (key === stashKey) {
                    observedAtStashWrite = {
                        aliceNote: storage.getItem("rl.config.notes.notes"),
                        alicePlugin: storage.getItem("rl.config.runelite.xpglobesplugin"),
                        aliceOnly: storage.getItem("rl.config.custom.aliceOnly"),
                        orbSize: storage.getItem("rl.config.xpglobes.Orb size"),
                    };
                }
            });

            const origin = createOrigin(server, 10, spyStorage);
            const longNote = "A".repeat(5000);
            origin.transport.login("alice");
            await origin.sync.whenSynced();
            await origin.pluginManager.setPluginEnabled(origin.XpGlobesPlugin, true);
            origin.configManager.setConfiguration("xpglobes", "Orb size", "60");
            origin.configManager.setConfiguration("custom", "aliceOnly", "secret");
            origin.configManager.setConfiguration("notes", "notes", longNote);
            await wait(30);
            origin.transport.logout();

            origin.transport.login("bob");
            await origin.sync.whenSynced();

            assert.notEqual(observedAtStashWrite, null, "expected alice local-only stash write on switch to bob");
            assert.deepEqual(observedAtStashWrite, {
                aliceNote: null,
                alicePlugin: null,
                aliceOnly: null,
                orbSize: "44",
            }, "outgoing alice keys must be removed/replaced before stash is written");
            assert.deepEqual(JSON.parse(spyStorage.getItem(stashKey) ?? "{}"), {
                "rl.config.notes.notes": longNote,
            });
            origin.destroy();
        }

        // (b) QuotaExceededError on stash write must NOT abort handleSnapshot
        {
            const server = new MockAccountServer();
            server.applyDelta("bob", {
                set: {
                    "rl.config.runelite.xpglobesplugin": "true",
                    "rl.config.xpglobes.Orb size": "49",
                },
            });
            const stashPrefix = `rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}`;
            const quotaStorage = new SpyStorage((key) => {
                if (key.startsWith(stashPrefix)) {
                    const err = new Error("Storage quota exceeded");
                    err.name = "QuotaExceededError";
                    throw err;
                }
            });

            const origin = createOrigin(server, 10, quotaStorage);
            const longNote = "Q".repeat(5000);
            origin.transport.login("alice");
            await origin.sync.whenSynced();
            origin.configManager.setConfiguration("notes", "notes", longNote);
            origin.configManager.setConfiguration("custom", "aliceOnly", "secret");
            await wait(30);
            origin.transport.logout();

            const warnings: unknown[][] = [];
            const origWarn = console.warn;
            console.warn = (...args: unknown[]) => {
                warnings.push(args);
            };
            try {
                origin.transport.login("bob");
                await origin.sync.whenSynced();
            } finally {
                console.warn = origWarn;
            }

            assert.ok(warnings.length > 0, "QuotaExceededError on stash write should log a warning");
            assert.equal(quotaStorage.getItem("rl.config.notes.notes"), null, "alice's local-only key still wiped");
            assert.equal(quotaStorage.getItem("rl.config.custom.aliceOnly"), null, "alice's synced key still wiped");
            assert.equal(origin.configManager.getConfig(XpGlobesConfig).orbSize(), 49, "bob's remote setting applied");
            assert.equal(origin.pluginManager.isEnabled(origin.XpGlobesPlugin), true, "bob's plugin enabled");
            assert.equal(origin.pluginManager.getPlugin(origin.XpGlobesPlugin)!.isStarted(), true, "bob's plugin started");
            assert.equal(
                quotaStorage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OWNER_KEY}`),
                "bob",
                "account_sync_owner still updated to bob",
            );
            origin.destroy();
        }
    }

    // 19. Quota-limited storage on logged-out edits & oversized offline writes:
    //     (a) QuotaExceededError on account_sync_offline_pending must NOT throw from setConfiguration
    //         and must still emit ConfigChanged.
    //     (b) Writing a 5,000-char value while logged out must NOT duplicate the payload into
    //         account_sync_offline_pending, yet still survives alice's next login and is stashed if bob logs in.
    {
        class ThrowingOfflinePendingStorage extends OriginStorage {
            override setItem(key: string, value: string): void {
                if (key === `rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) {
                    const err = new Error("Storage quota exceeded");
                    err.name = "QuotaExceededError";
                    throw err;
                }
                super.setItem(key, value);
            }
        }

        // (a) QuotaExceededError on account_sync_offline_pending does not abort setConfiguration or ConfigChanged
        {
            const server = new MockAccountServer();
            const quotaStorage = new ThrowingOfflinePendingStorage();
            const origin = createOrigin(server, 10, quotaStorage);
            origin.transport.login("alice");
            await origin.sync.whenSynced();
            origin.transport.logout();

            origin.configEvents.length = 0;
            const warnings: unknown[][] = [];
            const origWarn = console.warn;
            console.warn = (...args: unknown[]) => {
                warnings.push(args);
            };
            try {
                origin.configManager.setConfiguration("xpglobes", "Orb size", "77");
            } finally {
                console.warn = origWarn;
            }

            assert.ok(warnings.length > 0, "QuotaExceededError on offline pending should log a warning");
            assert.equal(quotaStorage.getItem("rl.config.xpglobes.Orb size"), "77");
            assert.ok(
                origin.configEvents.some(
                    (e) => e.getGroup() === "xpglobes" && e.getKey() === "Orb size" && e.getNewValue() === "77",
                ),
                "ConfigChanged must still be emitted when offline pending metadata write throws QuotaExceededError",
            );
            origin.destroy();
        }

        // (b) 5,000-char value written while logged out is NOT duplicated into account_sync_offline_pending,
        //     survives alice's next login, and is stashed if bob logs in.
        {
            const server = new MockAccountServer();
            const sharedStorage = new OriginStorage();
            const pendingKey = `rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`;
            const aliceStashKey = `rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_STASH_PREFIX}alice`;

            const origin = createOrigin(server, 10, sharedStorage);
            origin.transport.login("alice");
            await origin.sync.whenSynced();
            origin.configManager.setConfiguration("xpglobes", "Orb size", "55");
            await wait(30);
            origin.transport.logout();

            // Write 5,000-char value alone while logged out -> must not create/duplicate into offline pending
            const hugeOfflineNote = "H".repeat(5000);
            origin.configManager.setConfiguration("notes", "offlineHuge", hugeOfflineNote);
            assert.equal(
                sharedStorage.getItem(pendingKey),
                null,
                "over-limit offline write must not duplicate 5,000-char payload into account_sync_offline_pending",
            );

            // Also write a normal syncable key while logged out -> only the normal key appears in offline pending
            origin.configManager.setConfiguration("xpglobes", "Orb size", "73");
            const pendingRaw = sharedStorage.getItem(pendingKey);
            assert.notEqual(pendingRaw, null);
            assert.ok(pendingRaw!.length < 500, "offline pending must remain compact without 5,000-char payload");
            const parsedPending = JSON.parse(pendingRaw!);
            assert.equal(parsedPending.set["rl.config.notes.offlineHuge"], undefined);
            assert.equal(parsedPending.set["rl.config.xpglobes.Orb size"], "73");

            // Alice logs back in -> 5,000-char note survives and normal key syncs
            origin.transport.login("alice");
            await origin.sync.whenSynced();
            await wait(30);

            assert.equal(origin.configManager.getConfiguration("notes", "offlineHuge"), hugeOfflineNote);
            assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "73");
            assert.deepEqual(server.getEntries("alice"), {
                "rl.config.xpglobes.Orb size": "73",
            });

            // Logout and write another 5,000-char value while logged out, then switch to bob -> stashed for alice
            origin.transport.logout();
            const hugeSwitchNote = "S".repeat(5000);
            origin.configManager.setConfiguration("notes", "offlineSwitch", hugeSwitchNote);
            assert.equal(sharedStorage.getItem(pendingKey), null);

            origin.transport.login("bob");
            await origin.sync.whenSynced();
            await wait(30);

            assert.equal(sharedStorage.getItem("rl.config.notes.offlineSwitch"), null, "bob must not see alice's offline huge note");
            assert.equal(sharedStorage.getItem("rl.config.notes.offlineHuge"), null, "bob must not see alice's previous huge note");
            const stashed = JSON.parse(sharedStorage.getItem(aliceStashKey) ?? "{}");
            assert.equal(stashed["rl.config.notes.offlineSwitch"], hugeSwitchNote, "offline 5,000-char note stashed on switch to bob");
            assert.equal(stashed["rl.config.notes.offlineHuge"], hugeOfflineNote);

            // Switch back to alice -> both 5,000-char notes restored intact
            origin.transport.logout();
            origin.transport.login("alice");
            await origin.sync.whenSynced();
            await wait(30);
            assert.equal(origin.configManager.getConfiguration("notes", "offlineSwitch"), hugeSwitchNote);
            assert.equal(origin.configManager.getConfiguration("notes", "offlineHuge"), hugeOfflineNote);
            origin.destroy();
        }
    }

    // 20. Mid-session snapshot (e.g. external releasePlayerControl()) preserves unflushed local edits
    //     made within the debounce window instead of reverting them to stale server values.
    {
        const server = new MockAccountServer();
        server.applyDelta("alice", {
            set: {
                "rl.config.xpglobes.Orb size": "50",
                "rl.config.notes.notes": "initial",
            },
        });
        const origin = createOrigin(server, 80);

        origin.transport.login("alice");
        await origin.sync.whenSynced();
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "50");

        // Make local edits while session is active; debounce timer has NOT fired yet
        origin.configManager.setConfiguration("xpglobes", "Orb size", "88");
        origin.configManager.unsetConfiguration("notes", "notes");
        assert.equal(origin.transport.sentDeltas.length, 0, "edits are still buffered within debounce window");

        // Mid-session snapshot arrives for the same active account without a prior disconnect
        origin.transport.login("alice");
        await origin.sync.whenSynced();

        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "88", "unflushed edit preserved across mid-session snapshot");
        assert.equal(origin.configManager.getConfiguration("notes", "notes"), undefined, "unflushed removal preserved across mid-session snapshot");
        assert.equal(origin.transport.sentDeltas.length, 1, "preserved edits flushed immediately");
        assert.deepEqual(server.getEntries("alice"), {
            "rl.config.xpglobes.Orb size": "88",
        });
        origin.destroy();
    }

    // 21. Finding 1a: Never-synced Origin B union-merges non-conflicting local syncable keys into an
    //     account with existing server entries while server still wins on conflicting keys and
    //     over-limit values remain local-only.
    {
        const server = new MockAccountServer();
        const originA = createOrigin(server, 10);
        originA.transport.login("alice");
        await originA.sync.whenSynced();
        originA.configManager.setConfiguration("hubdemo", "k", "1");
        originA.configManager.setConfiguration("xpglobes", "shared", "server");
        await wait(30);
        assert.deepEqual(server.getEntries("alice"), {
            "rl.config.hubdemo.k": "1",
            "rl.config.xpglobes.shared": "server",
        });

        const longNote = "n".repeat(5000);
        const originB = createOrigin(server, 10);
        originB.storage.setItem("rl.config.xpglobes.Orb size", "70");
        originB.storage.setItem("rl.config.groundmarkers.points", "[1,2,3]");
        originB.storage.setItem("rl.config.xpglobes.shared", "local");
        originB.storage.setItem("rl.config.notes.notes", longNote);
        assert.equal(originB.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OWNER_KEY}`), null);

        originB.transport.login("alice");
        await originB.sync.whenSynced();
        await wait(30);

        assert.equal(originB.configManager.getConfiguration("hubdemo", "k"), "1");
        assert.equal(originB.configManager.getConfiguration("xpglobes", "shared"), "server", "server wins on conflict");
        assert.equal(originB.configManager.getConfiguration("xpglobes", "Orb size"), "70", "non-conflicting local key preserved");
        assert.equal(originB.configManager.getConfiguration("groundmarkers", "points"), "[1,2,3]", "non-conflicting local key preserved");
        assert.equal(originB.configManager.getConfiguration("notes", "notes"), longNote, "over-limit local key preserved");
        assert.deepEqual(
            JSON.parse(originB.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]"),
            ["rl.config.notes.notes"],
        );
        assert.equal(originB.transport.sentDeltas.length, 1, "union-merged keys uploaded in one delta");
        assert.deepEqual({ ...originB.transport.sentDeltas[0].set }, {
            "rl.config.xpglobes.Orb size": "70",
            "rl.config.groundmarkers.points": "[1,2,3]",
        });
        assert.equal(originB.transport.sentDeltas[0].remove, undefined);
        assert.deepEqual(server.getEntries("alice"), {
            "rl.config.hubdemo.k": "1",
            "rl.config.xpglobes.shared": "server",
            "rl.config.xpglobes.Orb size": "70",
            "rl.config.groundmarkers.points": "[1,2,3]",
        });

        originA.destroy();
        originB.destroy();
    }

    // 22. Finding 1b: Never-synced Origin B budget overflow (512-entry cap and 56,000-byte cap) ->
    //     keys that fit upload to server, overflow keys remain protected in localOnlyKeys without deletion.
    {
        // (a) 512-entry cap overflow
        const server = new MockAccountServer();
        const remoteSeed: Record<string, string> = {};
        for (let i = 0; i < 500; i++) {
            remoteSeed[`rl.config.remote.k${String(i).padStart(3, "0")}`] = `r-${i}`;
        }
        server.applyDelta("alice", { set: remoteSeed });

        const sharedStorageB = new OriginStorage();
        for (let i = 0; i < 50; i++) {
            sharedStorageB.setItem(`rl.config.local.k${String(i).padStart(3, "0")}`, `l-${i}`);
        }
        const originB = createOrigin(server, 10, sharedStorageB);
        originB.transport.login("alice");
        await originB.sync.whenSynced();
        await wait(30);

        const serverEntries = server.getEntries("alice");
        assert.equal(Object.keys(serverEntries).length, CLIENT_CONFIG_MAX_ENTRIES, "server fills up to 512 entries");
        const localOnly: string[] = JSON.parse(
            sharedStorageB.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]",
        );
        assert.equal(localOnly.length, 50 - (CLIENT_CONFIG_MAX_ENTRIES - 500), "38 overflow keys recorded as local-only");
        for (let i = 0; i < 50; i++) {
            assert.equal(
                originB.configManager.getConfiguration("local", `k${String(i).padStart(3, "0")}`),
                `l-${i}`,
                `local key ${i} must not be deleted`,
            );
        }
        originB.destroy();

        // Reload on same account -> all 50 local keys (12 uploaded + 38 local-only) survive
        const originBReload = createOrigin(server, 10, sharedStorageB);
        originBReload.transport.login("alice");
        await originBReload.sync.whenSynced();
        for (let i = 0; i < 50; i++) {
            assert.equal(
                originBReload.configManager.getConfiguration("local", `k${String(i).padStart(3, "0")}`),
                `l-${i}`,
                `local key ${i} survives reload`,
            );
        }
        originBReload.destroy();

        // (b) 56,000-byte UTF-8 JSON cap overflow
        const byteServer = new MockAccountServer();
        const chunk3000 = "x".repeat(3000);
        const remoteBig: Record<string, string> = {};
        for (let i = 0; i < 10; i++) {
            remoteBig[`rl.config.rbig.item${i}`] = chunk3000;
        }
        byteServer.applyDelta("bytealice", { set: remoteBig });

        const byteStorageB = new OriginStorage();
        for (let i = 0; i < 15; i++) {
            byteStorageB.setItem(`rl.config.lbig.item${i}`, chunk3000);
        }
        const byteOriginB = createOrigin(byteServer, 10, byteStorageB);
        byteOriginB.transport.login("bytealice");
        await byteOriginB.sync.whenSynced();
        await wait(30);

        const uploadedLocalCount = Object.keys(byteServer.getEntries("bytealice")).filter((k) =>
            k.startsWith("rl.config.lbig."),
        ).length;
        assert.ok(uploadedLocalCount > 0 && uploadedLocalCount < 15, `partial byte-budget upload (${uploadedLocalCount}/15)`);
        const byteLocalOnly: string[] = JSON.parse(
            byteStorageB.getItem(`rl.config.migrated.${ACCOUNT_SYNC_LOCAL_ONLY_KEY}`) ?? "[]",
        );
        assert.equal(byteLocalOnly.length, 15 - uploadedLocalCount);
        for (let i = 0; i < 15; i++) {
            assert.equal(
                byteOriginB.configManager.getConfiguration("lbig", `item${i}`),
                chunk3000,
                `byte-budget local key ${i} must not be deleted`,
            );
        }
        byteOriginB.destroy();
    }

    // 23. Finding 2a: Failed reconnect preserves edit on relogin (same instance and across page reload).
    {
        // (a) Same instance
        const server = new MockAccountServer();
        const origin = createOrigin(server, 15);
        origin.transport.login("alice");
        await origin.sync.whenSynced();
        origin.configManager.setConfiguration("xpglobes", "Orb size", "70");
        await wait(35);
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "70");

        origin.transport.disconnect(true);
        origin.configManager.setConfiguration("xpglobes", "Orb size", "55");
        origin.transport.failReconnect();
        assert.ok(
            origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null,
            "failReconnect persists pending edit into account_sync_offline_pending",
        );

        origin.transport.login("alice");
        await origin.sync.whenSynced();
        await wait(35);

        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "55");
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "55");
        assert.equal(origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`), null);
        origin.destroy();

        // (b) Simulated page reload between failReconnect() and login("alice")
        const reloadServer = new MockAccountServer();
        const sharedStorage = new OriginStorage();
        const session1 = createOrigin(reloadServer, 15, sharedStorage);
        session1.transport.login("alice");
        await session1.sync.whenSynced();
        session1.configManager.setConfiguration("xpglobes", "Orb size", "70");
        await wait(35);
        assert.equal(reloadServer.getEntries("alice")["rl.config.xpglobes.Orb size"], "70");

        session1.transport.disconnect(true);
        session1.configManager.setConfiguration("xpglobes", "Orb size", "55");
        session1.transport.failReconnect();
        session1.destroy();

        const session2 = createOrigin(reloadServer, 15, sharedStorage);
        session2.transport.login("alice");
        await session2.sync.whenSynced();
        await wait(35);

        assert.equal(session2.configManager.getConfiguration("xpglobes", "Orb size"), "55", "edit survives failReconnect + reload");
        assert.equal(reloadServer.getEntries("alice")["rl.config.xpglobes.Orb size"], "55", "server receives edit after failReconnect + reload");
        session2.destroy();
    }

    // 24. Finding 2b: Hard disconnect inside 250 ms debounce window preserves both set and unset edits.
    {
        const server = new MockAccountServer();
        const origin = createOrigin(server, 250);
        origin.transport.login("alice");
        await origin.sync.whenSynced();
        origin.configManager.setConfiguration("xpglobes", "Orb size", "70");
        origin.sync.flush();
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "70");

        // Set inside 250 ms debounce window, then hard disconnect before debounce fires
        origin.configManager.setConfiguration("xpglobes", "Orb size", "55");
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "70", "not yet flushed before disconnect");
        origin.transport.disconnect(false);
        assert.ok(
            origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null,
            "disconnect(false) persists unflushed set into account_sync_offline_pending",
        );

        origin.transport.login("alice");
        await origin.sync.whenSynced();
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), "55");
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "55");

        // Unset inside 250 ms debounce window, then hard disconnect before debounce fires
        origin.configManager.unsetConfiguration("xpglobes", "Orb size");
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "55", "unset not yet flushed before disconnect");
        origin.transport.disconnect(false);
        assert.ok(
            origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null,
            "disconnect(false) persists unflushed remove into account_sync_offline_pending",
        );

        origin.transport.login("alice");
        await origin.sync.whenSynced();
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), undefined, "unflushed unset preserved");
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], undefined, "server removes unset key on relogin");
        origin.destroy();
    }

    // 25. Finding 2c: Cross-account isolation after failed reconnect or hard disconnect ->
    //     alice's pending edits are discarded and never leak into bob.
    {
        // (a) After failReconnect()
        const server = new MockAccountServer();
        const origin = createOrigin(server, 250);
        origin.transport.login("alice");
        await origin.sync.whenSynced();
        origin.configManager.setConfiguration("xpglobes", "Orb size", "70");
        origin.sync.flush();

        origin.transport.disconnect(true);
        origin.configManager.setConfiguration("xpglobes", "Orb size", "55");
        origin.transport.failReconnect();
        assert.ok(origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null);

        origin.transport.login("bob");
        await origin.sync.whenSynced();
        assert.equal(origin.configManager.getConfiguration("xpglobes", "Orb size"), undefined, "bob must not receive alice's edit");
        assert.deepEqual(server.getEntries("bob"), {}, "bob's server config must stay empty");
        assert.equal(origin.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`), null);
        origin.destroy();

        // (b) After hard disconnect(false) inside debounce window
        const server2 = new MockAccountServer();
        const origin2 = createOrigin(server2, 250);
        origin2.transport.login("alice");
        await origin2.sync.whenSynced();
        origin2.configManager.setConfiguration("xpglobes", "Orb size", "70");
        origin2.sync.flush();

        origin2.configManager.setConfiguration("xpglobes", "Orb size", "55");
        origin2.transport.disconnect(false);
        assert.ok(origin2.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`) !== null);

        origin2.transport.login("bob");
        await origin2.sync.whenSynced();
        assert.equal(origin2.configManager.getConfiguration("xpglobes", "Orb size"), undefined, "bob must not receive alice's debounced edit");
        assert.deepEqual(server2.getEntries("bob"), {}, "bob's server config must stay empty");
        assert.equal(origin2.storage.getItem(`rl.config.migrated.${ACCOUNT_SYNC_OFFLINE_PENDING_KEY}`), null);
        origin2.destroy();
    }

    // 26. Never-synced union-merge and first-login seed queue into pendingSet when snapshot arrives while disconnected.
    {
        // (a) Union-merge when transport is already disconnected during handleSnapshot
        const server = new MockAccountServer();
        const originA = createOrigin(server);
        originA.transport.login("alice");
        await originA.sync.whenSynced();
        originA.configManager.setConfiguration("hubdemo", "k", "1");
        originA.sync.flush();
        originA.destroy();

        const originB = createOrigin(server);
        originB.storage.setItem("rl.config.xpglobes.Orb size", "70");
        // Deliver snapshot while socket is not connected (e.g. closing mid-dispatch)
        originB.transport.connected = false;
        originB.transport.snapshotListeners.forEach((fn) =>
            fn({ account: "alice", entries: server.getEntries("alice") }),
        );
        await originB.sync.whenSynced();
        // Disconnect ends the session and persists queued mergeEntries into offline pending
        originB.transport.disconnect(false);

        // Next login as alice must preserve and upload Orb size=70 rather than deleting it
        originB.transport.login("alice");
        await originB.sync.whenSynced();
        assert.equal(originB.configManager.getConfiguration("xpglobes", "Orb size"), "70", "disconnected union-merge entry must survive relogin");
        assert.equal(server.getEntries("alice")["rl.config.xpglobes.Orb size"], "70", "disconnected union-merge entry must upload on relogin");
        originB.destroy();

        // (b) Empty-server first-login seed when transport is disconnected during handleSnapshot
        const server2 = new MockAccountServer();
        const origin2 = createOrigin(server2);
        origin2.storage.setItem("rl.config.xpglobes.Orb size", "88");
        origin2.transport.connected = false;
        origin2.transport.snapshotListeners.forEach((fn) => fn({ account: "alice", entries: {} }));
        await origin2.sync.whenSynced();
        origin2.transport.disconnect(false);

        origin2.transport.login("alice");
        await origin2.sync.whenSynced();
        assert.equal(origin2.configManager.getConfiguration("xpglobes", "Orb size"), "88", "disconnected first-login seed must survive relogin");
        assert.equal(server2.getEntries("alice")["rl.config.xpglobes.Orb size"], "88", "disconnected first-login seed must upload on relogin");
        origin2.destroy();
    }

    console.log("account config sync tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
