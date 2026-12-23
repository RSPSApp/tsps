import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { WebSocket, WebSocketServer } from "../../server/node_modules/ws";
(globalThis as any).WebSocket = WebSocket;
import { decodeClientPacket, encodeLoginResponse, encodeWelcome } from "../../server/dist/net/protocol/ClientProtocol";
import { LoginIndex } from "../game/login/GameState";
import { LoginState } from "../game/login/LoginState";
import { getClientPreference, onClientPreferencesChangedElsewhere, setClientPreference } from "../game/preferences";
import {
    LOGIN_FLAG_RECONNECT,
    LOGIN_FLAG_REMEMBER,
    LOGIN_FLAG_SESSION,
    LOGIN_FLAG_TOKEN,
} from "../network/serverConnection/constants";
import { sendLogin, subscribeLoginResponse, suppressReconnection } from "../network/serverConnection/login";
import { state } from "../network/serverConnection/state";
import { VarManager } from "../rs/config/vartype/VarManager";

// OsrsClient pulls in the renderer: PicoGL reads `self` as it loads, the shaders are text and the images are not needed.
(globalThis as any).self = globalThis;
const extensions = createRequire(__filename).extensions as any;
extensions[".glsl"] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
for (const image of [".jpg", ".png", ".webp", ".gif"]) extensions[image] = () => {};

const PREFS = "osrs:clientPreferences";
const store = new Map<string, string>();
const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
};
const tab = Object.assign(new EventTarget(), { localStorage, location: { hostname: "localhost" } });
(globalThis as any).window = tab;
(globalThis as any).localStorage = localStorage;

const newVars = () => new VarManager({ load: () => undefined, getCount: () => 0 } as any, { load: () => ({ persist: false }), getCount: () => 3 } as any);

/** Issue 782: another tab's write survives this tab's, and this tab sees it. */
async function twoTabs(): Promise<void> {
    const { OsrsClient } = await import("../game/OsrsClient");
    const login = new LoginState();
    login.rememberLogin("Rvb1", "one");
    const key = Object.keys(getClientPreference("rememberedLogins"))[0];
    const other = JSON.parse(store.get(PREFS)!);
    other.rememberedLogins = { [key]: { username: "Rvb2", token: "two" } };
    other.wasdCamera = true;
    store.set(PREFS, JSON.stringify(other));

    setClientPreference("titleMusicDisabled", true);
    const saved = JSON.parse(store.get(PREFS)!);
    assert.deepEqual(saved.rememberedLogins, other.rememberedLogins, "the other tab's login is kept");
    assert.equal(saved.wasdCamera, true);
    assert.equal(saved.titleMusicDisabled, true);
    login.reset();
    assert.equal(login.loginIndex, LoginIndex.WELCOME_DISPLAY_NAME);
    assert.equal(login.displayName, "Rvb2", "Play Now names the account it logs in to");

    // This tab (Rvb1) reconnecting neither replaces nor drops the other tab's login.
    login.username = "Rvb1";
    const accepted = (token: string | undefined, flags: number) => {
        login.password = "typed";
        OsrsClient.prototype.onLoginAccepted.call({ loginState: login, varManager: newVars() } as any, token, login.username, flags);
        assert.equal(login.password, "", "the typed password is dropped once the login is accepted");
        return login.getRememberedLogin();
    };
    assert.deepEqual(accepted("new", LOGIN_FLAG_TOKEN | LOGIN_FLAG_RECONNECT), { username: "Rvb2", token: "two" });
    assert.deepEqual(accepted(undefined, LOGIN_FLAG_TOKEN | LOGIN_FLAG_SESSION | LOGIN_FLAG_RECONNECT), { username: "Rvb2", token: "two" });
    login.username = "Rvb2";
    assert.deepEqual(accepted("three", LOGIN_FLAG_TOKEN | LOGIN_FLAG_RECONNECT), { username: "Rvb2", token: "three" }, "its own entry is renewed");
    login.forgetRememberedLogin();
    assert.equal(accepted("session", LOGIN_FLAG_SESSION), undefined, "a session token is never stored");
    assert.deepEqual(accepted("four", LOGIN_FLAG_REMEMBER), { username: "Rvb2", token: "four" });

    // The server no longer knows the session (it restarted): the form asks for the password.
    const refused = (flags: number) => {
        state.sessionLoginFlags = flags;
        login.loginWithToken = false;
        const client = { loginState: login, updateGameState() {} };
        OsrsClient.prototype.handleLoginError.call(client as any, 3);
        return [login.loginIndex, login.response1];
    };
    assert.deepEqual(refused(LOGIN_FLAG_TOKEN | LOGIN_FLAG_SESSION | LOGIN_FLAG_RECONNECT), [LoginIndex.LOGIN_FORM, "Your session has ended."]);
    assert.deepEqual(refused(LOGIN_FLAG_SESSION), [LoginIndex.INVALID_CREDENTIALS, "Incorrect username or password."]);
    state.sessionLoginFlags = 0;

    let changes = 0;
    const unsubscribe = onClientPreferencesChangedElsewhere(() => changes++);
    const changed = (key: string | null) => tab.dispatchEvent(Object.assign(new Event("storage"), { key }));
    changed(PREFS);
    changed("something-else");
    changed(null);
    unsubscribe();
    changed(PREFS);
    assert.equal(changes, 2);
}

