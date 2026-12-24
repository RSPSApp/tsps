import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { EditModePlugin } from "../game/plugins/editmode/EditModePlugin";
import {
    classifyNpcSpawnPatch,
    HiddenNpcSpawns,
    loadNpcSpawnRegion,
    parseNpcSpawnRecords,
    parseNpcSpawns,
} from "../game/plugins/editmode/hostProtocol/npcSpawnMessage";
import type { EditModeEdit, EditModeSelection } from "../game/plugins/editmode/types";

const dom = new JSDOM('<canvas tabindex="0"></canvas><input>', { pretendToBeVisual: true });
Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLAnchorElement: dom.window.HTMLAnchorElement,
    KeyboardEvent: dom.window.KeyboardEvent,
    Event: dom.window.Event,
    self: dom.window,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
});
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
const canvas = document.querySelector("canvas")!;

{
    // A stacked tile (two of the same NPC) pairs one for one with the patch, as the server's loader does.
    const man = { id: 3, tileX: 3300, tileY: 3300, plane: 0 };
    const pair = [man, man];
    assert.deepEqual(classifyNpcSpawnPatch(pair, [{ ...man, remove: true }, { ...man, wanderRadius: 3 }]),
        ["remove", "add"], "moved back onto its own tile: the record fills the slot its removal freed");
    assert.deepEqual(classifyNpcSpawnPatch(pair, [{ ...man, wanderRadius: 0 }, { ...man, wanderRadius: 1 }, { ...man }]),
        ["override", "override", "add"], "each record overrides one canonical spawn, then adds");
    assert.deepEqual(classifyNpcSpawnPatch([man], [{ ...man, remove: true }, { ...man, remove: true }]),
        ["remove", "remove"]);
    assert.deepEqual(classifyNpcSpawnPatch(pair, [{ ...man, wanderRadius: 0 }, { ...man, remove: true }]),
        ["override", "remove"], "one stacked spawn's wander changed and the other removed: one spawn left");

    // One marker hides one of the pair; the other stays visible.
    const hidden = new HiddenNpcSpawns();
    const key = "3:3300:3300:0";
    hidden.hide(key);
    assert.equal(hidden.visible(pair).length, 1, "one marker hides one stacked spawn");
    hidden.hide(key);
    assert.equal(hidden.visible(pair).length, 0);
    hidden.show(key);
    assert.equal(hidden.visible(pair).length, 1, "undoing a marker brings one back");
    hidden.show(key);
    assert.equal(hidden.visible([...pair, { id: 4, tileX: 3300, tileY: 3300, plane: 0 }]).length, 3);
}

{
    // A region that loads after a removal marker keeps the hidden spawn as a hidden entry with its own id, so
    // undoing the marker (showNpcSpawn finds a hidden entry) brings it back without reloading the region.
    const man = { id: 3, tileX: 3300, tileY: 3300, plane: 0 };
    const other = { id: 4, tileX: 3301, tileY: 3300, plane: 0 };
    const hidden = new HiddenNpcSpawns();
    hidden.hide("3:3300:3300:0");
    const spawned: unknown[] = [];
    let nextId = 70000;
    let reserved = 80000;
    const entries = loadNpcSpawnRegion([man, man, other], hidden, (spawn) => {
        spawned.push(spawn);
        return nextId++;
    }, () => reserved++);
    assert.deepEqual(spawned, [man, other], "only the visible spawns are spawned");
    assert.deepEqual(entries, [
        { spawn: man, serverId: 80000, hidden: true },
        { spawn: man, serverId: 70000 },
        { spawn: other, serverId: 70001 },
    ], "the marker's spawn stays listed, hidden, under a reserved id");
    assert.deepEqual(loadNpcSpawnRegion([man], new HiddenNpcSpawns(), () => undefined, () => reserved++), [],
        "a spawn the client could not create is left out, as before");
}

