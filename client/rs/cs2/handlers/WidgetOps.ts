/**
 * Widget operations: CC_* and IF_* setters, getters, and management
 */
import {
    getClientClock as getClientClockFromCycles,
    markWidgetsLoaded,
} from "../../../game/TransmitCycles";
import { markWidgetInteractionDirty } from "../../../widgets/WidgetInteraction";
import { initializeWidgetItemModel } from "../../../widgets/WidgetItemModel";
import { MAX_WIDGET_OPS } from "../../../widgets/WidgetFlags";
import { SCRIPT_LAYOUT, loadGroupForCs2Lookup, type WidgetNode } from "../../../widgets/WidgetManager";
import { getViewportSize } from "../../../common/utils/DeviceUtil";
import { Cs2ArrayObject } from "../Cs2ArrayObject";
import { applyNpcRowIcon } from "../spawnSearch";
import { Opcodes } from "../Opcodes";
import type { HandlerContext, HandlerMap } from "./HandlerTypes";

// Helper to get widget by UID from stack. Looked up every time, never cached: a closed
// interface is unloaded, and its next open has new widgets under the same uids.
function getWidgetFromStack(ctx: HandlerContext): WidgetNode | null {
    return getWidget(ctx, ctx.intStack[--ctx.intStackSize]);
}

/**
 * The real client's Widget.getWidget: a component of a group that isn't loaded loads the group
 * first (decoded from the cache, its onLoad not run), so an IF_ op on a closed interface still
 * applies, and the next open shows it, as getWidgetByUidAndChild already does for CC_ ops.
 */
function getWidget(ctx: HandlerContext, uid: number): WidgetNode | null {
    const existing = ctx.widgetManager.getWidgetByUid(uid);
    if (existing || uid < 0) return existing ?? null;
    const groupId = (uid >>> 16) & 0xffff;
    if (groupId === 0) return null;
    loadGroupForCs2Lookup(ctx.widgetManager, groupId);
    return ctx.widgetManager.getWidgetByUid(uid) ?? null;
}

/**
 * Get the target widget for CC_* operations based on intOp.
 * In OSRS, when intOp=1, the "dot" variant (.cc_*) is used, which operates on dotWidget.
 * When intOp=0, the regular variant (cc_*) is used, which operates on activeWidget.
 */
function getTargetWidget(ctx: HandlerContext, intOp: number): WidgetNode | null {
    return intOp === 1 ? ctx.dotWidget : ctx.activeWidget;
}

const MOBILE_TOPLEVEL_GAMEFRAME_UID = 0x02590014;
const TRADE_INVENTORY_ROOT_UID = 336 << 16;
const TRADE_INVENTORY_COLUMNS = 4;
const TRADE_INVENTORY_COLUMN_PITCH = 42;
const TRADE_INVENTORY_ROW_PITCH = 36;

/**
 * Stock cache container `336:0` already sits at `(rawX=16, rawY=8)` with size `162x250`,
 * whereas CS2 script `3617 -> 3619` lays out its 4x7 slots at `x = 16 + col * 42,
 * y = 8 + row * 36` assuming a full `(0, 0, 190, 261)` container like normal inventory `149:0`.
 * Strip the doubled X/Y origin offsets at the opcode boundary whenever `336:0` carries them so
 * trade inventory slots align pixel-for-pixel with `149:0` without shifting downward or clipping
 * row 6 / column 3.
 */
export function getCorrectedTradeInventoryPosition(
    widget: WidgetNode | null | undefined,
    parent: WidgetNode | null | undefined,
    x: number,
    y: number,
    xMode: number,
    yMode: number,
): [number, number] {
    if (
        widget?.parentUid === TRADE_INVENTORY_ROOT_UID &&
        widget.groupId === 336 &&
        typeof widget.childIndex === "number" &&
        widget.childIndex >= 0 &&
        widget.childIndex < 28
    ) {
        const parentX = parent?.rawX ?? 16;
        const parentY = parent?.rawY ?? 8;
        const correctedX =
            xMode === 0 && parentX > 0
                ? (widget.childIndex % TRADE_INVENTORY_COLUMNS) * TRADE_INVENTORY_COLUMN_PITCH
                : x;
        const correctedY =
            yMode === 0 && parentY > 0
                ? Math.floor(widget.childIndex / TRADE_INVENTORY_COLUMNS) * TRADE_INVENTORY_ROW_PITCH
                : y;
        return [correctedX, correctedY];
    }
    return [x, y];
}

function getWidgetScriptHeight(ctx: HandlerContext, w: WidgetNode | null | undefined): number {
    const height = w?.height ?? 0;
    if (!w || height <= 0) {
        return height;
    }

    // OSRS mobile root (601) keeps layout in the gameplay canvas space, but the compact
    // mobile arrangement scripts branch on CSS-viewport-sized gameframe heights such as
    // `if_getheight(toplevel_osm:gameframe) < 503`.
    if (
        (ctx.widgetManager?.rootInterface ?? -1) !== 601 ||
        (w.uid | 0) !== MOBILE_TOPLEVEL_GAMEFRAME_UID
    ) {
        return height;
    }

    const viewport = getViewportSize();
    const viewportHeight = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0;
    const rawCanvasHeight = Number(ctx.canvasHeight);
    const canvasHeight = Number.isFinite(rawCanvasHeight) ? Math.max(0, rawCanvasHeight) : 0;
    if (viewportHeight <= 0 || canvasHeight <= 0) {
        return height;
    }

    return Math.max(1, Math.round((height * viewportHeight) / canvasHeight));
}

// Helper to get current clientclock (game ticks)
// Use getClientClock() to match CLIENTCLOCK opcode
function getClientClock(): number {
    return getClientClockFromCycles() | 0;
}

/**
 * Set the target widget for CC_CREATE/CC_FIND operations based on intOp.
 */
function setTargetWidget(ctx: HandlerContext, intOp: number, w: WidgetNode | null): void {
    if (intOp === 1) {
        ctx.setDotWidget(w);
    } else {
        ctx.setActiveWidget(w);
    }
}

function createDetachedDynamicWidget(
    parent: WidgetNode,
    parentUid: number,
    type: number,
    childIndex: number,
): WidgetNode {
    return {
        uid: -1,
        id: parentUid,
        parentUid,
        groupId: parent.groupId,
        fileId: -1,
        type,
        contentType: 0,
        childIndex,
        isIf3: true,
        hidden: false,
        isHidden: false,
        children: null,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        rawX: 0,
        rawY: 0,
        rawWidth: 0,
        rawHeight: 0,
        widthMode: 0,
        heightMode: 0,
        xPositionMode: 0,
        yPositionMode: 0,
        scrollX: 0,
        scrollY: 0,
        scrollWidth: 0,
        scrollHeight: 0,
        itemId: -1,
        itemQuantity: 0,
        isDraggable: false,
        actions: [],
        rootIndex: -1,
        cycle: -1,
        modelFrame: 0,
        modelFrameCycle: 0,
        aspectWidth: 1,
        aspectHeight: 1,
        isLayoutValid: false,
        color: 0,
        textColor: 0,
        filled: false,
        transparency: 0,
        spriteId: -1,
        spriteId2: -1,
        params: new Map(),
    } as WidgetNode;
}

/**
 * Pop a CS2 value using the script-var-type id from int stack.
 * Pops a CS2 value using the script-var-type id from int stack.
 */
function popValueByScriptVarType(ctx: HandlerContext, scriptVarTypeId: number): any {
    // -1 is used as a null sentinel in script calls that skip a secondary match.
    if ((scriptVarTypeId | 0) === -1) {
        return null;
    }
    // 0 = int
    if ((scriptVarTypeId | 0) === 0) {
        return ctx.popInt() | 0;
    }
    // 2 = string
    if ((scriptVarTypeId | 0) === 2) {
        return ctx.popString();
    }
    throw new Error("RuntimeException");
}

function getParamDefaultValue(ctx: HandlerContext, paramId: number): any {
    const paramType = ctx.paramTypeLoader?.load?.(paramId);
    if (paramType?.isString?.() === true) {
        return paramType.defaultString ?? "";
    }
    return (paramType?.defaultInt ?? 0) | 0;
}

function getWidgetParamValue(ctx: HandlerContext, widget: any, paramId: number): any {
    const raw = widget?.params instanceof Map ? widget.params.get(paramId) : undefined;
    return raw !== undefined ? raw : getParamDefaultValue(ctx, paramId);
}

/**
 * OSRS keeps every CC of a static component in that component's flat `children`
 * array (nesting is only `parentChildIndex`). This client nests CCs created by
 * cc_createchild under their CC parent, so index lookups against the static
 * component must also search nested CCs to see the same flat index space.
 */
/** A layer's own script-created children, lowest component index first. */
function childrenInIndexOrder(layer: WidgetNode): WidgetNode[] {
    const children = (layer.children ?? []).filter((child): child is WidgetNode => !!child);
    return children.sort((a, b) => ((a.childIndex ?? -1) | 0) - ((b.childIndex ?? -1) | 0));
}

/**
 * Every script-created child under a component, nested ones included, lowest component index
 * first: the order of OSRS's single child array per component.
 */
function allDynamicChildren(root: WidgetNode): WidgetNode[] {
    const out: WidgetNode[] = [];
    const visit = (widget: WidgetNode) => {
        for (const child of widget.children ?? []) {
            if (!child) continue;
            out.push(child);
            visit(child);
        }
    };
    visit(root);
    return out.sort((a, b) => ((a.childIndex ?? -1) | 0) - ((b.childIndex ?? -1) | 0));
}

/** The static component a widget's children belong to: itself, or its own component when it is a script-created layer. */
function componentIdOf(parent: WidgetNode, parentUid: number): number {
    if (((parent.childIndex ?? -1) | 0) < 0) return parentUid;
    const own = (parent as any).id;
    return typeof own === "number" && own > 0 ? own | 0 : parentUid;
}

function findNestedDynamicChild(widget: WidgetNode, childIndex: number): WidgetNode | null {
    if (!Array.isArray(widget.children)) return null;
    for (const child of widget.children) {
        if (!child) continue;
        if (((child.childIndex ?? -1) | 0) === childIndex) return child;
        const nested = findNestedDynamicChild(child, childIndex);
        if (nested) return nested;
    }
    return null;
}

/**
 * The CC holding a static component's child slot `index`, at any depth of its layers: OSRS keeps
 * every CC of a component in one flat `children` array, and this client nests them in their layer.
 */
function slotOccupant(ctx: HandlerContext, component: WidgetNode, index: number): WidgetNode | null {
    const direct = component.children?.[index] as WidgetNode | null | undefined;
    if (direct) return direct;
    // Every CC is registered, and so indexed by its static component: a miss there is a free
    // slot. Walking the tree on every free slot would make each create cost the whole tree again.
    if (((component.childIndex ?? -1) | 0) === -1 && ctx.widgetManager.findComponentChild) {
        return ctx.widgetManager.findComponentChild(component, index) ?? null;
    }
    return findNestedDynamicChild(component, index);
}

/** Removes a CC (and any CCs inside it) from its layer and the widget index: OSRS removeWidgetChildRecursive. */
function deleteCc(ctx: HandlerContext, w: WidgetNode): WidgetNode | undefined {
    const parent = w.parentUid !== undefined ? ctx.widgetManager.getWidgetByUid(w.parentUid) : undefined;
    if (parent && parent.children) {
        const idx = (w as any).childIndex;
        if (typeof idx === "number" && idx >= 0 && idx < parent.children.length) {
            if (parent.children[idx] === w) parent.children[idx] = null;
        } else {
            const found = parent.children.indexOf(w);
            if (found >= 0) parent.children[found] = null;
        }
        ctx.widgetManager.invalidateDynamicChildrenCache(parent);
    }
    ctx.widgetManager.unregisterWidgetTree(w);
    if (parent) invalidateWidgetRender(ctx, parent);
    return parent;
}

/**
 * OSRS Widget.ensureWidgetChildSlot: before a CC goes into slot `index` of a static component, a CC
 * already there (in whichever layer) is an error when `throwIfOccupied`, and is removed otherwise.
 * cc_copy, cc_create_child and cc_create_sibling always throw; cc_create throws only when its 4th
 * argument is set (r241 Interpreter.handleWidgetCreateOpcode).
 */
function ensureSlot(ctx: HandlerContext, component: WidgetNode, index: number, throwIfOccupied: boolean): void {
    const occupant = slotOccupant(ctx, component, index);
    if (!occupant) return;
    if (throwIfOccupied) throw new Error("RuntimeException");
    deleteCc(ctx, occupant);
}

/** The static component a layer's new CC belongs to: the layer itself when it is static. */
function staticComponentOf(ctx: HandlerContext, layer: WidgetNode, layerUid: number): WidgetNode | null {
    const uid = componentIdOf(layer, layerUid);
    return uid === layerUid ? layer : (ctx.widgetManager.getWidgetByUid(uid) ?? null);
}

/**
 * The drag parent named by cc_setdraggable / if_setdraggable(component, child index): the
 * component's child at that index. A child a script made inside its own layer is still
 * named by the static component (cc_find does the same), so it is looked for in the layers
 * too: the Grid Master task list's scrollbar (script 8203) builds its track inside a layer,
 * and taking the whole component instead let the handle slide sideways across the panel.
 * An index past the component's children falls back to the component itself.
 */
function resolveDragRenderArea(parentWidget: WidgetNode | null | undefined, childIndex: number): WidgetNode | null {
    if (!parentWidget) return null;
    if (childIndex < 0) return parentWidget;
    const children = parentWidget.children;
    const found = children?.[childIndex] ?? findNestedDynamicChild(parentWidget, childIndex);
    if (found) return found;
    return children && childIndex < children.length ? null : parentWidget;
}

/** The static component a CC belongs to (OSRS `Widget.parentId` for CCs, however deeply nested). */
function resolveStaticLayerUid(ctx: HandlerContext, widget: WidgetNode): number {
    let uid = (widget.parentUid ?? -1) | 0;
    for (let depth = 0; depth < 32 && uid !== -1; depth++) {
        const parent = ctx.widgetManager.getWidgetByUid(uid);
        if (!parent || ((parent.childIndex ?? -1) | 0) === -1) break;
        uid = (parent.parentUid ?? -1) | 0;
    }
    return uid;
}

const WIDGET_QUERY_KEY = Symbol("widgetQuery");

interface WidgetQueryState {
    widgets: WidgetNode[];
    cursor: number;
}

function getWidgetQuery(ctx: HandlerContext): WidgetQueryState {
    return ((ctx as any)[WIDGET_QUERY_KEY] ??= { widgets: [], cursor: 0 });
}

function initWidgetQuery(
    ctx: HandlerContext,
    mode: number,
    root: WidgetNode | null,
    anchorIndex: number,
    anchorWidget: WidgetNode | null = null,
): WidgetQueryState {
    if (mode < 0 || mode > 2) throw new Error("RuntimeException");

    const query = getWidgetQuery(ctx);
    query.widgets = [];
    query.cursor = 0;
    if (!root) return query;

    if (((root.childIndex ?? -1) | 0) !== -1 || (root.type ?? 0) !== 0) {
        throw new Error("RuntimeException");
    }

    const directChildren = (widget: WidgetNode): WidgetNode[] =>
        Array.isArray(widget.children)
            ? widget.children.filter((child): child is WidgetNode => !!child)
            : [];
    const collect = (widget: WidgetNode, recursive: boolean): void => {
        for (const child of directChildren(widget)) {
            query.widgets.push(child);
            if (recursive) collect(child, true);
        }
    };

    if (mode === 0) {
        collect(root, true);
        query.widgets.sort((a, b) => ((a.childIndex ?? -1) | 0) - ((b.childIndex ?? -1) | 0));
        return query;
    }

    const anchor =
        anchorWidget ??
        (anchorIndex === -1
            ? root
            : (ctx.widgetManager.findComponentChild?.(root, anchorIndex) ?? findNestedDynamicChild(root, anchorIndex)));
    if (anchor) collect(anchor, mode === 2);
    return query;
}

function widgetQueryIndices(query: WidgetQueryState): number[] {
    return query.widgets.map((widget) => (widget.childIndex ?? -1) | 0);
}

