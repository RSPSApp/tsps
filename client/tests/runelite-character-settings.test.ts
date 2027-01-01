import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { AccountHashChanged, ConfigChanged, RuneScapeProfileChanged, VarbitChanged, UsernameChanged, WorldChanged } from "@runelite/api/events";
import { WorldType } from "@runelite/api/WorldType";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { RuneScapeProfileType } from "@runelite/client/config/RuneScapeProfileType";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { LoginState } from "../game/login/LoginState";
import { getClientPreference } from "../game/preferences/ClientPreferences";
import { WorldSwitcher } from "../game/worldswitcher/WorldSwitcher";
import { AccountEventSource } from "../runelite/impl/AccountEventSource";
import { ClientImpl } from "../runelite/impl/ClientImpl";

// Settings per character: the real ConfigManager, LoginState and world list, with a login's two calls.

const values = new Map<string, string>();
const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
};
const windowListeners = new Map<string, (event: any) => void>();
(globalThis as any).window = { location: { search: "", hostname: "localhost", protocol: "http:", href: "http://localhost/" }, addEventListener: (type: string, listener: any) => windowListeners.set(type, listener), removeEventListener() {} };

let client: any, api: ClientImpl, bus: EventBus, config: ConfigManager, account: AccountEventSource, heard: string[], name: string | null;
const DEADMAN = 1 << 29, SEASONAL = 1 << 30;

function start(): void {
    bus = new EventBus();
    config = new ConfigManager(bus, storage);
    const loginState = new LoginState();
    Object.assign(loginState, { serverAddress: "one.example", serverTransport: "websocket", serverWorldFlags: 0 });
    client = { loginState, isMembersWorld: true, runeLite: {} };
    account = client.runeLite.account = new AccountEventSource(client, bus, config);
    client.worldSwitcher = new WorldSwitcher({
        servers: () => [{ name: "A", address: "a.example", secure: true }, { name: "B", address: "one.example", secure: loginState.serverSecure, number: 7 }],
        current: () => loginState,
    } as any);
    api = new ClientImpl(client);
    api.getLocalPlayer = () => (name === null ? null : { getName: () => name }) as any;
    config.client = api;
    heard = [];
    bus.subscribe(AccountHashChanged, () => heard.push(`account, profile ${config.getRSProfileKey() ? "known" : "none"}`));
    bus.subscribe(WorldChanged, () => heard.push("world"));
    bus.subscribe(RuneScapeProfileChanged, (event) => heard.push(`${event.getPreviousProfile()} > ${event.getNewProfile()}`));
    account.tick();
}
/** Entering the world, and the first tick with the player in it. */
function login(as: string): string {
    account.login(as);
    name = as;
    account.gameTick();
    return config.getRSProfileKey()!;
}
beforeEach(() => {
    values.clear();
    name = null;
    start();
});

test("nothing is kept before the first login", () => {
    config.setRSProfileConfiguration("plugin", "count", 1);
    config.unsetRSProfileConfiguration("plugin", "count");
    account.gameTick();
    name = "Nobody";
    account.gameTick();
    assert.deepEqual([api.getAccountHash(), config.getRSProfileKey(), config.getRSProfileConfiguration("plugin", "count"), config.getRSProfiles(), values.size],
        [-1, null, undefined, [], 0]);
    values.set("rl.rsprofile.rsprofile.rsprofile.broken.type", "STANDARD");
    bus.post(new WorldChanged());
    assert.equal(config.getRSProfileKey(), null, "a record without an account is nobody's");
});

test("the account's name, and the event for another one", () => {
    const names: string[] = [];
    bus.subscribe(UsernameChanged, () => names.push(api.getUsername()));
    assert.equal(api.getUsername(), "");
    account.login("zezima");
    account.login("Zezima");
    account.login("Zezima");
    account.leave();
    assert.deepEqual([names, api.getUsername()], [["zezima", "Zezima"], "Zezima"], "as typed, then as the server writes it");
    account.login("Durial321");
    assert.deepEqual(names.slice(2), ["Durial321"]);
});

