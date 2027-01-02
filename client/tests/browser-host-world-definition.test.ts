import assert from "node:assert/strict";

(globalThis as any).self = globalThis;
const {
    requestBrowserHostWorldDefinition,
    parseBrowserHostWorldDefinition,
    parseEditModeWorldDefinition,
} = require("../game/plugins/editmode/install");
const {
    WORLD_DEFINITION_MESSAGE,
    WORLD_DEFINITION_REQUEST_MESSAGE,
} = require("../game/plugins/editmode/hostProtocol/worldDefinitionMessage");

const parsedWorld = {
    spawn: { x: 3089, y: 3524, z: 0 },
    zones: [{ minX: 1, maxX: 2, minY: 3, maxY: 4, z: 0, tags: ["pvp"] }],
    plugins: { PvpMode: false },
    experienceMultiplier: 5,
};
for (const tags of [[], ["custom:arena", "__proto__"], ["duel"], ["pvp"], ["pvp", "multi-combat"], ["pvp", "all-buildings-safe"]]) {
    const world = { ...parsedWorld, zones: [{ tags }, ...parsedWorld.zones] };
    const parsed = parseBrowserHostWorldDefinition(JSON.stringify(world));
    assert.deepEqual(parsed, world, "Global rules must not reject the spawn or be lost on save");
    assert.deepEqual(parseBrowserHostWorldDefinition(JSON.stringify(parsed)), world);
}
const configuredWorld = { ...parsedWorld, pluginConfig: { "TutorialIsland:allowSkip": false }, futureKey: [1] };
assert.deepEqual(parseBrowserHostWorldDefinition(JSON.stringify(configuredWorld)), configuredWorld,
    "Saving must keep pluginConfig and any other key the editor does not edit");
const f2pWorld = { ...parsedWorld, membersWorld: false };
assert.deepEqual(parseBrowserHostWorldDefinition(JSON.stringify(f2pWorld)), f2pWorld, "Saving must not reset a free-to-play world");
for (const zone of [{ minX: 1, tags: ["pvp"] }, { tags: [123] }, { ...parsedWorld.zones[0], tags: [] }]) {
    assert.throws(() => parseEditModeWorldDefinition({ ...parsedWorld, zones: [zone] }));
}
// Local zone interaction becomes available after asynchronous world loading.
const { EditorWorldMap } = require("../game/plugins/editmode/EditorWorldMap");
let visibleZones: unknown;
const map = new EditorWorldMap({}, () => {}, () => visibleZones, () => {}, (bounds: any, tag: string) => zoneEditor.addWorldZone(bounds, tag), () => {}, () => {});
Object.assign(map, { canvas: { width: 100, height: 100 }, centerX: 1, centerY: 3, pixelsPerTile: 1 });
assert.equal(map.zoneAt(50, 50), undefined);
visibleZones = { zones: parsedWorld.zones, showPvp: true, showMulti: true };
assert.equal(map.zoneAt(50, 50), 0, "loaded world enables zone selection without a browser host");
visibleZones = undefined;
assert.equal(map.zoneAt(50, 50), undefined);

const { EditModePlugin } = require("../game/plugins/editmode/EditModePlugin");
const zoneEditor = new EditModePlugin();
zoneEditor.world = { loading: false, definition: { ...parsedWorld, zones: [] } };
for (const tag of ["pvp", "multi-combat", "safe", "duel", "f2p"]) {
    zoneEditor.addWorldZone({ minX: 1, maxX: 2, minY: 3, maxY: 4 }, tag);
}
assert.deepEqual(zoneEditor.getWorldDefinitionForSave().zones.map((zone: any) => zone.tags), [["pvp"], ["multi-combat"], ["safe"], ["duel"], ["f2p"]]);
assert.equal(zoneEditor.getConfig().showSafeZones, true);
assert.equal(zoneEditor.getConfig().showF2pZones, true);
assert.equal(zoneEditor.getConfig().showDuelZones, true);
visibleZones = { zones: [{ ...parsedWorld.zones[0], tags: ["duel"] }], showDuel: true };
assert.equal(map.zoneAt(50, 50), 0, "Duel zones remain selectable with only Duel enabled");
assert.deepEqual(parseEditModeWorldDefinition(zoneEditor.getWorldDefinitionForSave()).zones[2].tags, ["safe"]);
zoneEditor.setWorldZoneType(0, "safe");
assert.deepEqual(zoneEditor.getWorldDefinitionForSave().zones[0].tags, ["safe"]);
visibleZones = { zones: zoneEditor.getWorldDefinitionForSave().zones, showPvp: false, showMulti: false, showSafe: true };
assert.equal(map.zoneAt(50, 50), 2, "safe zones remain selectable with only Safe enabled");