{
    const spawns = parseNpcSpawns(JSON.stringify([
        { level: 0, name: "Goblin", wanderRadius: 3, x: 3222, y: 3218, id: 3 },
        { level: 0, name: "Elena", x: 2592, y: 3336, key: "ELENA_2" },
        { level: 1, name: "Removed", x: 3200, y: 3200, id: 4, remove: true },
    ]));
    assert.deepEqual(spawns, [
        { id: 3, tileX: 3222, tileY: 3218, plane: 0, wanderRadius: 3 },
    ], "spawn entries keep their tile and wander range; keyed and removed entries are skipped");
    assert.throws(() => parseNpcSpawns("[{\"x\":0,\"y\":0,\"level\":9}]"), "invalid planes are rejected");
    assert.deepEqual(parseNpcSpawnRecords(JSON.stringify([
        { id: 3, x: 3222, y: 3218, level: 0, remove: true },
        { id: 3, x: 3222, y: 3218, level: 0, wanderRadius: 0 },
    ])), [
        { id: 3, tileX: 3222, tileY: 3218, plane: 0, remove: true },
        { id: 3, tileX: 3222, tileY: 3218, plane: 0, wanderRadius: 0 },
    ], "patch records keep removals and their file order");
}

type Call = [string, ...unknown[]];
const calls: Call[] = [];
let pointer = { tileX: 3222, tileY: 3218, plane: 0 };
let selected: EditModeSelection | undefined;
let nextServerId = 60000;
/** What the host reports for countNpcSpawns: identical spawns standing on the tile (undefined: no count). */
let stackedSpawns: number | undefined;

const plugin = new EditModePlugin();
let persistedPatch: EditModeEdit[] = [];
plugin.attach({
    loadPersistedNpcSpawnEdits: async () => ({ edits: persistedPatch, contents: JSON.stringify(persistedPatch.map(({ locId: id, tileX: x, tileY: y, plane: level }) => ({ id, x, y, level }))) }),
    getCanvas: () => canvas,
    getPointerTile: () => pointer,
    getPointerLoc: () => undefined,
    selectPointer: () => selected!,
    getLocName: () => "Tree",
    getNpcName: () => "Goblin",
    search: async () => [],
    spawnNpc: (npcTypeId, tile, rotation) => {
        calls.push(["spawnNpc", npcTypeId, tile, rotation]);
        return nextServerId++;
    },
    despawnNpc: (serverId) => calls.push(["despawnNpc", serverId]),
    hideNpcSpawn: (spawn) => calls.push(["hideNpcSpawn", spawn]),
    showNpcSpawn: (spawn) => calls.push(["showNpcSpawn", spawn]),
    onLocAddChange: () => {},
    onLocDel: () => {},
    setTerrainOverlay: () => {},
    clearTerrainOverride: () => {},
    setFreeCamera: () => {},
    jumpCameraToTile: () => {},
    cancelPendingClick: () => {},
    levelCamera: () => {},
    isLoggedIn: () => true,
    countNpcSpawns: () => stackedSpawns!,
});
plugin.setConfig({ enabled: true, active: true, tool: "select" });

const spawnSelection = (): EditModeSelection => ({
    kind: "npc",
    ...pointer,
    locId: 3,
    locName: "Goblin",
    npcServerId: 60000,
    npcSource: "spawn",
    npcSpawn: { id: 3, tileX: pointer.tileX, tileY: pointer.tileY, plane: pointer.plane, direction: 2 },
    npcWanderRadius: 7,
});

// Selecting a persisted spawn exposes its wander range.
selected = spawnSelection();
plugin.applyAtPointer();
assert.equal(plugin.getState().selection?.npcSource, "spawn");
assert.equal(plugin.getState().selection?.npcWanderRadius, 7);

// Changing it stores a small override instead of a new spawn.
calls.length = 0;
plugin.setSelectionWanderRadius(0);
assert.deepEqual(calls, [], "changing the wander range touches no NPC geometry");
assert.deepEqual(plugin.getConfig().edits, [{
    kind: "npcWander",
    locId: 3,
    tileX: 3222,
    tileY: 3218,
    plane: 0,
    shape: 0,
    rotation: 0,
    wanderRadius: 0,
    direction: 2,
}]);
assert.equal(plugin.getState().selection?.npcWanderRadius, 0);
plugin.clearEdits();

// Delete key removes a selected spawn and records its removal.
selected = spawnSelection();
plugin.applyAtPointer();
calls.length = 0;
canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
assert.deepEqual(calls, [["hideNpcSpawn", { id: 3, tileX: 3222, tileY: 3218, plane: 0 }]]);
assert.deepEqual(plugin.getConfig().edits.map((edit) => edit.kind), ["npcDelete"]);
assert.equal(plugin.getState().selection, undefined, "a deleted NPC clears the selection");

