import assert from "node:assert/strict";
import { test } from "node:test";
import type { MenuEntry } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";
import {
    MenuEntryAdded, type MenuOpened, type MenuOptionClicked, type MenuShouldLeftClick, type PostMenuSort,
} from "@runelite/api/events";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { ClientState } from "../game/ClientState";
import { ClickMode, InputManager } from "../game/InputManager";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { processWidgetClickInput } from "../game/widgets/input/widgetClickInput";
import { clickScene } from "./clickScene";
import { getPacketWriter } from "../network/packet";
import { clientEncoder } from "../network/packet/ClientBinaryEncoder";
import { state } from "../network/serverConnection/state";
import { runHiddenPickupAction } from "../game/widgets/input/widgetReleaseInput";
import { createPrimaryWidgetActionResolver } from "../game/widgets/input/widgetPrimaryAction";
import { minMenuSnapshot } from "../rs/cs2/minimenu";
import { onInteractHighlightEntryInvoked, resolveInteractHighlightTargetFromEntry } from "../render/render/interact/highlight4";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { widgetEntriesToSimple, worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { setMenuTransform } from "../ui/menu/menuTransforms";
import { chooseDefaultMenuEntry, shouldLeftClickOpenMenu, type SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { MenuState } from "../ui/menu/MenuState";
import { clickMenuEntry, dispatchMenuAction, menuClickListeners, type MenuActionData, openPluginMenu, setMenuEventHooks } from "../ui/menu/menuEvents";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";

ClientState.clearItemSelection();
ClientState.isSpellSelected = false;

const BACKPACK = 149 << 16;
const ORB = (160 << 16) | 20;
/** An inventory slot is a child made by a script, with an id of its own. */
const SLOT = BACKPACK + 0x8003;
const item = { uid: SLOT, parentUid: BACKPACK, groupId: 149, fileId: -1, childIndex: 3, itemId: 1205, name: "Bronze dagger", x: 0, y: 0, width: 36, height: 32,
    actions: [null, null, "Wield", null, null, null, "Drop", null, null, "Examine"], targetVerb: "Use", eventHandlers: { onOp: {} } };
const orb = { uid: ORB, groupId: 160, fileId: 20, childIndex: -1, itemId: -1, name: "Run", x: 0, y: 0, width: 20, height: 20, actions: ["Toggle Run"], eventHandlers: { onOp: {} } };
const widgets = new Map<number, any>([[BACKPACK, { uid: BACKPACK, parentUid: -1, groupId: 149, fileId: 0 }], [SLOT, item], [ORB, orb]]);
/** Every op is sent; only a dialogue's Continue is a pause button. */
const flagsOf = (w: any) => w?.buttonType === 6 ? 1 : ~1;
const manager: any = {
    canSendResumePauseButton: () => true,
    getWidgetFlags: flagsOf, getWidgetOpMask: () => -1, getWidgetByUid: (uid: number) => widgets.get(uid),
    findComponentChild: (parent: any, index: number) => parent?.uid === BACKPACK && index === 3 ? item : undefined, invalidateWidgetRender() {}, invalidateAll() {},
};
const widgetActions: any[] = [];
let hoverTarget: any;
const client: any = {
    widgetManager: manager, menuActiveSimpleEntries: [], menuOpen: false,
    renderer: { canvas: { __clicks: { getHoverTarget: () => hoverTarget } } },
    handleWidgetAction: (event: any) => dispatchMenuAction({ param0: event.slot, param1: event.widget.uid, opcode: 57, identifier: event.opIndex,
        itemId: event.itemId, option: event.option, target: event.target, screenX: 0, screenY: 0 }, () => widgetActions.push(event)),
};
const bus = new EventBus();
const source = new MenuEventSource(client, bus);
client.runeLite = { menus: source };
setMenuEventHooks(source);

/** A world menu as the scene lists it: Cancel first, the left click last. */
const ran: string[] = [];
const world = (): OsrsMenuEntry[] => [
    { option: "Cancel", targetType: MenuTargetType.NONE, targetId: -1, targetName: "", targetLevel: -1 },
    { option: "Walk here", targetType: MenuTargetType.NONE, targetId: -1, targetName: "", targetLevel: -1, onClick: () => ran.push("walk") },
    { option: "Examine", targetType: MenuTargetType.NPC, targetId: 3010, targetName: "Banker", targetLevel: -1, npcServerId: 77, mapX: 12, mapY: 13, onClick: () => ran.push("examine") },
    { option: "Talk-to", targetType: MenuTargetType.NPC, targetId: 3010, targetName: "Banker", targetLevel: -1, npcServerId: 77, mapX: 12, mapY: 13, actionIndex: 0, onClick: () => ran.push("talk") },
] as OsrsMenuEntry[];
const options = (rows: readonly SimpleMenuEntry[]) => rows.map((row) => row.option);
const names = (entries: readonly MenuEntry[]) => entries.map((entry) => entry.getOption());

/** Runs with a plugin made of these handlers. Their names are the events it subscribes to. */
function withPlugin<T>(handlers: Record<string, (event: any) => void>, run: () => T): T {
    class TestPlugin extends Plugin {
        static subscribe = Object.fromEntries(Object.keys(handlers).map((name) => [name, {}]));
    }
    // The event bus logs what a handler throws and goes on; a failed assertion must end the test.
    const errors: unknown[] = [];
    const plugin = Object.assign(new TestPlugin(), Object.fromEntries(Object.entries(handlers).map(([name, handler]) => [name, (event: any) => {
        try {
            handler(event);
        } catch (error) {
            errors.push(error);
        }
    }])));
    bus.register(plugin);
    try {
        return run();
    } finally {
        bus.unregister(plugin);
        if (errors.length > 0) throw errors[0];
    }
}

test("without a subscriber the menu is left alone", () => {
    const rows = worldEntriesToSimple(world());
    assert.deepEqual(options(rows), ["Talk-to", "Walk here", "Examine", "Cancel"]);
    assert.ok(rows.every((row) => row.menuEntry === undefined));
    assert.equal(openPluginMenu(rows), rows);
    withPlugin({ onPostMenuSort: () => assert.fail("no menu, no event") }, () => worldEntriesToSimple([]));
});

test("entries are added from the bottom up, then the sorted menu is posted", () => {
    const log: string[] = [];
    withPlugin({
        onMenuEntryAdded(event: MenuEntryAdded) {
            const entries = source.getMenu().getMenuEntries();
            assert.equal(entries.at(-1), event.getMenuEntry(), "the new entry is the top of the menu so far");
            log.push(`${event.getOption()} ${event.getType()} ${event.getIdentifier()} ${event.getActionParam0()},${event.getActionParam1()}`);
        },
        onPostMenuSort(_: PostMenuSort) {
            log.push(names(source.getMenu().getMenuEntries()).join());
        },
    }, () => worldEntriesToSimple(world()));
    assert.deepEqual(log, [
        `Cancel ${MenuAction.CANCEL} 0 0,0`, `Walk here ${MenuAction.WALK} 0 0,0`,
        `Examine ${MenuAction.EXAMINE_NPC} 77 0,0`, `Talk-to ${MenuAction.NPC_FIRST_OPTION} 77 0,0`,
        "Cancel,Examine,Walk here,Talk-to",
    ]);
});

test("a deprioritized entry sorts below Walk here", () => {
    const rows = withPlugin({
        onMenuEntryAdded: (event: MenuEntryAdded) => void (event.getOption() === "Talk-to" && event.getMenuEntry().setDeprioritized(true)),
    }, () => worldEntriesToSimple(world()));
    assert.deepEqual(options(rows), ["Walk here", "Talk-to", "Examine", "Cancel"]);
    assert.equal(chooseDefaultMenuEntry(rows, {})?.option, "Walk here");
});

test("a plugin's low priority entry below Walk here isn't the left click", () => {
    const mark = (event: MenuEntryAdded) => {
        if (event.getType() !== MenuAction.WALK) return;
        source.getMenu().createMenuEntry(-1).setOption("Mark").setType(MenuAction.RUNELITE);
    };
    const ground = world().filter((row) => row.targetType === MenuTargetType.NONE);
    const rows = withPlugin({ onMenuEntryAdded: mark }, () => worldEntriesToSimple(ground));
    assert.deepEqual(options(rows), ["Walk here", "Mark", "Cancel"]);
    assert.equal(chooseDefaultMenuEntry(rows, {})?.option, "Walk here");
    assert.equal((rows[1].menuEntry as MenuEntry).getType(), MenuAction.RUNELITE);

    // Nor one of a higher type that a plugin puts under it.
    const under = withPlugin({
        onPostMenuSort: () => void source.getMenu().createMenuEntry(-2).setOption("Mark").setType(MenuAction.RUNELITE_HIGH_PRIORITY),
    }, () => worldEntriesToSimple(ground));
    assert.deepEqual(options(under), ["Walk here", "Mark", "Cancel"]);
    assert.equal(chooseDefaultMenuEntry(under, {})?.option, "Walk here");

    // Moved to the top, it is.
    const moved = withPlugin({
        onMenuEntryAdded: mark,
        onPostMenuSort() {
            const menu = source.getMenu();
            menu.setMenuEntries([...menu.getMenuEntries()].sort((a, b) => Number(a.getOption() === "Mark") - Number(b.getOption() === "Mark")));
        },
    }, () => worldEntriesToSimple(ground));
    assert.deepEqual(options(moved), ["Mark", "Walk here", "Cancel"]);
    assert.equal(chooseDefaultMenuEntry(moved, {})?.option, "Mark");
});

test("the entry a plugin puts last is the left click", () => {
    const rows = withPlugin({
        onPostMenuSort() {
            const menu = source.getMenu();
            const entries = menu.getMenuEntries();
            menu.setMenuEntries([...entries.filter((e) => e.getOption() !== "Examine"), entries.find((e) => e.getOption() === "Examine")!]);
        },
    }, () => worldEntriesToSimple(world()));
    assert.deepEqual(options(rows), ["Examine", "Talk-to", "Walk here", "Cancel"]);
    assert.equal(chooseDefaultMenuEntry(rows, {})?.option, "Examine");
});

test("createMenuEntry counts from the bottom, or from the top when negative, and posts no MenuEntryAdded", () => {
    let added = 0;
    const rows = withPlugin({
        onMenuEntryAdded: () => void added++,
        onPostMenuSort() {
            const menu = source.getMenu();
            menu.createMenuEntry(1).setOption("above Cancel");
            menu.createMenuEntry(-1).setOption("top");
            menu.createMenuEntry(-2).setOption("under the top");
            assert.throws(() => menu.createMenuEntry(99), RangeError);
            assert.throws(() => menu.createMenuEntry(-99), RangeError);
            const [entry] = menu.getMenuEntries();
            assert.throws(() => menu.setMenuEntries([entry, entry]), /twice/);
            assert.throws(() => menu.setMenuEntries([source.getMenu().createMenuEntry(-1).createSubMenu().createMenuEntry(0)]), /belong/);
            menu.removeMenuEntry(menu.getMenuEntries().at(-1)!);
        },
    }, () => worldEntriesToSimple(world()));
    assert.equal(added, 4);
    assert.deepEqual(options(rows), ["top", "under the top", "Talk-to", "Walk here", "Examine", "above Cancel", "Cancel"]);
    const created = rows[0];
    assert.deepEqual([created.opcode, created.identifier, created.param0, created.param1, created.itemId], [MenuAction.RUNELITE, 0, 0, 0, -1]);
});

test("a click posts once, then runs the entry's callback, then the game's action", () => {
    const log: string[] = [];
    let consume = false;
    const click = (option: string) => {
        const state = new MenuState();
        const rows = worldEntriesToSimple(world(), { menuState: state });
        state.invoke(rows.find((row) => row.option === option)!.menuStateIndex!);
    };
    withPlugin({
        onMenuEntryAdded(event: MenuEntryAdded) {
            if (event.getOption() === "Talk-to") event.getMenuEntry().setOption("Chat").onClick(() => log.push("callback"));
        },
        onMenuOptionClicked(event: MenuOptionClicked) {
            log.push(`${event.getMenuOption()} ${event.getMenuAction()} ${event.getId()}`);
            if (consume) event.consume();
        },
    }, () => {
        const listener = (action: MenuActionData) => { log.push(`old hook ${action.option}`); return false; };
        menuClickListeners.add(listener);
        ran.length = 0;
        click("Chat");
        assert.deepEqual(log.splice(0), [`Chat ${MenuAction.NPC_FIRST_OPTION} 77`, "callback", "old hook Talk-to"], "the game keeps its own text");
        assert.deepEqual(ran, ["talk"]);
        consume = true;
        click("Chat");
        assert.deepEqual(log.splice(0), [`Chat ${MenuAction.NPC_FIRST_OPTION} 77`, "callback"], "consumed: no action");
        assert.deepEqual(ran, ["talk"]);
        menuClickListeners.delete(listener);
    });
});

test("a plugin's own entry runs only its callback, and a changed type runs the new one", () => {
    const seen: MenuActionData[] = [];
    const listener = (action: MenuActionData) => { seen.push({ ...action }); return true; };
    menuClickListeners.add(listener);
    let called = 0;
    withPlugin({
        onPostMenuSort() {
            source.getMenu().createMenuEntry(-1).setOption("Mark").onClick(() => called++);
            source.getMenu().getMenuEntries().find((e) => e.getOption() === "Talk-to")!.setType(MenuAction.NPC_SECOND_OPTION);
        },
    }, () => {
        const state = new MenuState();
        const rows = worldEntriesToSimple(world(), { menuState: state });
        assert.equal(chooseDefaultMenuEntry(rows, {})?.option, "Mark");
        state.invoke(rows[0].menuStateIndex!);
        assert.deepEqual([called, seen.length], [1, 0]);
        state.invoke(rows[1].menuStateIndex!);
        assert.deepEqual([seen[0].opcode, seen[0].identifier], [MenuAction.NPC_SECOND_OPTION, 77]);
        // The same row when it runs its own handler, as Walk here does.
        clickMenuEntry(rows[1], () => assert.fail("the row's own handler must not run"));
        assert.deepEqual([seen[1].opcode, seen[1].identifier], [MenuAction.NPC_SECOND_OPTION, 77]);
    });
    menuClickListeners.delete(listener);
});

test("MenuShouldLeftClick is asked only when the menu would not open", () => {
    let asked = 0;
    withPlugin({ onMenuShouldLeftClick(event: MenuShouldLeftClick) { asked++; event.setForceRightClick(true); } }, () => {
        const rows = worldEntriesToSimple(world());
        assert.equal(shouldLeftClickOpenMenu(rows, true), true);
        assert.equal(asked, 0);
        assert.equal(shouldLeftClickOpenMenu(rows, false), true);
        assert.equal(asked, 1);
    });
});

test("MenuOpened posts once for a menu drawn on many frames, and can add to it", () => {
    let posts = 0;
    withPlugin({
        onMenuOpened(event: MenuOpened) {
            posts++;
            assert.equal(event.getFirstEntry()?.getOption(), "Talk-to");
            assert.deepEqual(names(event.getMenuEntries()), ["Cancel", "Examine", "Walk here", "Talk-to"]);
            const parent = source.getMenu().createMenuEntry(1).setOption("Colour");
            parent.createSubMenu().createMenuEntry(0).setOption("Red");
            parent.getSubMenu()!.createMenuEntry(0).setOption("Blue");
        },
    }, () => {
        const rows = worldEntriesToSimple(world());
        const opened = openPluginMenu([...rows]);
        assert.deepEqual(options(opened), ["Talk-to", "Walk here", "Examine", "Colour", "Cancel"]);
        assert.deepEqual(options(opened[3].subEntries!), ["Red", "Blue"]);
        assert.equal(openPluginMenu([...rows]), opened);
        assert.equal(posts, 1);
    });
});

test("MenuOpened can leave entries out", () => {
    const rows = worldEntriesToSimple(world());
    const opened = withPlugin({
        onMenuOpened(event: MenuOpened) {
            event.setMenuEntries(event.getMenuEntries().filter((entry) => entry.getOption() !== "Examine").reverse());
            assert.equal(event.getFirstEntry()?.getOption(), "Cancel");
            assert.deepEqual(names(source.getMenu().getMenuEntries()), ["Talk-to", "Walk here", "Cancel"]);
        },
    }, () => openPluginMenu([...rows]));
    assert.deepEqual(options(opened), ["Cancel", "Walk here", "Talk-to"]);
});

test("a backpack item's entries carry its component, slot, item and op", () => {
    const log: unknown[] = [];
    withPlugin({
        onMenuEntryAdded(event: MenuEntryAdded) {
            const entry = event.getMenuEntry();
            log.push([entry.getOption(), entry.getType(), entry.getIdentifier(), entry.getParam0(), entry.getParam1(), entry.getItemId(), entry.isItemOp(), entry.getItemOp()]);
            if (entry.getOption() === "Wield") assert.equal(entry.getWidget()?.getItemId(), 1205);
        },
    }, () => deriveMenuEntriesForWidget(item, false, () => ~1));
    assert.deepEqual(log.find((row) => (row as unknown[])[0] === "Wield"), ["Wield", MenuAction.CC_OP, 3, 3, BACKPACK, 1205, true, 2]);
    assert.deepEqual((log.find((row) => (row as unknown[])[0] === "Use") as unknown[]).slice(1, 3), [MenuAction.WIDGET_TARGET, 0]);
    assert.deepEqual(log.at(0), ["Cancel", MenuAction.CANCEL, 0, 0, 0, -1, false, -1]);
});

test("a selected spell's entry on an item is a WIDGET_TARGET_ON_WIDGET", () => {
    Object.assign(ClientState, { isSpellSelected: true, selectedSpellTargetMask: 0x10, selectedSpellActionName: "Cast", selectedSpellName: "Low Level Alchemy" });
    const log: unknown[] = [];
    withPlugin({
        onMenuEntryAdded: (event: MenuEntryAdded) => void log.push([event.getOption(), event.getType(), event.getIdentifier(), event.getActionParam0(), event.getActionParam1(), event.getItemId()]),
    }, () => deriveMenuEntriesForWidget(item, false, () => ~1));
    ClientState.isSpellSelected = false;
    assert.deepEqual(log, [["Cancel", MenuAction.CANCEL, 0, 0, 0, -1], ["Cast", MenuAction.WIDGET_TARGET_ON_WIDGET, 0, 3, BACKPACK, 1205]]);
});

test("an opened interface menu posts each entry once, and a list built to draw posts none", () => {
    const added: string[] = [];
    withPlugin({
        onMenuEntryAdded(event: MenuEntryAdded) {
            added.push(event.getOption());
            if (event.getOption() === "Toggle Run") source.getMenu().createMenuEntry(-1).setOption("Mine");
        },
    }, () => {
        deriveMenuEntriesForWidget(orb, false, () => ~1, undefined, undefined, "drawn");
        const rows = deriveMenuEntriesForWidget(orb, false, () => ~1, undefined, undefined, "opening");
        assert.deepEqual(added, []);
        const menu = widgetEntriesToSimple(rows as any, { ui: {}, chosenWidget: orb, scheduleRender: () => {} });
        assert.deepEqual(added, ["Cancel", "Toggle Run"]);
        assert.deepEqual(options(menu), ["Toggle Run", "Mine", "Cancel"], "sorted again: a RUNELITE entry is low priority");
    });
});

const primary = createPrimaryWidgetActionResolver(
    { getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }), getLeftClickOpensMenu: () => false } as any, {} as any, manager, {} as any);

