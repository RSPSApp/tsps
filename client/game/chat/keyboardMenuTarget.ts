/**
 * True when (x, y) is a row of the open context menu whose label offers the soft keyboard.
 * A "Show keyboard" option runs its clientscript in the frame loop, after the tap, so on iOS
 * the click handler must focus the input and this must recognise the row ahead of that frame.
 *
 * Coordinates are input-canvas pixels; the menu's click targets are in UI-canvas pixels.
 */
export type KeyboardMenuEntry = "toggle" | "show";

/** The open menu row at (x, y) that offers the keyboard, if any. */
export function keyboardMenuEntryAt(
    canvas: HTMLCanvasElement | undefined,
    x: number,
    y: number,
): KeyboardMenuEntry | undefined {
    const anyCanvas = canvas as any;
    if (!anyCanvas?.__ui?.menu?.open) return undefined;
    const clicks =
        anyCanvas.__clicks ??
        anyCanvas.__input?.getClicks?.() ??
        anyCanvas.__inputBridge?.getClicks?.();
    if (typeof clicks?.pick !== "function") return undefined;
    const scaleX = Number(anyCanvas.__uiInputScaleX);
    const scaleY = Number(anyCanvas.__uiInputScaleY);
    const sx = Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1;
    const sy = Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1;
    const target = clicks.pick(Math.round(x * sx), Math.round(y * sy));
    const label = `${target?.hoverText ?? ""} ${target?.label ?? ""}`;
    // The main mobile chat button's long-press row is "Start chatting"; it runs the same toggle
    // as script 2251, so it can close an open keyboard rather than show it.
    if (/\bstart chatting\b/i.test(label)) return "toggle";
    if (/\bkeyboard\b/i.test(label) && !/\bhide\b/i.test(label)) return "show";
    return undefined;
}

export function isKeyboardMenuEntryAt(
    canvas: HTMLCanvasElement | undefined,
    x: number,
    y: number,
): boolean {
    return keyboardMenuEntryAt(canvas, x, y) !== undefined;
}