test("each character has its own settings, also after a restart", () => {
    const zezima = login("Zezima");
    assert.match(zezima, /^rsprofile\.[\w-]{8}$/);
    assert.deepEqual(heard, ["account, profile none", `null > ${zezima}`]);
    const hash = api.getAccountHash();
    assert.ok(Number.isSafeInteger(hash) && hash > 0);
    config.setRSProfileConfiguration("plugin", "count", 5);
    config.setConfiguration("plugin", "count", 1);

    const durial = login("Durial321");
    assert.notEqual(durial, zezima);
    assert.deepEqual(heard.slice(2), [`${zezima} > null`, "account, profile none", `null > ${durial}`], "the old one is gone before plugins hear of the account");
    assert.equal(config.getRSProfileConfiguration("plugin", "count"), undefined);
    config.setRSProfileConfiguration("plugin", "count", 9);

    heard.length = 0;
    account.login("zezima");
    assert.deepEqual(heard, [`${durial} > ${zezima}`, "account, profile known"], "known at once");
    assert.equal(api.getAccountHash(), hash, "in any case");
    account.login("Zezima");
    assert.equal(heard.length, 2, "a reconnect changes nothing");
    assert.equal(config.getRSProfileConfiguration("plugin", "count"), "5");
    assert.equal(config.getConfiguration("plugin", "count"), "1");
    assert.deepEqual(config.getRSProfiles().map((profile) => [profile.getDisplayName(), profile.getType(), profile.getKey()]).sort(),
        [["Durial321", "STANDARD", durial], ["Zezima", "STANDARD", zezima]]);

    start();
    assert.equal(login("Zezima"), zezima);
    assert.equal(config.getRSProfileConfiguration("plugin", "count", Number), 5);
});

test("a name as it is typed is the character the server names", () => {
    const key = login("Red Fox");
    for (const typed of ["_red_fox_", "red_fox_", " Red  Fox "]) assert.equal(login(typed), key, typed);
    assert.notEqual(login("Redfox"), key);
});

test("the same name on another server, or on another kind of world, is another character", () => {
    const first = login("Zezima"), hash = api.getAccountHash();
    heard.length = 0;
    client.loginState.serverAddress = "two.example";
    account.tick();
    assert.deepEqual([heard, api.getAccountHash()], [["world"], hash], "the account stays until the next one logs in");
    assert.notEqual(login("Zezima"), first);
    assert.notEqual(api.getAccountHash(), hash);

    client.loginState.serverAddress = "one.example";
    client.loginState.serverWorldFlags = DEADMAN;
    heard.length = 0;
    const deadman = login("Zezima");
    assert.deepEqual(heard.slice(1, 3), ["world", "account, profile none"], "the world is known before the account");
    const firstByte = (key: string) => atob(key.slice("rsprofile.".length).replace(/-/g, "+").replace(/_/g, "/")).charCodeAt(0);
    assert.equal(firstByte(deadman), (firstByte(first) + 3) % 256, "RuneLite's own key: Deadman is its fourth kind");
    assert.ok(deadman !== first && api.getAccountHash() === hash);
    assert.equal(config.getRSProfiles().find((profile) => profile.getKey() === deadman)!.getType(), "DEADMAN");
    heard.length = 0;
    // The server's answer can come after the login.
    client.loginState.serverWorldFlags = 0;
    account.tick();
    account.tick();
    assert.deepEqual(heard, [`${deadman} > ${first}`, "world"]);
    client.isMembersWorld = false;
    account.tick();
    assert.equal(heard.length, 3, "members or not is the world's kind too");
});

test("a new name is saved, and a full storage breaks nothing", () => {
    const key = login("Zezima");
    const shown = () => config.getConfiguration("rsprofile", key, "displayName");
    account.gameTick();
    name = "Renamed";
    account.gameTick();
    assert.deepEqual([shown(), config.getRSProfiles().length], ["Renamed", 1]);
    name = "Again";
    const { setItem } = storage;
    let tries = 0;
    storage.setItem = () => { tries++; throw new Error("quota"); };
    try {
        account.gameTick();
        account.gameTick();
    } finally {
        storage.setItem = setItem;
    }
    assert.deepEqual([shown(), tries], ["Renamed", 1], "tried once");
});