/** A real left click on a component. Returns the op handlers that ran. */
function clickWidget(widget: any, more: { deps?: object; targetMask?: number } = {}): string[] {
    const handlers: string[] = [];
    const deps: any = {
        getCs2Vm: () => ({ invokeEventHandler: (_: any, name: string) => { handlers.push(name); return true; } }),
        getSpellSelection: () => ({
            getWidgetTargetMask: () => more.targetMask ?? 0, clearSelectedSpell: () => { handlers.push("deselected"); ClientState.isSpellSelected = false; },
            resolveSpellSelectionFromWidget: (_: any, widgetId: number, childIndex: number, itemId: number) => ({ widgetId, childIndex, itemId }),
            setSelectedSpell: () => handlers.push("selected"),
        }),
        handleTradeWidgetAction: () => false, buildWidgetActionPayload: () => null,
        executeScriptListener() {}, getTransmitCycles: () => ({ cycleCntr: 0 }), getLeftClickOpensMenu: () => false, ...more.deps,
    };
    const input = new InputManager();
    input.clickMode3 = ClickMode.LEFT;
    input.saveClickX = input.saveClickY = 5;
    const interaction: any = { clickedWidget: null, clickedWidgetParent: null, clickedWidgetHandled: false,
        resolveClickedWidgetParent: () => null, handleTradeRequestChatClick: () => false, isWidgetDraggable: () => false };
    processWidgetClickInput(deps, { cachedHoverHits: null } as any, { input, collectFromAllRoots: () => [widget], getWidgetFlags: flagsOf } as any,
        manager, interaction, primary, true);
    return handlers;
}
const clickOrb = () => clickWidget(orb);