// Deleting the other spawn stacked on that tile keeps the first marker: one marker per spawn.
selected = { ...spawnSelection(), npcServerId: 60001 };
plugin.applyAtPointer();
calls.length = 0;
canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
assert.deepEqual(calls, [["hideNpcSpawn", { id: 3, tileX: 3222, tileY: 3218, plane: 0 }]]);
assert.deepEqual(plugin.getConfig().edits.map((edit) => edit.kind), ["npcDelete", "npcDelete"],
    "both stacked spawns are removed, one marker each");

// Deleting one stacked spawn, then changing the other's wander range, saves the override before the marker,
// which the loader reads as that spawn's wander plus one removal (not a moved-back spawn filling the slot).
plugin.clearEdits();
selected = spawnSelection();
plugin.applyAtPointer();
canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
selected = { ...spawnSelection(), npcServerId: 60001 };
plugin.applyAtPointer();
plugin.setSelectionWanderRadius(0);
assert.deepEqual(plugin.getConfig().edits.map((edit) => edit.kind), ["npcWander", "npcDelete"]);
plugin.setSelectionWanderRadius(1);
assert.deepEqual(plugin.getConfig().edits.map((edit) => [edit.kind, edit.wanderRadius]),
    [["npcWander", 1], ["npcDelete", undefined]], "a second change still goes before the marker");
plugin.clearEdits();

// Deleting one stacked spawn, then moving the other away, keeps the first marker: both leave the tile.
selected = spawnSelection();
plugin.applyAtPointer();
canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
selected = { ...spawnSelection(), npcServerId: 60001 };
plugin.applyAtPointer();
plugin.moveSelection();
calls.length = 0;
pointer = { tileX: 3226, tileY: 3218, plane: 0 };
plugin.applyAtPointer();
pointer = { tileX: 3222, tileY: 3218, plane: 0 };
assert.deepEqual(plugin.getConfig().edits.map((edit) => [edit.kind, edit.tileX]),
    [["npcDelete", 3222], ["npcDelete", 3222], ["npc", 3226]], "one marker per spawn gone from 3222");
assert.ok(!calls.some(([name]) => name === "showNpcSpawn"), "the deleted spawn is not shown again");
plugin.clearEdits();

// A stacked pair has no per-spawn identity, so a wander range goes to both of them: one override each.
{
    const tile = { id: 3, tileX: 3222, tileY: 3218, plane: 0 };
    const kinds = () => plugin.getConfig().edits.map((edit) => [edit.kind, edit.wanderRadius]);
    const loaded = () => classifyNpcSpawnPatch([tile, tile], plugin.getConfig().edits.map((edit) => ({
        ...tile, ...(edit.kind === "npcDelete" ? { remove: true } : { wanderRadius: edit.wanderRadius }),
    })));
    stackedSpawns = 2;
    plugin.clearEdits();
    selected = spawnSelection();
    plugin.applyAtPointer();
    plugin.setSelectionWanderRadius(0);
    selected = { ...spawnSelection(), npcServerId: 60001 };
    plugin.applyAtPointer();
    plugin.setSelectionWanderRadius(5);
    assert.deepEqual(kinds(), [["npcWander", 5], ["npcWander", 5]], "the last range set is both spawns'");
    assert.deepEqual(loaded(), ["override", "override"], "two spawns load, both with range 5");

    // Deleting one keeps the other's range: one override goes with it, before the new marker.
    canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
    assert.deepEqual(kinds(), [["npcWander", 5], ["npcDelete", undefined]]);
    assert.deepEqual(loaded(), ["override", "remove"], "one spawn left, with range 5");

    // So does moving one away.
    plugin.clearEdits();
    selected = spawnSelection();
    plugin.applyAtPointer();
    plugin.setSelectionWanderRadius(5);
    plugin.moveSelection();
    pointer = { tileX: 3226, tileY: 3218, plane: 0 };
    plugin.applyAtPointer();
    pointer = { tileX: 3222, tileY: 3218, plane: 0 };
    assert.deepEqual(plugin.getConfig().edits.map((edit) => [edit.kind, edit.tileX, edit.wanderRadius]),
        [["npcWander", 3222, 5], ["npcDelete", 3222, undefined], ["npc", 3226, 5]]);

    // One spawn left of the pair (the other deleted): one override, before its marker.
    plugin.clearEdits();
    selected = spawnSelection();
    plugin.applyAtPointer();
    canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
    stackedSpawns = 1;
    selected = { ...spawnSelection(), npcServerId: 60001 };
    plugin.applyAtPointer();
    plugin.setSelectionWanderRadius(2);
    assert.deepEqual(kinds(), [["npcWander", 2], ["npcDelete", undefined]]);
    stackedSpawns = undefined;
    plugin.clearEdits();
}