test("a value saved before the first tick makes the profile, and one that another tab made is used", () => {
    account.login("Zezima");
    account.gameTick();
    assert.equal(config.getRSProfileKey(), null, "not in the game yet");
    const other = new ConfigManager(undefined, storage);
    other.client = api;
    name = "Zezima";
    other.setRSProfileConfiguration("plugin", "count", 1);
    config.setRSProfileConfiguration("plugin", "count", 2);
    assert.equal(config.getRSProfileKey(), other.getRSProfileKey());
    assert.deepEqual(config.getRSProfiles().map((profile) => profile.getDisplayName()), ["Zezima"]);
});

test("a profile that doesn't fit the storage leaves nothing behind", () => {
    const key = login("Zezima");
    values.clear();
    start();
    account.login("Zezima");
    const { setItem } = storage;
    for (const room of [0, 1, 2]) {
        let left = room;
        storage.setItem = (at, value) => { if (left-- <= 0) throw new Error("quota"); setItem(at, value); };
        name = "Zezima";
        try {
            assert.throws(() => config.setRSProfileConfiguration("plugin", "count", 1), /quota/);
        } finally {
            storage.setItem = setItem;
        }
        assert.deepEqual([values.size, config.getRSProfileKey()], [0, null]);
    }
    config.setRSProfileConfiguration("plugin", "count", 1);
    assert.equal(config.getRSProfileKey(), key);
});

test("the kind of a world is kept for when it can't be asked", async () => {
    const real = globalThis.fetch, state = client.loginState as LoginState;
    Object.assign(state, { serverAddress: "deadman.example", serverTransport: "websocket" });
    const answers = (answer: object | undefined) => { globalThis.fetch = (async () => answer ? { ok: true, json: async () => answer } : { ok: false }) as any; };
    try {
        answers({ name: "<odd>", flags: DEADMAN });
        await state.refreshServerName();
        assert.equal(state.serverWorldFlags, DEADMAN, "whatever it is called");
        const later = new LoginState();
        Object.assign(later, { serverAddress: "deadman.example", serverTransport: "websocket" });
        answers(undefined);
        await later.refreshServerName();
        assert.equal(later.serverWorldFlags, DEADMAN);
        later.serverAddress = "other.example";
        assert.equal(later.serverWorldFlags, 0, "another server's are its own");
        later.serverAddress = "deadman.example";
        answers({ name: "Normal now", flags: 0 });
        await later.refreshServerName();
        assert.deepEqual([later.serverWorldFlags, new LoginState().serverWorldFlags], [0, 0]);
        assert.deepEqual(getClientPreference("worldFlags"), {});
    } finally {
        globalThis.fetch = real;
    }
});

