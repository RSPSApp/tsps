import { Point, type PointLike } from "@runelite/api/Point";
import type { Widget } from "@runelite/api/widgets/Widget";
import { WidgetModelType } from "@runelite/api/widgets/WidgetModelType";
import { WidgetType } from "@runelite/api/widgets/WidgetType";
import { Rectangle } from "@runelite/awt/Shapes";
import { createChild, deleteAllChildren, deleteChild, revalidate, setAction, setHidden, setListener } from "../../widgets/custom/dynamicWidgets";
import { clearModelFlags } from "../../widgets/modelFlags";
import { markWidgetInteractionDirty } from "../../widgets/WidgetInteraction";
import type { WidgetManager } from "../../widgets/WidgetManager";
import type { WidgetEventType, WidgetNode } from "../../widgets/WidgetNode";
import { fromVmListener, toVmListener } from "./ScriptEventImpl";

/** The widget manager surface the wrapper reads (a test may stub it). Building widgets takes a whole one. */
export type WidgetSource = Pick<WidgetManager, "getWidgetByUid"> &
    Partial<
        Pick<
            WidgetManager,
            | "getDynamicChildrenByParent"
            | "getStaticChildrenByParentUid"
            | "isEffectivelyHidden"
            | "isLoadedForLookup"
            | "findComponentChild"
            | "getInterfaceParentContainerUid"
            | "getSubInterface"
            | "getAllGroupRoots"
            | "rootInterface"
        >
    >;

const NBSP = "\u00a0";
/** A script's `cc_settargetpriority` default: every op up to the fifth comes before the target verb. */
const DEFAULT_TARGET_PRIORITY = 4;

/** The worn-equipment and makeover previews, which scripts set. RuneLite has no name for it. */
const PLAYER_COMPOSITION = 7;

const isDynamic = (node: WidgetNode): boolean => ((node.childIndex ?? -1) | 0) >= 0;

/** The script-created child in a component's slot, whichever of its layers it is in. */
export function childNode(manager: WidgetSource, node: WidgetNode, index: number): WidgetNode | null {
    const child = node.children?.[index];
    if (child && isDynamic(child)) return child;
    return manager.findComponentChild?.(node, index) ?? null;
}

const wrappers = new WeakMap<WidgetNode, WidgetImpl>();

/** The one wrapper of a node, so that plugins can compare widgets and key maps by them. */
export function wrapWidget(manager: WidgetSource, node: WidgetNode): WidgetImpl {
    let wrapper = wrappers.get(node);
    if (wrapper?.manager !== manager) wrappers.set(node, (wrapper = new WidgetImpl(manager, node)));
    return wrapper!;
}

/** RuneLite's Widget over one of our WidgetNodes. Everything reads and writes the node itself. */
export class WidgetImpl implements Widget {
    constructor(
        readonly manager: WidgetSource,
        readonly node: WidgetNode,
    ) {}

    /** A plugin changed its size, which the size it was last drawn at doesn't show. */
    private resized = false;

    private get widgets(): WidgetManager {
        return this.manager as WidgetManager;
    }

    private wrap(nodes: readonly (WidgetNode | null | undefined)[] | undefined): Widget[] {
        return (nodes ?? []).filter((node): node is WidgetNode => !!node).map((node) => wrapWidget(this.manager, node));
    }

    /** Changes how the widget looks, and draws it again if that is a change. */
    private look(values: Partial<WidgetNode>): this {
        const node = this.node as unknown as Record<string, unknown>;
        let changed = false;
        for (const [key, value] of Object.entries(values)) {
            if (node[key] === value) continue;
            node[key] = value;
            changed = true;
        }
        if (changed) this.widgets.invalidateWidgetRender(this.node);
        return this;
    }

    /** Changes what the widget does with the mouse, or its menu. */
    private input(values: Partial<WidgetNode>): this {
        Object.assign(this.node, values);
        markWidgetInteractionDirty(this.node);
        return this;
    }