function getWidgetByUidAndChild(
    ctx: HandlerContext,
    widgetUid: number,
    childIndex: number,
): WidgetNode | null {
    const groupId = (widgetUid >>> 16) & 0xffff;
    if (groupId !== 0) {
        loadGroupForCs2Lookup(ctx.widgetManager, groupId);
    }
    const parent = ctx.widgetManager.getWidgetByUid(widgetUid);
    if (!parent) {
        return null;
    }
    if ((childIndex | 0) === -1) {
        return parent;
    }
    if (childIndex < -1) {
        return null;
    }

    // Dynamic children (CC_CREATE/CC_COPY path).
    if (parent.children && childIndex >= 0) {
        const child =
            (parent.children[childIndex] as WidgetNode | null) ??
            ctx.widgetManager.findComponentChild?.(parent, childIndex) ??
            findNestedDynamicChild(parent, childIndex);
        if (child) return child;
    }

    // Static IF1/IF3 child fallback: child id is group-local in the low 16 bits.
    const directUid = ((widgetUid >>> 16) << 16) | (childIndex & 0xffff);
    const direct = ctx.widgetManager.getWidgetByUid(directUid);
    if (direct && (direct.parentUid ?? -1) === parent.uid) {
        return direct;
    }

    // Fallback to parentUid index for cases where direct uid lookup is insufficient.
    const staticChildren = ctx.widgetManager.getStaticChildrenByParentUid(parent.uid);
    for (let i = 0; i < staticChildren.length; i++) {
        const child = staticChildren[i];
        if (((child.uid ?? 0) & 0xffff) === (childIndex & 0xffff)) {
            return child;
        }
    }

    return null;
}

// PERF: Pre-defined list of array properties that need cloning
// Avoids runtime iteration over property name strings
const WIDGET_ARRAY_PROPS = [
    "actions",
    "opKeys",
    "opKeyRates",
    "keyChars",
    "keyCodes",
    "keyRepeatRates",
    "keyTimers",
    "onLoad",
    "onResize",
    "onSubChange",
    "onClick",
    "onOp",
    "onHold",
    "onRelease",
    "onMouseOver",
    "onMouseLeave",
    "onMouseRepeat",
    "onClickRepeat",
    "onDrag",
    "onDragComplete",
    "onTargetEnter",
    "onTargetLeave",
    "onVarTransmit",
    "onInvTransmit",
    "onStatTransmit",
    "onMiscTransmit",
    "onChatTransmit",
    "onFriendTransmit",
    "onClanTransmit",
    "onClanSettingsTransmit",
    "onClanChannelTransmit",
    "onStockTransmit",
    "onInputSubmit",
    "onInputAbort",
    "onInputFocusChanged",
    "onInputUpdate",
    "onKey",
    "onScroll",
    "onTimer",
    "varTransmitTriggers",
    "invTransmitTriggers",
    "statTransmitTriggers",
] as const;

function cloneWidgetForCopy(src: any): any {
    // PERF: Shallow clone using spread operator
    const dst: any = { ...src };

    // PERF: Clone only arrays that actually exist on this widget
    // Most widgets only have a few of these, so checking existence is faster than always slicing
    for (let i = 0; i < WIDGET_ARRAY_PROPS.length; i++) {
        const k = WIDGET_ARRAY_PROPS[i];
        const val = src[k];
        if (Array.isArray(val)) {
            dst[k] = val.slice();
        }
    }

    // Clone event handlers object if present
    if (src.eventHandlers && typeof src.eventHandlers === "object") {
        dst.eventHandlers = { ...src.eventHandlers };
    }

    // clone widget params map (don't share references between copies).
    if (src.params instanceof Map) {
        dst.params = new Map(src.params);
    }

    // submenuActions is a 2D array; deep-copy so copies don't share inner op lists.
    if (Array.isArray(src.submenuActions)) {
        dst.submenuActions = src.submenuActions.map((ops: (string | null)[] | null) =>
            Array.isArray(ops) ? ops.slice() : ops,
        );
    }

    // Dynamic children should not be shared by default (OSRS copies base widget properties, not live refs).
    dst.children = null;
    return dst;
}

/**
 * PARITY: O(1) helper to invalidate widget layout.
 * Called by setters (CC_SETSIZE, CC_SETPOSITION, etc.) instead of eager layout.
 * The actual layout will happen lazily when a getter reads computed values.
 */
function invalidateWidgetLayout(ctx: HandlerContext, w: WidgetNode): void {
    ctx.widgetManager.invalidateWidget(w, SCRIPT_LAYOUT);
}

/**
 * PARITY: O(1) helper to invalidate widget render without affecting layout.
 * Called by setters that change visual appearance (CC_SETTEXT, CC_SETSPRITE, etc.)
 * but don't affect widget size/position.
 */
function invalidateWidgetRender(ctx: HandlerContext, w: WidgetNode): void {
    const manager = ctx.widgetManager as any;
    if (typeof manager.invalidateWidgetContent === "function") manager.invalidateWidgetContent(w);
    else manager.invalidateWidgetRender(w);
}

function applySetArc(ctx: HandlerContext, w: WidgetNode | null, start: number, end: number): void {
    if (!w) return;
    if (w.arcStart === start && w.arcEnd === end) return;
    w.arcStart = start;
    w.arcEnd = end;
    invalidateWidgetRender(ctx, w);
}

/**
 * PARITY: JIT helper to ensure widget layout is valid before reading computed values.
 * Called by getters (CC_GETWIDTH, CC_GETX, etc.) before returning values.
 */
function ensureWidgetLayout(ctx: HandlerContext, w: WidgetNode): void {
    ctx.widgetManager.ensureLayout(w);
}

function applySetObjectWidget(
    ctx: HandlerContext,
    w: WidgetNode | undefined | null,
    itemId: number,
    amount: number,
    quantityMode: 0 | 1 | 2,
): void {
    if (!w) return;

    // An npc search reuses the item-search rows: the row shows the npc, not item id `itemId`.
    if (applyNpcRowIcon(w, itemId)) return;

    w.itemId = itemId;
    w.itemQuantity = amount;
    w.itemAmount = amount;
    w.itemQuantityMode = quantityMode;
    w.itemShowQuantity = quantityMode === 0 ? false : quantityMode === 1 ? true : undefined;

    try {
        const obj = ctx.objTypeLoader?.load(itemId) as any;
        if (obj) {
            initializeWidgetItemModel(w, obj);
        }
    } catch {}

    markWidgetInteractionDirty(w);
    invalidateWidgetRender(ctx, w);
}

function getCurrentWidgetGroupId(ctx: HandlerContext): number {
    // Prefer the event source widget (event_com) as the script's "current"
    // interface context. This is the most reliable indicator of which interface group is
    // executing, even for timer/resize handlers where activeWidget may not be set.
    const eventCom = (ctx.eventContext?.componentId ?? -1) | 0;
    if (eventCom !== -1) return (eventCom >>> 16) & 0xffff;

    // Top-level RUNCLIENTSCRIPT calls do not have an event component. During scripts like
    // highlight_screen_component, cc_find can change the active widget to the target
    // dynamic child; that must not become the script origin or mounted-parent walking
    // will incorrectly switch to local interface coordinates.
    return -1;
}

