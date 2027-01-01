// All Settings 172, 175 and 178: the client's tick starts the cache's own scripts when the hovered tile, the player's tile or
// the destination changes, and each moves its highlight. The scripts, the handlers and the tick are the real ones.
import assert from "node:assert/strict";
import "./register-render-assets";
import { ClientState } from "../game/ClientState";
import { EntityOverlayManager } from "../game/highlights/EntityOverlayManager";
import { ModelHighlightManager } from "../game/highlights/ModelHighlightManager";
import { TileHighlightManager } from "../game/highlights/TileHighlightManager";
import { TileTriggers } from "../game/highlights/TileTriggers";
import { clientOwnedOps } from "../game/menu/ClientOwnedOps";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

(globalThis as any).self = globalThis;
const { OsrsClient } = require("../game/OsrsClient");

const DESKTOP_ROOT = 161, MOBILE_ROOT = 601;
const LOGIN = 4743; // gives the highlights their style, from the login script 876
const HOVERED = { varbit: 12977, slot: 5 }, CURRENT = { varbit: 12978, slot: 3 }, DESTINATION = { varbit: 12979, slot: 4 };
const DESTINATION_ROW = 5210; // what the row's own listener runs as it is ticked
const NONE: string[] = [];

const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const tiles = new TileHighlightManager();
const own = { tileX: 3222, tileY: 3218 }; // where the server has the player
const drawn = { x: 3222, y: 3218 }; // where they are drawn, which follows
let loggedIn = true;
const client: any = {
    modelHighlightManager: new ModelHighlightManager(),
    entityOverlayManager: new EntityOverlayManager(),
    tileHighlightManager: tiles,
    minimenuBlockModes: [],
    settings: { tapToDrop: false },
    varManager: vars,
    npcTypeLoader: vm.context.npcTypeLoader,
    cs2Vm: vm,
    selectedSceneTile: undefined,
    transmitCycles: { cycleCntr: 0 },
    friendLoginUpdates: { drain: () => [] },
    isLoggedIn: () => loggedIn,
    getControlledPlayerMovementTile: () => own,
    updateSoundListener() {}, processWidgetTransmits() {}, processWidgetTimers() {}, processScriptEvents() {},
};
client.tileTriggers = new TileTriggers(client);
(manager as any).osrsClient = client;
Object.assign(vm.context, {
    configureTileHighlight: tiles.configure.bind(tiles), setTileHighlight: tiles.set.bind(tiles),
    removeTileHighlight: tiles.remove.bind(tiles), clearTileHighlights: tiles.clear.bind(tiles), hasTileHighlight: tiles.has.bind(tiles),
    getPlayerLocalX: () => drawn.x, getPlayerLocalY: () => drawn.y, getPlayerPlane: () => ClientState.plane,
});

/** One client tick. */
const tick = () => {
    OsrsClient.prototype.runClientTicks.call(client, 1);
    assert.equal(vm.lastError, null, `a script failed: ${vm.lastError}`);
};
const lit = ({ slot }: { slot: number }) => tiles.getRenderEntries().filter((entry) => entry.slot === slot).map((entry) => `${entry.x},${entry.y},${entry.plane}`);
const login = (...on: { varbit: number }[]) => {
    for (const { varbit } of [HOVERED, CURRENT, DESTINATION]) vars.setVarbit(varbit, on.some((row) => row.varbit === varbit) ? 1 : 0);
    vm.runScriptEvent(createScriptEvent({ args: [LOGIN] }), 200000);
};
const walkTo = (x: number, y: number) => { ClientState.destinationWorldX = x; ClientState.destinationWorldY = y; };
const stepTo = (tileX: number, tileY: number) => Object.assign(own, { tileX, tileY });

manager.setRootInterface(DESKTOP_ROOT);

// All three off: nothing is drawn, whatever moves.
login();
client.selectedSceneTile = { tileX: 3230, tileY: 3230, plane: 0 };
walkTo(3225, 3218);
stepTo(3223, 3218);
tick();
assert.deepEqual([lit(HOVERED), lit(CURRENT), lit(DESTINATION)], [NONE, NONE, NONE], "off");
walkTo(0, 0);
stepTo(3222, 3218);
tick();