test("a left click on an interface button posts MenuOptionClicked before its scripts run", () => {
    const clicks: unknown[] = [];
    let consume = false;
    withPlugin({
        onMenuOptionClicked(event: MenuOptionClicked) {
            clicks.push([event.getMenuOption(), event.getMenuAction(), event.getId(), event.getParam0(), event.getParam1()]);
            if (consume) event.consume();
        },
    }, () => {
        assert.deepEqual(clickOrb(), ["onOp"]);
        assert.deepEqual(clicks.splice(0), [["Toggle Run", MenuAction.CC_OP, 1, -1, ORB]]);
        consume = true;
        assert.deepEqual(clickOrb(), []);
        assert.equal(clicks.length, 1);
    });
});

const removeOps = (...names: string[]) => () => {
    const menu = source.getMenu();
    menu.setMenuEntries(menu.getMenuEntries().filter((entry) => !names.includes(entry.getOption())));
};

test("an op a plugin removes is not the left click, and the press script still runs", () => {
    const button = { ...orb, eventHandlers: { onOp: {}, onClick: {} } };
    withPlugin({ onPostMenuSort: removeOps("Toggle Run") }, () => assert.deepEqual(clickWidget(button), ["onClick"]));
    withPlugin({ onPostMenuSort: removeOps("Toggle Run", "Cancel") }, () => assert.deepEqual(clickWidget(button), ["onClick"], "an empty menu"));
    assert.deepEqual(clickWidget(button), ["onClick", "onOp"], "the same button without the plugin");
    withPlugin({ onPostMenuSort: removeOps("Wield") }, () => assert.equal(primary(item).option, "Use", "the next one is"));
    withPlugin({ onPostMenuSort: removeOps("Wield", "Use", "Drop") }, () => {
        const action = primary(item);
        assert.deepEqual([action.option, action.opIndex, action.removed], ["Examine", 10, undefined]);
    });
    // Its own menu has only Cancel: its script is the click.
    withPlugin({ onPostMenuSort: () => {} }, () => assert.deepEqual(clickWidget({ ...orb, actions: [] }), ["onOp"]));
});

