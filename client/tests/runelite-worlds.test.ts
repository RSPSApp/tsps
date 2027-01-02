import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, mock, test } from "node:test";
import { WorldType } from "@runelite/api/WorldType";
import { WorldService } from "@runelite/client/game/WorldService";
import * as WorldUtil from "@runelite/client/util/WorldUtil";
import { GameState } from "../game/login/GameState";
import { LoginState } from "../game/login/LoginState";
import type { ServerListEntry } from "../game/login/renderer/types";
import { GameStateMachine } from "../game/state/GameStateMachine";
import { VARBIT_WORLDSWITCHER_FAVOURITE_1, WorldSwitcher, worldKey } from "../game/worldswitcher/WorldSwitcher";
import { WorldRegion } from "../runelite/http/api/worlds/WorldRegion";
import { WorldType as ListedWorldType } from "../runelite/http/api/worlds/WorldType";
import { ClientImpl } from "../runelite/impl/ClientImpl";

// The worlds a plugin gets, from the World Switcher's own list, and a hop through its rows.

const SWITCHER = 69, LOGOUT = 182;
const world = (name: string, playerCount: number | null, location?: string, number?: number): ServerListEntry =>
    ({ name, address: `${name.toLowerCase()}.example`, secure: true, playerCount, maxPlayers: 2047, location, number });

let OsrsClient: any, client: any, api: ClientImpl, servers: ServerListEntry[], loaded: boolean, mounted: number, done: string[], answer: () => void;
/** What the account's favourite is kept as, and the scripts' varbits. */
let kept: string | null, varbits: Map<number, number>;
const settle = () => new Promise((resolve) => setImmediate(resolve));
before(async () => {
    (globalThis as any).self = globalThis;
    require.extensions[".glsl"] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module: any, file: string) => { module.exports = file; };
    ({ OsrsClient } = await import("../game/OsrsClient"));
});

beforeEach(() => {
    servers = [world("Oslo", 12, "Oslo", 7), world("Paris", 0, "Dallas 8", 3), world("Delft", null, "nl"), world("Silent", -1, "London", 5)];
    loaded = true;
    kept = null;
    varbits = new Map();
    mounted = LOGOUT;
    done = [];
    client = Object.assign(Object.create(OsrsClient.prototype), {
        stateMachine: new GameStateMachine(),
        loginState: { hideWorldList: false, serverAddress: "paris.example", serverSecure: true, serverTransport: "websocket", serverWorldFlags: 1 << 29 | 1 << 26 },
        processLoginAction: (action: any) => done.push(`${action.type} ${action.index}`),
    });
    client.worldSwitcher = new WorldSwitcher({
        servers: () => servers, current: () => client.loginState, listLoaded: () => loaded,
        // As the login screen's: what it had doesn't count until the answers are in.
        refreshList: () => { done.push("ask"); loaded = false; return new Promise<void>((resolve) => { answer = () => { loaded = true; resolve(); }; }); },
        mountedGroup: () => mounted, mountSwitcher: () => { mounted = SWITCHER; }, showLogoutTab: () => done.push("tab"), rebuild: () => done.push("rebuild"),
        playSound: (id: number) => done.push(`sound ${id}`), switchToServer: (index: number, confirmed: boolean) => done.push(`hop ${index} ${confirmed}`),
        account: () => "", load: () => kept, save() {}, getVarbit: (id: number) => varbits.get(id) ?? 0, setVarbit: (id: number, value: number) => varbits.set(id, value),
    } as any);
    client.stateMachine.transition(GameState.LOGGED_IN, true);
    api = new ClientImpl(client);
});
const service = () => new WorldService(client.worldSwitcher, () => client.isLoggedIn());

