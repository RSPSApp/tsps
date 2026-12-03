import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { decodeClientPacket, encodeLoginResponse } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { GameState, LoginIndex } from "../game/login/GameState";
import { InputManager } from "../game/InputManager";
import { LoginRenderer } from "../game/login/LoginRenderer";
import { LoginState } from "../game/login/LoginState";
import { getClientPreference, resetClientPreferencesCache, updateClientPreferences } from "../game/preferences/ClientPreferences";
import { clientEncoder } from "../network/packet/ClientBinaryEncoder";
import { decodeBatchedServerPackets, decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { LOGIN_FLAG_REMEMBER, LOGIN_FLAG_TOKEN } from "../network/serverConnection/constants";

const store = new Map<string, string>();
const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
};
(globalThis as any).window = { localStorage, location: { hostname: "localhost" } };
(globalThis as any).localStorage = localStorage;

// The login packet carries its flags to the server.
const login = decodeClientPacket(
    Buffer.from(clientEncoder.encodeLogin("Zezima", "secret", 237, LOGIN_FLAG_REMEMBER)),
) as any;
assert.deepEqual(login, { type: "login", username: "Zezima", password: "secret", revision: 237, flags: LOGIN_FLAG_REMEMBER });

// "Log out" on the remembered-account screen sends the token to be dropped.
assert.deepEqual(
    decodeClientPacket(Buffer.from(clientEncoder.encodeLoginForget("Zezima", "tok"))) as any,
    { type: "login_forget", username: "Zezima", token: "tok" },
);

// The login response hands back the token; a server without tokens ends the packet early.
const withToken = decodeServerPacket(new Uint8Array(encodeLoginResponse(true, -1, "", "Zezima", "tok"))) as any;
assert.equal(withToken.payload.loginToken, "tok");
assert.equal(withToken.payload.displayName, "Zezima");
const legacy = Buffer.from(encodeLoginResponse(true, -1, "", "Zezima"));
const legacyBody = legacy.subarray(0, legacy.length - 1);
legacyBody[1] -= 1;
const batch = decodeBatchedServerPackets(
    new Uint8Array(Buffer.concat([legacyBody, encodeLoginResponse(false, 3, "nope", "")])),
) as any;
const [first, second] = batch.messages;
assert.equal(first.payload.loginToken, undefined, "no token, and the next packet is left alone");
assert.equal(second.payload.errorCode, 3);

// Nothing remembered: the welcome screen.
const state = new LoginState();
state.serverAddress = "localhost:43594";
state.serverTransport = "websocket";
state.showRememberedLogin();
assert.equal(state.loginIndex, LoginIndex.WELCOME);

// A remembered account shows the Play screen, on its own server only.
state.rememberLogin("Zezima", "tok");
assert.ok(!JSON.stringify([...store.values()]).includes("secret"), "the password is never stored");
state.showRememberedLogin();
assert.equal(state.loginIndex, LoginIndex.WELCOME_DISPLAY_NAME);
assert.equal(state.displayName, "Zezima");
state.serverAddress = "other.example:43594";
state.showRememberedLogin();
assert.equal(state.loginIndex, LoginIndex.WELCOME, "another server has its own remembered login");
state.serverAddress = "localhost:43594";
state.showRememberedLogin();
assert.equal(state.loginIndex, LoginIndex.WELCOME_DISPLAY_NAME);

// A login form with a typed password is never swapped out.
state.promptCredentials(false);
state.password = "typed";
state.showRememberedLogin();
assert.equal(state.loginIndex, LoginIndex.LOGIN_FORM);

const anotherServer = new LoginState();
anotherServer.serverAddress = "other.example:43594";
anotherServer.rememberLogin("Other", "other-token");
state.password = "";
state.showRememberedLogin();
state.password = "stale";
state.loginWithToken = true;