test("every kind of left click on an interface posts one MenuOptionClicked, which can stop it", () => {
    const clicks: unknown[] = [];
    let consume = false;
    const spell = { uid: (218 << 16) | 47, groupId: 218, fileId: 47, childIndex: -1, itemId: -1, name: "Curse", spriteId: 1, x: 0, y: 0, width: 20, height: 20,
        targetVerb: "Cast", flags: 0, eventHandlers: { onOp: {} } };
    const click = (run: () => string[]) => [run(), clicks.splice(0)];
    withPlugin({
        onMenuOptionClicked(event: MenuOptionClicked) {
            clicks.push([event.getMenuOption(), event.getMenuAction()]);
            if (consume) event.consume();
        },
    }, () => {
        const target = () => { ClientState.isSpellSelected = false; return clickWidget(spell, { targetMask: 2 }); };
        assert.deepEqual(click(target), [["selected"], [["Cast", MenuAction.WIDGET_TARGET]]], "a spell that needs a target");
        ClientState.isSpellSelected = false;
        assert.deepEqual(click(() => clickWidget(spell)), [[], [["Cast", MenuAction.WIDGET_TARGET]]], "a spell that needs none, such as a teleport");
        const elsewhere = () => { ClientState.isSpellSelected = true; ClientState.selectedSpellTargetMask = 2; return clickWidget(orb); };
        assert.deepEqual(click(elsewhere), [["deselected"], [["Cancel", MenuAction.CANCEL]]], "a component the selected spell can't target");
        consume = true;
        assert.deepEqual(click(target), [[], [["Cast", MenuAction.WIDGET_TARGET]]]);
        assert.deepEqual(click(elsewhere), [[], [["Cancel", MenuAction.CANCEL]]]);
        assert.equal(ClientState.isSpellSelected, true);
        ClientState.isSpellSelected = false;

        // The dialogue's Continue: the server hears of it unless a plugin stops it.
        const pause = { uid: (231 << 16) | 5, groupId: 231, fileId: 5, childIndex: -1, itemId: -1, text: "Click here to continue", buttonType: 6, x: 0, y: 0, width: 20, height: 20 };
        const continued = () => { manager.meslayerContinueWidget = null; clickWidget(pause); return manager.meslayerContinueWidget ? ["continued"] : []; };
        assert.deepEqual(click(continued), [[], [["Continue", MenuAction.WIDGET_CONTINUE]]]);
        consume = false;
        assert.deepEqual(click(continued), [["continued"], [["Continue", MenuAction.WIDGET_CONTINUE]]]);

        // One that goes on to the client's own dispatch, and one saved at a press whose component is gone.
        const { entry } = primary(item);
        const act = () => client.handleWidgetAction({ widget: item, slot: 3, itemId: 1205, opIndex: 3, option: "Wield", target: "" });
        assert.deepEqual(click(() => (clickMenuEntry(entry, act), [])), [[], [["Wield", MenuAction.CC_OP]]]);
        const held: any = { clickedWidget: item, pickupAction: { widget: item, action: primary(item) }, isDraggingWidget: false, isWidgetInteractionStale: () => true, clearWidgetInteractionState() {} };
        // Some components act on their own here, without the dispatch.
        consume = true;
        const acted: string[] = [];
        const own: any = { handleWidgetAction: () => acted.push("acted") };
        assert.deepEqual(click(() => (runHiddenPickupAction(own, {} as any, manager, held), acted)), [[], [["Wield", MenuAction.CC_OP]]]);
    });
});

