import type { WidgetLike } from "./WidgetLayout";
import type { WidgetManager, WidgetNode } from "../WidgetManager";
import { TOPLEVEL, TOPLEVEL_OSRS_STRETCH, TOPLEVEL_PRE_EOC } from "../../runelite/api/gameval/InterfaceID";

type Bounds = { x: number; y: number; width: number; height: number };
type RenderTransform = { scaleX: number; scaleY: number; offsetX: number; offsetY: number };

/** Keep native widget layout (including CS2 item slots) and fit its rendered surface. */
export function fitWidgetToBounds(
    widget: WidgetLike,
    bounds: Bounds,
    transform: RenderTransform,
): RenderTransform {
    const width = Math.max(1, widget.width ?? 0);
    const height = Math.max(1, widget.height ?? 0);
    const scale = Math.min(1, bounds.width / width, bounds.height / height);
    const scaleX = transform.scaleX * scale;
    const scaleY = transform.scaleY * scale;
    return {
        scaleX,
        scaleY,
        offsetX: Math.round(transform.offsetX +
            (bounds.x + (bounds.width - width * scale) / 2) * transform.scaleX -
            (widget.x ?? 0) * scaleX),
        offsetY: Math.round(transform.offsetY +
            (bounds.y + (bounds.height - height * scale) / 2) * transform.scaleY -
            (widget.y ?? 0) * scaleY),
    };
}

function ancestors(manager: WidgetManager, widget: WidgetNode): WidgetNode[] {
    const path = [widget];
    let parent = manager.getWidgetByUid(widget.parentUid);
    while (parent) {
        manager.ensureLayout(parent);
        path.push(parent);
        parent = manager.getWidgetByUid(parent.parentUid);
    }
    return path;
}

function sceneBounds(manager: WidgetManager, viewport: WidgetNode): Bounds {
    manager.ensureLayout(viewport);
    let { x, y } = viewport;
    for (const parent of ancestors(manager, viewport).slice(1)) {
        x += parent.x - parent.scrollX;
        y += parent.y - parent.scrollY;
    }
    return { x, y, width: viewport.width, height: viewport.height };
}

function mountClipsRoot(manager: WidgetManager, mount: WidgetNode, root: WidgetNode, canvas: Bounds): boolean {
    manager.ensureLayout(mount);
    let { x, y } = canvas;
    const clips = [canvas];
    for (const widget of ancestors(manager, mount).reverse()) {
        const left = x + widget.x;
        const top = y + widget.y;
        clips.push({ x: left, y: top, width: widget.width, height: widget.height });
        // Child widgets scroll with their parents. Mounted interfaces use their host's unscrolled origin.
        x = left - (widget === mount ? 0 : widget.scrollX);
        y = top - (widget === mount ? 0 : widget.scrollY);
    }
    const left = x + root.x;
    const top = y + root.y;
    return clips.some(clip => left < clip.x || top < clip.y ||
        left + root.width > clip.x + clip.width || top + root.height > clip.y + clip.height);
}

/** Opt-in modals can render separately with the same transform for drawing and input. */
export function prepareViewportFittedRoots(
    manager: WidgetManager,
    renderTransform: RenderTransform,
): WidgetNode[] {
    const roots: WidgetNode[] = [];
    const viewport = manager.getSceneViewportWidget();
    const fixed = manager.rootInterface === TOPLEVEL;
    const resizable = manager.rootInterface === TOPLEVEL_OSRS_STRETCH || manager.rootInterface === TOPLEVEL_PRE_EOC;
    const canvas = { x: 0, y: 0, width: manager.canvasWidth, height: manager.canvasHeight };
    for (const [target, { group }] of manager.interfaceParents) {
        for (const root of manager.getAllGroupRoots(group)) {
            if (!root.fitToViewport && !root.__renderSeparately) continue;
            manager.ensureLayout(root);
            let bounds: Bounds | undefined;
            if (root.fitToViewport === true && fixed && viewport) bounds = sceneBounds(manager, viewport);
            if (root.fitToViewport === "resizable" && resizable && canvas.width > 0 && canvas.height > 0) {
                const mount = manager.getWidgetByUid(target);
                if (mount && mountClipsRoot(manager, mount, root, canvas)) bounds = canvas;
            }
            const separate = !!bounds && !manager.isEffectivelyHidden(root.uid);
            if (!!root.__renderSeparately !== separate) {
                root.__renderSeparately = separate;
                manager.invalidateAll();
            }
            if (!bounds || !separate) continue;
            const transform = fitWidgetToBounds(root, bounds, renderTransform);
            const fittedRoot = root as any;
            fittedRoot.__widgetRenderScaleX = transform.scaleX;
            fittedRoot.__widgetRenderScaleY = transform.scaleY;
            fittedRoot.__widgetRenderOffsetX = transform.offsetX;
            fittedRoot.__widgetRenderOffsetY = transform.offsetY;
            manager.registerRootWidget(root,
                Math.round(root.x * transform.scaleX + transform.offsetX),
                Math.round(root.y * transform.scaleY + transform.offsetY),
                Math.round(root.width * transform.scaleX),
                Math.round(root.height * transform.scaleY));
            roots.push(root);
        }
    }
    return roots;
}
