import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ScriptEvent } from "@runelite/api/ScriptEvent";
import { ItemQuantityMode } from "@runelite/api/widgets/ItemQuantityMode";
import type { Widget } from "@runelite/api/widgets/Widget";
import { WidgetConfig } from "@runelite/api/widgets/WidgetConfig";
import { WidgetModelType } from "@runelite/api/widgets/WidgetModelType";
import { WidgetPositionMode } from "@runelite/api/widgets/WidgetPositionMode";
import { WidgetSizeMode } from "@runelite/api/widgets/WidgetSizeMode";
import { WidgetTextAlignment } from "@runelite/api/widgets/WidgetTextAlignment";
import { WidgetType } from "@runelite/api/widgets/WidgetType";
import { WidgetUtil } from "@runelite/api/widgets/WidgetUtil";
import { ClientState } from "../game/ClientState";
import { processWidgetClickInput } from "../game/widgets/input/widgetClickInput";
import { processWidgetHoverInput } from "../game/widgets/input/widgetHoverInput";
import { WidgetTransmitProcessor } from "../game/widgets/WidgetTransmitProcessor";
import { Cs2Vm, ScriptArgMagic } from "../rs/cs2/Cs2Vm";
import { Opcodes } from "../rs/cs2/Opcodes";
import { createHandlerMap } from "../rs/cs2/handlers";
import { Script } from "../rs/cs2/Script";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";
import { WidgetManager } from "../widgets/WidgetManager";

// Reading, changing and building interface widgets as RuneLite plugins do, on the client's own
// widget manager, script VM and mouse input.

const ROOT = 161, SHOP = 300, LOOKED_UP = 301;
const MAIN = WidgetUtil.packComponentId(ROOT, 1), LIST = WidgetUtil.packComponentId(SHOP, 1), TITLE = WidgetUtil.packComponentId(SHOP, 2);
let manager: WidgetManager, client: any, api: ClientImpl, vm: Cs2Vm, ran: unknown[][], drawn: number;

/** A script that takes a number of ints and a string and does nothing. */
function script(id: number, ints: number): Script {
    const made = new Script();
    made.id = id;
    made.instructions = Int32Array.from([Opcodes.RETURN]);
    made.intOperands = new Int32Array(1);
    made.stringOperands = [null];
    made.intArgCount = made.localIntCount = ints;
    made.localObjCount = 1;
    return made;
}

beforeEach(() => {
    ClientState.clearSpellSelection();
    ran = [];
    drawn = 0;
    const node = (group: number, file: number, parentUid = -1, more = {}): any => ({
        uid: (group << 16) | file, groupId: group, fileId: file, parentUid, childIndex: -1, type: WidgetType.LAYER, isIf3: true, hidden: false,
        x: 0, y: 0, scrollX: 0, scrollY: 0, scrollWidth: 0, scrollHeight: 0,
        rawX: 0, rawY: 0, rawWidth: 0, rawHeight: 0, widthMode: WidgetSizeMode.MINUS, heightMode: WidgetSizeMode.MINUS, ...more,
    });
    manager = new WidgetManager({} as never, {
        loadWidgetGroup(group: number) {
            const root = node(group, 0);
            const nodes = [root, node(group, 1, root.uid), node(group, 2, root.uid, {
                type: WidgetType.TEXT, text: "Bank\u00a0of Gielinor", rawWidth: 100, rawHeight: 20, widthMode: 0, heightMode: 0, dataText: "Title",
            })];
            return { root, widgets: new Map(nodes.map((one) => [one.uid, one])) };
        },
        unloadGroup() {}, clearCache() {}, getAvailableGroups: () => [],
    } as never);
    manager.resize(800, 600);
    manager.setRootInterface(ROOT);
    manager.openSubInterface(MAIN, SHOP, 0);
    vm = new Cs2Vm({ widgetManager: manager, loadScript: (id: number) => (id < 100 ? script(id, id) : undefined) } as any);
    vm.scriptPreListeners.add((id, event, getArgs) => ran.push([id, ...(getArgs?.() ?? []).slice(1), event?.opIndex]));
    const drag = { dragSourceWidget: null as any, draggedOnWidget: null as any };
    client = { widgetManager: manager, cs2Vm: vm, getWidgetInteractionState: () => drag };
    api = new ClientImpl(client);
    const invalidate = manager.invalidateWidgetRender.bind(manager);
    manager.invalidateWidgetRender = (...args) => (drawn++, invalidate(...args));
});