    /** Changes what the layout works from: `revalidate` applies it. */
    private layout(values: Partial<WidgetNode>): this {
        Object.assign(this.node, values);
        return this;
    }

    private listen(type: WidgetEventType, args: unknown[]): void {
        // One array argument is Java's Object[]: a listener read from a widget, or a cast null.
        const given = args.length === 1 && (args[0] == null || Array.isArray(args[0])) ? (args[0] as unknown[] | null) : args;
        setListener(this.widgets, this.node, type, given?.length ? toVmListener(this.manager, given) : null);
    }

    /** The component whose child array this widget's index counts in: itself, unless a script made it. */
    private component(): WidgetNode | null {
        return isDynamic(this.node) ? (this.manager.getWidgetByUid(this.getId()) ?? null) : this.node;
    }

    getId(): number {
        const { id, parentUid, uid } = this.node;
        return (isDynamic(this.node) ? (id ?? parentUid) : uid) | 0;
    }

    getIndex(): number {
        return (this.node.childIndex ?? -1) | 0;
    }

    getParentId(): number {
        if (isDynamic(this.node)) return this.getId();
        const parentUid = (this.node.parentUid ?? -1) | 0;
        if (parentUid >= 0) return parentUid;
        const group = this.node.uid >>> 16;
        return group === this.manager.rootInterface ? -1 : (this.manager.getInterfaceParentContainerUid?.(group) ?? -1);
    }

    getParent(): Widget | null {
        const id = this.getParentId();
        return id < 0 ? null : getWidget(this.manager, id);
    }

    getChild(index: number): Widget | null {
        if (isDynamic(this.node)) return null;
        const child = childNode(this.manager, this.node, index);
        return child ? wrapWidget(this.manager, child) : null;
    }

    getChildren(): (Widget | null)[] | null {
        // A script-created layer's children are in its component's array, which it has none of itself.
        const slots = isDynamic(this.node) ? null : this.node.children;
        // An old-style (IF1) layer lists its components there.
        if (!slots || (slots.length > 0 && slots.every((child) => child && !isDynamic(child)))) return null;
        const children = new Array<Widget | null>(slots.length).fill(null);
        const visit = (parent: WidgetNode) => {
            for (const child of parent.children ?? []) {
                if (!child || !isDynamic(child)) continue;
                children[child.childIndex!] = wrapWidget(this.manager, child);
                visit(child);
            }
        };
        visit(this.node);
        return Array.from(children, (child) => child ?? null);
    }

    setChildren(children: readonly (Widget | null)[] | null): void {
        if (this.getType() !== WidgetType.LAYER) throw new Error("only a layer can have children");
        if (isDynamic(this.node)) throw new Error("only a component can be given children");
        for (const [index, child] of (children ?? []).entries()) {
            const node = (child as WidgetImpl | null)?.node;
            // The engine finds a child by its slot and its component, so neither can change here.
            if (node && (node.childIndex !== index || (node as { id?: number }).id !== this.node.uid)) throw new Error(`child ${index} is not this widget's child ${index}`);
        }
        const kept = new Set((children ?? []).map((child) => (child as WidgetImpl | null)?.node));
        for (const child of this.getChildren() ?? []) {
            const node = (child as WidgetImpl | null)?.node;
            // Not one that went with the layer it was in.
            if (node && !kept.has(node) && this.manager.getWidgetByUid(node.uid) === node) deleteChild(this.widgets, node);
        }
        if (this.node.children) this.node.children.length = Math.min(this.node.children.length, children?.length ?? 0);
        for (const node of kept) {
            if (!node || this.manager.getWidgetByUid(node.uid) === node) continue;
            const slots = (this.node.children ??= []);
            while (slots.length < node.childIndex!) slots.push(null);
            slots[node.childIndex!] = node;
            this.widgets.registerWidget(node);
        }
        this.widgets.invalidateDynamicChildrenCache(this.node);
        this.revalidate();
    }