const socket = globalThis.WebSocket;
const previousSelf = globalThis.self;
const extensions = [".glsl", ".png", ".jpg", ".webp", ".css"];
const previousLoaders = extensions.map(extension => require.extensions[extension]);
try {
    Object.assign(globalThis, { self: globalThis });
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of extensions.slice(1)) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = require("../game/OsrsClient") as typeof import("../game/OsrsClient");
    (globalThis as any).WebSocket = undefined;
    const inputManager = new InputManager();
    const loginRenderer = Object.assign(new LoginRenderer(), {
        handleMouseClick: () => ({ type: "forget_remembered_login", openLoginForm: true }),
    });
    const client = Object.assign(Object.create(OsrsClient.prototype), {
        stateMachine: { getState: () => GameState.LOGIN_SCREEN },
        loginState: state,
        loginRenderer,
        inputManager,
    });
    assert.equal(client.handleLoginMouseClick(382, 220, 1), "existing_user");
    const signIn = new LoginState();
    signIn.promptCredentials(false);
    client.loginState = signIn;
    inputManager.enqueueTypedChar(97);
    inputManager.enqueueOsrsKeyPress(80, "Tab");
    inputManager.enqueueTypedChar(98);
    client.handleBufferedLoginInput();
    assert.equal(signIn.username, "a");
    assert.equal(signIn.password, "b");
    assert.equal(inputManager.readChar(), -1, "the parallel character queue must also be cleared");
} finally {
    globalThis.WebSocket = socket;
    for (const [index, extension] of extensions.entries()) {
        const previous = previousLoaders[index];
        if (previous) require.extensions[extension] = previous;
        else delete require.extensions[extension];
    }
    if (previousSelf === undefined) Reflect.deleteProperty(globalThis, "self");
    else globalThis.self = previousSelf;
}
assert.equal(state.getRememberedLogin(), undefined);
assert.equal(state.loginIndex, LoginIndex.LOGIN_FORM);
assert.equal(state.displayName, "");
assert.equal(state.username, "");
assert.equal(state.password, "");
assert.equal(state.currentLoginField, 0);
assert.equal(state.loginWithToken, false);
assert.deepEqual(anotherServer.getRememberedLogin(), { username: "Other", token: "other-token" });

// The removed Remember Login plugin's password is filled in once, with "Remember username" ticked.
store.set("osrs.plugin.remember_login.v1", JSON.stringify({ enabled: true, username: "Zezima", password: "secret" }));
resetClientPreferencesCache();
const migrated = new LoginState();
assert.equal(migrated.username, "Zezima");
assert.equal(migrated.password, "secret");
assert.equal(migrated.rememberUsername, true);
migrated.clearLegacyRememberedPassword();
assert.equal(store.has("osrs.plugin.remember_login.v1"), false);

assert.notEqual(LOGIN_FLAG_TOKEN, LOGIN_FLAG_REMEMBER);

const defaultServerEnv = {
    address: process.env.REACT_APP_DEFAULT_SERVER_ADDRESS,
    name: process.env.REACT_APP_DEFAULT_SERVER_NAME,
    secure: process.env.REACT_APP_DEFAULT_SERVER_SECURE,
};
process.env.REACT_APP_DEFAULT_SERVER_ADDRESS = "pc.example.ts.net:8443/game";
process.env.REACT_APP_DEFAULT_SERVER_NAME = "TSPS";
process.env.REACT_APP_DEFAULT_SERVER_SECURE = "true";
(globalThis as any).window.location.hostname = "pc.example.ts.net";
store.set(
    "osrs:clientPreferences",
    JSON.stringify({
        version: 1,
        lastServer: { name: "TSPS", address: "pc.example.ts.net:8443", secure: true },
        rememberedLogins: {
            "pc.example.ts.net:8443": { username: "Zezima", token: "old-path-token" },
        },
    }),
);
resetClientPreferencesCache();
const migratedServer = new LoginState();
assert.equal(migratedServer.serverAddress, "pc.example.ts.net:8443/game");
assert.deepEqual(migratedServer.getRememberedLogin(), { username: "Zezima", token: "old-path-token" });
assert.equal(
    JSON.parse(store.get("osrs:clientPreferences")!).lastServer.address,
    "pc.example.ts.net:8443/game",
);
assert.deepEqual(
    JSON.parse(store.get("osrs:clientPreferences")!).rememberedLogins,
    { "pc.example.ts.net:8443/game": { username: "Zezima", token: "old-path-token" } },
);

store.set(
    "osrs:clientPreferences",
    JSON.stringify({
        version: 1,
        lastServer: { name: "TSPS", address: "pc.example.ts.net:8443", secure: true },
        rememberedLogins: {
            "pc.example.ts.net:8443": { username: "Old", token: "old-path-token" },
            "pc.example.ts.net:8443/game": { username: "Current", token: "current-path-token" },
        },
    }),
);
resetClientPreferencesCache();
const existingPathLogin = new LoginState();
assert.deepEqual(existingPathLogin.getRememberedLogin(), {
    username: "Current",
    token: "current-path-token",
});
assert.deepEqual(
    JSON.parse(store.get("osrs:clientPreferences")!).rememberedLogins,
    {
        "pc.example.ts.net:8443": { username: "Old", token: "old-path-token" },
        "pc.example.ts.net:8443/game": { username: "Current", token: "current-path-token" },
    },
);