test("the worlds are the World Switcher's, by number", () => {
    const worlds = service().getWorlds()!;
    assert.deepEqual(worlds.getWorlds().map((one) => [one.getId(), one.getActivity(), one.getAddress(), one.getPlayers(), one.getRegion()?.getAlpha2()]), [
        [1, "Delft", "delft.example", -1, "NL"],
        [3, "Paris", "paris.example", 0, "US"],
        [5, "Silent", "silent.example", 0, "GB"],
        [7, "Oslo", "oslo.example", 12, undefined],
    ]);
    assert.equal(worlds.findWorld(7)?.getActivity(), "Oslo");
    assert.equal(worlds.findWorld(2), null);
    assert.equal(worlds.findWorld(api.getWorld())?.getActivity(), "Paris");
    assert.equal(worlds.findWorld(7)!.getRegion(), null);
});

test("their types have the list's names, and turn into the client's", () => {
    const here = service().getWorlds()!.findWorld(3)!.getTypes();
    assert.deepEqual([...here], ["MEMBERS", "TOURNAMENT", "DEADMAN"]);
    assert.deepEqual([...WorldUtil.toWorldTypes(here)], [WorldType.MEMBERS, WorldType.TOURNAMENT_WORLD, WorldType.DEADMAN]);
    assert.deepEqual([...WorldUtil.toWorldTypes(ListedWorldType.fromMask(-1))], [...WorldType.fromMask(-1)]);
    assert.deepEqual([...WorldUtil.toWorldTypes([])], []);
    const bits = { MEMBERS: 0, PVP: 2, BOUNTY: 5, PVP_ARENA: 6, SKILL_TOTAL: 7, QUEST_SPEEDRUNNING: 8, HIGH_RISK: 10, HARDCORE_MAIN: 11, LAST_MAN_STANDING: 14,
        BETA_WORLD: 16, LEGACY_ONLY: 22, EOC_ONLY: 23, NOSAVE_MODE: 25, TOURNAMENT: 26, FRESH_START_WORLD: 27, DEADMAN: 29, SEASONAL: 30 };
    for (const [type, bit] of Object.entries(bits)) assert.deepEqual([...ListedWorldType.fromMask(1 << bit)], [type]);
});

test("regions go by the game's numbers", () => {
    assert.deepEqual(WorldRegion.values().map((region) => `${region.getId()} ${region.getAlpha2()} ${region.getAlpha3()}`), ["0 US USA", "1 GB GBR", "2 CA CAN",
        "3 AU AUS", "4 NL NLD", "5 SE SWE", "6 FI FIN", "7 DE DEU", "8 BR BRA", "9 JP JPN", "10 SG SGP", "12 ZA ZAF"]);
    assert.equal(WorldRegion.fromLocationId(-1), null);
    for (const region of WorldRegion.values()) assert.equal(WorldRegion.fromLocationId(region.getId()), region);
    assert.equal(WorldRegion.SOUTH_AFRICA.getAlpha2(), "ZA");
});

test("the worlds are asked once, and again when the list is old and read in the game", async () => {
    loaded = false;
    mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
    try {
        const worlds = service();
        assert.deepEqual(done, ["ask"]);
        assert.equal(worlds.getWorlds(), null, "no answers yet");
        assert.deepEqual(done, ["ask"]);
        answer();
        await settle();
        assert.equal(worlds.getWorlds()!.getWorlds().length, 4);
        servers[0].playerCount = 13;
        assert.equal(worlds.getWorlds()!.findWorld(7)!.getPlayers(), 13, "always as the list is now");
        mock.timers.tick(10 * 60 * 1000 - 1);
        worlds.getWorlds();
        assert.deepEqual(done, ["ask"]);
        mock.timers.tick(1);
        client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
        worlds.getWorlds();
        assert.deepEqual(done, ["ask"]);
        client.stateMachine.transition(GameState.LOGGED_IN, true);
        assert.equal(worlds.getWorlds()!.getWorlds().length, 4, "the old list, until the answers are in");
        worlds.getWorlds();
        assert.deepEqual(done, ["ask", "ask"]);
    } finally {
        mock.timers.reset();
    }
});