const nodeOf = (widget: Widget | null): any => (widget as any).node;
const list = () => api.getWidget(LIST)!;
const title = () => api.getWidget(TITLE)!;
const names = (widgets: readonly (Widget | null)[] | null) => widgets?.map((widget) => widget && widget.getText());

/** What a script does with a component's children: `cc_create` and `cc_create_child`, inside the last one made. */
function scriptCreates(component: number, index: number, type: number, childOf?: any): any {
    const ctx: any = {
        intStack: new Int32Array(8), intStackSize: 0, activeWidget: childOf, clientRevision: 242, widgetManager: manager,
        setActiveWidget(widget: any) { this.activeWidget = widget; },
    };
    const run = (opcode: number, ...ints: number[]) => {
        for (const value of ints) ctx.intStack[ctx.intStackSize++] = value;
        createHandlerMap().get(opcode)!(ctx, 0, null as any);
    };
    if (childOf) run(Opcodes.CC_CREATECHILD, type, index);
    else run(Opcodes.CC_CREATE, component, type, index, 0);
    return ctx.activeWidget;
}

function scriptDeletes(child: any) {
    createHandlerMap().get(Opcodes.CC_DELETE)!({ activeWidget: child, widgetManager: manager } as any, 0, null as any);
}

test("a component is one object, found by its id or its two parts", () => {
    assert.equal(api.getWidget(TITLE), api.getWidget(SHOP, 2));
    assert.equal(api.getWidget(TITLE), title());
    assert.equal(api.getWidget(LOOKED_UP, 2), null, "not loaded");
    assert.equal(title().getId(), TITLE);
    assert.equal(title().getIndex(), -1);
    assert.equal(title().getType(), WidgetType.TEXT);
    assert.equal(title().getText(), "Bank of Gielinor", "hard spaces read as spaces");
    assert.equal(title().getName(), "Title");
    title().setName("Shop title");
    assert.equal(nodeOf(title()).opBase, "Shop\u00a0title");
    assert.equal(title().getName(), "Shop title");
    assert.equal(WidgetUtil.componentToInterface(TITLE), SHOP);
    assert.equal(WidgetUtil.componentToId(TITLE), 2);
});

test("parents go up through the component an interface is mounted on", () => {
    assert.equal(title().getParent()!.getId(), SHOP << 16);
    assert.equal(api.getWidget(SHOP, 0)!.getParentId(), MAIN);
    assert.equal(api.getWidget(MAIN)!.getParentId(), ROOT << 16);
    assert.equal(api.getWidget(ROOT, 0)!.getParentId(), -1);
    assert.equal(api.getWidget(ROOT, 0)!.getParent(), null);
    assert.deepEqual(api.getWidget(MAIN)!.getNestedChildren().map((widget) => widget.getId()), [SHOP << 16]);
    assert.deepEqual(api.getWidget(SHOP, 0)!.getStaticChildren().map((widget) => widget.getId()), [LIST, TITLE]);
    assert.deepEqual(api.getWidgetRoots().map((widget) => widget.getId()), [ROOT << 16]);
    assert.equal(api.getTopLevelInterfaceId(), ROOT);
    const mounted = [...api.getComponentTable()];
    assert.deepEqual(mounted.map((one) => [one.getHash(), one.getId(), one.getModalMode()]), [[MAIN, SHOP, 0]]);
    assert.equal(api.getComponentTable().get(MAIN)!.getId(), SHOP);
    assert.equal(api.getComponentTable().get(TITLE), null);
});

test("hidden counts what it is in, and an interface that isn't open", () => {
    assert.equal(title().isHidden(), false);
    api.getWidget(MAIN)!.setHidden(true);
    assert.deepEqual([title().isHidden(), title().isSelfHidden()], [true, false]);
    api.getWidget(MAIN)!.setHidden(false);
    title().setHidden(true);
    assert.deepEqual([title().isHidden(), title().isSelfHidden()], [true, true]);
    manager.loadGroupForLookup(LOOKED_UP);
    assert.equal(api.getWidget(LOOKED_UP, 2)!.isSelfHidden(), false);
    assert.equal(api.getWidget(LOOKED_UP, 2)!.isHidden(), true, "loaded by a script that looked something up in it");
});