/**
 * A dropped session logs back in with the server's token, flagged as a reconnect, not the password.
 * It is a new login: the varps of the lost one are gone before the server sends its own.
 */
async function reconnect(): Promise<void> {
    const { OsrsClient } = await import("../game/OsrsClient");
    const PRAYERS = 83, OTHER = 84;
    const varManager = newVars();
    const varpsAtLogin: number[][] = [];
    const unsubscribe = subscribeLoginResponse((response) => {
        const client = { loginState: new LoginState(), varManager };
        OsrsClient.prototype.onLoginAccepted.call(client as any, response.loginToken, response.displayName, state.sessionLoginFlags);
        varpsAtLogin.push([varManager.getVarp(PRAYERS), varManager.serverValues[PRAYERS], varManager.getVarp(OTHER)]);
        // Protect from Melee turned on, and an unsaved varp, before the connection drops.
        varManager.setServerVarp(PRAYERS, 16384);
        varManager.setServerVarp(OTHER, 7);
        varManager.setVarcInt(1, 5);
        if (varpsAtLogin.length === 2) twice();
    });
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await once(server, "listening");
    const logins: any[] = [];
    let twice!: () => void;
    const done = new Promise<void>((resolve) => { twice = resolve; });
    server.on("connection", (socket) => {
        socket.send(encodeWelcome(600, Date.now()));
        socket.on("message", (bytes) => {
            const packet: any = decodeClientPacket(Buffer.from(bytes as any));
            if (packet.type !== "login") return;
            logins.push(packet);
            socket.send(encodeLoginResponse(true, -1, "", "Rvb1", "session-token"));
            if (logins.length === 1) setTimeout(() => socket.terminate(), 50);
        });
    });
    state.autoSendHandshake = false;
    state.webRtcConfig = null;
    state.lastUrl = `ws://127.0.0.1:${(server.address() as any).port}`;
    await sendLogin("Rvb1", "hunter22", 241, LOGIN_FLAG_SESSION);
    await done;
    assert.equal(logins[0].password, "hunter22");
    assert.equal(logins[0].flags, LOGIN_FLAG_SESSION);
    assert.equal(logins[1].password, "session-token");
    assert.equal(logins[1].flags, LOGIN_FLAG_TOKEN | LOGIN_FLAG_SESSION | LOGIN_FLAG_RECONNECT);
    assert.equal(state.sessionPassword, "session-token", "the password is no longer held");
    assert.deepEqual(varpsAtLogin, [[0, 0, 0], [0, 0, 0]], "a reconnect starts with no varp of the lost session");
    assert.equal(varManager.getVarcInt(1), 5, "varcs are the client's own and stay");
    unsubscribe();
    suppressReconnection();
    state.socket?.close();
    server.close();
}

async function main(): Promise<void> {
    await twoTabs();
    await reconnect();
}
main().then(
    () => { console.log("session reconnect: ok"); process.exit(0); },
    (error) => { console.error(error); process.exit(1); },
);