    getDynamicChildren(): Widget[] {
        return this.wrap(this.manager.getDynamicChildrenByParent?.(this.node));
    }

    getStaticChildren(): Widget[] {
        return isDynamic(this.node) ? [] : this.wrap(this.manager.getStaticChildrenByParentUid?.(this.node.uid | 0));
    }

    getNestedChildren(): Widget[] {
        const mounted = isDynamic(this.node) ? undefined : this.manager.getSubInterface?.(this.node.uid);
        return mounted ? this.wrap(this.manager.getAllGroupRoots?.(mounted.group)) : [];
    }

    createChild(indexOrType: number, type?: number): Widget {
        if (this.getType() !== WidgetType.LAYER) throw new Error("only a layer can have children");
        const component = this.component();
        if (!component || this.manager.getWidgetByUid(this.node.uid) !== this.node) throw new Error("the widget is no longer loaded");
        const siblings = wrapWidget(this.manager, component).getChildren() ?? [];
        let index = type === undefined ? -1 : indexOrType;
        if (index < 0) {
            index = siblings.length;
            while (index > 0 && !siblings[index - 1]) index--;
        }
        // The slot is the component's, whichever of its layers the child there is in.
        const replaced = (siblings[index] as WidgetImpl | null | undefined)?.node;
        if (replaced) deleteChild(this.widgets, replaced);
        return wrapWidget(this.manager, createChild(this.widgets, this.node, type ?? indexOrType, index));
    }

    deleteAllChildren(): void {
        if (this.getChildren()) deleteAllChildren(this.widgets, this.node);
    }

    isSelfHidden(): boolean {
        return this.node.isHidden === true || this.node.hidden === true;
    }

    isHidden(): boolean {
        if (this.isSelfHidden() || this.manager.isEffectivelyHidden?.(this.node.uid | 0) === true) return true;
        // An interface a script only looked something up in is loaded without being open.
        return this.manager.isLoadedForLookup?.(this.node.uid >>> 16) === true;
    }

    setHidden(hidden: boolean): Widget {
        setHidden(this.widgets, this.node, hidden);
        return this;
    }

    getCanvasLocation(): Point | null {
        const x = this.node._absX, y = this.node._absY;
        return Number.isFinite(x) && Number.isFinite(y) ? new Point(x as number, y as number) : null;
    }

    getBounds(): Rectangle {
        const at = this.getCanvasLocation();
        return new Rectangle(at?.x ?? -1, at?.y ?? -1, this.getWidth(), this.getHeight());
    }

    contains(point: PointLike): boolean {
        return this.getBounds().contains(point.x, point.y);
    }

    /** Canvas pixels per layout unit: its own as last drawn, or before that what it is in has. */
    private scale(axis: "_absScaleX" | "_absScaleY"): number {
        let node: WidgetNode | undefined = this.node;
        for (let depth = 0; node && depth < 64; depth++) {
            const scale = (node as { _absScaleX?: number; _absScaleY?: number })[axis];
            if (scale) return scale;
            node = this.manager.getWidgetByUid(node.parentUid) ?? undefined;
        }
        return 1;
    }

    getWidth(): number {
        const drawn = this.resized ? undefined : this.node._absWidth;
        return drawn ?? Math.round((this.node.width | 0) * this.scale("_absScaleX"));
    }

    getHeight(): number {
        const drawn = this.resized ? undefined : this.node._absHeight;
        return drawn ?? Math.round((this.node.height | 0) * this.scale("_absScaleY"));
    }

    getLayoutWidth(): number {
        return this.node.width | 0;
    }

    getLayoutHeight(): number {
        return this.node.height | 0;
    }

    setForcedPosition(x: number, y: number): void {
        if (x === -1 && y === -1) {
            this.node.overlayPosition = undefined;
            return;
        }
        this.node.overlayPosition = { x, y };
        this.look({ x, y });
    }