test("a spell's own op asks once whether a left click runs it", () => {
    const home = { uid: (218 << 16) | 6, groupId: 218, fileId: 6, childIndex: -1, itemId: -1, name: "Home Teleport", x: 0, y: 0, width: 20, height: 20,
        actions: ["Cast"], eventHandlers: { onOp: {} } };
    let asked = 0;
    withPlugin({ onMenuShouldLeftClick: () => void asked++ }, () => assert.deepEqual(clickWidget(home), ["onOp"]));
    assert.equal(asked, 1);
});

test("a plugin can put another op of a spell on top", () => {
    const spell = { uid: (218 << 16) | 40, groupId: 218, fileId: 40, childIndex: -1, itemId: -1, name: "High Level Alchemy", x: 0, y: 0, width: 20, height: 20,
        actions: [null, null, null, null, null, "Warnings"], targetVerb: "Cast", eventHandlers: { onOp: {} } };
    widgets.set(spell.uid, spell);
    widgetActions.length = 0;
    const warningsOnTop = (change: (entry: MenuEntry) => void, expected: string[]) => withPlugin({
        onPostMenuSort() {
            const menu = source.getMenu();
            const warnings = menu.getMenuEntries().find((e) => e.getOption() === "Warnings")!;
            menu.setMenuEntries([...menu.getMenuEntries().filter((e) => e !== warnings), warnings]);
            change(warnings);
        },
    }, () => {
        const opened: string[] = [];
        const handlers = clickWidget(spell, { targetMask: 2, deps: { openWidgetMenuAt: () => opened.push("menu opened") } });
        assert.deepEqual([...handlers, ...opened], expected);
    });
    warningsOnTop(() => {}, ["menu opened"]);
    warningsOnTop((entry) => entry.setType(MenuAction.CC_OP), []);
    assert.deepEqual(widgetActions.splice(0).at(-1)?.opIndex, 6);
    assert.deepEqual(clickWidget(spell, { targetMask: 2 }), ["selected"]);
    ClientState.isSpellSelected = false;
});

/** A left click on the ground through the real interaction pass. Returns what the client did, in order. */
function clickGround(): string[] {
    const did: string[] = [];
    const listener = (action: MenuActionData) => { did.push(action.option); return true; };
    menuClickListeners.add(listener);
    try {
        clickScene("left", { tileX: 3190, tileY: 9834, plane: 0 }, {
            hasCloseOnOutsideClickModal: () => true, closeModalInterface: () => did.push("modal closed"),
            clearSelectedSpell: () => { did.push("deselected"); ClientState.isSpellSelected = false; },
        });
    } finally {
        menuClickListeners.delete(listener);
    }
    return did;
}

test("consuming a click on the ground also keeps the open interface and the selected spell", () => {
    assert.deepEqual(clickGround(), ["modal closed", "Walk here"]);
    const seen: string[] = [];
    let consume = false;
    withPlugin({ onMenuOptionClicked: (event: MenuOptionClicked) => { seen.push(event.getMenuOption()); if (consume) event.consume(); } }, () => {
        assert.deepEqual(clickGround(), ["modal closed", "Walk here"]);
        consume = true;
        assert.deepEqual(clickGround(), []);
        ClientState.isSpellSelected = true;
        assert.deepEqual(clickGround(), []);
        assert.equal(ClientState.isSpellSelected, true);
        consume = false;
        assert.deepEqual(clickGround(), ["modal closed", "deselected", "Cancel"]);
    });
    assert.deepEqual(seen, ["Walk here", "Walk here", "Cancel", "Cancel"], "one event for each click");
});

test("a world menu a plugin emptied has nothing to click", () => {
    withPlugin({ onPostMenuSort: () => void source.getMenu().setMenuEntries([]) }, () => assert.deepEqual(clickGround(), []));
    withPlugin({ onPostMenuSort: removeOps("Walk here") }, () => assert.ok(!clickGround().includes("Walk here")));
    withPlugin({ onMenuEntryAdded: (event: MenuEntryAdded) => void (event.getOption() === "Cancel" && event.getMenuEntry().setOption("Close menu")) },
        () => assert.deepEqual(clickGround(), ["modal closed", "Walk here"]));
});

test("a changed world row runs only its new action", () => {
    ran.length = 0;
    const seen: MenuActionData[] = [];
    const listener = (action: MenuActionData) => { seen.push({ ...action }); return false; };
    menuClickListeners.add(listener);
    const flags: unknown[] = [];
    const rows = (type: MenuAction, param1 = 0) => withPlugin({
        onPostMenuSort: () => void source.getMenu().getMenuEntries().at(-1)!.setType(type).setParam0(3).setParam1(param1),
    }, () => {
        const state = new MenuState();
        const list = worldEntriesToSimple(world().map((row) => ({ ...row, onClick: (_: any, __: any, ctx: any) => { ran.push(row.option); flags.push(ctx?.retargeted); } })) as any, { menuState: state });
        state.invoke(list[0].menuStateIndex!);
    });
    rows(MenuAction.EXAMINE_ITEM);
    assert.deepEqual([ran, seen.at(-1)?.opcode], [[], MenuAction.EXAMINE_ITEM]);
    rows(MenuAction.NPC_SECOND_OPTION);
    assert.deepEqual([ran.splice(0), flags], [["Talk-to"], [true]], "its click cross and highlight, which it is told is all");
    widgetActions.length = 0;
    rows(MenuAction.CC_OP, BACKPACK);
    assert.deepEqual([ran, widgetActions.map((event) => [event.widget, event.slot])], [[], [[item, 3]]], "a component's op");
    menuClickListeners.delete(listener);
});