test("where the player may not see the list, there is only their own world, and no other is asked", () => {
    client.loginState.hideWorldList = true;
    loaded = false;
    assert.deepEqual(service().getWorlds()!.getWorlds().map((one) => one.getActivity()), ["Paris"]);
    assert.deepEqual(done, []);
});

test("until the world has said whether its list may be seen, no list is given and no world asked", async () => {
    for (const hide of [true, false]) {
        done = [];
        let say!: (hide: boolean) => void;
        client.loginRenderer = { loginAppearancePending: true, refreshClientBackground: (settings: any) => new Promise<void>((resolve) => {
            settings(undefined, false);
            say = (hidden) => { settings(undefined, hidden); client.loginRenderer.loginAppearancePending = false; resolve(); };
        }) };
        Object.assign(client.loginState, { hideWorldList: false, worldListPending: false, refreshServerName: async () => {}, isDeploymentServer: () => true });
        client.updateWorldListButtons = () => {};
        client.runeLite = { pluginManager: { setWorldProfile() {} } };
        client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
        const ready = client.prepareLoginScreen(), worlds = service(), target = api.createWorld();
        target.setId(7);
        api.changeWorld(target);
        target.setId(3);
        api.changeWorld(target);
        assert.deepEqual([worlds.getWorlds(), client.worldSwitcher.listed().length, done], [null, 1, []], "not even the one it is on");
        say(hide);
        await ready;
        assert.deepEqual(done, hide ? [] : ["ask"]);
        if (!hide) answer();
        await settle();
        assert.equal(worlds.getWorlds()!.getWorlds().length, hide ? 1 : 4);
    }
    done = [];
    await client.prepareLoginScreen.call(Object.assign(Object.create(client), { loginRenderer: { refreshClientBackground: async () => {} } }));
    assert.deepEqual(done, [], "nobody waits for the list this time");
    assert.equal(new LoginState().worldListPending, true, "from the start");
    client.loginRenderer.loginAppearancePending = true;
    client.loginRenderer.refreshClientBackground = async () => {};
    await client.prepareLoginScreen();
    assert.equal(client.loginState.worldListPending, true, "another world was chosen before this one answered");
});

test("asking again keeps the list readable, and an open switcher's rows right", async () => {
    const worlds = service();
    assert.equal(worlds.getWorlds()!.getWorlds().length, 4, "the list that was there already");
    answer();
    await settle();
    assert.deepEqual(done.splice(0), ["ask"], "no rows to build while the switcher is closed");

    kept = JSON.stringify({ sort: 0, favourites: [worldKey(servers[2]), ""] });
    api.openWorldHopper();
    answer();
    await settle();
    assert.deepEqual([done.splice(0), varbits.get(VARBIT_WORLDSWITCHER_FAVOURITE_1)], [["tab", "ask", "rebuild"], 1]);
    worlds.refresh();
    servers.splice(2, 0, world("Early", 1));
    answer();
    await settle();
    assert.deepEqual([done.splice(0), varbits.get(VARBIT_WORLDSWITCHER_FAVOURITE_1)], [["ask", "rebuild"], 2], "the favourite has another number now");

    const before = api.createWorld();
    before.setId(1);
    before.setAddress("delft.example");
    api.hopToWorld(before);
    assert.deepEqual(done, [], "number 1 is another world now");
    before.setId(2);
    api.hopToWorld(before);
    assert.deepEqual(done, ["sound 2266", "hop 3 false"]);
});