map.floor = 1;
map.plotZone({ x: 1, y: 3 }, { x: 2, y: 4 }, "pvp");
const drawn = zoneEditor.getWorldDefinitionForSave().zones.at(-1);
assert.equal(drawn.z, 1, "new zones use the map floor even when the player is on the ground");
visibleZones = { zones: [drawn], showPvp: true };
assert.equal(map.zoneAt(50, 50), 0);
map.floor = 0;
assert.equal(map.zoneAt(50, 50), undefined);

const polygon = [[0, 0], [5, 0], [5, 2], [2, 2], [2, 5], [0, 5]];
const zone = { polygon, z: 0, tags: ["multi-combat", "pvp"], _description: "L-shaped platform" };
const native = { ...parsedWorld, zones: [zone, ...parsedWorld.zones] };
const loaded = parseBrowserHostWorldDefinition(JSON.stringify(native));
assert.deepEqual(loaded, native);
for (const invalid of [
    { ...zone, z: undefined }, { ...zone, minX: 0 }, { ...zone, polygon: [] }, { ...zone, holes: [] },
    { ...zone, polygon: [[0, 0], [0, 1], [0, 2]] }, { ...zone, polygon: [[0, 0], [1, 1], [2, 1.5]] },
    { ...zone, polygon: [[0, 0], [5, 0], [5, 16384], [4, 16384], [4, 1], [3, 1],
        [3, 16384], [2, 16384], [2, 1], [1, 1], [1, 16384], [0, 16384]] },
]) assert.throws(() => parseEditModeWorldDefinition({ ...native, zones: [invalid] }));
visibleZones = { zones: [zone], showMulti: true };
assert.equal(map.zoneAt(50, 50), 0);
assert.equal(map.zoneAt(52, 50), undefined, "empty corner of the bounding box stays unselected");
map.floor = 1;
assert.equal(map.zoneAt(50, 50), undefined);
map.floor = 0;
map.setSelectedZone(0);
assert.deepEqual(map.zoneHandleAt(51, 51), { index: 0, corner: 3 });
const editor = new EditModePlugin();
editor.world = { loading: false, definition: loaded };
editor.markWorldDefinitionSaved();
editor.setWorldZoneType(1, "safe");
assert.deepEqual(editor.worldOverridesForSave().zones[0], zone, "unrelated edits retain the native outline and description");
const edited = polygon.map(p => [...p]);
edited[3] = [3, 2];
editor.resizeWorldZone(0, { polygon: edited });
const saved = editor.getWorldDefinitionForSave();
assert.deepEqual(loaded.zones[0].polygon, polygon, "editing a vertex leaves the original definition untouched");
assert.deepEqual(parseBrowserHostWorldDefinition(JSON.stringify(saved)).zones[0], { ...zone, polygon: edited });
editor.world = { loading: false, definition: { ...native, membersWorld: false, spawn: { x: 3, y: 3, z: 0 } } };
editor.setWorldZoneType(0, "f2p");
assert.match(editor.worldDefinitionSaveError(), /Free-to-play/);
editor.world.definition.spawn.x = 1;
assert.equal(editor.worldDefinitionSaveError(), undefined);
const { buildZoneGroundGeometry } = require("../game/plugins/editmode/ZoneGroundOverlay");
const mask = buildZoneGroundGeometry([{ polygon, minX: 0, maxX: 4, minY: 0, maxY: 4, plane: 0, colorRgb: 0, alpha: 1 }], () => 0);
assert.equal(mask.positions.length, 16 * 6 * 3, "the ground overlay leaves the concave cutout empty");

const originalWindow = globalThis.window;
const listeners = new Set<(event: MessageEvent) => void>();
const sent: Array<{ message: unknown; origin: string }> = [];
const host = {
    closed: false,
    postMessage(message: unknown, origin: string) {
        sent.push({ message, origin });
        queueMicrotask(() => {
            for (const listener of listeners) {
                listener({
                    origin: "https://host.rsps.test",
                    source: host,
                    data: {
                        type: WORLD_DEFINITION_MESSAGE,
                        contents: JSON.stringify({ spawn: { x: 3089, y: 3524, z: 2 }, zones: [{ tags: [] }] }),
                    },
                } as MessageEvent);
            }
        });
    },
};
(globalThis as any).window = {
    location: {
        origin: "https://client.rsps.test",
        search: "?browser-host-client=1&browser-host-origin=https%3A%2F%2Fhost.rsps.test",
    },
    opener: null,
    parent: host,
    setTimeout,
    clearTimeout,
    addEventListener: (_name: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
    removeEventListener: (_name: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
};

void requestBrowserHostWorldDefinition().then((definition: { spawn: unknown }) => {
    assert.deepEqual(definition.spawn, { x: 3089, y: 3524, z: 2 });
    assert.deepEqual(sent, [{ message: { type: WORLD_DEFINITION_REQUEST_MESSAGE }, origin: "https://host.rsps.test" }]);
    assert.equal(listeners.size, 0, "reply listener is removed after the host responds");
    (globalThis as any).window = originalWindow;
    console.log("Browser-host world-definition handshake passed");
});