process.env.REACT_APP_DEFAULT_SERVER_ADDRESS = "game.example:8443/game?world=1";
for (const address of [
    "game.example:8443/?world=2",
    "game.example:8443?world=2",
    "game.example:8443/#world=2",
    "game.example:8443#world=2",
]) {
    const rememberedLogin = { username: "World", token: "world-token" };
    store.set(
        "osrs:clientPreferences",
        JSON.stringify({
            version: 1,
            lastServer: { name: "TSPS", address, secure: true },
            rememberedLogins: { [address]: rememberedLogin },
        }),
    );
    resetClientPreferencesCache();
    const routedWorld = new LoginState();
    assert.equal(routedWorld.serverAddress, address);
    assert.deepEqual(routedWorld.getRememberedLogin(), rememberedLogin);
    const preferences = JSON.parse(store.get("osrs:clientPreferences")!);
    assert.equal(preferences.lastServer.address, address);
    assert.deepEqual(preferences.rememberedLogins, { [address]: rememberedLogin });
}

for (const [key, value] of Object.entries(defaultServerEnv)) {
    const envKey = `REACT_APP_DEFAULT_SERVER_${key.toUpperCase()}`;
    if (value === undefined) delete process.env[envKey];
    else process.env[envKey] = value;
}
console.log("remembered login: ok");

async function worldNameMetadata() {
    const originalFetch = globalThis.fetch;
    try {
        const state = new LoginState();
        state.serverAddress = "solar.example:43594";
        state.serverSecure = true;
        state.serverTransport = "websocket";
        state.serverSignalUrl = undefined;
        state.serverWorldId = undefined;
        let requested = "";
        globalThis.fetch = (async url => {
            requested = String(url);
            return { ok: true, json: async () => ({ name: "Solaris RSPS", flags: 0x801 }) } as Response;
        }) as typeof fetch;
        updateClientPreferences({ lastServer: undefined });
        await state.refreshServerName();
        assert.equal(requested, "https://solar.example:43594/api/world-info");
        assert.equal(state.serverName, "Solaris RSPS");
        assert.equal(state.serverWorldFlags, 0x801, "the world type picks the title logo (0x800: logo_hcmain)");
        assert.equal(getClientPreference("lastServer"), undefined, "a refreshed default world is not saved as a choice");
        state.saveLastServer();
        state.serverTransport = "webrtc";
        state.serverSignalUrl = "wss://relay.example/signal";
        state.serverWorldId = "solar";
        globalThis.fetch = (async url => {
            requested = String(url);
            return { ok: true, json: async () => ({ worlds: [{ worldId: "solar", name: "Browser Solaris" }] }) } as Response;
        }) as typeof fetch;
        await state.refreshServerName();
        assert.equal(requested, "https://relay.example/worlds");
        assert.equal(state.serverName, "Browser Solaris");
        assert.equal(getClientPreference("lastServer")?.name, "Browser Solaris", "a chosen world remembers its refreshed name");
        let reply!: (value: Response) => void;
        globalThis.fetch = (() => new Promise<Response>(resolve => { reply = resolve; })) as typeof fetch;
        const pending = state.refreshServerName();
        state.serverWorldId = "another-world";
        reply({ ok: true, json: async () => ({ worlds: [{ worldId: "solar", name: "Stale world" }] }) } as Response);
        await pending;
        assert.equal(state.serverName, "Browser Solaris", "stale metadata cannot rename the next selection");
        for (const name of ["<col=ff0000>World", "x".repeat(65), "", "bad\nname"]) {
            globalThis.fetch = (async () => ({ ok: true, json: async () => ({ worlds: [{ worldId: "another-world", name }] }) })) as typeof fetch;
            await state.refreshServerName();
            assert.equal(state.serverName, "Browser Solaris", "invalid metadata retains the fallback");
        }
        globalThis.fetch = (async () => { throw new Error("offline or older server"); }) as typeof fetch;
        await state.refreshServerName();
        assert.equal(state.serverName, "Browser Solaris");
        console.log("pre-login world name metadata: ok");
    } finally { globalThis.fetch = originalFetch; }
}
void worldNameMetadata().catch(error => { console.error(error); process.exitCode = 1; });
