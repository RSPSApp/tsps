// What a tap shows on mobile: a circle for a walk, and with "Highlight entities on tap" (All Settings 212) an outline
// on what an option was chosen on, with a label. The cache's own scripts decide; the scripts and handlers are the real ones.
import assert from "node:assert/strict";
import "./register-render-assets";
import { EntityOverlayManager } from "../game/highlights/EntityOverlayManager";
import { highlightOutlineWidth, locHighlightKey, ModelHighlightManager } from "../game/highlights/ModelHighlightManager";
import { getTransmitCycles } from "../game/TransmitCycles";
import { WidgetTransmitProcessor } from "../game/widgets/WidgetTransmitProcessor";
import { startTapHighlight, showTapLabelFor } from "../render/render/interact/tapHighlight";
import { MenuTargetType } from "../rs/MenuEntry";
import { packWorldMapCoord } from "../rs/map/WorldMapArea";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { clearClickCross, currentClickCross, showClickCross } from "../ui/ClickCross";
import { clearTapLabel, currentTapLabel, showTapLabel } from "../ui/TapLabel";

(globalThis as any).self = globalThis;
const DESKTOP_ROOT = 161, MOBILE_ROOT = 601, SETTING_OFF = 13666, SLOT = 4, FEEDBACK = 5965;
const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const highlights = new ModelHighlightManager();
const overlays = new EntityOverlayManager();
const TILE = { tileX: 3222, tileY: 3218, plane: 0 };
const PACKED = packWorldMapCoord({ x: TILE.tileX, y: TILE.tileY, plane: 0 });
let target: any;
const client: any = {
    modelHighlightManager: highlights, entityOverlayManager: overlays, minimenuBlockModes: [],
    settings: {}, varManager: vars, npcTypeLoader: vm.context.npcTypeLoader, cs2Vm: vm, widgetManager: manager,
    playerEcs: { getIndexForServerId: (id: number) => (id === 7 ? 0 : undefined), getName: () => "Zezima" },
};
client.runClientScriptWhenReady = (id: number, args: number[], done?: () => void) => { vm.run(vm.context.loadScript!(id)!, args, []); done?.(); };
(manager as any).osrsClient = client;
const host: any = { osrsClient: client, resolveInteractHighlightTargetFromEntry: () => target, toGLClickXY: () => ({ sx: 50, sy: 60 }) };
const timers = new WidgetTransmitProcessor({ getWidgetManager: () => manager, queueScriptEvent: (event: any) => vm.runScriptEvent(event, 200000) } as any);
const ok = () => assert.equal(vm.lastError, null, `a script failed: ${vm.lastError}`);
const run = (id: number, args: number[] = []) => { client.cs2Vm.run(vm.context.loadScript!(id), args, []); ok(); };

const NPC = { kind: "npc", serverId: 41, npcTypeId: 3106, ecsId: 1, plane: 0 };
const cases = [
    { name: "npc", type: MenuTargetType.NPC, target: NPC, store: highlights.npc, key: 41, color: 0xdcdc00 },
    { name: "loc", type: MenuTargetType.LOC, target: { kind: "loc", locId: 1276, ...TILE }, store: highlights.loc, key: locHighlightKey(1276, PACKED), color: 0x00dcdc },
    { name: "item", type: MenuTargetType.OBJ, target: { kind: "item", itemId: 526, quantity: 1, ...TILE }, store: highlights.obj, key: locHighlightKey(526, PACKED), color: 0xdc6e37 },
    { name: "player", type: MenuTargetType.PLAYER, target: undefined, store: highlights.player, key: "Zezima", color: 0xdcdcdc },
] as any[];
const tap = (row: any) => {
    target = row.target;
    startTapHighlight(host, { option: "Use", targetType: row.type, playerServerId: 7 } as any, TILE);
    ok();
};
const lit = (row: any) => row.store.has(SLOT, row.key, 0);
const none = (why: string) => { for (const row of cases) assert.equal(lit(row), false, `${row.name}: ${why}`); };

manager.setRootInterface(DESKTOP_ROOT);
vars.setVarbit(SETTING_OFF, 0);
cases.forEach(tap);
none("desktop");

