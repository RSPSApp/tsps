import assert from "node:assert/strict";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { ModelHighlightManager } from "../game/highlights/ModelHighlightManager";
import { EntityOverlayManager } from "../game/highlights/EntityOverlayManager";
import { TileHighlightManager } from "../game/highlights/TileHighlightManager";
import {
    collectNpcHighlightTileEntries,
    collectTaggedNpcHighlightNames,
    DEFAULT_NPC_HIGHLIGHT_COLOUR,
    retireNpcHighlight,
} from "../game/highlights/npcHighlightDraw";
import { FONT_PLAIN_12 } from "../ui/fonts";
import {
    appendNpcClientOps,
    clientOwnedOps,
    toggleNpcHighlights,
} from "../game/menu/ClientOwnedOps";
import {
    buildWidgetActionPayload,
    resolveActionWidget,
    resolveTransmitFlagWidget,
} from "../game/widgets/widgetActionPayload";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";
import { shouldTransmitAction } from "../widgets/WidgetFlags";
import { packWorldMapCoord } from "../rs/map/WorldMapArea";
import { MINIMENU_BLOCK_ENTITY, MINIMENU_BLOCK_WALK } from "../ui/menu/minimenuFilters";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { MenuState, MenuOpcode } from "../ui/menu/MenuState";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { performWorldEntryAction } from "../render/render/interact/menu";

const MOBILE_ROOT = 601;
const HOTKEYS = 892;
const MASTER_TOGGLE = (HOTKEYS << 16) | 16;
const HOTKEY_SETTINGS = 891;

clientOwnedOps.reset();

const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const tiles = new TileHighlightManager();
const highlights = new ModelHighlightManager();
const overlays = new EntityOverlayManager();
const client: any = {
    modelHighlightManager: highlights,
    entityOverlayManager: overlays,
    tileHighlightManager: tiles,
    minimenuBlockModes: [] as number[],
    settings: { tapToDrop: false },
    varManager: vars,
    npcTypeLoader: vm.context.npcTypeLoader,
    runClientScriptWithInts(scriptId: number, args: number[]) {
        vm.run(vm.context.loadScript(scriptId), args, []);
    },
};
(manager as any).osrsClient = client;
manager.resize(844, 390);
manager.onLoadListener = (_id: number, widget: any) => {
    if (Array.isArray(widget?.onLoad)) vm.runScriptEvent(createScriptEvent({ args: widget.onLoad, widget }), 200000);
};
manager.onLoadInvoker = (widget: any) => vm.invokeEventHandler(widget, "onLoad");
vm.context.configureTileHighlight = (
    slot: number,
    colorRgb: number | undefined,
    thickness: number,
    alphaPercent: number,
    flags: number,
) => tiles.configure(slot, colorRgb, thickness, alphaPercent, flags);
vm.context.setTileHighlight = (coordPacked: number, slot: number, group: number) => {
    tiles.set(coordPacked, slot, group);
};
vm.context.removeTileHighlight = (coordPacked: number, slot: number, group: number) => {
    tiles.remove(coordPacked, slot, group);
};
vm.context.clearTileHighlights = (slot: number) => tiles.clear(slot);
vm.context.hasTileHighlight = (coordPacked: number, slot: number, group: number) =>
    tiles.has(coordPacked, slot, group);

const run = (scriptId: number, ints: number[] = []) => {
    vm.runScriptEvent(createScriptEvent({ args: [scriptId, ...ints] }), 200000);
    assert.equal(vm.lastError, null, `script ${scriptId} failed: ${vm.lastError}`);
};

