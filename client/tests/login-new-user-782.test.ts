import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { LoginIndex } from "../game/login/GameState";
import { LoginErrorCode } from "../game/login/LoginNetworkState";
import { LoginState } from "../game/login/LoginState";

const store = new Map<string, string>();
const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
};
(globalThis as any).window = { localStorage, location: { hostname: "localhost" } };
(globalThis as any).localStorage = localStorage;

const responses = (state: LoginState) => [state.response0, state.response1, state.response2, state.response3];

// #782: New User did nothing. There's no sign-up: a name nobody has yet makes the account at login.
async function main() {
    const state = new LoginState();
    state.username = "Zezima";
    state.password = "secret";
    state.promptNewAccount();
    assert.equal(state.loginIndex, LoginIndex.LOGIN_FORM);
    assert.equal(state.username, "", "a new account starts from an empty form");
    assert.equal(state.password, "");
    assert.equal(state.currentLoginField, 0, "typing starts in the username");
    assert.deepEqual(responses(state), ["Enter your username & password.", "A new name makes a new account.", "", ""]);

    (globalThis as any).self = globalThis;
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = await import("../game/OsrsClient");
    const client: any = Object.assign(Object.create(OsrsClient.prototype), {
        loginState: new LoginState(),
        updateGameState() {},
    });
    client.loginState.username = "Zezima";
    assert.equal(client.processLoginAction({ type: "new_user" }), "new_user");
    assert.equal(client.loginState.loginIndex, LoginIndex.LOGIN_FORM, "New User opens the login form");
    assert.equal(client.loginState.username, "");
    assert.equal(client.loginState.response1, "A new name makes a new account.");
    assert.equal(client.processLoginAction({ type: "cancel" }), "cancel");
    assert.equal(client.loginState.loginIndex, LoginIndex.WELCOME);
    assert.equal(client.processLoginAction({ type: "existing_user" }), "existing_user");
    assert.equal(client.loginState.username, "Zezima", "Existing User keeps the remembered name, after New User too");
    assert.deepEqual(responses(client.loginState), ["", "Enter your username & password.", "", ""]);

    // Code 16, too many wrong passwords: live's first line, then live's own lines for waiting.
    client.handleLoginError(LoginErrorCode.TOO_MANY_INCORRECT);
    assert.equal(client.loginState.loginIndex, LoginIndex.TRY_AGAIN);
    assert.deepEqual(responses(client.loginState), ["", "Too many login attempts.", "Please wait a few minutes", "before trying again."]);

    // Code 24: a character with progress staff still have to restore (docs/player-saves.md).
    client.handleLoginError(LoginErrorCode.PROFILE_ERROR);
    assert.equal(client.loginState.loginIndex, LoginIndex.TRY_AGAIN);
    assert.deepEqual(responses(client.loginState), ["", "Your character is being restored.", "Please contact staff.", ""]);
    console.log("New User opens the login form; codes 16 and 24 say what to do");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