test("a deprioritized entry on top is the left click, and RuneLite's low-priority ones open the menu", () => {
    const top = (change: (entry: MenuEntry) => void) => withPlugin({
        onPostMenuSort() {
            const menu = source.getMenu();
            const examine = menu.getMenuEntries().find((e) => e.getOption() === "Examine")!;
            menu.setMenuEntries([...menu.getMenuEntries().filter((e) => e !== examine), examine]);
            change(examine);
        },
    }, () => worldEntriesToSimple(world()));
    const rows = top((entry) => entry.setDeprioritized(true));
    assert.equal(chooseDefaultMenuEntry(rows)?.option, "Examine");
    assert.equal((rows[0].menuEntry as unknown as MenuEntry).isDeprioritized(), true);
    for (const type of [MenuAction.RUNELITE_OVERLAY, MenuAction.RUNELITE_OVERLAY_CONFIG, MenuAction.RUNELITE_INFOBOX, MenuAction.RUNELITE_LOW_PRIORITY]) {
        assert.equal(shouldLeftClickOpenMenu(top((entry) => entry.setType(type)), false), true);
    }
    assert.equal(shouldLeftClickOpenMenu(top((entry) => entry.setType(MenuAction.RUNELITE)), false), false);
});

test("renaming Cancel or Walk here doesn't change what a left click does", () => {
    const rows = withPlugin({ onMenuEntryAdded: (event: MenuEntryAdded) => void event.getMenuEntry().setOption(`My ${event.getOption()}`) },
        () => worldEntriesToSimple(world().slice(0, 2)));
    assert.deepEqual(options(rows), ["My Walk here", "My Cancel"]);
    assert.equal(chooseDefaultMenuEntry(rows)?.option, "My Walk here");
    withPlugin({ onMenuEntryAdded: (event: MenuEntryAdded) => void (event.getOption() === "Cancel" && event.getMenuEntry().setOption("Close")) },
        () => assert.equal(primary({ ...orb, actions: [] }).option, "Ok", "as with no plugin"));
    const renamed = [{ option: "Bank", deprioritized: true }, { option: "Go here", gameOption: "Walk here" }];
    assert.equal(chooseDefaultMenuEntry(renamed)?.option, "Go here");
});

test("a plugin's entry with only a target stays", () => {
    const rows = withPlugin({
        onMenuEntryAdded: (event: MenuEntryAdded) => void (event.getOption() === "Talk-to" && source.getMenu().createMenuEntry(-1).setTarget("Just a target")),
    }, () => worldEntriesToSimple(world()));
    assert.ok(rows.some((row) => row.target === "Just a target"));
});

test("a sub-op's row says which op it is, and a changed one runs", () => {
    const parent = { ...item, subOptions: undefined };
    const rows = withPlugin({ onMenuOpened: () => {} }, () => widgetEntriesToSimple([{ option: "Rub", target: "Ring", opIndex: 4, subOptions: ["Edgeville", "Karamja"] }] as any,
        { ui: {}, chosenWidget: parent, scheduleRender() {} }));
    const sub = rows[0].subEntries![1];
    assert.deepEqual([sub.opcode, sub.identifier, sub.param0, sub.param1, sub.itemId], [rows[0].opcode, (2 << 16) | 4, 3, SLOT, 1205]);
    widgetActions.length = 0;
    const log: unknown[] = [];
    withPlugin({
        onMenuOptionClicked(event: MenuOptionClicked) {
            log.push([event.getMenuOption(), event.getId(), event.getItemId()]);
            event.getMenuEntry().setType(MenuAction.CC_OP).setIdentifier((1 << 16) | 4);
        },
    }, () => clickMenuEntry(sub, () => assert.fail("the old sub-op must not run")));
    assert.deepEqual(log, [["Karamja", (2 << 16) | 4, 1205]]);
    assert.deepEqual(widgetActions.map((event) => [event.opIndex, event.opSubIndex]), [[4, 1]]);
});

/** As Menu Entry Swapper: a copy of a submenu's entry on top of the menu. A low-priority op would open the menu. */
function cloneToTop(from: MenuEntry): MenuEntry {
    const type = from.getType() === MenuAction.CC_OP_LOW_PRIORITY ? MenuAction.CC_OP : from.getType();
    return source.getMenu().createMenuEntry(-1).setOption(from.getOption()).setTarget(from.getTarget()).setType(type)
        .setIdentifier(from.getIdentifier()).setParam0(from.getParam0()).setParam1(from.getParam1()).setItemId(from.getItemId());
}

test("an item op's submenu is there before the menu is opened, and a copy of its row is the left click", () => {
    const glory = { ...item, actions: [null, null, null, null, null, "Rub"], submenuActions: [null, null, null, null, null, ["Edgeville", "", "Karamja"]] };
    widgets.set(SLOT, glory);
    widgetActions.length = 0;
    try {
        withPlugin({
            onPostMenuSort() {
                const rub = source.getMenu().getMenuEntries().find((entry) => entry.getOption() === "Rub")!;
                const sub = rub.getSubMenu()!.getMenuEntries();
                assert.deepEqual(sub.map((entry) => [entry.getOption(), entry.getIdentifier(), entry.getType(), entry.getParam0(), entry.getParam1(), entry.getItemId()]),
                    [["Karamja", (3 << 16) | 6, MenuAction.CC_OP_LOW_PRIORITY, 3, BACKPACK, 1205], ["Edgeville", (1 << 16) | 6, MenuAction.CC_OP_LOW_PRIORITY, 3, BACKPACK, 1205]]);
                assert.equal(source.getMenu().getMenuEntries()[0].getSubMenu(), null, "Cancel has none");
                cloneToTop(sub[0]);
                rub.deleteSubMenu();
                assert.equal(rub.getSubMenu(), null);
            },
        }, () => clickMenuEntry(primary(glory).entry, () => assert.fail("Rub itself must not run")));
    } finally {
        widgets.set(SLOT, item);
    }
    assert.deepEqual(widgetActions.map((event) => [event.option, event.opIndex, event.opSubIndex]), [["Karamja", 6, 3]]);
});

