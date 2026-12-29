import { sendPlayerOption } from "../../../network/ServerConnection";
import { type ChatRequest, chatRequestSlot, isChatRequestLine } from "../../chatRequests";
import { ClickRegistry } from "../../../widgets/gl/click-registry";
import type { WidgetManager } from "../../../widgets/WidgetManager";
import {
    collectWidgetsAtPointAcrossRoots,
    findBlockingWidgetInHits,
} from "../../../widgets/menu/utils";
import { isChatMessageAreaWidget } from "./chatboxClickThrough";

export function getUiClickRegistry(rendererCanvas: unknown): ClickRegistry | null {
    const clicks = (rendererCanvas as any)?.__clicks;
    return clicks && typeof clicks.pick === "function" ? (clicks as ClickRegistry) : null;
}

export function isPointerOverMinimapClickTarget(
    rendererCanvas: unknown,
    screenX: number,
    screenY: number,
): boolean {
    const clicks = getUiClickRegistry(rendererCanvas);
    if (!clicks) return false;
    const canvasAny: any = rendererCanvas;
    const scaleXRaw = Number(canvasAny?.__uiInputScaleX ?? 1);
    const scaleYRaw = Number(canvasAny?.__uiInputScaleY ?? 1);
    const scaleX = Number.isFinite(scaleXRaw) && scaleXRaw > 0 ? scaleXRaw : 1;
    const scaleY = Number.isFinite(scaleYRaw) && scaleYRaw > 0 ? scaleYRaw : 1;
    const hit = clicks.pick(Math.round(screenX * scaleX), Math.round(screenY * scaleY));
    return hit?.id === "minimap:click-to-walk";
}

/**
 * Whether a window of another interface lies over the minimap, among the widgets hit at a point.
 * The hit test drops what a no-click-through widget covers, so the minimap is missing from them.
 * The frame and the minimap's own interface are not windows, and neither is a mounted interface's
 * empty stretch root: a modal pane reaches over the minimap where the modal draws nothing.
 */
export function isMinimapUnderWindow(
    hits: readonly { uid?: number; type?: number; noClickThrough?: boolean }[] | undefined,
    minimapUid: number,
    rootInterface: number,
): boolean {
    if (!hits?.length || hits.some((hit) => hit.uid === minimapUid)) return false;
    return hits.some((hit) => {
        const uid = hit.uid ?? 0;
        if (hit.type === 0 && (uid & 0xffff) === 0 && !hit.noClickThrough) return false;
        const group = uid >>> 16;
        return group !== minimapUid >>> 16 && group !== rootInterface;
    });
}

