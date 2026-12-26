import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { LoginState } from "../game/login/LoginState";
import { takeUrlLogin } from "../game/login/urlLogin";

(globalThis as any).localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

function open(address: string): any {
    const page: any = { localStorage: (globalThis as any).localStorage, location: new URL(address) };
    page.history = { replaceState: (_state: unknown, _title: string, url: string) => { page.location = new URL(url); } };
    (globalThis as any).window = page;
    return page;
}

const LOGIN = { username: "Zezima", password: "secret12" };
const QUERY = "username=Zezima&password=secret12";

async function main() {
    for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "world.localhost", "LOCALHOST"]) {
        const page = open(`http://${host}/play?renderer=webgl&${QUERY}#top`);
        assert.deepEqual(takeUrlLogin(), LOGIN, host);
        assert.equal(page.location.search, "?renderer=webgl", host);
        assert.equal(page.location.hash, "#top", host);
    }
    for (const host of ["rsps.app", "localhost.example.com", "notlocalhost", "127.0.0.1.example.com", "192.168.1.5:3000"]) {
        const page = open(`https://${host}/play?renderer=webgl&${QUERY}`);
        assert.equal(takeUrlLogin(), undefined, host);
        assert.equal(page.location.search, "?renderer=webgl", `${host}: both leave the address`);
    }
    const half = open("http://localhost:3000/?password=secret12");
    assert.equal(takeUrlLogin(), undefined);
    assert.equal(half.location.search, "", "one without the other leaves the address too");

    // The client takes the login as it starts and uses it once, when loading is done.
    const page = open(`http://localhost:3000/?${QUERY}`);
    (globalThis as any).self = globalThis;
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = await import("../game/OsrsClient");
    assert.equal(page.location.search, "", "the address is clean before loading starts");
    const sent: object[] = [];
    const client: any = Object.assign(Object.create(OsrsClient.prototype), {
        loginState: new LoginState(),
        prepareLoginScreen: async () => {},
        updateGameState() {},
        sendLoginRequest() { sent.push({ username: this.loginState.username, password: this.loginState.password }); },
    });
    client.tryAutoLogin();
    client.tryAutoLogin();
    assert.deepEqual(sent, [LOGIN]);
    console.log("a login in the page address works on this computer only and never stays there");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