test("children are a component's slots, whichever layer a script put them in", () => {
    assert.equal(list().getChildren(), null, "none made yet");
    assert.deepEqual(list().getDynamicChildren(), []);
    const layer = scriptCreates(LIST, 0, WidgetType.LAYER);
    const inside = scriptCreates(LIST, 3, WidgetType.TEXT, layer);
    Object.assign(layer, { text: "layer" });
    Object.assign(inside, { text: "inside" });

    assert.deepEqual(names(list().getChildren()), ["layer", null, null, "inside"]);
    assert.equal(nodeOf(list().getChild(3)), inside);
    assert.equal(list().getChild(1), null);
    assert.equal(list().getChild(-1), null);
    assert.equal(list().getChild(9), null);
    assert.deepEqual(names(list().getDynamicChildren()), ["layer"], "only its own");
    assert.deepEqual(names(list().getChild(0)!.getDynamicChildren()), ["inside"]);
    assert.equal(list().getChild(0)!.getChildren(), null);

    const child = list().getChild(3)!;
    assert.deepEqual([child.getId(), child.getIndex(), child.getParentId()], [LIST, 3, LIST]);
    assert.equal(child.getParent(), list());
    assert.deepEqual([child.getStaticChildren(), child.getNestedChildren()], [[], []]);

    nodeOf(api.getWidget(SHOP, 0)).children = [nodeOf(list()), nodeOf(title())];
    assert.equal(api.getWidget(SHOP, 0)!.getChildren(), null, "an old-style layer lists its components, which aren't slots");
});

test("createChild adds after the last child, or takes the slot it is given", () => {
    const first = list().createChild(WidgetType.TEXT).setText("first");
    const third = list().createChild(2, WidgetType.GRAPHIC).setText("third");
    const last = list().createChild(-1, WidgetType.RECTANGLE).setText("last");
    assert.deepEqual([first.getIndex(), third.getIndex(), last.getIndex()], [0, 2, 3]);
    assert.deepEqual([first.getType(), third.getType(), last.getType()], [4, 5, 3]);
    assert.deepEqual([first.getSpriteId(), first.getItemId(), first.getFontId(), first.getOpacity()], [-1, -1, -1, 0]);

    assert.equal(nodeOf(list()).children[1], null, "an empty slot, as scripts leave one");
    const uid = nodeOf(third).uid;
    list().createChild(2, WidgetType.TEXT).setText("new third");
    assert.deepEqual(names(list().getChildren()), ["first", null, "new third", "last"]);
    assert.notEqual(manager.getWidgetByUid(uid), nodeOf(third), "the old one is gone");

    list().setChildren(list().getChildren()!.slice(0, 3));
    assert.deepEqual(names(list().getChildren()), ["first", null, "new third"]);
    assert.equal(list().createChild(WidgetType.TEXT).getIndex(), 3, "after the last one there is, not the last slot");
    list().setChildren([first]);
    assert.deepEqual(names(list().getChildren()), ["first"]);
    list().setChildren([first, null, null, last]);
    assert.deepEqual(names(list().getChildren()), ["first", null, null, "last"], "one put back");
    assert.equal(manager.getWidgetByUid(nodeOf(last).uid), nodeOf(last));

    scriptDeletes(nodeOf(last));
    assert.deepEqual(names(list().getChildren()), ["first", null, null, null], "a script removed it");
    assert.equal(list().createChild(WidgetType.TEXT).getIndex(), 1);

    list().deleteAllChildren();
    assert.deepEqual(list().getDynamicChildren(), []);
    assert.equal(manager.getWidgetByUid(nodeOf(first).uid), undefined);
    assert.throws(() => title().createChild(WidgetType.TEXT), /layer/);
    assert.throws(() => title().setChildren([]), /layer/);
});

test("a child made in a script's layer is that component's, and shares its slots", () => {
    const layer = scriptCreates(LIST, 0, WidgetType.LAYER);
    scriptCreates(LIST, 1, WidgetType.TEXT);
    const child = list().getChild(0)!.createChild(WidgetType.TEXT);
    assert.deepEqual([child.getIndex(), child.getId(), nodeOf(child).parentUid], [2, LIST, layer.uid]);
    assert.equal(list().getChild(2), child);
    list().createChild(2, WidgetType.TEXT);
    assert.deepEqual(list().getChild(0)!.getDynamicChildren(), [], "its slot was given to another");
    const gone = list().getChild(0)!;
    list().deleteAllChildren();
    assert.throws(() => gone.createChild(WidgetType.TEXT), /no longer loaded/);
});

