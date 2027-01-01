import type { WidgetNode } from "../../WidgetNode";

type ModelWidget = { contentType?: number; modelType?: number; isPlayerModel?: boolean; itemId?: number };

/** Whether a model widget shows the player. An item it has goes first, as in OSRS. */
export function isPlayerModelWidget(w: ModelWidget): boolean {
    if ((w.itemId ?? -1) >= 0) return false;
    return ((w.contentType ?? 0) | 0) === 328 || ((w.modelType ?? 0) | 0) === 7 || w.isPlayerModel === true;
}

/**
 * Whether a model widget is drawn in the local player's live pose:
 *  - content type 328 (the local player's model), when it has no sequence of its own;
 *  - model type 7 (a player composition: the worn-equipment and makeover previews), always.
 *    OSRS poses that model with the local player's idle animation at its current frame and
 *    ignores the widget's own sequence.
 */
export function usesLocalPlayerPose(
    w: ModelWidget,
    sequenceId: number | undefined,
): boolean {
    if (!isPlayerModelWidget(w)) return false;
    if (((w.modelType ?? 0) | 0) === 7 || w.isPlayerModel === true) return true;
    return sequenceId === undefined;
}

/**
 * Whether a model widget moves without anything changing on the widget: content types 327 and 328
 * turn with the client clock, and a live pose follows the player's idle animation. Both are worked
 * out as it is drawn, so nothing else asks for the redraw.
 */
export function isLivePlayerModel(
    w: ModelWidget & { sequenceId?: number },
): boolean {
    const contentType = (w.contentType ?? 0) | 0;
    if (contentType === 327 || contentType === 328) return true;
    return usesLocalPlayerPose(w, (w.sequenceId ?? -1) >= 0 ? w.sequenceId : undefined);
}

/**
 * Remembers where a live player model was drawn, in device pixels: it stands well outside its
 * widget's box. While the box stays put the area only grows, so it soon covers the whole turn and
 * each redraw has room for the next pose.
 */
export function noteLiveModelBounds(
    w: WidgetNode,
    box: { x: number; y: number; width: number; height: number },
    x: number,
    y: number,
    width: number,
    height: number,
): void {
    const last = w._liveModelBounds;
    if (!last || last.boxX !== box.x || last.boxY !== box.y ||
        last.boxWidth !== box.width || last.boxHeight !== box.height) {
        w._liveModelBounds = {
            x, y, width, height, boxX: box.x, boxY: box.y, boxWidth: box.width, boxHeight: box.height,
        };
        return;
    }
    const right = Math.max(last.x + last.width, x + width);
    const bottom = Math.max(last.y + last.height, y + height);
    last.x = Math.min(last.x, x);
    last.y = Math.min(last.y, y);
    last.width = right - last.x;
    last.height = bottom - last.y;
}