test("plugins share the client's service, which waits for the first to ask for it", () => {
    const source = (file: string) => readFileSync(require.resolve(file), "utf8");
    assert.match(source("../runelite/client/RuneLite"), /provideLazy\(WorldService,/);
    for (const module of ["runelite/api/HeadIcon", "runelite/client/game/WorldService", "runelite/client/util/WorldUtil", "runelite/http/api/worlds/WorldRegion",
        "runelite/http/api/worlds/WorldType"]) assert.ok(source("../runelite/client/plugins/releaseApi.js").includes(`"${module}"`), module);
});

test("a plugin hops through the switcher, as with a click on the row", () => {
    const target = api.createWorld();
    target.setId(7);
    api.hopToWorld(target);
    assert.deepEqual(done, [], "not while it is closed");
    api.openWorldHopper();
    assert.deepEqual(done.splice(0), ["tab", "ask"]);
    api.hopToWorld(target);
    assert.deepEqual(done.splice(0), ["sound 2266", "hop 0 false"], "and the player is asked first when they want that");
    target.setId(3);
    api.hopToWorld(target);
    target.setId(99);
    api.hopToWorld(target);
    assert.deepEqual(done.splice(0), ["sound 2266"], "not to the world they are on, or one there isn't");
    client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
    target.setId(7);
    api.hopToWorld(target);
    api.openWorldHopper();
    assert.deepEqual(done, []);
});

test("a world behind a relay, whose number moved up, is not its neighbour", () => {
    // As they are without a name of their own.
    servers = ["a", "b", "c"].map((worldId) => ({ ...world("Old School RuneScape", 1, "nl"), address: "relay.example", transport: "webrtc", worldId }));
    client.loginState.serverAddress = "elsewhere.example";
    const bravo = service().getWorlds()!.getWorlds()[1];
    const target = api.createWorld();
    target.setId(bravo.getId());
    target.setAddress(bravo.getAddress());
    target.setActivity(bravo.getActivity());
    const go = () => {
        client.stateMachine.transition(GameState.LOGGED_IN, true);
        mounted = SWITCHER;
        api.hopToWorld(target);
        client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
        api.changeWorld(target);
        return done.splice(0).filter((one) => one !== "ask");
    };
    assert.deepEqual(go(), ["sound 2266", "hop 1 false", "select_server 1"]);
    servers = servers.slice(1);
    assert.deepEqual(go(), []);

    // On one that the list lacks.
    Object.assign(client.loginState, { serverAddress: "relay.example", serverTransport: "webrtc", serverWorldId: "d" });
    assert.deepEqual(service().getWorlds()!.getWorlds().map((one) => one.getAddress()), ["relay.example/b", "relay.example/c", "relay.example/d"]);
    assert.deepEqual(client.worldSwitcher.listed().map((one: any) => one.host), Array(3).fill("relay.example"), "the game's scripts read the relay's");
});

test("on the login screen a plugin chooses a listed world", () => {
    const target = api.createWorld();
    target.setId(7);
    api.changeWorld(target);
    assert.deepEqual(done, [], "not in the game");
    client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
    api.changeWorld(target);
    target.setAddress("oslo.example");
    api.changeWorld(target);
    assert.deepEqual(done.splice(0), ["select_server 0", "select_server 0"]);
    target.setAddress("elsewhere.example");
    api.changeWorld(target);
    assert.deepEqual(done, [], "the number with another address is not that world");
    target.setAddress("");
    target.setId(99);
    api.changeWorld(target);
    client.loginState.serverAddress = "hidden.example";
    target.setId(api.getWorld());
    api.changeWorld(target);
    assert.deepEqual(done, []);
});

test("a world of a plugin keeps what it is given", () => {
    const made = api.createWorld(), types = new Set<WorldType>([WorldType.PVP]);
    assert.deepEqual([made.getId(), made.getActivity(), made.getAddress(), made.getLocation(), made.getPlayerCount(), made.getTypes().size], [0, "", "", 0, 0, 0]);
    made.setId(5);
    made.setActivity("Stars");
    made.setAddress("a.example");
    made.setLocation(7);
    made.setPlayerCount(40);
    made.setTypes(types);
    types.clear();
    assert.deepEqual([made.getId(), made.getActivity(), made.getAddress(), made.getLocation(), made.getPlayerCount(), ...made.getTypes()], [5, "Stars", "a.example", 7, 40, "PVP"]);
});