test("through the client's own login, nothing of one character reaches the next", async () => {
    for (const extension of [".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) require.extensions[extension] = (module: any) => { module.exports = ""; };
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) require.extensions[extension] = (module: any) => { module.exports = ""; };
    (globalThis as any).self = globalThis;
    (globalThis as any).localStorage = (globalThis as any).window.localStorage = storage;
    const { OsrsClient } = await import("../game/OsrsClient");
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const { state } = await import("../network/serverConnection/state");
    const { VarManager } = await import("../rs/config/vartype/VarManager");
    const { LOGIN_FLAG_RECONNECT } = await import("../network/serverConnection/constants");
    const varManager = new VarManager({ load: () => undefined, getCount: () => 0 } as any);
    varManager.setVarbit = () => undefined as any;
    let player: string | null = null;
    Object.assign(client, { varManager, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} }, controlledPlayerServerId: 1 });
    const runeLite = client.runeLite = RuneLite.start(client, false);
    const settings = runeLite.configManager;
    (settings.client as any).getLocalPlayer = () => (player === null ? null : { getName: () => player });
    const seen: unknown[] = [];
    runeLite.pluginManager.setWorldActive = () => void seen.push(settings.getRSProfileConfiguration("plugin", "points"));
    const POINTS = 100;
    runeLite.eventBus.subscribe(VarbitChanged, (event: VarbitChanged) => {
        if (event.getVarpId() === POINTS) settings.setRSProfileConfiguration("plugin", "points", event.getValue());
    });
    runeLite.postClientTick();
    const points = () => settings.getRSProfileConfiguration("plugin", "points");
    const enter = (as: string, value: number, flags = 0, tick = true) => {
        OsrsClient.prototype.onLoginAccepted.call(client, undefined, as, flags);
        OsrsClient.prototype.enterWorld.call(client, as);
        // The server's login hooks send theirs before the handshake.
        varManager.setServerVarp(POINTS, value);
        OsrsClient.prototype.onCharacterNamed.call(client, as, true);
        player = as;
        if (tick) for (const listener of state.tickListeners) listener(1, 0);
    };
    enter("Zezima", 500);
    assert.equal(points(), "500");
    OsrsClient.prototype.onLoginAccepted.call(client, undefined, "Durial321", 0);
    assert.deepEqual([settings.client!.getAccountHash(), settings.getRSProfileKey()], [-1, null], "while the player picks a character");
    enter("Durial321", 7);
    assert.equal(points(), "7");
    enter("Zezima", 0);
    assert.equal(points(), "500", "its variables being 0 is no news");
    assert.deepEqual(seen, ["500", "7", "500"], "a plugin the world requires starts with the right ones");
    assert.deepEqual(settings.getRSProfiles().map((profile) => profile.getDisplayName()).sort(), ["Durial321", "Zezima"], "named on the tick");

    // A server that puts another character in the world than the name it was asked with.
    OsrsClient.prototype.onLoginAccepted.call(client, undefined, "typed", 0);
    OsrsClient.prototype.enterWorld.call(client, "typed");
    OsrsClient.prototype.onCharacterNamed.call(client, "Zezima", true);
    assert.deepEqual([points(), seen.pop()], ["500", "500"]);

    const key = settings.getRSProfileKey(), changes: unknown[] = [];
    runeLite.eventBus.subscribe(AccountHashChanged, () => changes.push("account"));
    enter("Zezima", 501, LOGIN_FLAG_RECONNECT);
    assert.deepEqual([changes, settings.getRSProfileKey(), points()], [[], key, "501"]);
    client.loginState.serverWorldFlags = DEADMAN;
    runeLite.postClientTick();
    assert.equal(points(), undefined, "another kind of world");
});

test("two characters with the same first bytes get two keys", () => {
    const key = login("Zezima"), hash = api.getAccountHash();
    values.clear();
    config.setConfiguration("rsprofile", key, "type", "STANDARD");
    config.setConfiguration("rsprofile", key, "accountHash", hash + 1);
    bus.post(new WorldChanged());
    assert.equal(config.getRSProfileKey(), null);
    config.setRSProfileConfiguration("plugin", "count", 1);
    assert.ok(config.getRSProfileKey() && config.getRSProfileKey() !== key);
    assert.equal(config.getRSProfiles().length, 2);
});