test("a place and size take effect on revalidate", () => {
    const child = list().createChild(WidgetType.RECTANGLE);
    child.setPos(10, 20, WidgetPositionMode.ABSOLUTE_RIGHT, WidgetPositionMode.ABSOLUTE_BOTTOM).setSize(100, 30).revalidate();
    assert.deepEqual([child.getRelativeX(), child.getRelativeY(), child.getWidth(), child.getHeight()], [690, 550, 100, 30]);
    assert.deepEqual([child.getOriginalX(), child.getOriginalY(), child.getOriginalWidth(), child.getOriginalHeight()], [10, 20, 100, 30]);
    assert.deepEqual([child.getXPositionMode(), child.getYPositionMode()], [2, 2]);

    child.setOriginalX(5).setOriginalWidth(200).setWidthMode(WidgetSizeMode.MINUS);
    assert.deepEqual([child.getRelativeX(), child.getWidth()], [690, 100], "not yet");
    child.revalidate();
    assert.deepEqual([child.getRelativeX(), child.getWidth()], [195, 600]);
    child.setXPositionMode(WidgetPositionMode.ABSOLUTE_CENTER).setYPositionMode(WidgetPositionMode.ABSOLUTE_TOP).setOriginalY(1).setOriginalHeight(8192)
        .setHeightMode(WidgetSizeMode.ABSOLUTE_16384THS).revalidate();
    assert.deepEqual([child.getRelativeX(), child.getRelativeY(), child.getHeight()], [105, 1, 300]);
    assert.deepEqual([child.getWidthMode(), child.getHeightMode()], [WidgetSizeMode.MINUS, WidgetSizeMode.ABSOLUTE_16384THS]);

    child.setForcedPosition(7, 8);
    assert.deepEqual([child.getRelativeX(), child.getRelativeY()], [7, 8]);
    child.revalidate();
    assert.deepEqual([child.getRelativeX(), child.getRelativeY()], [7, 8], "it stays");
    child.setForcedPosition(-1, -1);
    child.revalidate();
    assert.equal(child.getRelativeX(), 105);
    child.setRelativeX(3);
    child.setRelativeY(4);
    child.setWidth(9);
    child.setHeight(10);
    assert.deepEqual([child.getRelativeX(), child.getRelativeY(), child.getWidth(), child.getHeight()], [3, 4, 9, 10]);
    child.revalidate();
    assert.deepEqual([child.getRelativeX(), child.getWidth()], [105, 600]);

    // What is inside follows its parent.
    const layer = list().createChild(WidgetType.LAYER).setSize(400, 50);
    const inside = layer.createChild(WidgetType.TEXT).setSize(0, 0, WidgetSizeMode.MINUS, WidgetSizeMode.MINUS);
    layer.revalidate();
    assert.equal(inside.getWidth() || (inside.revalidate(), inside.getWidth()), 400);
    layer.setOriginalWidth(300).revalidate();
    manager.ensureLayout(nodeOf(inside));
    assert.equal(inside.getWidth(), 300);
});

test("scrolling stays inside the scrolled area once revalidated", () => {
    const layer = list().createChild(WidgetType.LAYER).setSize(100, 50);
    layer.revalidate();
    layer.setScrollHeight(200).setScrollWidth(100).setScrollY(180).setScrollX(4);
    assert.deepEqual([layer.getScrollX(), layer.getScrollY(), layer.getScrollWidth(), layer.getScrollHeight()], [4, 180, 100, 200]);
    layer.revalidateScroll();
    assert.deepEqual([layer.getScrollX(), layer.getScrollY()], [0, 150]);
    layer.setScrollHeight(0).revalidateScroll();
    assert.equal(layer.getScrollY(), 0);
});

