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
import { createPrimaryWidgetActionResolver } from "../game/widgets/input/widgetPrimaryAction";
import { minMenuSnapshot } from "../rs/cs2/minimenu";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { widgetEntriesToSimple, worldEntriesToSimple } from "../ui/menu/MenuBridge";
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
const manager: any = {
    getWidgetFlags: () => ~1, getWidgetOpMask: () => -1, getWidgetByUid: (uid: number) => widgets.get(uid),
    getDynamicChildrenByParent: (parent: any) => parent?.uid === BACKPACK ? [null, null, null, item] : [], invalidateWidgetRender() {}, invalidateAll() {},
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

/** A real left click on the orb. Returns the op handlers that ran. */
function clickOrb(): string[] {
    const handlers: string[] = [];
    const deps: any = {
        getCs2Vm: () => ({ invokeEventHandler: (_: any, name: string) => { handlers.push(name); return true; } }),
        getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }), handleTradeWidgetAction: () => false, buildWidgetActionPayload: () => null,
        executeScriptListener() {}, getTransmitCycles: () => ({ cycleCntr: 0 }), getLeftClickOpensMenu: () => false,
    };
    const input = new InputManager();
    input.clickMode3 = ClickMode.LEFT;
    input.saveClickX = input.saveClickY = 5;
    const interaction: any = { clickedWidget: null, clickedWidgetParent: null, clickedWidgetHandled: false,
        resolveClickedWidgetParent: () => null, handleTradeRequestChatClick: () => false, isWidgetDraggable: () => false };
    processWidgetClickInput(deps, { cachedHoverHits: null } as any, { input, collectFromAllRoots: () => [orb], getWidgetFlags: () => ~1 } as any,
        manager, interaction, primary, true);
    return handlers;
}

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