export function getWorldClickBlockingWidgetAtPoint(
    widgetManager: WidgetManager | undefined,
    clickedWidget: any,
    px: number,
    py: number,
    chatClickThrough = false,
): any | null {
    if (clickedWidget !== null) {
        return clickedWidget;
    }

    if (!widgetManager || widgetManager.rootInterface === -1) {
        return null;
    }
    let hits = collectInputWidgetsAtPoint(widgetManager, px, py);
    // A click-through chatbox's message area passes clicks to the world (its lines' options
    // join the world's right-click menu instead).
    if (chatClickThrough) hits = hits.filter((hit) => !isChatMessageAreaWidget(hit));
    if (hits.length === 0) {
        return null;
    }
    // A main or side modal is mounted into a pane that can be much larger than the
    // interface itself (the standard mainmodal is the whole 512x334 viewport), and
    // the mounted group's own root is usually an empty stretch container. The pane
    // must not swallow a world click that landed outside the group's visible content:
    // that click closes the modal and still reaches the world. A hit on a content
    // widget keeps the pane blocking, as does a hit on an ordinary child of it.
    const hostsWithoutContent = new Set<number>();
    for (const widget of hits) {
        const parent = widgetManager.interfaceParents.get((widget?.uid ?? 0) | 0);
        if (!parent?.closeOnOutsideClick) continue;
        const group = parent.group | 0;
        const rootUid = group << 16;
        const hasContent = hits.some(
            (hit) => hit !== widget && (hit?.uid !== rootUid || hit?.type !== 0) &&
                (((hit?.uid ?? 0) >>> 16) & 0xffff) === group,
        );
        if (!hasContent) hostsWithoutContent.add((widget.uid ?? 0) | 0);
    }
    const blockingHits = hostsWithoutContent.size === 0
        ? hits
        : hits.filter((widget) => !hostsWithoutContent.has((widget?.uid ?? 0) | 0));
    const blocker = blockingHits.length === 0 ? null : findBlockingWidgetInHits(blockingHits, {
        isInputCaptureWidget: (uid) => isInputCaptureWidget(widgetManager, uid),
        getWidgetFlags: (widget) => widgetManager?.getWidgetFlags(widget) ?? 0,
        getWidgetByUid: (uid) => widgetManager?.getWidgetByUid(uid),
    });
    if (blocker || hostsWithoutContent.size === 0) return blocker;
    // A modal pane cuts every widget drawn before it out of the hit stack. Where the click
    // missed the modal's content that cut also removed the frame under it: a side modal
    // (trade, shop) sits on the side panel's background, which still takes the click, as
    // OSRS draws it with no-click-through whatever is open. Widgets under a modal stay
    // inactive; only their no-click-through surface keeps the world from the click.
    const under = collectInputWidgetsAtPoint(widgetManager, px, py, hostsWithoutContent);
    for (let i = under.length - 1; i >= 0; i--) {
        const widget = under[i];
        if (!widget?.noClickThrough || hostsWithoutContent.has((widget.uid ?? 0) | 0)) continue;
        if (chatClickThrough && isChatMessageAreaWidget(widget)) continue;
        return widget;
    }
    return null;
}

function isInputCaptureWidget(widgetManager: WidgetManager, uid: number): boolean {
    const parent = widgetManager.interfaceParents.get(uid);
    return !!parent && (parent.type | 0) === 0;
}

/**
 * Widgets under a point across every input root, bottom to top, as input picking sees them.
 * `passThrough` names modal panes that do not cut off the widgets drawn before them.
 */
export function collectInputWidgetsAtPoint(
    widgetManager: WidgetManager,
    px: number,
    py: number,
    passThrough?: ReadonlySet<number>,
): any[] {
    const allRoots = widgetManager.getInputRoots();
    if (allRoots.length === 0) {
        return [];
    }

    const visibleMap = new Map<number, boolean>();
    const getStaticChildren = (uid: number) => widgetManager.getStaticChildrenByParentUid(uid);
    const getInterfaceParentRoots = (containerUid: number): any[] => {
        const group = widgetManager.interfaceParents.get(containerUid)?.group;
        return typeof group === "number" ? widgetManager.getAllGroupRoots(group) : [];
    };

    return collectWidgetsAtPointAcrossRoots(
        allRoots,
        px,
        py,
        visibleMap,
        getStaticChildren,
        getInterfaceParentRoots,
        (uid) => !passThrough?.has(uid) && isInputCaptureWidget(widgetManager, uid),
    );
}

/**
 * Cache chatbox scripts render request lines as ordinary text widgets, so
 * they do not expose a React-style row onClick. Consume a click on a rendered
 * request line here (a trade, a challenge, a load-out share) and send the
 * player option that answers it.
 */
export function handleTradeRequestChatClick(
    widgets: readonly any[],
    chatRequestsByName: ReadonlyMap<string, ChatRequest>,
): boolean {
    for (let i = widgets.length - 1; i >= 0; i--) {
        const raw = String(widgets[i]?.text ?? "");
        if (!isChatRequestLine(raw)) continue;
        const text = raw
            .replace(/<[^>]*>/g, "")
            .trim()
            .toLowerCase();

        for (const [name, request] of chatRequestsByName) {
            if (!text.includes(name)) continue;
            const slot = chatRequestSlot(request.option);
            if (slot === undefined) continue;
            sendPlayerOption(request.playerId, slot);
            return true;
        }
    }
    return false;
}