// Delete key removes a selected object too.
plugin.clearEdits();
selected = { kind: "loc", ...pointer, locId: 1276, locName: "Tree", shape: 10, rotation: 0 };
plugin.applyAtPointer();
calls.length = 0;
canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
assert.deepEqual(plugin.getConfig().edits.map((edit) => edit.kind), ["delete"], "Delete key deletes the selected object");

// Moving a spawn hides the original and carries its range and facing to the new one.
plugin.clearEdits();
selected = spawnSelection();
plugin.applyAtPointer();
plugin.moveSelection();
assert.equal(plugin.getConfig().tool, "place");
assert.equal(plugin.getConfig().placeKind, "npc");
assert.equal(plugin.getConfig().npcId, 3);
calls.length = 0;
pointer = { tileX: 3226, tileY: 3218, plane: 0 };
plugin.applyAtPointer();
assert.deepEqual(plugin.getConfig().edits, [
    { kind: "npcDelete", locId: 3, tileX: 3222, tileY: 3218, plane: 0, shape: 0, rotation: 0 },
    {
        kind: "npc", locId: 3, tileX: 3226, tileY: 3218, plane: 0, shape: 10, rotation: 0,
        wanderRadius: 7, direction: 2,
    },
]);
assert.deepEqual(calls, [
    ["hideNpcSpawn", { id: 3, tileX: 3222, tileY: 3218, plane: 0 }],
    ["spawnNpc", 3, { tileX: 3226, tileY: 3218, plane: 0 }, 0],
]);
assert.equal(plugin.getConfig().tool, "select", "moving returns to the selection tool");

// A moved editor spawn has no removal marker, and its wander range stays on the edit.
plugin.clearEdits();
pointer = { tileX: 3230, tileY: 3218, plane: 0 };
plugin.setConfig({ tool: "place", placeKind: "npc", npcId: 3 });
plugin.applyAtPointer();
plugin.setConfig({ tool: "select" });
selected = {
    kind: "npc", ...pointer, locId: 3, locName: "Goblin", npcServerId: 60002,
    npcSource: "custom", npcWanderRadius: 5,
};
plugin.applyAtPointer();
calls.length = 0;
plugin.setSelectionWanderRadius(4);
assert.deepEqual(plugin.getConfig().edits, [{
    kind: "npc", locId: 3, tileX: 3230, tileY: 3218, plane: 0, shape: 10, rotation: 0, wanderRadius: 4,
}]);
assert.deepEqual(calls, [], "a custom spawn's range is stored on its own edit");

// A game spawn with an editor-placed copy of the same NPC on its tile: selecting the game spawn edits it,
// never the copy.
{
    const copyTile = { tileX: 3250, tileY: 3218, plane: 0 };
    const copy = { kind: "npc" as const, locId: 3, ...copyTile, shape: 10, rotation: 0, wanderRadius: 4 };
    const canonicalThere = (): EditModeSelection => ({
        kind: "npc", ...copyTile, locId: 3, locName: "Goblin", npcServerId: 60010,
        npcSource: "spawn", npcSpawn: { id: 3, ...copyTile }, npcWanderRadius: 7,
    });
    const placeCopy = () => {
        plugin.clearEdits();
        pointer = copyTile;
        plugin.setConfig({ tool: "place", placeKind: "npc", npcId: 3 });
        plugin.applyAtPointer();
        plugin.setConfig({ tool: "select" });
        selected = { kind: "npc", ...copyTile, locId: 3, locName: "Goblin", npcSource: "custom", npcWanderRadius: 5 };
        plugin.applyAtPointer();
        plugin.setSelectionWanderRadius(4);
        assert.deepEqual(plugin.getConfig().edits, [copy]);
    };

    placeCopy();
    selected = canonicalThere();
    plugin.applyAtPointer();
    calls.length = 0;
    plugin.setSelectionWanderRadius(2);
    assert.deepEqual(plugin.getConfig().edits.map((edit) => [edit.kind, edit.wanderRadius]),
        [["npc", 4], ["npcWander", 2]], "the game spawn's range is its own override; the copy keeps 4");

    placeCopy();
    selected = canonicalThere();
    plugin.applyAtPointer();
    calls.length = 0;
    canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
    assert.deepEqual(plugin.getConfig().edits.map((edit) => edit.kind), ["npcDelete", "npc"],
        "deleting the game spawn marks it removed and keeps the copy (marker first, as a reload reads it)");
    assert.deepEqual(calls, [["hideNpcSpawn", { id: 3, ...copyTile }]], "the copy is not despawned");
    assert.deepEqual(classifyNpcSpawnPatch([{ id: 3, ...copyTile }], plugin.getConfig().edits.map((edit) => ({
        id: edit.locId, tileX: edit.tileX, tileY: edit.tileY, plane: edit.plane,
        ...(edit.kind === "npcDelete" ? { remove: true } : {}),
    }))), ["remove", "add"], "the loader drops the game spawn and keeps the copy");

    placeCopy();
    selected = canonicalThere();
    plugin.applyAtPointer();
    plugin.moveSelection();
    pointer = { tileX: 3254, tileY: 3218, plane: 0 };
    plugin.applyAtPointer();
    assert.deepEqual(plugin.getConfig().edits.map((edit) => [edit.kind, edit.tileX, edit.wanderRadius]),
        [["npcDelete", 3250, undefined], ["npc", 3250, 4], ["npc", 3254, 7]],
        "moving the game spawn leaves the copy on its tile");
    plugin.clearEdits();
}