    setPos(x: number, y: number, xPositionMode = this.getXPositionMode(), yPositionMode = this.getYPositionMode()): Widget {
        return this.layout({ rawX: x, rawY: y, xPositionMode, yPositionMode });
    }

    setSize(width: number, height: number, widthMode = this.getWidthMode(), heightMode = this.getHeightMode()): Widget {
        return this.layout({ rawWidth: width, rawHeight: height, widthMode, heightMode });
    }

    revalidate(): void {
        this.resized = true;
        revalidate(this.widgets, this.node);
        const layOut = (node: WidgetNode) => {
            this.widgets.ensureLayout(node);
            for (const child of this.widgets.getStaticChildrenByParentUid(node.uid)) layOut(child);
            for (const child of this.widgets.getDynamicChildrenByParent(node)) if (child) layOut(child);
        };
        layOut(this.node);
    }

    revalidateScroll(): void {
        // Layout keeps the scroll inside the scrolled area.
        this.revalidate();
    }

    private scrollTo(scrollX: number, scrollY: number): Widget {
        if (this.node.scrollX === scrollX && this.node.scrollY === scrollY) return this;
        this.node.scrollX = scrollX;
        this.node.scrollY = scrollY;
        this.widgets.invalidateScroll(this.node);
        return this;
    }

    setScrollX(scrollX: number): Widget {
        return this.scrollTo(scrollX, this.node.scrollY);
    }

    setScrollY(scrollY: number): Widget {
        return this.scrollTo(this.node.scrollX, scrollY);
    }

    getText(): string {
        return (this.node.text ?? "").replaceAll(NBSP, " ");
    }

    setText(text: string): Widget {
        // The menu takes some options from the text ("Click here to continue").
        if (this.node.text !== text) markWidgetInteractionDirty(this.node);
        return this.look({ text });
    }

    getName(): string {
        return (this.node.opBase ?? this.node.dataText ?? "").replaceAll(NBSP, " ");
    }

    setName(name: string): Widget {
        return this.input({ opBase: name.replaceAll(" ", NBSP) });
    }

    setAnimationId(animationId: number): Widget {
        if (this.getAnimationId() === animationId) return this;
        return this.look({ sequenceId: animationId, modelFrame: 0, modelFrameCycle: 0 });
    }

    setModelId(modelId: number): Widget {
        return this.setModel(modelId, this.getModelType());
    }

    private setModel(modelId: number, modelType: number): Widget {
        // Another kind of model doesn't keep the look a script saved for the player.
        if (modelType !== this.getModelType()) clearModelFlags(this.node);
        // The engine goes by these for heads, as the script ops set them.
        const isNpcChathead = modelType === WidgetModelType.NPC_CHATHEAD && modelId >= 0;
        return this.look({
            modelId, modelType, isNpcChathead, npcTypeId: isNpcChathead ? modelId : undefined,
            isPlayerChathead: modelType === WidgetModelType.LOCAL_PLAYER_CHATHEAD,
            isPlayerModel: modelType === WidgetModelType.PLAYER || modelType === PLAYER_COMPOSITION,
        } as Partial<WidgetNode>);
    }

    setAction(index: number, action: string | null): void {
        setAction(this.node, index, action);
    }

    clearActions(): void {
        this.input({ actions: [], submenuActions: undefined });
    }

    getActions(): (string | null)[] | null {
        return this.node.actions?.length ? Array.from(this.node.actions, (action) => action ?? null) : null;
    }

    getSubOps(): ((string | null)[] | null)[] | null {
        return this.node.submenuActions ?? null;
    }

    setSubOp(index: number, subIndex: number, text: string): void {
        const subOps = Array.from(this.node.submenuActions ?? [], (ops) => ops ?? null);
        while (subOps.length <= index) subOps.push(null);
        const ops = [...(subOps[index] ?? [])];
        while (ops.length <= subIndex) ops.push(null);
        ops[subIndex] = text;
        subOps[index] = ops;
        this.input({ submenuActions: subOps });
    }