try {
    vars.setVarp(3053, 2);
    vars.setVarp(4504, 56725590);
    vars.setVarp(4505, 354715094);
    vars.setVarp(4506, 19170776);
    vars.setVarp(4507, 405073990);
    manager.setRootInterface(MOBILE_ROOT);
    manager.getGroup(HOTKEYS);
    run(7409);
    const toggle = manager.getWidgetByUid(MASTER_TOGGLE);
    assert.ok(toggle, "hotkey master toggle exists");
    const child = (toggle.children ?? []).find((entry: any) => entry && (entry.fileId | 0) === -1);
    assert.ok(child, "script 7409 creates graphic children on the hotkey button");
    const payload = buildWidgetActionPayload(manager as any, {
        widget: child,
        option: "Customise",
        source: "menu",
        slot: child.childIndex,
        opIndex: 2,
    });
    assert.ok(payload, "a Customise click on a graphic child still names the parent button");
    assert.equal(payload!.widgetId, MASTER_TOGGLE);
    const flagWidget = resolveTransmitFlagWidget(manager as any, child, payload!);
    assert.equal(flagWidget, toggle, "transmit flags come from the parent button, not the graphic child");
    const flags = manager.getWidgetFlags(flagWidget);
    assert.equal(shouldTransmitAction(flags, 1), true, "Customise (op 2) transmits");
    assert.equal(resolveActionWidget(manager as any, child), toggle, "a graphic child click runs the parent button");
    const childMenu = deriveMenuEntriesForWidget(
        child,
        false,
        (w) => manager.getWidgetFlags(w),
        (uid) => manager.getWidgetByUid(uid),
        (w) => manager.getWidgetOpMask(w),
    ).map((entry) => entry.option);
    assert.ok(childMenu.includes("Customise"), "long-press on the hotkey graphic lists Customise");

    manager.openSubInterface((MOBILE_ROOT << 16) | 27, HOTKEY_SETTINGS, 0);
    run(2095);
    assert.ok(manager.getWidgetByUid(HOTKEY_SETTINGS << 16), "Hotkey Settings opens and its init script runs");

    run(876, [0, 0]);
    run(7408);
    const taggingSlot = manager.findWidget(HOTKEYS, 19);
    const taggingIcon = (taggingSlot?.children ?? []).find((entry: any) => entry && (entry.fileId | 0) === -1);
    assert.ok(taggingSlot && taggingIcon, "the NPC tagging hotkey is drawn");
    assert.equal(resolveActionWidget(manager as any, taggingIcon), taggingSlot, "a tap on the tagging icon is the slot");
    vm.invokeEventHandler(resolveActionWidget(manager as any, taggingIcon), "onOp", { opIndex: 1 });
    assert.equal(vm.lastError, null, `tagging slot onOp failed: ${vm.lastError}`);
    assert.equal(vars.getVarbit(11518), 1, "the tagging hotkey turns NPC tagging on");
    assert.equal(clientOwnedOps.list("npc").length, 0, "script 7583 flips tagging without installing Tag");
    run(7581);
    assert.deepEqual(
        clientOwnedOps.list("npc").map((op) => op.label),
        ["Tag", "Tag-All"],
        "NPC tagging installs Tag and Tag-All",
    );

    const tileSlot = manager.findWidget(HOTKEYS, 21);
    vm.invokeEventHandler(tileSlot, "onOp", { opIndex: 1 });
    assert.equal(vm.lastError, null, `tile slot onOp failed: ${vm.lastError}`);
    assert.equal(vars.getVarbit(16112), 1, "the tile highlighting hotkey turns the mode on");
    assert.deepEqual(
        clientOwnedOps.list("tile").map((op) => op.label),
        ["Mark tile"],
        "tile highlighting installs Mark tile",
    );

    vars.setVarbit(16112, 1);
    run(7587);
    assert.deepEqual(
        clientOwnedOps.list("tile").map((op) => op.label),
        ["Mark tile"],
        "tile highlighting installs Mark tile",
    );
    assert.equal(client.minimenuBlockModes[MINIMENU_BLOCK_ENTITY], 0, "tile highlighting hides entity options");
    assert.equal(client.minimenuBlockModes[MINIMENU_BLOCK_WALK], 0, "tile highlighting hides Walk here");

    const hans = vm.context.npcTypeLoader.load(0) ?? vm.context.npcTypeLoader.load(3105);
    const typeId = hans?.id ?? 3105;
    const hansName = hans?.name ?? "Hans";
    assert.equal(vars.getVarbit(14168), 0, "login leaves NPC highlight mode off");
    clientOwnedOps.npcTarget = { uid: 42, creationCycle: 0, typeId, name: hansName };
    run(6688);
    assert.equal(highlights.npc.has(6, 42, 0), true, "Tag stores that NPC");
    assert.equal(highlights.npc.styleFor(42), undefined, "a stored tag draws no outline while highlight mode is off");
    run(6688);
    assert.equal(highlights.npc.has(6, 42, 0), false, "Tag again removes the stored tag");
    clientOwnedOps.npcTarget = undefined;

    const tagMenu: any[] = [];
    appendNpcClientOps(
        tagMenu,
        {
            uid: 42,
            typeId,
            name: hansName,
            combatLevel: hans?.combatLevel ?? 0,
            localX: 0,
            localY: 0,
            tileX: 3222,
            tileY: 3218,
            plane: 0,
        },
        { osrsClient: client },
    );
    const tag = tagMenu.find((entry) => entry.option === "Tag");
    assert.ok(tag?.onClick, "Tag is on the NPC menu");
    tag.onClick();
    assert.equal(vars.getVarbit(14168), 0, "Tag leaves NPC highlight mode as the cache left it");
    assert.equal(highlights.npc.has(6, 42, 0), true, "cache script 6688 stores that NPC");
    assert.equal(highlights.npc.styleFor(42), undefined, "a stored tag draws no outline while highlight mode is off");
    tag.onClick();
    assert.equal(highlights.npc.has(6, 42, 0), false, "Tag again removes the stored tag");

    vars.setVarbit(14168, 1);
    vars.setVarbit(14169, 1);
    vars.setVarbit(14170, 1);
    vars.setVarbit(14171, 2);
    run(6684);
    run(7432, [25]);
    tag.onClick();
    assert.equal(highlights.npc.has(6, 42, 0), true, "Tag outlines that NPC");
    const taggedStyle = highlights.npc.styleFor(42);
    assert.ok(taggedStyle, "Tag leaves the cache highlight style the renderer can draw");
    assert.equal(taggedStyle!.color, DEFAULT_NPC_HIGHLIGHT_COLOUR, "Tag uses the cache NPC highlight colour");
    assert.equal(taggedStyle!.width, 2, "cache script 6687 sets outline width 2");
    assert.equal(taggedStyle!.alpha, 0.5, "cache script 6687 sets highlight alpha 50");
    assert.equal((taggedStyle!.flags & 1) !== 0, true, "cache script 6687 sets the outline flag");
    assert.equal((taggedStyle!.flags & 2) !== 0, true, "cache script 6687 sets the tile flag");
    assert.equal((taggedStyle!.flags & 8) !== 0, true, "default tile highlight fills the tile");
    assert.equal(highlights.npc.active, true, "the tagged NPC outline is active");
    assert.ok(
        overlays.npcNameLabels().some((label) =>
            label.npcUid === 42 &&
            label.text === hansName &&
            label.fontId === FONT_PLAIN_12 &&
            label.color === DEFAULT_NPC_HIGHLIGHT_COLOUR
        ),
        "Tag runs cache script 6698: name, p12_full, and the cache text colour",
    );

    tag.onClick();
    assert.equal(highlights.npc.has(6, 42, 0), false, "Tag again removes the outline");

    vars.resetVarps();
    highlights.reset();
    overlays.reset();
    clientOwnedOps.reset();
    vars.setVarbit(11518, 1);
    vars.setVarbit(14168, 1);
    vars.setVarbit(14169, 1);
    vars.setVarbit(14170, 1);
    vars.setVarbit(14171, 2);
    run(876, [0, 0]);
    run(7581);
    tag.onClick();
    assert.ok(highlights.npc.styleFor(42), "login restore kept through 876 leaves the cache outline style");
    tag.onClick();

    vars.resetVarps();
    highlights.reset();
    overlays.reset();
    clientOwnedOps.reset();
    run(876, [0, 0]);
    vars.setVarbit(11518, 1);
    vars.setVarbit(14168, 1);
    vars.setVarbit(14169, 1);
    vars.setVarbit(14170, 1);
    vars.setVarbit(14171, 2);
    run(7581);
    tag.onClick();
    assert.equal(highlights.npc.has(6, 42, 0), true, "Tag still stores the NPC after a handshake wipe");
    assert.equal(highlights.npc.styleFor(42), undefined, "a handshake wipe leaves 6687's login style unset until 6684");
    run(6684);
    assert.ok(highlights.npc.styleFor(42), "cache script 6684 rebuilds the outline style from the restored bits");
    tag.onClick();

    vars.setVarbit(14168, 1);
    vars.setVarbit(14169, 1);
    vars.setVarbit(14170, 1);
    vars.setVarbit(14171, 2);
    run(6684);
    run(7581);
    vars.setVarbit(16112, 1);
    run(7587);
    tag.onClick();
    tag.onClick();

    client.npcEcs = {
        forEachActive(visit: (id: number) => void) {
            visit(1);
        },
        getLevel: () => 0,
        getWorldViewId: () => -1,
        getNpcTypeId: () => typeId,
        getServerId: () => 42,
        getMapId: () => (50 << 8) | 50,
        getX: () => 22 * 128,
        getY: () => 18 * 128,
        getSize: () => 1,
    };
    assert.equal(collectTaggedNpcHighlightNames(client).length, 0, "untagging removes the NPC name");

    const wrapped = tagMenu.map((entry) => {
        const orig = entry.onClick;
        return {
            ...entry,
            onClick: (_e: any, _evt: any, ctx: any) => {
                const clientOwned = entry.option === "Tag" || entry.option === "Tag-All" || entry.option === "Mark tile";
                if (clientOwned || !ctx?.worldMenuStateDispatch) orig?.();
            },
        };
    });
    const menuState = new MenuState();
    const simple = worldEntriesToSimple(wrapped, { menuState, registerWithState: true });
    const tagRow = simple.find((entry) => entry.option === "Tag")!;
    assert.equal(tagRow.opcode! % 2000, MenuOpcode.Custom, "Tag stays a client-owned menu op");
    highlights.npc.set(6, 42, 0, false);
    menuState.invoke(tagRow.menuStateIndex!, 0, 0, { source: "menu" });
    assert.equal(highlights.npc.has(6, 42, 0), true, "choosing Tag from the world menu stores the NPC");
    let taggedFromRewrittenOpcode = false;
    performWorldEntryAction(
        {
            osrsClient: { menuTile: undefined },
            onInteractHighlightEntryInvoked() {},
            toGLClickXY() { return undefined; },
            spawnClickCross() {},
        } as any,
        { option: "Tag", opcode: MenuOpcode.NpcFirstOption, targetType: MenuTargetType.NPC } as any,
        () => { taggedFromRewrittenOpcode = true; },
        undefined,
        undefined,
        { worldMenuStateDispatch: true } as any,
    );
    assert.equal(taggedFromRewrittenOpcode, true, "Tag still runs when the menu opcode is an NPC option");

    const taggingMenu = deriveMenuEntriesForWidget(
        taggingSlot,
        false,
        (w) => manager.getWidgetFlags(w),
        (uid) => manager.getWidgetByUid(uid),
        (w) => manager.getWidgetOpMask(w),
    ).map((entry) => entry.option);
    assert.ok(taggingMenu.includes("Hide tagged NPCs"), "with highlights on, the tagging hotkey offers Hide tagged NPCs");
    vm.invokeEventHandler(taggingSlot, "onOp", { opIndex: 2 });
    assert.equal(vars.getVarbit(14168), 1, "cache script 7423 ignores Show / Hide tagged NPCs");
    toggleNpcHighlights({ osrsClient: client });
    assert.equal(vars.getVarbit(14168), 0, "Hide tagged NPCs turns highlight mode off");
    assert.equal(highlights.npc.styleFor(42), undefined, "hiding tagged NPCs clears the outline style");
    toggleNpcHighlights({ osrsClient: client });
    assert.equal(vars.getVarbit(14168), 1, "Show tagged NPCs turns highlight mode back on");
    assert.ok(highlights.npc.styleFor(42), "showing tagged NPCs restores the outline style");

    const hansEcs = {
        forEachActive(visit: (id: number) => void) {
            visit(1);
        },
        getLevel: () => 0,
        getWorldViewId: () => -1,
        getNpcTypeId: () => typeId,
        getServerId: () => 42,
        getMapId: () => (50 << 8) | 50,
        getX: () => 22 * 128,
        getY: () => 18 * 128,
        getSize: () => 1,
    };
    client.npcEcs = hansEcs;
    const tileEntries = collectNpcHighlightTileEntries(client);
    assert.ok(tileEntries.length > 0, "a tagged NPC highlights the tiles it stands on");
    assert.equal(tileEntries[0].colorRgb, DEFAULT_NPC_HIGHLIGHT_COLOUR);
    assert.equal(tileEntries[0].fillAlpha, 0.5, "default tile highlight fills at cache alpha 50");
    highlights.npc.configure(4, 0xc0c000, 2, 100, 529);
    highlights.npc.set(4, 42, 0, true);
    assert.deepEqual(collectNpcHighlightTileEntries(client), tileEntries, "a tap's outline leaves the tagged tile alone");
    highlights.npc.set(4, 42, 0, false);
    const names = collectTaggedNpcHighlightNames(client);
    assert.ok(
        names.some((entry) => entry.text === hansName && entry.fontId === FONT_PLAIN_12 && entry.color === DEFAULT_NPC_HIGHLIGHT_COLOUR),
        "a tagged NPC shows its name in p12_full and the cache text colour",
    );

    client.npcEcs = {
        ...hansEcs,
        getWorldViewId: () => 3,
    };
    assert.ok(
        collectTaggedNpcHighlightNames(client).some((entry) => entry.text === hansName),
        "a tagged NPC on a boat deck still yields its name for the world-view projection",
    );

    // Stationary 2×2 at southwest (3204, 3204): centre fine coords are one tile north-east.
    client.npcEcs = {
        ...hansEcs,
        getX: () => 4 * 128 + 2 * 64,
        getY: () => 4 * 128 + 2 * 64,
        getSize: () => 2,
    };
    const footprint = collectNpcHighlightTileEntries(client).map((entry) => `${entry.x},${entry.y}`).sort();
    assert.deepEqual(
        footprint,
        ["3204,3204", "3204,3205", "3205,3204", "3205,3205"],
        "a 2×2 NPC highlights its southwest footprint, not the tiles past its centre",
    );

    client.npcEcs = hansEcs;
    const juvenile = vm.context.npcTypeLoader.load(4436);
    const feralForm = vm.context.npcTypeLoader.load(4431);
    const juvenileName = String(juvenile?.name ?? "Vampyre Juvenile");
    const feralName = String(feralForm?.name ?? "Feral Vampyre");
    assert.notEqual(juvenileName, feralName, "the juvenile and feral cache names differ");
    overlays.deleteNpc(42, manager);
    highlights.npc.set(6, 42, 0, false);
    clientOwnedOps.npcTarget = { uid: 42, creationCycle: 0, typeId: juvenile?.id ?? 4436, name: juvenileName };
    vars.setVarbit(14168, 1);
    vars.setVarbit(14169, 1);
    run(6688);
    client.npcEcs = {
        ...hansEcs,
        getNpcTypeId: () => juvenile?.id ?? 4436,
    };
    assert.ok(
        collectTaggedNpcHighlightNames(client).some((entry) => entry.text === juvenileName),
        "Tag writes the juvenile name onto the overlay",
    );
    client.npcEcs = {
        ...hansEcs,
        getNpcTypeId: () => feralForm?.id ?? 4431,
    };
    overlays.setNpcName?.(42, juvenileName);
    assert.equal(highlights.npc.has(6, 42, 0), true, "a same-update type change keeps the individual Tag");
    assert.ok(
        collectTaggedNpcHighlightNames(client).some((entry) => entry.text === feralName),
        "a type change rebuilds the tagged label for the new form",
    );
    assert.equal(
        collectTaggedNpcHighlightNames(client).some((entry) => entry.text === juvenileName),
        false,
        "a type change does not keep the previous form's name",
    );
    highlights.group.set(6, "hans-group", 0, true);
    const overlayUid = overlays.get(overlays.getNpc(42))?.widget?.uid;
    retireNpcHighlight(client, 42, manager);
    assert.equal(highlights.npc.has(6, 42, 0), false, "despawning a tagged NPC drops that index's Tag");
    assert.equal(highlights.group.has(6, "hans-group", 0), true, "Tag-All groups stay after one NPC despawns");
    assert.equal(overlays.getNpc(42), -1, "despawning a tagged NPC removes its name overlay");
    if (typeof overlayUid === "number") {
        assert.equal(manager.getWidgetByUid(overlayUid), undefined, "despawning unregisters the name overlay widget");
    }
    assert.equal(
        collectTaggedNpcHighlightNames(client).some((entry) => entry.text === hansName),
        false,
        "a new NPC at the same index does not inherit the previous actor's name",
    );
    highlights.group.set(6, "hans-group", 0, false);
    tag.onClick();
    assert.equal(highlights.npc.has(6, 42, 0), true, "Tag still stores the NPC after a despawn cleanup");
    vars.setVarbit(14169, 0);
    assert.equal(collectTaggedNpcHighlightNames(client).length, 0, "Display name Off hides the tagged NPC name");
    vars.setVarbit(14169, 1);
    vars.setVarbit(14171, 1);
    run(6684);
    assert.equal(
        collectNpcHighlightTileEntries(client)[0]?.fillAlpha,
        0,
        "tile outline-only does not fill the tile",
    );
    vars.setVarbit(14171, 2);
    run(6684);

    const packed = packWorldMapCoord({ x: 3222, y: 3218, plane: 0 });
    clientOwnedOps.tileTarget = { packed };
    run(4762);
    assert.equal(tiles.has(packed, 6, 1), true, "Mark tile highlights the clicked tile");
    run(4762);
    assert.equal(tiles.has(packed, 6, 1), false, "Mark tile again clears the highlight");
    clientOwnedOps.tileTarget = undefined;

    const walk: OsrsMenuEntry = {
        option: "Walk here",
        targetId: -1,
        targetType: MenuTargetType.NONE,
        targetName: "",
        targetLevel: -1,
    };
    const mark: OsrsMenuEntry = {
        option: "Mark tile",
        targetId: -1,
        targetType: MenuTargetType.NONE,
        targetName: "",
        targetLevel: -1,
    };
    const filtered = worldEntriesToSimple([walk, mark], { blockModes: client.minimenuBlockModes }).map((e) => e.option);
    assert.ok(!filtered.includes("Walk here"), "Walk here leaves the menu while tile highlighting is on");
    assert.ok(filtered.includes("Mark tile"), "Mark tile stays so a tap can mark");

    vars.setVarbit(11518, 0);
    run(7581);
    assert.equal(clientOwnedOps.list("npc").length, 0, "turning tagging off removes Tag");
    vars.setVarbit(16112, 0);
    run(7587);
    assert.equal(clientOwnedOps.list("tile").length, 0, "turning tile highlighting off removes Mark tile");
} finally {
    clientOwnedOps.reset();
}
console.log("mobile hotkey Customise transmit, NPC tagging, and tile highlighting passed");