manager.setRootInterface(MOBILE_ROOT);
vars.setVarbit(SETTING_OFF, 1);
cases.forEach(tap);
none("the setting is off");

vars.setVarbit(SETTING_OFF, 0);
for (const row of cases) {
    tap(row);
    assert.equal(lit(row), true, row.name);
    for (const other of cases) if (other !== row) assert.equal(lit(other), false, `${row.name} replaces ${other.name}`);
    const style = row.store.styled()[0][1];
    assert.equal(style.color, row.color, `${row.name} colour`);
    assert.equal(style.feather, 0, `${row.name} has a hard edge`);
    assert.equal(style.fillGaps, true, `${row.name} is filled between its leaves`);
}

// The pulse runs on the overlay's own timer: the script's width goes 2 to 4 to 2, over after 17 cycles.
for (const row of cases) {
    tap(row);
    const seen: { width: number; alpha: number }[] = [];
    const revision = row.store.revision;
    for (let cycle = 0; cycle < 17; cycle++) {
        timers.processWidgetTimers();
        ok();
        if (lit(row)) seen.push(row.store.styled()[0][1]);
        getTransmitCycles().cycleCntr++;
    }
    assert.equal(seen.length, 17, `${row.name} stays for 340 ms`);
    assert.equal(row.store.revision, revision, `${row.name}: a new width is no reason to search the map again`);
    assert.equal(Math.max(...seen.map((style) => style.width)), 4, `${row.name} widens`);
    assert.ok(seen.every((style) => style.alpha === 1), `${row.name} is solid throughout`);
    const drawn = (pixelRatio: number) => [...new Set(seen.map((style) => highlightOutlineWidth(style as any, pixelRatio)))];
    assert.deepEqual(drawn(3), [4, 5.5, 7], `${row.name}: as wide as in the recording`);
    assert.ok(drawn(2).every((width, i) => Math.abs(width - [4, 5.5, 7][i] * 2 / 3) < 1e-9), "and the same size on another screen");
    timers.processWidgetTimers();
    ok();
    assert.equal(lit(row), false, `${row.name} is over`);
}
assert.equal(manager.getActiveTimerWidgets().some((node: any) => node.entityOverlayId), false, "and the timer with it");

// The circle: script 5965 picks the sprite.
run(FEEDBACK);
assert.deepEqual(client.clickFeedback, { sprite: 4351, circle: true });
vars.setVarbit(SETTING_OFF, 1);
run(FEEDBACK);
assert.deepEqual(client.clickFeedback, { sprite: 1625, circle: true });
showClickCross(10, 20, "yellow", 1000, client.clickFeedback);
assert.deepEqual(currentClickCross(1000), { x: 10, y: 20, frame: 0, circle: { sprite: 1625, alpha: 1 } });
assert.deepEqual(currentClickCross(1200), { x: 10, y: 20, frame: 10, circle: { sprite: 1625, alpha: 0.5 } });
assert.equal(currentClickCross(1400), undefined);
showClickCross(10, 20, "red", 1000, client.clickFeedback);
assert.equal(currentClickCross(1000)?.frame, 20, "an action has the later frames");
clearClickCross();

// The label.
showTapLabel(1, 2, "Talk-to Arthur", 1000);
assert.equal(currentTapLabel(1399)?.alpha, 1);
assert.equal(currentTapLabel(1600)?.alpha, 0.75);
assert.equal(currentTapLabel(1800), undefined);
const talk = { option: "Talk-to", target: "<col=ffff00>Arthur</col>", targetType: MenuTargetType.NPC } as any;
client.feedbackShowPopupText = false;
showTapLabelFor(host, talk);
assert.equal(currentTapLabel(), undefined, "desktop has none");
client.feedbackShowPopupText = true;
showTapLabelFor(host, { option: "Walk here", targetType: MenuTargetType.NONE } as any);
assert.equal(currentTapLabel(), undefined, "nor has a walk");
showTapLabelFor(host, talk);
assert.equal(currentTapLabel()?.text, "Talk-to <col=ffff00>Arthur</col>");
clearTapLabel();
console.log("tap highlight passed");
process.exit(0);
