import type { Rectangle } from "@runelite/awt/Shapes";
import type { Point, PointLike } from "../Point";

/**
 * An interface component (RuneLite's net.runelite.api.widgets.Widget). The same component is the same
 * object for as long as it is loaded.
 *
 * What a setter changes about how a widget looks shows at once. Its place and size, set with
 * `setOriginal*` and the modes, take effect on `revalidate`.
 *
 * A listener is a script id and its arguments, or a function (a JavaScriptCallback). `null` removes it,
 * and what a `getOn*Listener` returned can be passed back as it is.
 */
export interface Widget {
    /** The component id, `(group << 16) | child`. A script-created child has its component's, and tells itself apart by `getIndex`. */
    getId(): number;
    /** A WidgetType. */
    getType(): number;
    setType(type: number): void;
    getContentType(): number;
    setContentType(contentType: number): Widget;
    /** WidgetConfig bits. */
    getClickMask(): number;
    setClickMask(mask: number): Widget;
    /** Among the script-created children of its component, or -1 for a component. */
    getIndex(): number;

    /** The component it is in. For the top of an interface that is what the interface is mounted on. */
    getParent(): Widget | null;
    getParentId(): number;
    /** The script-created child in a slot. */
    getChild(index: number): Widget | null;
    /** The script-created children by slot, null where there is none; null when the widget never had any. */
    getChildren(): (Widget | null)[] | null;
    /** Children missing from the array are removed. The others keep their slot: one given in another slot is an error. */
    setChildren(children: readonly (Widget | null)[] | null): void;
    /** The script-created children, in slot order. */
    getDynamicChildren(): Widget[];
    /** The components inside this one. */
    getStaticChildren(): Widget[];
    /** The top components of the interface mounted on this one. */
    getNestedChildren(): Widget[];
    /** Adds a child to a layer, after the last one or in the given slot, where it replaces what is there. */
    createChild(type: number): Widget;
    createChild(index: number, type: number): Widget;
    deleteAllChildren(): void;

    getText(): string;
    setText(text: string): Widget;
    getTextColor(): number;
    setTextColor(textColor: number): Widget;
    getTextShadowed(): boolean;
    setTextShadowed(shadowed: boolean): Widget;
    getFontId(): number;
    setFontId(fontId: number): Widget;
    getLineHeight(): number;
    setLineHeight(lineHeight: number): Widget;
    /** A WidgetTextAlignment. */
    getXTextAlignment(): number;
    setXTextAlignment(alignment: number): Widget;
    getYTextAlignment(): number;
    setYTextAlignment(alignment: number): Widget;
    /** 0 is opaque, 255 invisible. */
    getOpacity(): number;
    setOpacity(transparency: number): Widget;
    isFilled(): boolean;
    setFilled(filled: boolean): Widget;
    /** What its menu options name, colour tags included. */
    getName(): string;
    setName(name: string): Widget;

    getSpriteId(): number;
    setSpriteId(spriteId: number): Widget;
    getSpriteTiling(): boolean;
    setSpriteTiling(tiling: boolean): Widget;
    getBorderType(): number;
    setBorderType(borderType: number): void;
    isFlippedVertically(): boolean;
    setFlippedVertically(flipped: boolean): void;
    isFlippedHorizontally(): boolean;
    setFlippedHorizontally(flipped: boolean): void;

    getItemId(): number;
    setItemId(itemId: number): Widget;
    getItemQuantity(): number;
    setItemQuantity(quantity: number): Widget;
    /** An ItemQuantityMode. */
    getItemQuantityMode(): number;
    setItemQuantityMode(mode: number): Widget;

    getModelId(): number;
    setModelId(modelId: number): Widget;
    /** A WidgetModelType. */
    getModelType(): number;
    setModelType(modelType: number): Widget;
    getAnimationId(): number;
    setAnimationId(animationId: number): Widget;
    /** Rotations are 0 to 2047. */
    getRotationX(): number;
    setRotationX(rotation: number): Widget;
    getRotationY(): number;
    setRotationY(rotation: number): Widget;
    getRotationZ(): number;
    setRotationZ(rotation: number): Widget;
    getModelZoom(): number;
    setModelZoom(zoom: number): Widget;

    /** Hidden itself, inside something hidden, or in an interface that isn't open. */
    isHidden(): boolean;
    isSelfHidden(): boolean;
    setHidden(hidden: boolean): Widget;