test("bounds are canvas pixels, also with the interface scaled", () => {
    const child = list().createChild(WidgetType.GRAPHIC).setSize(50, 20);
    child.revalidate();
    assert.equal(child.getCanvasLocation(), null);
    assert.deepEqual({ ...child.getBounds() }, { x: -1, y: -1, width: 50, height: 20 });
    Object.assign(nodeOf(child), { _absX: 30, _absY: 40 });
    Object.assign(nodeOf(list()), { _absScaleX: 2, _absScaleY: 1.5 });
    assert.deepEqual({ ...child.getBounds() }, { x: 30, y: 40, width: 100, height: 30 }, "a new child is drawn as big as its parent");
    assert.deepEqual([child.getLayoutWidth(), child.getLayoutHeight()], [50, 20]);
    assert.equal(child.contains({ x: 129, y: 69 }), true);
    assert.equal(child.contains({ x: 130, y: 69 }), false);
    child.setOriginalWidth(60).revalidate();
    assert.equal(child.getWidth(), 120, "the new size, before it is drawn");

    Object.assign(nodeOf(title()), { _absWidth: 151, _absHeight: 31, _absScaleX: 1.5, _absScaleY: 1.5 });
    assert.deepEqual([title().getWidth(), title().getHeight()], [151, 31], "as it was drawn, on whole pixels");
    title().revalidate();
    assert.deepEqual([title().getWidth(), title().getHeight()], [150, 30]);
    Object.assign(nodeOf(list()), { _absWidth: 801 });
    list().setWidth(50);
    assert.equal(list().getWidth(), 100);
});

test("a change of looks is drawn, the same value again isn't", () => {
    const child = list().createChild(WidgetType.TEXT);
    /** Sets a value twice; it reads back, and only the first is drawn. */
    const looks = (set: string, get: string, value: unknown) => {
        drawn = 0;
        (child as any)[set](value);
        assert.equal((child as any)[get](), value, get);
        assert.equal(drawn, 1, `${set} is drawn`);
        (child as any)[set](value);
        assert.equal(drawn, 1, `${set} again is not`);
    };
    looks("setText", "getText", "Hello");
    looks("setTextColor", "getTextColor", 0xff9040);
    looks("setTextShadowed", "getTextShadowed", true);
    looks("setFontId", "getFontId", 495);
    looks("setLineHeight", "getLineHeight", 12);
    looks("setXTextAlignment", "getXTextAlignment", WidgetTextAlignment.CENTER);
    looks("setYTextAlignment", "getYTextAlignment", WidgetTextAlignment.BOTTOM);
    looks("setOpacity", "getOpacity", 128);
    looks("setFilled", "isFilled", true);
    looks("setSpriteId", "getSpriteId", 1113);
    looks("setSpriteTiling", "getSpriteTiling", true);
    looks("setBorderType", "getBorderType", 1);
    looks("setFlippedVertically", "isFlippedVertically", true);
    looks("setFlippedHorizontally", "isFlippedHorizontally", true);
    looks("setItemId", "getItemId", 4151);
    looks("setItemQuantity", "getItemQuantity", 5);
    looks("setItemQuantityMode", "getItemQuantityMode", ItemQuantityMode.ALWAYS);
    looks("setModelId", "getModelId", 3000);
    looks("setModelType", "getModelType", WidgetModelType.NPC_CHATHEAD);
    looks("setAnimationId", "getAnimationId", 588);
    looks("setRotationX", "getRotationX", 100);
    looks("setRotationY", "getRotationY", 200);
    looks("setRotationZ", "getRotationZ", 300);
    looks("setModelZoom", "getModelZoom", 700);
    looks("setHidden", "isSelfHidden", true);
    looks("setType", "getType", WidgetType.MODEL);
    looks("setContentType", "getContentType", 327);

    const node = nodeOf(child);
    assert.deepEqual([node.color, node.modelAngleX, node.itemShowQuantity], [0xff9040, 100, true], "the fields the renderer reads");
    assert.deepEqual([node.isNpcChathead, node.npcTypeId], [true, 3000]);
    child.setModelType(WidgetModelType.MODEL);
    assert.equal(node.isNpcChathead, false);
    assert.equal(title().getOpacity(), 0);
    nodeOf(title()).opacity = 40;
    assert.equal(title().getOpacity(), 40, "the cache's");
});

test("what a widget does with the mouse", () => {
    const child = list().createChild(WidgetType.GRAPHIC);
    const both = (set: string, get: string, value: unknown) => {
        (child as any)[set](value);
        assert.equal((child as any)[get](), value, get);
    };
    assert.deepEqual([child.isIf3(), child.hasListener(), child.getTargetPriority(), child.getDragParent()], [true, false, 4, null]);
    both("setNoClickThrough", "getNoClickThrough", true);
    both("setNoScrollThrough", "getNoScrollThrough", true);
    both("setTargetVerb", "getTargetVerb", "Cast");
    both("setTargetPriority", "getTargetPriority", 2);
    both("setDragDeadZone", "getDragDeadZone", 5);
    both("setDragDeadTime", "getDragDeadTime", 6);
    both("setHasListener", "hasListener", true);
    both("setDragParent", "getDragParent", list());
    assert.equal(nodeOf(child).isDraggable, true);
    both("setDragParent", "getDragParent", null);
    assert.equal(nodeOf(child).isDraggable, false);
    both("setClickMask", "getClickMask", WidgetConfig.USE_WIDGET | WidgetConfig.transmitAction(0));
    assert.equal(manager.getWidgetFlags(nodeOf(child)), (32 << 11) | 2);
    child.setVarTransmitTrigger(43, 44);
    assert.deepEqual(child.getVarTransmitTrigger(), [43, 44]);
    child.setSubOp(1, 2, "Sub");
    assert.deepEqual(child.getSubOps(), [null, [null, null, "Sub"]]);
});