// The hovered tile.
login(HOVERED);
client.selectedSceneTile = { tileX: 3231, tileY: 3230, plane: 0 };
tick();
assert.deepEqual(lit(HOVERED), ["3231,3230,0"]);
client.selectedSceneTile = { tileX: 3232, tileY: 3230, plane: 1 };
tick();
assert.deepEqual(lit(HOVERED), ["3232,3230,1"], "it follows the mouse, also onto another floor");
client.selectedSceneTile = undefined;
tick();
assert.deepEqual(lit(HOVERED), NONE, "no tile under the mouse");
assert.deepEqual([lit(CURRENT), lit(DESTINATION)], [NONE, NONE], "the other two stay off");

// The current tile: where the server has the player, before they are drawn there.
login(CURRENT);
assert.deepEqual(lit(CURRENT), ["3222,3218,0"]);
stepTo(3224, 3218);
tick();
assert.deepEqual(lit(CURRENT), ["3224,3218,0"], "a step ahead of the drawn player");
drawn.x = 3224;
tick();
assert.deepEqual(lit(CURRENT), ["3224,3218,0"], "and still there as they arrive");
ClientState.plane = 1;
tick();
assert.deepEqual(lit(CURRENT), ["3224,3218,1"], "up a ladder");
ClientState.plane = 0;
tick();

// The destination.
login(DESTINATION);
walkTo(3228, 3218);
tick();
assert.deepEqual(lit(DESTINATION), ["3228,3218,0"]);
stepTo(3226, 3218);
tick();
assert.deepEqual(lit(DESTINATION), ["3228,3218,0"], "it stays on the way there");
walkTo(3226, 3222);
tick();
assert.deepEqual(lit(DESTINATION), ["3226,3222,0"], "a new click moves it");
walkTo(0, 0);
tick();
assert.deepEqual(lit(DESTINATION), NONE, "the walk has ended");
walkTo(3226, 3218);
tick();
assert.deepEqual(lit(DESTINATION), NONE, "a click on the player's own tile marks nothing");
walkTo(0, 0);
tick();

// Ticked during a walk it shows at once; without a walk there is nothing to show.
const tickRow = (on: boolean) => {
    vars.setVarbit(DESTINATION.varbit, on ? 1 : 0);
    vm.runScriptEvent(createScriptEvent({ args: [DESTINATION_ROW] }), 200000);
    tick();
};
tickRow(false);
walkTo(3229, 3218);
tick();
assert.deepEqual(lit(DESTINATION), NONE, "off during a walk");
tickRow(true);
assert.deepEqual(lit(DESTINATION), ["3229,3218,0"], "ticked during a walk");
tickRow(false);
assert.deepEqual(lit(DESTINATION), NONE, "unticked");
walkTo(0, 0);
tickRow(true);
assert.deepEqual(lit(DESTINATION), NONE, "ticked without a walk");

// Another login: the same tiles count as new.
login(HOVERED, CURRENT, DESTINATION);
client.selectedSceneTile = { tileX: 3240, tileY: 3240, plane: 0 };
walkTo(3230, 3218);
tick();
for (const { slot } of [HOVERED, CURRENT, DESTINATION]) tiles.clear(slot);
tick();
assert.deepEqual([lit(HOVERED), lit(CURRENT), lit(DESTINATION)], [NONE, NONE, NONE], "nothing moved, so no script ran");
loggedIn = false;
tick();
loggedIn = true;
tick();
assert.deepEqual([lit(HOVERED), lit(CURRENT), lit(DESTINATION)], [["3240,3240,0"], ["3226,3218,0"], ["3230,3218,0"]]);

// A tile option's own target ("Mark tile") is left alone.
const target = { packed: 1 };
clientOwnedOps.tileTarget = target;
client.selectedSceneTile = { tileX: 3241, tileY: 3240, plane: 0 };
tick();
assert.equal(clientOwnedOps.tileTarget, target);
clientOwnedOps.tileTarget = undefined;

// The mobile client has the player's own tile and the destination, and no hovered tile (scripts 100 and 1445).
manager.setRootInterface(MOBILE_ROOT);
for (const { slot } of [HOVERED, CURRENT, DESTINATION]) tiles.clear(slot);
login(HOVERED, CURRENT, DESTINATION);
client.selectedSceneTile = { tileX: 3242, tileY: 3240, plane: 0 };
walkTo(3231, 3218);
stepTo(3227, 3218);
tick();
assert.deepEqual([lit(HOVERED), lit(CURRENT), lit(DESTINATION)], [NONE, ["3227,3218,0"], ["3231,3218,0"]], "mobile");
console.log("tile highlight settings passed");
process.exit(0);