test("values, changes and keys of one character", () => {
    const key = login("Zezima"), changes: unknown[][] = [];
    bus.subscribe(ConfigChanged, (event) => changes.push([event.getGroup(), event.getProfile(), event.getKey(), event.getOldValue(), event.getNewValue()]));
    config.setRSProfileConfiguration("plugin", "a.b", 2);
    config.setRSProfileConfiguration("plugin", "a.b", 2);
    config.setConfiguration("plugin", key, "other", true);
    config.setConfiguration("plugin", null, "plain", "x");
    config.unsetRSProfileConfiguration("plugin", "a.b");
    config.unsetRSProfileConfiguration("plugin", "a.b");
    config.unsetConfiguration("plugin", key, "nothing");
    config.unsetConfiguration("plugin", "plain");
    assert.deepEqual(changes, [
        ["plugin", key, "a.b", undefined, "2"], ["plugin", key, "other", undefined, "true"], ["plugin", null, "plain", undefined, "x"],
        ["plugin", key, "a.b", "2", undefined], ["plugin", null, "plain", "x", undefined],
    ]);
    const Point = { HOME: "HOME", AWAY: "AWAY" } as const, Place = { HOME: "home" } as const;
    enum Level { LOW, HIGH }
    for (const [raw, type, expected] of [["12", Number, 12], ["x", Number, undefined], ["", Number, undefined], ["True", Boolean, true], ["no", Boolean, false],
        ["x", String, "x"], ["AWAY", Point, "AWAY"], ["toString", Point, undefined], [Level.HIGH, Level, Level.HIGH], ["HIGH", Level, Level.HIGH], [5, Level, undefined],
        ["home", Place, "home"], ["HOME", Place, "home"]] as const) {
        config.setRSProfileConfiguration("plugin", "value", raw);
        config.setConfiguration("plugin", "value", raw);
        assert.deepEqual([config.getRSProfileConfiguration("plugin", "value", type as any), config.getConfiguration("plugin", key, "value", type as any),
            config.getConfiguration("plugin", "value", type as any), config.getConfiguration("plugin", null, "value", type as any)], [expected, expected, expected, expected]);
    }
    config.setRSProfileConfiguration("plugin2", "value", 1);
    assert.deepEqual(config.getRSProfileConfigurationKeys("plugin", key, "").sort(), ["other", "value"]);
    assert.deepEqual(config.getRSProfileConfigurationKeys("plugin", key, "val"), ["value"]);
    assert.deepEqual(config.getRSProfileConfigurationKeys("plugin", null, ""), []);
    assert.deepEqual(config.getConfigurationKeys("plugin."), ["plugin.value"], "the ordinary settings have none of it");
});

test("another config profile keeps the character's settings, and another tab's changes come in", () => {
    const key = login("Zezima"), changes: unknown[][] = [];
    config.setRSProfileConfiguration("plugin", "count", 5);
    assert.deepEqual([config.getProfile().getId(), config.getProfile().getName()], ["default", "Default"]);
    const id = config.profiles.create("Other");
    config.switchProfile(id);
    assert.deepEqual([config.getProfile().getId(), config.getProfile().getName()], [id, "Other"]);
    assert.equal(config.getRSProfileConfiguration("plugin", "count"), "5");
    assert.ok(!config.profiles.exportProperties(id).includes("rsprofile"));
    bus.subscribe(ConfigChanged, (event) => changes.push([event.getGroup(), event.getProfile(), event.getKey(), event.getNewValue(), config.isFromOtherTab(event)]));
    const change = (at: string) => windowListeners.get("storage")!({ key: at, oldValue: null, newValue: "6" });
    change(`rl.rsprofile.plugin.${key}.a.b`);
    change(`rl.profile.${id}.plugin.a.b`);
    change("rl.rsprofile.odd");
    change("rl.rsprofile.plugin.rsprofile.another1.a");
    change("rl.config.plugin.a");
    assert.deepEqual(changes, [["plugin", key, "a.b", "6", true], ["plugin", null, "a.b", "6", true]]);
});

test("the world's number and kind", () => {
    assert.equal(api.getWorld(), 7);
    assert.deepEqual([...api.getWorldType()], [WorldType.MEMBERS]);
    client.isMembersWorld = false;
    client.loginState.serverWorldFlags = (DEADMAN | SEASONAL | (1 << 26)) >>> 0;
    const types = api.getWorldType();
    assert.deepEqual([...types], ["TOURNAMENT_WORLD", "DEADMAN", "SEASONAL"]);
    assert.equal(WorldType.toMask(types), DEADMAN | SEASONAL | (1 << 26));
    assert.ok(WorldType.isPvpWorld(types) && WorldType.isPvpWorld(["PVP"]) && !WorldType.isPvpWorld(["SEASONAL", "HIGH_RISK"]));
    const current = (...of: WorldType[]) => RuneScapeProfileType.getCurrent({ getWorldType: () => new Set(of) });
    assert.deepEqual([current(), current("MEMBERS", "PVP"), current("BETA_WORLD"), current("NOSAVE_MODE"), current("DEADMAN"), current("DEADMAN", "SEASONAL")],
        ["STANDARD", "STANDARD", "BETA", "BETA", "DEADMAN", "DEMONIC_PACTS_LEAGUE"]);
});