const menuOf = (widget: Widget) =>
    deriveMenuEntriesForWidget(nodeOf(widget), false, (w) => manager.getWidgetFlags(w), (uid) => manager.getWidgetByUid(uid), (w) => manager.getWidgetOpMask(w))
        .map(({ option }) => option);

test("a menu option shows once the widget has an op listener", () => {
    const child = list().createChild(WidgetType.GRAPHIC).setSize(20, 20);
    assert.equal(child.getActions(), null);
    child.setAction(0, "Open");
    child.setAction(2, "Close");
    assert.deepEqual(child.getActions(), ["Open", null, "Close"]);
    assert.equal(menuOf(child).includes("Open"), false);
    child.setOnOpListener(() => {});
    assert.deepEqual(menuOf(child).filter((option) => option !== "Cancel"), ["Open", "Close"]);
    child.clearActions();
    assert.equal(child.getActions(), null);
    assert.equal(menuOf(child).includes("Open"), false);
});

/** A left click on a widget, through the client's own click handling. */
function click(widget: Widget) {
    const node = nodeOf(widget);
    processWidgetClickInput(
        {
            getCustomInterfaces: () => ({ handleWidgetFocus: () => false }), getCs2Vm: () => vm,
            getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }), handleTradeWidgetAction: () => false, buildWidgetActionPayload: () => null,
            executeScriptListener: (target: any, args: any[], context: object) =>
                vm.runScriptEvent({ mouseX: 0, mouseY: 0, dragTarget: null, keyTyped: 0, keyPressed: 0, targetName: "", type: 0, opSubIndex: 0, isInteractive: false, opIndex: 0, ...context, args, widget: target }),
            getTransmitCycles: () => ({ cycleCntr: 0 }),
        } as any,
        { cachedHoverHits: null } as any,
        { input: { leftClickX: 12, leftClickY: 13 }, collectFromAllRoots: () => [node], getWidgetFlags: () => 0 } as any,
        manager,
        {
            clickedWidget: null, clickedWidgetParent: null, clickedWidgetHandled: false,
            resolveClickedWidgetParent: () => null, handleTradeRequestChatClick: () => false, isWidgetDraggable: () => false,
        } as any,
        (w: any) => ({ option: w.actions?.[0] ?? "", target: "<col=ff9040>Shop</col>", opIndex: 1 }),
        true,
    );
}

test("a click runs a plugin's listeners, with where and what it was", () => {
    const child = list().createChild(WidgetType.GRAPHIC).setSize(20, 20);
    child.setAction(0, "Open");
    const seen: unknown[] = [];
    child.setOnOpListener((event: ScriptEvent) => seen.push(["op", event.getSource() === child, event.getOp(), event.getOpbase(), event.getTarget()]));
    click(child);
    assert.deepEqual(seen.splice(0), [["op", true, 1, "<col=ff9040>Shop</col>", null]]);
    child.setOnClickListener(() => seen.push("click"));
    click(child);
    assert.deepEqual(seen.splice(0).map((one) => (Array.isArray(one) ? one[0] : one)), ["click", "op"]);
    // A script for the press and a function for the option, as a plugin that adds one to a cache button has.
    child.setOnClickListener(2, 5, 6);
    click(child);
    assert.deepEqual([ran.splice(0).map(([id]) => id), seen.splice(0).length], [[2], 1]);
    assert.deepEqual(ran, [], "a function is not a script");
});