    getDragParent(): Widget | null {
        const area = this.node.dragRenderArea;
        return area ? wrapWidget(this.manager, area) : null;
    }

    setDragParent(dragParent: Widget | null): Widget {
        return this.input({ dragRenderArea: (dragParent as WidgetImpl | null)?.node, isDraggable: dragParent !== null });
    }

    isIf3(): boolean {
        return this.node.isIf3 !== false;
    }

    setVarTransmitTrigger(...varps: number[]): void {
        this.node.varTransmitTriggers = varps;
    }

    getVarTransmitTrigger(): number[] | null {
        return this.node.varTransmitTriggers ?? null;
    }

    getType(): number {
        return this.node.type ?? 0;
    }

    setType(type: number): void {
        this.look({ type });
    }

    getContentType(): number {
        return this.node.contentType ?? 0;
    }

    setContentType(contentType: number): Widget {
        return this.look({ contentType });
    }

    getOriginalX(): number {
        return this.node.rawX ?? 0;
    }

    setOriginalX(x: number): Widget {
        return this.layout({ rawX: x });
    }

    getOriginalY(): number {
        return this.node.rawY ?? 0;
    }

    setOriginalY(y: number): Widget {
        return this.layout({ rawY: y });
    }

    getOriginalWidth(): number {
        return this.node.rawWidth ?? 0;
    }

    setOriginalWidth(width: number): Widget {
        return this.layout({ rawWidth: width });
    }

    getOriginalHeight(): number {
        return this.node.rawHeight ?? 0;
    }

    setOriginalHeight(height: number): Widget {
        return this.layout({ rawHeight: height });
    }

    getXPositionMode(): number {
        return this.node.xPositionMode ?? 0;
    }

    setXPositionMode(mode: number): Widget {
        return this.layout({ xPositionMode: mode });
    }

    getYPositionMode(): number {
        return this.node.yPositionMode ?? 0;
    }

    setYPositionMode(mode: number): Widget {
        return this.layout({ yPositionMode: mode });
    }

    getWidthMode(): number {
        return this.node.widthMode ?? 0;
    }

    setWidthMode(mode: number): Widget {
        return this.layout({ widthMode: mode });
    }

    getHeightMode(): number {
        return this.node.heightMode ?? 0;
    }

    setHeightMode(mode: number): Widget {
        return this.layout({ heightMode: mode });
    }

    getRelativeX(): number {
        return this.node.x ?? 0;
    }

    setRelativeX(x: number): void {
        this.look({ x });
    }

    getRelativeY(): number {
        return this.node.y ?? 0;
    }

    setRelativeY(y: number): void {
        this.look({ y });
    }

    setWidth(width: number): void {
        this.resized = true;
        this.look({ width });
    }

    setHeight(height: number): void {
        this.resized = true;
        this.look({ height });
    }

    getScrollX(): number {
        return this.node.scrollX | 0;
    }

    getScrollY(): number {
        return this.node.scrollY | 0;
    }

    getScrollWidth(): number {
        return this.node.scrollWidth ?? 0;
    }

    setScrollWidth(width: number): Widget {
        return this.look({ scrollWidth: width });
    }

    getScrollHeight(): number {
        return this.node.scrollHeight ?? 0;
    }

    setScrollHeight(height: number): Widget {
        return this.look({ scrollHeight: height });
    }

    getTextColor(): number {
        return this.node.textColor ?? 0;
    }

    setTextColor(textColor: number): Widget {
        return this.look({ textColor, color: textColor });
    }

    getFontId(): number {
        return this.node.fontId ?? -1;
    }

    setFontId(fontId: number): Widget {
        return this.look({ fontId });
    }

    getLineHeight(): number {
        return this.node.lineHeight ?? 0;
    }

    setLineHeight(lineHeight: number): Widget {
        return this.look({ lineHeight });
    }

    getXTextAlignment(): number {
        return this.node.xTextAlignment ?? 0;
    }

    setXTextAlignment(alignment: number): Widget {
        return this.look({ xTextAlignment: alignment });
    }