// A saved patch imported into a fresh profile rebuilds removal and spawn edits
// once, so a later export still contains them.
plugin.clearEdits();
calls.length = 0;
const imported = [
    { kind: "npcDelete" as const, locId: 3, tileX: 3220, tileY: 3220, plane: 0, shape: 0, rotation: 0 },
    { kind: "npc" as const, locId: 3, tileX: 3224, tileY: 3220, plane: 0, shape: 10, rotation: 0, wanderRadius: 2 },
];
assert.equal(plugin.importNpcSpawnEdits(imported), true, "the first import adds the patch edits");
assert.deepEqual(plugin.getConfig().edits.map((edit) => edit.kind), ["npcDelete", "npc"]);
assert.deepEqual(calls, [
    ["hideNpcSpawn", { id: 3, tileX: 3220, tileY: 3220, plane: 0 }],
    ["spawnNpc", 3, { tileX: 3224, tileY: 3220, plane: 0 }, 0],
]);
calls.length = 0;
assert.equal(plugin.importNpcSpawnEdits(imported), false, "re-importing the same patch is a no-op");
assert.deepEqual(calls, []);
assert.equal(plugin.getConfig().edits.length, 2, "imported edits are retained for export");

// A restored draft on the same tile takes precedence over the imported baseline in the preview.
plugin.clearEdits();
const savedSpawn = imported[1];
const draftSpawn = { ...savedSpawn, rotation: 2 };
plugin.setConfig({ edits: [draftSpawn] });
plugin.reapply();
calls.length = 0;
assert.equal(plugin.importNpcSpawnEdits([savedSpawn]), true);
assert.deepEqual(plugin.getConfig().edits, [savedSpawn, draftSpawn]);
assert.equal(calls.filter(([name]) => name === "spawnNpc").at(-1)?.[3], draftSpawn.rotation,
    "the preview retains the draft rotation after importing a saved spawn");

plugin.clearEdits();
const stackedOverride = { ...imported[0], kind: "npcWander" as const, wanderRadius: 5 };
assert.equal(plugin.importNpcSpawnEdits([stackedOverride, { ...stackedOverride }]), true);
assert.equal(plugin.getConfig().edits.length, 2, "one saved override is preserved for each stacked spawn");
assert.equal(plugin.importNpcSpawnEdits([stackedOverride, { ...stackedOverride }]), false);

// A spawn moved away and back to its own tile loads as [remove A, add A]: the
// replacement sits on top of the canonical spawn's removal marker.
const moveBackPatch = [
    { kind: "npcDelete" as const, locId: 3, tileX: 3240, tileY: 3240, plane: 0, shape: 0, rotation: 0 },
    { kind: "npc" as const, locId: 3, tileX: 3240, tileY: 3240, plane: 0, shape: 10, rotation: 0 },
];
pointer = { tileX: 3240, tileY: 3240, plane: 0 };
const moveBackSelection = (): EditModeSelection => ({
    kind: "npc", tileX: 3240, tileY: 3240, plane: 0,
    locId: 3, locName: "Goblin", npcSource: "custom", npcWanderRadius: 5,
});