export function registerWidgetOps(handlers: HandlerMap): void {
    // === Find/Create/Delete ===
    // 2 args read as array
    handlers.set(Opcodes.CC_FIND, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const uid = ctx.intStack[ctx.intStackSize];
        const childIndex = ctx.intStack[ctx.intStackSize + 1];

        const parent = getWidget(ctx, uid);
        let w: WidgetNode | null = null;
        if (parent && ctx.widgetManager.isServerOwnedWidget(uid)) {
            const groupId = (uid >>> 16) & 0xffff;
            if (groupId !== 0) {
                w = createDetachedDynamicWidget(parent, uid, 4, childIndex);
            }
        } else if (parent && parent.children) {
            // Direct index lookup - this is how OSRS works
            // Static widgets from cache are at their array index
            // Dynamic widgets created via CC_CREATE also go at their specified index
            w =
                parent.children[childIndex] ??
                ctx.widgetManager.findComponentChild?.(parent, childIndex) ??
                findNestedDynamicChild(parent, childIndex);
        }

        //  (class28): only update scriptActiveWidget/scriptDotWidget on success.
        // On miss, push 0 and keep the previous target widget unchanged.
        if (w) {
            setTargetWidget(ctx, intOp, w);
        }
        ctx.pushInt(w ? 1 : 0);
    });

    // cc_find_child(int $n)(boolean): the active layer's n-th child (0-based, in component
    // index order) becomes the active component. `n` is a position among the layer's own
    // children, not a component index.
    handlers.set(Opcodes.CC_FIND_CHILD, (ctx, intOp) => {
        const position = ctx.intStack[--ctx.intStackSize];
        const layer = getTargetWidget(ctx, intOp);
        const w = layer && ((layer.type ?? 0) | 0) === 0 ? (childrenInIndexOrder(layer)[position] ?? null) : null;
        if (w) {
            setTargetWidget(ctx, intOp, w);
        }
        ctx.pushInt(w ? 1 : 0);
    });

    // cc_childcount()(int): how many children the active layer has (gaps in the index do not count).
    handlers.set(Opcodes.CC_CHILDCOUNT, (ctx, intOp) => {
        const layer = getTargetWidget(ctx, intOp);
        ctx.pushInt(layer && ((layer.type ?? 0) | 0) === 0 ? childrenInIndexOrder(layer).length : 0);
    });

    // cc_assert (rev 241): a debug check that there is an active component; no effect here.
    handlers.set(Opcodes.CC_ASSERT, () => {});

    handlers.set(Opcodes.IF_FIND, (ctx, intOp) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        const w = getWidget(ctx, uid);
        //  (class28): do not clear target widget when lookup fails.
        if (w) {
            setTargetWidget(ctx, intOp, w);
        }
        ctx.pushInt(w ? 1 : 0);
    });

    const entityOverlays = (ctx: HandlerContext) =>
        (ctx.widgetManager as any)?.osrsClient?.entityOverlayManager as
            | { findWidget(id: number): any; get(id: number): { children: Map<number, any> } | undefined }
            | undefined;

    handlers.set(Opcodes.IF_FIND_ENTITYOVERLAY, (ctx) => {
        const id = ctx.popInt();
        const widget = entityOverlays(ctx)?.findWidget(id);
        if (widget) ctx.setActiveWidget(widget);
        ctx.pushInt(widget ? 1 : 0);
    });

    handlers.set(Opcodes.CC_FIND_ENTITYOVERLAY, (ctx) => {
        const childIndex = ctx.popInt();
        const id = ctx.popInt();
        const child = entityOverlays(ctx)?.get(id)?.children.get(childIndex);
        if (child) ctx.setActiveWidget(child);
        ctx.pushInt(child ? 1 : 0);
    });

    handlers.set(103, (ctx) => {
        const childIndex = ctx.popInt();
        const type = ctx.popInt();
        const id = ctx.popInt();
        const child = (ctx.widgetManager as any)?.osrsClient?.entityOverlayManager?.createChild(
            id,
            type,
            childIndex,
            ctx.widgetManager,
        );
        if (child) ctx.setActiveWidget(child);
    });

    handlers.set(104, (ctx) => {
        const id = ctx.popInt();
        (ctx.widgetManager as any)?.osrsClient?.entityOverlayManager?.deleteAll(id, ctx.widgetManager);
    });

    // cc_find_parent / cc_find_layer: the active component becomes its parent (the layer a
    // dynamic child was created in, or a static component's parent). False at the root.
    // Script 8308 walks up a component tree with it.
    const findParent = (ctx: HandlerContext, intOp: number) => {
        const w = getTargetWidget(ctx, intOp);
        const parent =
            w?.parentUid !== undefined ? ctx.widgetManager.getWidgetByUid(w.parentUid) : null;
        if (!parent) {
            ctx.pushInt(0);
            return;
        }
        setTargetWidget(ctx, intOp, parent);
        ctx.pushInt(1);
    };
    handlers.set(Opcodes.CC_FIND_PARENT, findParent);
    handlers.set(Opcodes.CC_FIND_LAYER, findParent);

    // cc_find_next_sibling / cc_find_prev_sibling: the next (previous) dynamic child of the
    // active component's layer becomes active. False when there is none.
    const findSibling = (step: number) => (ctx: HandlerContext, intOp: number) => {
        const w = getTargetWidget(ctx, intOp);
        const layer =
            w?.parentUid !== undefined ? ctx.widgetManager.getWidgetByUid(w.parentUid) : null;
        const siblings = layer?.children;
        const index = (w as any)?.childIndex ?? -1;
        if (siblings && index >= 0) {
            for (let i = index + step; i >= 0 && i < siblings.length; i += step) {
                if (siblings[i]) {
                    setTargetWidget(ctx, intOp, siblings[i]);
                    ctx.pushInt(1);
                    return;
                }
            }
        }
        ctx.pushInt(0);
    };
    handlers.set(Opcodes.CC_FIND_NEXT_SIBLING, findSibling(1));
    handlers.set(Opcodes.CC_FIND_PREV_SIBLING, findSibling(-1));

    // CC_PARENTSUBID: Returns the PARENT widget's childIndex, but ONLY if the parent is DYNAMIC.
    // Used by scripts like script8217 to traverse up nested dynamic widget hierarchies.
    // Returns -1 when:
    //   - The active widget has no parent
    //   - The parent is a STATIC widget (fileId >= 0, loaded from cache)
    // This allows the while loop to terminate when we exit the dynamic widget nesting.
    handlers.set(Opcodes.CC_PARENTSUBID, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w && w.parentUid !== undefined) {
            const parent = ctx.widgetManager.getWidgetByUid(w.parentUid);
            // Only return childIndex if parent is a DYNAMIC widget (fileId === -1)
            // Static widgets from cache have fileId >= 0 and we return -1 for them
            if (parent && (parent as any).fileId === -1) {
                ctx.pushInt((parent as any)?.childIndex ?? -1);
            } else {
                // Parent is static or root - return -1 to exit the traversal loop
                ctx.pushInt(-1);
            }
        } else {
            ctx.pushInt(-1);
        }
    });

    // CC_CREATE: When intOp=1 (dot variant .cc_create), sets dotWidget instead of activeWidget
    //
    // PARITY: Argument count depends on client revision, NOT stack contents.
    // - Older revisions (< 200): 3 args [parentUid, type, childIndex]
    // - Modern revisions (>= 200): 4 args [parentUid, type, childIndex, failIfOccupied]
    handlers.set(Opcodes.CC_CREATE, (ctx, intOp) => {
        // PARITY: Argument count is deterministic based on revision
        const IS_MODERN = ctx.clientRevision >= 200;
        const argCount = IS_MODERN ? 4 : 3;

        if (ctx.intStackSize < argCount) {
            throw new Error("RuntimeException");
        }

        // Read deterministic arguments
        ctx.intStackSize -= argCount;
        let parentUid = ctx.intStack[ctx.intStackSize];
        const type = ctx.intStack[ctx.intStackSize + 1];
        const childIndex = ctx.intStack[ctx.intStackSize + 2];

        // The 4th argument (revision 200+): a slot already taken is an error, not a replacement.
        const throwIfOccupied = IS_MODERN && ctx.intStack[ctx.intStackSize + 3] !== 0;

        // Extract groupId for validation and special handling
        let groupId = (parentUid >>> 16) & 0xffff;

        if (groupId === 0) {
            throw new Error("RuntimeException");
        }

        // Ensure the parent's group is loaded before looking up the widget
        // This is critical because getWidgetByUid only checks the cache - it doesn't load groups
        loadGroupForCs2Lookup(ctx.widgetManager, groupId);

        const parent = ctx.widgetManager.getWidgetByUid(parentUid);
        if (!parent) {
            throw new Error("RuntimeException");
        }

        if (ctx.widgetManager.isServerOwnedWidget(parentUid)) {
            setTargetWidget(
                ctx,
                intOp,
                createDetachedDynamicWidget(parent, parentUid, type, childIndex),
            );
            return;
        }

        if (!parent.children) parent.children = [];
        // The live client allows a gap: the boat selection interface (script 8628) creates its
        // first row on 934:19 at the child count 5295 returned for 934:18. Skipped indices
        // stay empty.
        while (parent.children.length <= childIndex) parent.children.push(null);

        // IMPORTANT: Dynamic widgets must have a unique runtime UID in our client.
        // OSRS identifies dynamic components via (parent id, childIndex), but our input/rendering
        // layers use `uid` as a key. If we derive uid from only (groupId, childIndex),
        // different parents will collide (e.g., bank uses childIndex 0 in multiple containers).
        const newUid =
            typeof (ctx.widgetManager as any).allocateDynamicUid === "function"
                ? (ctx.widgetManager as any).allocateDynamicUid(groupId)
                : ((groupId & 0xffff) << 16) | ((0x8000 + (childIndex & 0x7fff)) & 0xffff);
        const child: any = {
            uid: newUid,
            // Dynamic children created via CC_CREATE inherit the parent's `id` and
            // use `childIndex` to distinguish children.
            id: parentUid,
            parentUid: parentUid,
            groupId: parent.groupId,
            fileId: -1, // Dynamic child
            type: type,
            contentType: 0,
            childIndex: childIndex,
            isIf3: true,
            hidden: false,
            isHidden: false,
            children: null,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            rawX: 0,
            rawY: 0,
            rawWidth: 0,
            rawHeight: 0,
            widthMode: 0,
            heightMode: 0,
            xPositionMode: 0,
            yPositionMode: 0,
            // Scroll properties (important for type 0 containers)
            scrollX: 0,
            scrollY: 0,
            scrollWidth: 0,
            scrollHeight: 0,
            itemId: -1,
            itemQuantity: 0,
            isDraggable: false,
            actions: [],
            // Initialize runtime state fields
            rootIndex: -1,
            cycle: -1,
            modelFrame: 0,
            modelFrameCycle: 0,
            aspectWidth: 1,
            aspectHeight: 1,
            isLayoutValid: false,
            // Type 3 (rectangle) defaults
            color: 0, // Default to black (not white 0xffffff)
            textColor: 0,
            filled: false,
            transparency: 0,
            // Type 5 (sprite) defaults
            spriteId: -1,
            spriteId2: -1,
            // params hash table (IterableNodeHashTable).
            params: new Map(),
        };
        // Place at the specified index - this matches OSRS behavior
        ensureSlot(ctx, parent, childIndex, throwIfOccupied);
        parent.children[childIndex] = child;
        ctx.widgetManager.invalidateDynamicChildrenCache(parent);
        ctx.widgetManager.registerWidget(child);
        setTargetWidget(ctx, intOp, child);
        // Creating/removing children invalidates the parent for redraw.
        // Reference: FaceNormal.invalidateWidget(var6) in CC_CREATE.
        invalidateWidgetRender(ctx, parent);
    });

    // CC_COPY: Copy an existing dynamic child widget to a new index under the same parent.
    // Used heavily by bank tab building (bankmain_finishbuilding).
    // Expected stack (bottom->top): [parentUid, srcChildIndex, dstChildIndex]
    handlers.set(Opcodes.CC_COPY, (ctx, intOp) => {
        if (ctx.intStackSize < 3) {
            throw new Error("RuntimeException");
        }
        ctx.intStackSize -= 3;
        const parentUid = ctx.intStack[ctx.intStackSize];
        const srcIndex = ctx.intStack[ctx.intStackSize + 1];
        const dstIndex = ctx.intStack[ctx.intStackSize + 2];

        const groupId = (parentUid >>> 16) & 0xffff;
        if (groupId === 0) {
            throw new Error("RuntimeException");
        }

        // Ensure group loaded before lookup (parity with CC_CREATE guard).
        loadGroupForCs2Lookup(ctx.widgetManager, groupId);
        const parent = ctx.widgetManager.getWidgetByUid(parentUid);
        if (!parent || !Array.isArray(parent.children)) {
            throw new Error("RuntimeException");
        }
        // r241 opcode 105: the source is the component's slot (any layer), never a layer itself, and
        // the destination slot must be free; the copy joins the source's layer.
        const src = srcIndex >= 0 ? slotOccupant(ctx, parent, srcIndex) : null;
        // A negative destination is out of the array's bounds in OSRS.
        if (!src || ((src.type ?? 0) | 0) === 0 || dstIndex < 0) {
            throw new Error("RuntimeException");
        }
        ensureSlot(ctx, parent, dstIndex, true);
        const layer = (src.parentUid ?? parentUid) === parentUid ? parent : ctx.widgetManager.getWidgetByUid(src.parentUid!);
        if (!layer) {
            throw new Error("RuntimeException");
        }
        if (!layer.children) layer.children = [];
        while (layer.children.length <= dstIndex) layer.children.push(null);

        const newUid =
            typeof (ctx.widgetManager as any).allocateDynamicUid === "function"
                ? (ctx.widgetManager as any).allocateDynamicUid(groupId)
                : ((groupId & 0xffff) << 16) | ((0x8000 + (dstIndex & 0x7fff)) & 0xffff);

        const copy: any = cloneWidgetForCopy(src as any);
        copy.uid = newUid;
        // A copy is a CC of the same component, in its source's layer.
        copy.id = parentUid;
        copy.parentUid = layer === parent ? parentUid : src.parentUid;
        copy.groupId = (parent as any).groupId ?? groupId;
        copy.fileId = -1;
        copy.childIndex = dstIndex | 0;
        copy.isIf3 = true;
        // A copy is as hidden as its source.
        copy.hidden = src.hidden === true;
        copy.isHidden = copy.hidden;
        copy.isLayoutValid = false;

        layer.children[dstIndex] = copy;
        ctx.widgetManager.invalidateDynamicChildrenCache(layer);
        ctx.widgetManager.registerWidget(copy);
        setTargetWidget(ctx, intOp, copy);
        // Parity: dynamic child list changed; mark parent dirty for redraw.
        invalidateWidgetRender(ctx, layer);
    });

    handlers.set(Opcodes.CC_DELETE, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        // The deleted child stays the active component, as in OSRS.
        if (w && w.parentUid !== undefined) deleteCc(ctx, w);
    });

    // CC_DELETEALL: Delete all dynamic children from a widget
    // Sets widget.children = null
    // The children array is ONLY for dynamically created widgets via CC_CREATE
    handlers.set(Opcodes.CC_DELETEALL, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        const w = ctx.widgetManager.getWidgetByUid(uid);
        if (w) {
            if (ctx.widgetManager.isServerOwnedWidget(uid)) {
                return;
            }
            // Scripts often rebuild the same children right after (every cycle, for timers):
            // the redraw waits to see whether anything changed.
            ctx.widgetManager.beginChildRebuild(w);
            // Unregister all dynamic children first
            if (w.children) {
                for (const child of w.children) {
                    if (child) {
                        ctx.widgetManager.unregisterWidgetTree(child);
                    }
                }
            }
            // set children to null, don't preserve the array
            w.children = null;
            ctx.widgetManager.invalidateDynamicChildrenCache(w);
            // invalidate parent widget for redraw.
            // Reference: FaceNormal.invalidateWidget(var3) in CC_DELETEALL.
            ctx.widgetManager.invalidateWidgetRender(w);
        }
    });

    // CC_CREATECHILD: Creates a dynamic child widget under the current target widget.
    // Used by systems like ui_highlights + tooltips.
    // Stack (bottom->top): [type, childIndex]
    handlers.set(Opcodes.CC_CREATECHILD, (ctx, intOp) => {
        if (ctx.intStackSize < 2) {
            throw new Error("RuntimeException");
        }
        const childIndex = ctx.intStack[--ctx.intStackSize] | 0;
        const type = ctx.intStack[--ctx.intStackSize] | 0;

        const parent = getTargetWidget(ctx, intOp);
        if (!parent) {
            throw new Error("RuntimeException");
        }

        const parentUid = (parent.uid ?? 0) | 0;
        const groupId = (parentUid >>> 16) & 0xffff;
        if (groupId === 0) {
            throw new Error("RuntimeException");
        }

        if (ctx.widgetManager.isServerOwnedWidget(parentUid)) {
            setTargetWidget(
                ctx,
                intOp,
                createDetachedDynamicWidget(parent, parentUid, type, childIndex),
            );
            return;
        }

        const newUid =
            typeof (ctx.widgetManager as any).allocateDynamicUid === "function"
                ? (ctx.widgetManager as any).allocateDynamicUid(groupId)
                : ((groupId & 0xffff) << 16) | ((0x8000 + (childIndex & 0x7fff)) & 0xffff);

        const child: any = {
            uid: newUid,
            // A child made inside a layer still belongs to the layer's static component: it is
            // identified by (component id, child index), which is what server event flags,
            // event_com and op packets name. parentUid keeps the layer for layout and drawing.
            id: componentIdOf(parent, parentUid),
            parentUid: parentUid,
            groupId: parent.groupId,
            fileId: -1,
            type: type,
            contentType: 0,
            childIndex: childIndex,
            isIf3: true,
            hidden: false,
            isHidden: false,
            children: null,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            rawX: 0,
            rawY: 0,
            rawWidth: 0,
            rawHeight: 0,
            widthMode: 0,
            heightMode: 0,
            xPositionMode: 0,
            yPositionMode: 0,
            scrollX: 0,
            scrollY: 0,
            scrollWidth: 0,
            scrollHeight: 0,
            itemId: -1,
            itemQuantity: 0,
            isDraggable: false,
            actions: [],
            rootIndex: -1,
            cycle: -1,
            modelFrame: 0,
            modelFrameCycle: 0,
            aspectWidth: 1,
            aspectHeight: 1,
            isLayoutValid: false,
            color: 0,
            textColor: 0,
            filled: false,
            transparency: 0,
            spriteId: -1,
            spriteId2: -1,
            params: new Map(),
        };

        // The slot is the component's (one flat array in OSRS): taken in any of its layers, it is an error.
        const component = staticComponentOf(ctx, parent, parentUid);
        if (component) ensureSlot(ctx, component, childIndex, true);
        if (!parent.children) parent.children = [];
        while (parent.children.length <= childIndex) parent.children.push(null);
        parent.children[childIndex] = child;
        ctx.widgetManager.invalidateDynamicChildrenCache(parent);
        ctx.widgetManager.registerWidget(child);
        setTargetWidget(ctx, intOp, child);
        invalidateWidgetRender(ctx, parent);
    });

    // CC_CREATESIBLING: Creates a dynamic widget under the current widget's PARENT.
    // Used by scripts that create multiple widgets at the same level (first via cc_createchild,
    // then additional via cc_createsibling).
    // Stack (bottom->top): [type, childIndex]
    handlers.set(Opcodes.CC_CREATESIBLING, (ctx, intOp) => {
        if (ctx.intStackSize < 2) {
            throw new Error("RuntimeException");
        }
        const childIndex = ctx.intStack[--ctx.intStackSize] | 0;
        const type = ctx.intStack[--ctx.intStackSize] | 0;

        const current = getTargetWidget(ctx, intOp);
        const parentUid = (current?.parentUid ?? 0) | 0;
        if (!current || parentUid === 0) {
            throw new Error("RuntimeException");
        }

        const parent = ctx.widgetManager.getWidgetByUid(parentUid);
        if (!parent) {
            throw new Error("RuntimeException");
        }

        const groupId = (parentUid >>> 16) & 0xffff;
        if (groupId === 0) {
            throw new Error("RuntimeException");
        }

        if (ctx.widgetManager.isServerOwnedWidget(parentUid)) {
            setTargetWidget(
                ctx,
                intOp,
                createDetachedDynamicWidget(parent, parentUid, type, childIndex),
            );
            return;
        }

        const newUid =
            typeof (ctx.widgetManager as any).allocateDynamicUid === "function"
                ? (ctx.widgetManager as any).allocateDynamicUid(groupId)
                : ((groupId & 0xffff) << 16) | ((0x8000 + (childIndex & 0x7fff)) & 0xffff);

        const sibling: any = {
            uid: newUid,
            // A child made inside a layer still belongs to the layer's static component: it is
            // identified by (component id, child index), which is what server event flags,
            // event_com and op packets name. parentUid keeps the layer for layout and drawing.
            id: componentIdOf(parent, parentUid),
            parentUid: parentUid,
            groupId: parent.groupId,
            fileId: -1,
            type: type,
            contentType: 0,
            childIndex: childIndex,
            isIf3: true,
            hidden: false,
            isHidden: false,
            children: null,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            rawX: 0,
            rawY: 0,
            rawWidth: 0,
            rawHeight: 0,
            widthMode: 0,
            heightMode: 0,
            xPositionMode: 0,
            yPositionMode: 0,
            scrollX: 0,
            scrollY: 0,
            scrollWidth: 0,
            scrollHeight: 0,
            itemId: -1,
            itemQuantity: 0,
            isDraggable: false,
            actions: [],
            rootIndex: -1,
            cycle: -1,
            modelFrame: 0,
            modelFrameCycle: 0,
            aspectWidth: 1,
            aspectHeight: 1,
            isLayoutValid: false,
            color: 0,
            textColor: 0,
            filled: false,
            transparency: 0,
            spriteId: -1,
            spriteId2: -1,
            params: new Map(),
        };

        const component = staticComponentOf(ctx, parent, parentUid);
        if (component) ensureSlot(ctx, component, childIndex, true);
        if (!parent.children) parent.children = [];
        while (parent.children.length <= childIndex) parent.children.push(null);
        parent.children[childIndex] = sibling;
        ctx.widgetManager.invalidateDynamicChildrenCache(parent);
        ctx.widgetManager.registerWidget(sibling);
        setTargetWidget(ctx, intOp, sibling);
        invalidateWidgetRender(ctx, parent);
    });

    handlers.set(Opcodes.IF_FIND_CHILD, (ctx, intOp) => {
        // Opcode 210:
        // int stack layout (bottom->top):
        // [parentUid, param1Id, value1, param2Id, value2, value1Type, value2Type]
        //
        // value{1,2} are popped from the appropriate stack using value{1,2}Type.
        // param2Id of -1 disables the second param comparison.
        if (ctx.intStackSize < 5) {
            throw new Error("RuntimeException");
        }

        const value2Type = ctx.popInt() | 0;
        const value1Type = ctx.popInt() | 0;
        const value2 = popValueByScriptVarType(ctx, value2Type);
        const param2Id = ctx.popInt() | 0;
        const value1 = popValueByScriptVarType(ctx, value1Type);
        const param1Id = ctx.popInt() | 0;
        const parentUid = ctx.popInt() | 0;

        loadGroupForCs2Lookup(ctx.widgetManager, (parentUid >>> 16) & 0xffff);
        const parent = ctx.widgetManager.getWidgetByUid(parentUid);
        let found: WidgetNode | null = null;

        const matchChild = (child: WidgetNode | null): boolean => {
            if (!child) return false;
            if (param1Id >= 0 && getWidgetParamValue(ctx, child, param1Id) !== value1) {
                return false;
            }
            if (param2Id >= 0 && getWidgetParamValue(ctx, child, param2Id) !== value2) {
                return false;
            }
            found = child;
            return true;
        };

        if (parent) {
            // Every script-created child of the component is searched, nested ones included
            // (children made by cc_create_child / cc_create_sibling), in component index order.
            for (const child of allDynamicChildren(parent)) {
                if (matchChild(child)) break;
            }
        }

        // A miss leaves the active component as it was.
        if (found) setTargetWidget(ctx, intOp, found);
        ctx.pushInt(found ? 1 : 0);
    });

    handlers.set(Opcodes.WIDGET_QUERY, (ctx) => {
        ctx.intStackSize -= 3;
        const mode = ctx.intStack[ctx.intStackSize] | 0;
        const uid = ctx.intStack[ctx.intStackSize + 1] | 0;
        const anchorIndex = ctx.intStack[ctx.intStackSize + 2] | 0;
        loadGroupForCs2Lookup(ctx.widgetManager, (uid >>> 16) & 0xffff);
        const query = initWidgetQuery(
            ctx,
            mode,
            ctx.widgetManager.getWidgetByUid(uid) ?? null,
            anchorIndex,
        );
        ctx.pushInt(query.widgets.length);
    });

    handlers.set(Opcodes.CC_WIDGET_QUERY, (ctx, intOp) => {
        const mode = ctx.popInt() | 0;
        const base = getTargetWidget(ctx, intOp);
        if (!base) throw new Error("RuntimeException");

        const baseIndex = (base.childIndex ?? -1) | 0;
        let root = base;
        while (((root.childIndex ?? -1) | 0) !== -1) {
            const parent = ctx.widgetManager.getWidgetByUid(root.parentUid);
            if (!parent) throw new Error("RuntimeException");
            root = parent;
        }
        const query = initWidgetQuery(ctx, mode, root, baseIndex, baseIndex === -1 ? null : base);
        ctx.pushInt(query.widgets.length);
    });

    // if_query_next()(boolean): the next match becomes active; false when the query is done.
    handlers.set(Opcodes.WIDGET_QUERY_NEXT, (ctx, intOp) => {
        const query = getWidgetQuery(ctx);
        const next = query.widgets[query.cursor++] ?? null;
        // A finished query leaves the active component as it was.
        if (next) setTargetWidget(ctx, intOp, next);
        ctx.pushInt(next ? 1 : 0);
    });

    handlers.set(Opcodes.WIDGET_QUERY_NEXTINDEX, (ctx) => {
        const query = getWidgetQuery(ctx);
        const widget = query.widgets[query.cursor++];
        ctx.pushInt(widget ? ((widget.childIndex ?? -1) | 0) : -1);
    });

    handlers.set(Opcodes.WIDGET_QUERY_GETINDICES, (ctx) => {
        const indices = widgetQueryIndices(getWidgetQuery(ctx));
        const array = new Cs2ArrayObject("int", 0, indices.length, indices.length, true);
        for (let i = 0; i < indices.length; i++) array.setAt(i, indices[i]);
        ctx.pushString(array);
    });

    handlers.set(Opcodes.WIDGET_QUERY_FILTER, (ctx) => {
        const valueType = ctx.popInt() | 0;
        const value = popValueByScriptVarType(ctx, valueType);
        const paramId = ctx.popInt() | 0;
        const query = getWidgetQuery(ctx);
        query.widgets = query.widgets.filter(
            (widget) => getWidgetParamValue(ctx, widget, paramId) === value,
        );
        ctx.pushInt(query.widgets.length);
    });

    handlers.set(Opcodes.CC_GETID, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        // CC_GETID returns Widget.childIndex (aka comsubid), NOT Widget.id.
        //
        ctx.pushInt((w as any).childIndex ?? -1);
    });

    // === Position and Size ===
    // 4 args read as array
    handlers.set(Opcodes.CC_SETPOSITION, (ctx, intOp) => {
        ctx.intStackSize -= 4;
        const x = ctx.intStack[ctx.intStackSize];
        const y = ctx.intStack[ctx.intStackSize + 1];
        const xMode = ctx.intStack[ctx.intStackSize + 2];
        const yMode = ctx.intStack[ctx.intStackSize + 3];
        const w = getTargetWidget(ctx, intOp);
        const tradeParent =
            w?.parentUid === TRADE_INVENTORY_ROOT_UID
                ? ctx.widgetManager.getWidgetByUid(TRADE_INVENTORY_ROOT_UID)
                : null;
        const [correctedX, correctedY] = getCorrectedTradeInventoryPosition(
            w,
            tradeParent,
            x,
            y,
            xMode,
            yMode,
        );
        // PERF: Only invalidate if position actually changed
        if (
            w &&
            (w.rawX !== correctedX ||
                w.rawY !== correctedY ||
                w.xPositionMode !== xMode ||
                w.yPositionMode !== yMode)
        ) {
            ctx.widgetManager.beforeScriptLayoutChange(w);
            w.rawX = correctedX;
            w.rawY = correctedY;
            w.xPositionMode = xMode;
            w.yPositionMode = yMode;
            // For absolute positioning (mode 0), also update computed x/y immediately
            // This ensures the renderer sees the new position without waiting for layout
            if (xMode === 0) w.x = correctedX;
            if (yMode === 0) w.y = correctedY;
            // PARITY: Invalidate instead of eager layout
            invalidateWidgetLayout(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETPOSITION, (ctx) => {
        // uid is popped first, then 4 args are read as array
        // Stack (bottom to top): [x, y, xMode, yMode, uid]
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 4;
        const x = ctx.intStack[ctx.intStackSize];
        const y = ctx.intStack[ctx.intStackSize + 1];
        const xMode = ctx.intStack[ctx.intStackSize + 2];
        const yMode = ctx.intStack[ctx.intStackSize + 3];
        const w = getWidget(ctx, uid);
        // PERF: Only invalidate if position actually changed
        if (
            w &&
            (w.rawX !== x || w.rawY !== y || w.xPositionMode !== xMode || w.yPositionMode !== yMode)
        ) {
            ctx.widgetManager.beforeScriptLayoutChange(w);
            w.rawX = x;
            w.rawY = y;
            w.xPositionMode = xMode;
            w.yPositionMode = yMode;
            // For absolute positioning (mode 0), also update computed x/y immediately
            // This ensures the renderer sees the new position without waiting for layout
            if (xMode === 0) w.x = x;
            if (yMode === 0) w.y = y;
            // PARITY: Invalidate instead of eager layout
            invalidateWidgetLayout(ctx, w);
        }
    });

    // 4 args read as array
    handlers.set(Opcodes.CC_SETSIZE, (ctx, intOp) => {
        ctx.intStackSize -= 4;
        const width = ctx.intStack[ctx.intStackSize];
        const h = ctx.intStack[ctx.intStackSize + 1];
        const wMode = ctx.intStack[ctx.intStackSize + 2];
        const hMode = ctx.intStack[ctx.intStackSize + 3];
        const w = getTargetWidget(ctx, intOp);
        if (w && ctx.widgetManager.isServerOwnedWidget(w.uid)) return;
        // PERF: Only invalidate if size actually changed
        if (
            w &&
            (w.rawWidth !== width ||
                w.rawHeight !== h ||
                w.widthMode !== wMode ||
                w.heightMode !== hMode)
        ) {
            ctx.widgetManager.beforeScriptLayoutChange(w);
            w.rawWidth = width;
            w.rawHeight = h;
            w.widthMode = wMode;
            w.heightMode = hMode;
            // PARITY: Invalidate instead of eager layout
            invalidateWidgetLayout(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETSIZE, (ctx) => {
        // uid is popped first, then 4 args are read as array
        // Stack (bottom to top): [width, height, widthMode, heightMode, uid]
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 4;
        const width = ctx.intStack[ctx.intStackSize];
        const h = ctx.intStack[ctx.intStackSize + 1];
        const wMode = ctx.intStack[ctx.intStackSize + 2];
        const hMode = ctx.intStack[ctx.intStackSize + 3];
        const w = getWidget(ctx, uid);
        if (w && ctx.widgetManager.isServerOwnedWidget(uid)) return;
        // PERF: Only invalidate if size actually changed
        if (
            w &&
            (w.rawWidth !== width ||
                w.rawHeight !== h ||
                w.widthMode !== wMode ||
                w.heightMode !== hMode)
        ) {
            ctx.widgetManager.beforeScriptLayoutChange(w);
            w.rawWidth = width;
            w.rawHeight = h;
            w.widthMode = wMode;
            w.heightMode = hMode;
            // PARITY: Invalidate instead of eager layout
            invalidateWidgetLayout(ctx, w);
        }
    });

    // === Visibility ===
    handlers.set(Opcodes.CC_SETHIDE, (ctx, intOp) => {
        const hidden = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && ctx.widgetManager.isServerOwnedWidget(w.uid)) return;

        if (w && (w.hidden !== hidden || w.isHidden !== hidden)) {
            w.hidden = hidden;
            w.isHidden = hidden; // BUGFIX: Sync isHidden for render visibility checks
            // PERF/PARITY: Hiding does not change layout dimensions, but showing a widget must
            // re-enable layout for itself + children (we skip layout while hidden).
            if (hidden) invalidateWidgetRender(ctx, w);
            else {
                invalidateWidgetLayout(ctx, w);
                // Widgets that were hidden can have pending transmit handlers
                // (var/inv/stat) that need to run once they become visible again.
                markWidgetsLoaded();
            }
        }
    });

    handlers.set(Opcodes.IF_SETHIDE, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const hidden = ctx.intStack[--ctx.intStackSize] === 1;
        if (w && ctx.widgetManager.isServerOwnedWidget(w.uid)) return;

        if (w && (w.hidden !== hidden || w.isHidden !== hidden)) {
            w.hidden = hidden;
            w.isHidden = hidden; // BUGFIX: Sync isHidden for render visibility checks
            // PERF/PARITY: Hiding does not change layout dimensions, but showing a widget must
            // re-enable layout for itself + children (we skip layout while hidden).
            if (hidden) invalidateWidgetRender(ctx, w);
            else {
                invalidateWidgetLayout(ctx, w);
                // Ensure pending transmit handlers can run after unhide.
                markWidgetsLoaded();
            }
        }
    });

    handlers.set(Opcodes.CC_GETHIDE, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.hidden ? 1 : 0);
    });

    handlers.set(Opcodes.IF_GETHIDE, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.hidden ? 1 : 0);
    });

    // === Position/Size Getters ===
    // PARITY: All getters call ensureLayout() for JIT layout validation
    // CC_GETX/IF_GETX return Widget.x (computed position relative to parent),
    // not rawX. Scripts like [proc,script8459] accumulate if_getx/if_gety up the parent chain
    // to compute absolute screen position.
    handlers.set(Opcodes.CC_GETX, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w) ensureWidgetLayout(ctx, w);
        // cc_getx always returns the widget's layout-computed x position,
        // even during drag. The drag visual position is separate from the stored position.
        let x = w?.x ?? 0;
        // When running scripts for a mounted (InterfaceParent) sub-interface,
        // the mount container acts as the local origin (0,0) for those scripts.
        //
        // Example: collection_init (2240) looks up the current toplevel mainmodal component via
        // toplevel_getcomponents and reads if_getx/if_gety/if_getwidth/if_getheight from inside
        // the collection log interface (621). Those coordinates are used as the local host bounds.
        //
        // Our engine represents mounted interfaces by attaching the mounted group's roots under
        // the container widget, so without this special-case the container's screen position would
        // leak into the sub-interface script's coordinate space.
        const currentGroupId = getCurrentWidgetGroupId(ctx);
        const mount = w ? ctx.widgetManager.interfaceParents.get(w.uid) : undefined;
        if (mount && (mount.group | 0) === (currentGroupId | 0)) {
            x = 0;
        }
        ctx.pushInt(x);
    });

    handlers.set(Opcodes.IF_GETX, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (w) ensureWidgetLayout(ctx, w);
        // if_getx always returns the widget's layout-computed x position.
        let x = w?.x ?? 0;
        const currentGroupId = getCurrentWidgetGroupId(ctx);
        const mount = w ? ctx.widgetManager.interfaceParents.get(w.uid) : undefined;
        if (mount && (mount.group | 0) === (currentGroupId | 0)) {
            x = 0;
        }
        ctx.pushInt(x);
    });

    handlers.set(Opcodes.CC_GETY, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w) ensureWidgetLayout(ctx, w);
        // cc_gety always returns the widget's layout-computed y position,
        // even during drag. The drag visual position is separate from the widget's stored
        // position. CS2 scrollbar scripts use event_mousey (not cc_gety) to track drag.
        let y = w?.y ?? 0;
        const currentGroupId = getCurrentWidgetGroupId(ctx);
        const mount = w ? ctx.widgetManager.interfaceParents.get(w.uid) : undefined;
        if (mount && (mount.group | 0) === (currentGroupId | 0)) {
            y = 0;
        }
        ctx.pushInt(y);
    });

    handlers.set(Opcodes.IF_GETY, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (w) ensureWidgetLayout(ctx, w);
        // if_gety always returns the widget's layout-computed y position.
        let y = w?.y ?? 0;
        const currentGroupId = getCurrentWidgetGroupId(ctx);
        const mount = w ? ctx.widgetManager.interfaceParents.get(w.uid) : undefined;
        if (mount && (mount.group | 0) === (currentGroupId | 0)) {
            y = 0;
        }
        ctx.pushInt(y);
    });

    handlers.set(Opcodes.CC_GETWIDTH, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w) ensureWidgetLayout(ctx, w);
        ctx.pushInt(w?.width ?? 0);
    });

    handlers.set(Opcodes.IF_GETWIDTH, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (w) ensureWidgetLayout(ctx, w);
        ctx.pushInt(w?.width ?? 0);
    });

    handlers.set(Opcodes.CC_GETHEIGHT, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w) ensureWidgetLayout(ctx, w);
        ctx.pushInt(getWidgetScriptHeight(ctx, w));
    });

    handlers.set(Opcodes.IF_GETHEIGHT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (w) ensureWidgetLayout(ctx, w);
        ctx.pushInt(getWidgetScriptHeight(ctx, w));
    });

    handlers.set(Opcodes.CC_GETLAYER, (ctx, intOp) => {
        // CC_GETLAYER only pushes the widget's parentId (parent widget UID).
        // It does NOT change the active/dot widget selection.
        const w = getTargetWidget(ctx, intOp);
        let parentUid = w ? resolveStaticLayerUid(ctx, w) : -1;
        if (w && typeof parentUid === "number" && parentUid !== -1) {
            // mounted interface roots have parentId=-1 in their own widget arrays,
            // even though they are drawn within a mount container (InterfaceParent).
            //
            // Keep the internal parent link for layout/render, but hide it from scripts running
            // inside the mounted interface group so layout/centering logic matches OSRS.
            const currentGroupId = getCurrentWidgetGroupId(ctx);
            const mount = ctx.widgetManager.interfaceParents.get(parentUid);
            if (mount && (mount.group | 0) === (currentGroupId | 0)) {
                parentUid = -1;
            }
        } else if (w && (parentUid | 0) === -1) {
            // Mounted interface roots have parentId=-1, but scripts executing
            // outside the mounted group (e.g., ui_highlights) need to be able to walk the
            // interface hierarchy to compute absolute coordinates. In that case, expose the
            // InterfaceParent container as the logical parent layer.
            const containerUid = ctx.widgetManager.getInterfaceParentContainerUid(w.groupId);
            if (typeof containerUid === "number") {
                const currentGroupId = getCurrentWidgetGroupId(ctx);
                if ((currentGroupId | 0) !== (w.groupId | 0)) {
                    parentUid = containerUid | 0;
                }
            }
        }
        ctx.pushInt(parentUid);
    });

    handlers.set(Opcodes.IF_GETLAYER, (ctx) => {
        const w = getWidgetFromStack(ctx);
        let parentUid = w?.parentUid ?? -1;
        if (w && typeof parentUid === "number" && parentUid !== -1) {
            const currentGroupId = getCurrentWidgetGroupId(ctx);
            const mount = ctx.widgetManager.interfaceParents.get(parentUid);
            if (mount && (mount.group | 0) === (currentGroupId | 0)) {
                parentUid = -1;
            }
        } else if (w && (parentUid | 0) === -1) {
            const containerUid = ctx.widgetManager.getInterfaceParentContainerUid(w.groupId);
            if (typeof containerUid === "number") {
                const currentGroupId = getCurrentWidgetGroupId(ctx);
                if ((currentGroupId | 0) !== (w.groupId | 0)) {
                    parentUid = containerUid | 0;
                }
            }
        }
        ctx.pushInt(parentUid);
    });

    // CC_GETPARENTLAYER: Returns the parent widget in the layout hierarchy.
    // Used by scripts like script8457/8458/8459 to compute absolute coordinates by walking parents.
    handlers.set(Opcodes.CC_GETPARENTLAYER, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        // A script-created child answers with its static component, however deep it is nested.
        let parentUid = w && ((w.childIndex ?? -1) | 0) >= 0 ? resolveStaticLayerUid(ctx, w) : (w?.parentUid ?? -1);
        if (w && typeof parentUid === "number" && parentUid !== -1) {
            const currentGroupId = getCurrentWidgetGroupId(ctx);
            const mount = ctx.widgetManager.interfaceParents.get(parentUid);
            if (mount && (mount.group | 0) === (currentGroupId | 0)) {
                parentUid = -1;
            }
        } else if (w && (parentUid | 0) === -1) {
            const containerUid = ctx.widgetManager.getInterfaceParentContainerUid(w.groupId);
            if (typeof containerUid === "number") {
                const currentGroupId = getCurrentWidgetGroupId(ctx);
                if ((currentGroupId | 0) !== (w.groupId | 0)) {
                    parentUid = containerUid | 0;
                }
            }
        }
        ctx.pushInt(parentUid);
    });

    // IF_GETPARENTLAYER: Returns the parent widget in the layout hierarchy.
    handlers.set(Opcodes.IF_GETPARENTLAYER, (ctx) => {
        const w = getWidgetFromStack(ctx);
        let parentUid = w?.parentUid ?? -1;
        if (w && typeof parentUid === "number" && parentUid !== -1) {
            // mounted interface roots have parentId=-1 from the script's POV.
            // Only hide the mount container link for scripts executing inside that mounted group.
            const currentGroupId = getCurrentWidgetGroupId(ctx);
            const mount = ctx.widgetManager.interfaceParents.get(parentUid);
            if (mount && (mount.group | 0) === (currentGroupId | 0)) {
                parentUid = -1;
            }
        } else if (w && (parentUid | 0) === -1) {
            const containerUid = ctx.widgetManager.getInterfaceParentContainerUid(w.groupId);
            if (typeof containerUid === "number") {
                const currentGroupId = getCurrentWidgetGroupId(ctx);
                if ((currentGroupId | 0) !== (w.groupId | 0)) {
                    parentUid = containerUid | 0;
                }
            }
        }
        ctx.pushInt(parentUid);
    });

    // === Text ===
    handlers.set(Opcodes.CC_SETTEXT, (ctx, intOp) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w && ctx.widgetManager.isServerOwnedWidget(w.uid)) return;
        if (w) {
            // PERF: Only invalidate if value actually changed
            if (w.text !== text) {
                w.text = text;
                markWidgetInteractionDirty(w);
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    handlers.set(Opcodes.IF_SETTEXT, (ctx) => {
        // Pop order: widget first (top of intStack), then text (from stringStack)
        const w = getWidgetFromStack(ctx);
        const text = ctx.stringStack[--ctx.stringStackSize];
        if (w && ctx.widgetManager.isServerOwnedWidget(w.uid)) return;
        if (w) {
            // PERF: Only invalidate if value actually changed
            if (w.text !== text) {
                w.text = text;
                markWidgetInteractionDirty(w);
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    handlers.set(Opcodes.CC_GETTEXT, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushString(w?.text || "");
    });

    handlers.set(Opcodes.IF_GETTEXT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushString(w?.text || "");
    });

    handlers.set(Opcodes.CC_SETTEXTFONT, (ctx, intOp) => {
        const fontId = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w && w.fontId !== fontId) {
            w.fontId = fontId;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETTEXTFONT, (ctx) => {
        // Pop order: widget first (top), then fontId
        const w = getWidgetFromStack(ctx);
        const fontId = ctx.intStack[--ctx.intStackSize];
        if (w && w.fontId !== fontId) {
            w.fontId = fontId;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETTEXTALIGN, (ctx, intOp) => {
        // 3 args read as array
        ctx.intStackSize -= 3;
        const xAlign = ctx.intStack[ctx.intStackSize];
        const yAlign = ctx.intStack[ctx.intStackSize + 1];
        const lineHeight = ctx.intStack[ctx.intStackSize + 2];
        const w = getTargetWidget(ctx, intOp);
        if (
            w &&
            (w.xTextAlignment !== xAlign ||
                w.yTextAlignment !== yAlign ||
                w.lineHeight !== lineHeight)
        ) {
            w.xTextAlignment = xAlign;
            w.yTextAlignment = yAlign;
            w.lineHeight = lineHeight;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETTEXTALIGN, (ctx) => {
        // uid is popped first, then 3 args are read as array
        // Stack (bottom to top): [xAlign, yAlign, lineHeight, uid]
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 3;
        const xAlign = ctx.intStack[ctx.intStackSize];
        const yAlign = ctx.intStack[ctx.intStackSize + 1];
        const lineHeight = ctx.intStack[ctx.intStackSize + 2];
        const w = getWidget(ctx, uid);
        if (
            w &&
            (w.xTextAlignment !== xAlign ||
                w.yTextAlignment !== yAlign ||
                w.lineHeight !== lineHeight)
        ) {
            w.xTextAlignment = xAlign;
            w.yTextAlignment = yAlign;
            w.lineHeight = lineHeight;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETTEXTSHADOW, (ctx, intOp) => {
        const shadow = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && w.textShadow !== shadow) {
            w.textShadow = shadow;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETTEXTSHADOW, (ctx) => {
        // Pop order: widget first (top), then shadow
        const w = getWidgetFromStack(ctx);
        const shadow = ctx.intStack[--ctx.intStackSize] === 1;
        if (w && w.textShadow !== shadow) {
            w.textShadow = shadow;
            invalidateWidgetRender(ctx, w);
        }
    });

    // === Color ===
    handlers.set(Opcodes.CC_SETCOLOUR, (ctx, intOp) => {
        const color = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w && w.color !== color) {
            // Widget.color is used for both text and rectangle widgets.
            // We keep `textColor` for legacy naming but mirror into `color` too.
            w.textColor = color;
            w.color = color;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETCOLOUR, (ctx) => {
        // Pop order: widget first (top), then color
        const w = getWidgetFromStack(ctx);
        const color = ctx.intStack[--ctx.intStackSize];
        if (w && w.color !== color) {
            w.textColor = color;
            w.color = color;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_GETCOLOUR, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt((w?.color ?? w?.textColor ?? 0) | 0);
    });

    handlers.set(Opcodes.IF_GETCOLOUR, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt((w?.color ?? w?.textColor ?? 0) | 0);
    });

    handlers.set(Opcodes.CC_SETFILLCOLOUR, (ctx, intOp) => {
        const color = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            // CC_SETFILLCOLOUR sets Widget.color2 (secondary color).
            w.color2 = color;
            // Legacy alias (unused by renderer, but keep in sync just in case).
            (w as any).fillColor = color;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETFILLCOLOUR, (ctx) => {
        // Pop order: widget first (top), then color
        const w = getWidgetFromStack(ctx);
        const color = ctx.intStack[--ctx.intStackSize];
        if (w) {
            w.color2 = color;
            (w as any).fillColor = color;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_GETFILLCOLOUR, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(((w?.color2 ?? (w as any)?.fillColor ?? 0) as number) | 0);
    });

    handlers.set(Opcodes.IF_GETFILLCOLOUR, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(((w?.color2 ?? (w as any)?.fillColor ?? 0) as number) | 0);
    });

    // Opcode 1124 (unnamed in ScriptOpcodes): sets bottom transparency for gradient fills.
    handlers.set(Opcodes.CC_SETTRANSBOT, (ctx, intOp) => {
        const transBot = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.transparencyBot = transBot;
            invalidateWidgetRender(ctx, w);
        }
    });

    // Opcode 1125 (unnamed in ScriptOpcodes): sets fill mode enum.
    handlers.set(Opcodes.CC_SETFILLMODE, (ctx, intOp) => {
        const mode = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            // 0=SOLID, 1=GRADIENT_VERTICAL, 2=GRADIENT_ALPHA (OSRS FillMode)
            if (mode === 0 || mode === 1 || mode === 2) {
                w.fillMode = mode;
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    // Opcode 2124: CC_SETTRANSBOT on a component by uid (the LMS fog: script 1346).
    handlers.set(Opcodes.IF_SETTRANSBOT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const transBot = ctx.intStack[--ctx.intStackSize];
        if (w && w.transparencyBot !== transBot) {
            w.transparencyBot = transBot;
            invalidateWidgetRender(ctx, w);
        }
    });

    // Opcode 2125: CC_SETFILLMODE on a component by uid (the LMS fog: script 386).
    handlers.set(Opcodes.IF_SETFILLMODE, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const mode = ctx.intStack[--ctx.intStackSize];
        if (w && (mode === 0 || mode === 1 || mode === 2) && w.fillMode !== mode) {
            w.fillMode = mode;
            invalidateWidgetRender(ctx, w);
        }
    });

    // === Transparency ===
    handlers.set(Opcodes.CC_SETTRANS, (ctx, intOp) => {
        const trans = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            if (w.transparency !== trans) {
                w.transparency = trans;
                // repaint only (no layout invalidation).
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    handlers.set(Opcodes.IF_SETTRANS, (ctx) => {
        // Pop order: widget first (top), then trans
        const w = getWidgetFromStack(ctx);
        const trans = ctx.intStack[--ctx.intStackSize];
        if (w) {
            if (w.transparency !== trans) {
                w.transparency = trans;
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    handlers.set(Opcodes.CC_GETTRANS, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.transparency ?? 0);
    });

    handlers.set(Opcodes.IF_GETTRANS, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.transparency ?? 0);
    });
    // cc_getblendtrans / if_getblendtrans (1610 / 2610): the bottom transparency an alpha
    // gradient fades to, as set by 1124 / 2124.
    handlers.set(1610, (ctx, intOp) => {
        ctx.pushInt(getTargetWidget(ctx, intOp)?.transparencyBot ?? 0);
    });
    handlers.set(2610, (ctx) => {
        ctx.pushInt(getWidgetFromStack(ctx)?.transparencyBot ?? 0);
    });

    // === Fill ===
    handlers.set(Opcodes.CC_SETFILL, (ctx, intOp) => {
        const filled = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.filled = filled;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETFILL, (ctx) => {
        // Pop order: widget first (top), then filled
        const w = getWidgetFromStack(ctx);
        const filled = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) {
            w.filled = filled;
            invalidateWidgetRender(ctx, w);
        }
    });

    // === Line ===
    handlers.set(Opcodes.CC_SETLINEWID, (ctx, intOp) => {
        const width = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.lineWidth = width;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETLINEWID, (ctx) => {
        // Pop order: widget first (top), then width
        const w = getWidgetFromStack(ctx);
        const width = ctx.intStack[--ctx.intStackSize];
        if (w) {
            w.lineWidth = width;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETLINEDIRECTION, (ctx, intOp) => {
        const direction = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.lineDirection = direction;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETLINEDIRECTION, (ctx) => {
        // Pop order: widget first (top), then direction
        const w = getWidgetFromStack(ctx);
        const direction = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) {
            w.lineDirection = direction;
            invalidateWidgetRender(ctx, w);
        }
    });

    // === Outline ===
    handlers.set(Opcodes.CC_SETOUTLINE, (ctx, intOp) => {
        const outline = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.borderType = outline;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETOUTLINE, (ctx) => {
        // Pop order: widget first (top), then outline
        const w = getWidgetFromStack(ctx);
        const outline = ctx.intStack[--ctx.intStackSize];
        if (w) {
            w.borderType = outline;
            invalidateWidgetRender(ctx, w);
        }
    });

    // === Graphics ===
    handlers.set(Opcodes.CC_SETGRAPHIC, (ctx, intOp) => {
        const id = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        // PERF: Only invalidate if value changed
        if (w && w.spriteId !== id) {
            // OSRS sets Widget.spriteId here.
            w.spriteId = id;
            invalidateWidgetRender(ctx, w);
        }
    });

    // Opcode 1122 (unnamed in ScriptOpcodes): sets Widget.spriteId2 (alternate sprite)
    handlers.set(Opcodes.CC_SETGRAPHIC2, (ctx, intOp) => {
        const id = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w && w.spriteId2 !== id) {
            w.spriteId2 = id;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETGRAPHIC, (ctx) => {
        // lostcity reference: [spriteId (bottom), widget (top)]
        // Pop order: widget first (top), then spriteId (bottom)
        const w = getWidgetFromStack(ctx);
        const id = ctx.intStack[--ctx.intStackSize];
        // PERF: Only invalidate if value changed
        if (w && w.spriteId !== id) {
            // OSRS sets Widget.spriteId here.
            w.spriteId = id;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SET2DANGLE, (ctx, intOp) => {
        const angle = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w && w.spriteAngle !== angle) {
            const wasRotated = (w.spriteAngle ?? 0) !== 0;
            w.spriteAngle = angle;
            if (wasRotated) ctx.widgetManager.invalidateWidgetRender(w);
            else invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SET2DANGLE, (ctx) => {
        // Pop order: widget first (top), then angle
        const w = getWidgetFromStack(ctx);
        const angle = ctx.intStack[--ctx.intStackSize];
        if (w && w.spriteAngle !== angle) {
            const wasRotated = (w.spriteAngle ?? 0) !== 0;
            w.spriteAngle = angle;
            if (wasRotated) ctx.widgetManager.invalidateWidgetRender(w);
            else invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETTILING, (ctx, intOp) => {
        const tiling = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && w.spriteTiling !== tiling) {
            w.spriteTiling = tiling;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETTILING, (ctx) => {
        // Pop order: widget first (top), then tiling
        const w = getWidgetFromStack(ctx);
        const tiling = ctx.intStack[--ctx.intStackSize] === 1;
        if (w && w.spriteTiling !== tiling) {
            w.spriteTiling = tiling;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETGRAPHICSHADOW, (ctx, intOp) => {
        const color = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w && w.graphicShadow !== color) {
            w.graphicShadow = color;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETGRAPHICSHADOW, (ctx) => {
        // Pop order: widget first (top), then color
        const w = getWidgetFromStack(ctx);
        const color = ctx.intStack[--ctx.intStackSize];
        if (w && w.graphicShadow !== color) {
            w.graphicShadow = color;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETVFLIP, (ctx, intOp) => {
        const flip = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && w.verticalFlip !== flip) {
            w.verticalFlip = flip;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETVFLIP, (ctx) => {
        // Pop order: widget first (top), then flip
        const w = getWidgetFromStack(ctx);
        const flip = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) {
            w.verticalFlip = flip;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETHFLIP, (ctx, intOp) => {
        const flip = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.horizontalFlip = flip;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETHFLIP, (ctx) => {
        // Pop order: widget first (top), then flip
        const w = getWidgetFromStack(ctx);
        const flip = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) {
            w.horizontalFlip = flip;
            invalidateWidgetRender(ctx, w);
        }
    });

    // === Model ===
    // Model ops call invalidateWidget()

    // A new model takes the place of whatever head or player the widget showed.
    const clearModelFlags = (w: any) => {
        w.isNpcChathead = false;
        w.npcTypeId = undefined;
        w.isPlayerChathead = false;
        w.isPlayerModel = false;
    };
    // The widget renderer draws an NPC's chathead only for widgets flagged as one (as the server's
    // set_npc_head does); otherwise modelId 2 is read as a model id and draws an unrelated model.
    const setNpcHead = (w: any, npcId: number) => {
        clearModelFlags(w);
        w.modelType = 2;
        w.modelId = npcId;
        w.isNpcChathead = npcId >= 0;
        w.npcTypeId = npcId >= 0 ? npcId : undefined;
    };
    // The local player's chathead. The renderer draws one only for a widget flagged as such (the
    // server's set_player_head sets the same flags); it reads the live appearance itself.
    const setPlayerHeadSelf = (w: any) => {
        clearModelFlags(w);
        w.modelType = 3;
        w.modelId = -1;
        w.isPlayerChathead = true;
    };
    handlers.set(Opcodes.CC_SETMODEL, (ctx, intOp) => {
        const modelId = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.modelType = 1;
            w.modelId = modelId;
            clearModelFlags(w);
            // invalidate on model change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETMODEL, (ctx) => {
        // Pop order: widget first (top), then modelId
        const w = getWidgetFromStack(ctx);
        const modelId = ctx.intStack[--ctx.intStackSize];
        if (w) {
            w.modelType = 1;
            w.modelId = modelId;
            clearModelFlags(w);
            // invalidate on model change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETMODELANGLE, (ctx, intOp) => {
        // 6 args read as array
        ctx.intStackSize -= 6;
        const offsetX = ctx.intStack[ctx.intStackSize];
        const offsetY = ctx.intStack[ctx.intStackSize + 1];
        const angleX = ctx.intStack[ctx.intStackSize + 2];
        const angleY = ctx.intStack[ctx.intStackSize + 3];
        const angleZ = ctx.intStack[ctx.intStackSize + 4];
        const zoom = ctx.intStack[ctx.intStackSize + 5];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            // these are the IF3 model offsets + angles.
            w.modelOffsetX = offsetX;
            w.modelOffsetY = offsetY;
            // Keep both naming conventions in sync.
            w.modelAngleX = angleX;
            w.modelAngleY = angleY;
            w.modelAngleZ = angleZ;
            w.rotationX = angleX;
            w.rotationY = angleY;
            w.rotationZ = angleZ;
            w.modelZoom = zoom;
            // invalidate on model angle change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETMODELANGLE, (ctx) => {
        // uid is popped first, then 6 args are read as array
        // Stack (bottom to top): [offsetX, offsetY, angleX, angleY, angleZ, zoom, uid]
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 6;
        const offsetX = ctx.intStack[ctx.intStackSize];
        const offsetY = ctx.intStack[ctx.intStackSize + 1];
        const angleX = ctx.intStack[ctx.intStackSize + 2];
        const angleY = ctx.intStack[ctx.intStackSize + 3];
        const angleZ = ctx.intStack[ctx.intStackSize + 4];
        const zoom = ctx.intStack[ctx.intStackSize + 5];
        const w = getWidget(ctx, uid);
        if (w) {
            w.modelOffsetX = offsetX;
            w.modelOffsetY = offsetY;
            w.modelAngleX = angleX;
            w.modelAngleY = angleY;
            w.modelAngleZ = angleZ;
            w.rotationX = angleX;
            w.rotationY = angleY;
            w.rotationZ = angleZ;
            w.modelZoom = zoom;
            // invalidate on model angle change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETMODELANIM, (ctx, intOp) => {
        const seq = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            // Only invalidate if sequence actually changed
            // Checks if sequence changed
            if (seq !== w.sequenceId) {
                w.sequenceId = seq;
                w.modelFrame = 0;
                w.modelFrameCycle = 0;
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    handlers.set(Opcodes.IF_SETMODELANIM, (ctx) => {
        // Pop order: widget first (top), then seq
        const w = getWidgetFromStack(ctx);
        const seq = ctx.intStack[--ctx.intStackSize];
        if (w) {
            // Only invalidate if sequence actually changed
            if (seq !== w.sequenceId) {
                w.sequenceId = seq;
                w.modelFrame = 0;
                w.modelFrameCycle = 0;
                invalidateWidgetRender(ctx, w);
            }
        }
    });

    handlers.set(Opcodes.CC_SETMODELORTHOG, (ctx, intOp) => {
        const orthog = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.modelOrthog = orthog;
            // invalidate on orthog change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETMODELORTHOG, (ctx) => {
        // Pop order: widget first (top), then orthog
        const w = getWidgetFromStack(ctx);
        const orthog = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) {
            w.modelOrthog = orthog;
            // invalidate on orthog change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETMODELTRANSPARENT, (ctx, intOp) => {
        const transparent = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) w.modelTransparent = transparent;
    });

    handlers.set(Opcodes.IF_SETMODELTRANSPARENT, (ctx) => {
        // Pop order: widget first (top), then transparent
        const w = getWidgetFromStack(ctx);
        const transparent = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) w.modelTransparent = transparent;
    });

    handlers.set(Opcodes.CC_SETARC, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const start = ctx.intStack[ctx.intStackSize];
        const end = ctx.intStack[ctx.intStackSize + 1];
        applySetArc(ctx, getTargetWidget(ctx, intOp), start, end);
    });

    handlers.set(Opcodes.IF_SETARC, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.intStackSize -= 2;
        const start = ctx.intStack[ctx.intStackSize];
        const end = ctx.intStack[ctx.intStackSize + 1];
        applySetArc(ctx, w, start, end);
    });

    // === Model getters ===
    handlers.set(Opcodes.CC_GETMODELZOOM, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        // A component's zoom is 100 until something sets it.
        ctx.pushInt(w ? (w.modelZoom ?? 100) : 0);
    });

    handlers.set(Opcodes.IF_GETMODELZOOM, (ctx) => {
        const w = getWidgetFromStack(ctx);
        // A component's zoom is 100 until something sets it.
        ctx.pushInt(w ? (w.modelZoom ?? 100) : 0);
    });

    handlers.set(Opcodes.CC_GETMODELANGLE_X, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt((w?.rotationX ?? w?.modelAngleX ?? 0) | 0);
    });

    handlers.set(Opcodes.IF_GETMODELANGLE_X, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt((w?.rotationX ?? w?.modelAngleX ?? 0) | 0);
    });

    handlers.set(Opcodes.CC_GETMODELANGLE_Y, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt((w?.rotationY ?? w?.modelAngleY ?? 0) | 0);
    });

    handlers.set(Opcodes.IF_GETMODELANGLE_Y, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt((w?.rotationY ?? w?.modelAngleY ?? 0) | 0);
    });

    handlers.set(Opcodes.CC_GETMODELANGLE_Z, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt((w?.rotationZ ?? w?.modelAngleZ ?? 0) | 0);
    });

    handlers.set(Opcodes.IF_GETMODELANGLE_Z, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt((w?.rotationZ ?? w?.modelAngleZ ?? 0) | 0);
    });

    handlers.set(Opcodes.CC_GETMODELTRANSPARENT, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.modelTransparent ? 1 : 0);
    });

    handlers.set(Opcodes.IF_GETMODELTRANSPARENT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.modelTransparent ? 1 : 0);
    });

    // === NPC/Player Heads ===
    // Reference: These follow the same pattern as CC_SETMODEL for invalidation
    handlers.set(Opcodes.CC_SETNPCHEAD, (ctx, intOp) => {
        const npcId = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            setNpcHead(w, npcId);
            // invalidate on model change
            invalidateWidgetRender(ctx, w);
        }
    });

    // if_setnpcmodel(npc, component) (rev 241): the NPC's full model (model type 6), where
    // if_setnpchead shows its chathead.
    // cc_setnpcmodel / if_setnpcmodel (1215 / 2215): the NPC's body model, model type 9.
    const setNpcModel = (w: any, npcId: number) => {
        clearModelFlags(w);
        w.modelType = 9;
        w.modelId = npcId;
    };
    handlers.set(Opcodes.IF_SETNPCMODEL, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const npcId = ctx.intStack[--ctx.intStackSize];
        if (w) {
            setNpcModel(w, npcId);
            invalidateWidgetRender(ctx, w);
        }
    });
    handlers.set(1215, (ctx, intOp) => {
        const npcId = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            setNpcModel(w, npcId);
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETNPCHEAD, (ctx) => {
        // Pop order: widget first (top), then npcId
        const w = getWidgetFromStack(ctx);
        const npcId = ctx.intStack[--ctx.intStackSize];
        if (w) {
            setNpcHead(w, npcId);
            // invalidate on model change
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.CC_SETPLAYERHEAD_SELF, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            setPlayerHeadSelf(w);
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_SETPLAYERHEAD_SELF, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (w) {
            setPlayerHeadSelf(w);
            invalidateWidgetRender(ctx, w);
        }
    });

    // cc_setplayermodel_self(keepEquipment)
    //
    handlers.set(Opcodes.CC_SETPLAYERMODEL_SELF, (ctx, intOp) => {
        const requestedEquipment = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }

        // The Makeover Mage preview is always the player's base appearance.
        // Its cache script reruns this opcode after each design change.
        const keepEquipment =
            requestedEquipment && ((w.groupId ?? ((w.uid >>> 16) & 0xffff)) | 0) !== 679;

        clearModelFlags(w);
        w.modelType = 7;
        w.modelId = -1;
        (w as any).isPlayerModel = true;
        (w as any).playerModelKeepEquipment = keepEquipment;

        try {
            const osrsClient = (ctx.widgetManager as any).osrsClient;
            const playerEcs = osrsClient?.playerEcs;
            const localServerId = osrsClient?.controlledPlayerServerId;
            const idx =
                playerEcs && typeof playerEcs.getIndexForServerId === "function"
                    ? playerEcs.getIndexForServerId(localServerId)
                    : undefined;
            const appearance =
                (osrsClient as any)?.playerDesignAppearance ??
                (idx !== undefined ? playerEcs?.getAppearance?.(idx) : undefined);
            if (appearance) {
                const copy = {
                    gender: appearance.gender,
                    colors: Array.from(appearance.colors ?? []),
                    kits: Array.from(appearance.kits ?? []),
                    equip: Array.from(appearance.equip ?? []),
                };
                if (!keepEquipment) {
                    copy.equip = new Array(Math.max(14, copy.equip.length)).fill(-1);
                }
                (w as any).playerAppearance = copy;
            }
        } catch {}

        invalidateWidgetRender(ctx, w);
    });

    // Model type 8: modelId is a loc id, drawn with that loc's model (see renderModelCanvas).
    handlers.set(Opcodes.CC_SETMODEL_LOC, (ctx, intOp) => {
        const modelId = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        clearModelFlags(w);
        w.modelType = 8;
        w.modelId = modelId;
        invalidateWidgetRender(ctx, w);
    });

    handlers.set(Opcodes.IF_SETMODEL_LOC, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const modelId = ctx.intStack[--ctx.intStackSize];
        if (!w) {
            throw new Error("RuntimeException");
        }
        clearModelFlags(w);
        w.modelType = 8;
        w.modelId = modelId;
        invalidateWidgetRender(ctx, w);
    });

    // === Scroll ===
    // cc_setscrollpos(scrollX, scrollY) - sets both scroll positions on target widget
    // 2 args read as array
    handlers.set(Opcodes.CC_SETSCROLLPOS, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const scrollX = ctx.intStack[ctx.intStackSize];
        const scrollY = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        // Scroll position is user state, not server content: cache scrollbar
        // scripts must still move server-owned views.
        if (w) {
            // scroll clamping uses the widget's current computed width/height.
            ensureWidgetLayout(ctx, w);
            const maxX = Math.max(0, (w.scrollWidth ?? 0) - (w.width ?? 0));
            const maxY = Math.max(0, (w.scrollHeight ?? 0) - (w.height ?? 0));
            w.scrollX = Math.min(Math.max(0, scrollX), maxX);
            w.scrollY = Math.min(Math.max(0, scrollY), maxY);
            // invalidateWidget (render) only; scroll does not change layout dimensions.
            ctx.widgetManager.invalidateScroll(w);
        }
    });

    // if_setscrollpos(scrollX, scrollY, widget) - sets both scroll positions on specified widget
    // uid is popped first, then 2 args are read as array
    handlers.set(Opcodes.IF_SETSCROLLPOS, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const scrollX = ctx.intStack[ctx.intStackSize];
        const scrollY = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        if (w) {
            // scroll clamping uses the widget's current computed width/height.
            ensureWidgetLayout(ctx, w);
            const maxX = Math.max(0, (w.scrollWidth ?? 0) - (w.width ?? 0));
            const maxY = Math.max(0, (w.scrollHeight ?? 0) - (w.height ?? 0));
            w.scrollX = Math.min(Math.max(0, scrollX), maxX);
            w.scrollY = Math.min(Math.max(0, scrollY), maxY);
            ctx.widgetManager.invalidateScroll(w);
        }
    });

    handlers.set(Opcodes.CC_SETSCROLLSIZE, (ctx, intOp) => {
        // 2 args read as array
        ctx.intStackSize -= 2;
        const width = ctx.intStack[ctx.intStackSize];
        const height = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        if (w && ctx.widgetManager.isServerOwnedWidget(w.uid)) return;
        if (w) {
            const sizeChanged = w.scrollWidth !== width || w.scrollHeight !== height;
            if (sizeChanged) {
                w.scrollWidth = width;
                w.scrollHeight = height;
            }
            // revalidateWidgetScroll clamps scroll positions after scroll size changes.
            const prevScrollX = w.scrollX ?? 0;
            const prevScrollY = w.scrollY ?? 0;
            const maxX = Math.max(0, (w.scrollWidth ?? 0) - (w.width ?? 0));
            const maxY = Math.max(0, (w.scrollHeight ?? 0) - (w.height ?? 0));
            w.scrollX = Math.min(Math.max(0, prevScrollX), maxX);
            w.scrollY = Math.min(Math.max(0, prevScrollY), maxY);
            if (sizeChanged || w.scrollX !== prevScrollX || w.scrollY !== prevScrollY) {
                ctx.widgetManager.invalidateWidget(w);
            }
        }
    });

    handlers.set(Opcodes.IF_SETSCROLLSIZE, (ctx) => {
        // uid is popped first, then 2 args are read as array
        // Stack (bottom to top): [width, height, uid]
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const width = ctx.intStack[ctx.intStackSize];
        const height = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        if (w && ctx.widgetManager.isServerOwnedWidget(uid)) return;
        if (w) {
            const sizeChanged = w.scrollWidth !== width || w.scrollHeight !== height;
            if (sizeChanged) {
                w.scrollWidth = width;
                w.scrollHeight = height;
            }
            // revalidateWidgetScroll clamps scroll positions after scroll size changes.
            const prevScrollX = w.scrollX ?? 0;
            const prevScrollY = w.scrollY ?? 0;
            const maxX = Math.max(0, (w.scrollWidth ?? 0) - (w.width ?? 0));
            const maxY = Math.max(0, (w.scrollHeight ?? 0) - (w.height ?? 0));
            w.scrollX = Math.min(Math.max(0, prevScrollX), maxX);
            w.scrollY = Math.min(Math.max(0, prevScrollY), maxY);
            if (sizeChanged || w.scrollX !== prevScrollX || w.scrollY !== prevScrollY) {
                ctx.widgetManager.invalidateWidget(w);
            }
        }
    });

    handlers.set(Opcodes.CC_GETSCROLLX, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.scrollX ?? 0);
    });

    handlers.set(Opcodes.IF_GETSCROLLX, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.scrollX ?? 0);
    });

    handlers.set(Opcodes.CC_GETSCROLLY, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.scrollY ?? 0);
    });

    handlers.set(Opcodes.IF_GETSCROLLY, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.scrollY ?? 0);
    });

    handlers.set(Opcodes.CC_GETSCROLLWIDTH, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.scrollWidth ?? 0);
    });

    handlers.set(Opcodes.IF_GETSCROLLWIDTH, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.scrollWidth ?? 0);
    });

    handlers.set(Opcodes.CC_GETSCROLLHEIGHT, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushInt(w?.scrollHeight ?? 0);
    });

    handlers.set(Opcodes.IF_GETSCROLLHEIGHT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushInt(w?.scrollHeight ?? 0);
    });

    // === Click-through ===
    handlers.set(Opcodes.CC_SETNOCLICKTHROUGH, (ctx, intOp) => {
        const noClickThrough = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) w.noClickThrough = noClickThrough;
    });

    handlers.set(Opcodes.IF_SETNOCLICKTHROUGH, (ctx) => {
        // Pop order: widget first (top), then noClickThrough
        const w = getWidgetFromStack(ctx);
        const noClickThrough = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) w.noClickThrough = noClickThrough;
    });

    handlers.set(Opcodes.CC_SETNOSCROLLTHROUGH, (ctx, intOp) => {
        const noScrollThrough = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) w.noScrollThrough = noScrollThrough;
    });

    handlers.set(Opcodes.IF_SETNOSCROLLTHROUGH, (ctx) => {
        // Pop order: widget first (top), then noScrollThrough
        const w = getWidgetFromStack(ctx);
        const noScrollThrough = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) w.noScrollThrough = noScrollThrough;
    });

    // === Pinch-to-zoom (mobile) ===
    handlers.set(Opcodes.CC_SETPINCH, (ctx, intOp) => {
        const pinchEnabled = ctx.intStack[--ctx.intStackSize] === 1;
        const w = getTargetWidget(ctx, intOp);
        if (w) w.pinchEnabled = pinchEnabled;
    });

    handlers.set(Opcodes.IF_SETPINCH, (ctx) => {
        // Pop order: widget first (top), then pinchEnabled
        const w = getWidgetFromStack(ctx);
        const pinchEnabled = ctx.intStack[--ctx.intStackSize] === 1;
        if (w) w.pinchEnabled = pinchEnabled;
    });

    // === Object/Item ===
    handlers.set(Opcodes.CC_SETOBJECT, (ctx, intOp) => {
        // 2 args read as array
        ctx.intStackSize -= 2;
        const itemId = ctx.intStack[ctx.intStackSize];
        const amount = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        applySetObjectWidget(ctx, w, itemId, amount, 2);
    });

    handlers.set(Opcodes.IF_SETOBJECT, (ctx) => {
        // uid is popped first, then 2 args read as array
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const itemId = ctx.intStack[ctx.intStackSize];
        const amount = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        applySetObjectWidget(ctx, w, itemId, amount, 2);
    });

    handlers.set(Opcodes.CC_SETOBJECT_NONUM, (ctx, intOp) => {
        // 2 args read as array
        ctx.intStackSize -= 2;
        const itemId = ctx.intStack[ctx.intStackSize];
        const amount = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        applySetObjectWidget(ctx, w, itemId, amount, 0);
    });

    handlers.set(Opcodes.IF_SETOBJECT_NONUM, (ctx) => {
        // uid is popped first, then 2 args read as array
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const itemId = ctx.intStack[ctx.intStackSize];
        const amount = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        applySetObjectWidget(ctx, w, itemId, amount, 0);
    });

    handlers.set(Opcodes.CC_SETOBJECT_ALWAYS_NUM, (ctx, intOp) => {
        // 2 args read as array
        ctx.intStackSize -= 2;
        const itemId = ctx.intStack[ctx.intStackSize];
        const amount = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        applySetObjectWidget(ctx, w, itemId, amount, 1);
    });

    handlers.set(Opcodes.IF_SETOBJECT_ALWAYS_NUM, (ctx) => {
        // uid is popped first, then 2 args read as array
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const itemId = ctx.intStack[ctx.intStackSize];
        const amount = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        applySetObjectWidget(ctx, w, itemId, amount, 1);
    });

    handlers.set(Opcodes.CC_GETINVOBJECT, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        ctx.pushInt((w.itemId ?? -1) | 0);
    });

    handlers.set(Opcodes.IF_GETINVOBJECT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (!w) {
            throw new Error("RuntimeException");
        }
        ctx.pushInt((w.itemId ?? -1) | 0);
    });

    handlers.set(Opcodes.CC_GETINVCOUNT, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        const itemId = (w.itemId ?? -1) | 0;
        ctx.pushInt(itemId === -1 ? 0 : (w.itemQuantity ?? 0) | 0);
    });

    handlers.set(Opcodes.IF_GETINVCOUNT, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (!w) {
            throw new Error("RuntimeException");
        }
        const itemId = (w.itemId ?? -1) | 0;
        ctx.pushInt(itemId === -1 ? 0 : (w.itemQuantity ?? 0) | 0);
    });

    // cc_param(paramId): get widget param (returns int or string based on ParamType).
    handlers.set(Opcodes.CC_PARAM, (ctx, intOp) => {
        const paramId = ctx.intStack[--ctx.intStackSize] | 0;
        const w: any = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        const paramType = ctx.paramTypeLoader?.load?.(paramId);
        const isString = paramType?.isString?.() === true;
        const raw = w.params instanceof Map ? w.params.get(paramId) : undefined;
        if (isString) {
            ctx.pushString(typeof raw === "string" ? raw : (paramType?.defaultString ?? ""));
        } else {
            ctx.pushInt(typeof raw === "number" ? raw | 0 : (paramType?.defaultInt ?? 0) | 0);
        }
    });

    // cc_setparam(paramId, value, scriptVarType): set widget param.
    // Pop type, pop typed value, pop paramId.
    handlers.set(Opcodes.CC_SETPARAM, (ctx, intOp) => {
        const scriptVarTypeId = ctx.popInt() | 0;
        const value = popValueByScriptVarType(ctx, scriptVarTypeId);
        const paramId = ctx.popInt() | 0;
        const w: any = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        if (!(w.params instanceof Map)) w.params = new Map();
        w.params.set(paramId, value);
    });

    // === Operations/Actions ===
    // Ops 1-32, as the client's op transmit mask (IF_SETEVENTS_V2) has a bit for each.
    // The bank's ~bankmain_drawitem sets op 11 "Examine" on every item.
    handlers.set(Opcodes.CC_SETOP, (ctx, intOp) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        const index = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            if (!w.actions) w.actions = [];
            if (index >= 1 && index <= MAX_WIDGET_OPS) {
                w.actions[index - 1] = text;
                markWidgetInteractionDirty(w);
            }
        }
    });

    handlers.set(Opcodes.IF_SETOP, (ctx) => {
        // Pop order: widget first (top of intStack), then index, then text (from stringStack)
        const w = getWidgetFromStack(ctx);
        const index = ctx.intStack[--ctx.intStackSize];
        const text = ctx.stringStack[--ctx.stringStackSize];
        if (w) {
            if (!w.actions) w.actions = [];
            if (index >= 1 && index <= MAX_WIDGET_OPS) {
                w.actions[index - 1] = text;
                markWidgetInteractionDirty(w);
            }
        }
    });

    handlers.set(Opcodes.CC_CLEAROPS, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.actions = [];
            w.submenuActions = null;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.IF_CLEAROPS, (ctx) => {
        const w = getWidgetFromStack(ctx);
        if (w) {
            w.actions = [];
            w.submenuActions = null;
            markWidgetInteractionDirty(w);
        }
    });

    // === Force left-click (1308, 2308) ===
    // When set, left-click executes the op directly even when the menu would normally open.
    handlers.set(Opcodes.CC_SETOPFORCELEFTCLICK, (ctx, intOp) => {
        const value = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.forceLeftClick = value === 1;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.IF_SETOPFORCELEFTCLICK, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const value = ctx.intStack[--ctx.intStackSize];
        if (w) {
            w.forceLeftClick = value === 1;
            markWidgetInteractionDirty(w);
        }
    });

    // === 1309/2309: pops 1 int, no-op (stubbed in the client) ===
    handlers.set(Opcodes.CC_OP1309, (ctx) => {
        ctx.intStackSize--;
    });

    handlers.set(Opcodes.IF_OP2309, (ctx) => {
        getWidgetFromStack(ctx);
        ctx.intStackSize--;
    });

    // === Submenu ops (1310-1311, 2310-2311) ===
    // submenuActions[opIndex-1][subIndex-1] holds nested "Choose Option" submenu entries.
    handlers.set(Opcodes.CC_CLEAROPSUBMENU, (ctx, intOp) => {
        const actionIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && actionIndex >= 0 && actionIndex <= 9 && w.submenuActions) {
            w.submenuActions[actionIndex] = null;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.IF_CLEAROPSUBMENU, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const actionIndex = ctx.intStack[--ctx.intStackSize] - 1;
        if (w && actionIndex >= 0 && actionIndex <= 9 && w.submenuActions) {
            w.submenuActions[actionIndex] = null;
            markWidgetInteractionDirty(w);
        }
    });

    const setOpSubmenu = (w: any, opIndex: number, subIndex: number, text: string): void => {
        if (!w.submenuActions || w.submenuActions.length <= opIndex) {
            const grown: ((string | null)[] | null)[] = new Array(opIndex + 1).fill(null);
            if (w.submenuActions) {
                for (let i = 0; i < w.submenuActions.length; i++) grown[i] = w.submenuActions[i];
            }
            w.submenuActions = grown;
        }
        if (!w.submenuActions[opIndex] || w.submenuActions[opIndex]!.length <= subIndex) {
            const grown: (string | null)[] = new Array(subIndex + 1).fill(null);
            const existing = w.submenuActions[opIndex];
            if (existing) {
                for (let i = 0; i < existing.length; i++) grown[i] = existing[i];
            }
            w.submenuActions[opIndex] = grown;
        }
        w.submenuActions[opIndex]![subIndex] = text;
        markWidgetInteractionDirty(w);
    };

    handlers.set(Opcodes.CC_SETOPSUBMENU, (ctx, intOp) => {
        const subIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const opIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const text = ctx.stringStack[--ctx.stringStackSize];
        if (opIndex < 0 || opIndex > 9 || subIndex < 0) {
            throw new Error("RuntimeException");
        }
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            setOpSubmenu(w, opIndex, subIndex, text);
        }
    });

    handlers.set(Opcodes.IF_SETOPSUBMENU, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const subIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const opIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const text = ctx.stringStack[--ctx.stringStackSize];
        if (opIndex < 0 || opIndex > 9 || subIndex < 0) {
            throw new Error("RuntimeException");
        }
        if (w) {
            setOpSubmenu(w, opIndex, subIndex, text);
        }
    });

    // === Target priority (1312, 2312) ===
    // Ops with 0-based index > targetPriority use the low-priority widget opcode (1007),
    // which makes left-click open the menu instead of executing the op.
    const applyTargetPriority = (w: any, value: number): void => {
        if (value === -1) {
            w.targetPriority = 4;
        } else if (value >= 1 && value <= 32) {
            w.targetPriority = value - 1;
        }
    };

    handlers.set(Opcodes.CC_SETTARGETPRIORITY, (ctx, intOp) => {
        const value = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            applyTargetPriority(w, value);
        }
    });

    handlers.set(Opcodes.IF_SETTARGETPRIORITY, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const value = ctx.intStack[--ctx.intStackSize];
        if (w) {
            applyTargetPriority(w, value);
        }
    });

    handlers.set(Opcodes.CC_GETOP, (ctx, intOp) => {
        const opIndex = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        const op = w?.actions?.[opIndex - 1] ?? "";
        ctx.pushString(op);
    });

    handlers.set(Opcodes.IF_GETOP, (ctx) => {
        // Pop order: widget first (top), then opIndex
        const w = getWidgetFromStack(ctx);
        const opIndex = ctx.intStack[--ctx.intStackSize];
        const op = w?.actions?.[opIndex - 1] ?? "";
        ctx.pushString(op);
    });

    handlers.set(Opcodes.CC_SETOPBASE, (ctx, intOp) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.opBase = text;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.IF_SETOPBASE, (ctx) => {
        // Pop order: widget first (top of intStack), then text (from stringStack)
        const w = getWidgetFromStack(ctx);
        const text = ctx.stringStack[--ctx.stringStackSize];
        if (w) {
            w.opBase = text;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.CC_GETOPBASE, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        ctx.pushString(w?.opBase ?? "");
    });

    handlers.set(Opcodes.IF_GETOPBASE, (ctx) => {
        const w = getWidgetFromStack(ctx);
        ctx.pushString(w?.opBase ?? "");
    });

    handlers.set(Opcodes.CC_SETTARGETVERB, (ctx, intOp) => {
        const verb = ctx.stringStack[--ctx.stringStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.targetVerb = verb;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.IF_SETTARGETVERB, (ctx) => {
        // Pop order: widget first (top of intStack), then verb (from stringStack)
        const w = getWidgetFromStack(ctx);
        const verb = ctx.stringStack[--ctx.stringStackSize];
        if (w) {
            w.targetVerb = verb;
            markWidgetInteractionDirty(w);
        }
    });

    handlers.set(Opcodes.CC_GETTARGETMASK, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        const flags = ctx.widgetManager.getWidgetFlags(w as any);
        ctx.pushInt((flags >>> 11) & 0x3f);
    });

    handlers.set(Opcodes.IF_GETTARGETMASK, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const flags = ctx.widgetManager.getWidgetFlags(w as any);
        ctx.pushInt((flags >>> 11) & 0x3f);
    });

    // === Keyboard shortcuts ===
    // Key binding ops
    // hasKeyBindings flag handling
    // CC_SETOPKEY (var3=true): Pop 10 ints as array (5 key pairs), then opIndex
    handlers.set(Opcodes.CC_SETOPKEY, (ctx, intOp) => {
        ctx.intStackSize -= 10;
        // Read key pairs (up to 5 pairs, terminated by negative value)
        const keyChars: number[] = [];
        const keyCodes: number[] = [];
        for (let i = 0; i < 10 && ctx.intStack[ctx.intStackSize + i] >= 0; i += 2) {
            keyChars.push(ctx.intStack[ctx.intStackSize + i]);
            keyCodes.push(ctx.intStack[ctx.intStackSize + i + 1]);
        }
        const opIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && opIndex >= 0 && opIndex <= 9) {
            if (!w.opKeys) w.opKeys = [];
            // Store all key pairs for this op
            if (keyChars.length > 0) {
                w.opKeys[opIndex] = {
                    keyChars,
                    keyCodes,
                    opIndex: opIndex + 1,
                };
                // Set hasKeyBindings flag
                w.hasKeyBindings = true;
            } else {
                w.opKeys[opIndex] = null;
                // Check if any key bindings remain
                w.hasKeyBindings = w.opKeys.some((k) => k !== null && k !== undefined);
            }
            ctx.widgetManager.updateShortcutWidget(w);
        }
    });

    // IF_SETOPKEY (var3=false): Pop uid first, then 2 ints (1 key pair), then opIndex
    handlers.set(Opcodes.IF_SETOPKEY, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const keyChar = ctx.intStack[ctx.intStackSize];
        const keyCode = ctx.intStack[ctx.intStackSize + 1];
        const opIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const w = getWidget(ctx, uid);
        if (w && opIndex >= 0 && opIndex <= 9) {
            if (!w.opKeys) w.opKeys = [];
            if (keyChar >= 0) {
                w.opKeys[opIndex] = {
                    keyChars: [keyChar],
                    keyCodes: [keyCode],
                    opIndex: opIndex + 1,
                };
                w.hasKeyBindings = true;
            } else {
                w.opKeys[opIndex] = null;
                w.hasKeyBindings = w.opKeys.some((k) => k !== null && k !== undefined);
            }
            ctx.widgetManager.updateShortcutWidget(w);
        }
    });

    // CC_SETOPTKEY: 2 args as array [keyChar, keyCode], opIndex = 10 (target-selection slot)
    handlers.set(Opcodes.CC_SETOPTKEY, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const keyChar = ctx.intStack[ctx.intStackSize];
        const keyCode = ctx.intStack[ctx.intStackSize + 1];
        const opIndex = 10; // Target-selection slot, after operations 1-10
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            if (!w.opKeys) w.opKeys = [];
            if (keyChar >= 0) {
                w.opKeys[opIndex] = {
                    keyChars: [keyChar],
                    keyCodes: [keyCode],
                    opIndex,
                };
                w.hasKeyBindings = true;
            } else {
                w.opKeys[opIndex] = null;
                w.hasKeyBindings = w.opKeys.some((k) => k !== null && k !== undefined);
            }
            ctx.widgetManager.updateShortcutWidget(w);
        }
    });

    handlers.set(Opcodes.IF_SETOPTKEY, (ctx) => {
        // Reference: uid is popped first, then 2 args as array
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const keyChar = ctx.intStack[ctx.intStackSize];
        const keyCode = ctx.intStack[ctx.intStackSize + 1];
        const opIndex = 10; // Target-selection slot, after operations 1-10
        const w = getWidget(ctx, uid);
        if (w) {
            if (!w.opKeys) w.opKeys = [];
            if (keyChar >= 0) {
                w.opKeys[opIndex] = {
                    keyChars: [keyChar],
                    keyCodes: [keyCode],
                    opIndex,
                };
                w.hasKeyBindings = true;
            } else {
                w.opKeys[opIndex] = null;
                w.hasKeyBindings = w.opKeys.some((k) => k !== null && k !== undefined);
            }
            ctx.widgetManager.updateShortcutWidget(w);
        }
    });

    handlers.set(Opcodes.CC_SETOPKEYRATE, (ctx, intOp) => {
        // 3 args read as array
        ctx.intStackSize -= 3;
        const opIndex = ctx.intStack[ctx.intStackSize] - 1;
        const keyRate = ctx.intStack[ctx.intStackSize + 1];
        const tickRate = ctx.intStack[ctx.intStackSize + 2];
        const w = getTargetWidget(ctx, intOp);
        if (w && opIndex >= 0 && opIndex <= 9) {
            if (!w.opKeyRates) w.opKeyRates = [];
            w.opKeyRates[opIndex] = {
                rate: keyRate,
                delay: tickRate,
                opIndex: opIndex + 1,
            };
        }
    });

    handlers.set(Opcodes.IF_SETOPKEYRATE, (ctx) => {
        // Reference: uid is popped first, then 3 args read as array
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 3;
        const opIndex = ctx.intStack[ctx.intStackSize] - 1;
        const keyRate = ctx.intStack[ctx.intStackSize + 1];
        const tickRate = ctx.intStack[ctx.intStackSize + 2];
        const w = getWidget(ctx, uid);
        if (w && opIndex >= 0 && opIndex <= 9) {
            if (!w.opKeyRates) w.opKeyRates = [];
            w.opKeyRates[opIndex] = {
                rate: keyRate,
                delay: tickRate,
                opIndex: opIndex + 1,
            };
        }
    });

    // CC_SETOPTKEYRATE pops 2 ints sequentially
    // var5 = 10 (hardcoded target-selection slot)
    // var6 = pop keyRate, var7 = pop tickRate
    handlers.set(Opcodes.CC_SETOPTKEYRATE, (ctx, intOp) => {
        const opIndex = 10; // Target-selection slot
        const keyRate = ctx.intStack[--ctx.intStackSize];
        const tickRate = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            if (!w.opKeyRates) w.opKeyRates = [];
            w.opKeyRates[opIndex] = { rate: keyRate, delay: tickRate, opIndex };
        }
    });

    handlers.set(Opcodes.IF_SETOPTKEYRATE, (ctx) => {
        // Reference: uid first, then 2 sequential pops like CC variant
        const uid = ctx.intStack[--ctx.intStackSize];
        const opIndex = 10; // Target-selection slot
        const keyRate = ctx.intStack[--ctx.intStackSize];
        const tickRate = ctx.intStack[--ctx.intStackSize];
        const w = getWidget(ctx, uid);
        if (w) {
            if (!w.opKeyRates) w.opKeyRates = [];
            w.opKeyRates[opIndex] = { rate: keyRate, delay: tickRate, opIndex };
        }
    });

    // CC_SETOPKEYIGNOREHELD pops only 1 arg (opIndex)
    // Suppress the current hold until a release resets the per-slot deadline.
    handlers.set(Opcodes.CC_SETOPKEYIGNOREHELD, (ctx, intOp) => {
        const opIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const w = getTargetWidget(ctx, intOp);
        if (w && opIndex >= 0 && opIndex <= 9) {
            if (!w.keyTimers) w.keyTimers = new Array(11).fill(0);
            w.keyTimers[opIndex] = 0x7fffffff;
        }
    });

    handlers.set(Opcodes.IF_SETOPKEYIGNOREHELD, (ctx) => {
        // Reference: uid first, then 1 arg (opIndex)
        const uid = ctx.intStack[--ctx.intStackSize];
        const opIndex = ctx.intStack[--ctx.intStackSize] - 1;
        const w = getWidget(ctx, uid);
        if (w && opIndex >= 0 && opIndex <= 9) {
            if (!w.keyTimers) w.keyTimers = new Array(11).fill(0);
            w.keyTimers[opIndex] = 0x7fffffff;
        }
    });

    // CC_SETOPTKEYIGNOREHELD takes NO args
    // opIndex is hardcoded to 10 (target-selection slot)
    handlers.set(Opcodes.CC_SETOPTKEYIGNOREHELD, (ctx, intOp) => {
        const opIndex = 10; // Target-selection slot
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            if (!w.keyTimers) w.keyTimers = new Array(11).fill(0);
            w.keyTimers[opIndex] = 0x7fffffff;
        }
    });

    handlers.set(Opcodes.IF_SETOPTKEYIGNOREHELD, (ctx) => {
        // Reference: only uid, opIndex is hardcoded to 10
        const uid = ctx.intStack[--ctx.intStackSize];
        const opIndex = 10; // Target-selection slot
        const w = getWidget(ctx, uid);
        if (w) {
            if (!w.keyTimers) w.keyTimers = new Array(11).fill(0);
            w.keyTimers[opIndex] = 0x7fffffff;
        }
    });

    // === Drag ===
    // cc_setdraggable(parentComponent, childIndex) - sets widget as draggable with coordinate space
    // parentComponent = parent container widget UID
    // childIndex = index of child within parent to use as drag render area (e.g., 0 = track in scrollbar)
    // 2 args read as array [parentUid, childIndex]
    handlers.set(Opcodes.CC_SETDRAGGABLE, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const parentUid = ctx.intStack[ctx.intStackSize];
        const childIndex = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.isDraggable = true;
            const dragRenderArea = resolveDragRenderArea(ctx.widgetManager?.getWidgetByUid(parentUid), childIndex);
            if (dragRenderArea) w.dragRenderArea = dragRenderArea;
        }
    });

    // if_setdraggable(parentComponent, childIndex, widget) - IF variant
    // uid first, then 2 args as array [parentUid, childIndex]
    handlers.set(Opcodes.IF_SETDRAGGABLE, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const parentUid = ctx.intStack[ctx.intStackSize];
        const childIndex = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        if (w) {
            w.isDraggable = true;
            const dragRenderArea = resolveDragRenderArea(getWidget(ctx, parentUid), childIndex);
            if (dragRenderArea) w.dragRenderArea = dragRenderArea;
        }
    });

    // cc_setdraggablebehavior(behavior) - controls how widget is rendered during drag
    // CC_SETSCROLLPOS
    // In OSRS, this sets widget.isScrollBar = (behavior == 1)
    // isScrollBar controls whether the widget gets transparency when clicked/dragged
    // (scrollbar widgets don't get dimmed, regular dragged items do)
    handlers.set(Opcodes.CC_SETDRAGGABLEBEHAVIOR, (ctx, intOp) => {
        const behavior = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            w.dragRenderBehaviour = behavior;
            w.isScrollBar = behavior === 1;
        }
    });

    handlers.set(Opcodes.IF_SETDRAGGABLEBEHAVIOR, (ctx) => {
        // Pop order: widget first (top), then behavior
        const w = getWidgetFromStack(ctx);
        const behavior = ctx.intStack[--ctx.intStackSize];
        if (w) {
            w.dragRenderBehaviour = behavior;
            w.isScrollBar = behavior === 1;
        }
    });

    handlers.set(Opcodes.CC_SETDRAGDEADZONE, (ctx, intOp) => {
        const zone = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            // OSRS: sets Widget.dragZoneSize (used by drag initiation).
            // Keep legacy aliases in sync.
            (w as any).dragZoneSize = zone;
            w.dragDeadZone = zone;
        }
    });

    handlers.set(Opcodes.IF_SETDRAGDEADZONE, (ctx) => {
        // Pop order: widget first (top), then zone
        const w = getWidgetFromStack(ctx);
        const zone = ctx.intStack[--ctx.intStackSize];
        if (w) {
            (w as any).dragZoneSize = zone;
            w.dragDeadZone = zone;
        }
    });

    handlers.set(Opcodes.CC_SETDRAGDEADTIME, (ctx, intOp) => {
        const time = ctx.intStack[--ctx.intStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            // OSRS: sets Widget.dragThreshold (used by drag initiation).
            // Keep legacy aliases in sync.
            (w as any).dragThreshold = time;
            w.dragDeadTime = time;
        }
    });

    handlers.set(Opcodes.IF_SETDRAGDEADTIME, (ctx) => {
        // Pop order: widget first (top), then time
        const w = getWidgetFromStack(ctx);
        const time = ctx.intStack[--ctx.intStackSize];
        if (w) {
            (w as any).dragThreshold = time;
            w.dragDeadTime = time;
        }
    });

    // cc_dragpickup(xOffset, yOffset) - programmatically start drag on active/dot widget
    // xOffset, yOffset = offset from widget origin where the "grab point" is
    // OSRS scrollbar_vertical_jump calls cc_dragpickup(0, height/2) to grab dragger at its center
    handlers.set(Opcodes.CC_DRAGPICKUP, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const xOffset = ctx.intStack[ctx.intStackSize];
        const yOffset = ctx.intStack[ctx.intStackSize + 1];
        const w = getTargetWidget(ctx, intOp);
        if (w) {
            (w as any)._dragPickupOffsetX = xOffset;
            (w as any)._dragPickupOffsetY = yOffset;
            ctx.setDragSource(w);
        }
    });

    // if_dragpickup(xOffset, yOffset, widget) - IF variant
    handlers.set(Opcodes.IF_DRAGPICKUP, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        ctx.intStackSize -= 2;
        const xOffset = ctx.intStack[ctx.intStackSize];
        const yOffset = ctx.intStack[ctx.intStackSize + 1];
        const w = getWidget(ctx, uid);
        if (w) {
            (w as any)._dragPickupOffsetX = xOffset;
            (w as any)._dragPickupOffsetY = yOffset;
            ctx.setDragSource(w);
        }
    });

    // === Misc widget ops ===
    handlers.set(Opcodes.CC_CALLONRESIZE, (ctx, intOp) => {
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        ctx.queueResize(w);
    });

    handlers.set(Opcodes.IF_CALLONRESIZE, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        const w = getWidget(ctx, uid);
        if (!w) {
            throw new Error("RuntimeException");
        }
        ctx.queueResize(w);
    });

    handlers.set(Opcodes.CC_TRIGGEROP, (ctx, intOp) => {
        const opIndex = ctx.intStack[--ctx.intStackSize];
        if (opIndex < 1 || opIndex > 10) {
            throw new Error("RuntimeException");
        }
        const w = getTargetWidget(ctx, intOp);
        if (!w) {
            throw new Error("RuntimeException");
        }
        ctx.queueTriggerOp(w, opIndex);
    });

    // if_triggerop(component, slot, op): clicks op `op` of the component, or of its child at
    // `slot` when slot is not -1 (the report form's submit clicks its own Close this way).
    handlers.set(Opcodes.IF_TRIGGEROP, (ctx) => {
        ctx.intStackSize -= 3;
        const uid = ctx.intStack[ctx.intStackSize];
        const slot = ctx.intStack[ctx.intStackSize + 1];
        const opIndex = ctx.intStack[ctx.intStackSize + 2];
        if (opIndex < 1 || opIndex > 10) {
            throw new Error("RuntimeException");
        }
        const parent = getWidget(ctx, uid);
        const w =
            slot === -1 || !parent
                ? parent
                : (parent.children?.[slot] ?? findNestedDynamicChild(parent, slot));
        if (!w) {
            throw new Error("RuntimeException");
        }
        ctx.queueTriggerOp(w, opIndex);
    });

    handlers.set(Opcodes.IF_TRIGGEROPLOCAL, (ctx) => {
        ctx.forwardIfTriggerOpLocal();
    });

    handlers.set(Opcodes.CC_RESUME_PAUSEBUTTON, (ctx, intOp) => {
        // Resume paused button - signals that a dialog continue button was clicked.
        // Uses the widget's id (parent UID), not its uid. Like the other cc_ ops, the operand
        // picks the widget: 1 is the one found with cc_find 1 (the ToA party panel's applicant
        // and invocation buttons resume their pausebuttons child that way).
        const w = getTargetWidget(ctx, intOp);
        if (w && ctx.sendResumePauseButton) {
            const widgetUid =
                (typeof (w as any).id === "number" ? (w as any).id : (w.uid ?? 0)) | 0;
            // Child index: dynamic children use runtime childIndex; static widgets use -1/default.
            const childIndex = (typeof w.childIndex === "number" ? w.childIndex : -1) | 0;
            ctx.sendResumePauseButton(widgetUid, childIndex);
        }
    });

    handlers.set(Opcodes.IF_RESUME_PAUSEBUTTON, (ctx) => {
        // Resume paused button for a specific widget UID from the stack.
        // Pops widget UID and sends RESUME_PAUSEBUTTON packet.
        const uid = ctx.intStack[--ctx.intStackSize];
        if (ctx.sendResumePauseButton) {
            ctx.sendResumePauseButton(uid, -1);
        }
    });

    // if_setclickmask (2122): the component form of 1122. It sets the alternate sprite, which
    // the minimap uses as its click mask; it is not an event-flags mask.
    handlers.set(Opcodes.IF_SETCLICKMASK, (ctx) => {
        const w = getWidgetFromStack(ctx);
        const id = ctx.intStack[--ctx.intStackSize];
        if (w && w.spriteId2 !== id) {
            w.spriteId2 = id;
            invalidateWidgetRender(ctx, w);
        }
    });

    handlers.set(Opcodes.IF_HASSUB, (ctx) => {
        const uid = ctx.intStack[--ctx.intStackSize];
        const subInfo = ctx.widgetManager.getSubInterface(uid);
        ctx.pushInt(subInfo !== undefined ? 1 : 0);
    });

    // if_param(paramId, widgetUid, childIndex): read widget/child param.
    // Default value comes from ParamType, not script stack.
    handlers.set(Opcodes.IF_PARAM, (ctx) => {
        if (ctx.intStackSize < 3) {
            throw new Error("RuntimeException");
        }
        ctx.intStackSize -= 3;
        const paramId = ctx.intStack[ctx.intStackSize] | 0;
        const widgetUid = ctx.intStack[ctx.intStackSize + 1] | 0;
        const childIndex = ctx.intStack[ctx.intStackSize + 2] | 0;

        const target: any = getWidgetByUidAndChild(ctx, widgetUid, childIndex);
        if (!target) {
            throw new Error("RuntimeException");
        }

        const paramType = ctx.paramTypeLoader?.load?.(paramId);
        const isString = paramType?.isString?.() === true;
        const raw = target.params instanceof Map ? target.params.get(paramId) : undefined;
        if (isString) {
            ctx.pushString(typeof raw === "string" ? raw : (paramType?.defaultString ?? ""));
        } else {
            ctx.pushInt(typeof raw === "number" ? raw | 0 : (paramType?.defaultInt ?? 0) | 0);
        }
    });

    // if_setparam(paramId, value, widgetUid, childIndex, scriptVarType): set widget/child param.
    // Pop value by script-var-type id.
    handlers.set(Opcodes.IF_SETPARAM, (ctx) => {
        if (ctx.intStackSize < 4) {
            throw new Error("RuntimeException");
        }
        ctx.intStackSize -= 3;
        const widgetUid = ctx.intStack[ctx.intStackSize] | 0;
        const childIndex = ctx.intStack[ctx.intStackSize + 1] | 0;
        const scriptVarTypeId = ctx.intStack[ctx.intStackSize + 2] | 0;
        const value = popValueByScriptVarType(ctx, scriptVarTypeId);
        const paramId = ctx.popInt() | 0;

        const target: any = getWidgetByUidAndChild(ctx, widgetUid, childIndex);
        if (!target) {
            throw new Error("RuntimeException");
        }
        if (!(target.params instanceof Map)) target.params = new Map();
        target.params.set(paramId, value);
    });

    handlers.set(Opcodes.IF_GETTOP, (ctx) => {
        // IF_GETTOP always returns rootInterface
        ctx.pushInt(ctx.widgetManager.rootInterface);
    });

    // === Input Field Opcodes (type 16 = inputfield) ===
    // cc_input_set*: properties of input fields (hiscores, search boxes). Stored on the
    // component; this client doesn't draw or edit input fields yet. Order and names from
    // zwyz/osrs-cache (1133-1146).
    const INPUT_INT_PROPERTIES: Array<[Opcodes, string]> = [
        [Opcodes.CC_INPUT_SETSELECTCOLOUR, "inputSelectColour"],
        [Opcodes.CC_INPUT_SETSELECTBGCOLOUR, "inputSelectBgColour"],
        [Opcodes.CC_INPUT_SETPLACEHOLDERTEXTCOLOUR, "inputPlaceholderTextColour"],
        [Opcodes.CC_INPUT_SETLINEWRAPPINGWIDTH, "inputLineWrappingWidth"],
        [Opcodes.CC_INPUT_SETLINECOUNTLIMIT, "inputLineCountLimit"],
        [Opcodes.CC_INPUT_SETLINEWIDTHLIMIT, "inputLineWidthLimit"],
        [Opcodes.CC_INPUT_SETFOCUS, "inputFocus"],
        [Opcodes.CC_INPUT_SETFOCUSABLE, "inputFocusable"],
        [Opcodes.CC_INPUT_SETCARET, "inputCaret"],
        [Opcodes.CC_INPUT_SETWRAPMODE, "inputWrapMode"],
        [Opcodes.CC_INPUT_SETSUBMITMODE, "inputSubmitMode"],
        [Opcodes.CC_INPUT_SETACCEPTMODE, "inputAcceptMode"],
    ];
    for (const [opcode, property] of INPUT_INT_PROPERTIES) {
        handlers.set(opcode, (ctx, intOp) => {
            const value = ctx.intStack[--ctx.intStackSize];
            const w = getTargetWidget(ctx, intOp);
            if (w) (w as any)[property] = value;
        });
    }

    handlers.set(Opcodes.CC_INPUT_SETPLACEHOLDERTEXT, (ctx, intOp) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        const w = getTargetWidget(ctx, intOp);
        if (w) (w as any).inputPlaceholderText = text;
    });

    handlers.set(Opcodes.CC_INPUT_SETSELECTION, (ctx, intOp) => {
        ctx.intStackSize -= 2;
        const w = getTargetWidget(ctx, intOp);
        if (w) (w as any).inputSelection = [ctx.intStack[ctx.intStackSize], ctx.intStack[ctx.intStackSize + 1]];
    });

}