    getYTextAlignment(): number {
        return this.node.yTextAlignment ?? 0;
    }

    setYTextAlignment(alignment: number): Widget {
        return this.look({ yTextAlignment: alignment });
    }

    getOpacity(): number {
        return this.node.transparency ?? this.node.opacity ?? 0;
    }

    setOpacity(transparency: number): Widget {
        return this.look({ transparency });
    }

    getSpriteId(): number {
        return this.node.spriteId ?? -1;
    }

    setSpriteId(spriteId: number): Widget {
        return this.look({ spriteId });
    }

    getBorderType(): number {
        return this.node.borderType ?? 0;
    }

    setBorderType(borderType: number): void {
        this.look({ borderType });
    }

    getItemId(): number {
        return this.node.itemId ?? -1;
    }

    setItemId(itemId: number): Widget {
        if (this.node.itemId !== itemId) markWidgetInteractionDirty(this.node);
        return this.look({ itemId });
    }

    getItemQuantity(): number {
        return this.node.itemQuantity ?? 0;
    }

    setItemQuantity(quantity: number): Widget {
        if (this.node.itemQuantity !== quantity) markWidgetInteractionDirty(this.node);
        return this.look({ itemQuantity: quantity, itemAmount: quantity });
    }

    getItemQuantityMode(): number {
        return this.node.itemQuantityMode ?? 2;
    }

    setItemQuantityMode(mode: number): Widget {
        return this.look({ itemQuantityMode: mode, itemShowQuantity: mode === 2 ? undefined : mode === 1 });
    }

    getModelId(): number {
        return this.node.modelId ?? -1;
    }

    getModelType(): number {
        return this.node.modelType ?? WidgetModelType.MODEL;
    }

    setModelType(modelType: number): Widget {
        return this.setModel(this.getModelId(), modelType);
    }

    getAnimationId(): number {
        return this.node.sequenceId ?? -1;
    }

    getRotationX(): number {
        return this.node.rotationX ?? 0;
    }

    setRotationX(rotation: number): Widget {
        return this.look({ rotationX: rotation, modelAngleX: rotation });
    }

    getRotationY(): number {
        return this.node.rotationY ?? 0;
    }

    setRotationY(rotation: number): Widget {
        return this.look({ rotationY: rotation, modelAngleY: rotation });
    }

    getRotationZ(): number {
        return this.node.rotationZ ?? 0;
    }

    setRotationZ(rotation: number): Widget {
        return this.look({ rotationZ: rotation, modelAngleZ: rotation });
    }

    getModelZoom(): number {
        return this.node.modelZoom ?? 0;
    }

    setModelZoom(zoom: number): Widget {
        return this.look({ modelZoom: zoom });
    }

    getTargetPriority(): number {
        return this.node.targetPriority ?? DEFAULT_TARGET_PRIORITY;
    }

    setTargetPriority(targetPriority: number): void {
        this.input({ targetPriority });
    }

    getDragDeadZone(): number {
        return this.node.dragZoneSize ?? this.node.dragDeadZone ?? 0;
    }

    setDragDeadZone(deadZone: number): void {
        this.input({ dragZoneSize: deadZone, dragDeadZone: deadZone });
    }

    getDragDeadTime(): number {
        return this.node.dragThreshold ?? this.node.dragDeadTime ?? 0;
    }

    setDragDeadTime(deadTime: number): void {
        this.input({ dragThreshold: deadTime, dragDeadTime: deadTime });
    }

    getClickMask(): number {
        return this.node.flags ?? 0;
    }

    setClickMask(mask: number): Widget {
        return this.input({ flags: mask });
    }

    getTargetVerb(): string {
        return this.node.targetVerb ?? "";
    }

    setTargetVerb(verb: string): void {
        this.input({ targetVerb: verb });
    }

    getTextShadowed(): boolean {
        return this.node.textShadowed === true || this.node.textShadow === true;
    }