test("a sub-op's row that an older plugin hook put on top has no submenu of its own", () => {
    setMenuTransform((list) => list.flatMap((row) => (row.subOptions ? [{ ...row, option: "Karamja", opSubIndex: 3 }, row] : [row])));
    let submenus: unknown[] = [];
    try {
        withPlugin({
            onPostMenuSort: () => void (submenus = source.getMenu().getMenuEntries().filter((entry) => ["Rub", "Karamja"].includes(entry.getOption()))
                .map((entry) => [entry.getOption(), entry.getSubMenu()?.getMenuEntries().map((sub) => sub.getIdentifier() >> 16)])),
        }, () => primary({ ...item, actions: ["Rub"], submenuActions: [["Edgeville", "", "Karamja"]] }));
    } finally {
        setMenuTransform(undefined);
    }
    assert.deepEqual(submenus, [["Rub", [3, 1]], ["Karamja", undefined]]);
});

test("an object op's submenu rows are that op with their number, and a copy of one sends it", (t) => {
    const rows = (): OsrsMenuEntry[] => {
        const ring = { targetType: MenuTargetType.LOC, targetId: 29495, targetName: "Fairy ring", targetLevel: -1, mapX: 4, mapY: 5 };
        return [world()[0], { ...ring, option: "Favourites", actionIndex: 3, onClick: () => ran.push("favourites"), subEntries: [
            { ...ring, option: "AIR", subOp: 1, opcode: 0, onClick: () => ran.push("air") }, { ...ring, option: "AJR", subOp: 3, opcode: 0, onClick: () => ran.push("ajr") },
        ] }, { ...ring, option: "Zanaris", actionIndex: 0, onClick: () => ran.push("zanaris") }] as OsrsMenuEntry[];
    };
    ran.length = 0;
    // A row as it is still runs its own handler, and the click names it as the game does.
    withPlugin({ onMenuOptionClicked: (event: MenuOptionClicked) =>
        assert.deepEqual([event.getMenuAction(), event.getId()], [MenuAction.GAME_OBJECT_FOURTH_OPTION, (3 << 24) | 29495]) },
    () => clickMenuEntry(worldEntriesToSimple(rows()).find((row) => row.subEntries)!.subEntries![1], () => ran.push("handler")));
    assert.deepEqual(ran, ["handler"]);

    const sent: any[] = [];
    t.mock.method(clientEncoder, "encodeLocInteract", (...args: any[]) => (sent.push(args), new Uint8Array()));
    const socket = state.socket;
    state.socket = { readyState: WebSocket.OPEN, send() {} } as unknown as WebSocket;
    const menuState = new MenuState();
    const packets = t.mock.method(getPacketWriter(), "addNode", () => {});
    try {
        const list = withPlugin({
            onPostMenuSort: () => void cloneToTop(source.getMenu().getMenuEntries().find((entry) => entry.getSubMenu())!.getSubMenu()!.getMenuEntries()[0]),
        }, () => worldEntriesToSimple(rows(), { menuState, registerWithState: true }));
        const top = chooseDefaultMenuEntry(list)!;
        assert.equal(top.option, "AJR");
        menuState.invoke(top.menuStateIndex!, 1, 1, {} as any);
        // An older plugin hook copies the row itself, with its handler.
        setMenuTransform((list) => [{ ...list.find((row) => row.subEntries)!.subEntries![1] }, ...list]);
        const copied = worldEntriesToSimple(rows(), { menuState, registerWithState: true });
        menuState.invoke(copied[0].menuStateIndex!, 1, 1, {} as any);
    } finally {
        setMenuTransform(undefined);
        state.socket = socket;
    }
    assert.equal(sent.length, 2, "once each");
    assert.deepEqual(sent[1], sent[0]);
    assert.deepEqual(sent.slice(1), [[29495, { x: ClientState.baseX + 4, y: ClientState.baseY + 5 }, undefined, "AJR", 4, 3]]);
    assert.equal(packets.mock.callCount(), 0, "not the op itself too");
    assert.deepEqual(ran, ["handler"]);
});

test("a plugin's own entry has the target its values name, so that Interact Highlight finds it", () => {
    const made = (type: MenuAction, identifier: number) => {
        const top = chooseDefaultMenuEntry(withPlugin({
            onPostMenuSort: () => void source.getMenu().createMenuEntry(-1).setOption("Mine").setType(type).setIdentifier(identifier).setParam0(4).setParam1(5),
        }, () => worldEntriesToSimple(world())))!;
        assert.equal(top.option, "Mine");
        const asked: unknown[] = [];
        const ask = (entry: SimpleMenuEntry) => void asked.push([entry.targetId, entry.npcServerId, entry.mapX, entry.mapY]);
        resolveInteractHighlightTargetFromEntry({ resolveLocHighlightTargetFromEntry: ask, resolveNpcHighlightTargetFromEntry: ask } as any, top);
        return [top.targetType, ...asked, top.targetId, top.mapX, top.mapY];
    };
    const ring = [29495, undefined, 4, 5];
    assert.deepEqual(made(MenuAction.GAME_OBJECT_FOURTH_OPTION, 29495), [MenuTargetType.LOC, ring, 29495, 4, 5]);
    assert.deepEqual(made(MenuAction.GAME_OBJECT_FOURTH_OPTION, (3 << 24) | 29495), [MenuTargetType.LOC, ring, 29495, 4, 5], "a fairy ring's favourite");
    assert.deepEqual(made(MenuAction.NPC_SECOND_OPTION, 77), [MenuTargetType.NPC, [undefined, 77, undefined, undefined], undefined, undefined, undefined]);
    // The renderer looks a ground item up itself.
    const logs = withPlugin({
        onPostMenuSort: () => void source.getMenu().createMenuEntry(-1).setOption("Mine").setType(MenuAction.GROUND_ITEM_THIRD_OPTION).setIdentifier(1511).setParam0(4).setParam1(5),
    }, () => worldEntriesToSimple(world()))[0];
    assert.deepEqual([logs.targetType, logs.targetId, logs.mapX, logs.mapY], [MenuTargetType.OBJ, 1511, 4, 5]);
    assert.deepEqual(made(MenuAction.RUNELITE, 29495), [undefined, undefined, undefined, undefined]);
    assert.equal(made(MenuAction.PLAYER_SECOND_OPTION, 9)[0], MenuTargetType.PLAYER);

    const rows = withPlugin({
        onMenuEntryAdded(event: MenuEntryAdded) {
            if (event.getOption() === "Walk here") source.getMenu().createMenuEntry(-1).setOption("Mine").setType(MenuAction.NPC_SECOND_OPTION).setIdentifier(77);
        },
        onPostMenuSort() {
            const mine = source.getMenu().getMenuEntries().find((entry) => entry.getOption() === "Mine")!.setType(MenuAction.RUNELITE);
            mine.createSubMenu().createMenuEntry(-1).setOption("Ring").setType(MenuAction.GAME_OBJECT_FOURTH_OPTION).setIdentifier(29495).setParam0(4).setParam1(5);
        },
    }, () => worldEntriesToSimple(world()));
    const mine = rows.find((row) => row.option === "Mine")!, sub = mine.subEntries![0];
    assert.deepEqual([mine.targetType, mine.npcServerId], [undefined, undefined], "its type was changed");
    assert.deepEqual([sub.targetType, sub.targetId, sub.mapX, sub.mapY], [MenuTargetType.LOC, 29495, 4, 5], "an entry in a plugin's submenu");
    assert.equal(rows.find((row) => row.option === "Talk-to")!.targetId, 3010, "the game's own rows keep theirs");
});