test("moving the mouse on and off a widget", () => {
    const child = list().createChild(WidgetType.GRAPHIC).setSize(20, 20);
    const seen: string[] = [];
    child.setOnMouseOverListener(() => seen.push("over"));
    child.setOnMouseRepeatListener((event: ScriptEvent) => seen.push(`at ${event.getMouseX()},${event.getMouseY()}`));
    child.setOnMouseLeaveListener(() => seen.push("leave"));
    Object.assign(nodeOf(child), { _absX: 10, _absY: 20 });
    const state: any = { hoveredWidgetUids: new Set(), hoveredWidgetsByUid: new Map() };
    const move = (hits: any[]) =>
        processWidgetHoverInput(
            { getCs2Vm: () => vm, getWorldMap: () => ({ updateWorldMapIconHover() {} }) } as any,
            state, { mx: 13, my: 25, hits } as any, manager, undefined as any,
        );
    move([nodeOf(child)]);
    assert.deepEqual(seen.splice(0), ["over", "at 3,5"]);
    move([]);
    assert.deepEqual(seen.splice(0), ["leave"]);
});

test("a listener is a script or a function, and what is read can be put back", () => {
    const child = list().createChild(WidgetType.GRAPHIC);
    assert.equal(child.getOnOpListener(), null);
    child.setOnOpListener(3, ScriptEvent.MENU_OP, "text", ScriptEvent.WIDGET_INDEX, 9);
    assert.deepEqual(child.getOnOpListener(), [3, ScriptEvent.MENU_OP, "text", ScriptEvent.WIDGET_INDEX, 9]);
    assert.equal(vm.invokeEventHandler(nodeOf(child), "onOp", { opIndex: 4 }), true);
    assert.deepEqual(ran.splice(0), [[3, ScriptEvent.MENU_OP, ScriptEvent.WIDGET_INDEX, 9, "text", 4]]);

    const saved = child.getOnOpListener();
    let called: readonly unknown[] = [];
    const listener = (event: ScriptEvent) => void (called = event.getArguments());
    child.setOnOpListener(listener, "extra");
    assert.deepEqual(child.getOnOpListener(), [listener, "extra"]);
    vm.invokeEventHandler(nodeOf(child), "onOp");
    assert.deepEqual(called, [listener, "extra"]);
    assert.equal(ran.length, 0);
    child.setOnOpListener(saved);
    vm.invokeEventHandler(nodeOf(child), "onOp");
    assert.equal(ran.splice(0).length, 1, "the script again");
    for (const none of [[null], []]) {
        child.setOnOpListener(3, 1, 2);
        child.setOnOpListener(...none);
        assert.equal(child.getOnOpListener(), null);
        assert.equal(vm.invokeEventHandler(nodeOf(child), "onOp"), false);
    }
    // One of the client's own listeners, which plugins set before this.
    let old = 0;
    nodeOf(child).jsListeners = { onOp: () => old++, onScrollWheel: () => old++ };
    child.setOnOpListener(listener);
    child.setOnScrollWheelListener(listener);
    assert.deepEqual(nodeOf(child).jsListeners, {});
    nodeOf(title()).onLoad = [5, 1];
    assert.deepEqual(title().getOnLoadListener(), [5, 1]);
});

test("every listener is the client's of its name", () => {
    const child = list().createChild(WidgetType.GRAPHIC);
    const types = {
        Op: "onOp", Click: "onClick", Hold: "onHold", Release: "onRelease", Key: "onKey", MouseOver: "onMouseOver", MouseRepeat: "onMouseRepeat",
        MouseLeave: "onMouseLeave", ScrollWheel: "onScroll", Drag: "onDrag", DragComplete: "onDragComplete", TargetEnter: "onTargetEnter",
        TargetLeave: "onTargetLeave", Timer: "onTimer", VarTransmit: "onVarTransmit", DialogAbort: "onDialogAbort",
    };
    for (const [name, type] of Object.entries(types)) {
        let ran = 0;
        (child as any)[`setOn${name}Listener`](() => ran++);
        assert.equal(vm.invokeEventHandler(nodeOf(child), type as never), true);
        assert.equal(ran, 1, name);
    }
    assert.ok(child.getOnKeyListener() && child.getOnVarTransmitListener());
    assert.equal(child.getOnInvTransmitListener(), null);
});

test("a timer listener runs every client tick, and an error in one stops nothing", (t) => {
    const child = list().createChild(WidgetType.GRAPHIC);
    const errors = t.mock.method(console, "error", () => {});
    let ticks = 0;
    child.setOnTimerListener(() => {
        ticks++;
        throw new Error("a plugin's mistake");
    });
    const processor = new WidgetTransmitProcessor({
        getWidgetManager: () => manager, getCs2Vm: () => vm, queueScriptEvent: (event: any) => vm.runScriptEvent(event),
    } as any);
    processor.processWidgetTimers();
    processor.processWidgetTimers();
    assert.equal(ticks, 2);
    assert.equal(errors.mock.callCount(), 2);
    child.setOnTimerListener(null);
    processor.processWidgetTimers();
    assert.equal(ticks, 2);
});

