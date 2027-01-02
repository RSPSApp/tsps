import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, mock, test } from "node:test";
import { WorldType } from "@runelite/api/WorldType";
import { WorldService } from "@runelite/client/game/WorldService";
import * as WorldUtil from "@runelite/client/util/WorldUtil";
import { GameState } from "../game/login/GameState";
import type { ServerListEntry } from "../game/login/renderer/types";
import { GameStateMachine } from "../game/state/GameStateMachine";
import { WorldSwitcher } from "../game/worldswitcher/WorldSwitcher";
import { WorldRegion } from "../runelite/http/api/worlds/WorldRegion";
import { WorldType as ListedWorldType } from "../runelite/http/api/worlds/WorldType";
import { ClientImpl } from "../runelite/impl/ClientImpl";

// The worlds a plugin gets, from the World Switcher's own list, and a hop through its rows.

const SWITCHER = 69, LOGOUT = 182;
const world = (name: string, playerCount: number | null, location?: string, number?: number): ServerListEntry =>
    ({ name, address: `${name.toLowerCase()}.example`, secure: true, playerCount, maxPlayers: 2047, location, number });

let OsrsClient: any, client: any, api: ClientImpl, servers: ServerListEntry[], loaded: boolean, mounted: number, done: string[], answer: () => void;
before(async () => {
    (globalThis as any).self = globalThis;
    require.extensions[".glsl"] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module: any, file: string) => { module.exports = file; };
    ({ OsrsClient } = await import("../game/OsrsClient"));
});

beforeEach(() => {
    servers = [world("Oslo", 12, "Oslo", 7), world("Paris", 0, "Dallas 8", 3), world("Delft", null, "nl"), world("Silent", -1, "London", 5)];
    loaded = true;
    mounted = LOGOUT;
    done = [];
    client = Object.assign(Object.create(OsrsClient.prototype), {
        stateMachine: new GameStateMachine(),
        loginState: { hideWorldList: false, serverAddress: "paris.example", serverSecure: true, serverTransport: "websocket", serverWorldFlags: 1 << 29 | 1 << 26 },
        processLoginAction: (action: any) => done.push(`${action.type} ${action.index}`),
    });
    client.worldSwitcher = new WorldSwitcher({
        servers: () => servers, current: () => client.loginState, listLoaded: () => loaded,
        refreshList: () => { done.push("ask"); return new Promise<void>((resolve) => { answer = resolve; }); },
        mountedGroup: () => mounted, mountSwitcher: () => { mounted = SWITCHER; }, showLogoutTab: () => done.push("tab"), rebuild() {},
        playSound: (id: number) => done.push(`sound ${id}`), switchToServer: (index: number, confirmed: boolean) => done.push(`hop ${index} ${confirmed}`),
        account: () => "", load: () => null, save() {}, getVarbit: () => 0, setVarbit() {},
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
});

test("regions go by the game's numbers", () => {
    assert.equal(WorldRegion.fromLocationId(7), WorldRegion.GERMANY);
    assert.equal(WorldRegion.fromLocationId(-1), null);
    assert.equal(WorldRegion.values().length, 12);
    for (const region of WorldRegion.values()) assert.equal(WorldRegion.fromLocationId(region.getId()), region);
    assert.equal(WorldRegion.UNITED_KINGDOM.getAlpha3(), "GBR");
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
        await new Promise((resolve) => setImmediate(resolve));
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
    assert.deepEqual(done.splice(0), ["sound 2266", "sound 2266"], "not to the world they are on, or one there isn't");
    client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
    target.setId(7);
    api.hopToWorld(target);
    api.openWorldHopper();
    assert.deepEqual(done, []);
});

test("on the login screen a plugin chooses a listed world", () => {
    const target = api.createWorld();
    target.setId(7);
    target.setAddress("elsewhere.example");
    api.changeWorld(target);
    assert.deepEqual(done, [], "not in the game");
    client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
    api.changeWorld(target);
    assert.deepEqual(done.splice(0), ["select_server 0"], "the listed one, whatever address the plugin gives");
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