test("a plugin's own player lookup or renamed Examine leaves the clicked outline alone", () => {
    const click = (type: MenuAction, option: string, deprioritized = false) => {
        const row = withPlugin({
            onPostMenuSort: () => void source.getMenu().createMenuEntry(-1).setOption(option).setType(type).setIdentifier(9).setParam0(4).setParam1(5)
                .setDeprioritized(deprioritized),
        }, () => worldEntriesToSimple(world())).find((row) => row.option === option)!;
        const host: any = {
            osrsClient: { clientPlugins: { interactHighlightConfig: () => ({ enabled: true }) } },
            interactHighlightActiveTarget: "before",
            clearInteractHighlightActiveTarget: () => void (host.interactHighlightActiveTarget = undefined),
            resolveInteractHighlightTargetFromEntry: () => "clicked",
        };
        onInteractHighlightEntryInvoked(host, row);
        return host.interactHighlightActiveTarget;
    };
    assert.equal(click(MenuAction.RUNELITE_PLAYER, "Lookup"), "before");
    for (const type of [MenuAction.EXAMINE_OBJECT, MenuAction.EXAMINE_NPC, MenuAction.EXAMINE_ITEM_GROUND]) {
        assert.equal(click(type, "Inspect"), "before");
        assert.equal(click(type, "Inspect", true), "before", "also when it can't be the left click");
    }
    assert.equal(click(MenuAction.PLAYER_SECOND_OPTION, "Follow"), undefined);
    assert.equal(click(MenuAction.GAME_OBJECT_FIRST_OPTION, "Open"), "clicked");
});

test("an op changed to one of its sub-ops still lists them by their own number", () => {
    let numbers: number[] = [];
    withPlugin({
        onPostMenuSort() {
            const rub = source.getMenu().getMenuEntries().find((entry) => entry.getOption() === "Rub")!;
            numbers = rub.setIdentifier((3 << 16) | 1).getSubMenu()!.getMenuEntries().map((entry) => entry.getIdentifier());
        },
    }, () => primary({ ...item, actions: ["Rub"], submenuActions: [["Edgeville", "", "Karamja"]] }));
    assert.deepEqual(numbers, [(3 << 16) | 1, (1 << 16) | 1]);
});

test("a renamed op still does what it did, and a changed one does the new op", () => {
    withPlugin({ onPostMenuSort: () => void source.getMenu().getMenuEntries().at(-1)!.setOption("Equip") }, () => {
        const action = primary(item);
        assert.deepEqual([action.option, action.opIndex, action.entry?.option], ["Wield", 3, "Equip"]);
    });
    widgetActions.length = 0;
    withPlugin({ onMenuOptionClicked: (event: MenuOptionClicked) => void event.getMenuEntry().setIdentifier(7) }, () =>
        clickMenuEntry(primary(item).entry, () => assert.fail("the old op must not run")));
    assert.deepEqual(widgetActions.map((event) => [event.widget, event.opIndex, event.slot, event.itemId]), [[item, 7, 3, 1205]]);
});

test("the mouseover text and getMenu follow a plugin's order at once", () => {
    hoverTarget = { id: `widget:${SLOT}`, widgetUid: SLOT, primaryOption: { option: "Wield", target: "Bronze dagger" }, menuOptionsCount: 5 };
    let drop = false;
    let builds = 0;
    withPlugin({
        onPostMenuSort() {
            builds++;
            const menu = source.getMenu();
            const last = menu.getMenuEntries().find((e) => e.getOption() === "Drop");
            if (drop && last) menu.setMenuEntries([...menu.getMenuEntries().filter((e) => e !== last), last]);
        },
    }, () => {
        source.clientTick();
        assert.equal(minMenuSnapshot(client).option, "Wield");
        assert.equal(builds, 1, "once a client tick");
        drop = true;
        source.clientTick();
        assert.equal(minMenuSnapshot(client).option, "Drop");
        assert.equal(source.getMenu().getMenuEntries().at(-1)?.getOption(), "Drop");
        assert.equal(primary(item).option, "Drop");
    });
    hoverTarget = undefined;
});

test("the mouseover text names the left click, not a plugin's option under it", () => {
    const actions = item.actions, verb = item.targetVerb;
    Object.assign(item, { actions: actions.map((action) => action === "Examine" ? action : null), targetVerb: "" });
    hoverTarget = { id: `widget:${SLOT}`, widgetUid: SLOT, primaryOption: { option: "Examine", target: "Bronze dagger" }, menuOptionsCount: 2 };
    withPlugin({ onPostMenuSort: () => void source.getMenu().createMenuEntry(-2).setOption("Mark") }, () => {
        source.clientTick();
        assert.deepEqual(names(source.getMenu().getMenuEntries()).reverse(), ["Examine", "Mark", "Cancel"]);
        assert.equal(minMenuSnapshot(client).option, "Examine");
    });
    Object.assign(item, { actions, targetVerb: verb });
    hoverTarget = undefined;
});

test("a published plugin's onMenuOptionClicked keeps its arguments, once a click", () => {
    const seen: unknown[] = [];
    class OldPlugin extends Plugin {
        onMenuOptionClicked(action: MenuActionData): boolean {
            seen.push([action instanceof Object && "opcode" in action, action.option, action.identifier]);
            return false;
        }
    }
    const plugins = new ClientPluginManager();
    const plugin = new OldPlugin();
    bus.register(plugin);
    plugins.add(plugin);
    const listener = (action: MenuActionData) => plugins.onMenuOptionClicked(action);
    menuClickListeners.add(listener);
    withPlugin({ onMenuOptionClicked: () => {} }, () => {
        const state = new MenuState();
        const rows = worldEntriesToSimple(world(), { menuState: state });
        state.invoke(rows[0].menuStateIndex!);
    });
    menuClickListeners.delete(listener);
    assert.deepEqual(seen, [[true, "Talk-to", 77]]);
    bus.unregister(plugin);
});
