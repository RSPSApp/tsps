import { BLANKOBJECT } from "@runelite/api/gameval/ItemID";
import { WidgetItem } from "@runelite/api/widgets/WidgetItem";
import { WidgetType } from "@runelite/api/widgets/WidgetType";
import { Rectangle } from "@runelite/awt/Shapes";
import type { WidgetManager } from "../../widgets/WidgetManager";
import type { WidgetNode } from "../../widgets/WidgetNode";
import { wrapWidget } from "./WidgetImpl";

type Manager = Pick<WidgetManager, "rootInterface" | "getAllGroupRoots" | "getWidgetByUid" | "getInterfaceParentContainerUid" |
    "isEffectivelyHidden" | "getStaticChildrenByParentUid" | "getDynamicChildrenByParent">;

const WHOLE_INTERFACE = 0xffff;

/** Where the node was last drawn, or undefined before that. */
function drawnBounds(node: WidgetNode): Rectangle | undefined {
    const { _absX: x, _absY: y, _absWidth: width, _absHeight: height } = node;
    return x === undefined || y === undefined || width === undefined || height === undefined
        ? undefined : new Rectangle(x, y, width, height);
}

/**
 * The items on screen in an interface (`group << 16 | 0xffff`) or a layer (its uid), in drawing
 * order; undefined while that isn't on screen. Items of an interface opened inside it are not its.
 * Without `wanted` they aren't looked for.
 */
export function widgetItemsIn(manager: Manager | null | undefined, key: number, wanted = true): WidgetItem[] | undefined {
    if (!manager) return undefined;
    const group = key >>> 16;
    if (group !== manager.rootInterface) {
        const container = manager.getInterfaceParentContainerUid(group);
        if (container === undefined || manager.isEffectivelyHidden(container)) return undefined;
    }
    let roots: readonly WidgetNode[];
    if ((key & WHOLE_INTERFACE) === WHOLE_INTERFACE) {
        roots = manager.getAllGroupRoots(group);
    } else {
        const layer = manager.getWidgetByUid(key);
        if (!layer || manager.isEffectivelyHidden(key)) return undefined;
        roots = [layer];
    }
    const items: WidgetItem[] = [];
    if (wanted) for (const root of roots) collect(manager, root, undefined, items);
    return items;
}

function collect(manager: Manager, node: WidgetNode, clip: Rectangle | undefined, items: WidgetItem[]): void {
    if (node.hidden) return;
    const bounds = drawnBounds(node);
    if (!bounds) return;
    const dragged = (node as { _isDragActive?: boolean })._isDragActive === true;
    const shown = dragged || !clip || clip.intersects(bounds);
    if (node.type === WidgetType.GRAPHIC && (node.itemId ?? -1) >= 0 && node.itemId !== BLANKOBJECT && shown) {
        items.push(new WidgetItem(node.itemId!, node.itemQuantity ?? 0, dragged ? restingBounds(manager, node, bounds) : bounds,
            wrapWidget(manager, node), dragged ? bounds : null));
    }
    const isLayer = node.type === WidgetType.LAYER || node.type === 11;
    if (isLayer && !shown) return;
    const inner = isLayer ? shared(bounds, clip) : clip;
    if (isLayer) for (const child of manager.getStaticChildrenByParentUid(node.uid)) collect(manager, child, inner, items);
    for (const child of manager.getDynamicChildrenByParent(node)) collect(manager, child, inner, items);
}

function shared(a: Rectangle, b: Rectangle | undefined): Rectangle {
    if (!b) return a;
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return new Rectangle(x, y, Math.min(a.x + a.width, b.x + b.width) - x, Math.min(a.y + a.height, b.y + b.height) - y);
}

/** Where a dragged node would be if it weren't. */
function restingBounds(manager: Manager, node: WidgetNode, dragged: Rectangle): Rectangle {
    const parent = manager.getWidgetByUid(node.parentUid);
    if (!parent || parent._absX === undefined || parent._absY === undefined) return dragged;
    const { _absScaleX: scaleX = 1, _absScaleY: scaleY = 1 } = node as { _absScaleX?: number; _absScaleY?: number };
    return new Rectangle(
        Math.round(parent._absX + (node.x - (parent.scrollX ?? 0)) * scaleX),
        Math.round(parent._absY + (node.y - (parent.scrollY ?? 0)) * scaleY),
        dragged.width, dragged.height,
    );
}