    setTextShadowed(shadowed: boolean): Widget {
        return this.look({ textShadowed: shadowed, textShadow: shadowed });
    }

    isFilled(): boolean {
        return this.node.filled === true;
    }

    setFilled(filled: boolean): Widget {
        return this.look({ filled });
    }

    getSpriteTiling(): boolean {
        return this.node.spriteTiling === true;
    }

    setSpriteTiling(tiling: boolean): Widget {
        return this.look({ spriteTiling: tiling });
    }

    isFlippedVertically(): boolean {
        return this.node.verticalFlip === true;
    }

    setFlippedVertically(flipped: boolean): void {
        this.look({ verticalFlip: flipped });
    }

    isFlippedHorizontally(): boolean {
        return this.node.horizontalFlip === true;
    }

    setFlippedHorizontally(flipped: boolean): void {
        this.look({ horizontalFlip: flipped });
    }

    getNoClickThrough(): boolean {
        return this.node.noClickThrough === true;
    }

    setNoClickThrough(noClickThrough: boolean): void {
        this.input({ noClickThrough });
    }

    getNoScrollThrough(): boolean {
        return this.node.noScrollThrough === true;
    }

    setNoScrollThrough(noScrollThrough: boolean): void {
        this.input({ noScrollThrough });
    }

    hasListener(): boolean {
        return this.node.hasListener === true;
    }

    setHasListener(hasListener: boolean): Widget {
        return this.input({ hasListener });
    }

    getOnOpListener(): unknown[] | null {
        return fromVmListener(this.node.onOp);
    }

    getOnKeyListener(): unknown[] | null {
        return fromVmListener(this.node.onKey);
    }

    getOnLoadListener(): unknown[] | null {
        return fromVmListener(this.node.onLoad);
    }

    getOnInvTransmitListener(): unknown[] | null {
        return fromVmListener(this.node.onInvTransmit);
    }

    getOnVarTransmitListener(): unknown[] | null {
        return fromVmListener(this.node.onVarTransmit);
    }

    setOnOpListener(...args: unknown[]): void {
        this.listen("onOp", args);
    }

    setOnClickListener(...args: unknown[]): void {
        this.listen("onClick", args);
    }

    setOnHoldListener(...args: unknown[]): void {
        this.listen("onHold", args);
    }

    setOnReleaseListener(...args: unknown[]): void {
        this.listen("onRelease", args);
    }

    setOnKeyListener(...args: unknown[]): void {
        this.listen("onKey", args);
    }

    setOnMouseOverListener(...args: unknown[]): void {
        this.listen("onMouseOver", args);
    }

    setOnMouseRepeatListener(...args: unknown[]): void {
        this.listen("onMouseRepeat", args);
    }

    setOnMouseLeaveListener(...args: unknown[]): void {
        this.listen("onMouseLeave", args);
    }

    setOnScrollWheelListener(...args: unknown[]): void {
        this.listen("onScroll", args);
    }

    setOnDragListener(...args: unknown[]): void {
        this.listen("onDrag", args);
    }

    setOnDragCompleteListener(...args: unknown[]): void {
        this.listen("onDragComplete", args);
    }

    setOnTargetEnterListener(...args: unknown[]): void {
        this.listen("onTargetEnter", args);
    }

    setOnTargetLeaveListener(...args: unknown[]): void {
        this.listen("onTargetLeave", args);
    }

    setOnTimerListener(...args: unknown[]): void {
        this.listen("onTimer", args);
    }

    setOnVarTransmitListener(...args: unknown[]): void {
        this.listen("onVarTransmit", args);
    }

    setOnDialogAbortListener(...args: unknown[]): void {
        this.listen("onDialogAbort", args);
    }
}

/** The RuneLite Widget for a component id, or null when it is not loaded. */
export function getWidget(manager: WidgetSource | undefined, componentId: number): Widget | null {
    const node = manager?.getWidgetByUid(componentId | 0);
    return node ? wrapWidget(manager!, node) : null;
}
