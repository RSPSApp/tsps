// All Settings > Activities, the client's side: the cache's own scripts give the highlight slots of marked, hovered, current
// and destination tiles and of highlighted NPCs their colour when the server sends a row's varp, with the window open and at
// login, and scripts 4764 and 6686 clear the player's marks. It puts a tile in each slot itself: which tile the client draws
// as hovered, current or destination is not part of this. server/tests/settings-highlight-colours.test.cjs clicks the rows.
import assert from "node:assert/strict";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { EntityOverlayManager } from "../game/highlights/EntityOverlayManager";
import { ModelHighlightManager } from "../game/highlights/ModelHighlightManager";
import { TileHighlightManager } from "../game/highlights/TileHighlightManager";

const DESKTOP_ROOT = 161, ALL_SETTINGS = 134;
const LOGIN = 4743; // from the login script, 876
const NPC_STYLE = 6684; // the server runs it after the NPC colour
const CLEAR_TILES = 4764, CLEAR_NPCS = 6686;
const MARKS = 6; // the highlight slot of the player's own marks, on tiles and NPCs
const COLOUR = 0x102030;
const LUMBRIDGE = (3222 << 14) | 3218;

const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const tiles = new TileHighlightManager();
const models = new ModelHighlightManager();
(manager as any).osrsClient = {
    modelHighlightManager: models,
    entityOverlayManager: new EntityOverlayManager(),
    tileHighlightManager: tiles,
    minimenuBlockModes: [] as number[],
    settings: { tapToDrop: false },
    varManager: vars,
    npcTypeLoader: vm.context.npcTypeLoader,
};
vm.context.configureTileHighlight = (slot, rgb, thickness, alpha, flags) => tiles.configure(slot, rgb, thickness, alpha, flags);
vm.context.setTileHighlight = (coord, slot, group) => tiles.set(coord, slot, group);
vm.context.removeTileHighlight = (coord, slot, group) => tiles.remove(coord, slot, group);
vm.context.clearTileHighlights = (slot) => tiles.clear(slot);
vm.context.hasTileHighlight = (coord, slot, group) => tiles.has(coord, slot, group);

const run = (scriptId: number) => {
    vm.runScriptEvent(createScriptEvent({ args: [scriptId] }), 200000);
    assert.equal(vm.lastError, null, `script ${scriptId} failed: ${vm.lastError}`);
};
/** The colour a tile in this highlight slot is drawn with. */
const tileColour = (slot: number) => {
    tiles.set(LUMBRIDGE, slot, 0);
    return tiles.getRenderEntries().find((entry) => entry.slot === slot)?.colorRgb;
};
const npcColour = () => models.npc.styleFor(42)?.color;

/** The row, its varp, the varbit that turns the highlight on, its default, and the colour the client draws with. */
const ROWS: [string, number, number | undefined, number, () => number | undefined][] = [
    ["marked tiles", 3108, undefined, 0x00ff00, () => tileColour(MARKS)],
    ["the hovered tile's slot", 3155, 12977, 0xbeba6e, () => tileColour(5)],
    ["the current tile's slot", 3156, 12978, 0x9a9733, () => tileColour(3)],
    ["the destination tile's slot", 3157, 12979, 0xa9a753, () => tileColour(4)],
    ["highlighted NPCs", 3540, 14168, 0x05f8f8, npcColour],
];
manager.setRootInterface(DESKTOP_ROOT);
for (const [, , enabled] of ROWS) if (enabled !== undefined) vars.setVarbit(enabled, 1);
models.npc.set(MARKS, 42, 0, true);
run(LOGIN);
for (const [name, , , byDefault, colour] of ROWS) assert.equal(colour(), byDefault, `${name}: the cache's default`);

// The window open on Activities: each row listens for its varp and applies the colour at once.
manager.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent(createScriptEvent({ args: widget.onLoad, widget }), 200000);
manager.onLoadInvoker = (widget: any) => vm.invokeEventHandler(widget, "onLoad");
for (const root of manager.getAllGroupRoots(ALL_SETTINGS)) manager.triggerOnLoad(root);
const listeners: any[] = [];
const collect = (widget: any) => {
    if (!widget) return;
    if (widget.eventHandlers?.onVarTransmit) listeners.push(widget);
    for (const child of widget.children ?? []) collect(child);
};
for (let child = 0; child < 60; child++) collect(manager.getWidgetByUid((ALL_SETTINGS << 16) | child));
for (const [name, varp, , , colour] of ROWS) {
    vars.setVarp(varp, COLOUR + 1);
    const heard = listeners.filter((widget) => widget.varTransmitTriggers?.includes(varp));
    assert.ok(heard.length > 0, `${name}: a row of the window listens for varp ${varp}`);
    for (const widget of heard) vm.invokeEventHandler(widget, "onVarTransmit");
    if (colour === npcColour) run(NPC_STYLE);
    assert.equal(vm.lastError, null, `${name}: the row's listener failed: ${vm.lastError}`);
    assert.equal(colour(), COLOUR, `${name}: the colour chosen, at once`);
}

// The next login, with the varps restored before it.
for (const [, varp] of ROWS) vars.setVarp(varp, COLOUR + 2);
run(LOGIN);
for (const [name, , , , colour] of ROWS) assert.equal(colour(), COLOUR + 1, `${name}: the colour chosen, at login`);

assert.equal(tiles.has(LUMBRIDGE, MARKS, 0), true);
run(CLEAR_TILES);
assert.equal(tiles.has(LUMBRIDGE, MARKS, 0), false, "Clear your highlighted tiles");
models.group.set(MARKS, "guard", 0, true);
run(CLEAR_NPCS);
assert.deepEqual([models.npc.has(MARKS, 42, 0), models.group.has(MARKS, "guard", 0)], [false, false], "Clear your highlighted NPCs, tagged one by one or all of a kind");
console.log("highlight colour settings passed");