// Deleting the replacement removes it but keeps the marker, so the canonical
// spawn stays gone instead of returning from underneath.
plugin.clearEdits();
plugin.importNpcSpawnEdits(moveBackPatch);
selected = moveBackSelection();
plugin.applyAtPointer();
calls.length = 0;
canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
assert.deepEqual(plugin.getConfig().edits, [
    { kind: "npcDelete", locId: 3, tileX: 3240, tileY: 3240, plane: 0, shape: 0, rotation: 0 },
], "deleting a replacement keeps the canonical spawn's removal marker");
assert.equal(calls.some(([name]) => name === "showNpcSpawn"), false, "the canonical spawn stays hidden");
assert.ok(calls.some(([name]) => name === "despawnNpc"), "the deleted replacement is despawned");

// Moving it again keeps the marker too, so the original cannot reappear beside
// the moved copy.
plugin.clearEdits();
plugin.importNpcSpawnEdits(moveBackPatch);
selected = moveBackSelection();
plugin.applyAtPointer();
plugin.moveSelection();
pointer = { tileX: 3244, tileY: 3240, plane: 0 };
plugin.applyAtPointer();
assert.deepEqual(plugin.getConfig().edits, [
    { kind: "npcDelete", locId: 3, tileX: 3240, tileY: 3240, plane: 0, shape: 0, rotation: 0 },
    {
        kind: "npc", locId: 3, tileX: 3244, tileY: 3240, plane: 0, shape: 10, rotation: 0,
        wanderRadius: 5,
    },
], "moving a replacement leaves the canonical removal marker behind");

// Deleting the last saved custom NPC still writes an empty patch, so the old
// file can no longer spawn it.
plugin.clearEdits();
plugin.importNpcSpawnEdits([{
    kind: "npc", locId: 3, tileX: 3240, tileY: 3240, plane: 0, shape: 10, rotation: 0,
}]);
const { mountEditorUi } = require("../game/plugins/editmode/EditorUi");
const FileSaver = require("file-saver");
const savedFiles: Array<{ name: string; contents: Blob }> = [];
const originalSaveAs = FileSaver.saveAs;
FileSaver.saveAs = (blob: Blob, name: string) => {
    savedFiles.push({ name, contents: blob });
};
persistedPatch = [...plugin.getConfig().edits];
const removeUi = mountEditorUi(plugin);
document.querySelector<HTMLButtonElement>('[data-map-editor="menu-bar"] button[aria-label="Review changes"]')!.click();
const download = document.querySelector<HTMLButtonElement>('[data-map-editor="review-changes"] button[aria-label="Download map overrides as a ZIP"]')!;
assert.ok(download, "standalone editors have the download action");
const savedNpcPatch = async (): Promise<string> => {
    download.click();
    const deadline = Date.now() + 1500;
    while (!savedFiles.length && Date.now() < deadline) await new Promise<void>((resolve) => setTimeout(resolve, 10));
    const file = savedFiles.find((saved) => saved.name === "map-overrides.zip");
    assert.ok(file, "the editor writes a map layer ZIP");
    const zip = await require("jszip").loadAsync(await file.contents.arrayBuffer());
    const patch = Object.keys(zip.files).find((path) => path.endsWith("/definitions/npc-spawns-custom.json"));
    assert.ok(patch, "the ZIP includes the NPC patch");
    return zip.file(patch).async("string");
};

void (async () => {
    await Promise.resolve();
    plugin.clearEdits();
    assert.equal(
        await savedNpcPatch(), "[]\n",
        "an emptied spawn list still exports [] instead of reporting nothing to save",
    );

    // Deleting the moved-back replacement downloads its removal, not nothing.
    savedFiles.length = 0;
    plugin.clearEdits();
    plugin.importNpcSpawnEdits(moveBackPatch);
    selected = moveBackSelection();
    plugin.applyAtPointer();
    canvas.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true }));
    assert.equal(
        await savedNpcPatch(),
        '[\n  {"id":3,"x":3240,"y":3240,"level":0,"remove":true}\n]\n',
        "the exported patch still suppresses the canonical spawn",
    );
    FileSaver.saveAs = originalSaveAs;
    removeUi();
    plugin.clearEdits();
    dom.window.close();
    console.log("Edit mode NPC spawn tests passed");
})().catch((error) => {
    FileSaver.saveAs = originalSaveAs;
    console.error(error);
    process.exit(1);
});