    /** Top left on the canvas in pixels, or null before the widget has been drawn. */
    getCanvasLocation(): Point | null;
    /** Where it is on the canvas, in pixels; at -1, -1 before it has been drawn. */
    getBounds(): Rectangle;
    /** Whether a canvas position is inside the bounds. */
    contains(point: PointLike): boolean;
    /**
     * The size on the canvas, in pixels, as `getCanvasLocation` is. With the interface scaled that is not
     * what `setOriginalWidth` takes: use `getLayoutWidth` for that. RuneLite has one size for both.
     */
    getWidth(): number;
    getHeight(): number;
    /** Not in RuneLite: the size in the units of `setOriginalWidth`, `getRelativeX` and `getScrollWidth`. */
    getLayoutWidth(): number;
    getLayoutHeight(): number;
    /** Changes the laid-out size until the next `revalidate`. */
    setWidth(width: number): void;
    setHeight(height: number): void;
    getRelativeX(): number;
    getRelativeY(): number;
    /** Moves it until the next `revalidate`. */
    setRelativeX(x: number): void;
    setRelativeY(y: number): void;
    /** Keeps it at a place in its parent whatever its original position; -1, -1 lets go at the next `revalidate`. */
    setForcedPosition(x: number, y: number): void;

    getOriginalX(): number;
    setOriginalX(x: number): Widget;
    getOriginalY(): number;
    setOriginalY(y: number): Widget;
    setPos(x: number, y: number, xPositionMode?: number, yPositionMode?: number): Widget;
    getOriginalWidth(): number;
    setOriginalWidth(width: number): Widget;
    getOriginalHeight(): number;
    setOriginalHeight(height: number): Widget;
    setSize(width: number, height: number, widthMode?: number, heightMode?: number): Widget;
    /** A WidgetPositionMode. */
    getXPositionMode(): number;
    setXPositionMode(mode: number): Widget;
    getYPositionMode(): number;
    setYPositionMode(mode: number): Widget;
    /** A WidgetSizeMode. */
    getWidthMode(): number;
    setWidthMode(mode: number): Widget;
    getHeightMode(): number;
    setHeightMode(mode: number): Widget;
    /** Works out the place and size again, and those of what is inside. */
    revalidate(): void;
    /** `revalidate`, and keeps the scroll position inside the scrolled area. */
    revalidateScroll(): void;

    getScrollX(): number;
    setScrollX(scrollX: number): Widget;
    getScrollY(): number;
    setScrollY(scrollY: number): Widget;
    getScrollWidth(): number;
    setScrollWidth(width: number): Widget;
    getScrollHeight(): number;
    setScrollHeight(height: number): Widget;

    getActions(): (string | null)[] | null;
    /** Its menu option at a 0-based index. It shows when the widget has an op listener or the click mask allows it. */
    setAction(index: number, action: string | null): void;
    clearActions(): void;
    getSubOps(): ((string | null)[] | null)[] | null;
    setSubOp(index: number, subIndex: number, text: string): void;
    getTargetVerb(): string;
    setTargetVerb(verb: string): void;
    getTargetPriority(): number;
    setTargetPriority(priority: number): void;
    getNoClickThrough(): boolean;
    setNoClickThrough(noClickThrough: boolean): void;
    getNoScrollThrough(): boolean;
    setNoScrollThrough(noScrollThrough: boolean): void;
    getDragDeadZone(): number;
    setDragDeadZone(deadZone: number): void;
    getDragDeadTime(): number;
    setDragDeadTime(deadTime: number): void;
    /** What it can be dragged in. */
    getDragParent(): Widget | null;
    setDragParent(dragParent: Widget | null): Widget;

    isIf3(): boolean;
    hasListener(): boolean;
    /** RuneLite needs this for mouse listeners to run. Here they run either way. */
    setHasListener(hasListener: boolean): Widget;
    getVarTransmitTrigger(): number[] | null;
    /** The varps whose change runs the var transmit listener. */
    setVarTransmitTrigger(...varps: number[]): void;
    getOnOpListener(): unknown[] | null;
    getOnKeyListener(): unknown[] | null;
    getOnLoadListener(): unknown[] | null;
    getOnInvTransmitListener(): unknown[] | null;
    getOnVarTransmitListener(): unknown[] | null;
    setOnOpListener(...args: unknown[]): void;
    setOnClickListener(...args: unknown[]): void;
    setOnHoldListener(...args: unknown[]): void;
    setOnReleaseListener(...args: unknown[]): void;
    setOnKeyListener(...args: unknown[]): void;
    setOnMouseOverListener(...args: unknown[]): void;
    setOnMouseRepeatListener(...args: unknown[]): void;
    setOnMouseLeaveListener(...args: unknown[]): void;
    setOnScrollWheelListener(...args: unknown[]): void;
    setOnDragListener(...args: unknown[]): void;
    setOnDragCompleteListener(...args: unknown[]): void;
    setOnTargetEnterListener(...args: unknown[]): void;
    setOnTargetLeaveListener(...args: unknown[]): void;
    setOnTimerListener(...args: unknown[]): void;
    setOnVarTransmitListener(...args: unknown[]): void;
    setOnDialogAbortListener(...args: unknown[]): void;
}