test("a script can take a plugin's listener over", () => {
    const child = list().createChild(WidgetType.GRAPHIC);
    let called = 0;
    child.setOnOpListener(() => called++);
    vm.intStack.set([4, 1]);
    vm.intStackSize = 2;
    vm.stringStack[0] = "i";
    vm.stringStackSize = 1;
    vm.setEventHandler(nodeOf(child), "onOp");
    vm.invokeEventHandler(nodeOf(child), "onOp");
    assert.deepEqual([called, ran.length], [0, 1]);
});

test("a plugin runs a widget's listener itself", () => {
    const child = list().createChild(WidgetType.GRAPHIC);
    api.createScriptEventBuilder(3, ScriptEvent.WIDGET_ID, "b", 7).setSource(child).setOp(2).build().setCanSendPackets(true).run();
    assert.deepEqual(ran.splice(0), [[3, ScriptEvent.WIDGET_ID, "b", 7, 2]]);

    const builder = api.createScriptEventBuilder().setArguments([1]).setTarget(title());
    assert.deepEqual([builder.getArguments(), builder.getSource(), builder.getTarget(), builder.getOp()], [[1], null, title(), 0]);
    const seen: unknown[] = [];
    child.setOnOpListener((event: ScriptEvent) => seen.push(event.getOp(), event.getSource(), event.getTarget()));
    api.createScriptEventBuilder(...child.getOnOpListener()!).setSource(child).setTarget(title()).setOp(6).build().run();
    assert.ok(seen[0] === 6 && seen[1] === child && seen[2] === title());
    assert.throws(() => api.createScriptEventBuilder(500).build().run(), /not in the cache/);
    vm.isRunning = () => true;
    assert.throws(() => api.createScriptEventBuilder(1).build().run(), /can't run now/);
    for (const [name, value] of Object.entries({
        MOUSE_X: "MOUSE_X", MOUSE_Y: "MOUSE_Y", WIDGET_ID: "WIDGET_ID", MENU_OP: "OP_INDEX", WIDGET_INDEX: "WIDGET_CHILD_INDEX", WIDGET_TARGET_ID: "DRAG_TARGET_ID",
        WIDGET_TARGET_INDEX: "DRAG_TARGET_CHILD_INDEX", KEY_CODE: "KEY_TYPED", KEY_CHAR: "KEY_PRESSED",
    } as const)) assert.equal(ScriptEvent[name as "MOUSE_X"], ScriptArgMagic[value], name);
});

test("the selected spell or item, and what is dragged", () => {
    const item = list().createChild(4, WidgetType.GRAPHIC);
    assert.deepEqual([api.isWidgetSelected(), api.getSelectedWidget()], [false, null]);
    Object.assign(ClientState, { isSpellSelected: true, isItemSelected: 1, selectedItemWidget: LIST, selectedItemSlot: 4 });
    assert.equal(api.isWidgetSelected(), true);
    assert.equal(api.getSelectedWidget(), item);
    Object.assign(ClientState, { isItemSelected: 0, selectedSpellWidget: TITLE, selectedSpellChildIndex: 2 });
    assert.equal(api.getSelectedWidget(), title(), "a spell's own component");
    Object.assign(ClientState, { selectedSpellWidget: LIST, selectedSpellChildIndex: 4 });
    assert.equal(api.getSelectedWidget(), item);
    ClientState.selectedSpellSourceWidget = nodeOf(title());
    assert.equal(api.getSelectedWidget(), title());

    assert.deepEqual([api.getDraggedWidget(), api.getDraggedOnWidget()], [null, null]);
    client.getWidgetInteractionState().dragSourceWidget = nodeOf(item);
    assert.equal(api.getDraggedWidget(), item);
    api.setDraggedOnWidget(title());
    assert.equal(client.getWidgetInteractionState().draggedOnWidget, nodeOf(title()));
    assert.equal(api.getDraggedOnWidget(), title());
    api.setDraggedOnWidget(null);
    assert.equal(client.getWidgetInteractionState().draggedOnWidget, null);
});
