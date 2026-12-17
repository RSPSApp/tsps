/**
 * Whether a widget may respond to the mouse by itself (options, listeners, an item...), so drawing
 * it can register a click target. A cheap first check: it may say yes for a widget that doesn't.
 */
export function hasWidgetInteraction(w: any): boolean {
    if (
        w.hasListener ||
        w.eventHandlers ||
        w.onClick ||
        w.onOp ||
        w.onHold ||
        w.onRelease ||
        w.onMouseOver ||
        w.onMouseLeave ||
        w.__hasOriginalOnClick ||
        w.__hasOriginalOnOp ||
        w.__hasOriginalOnHold ||
        w.__hasOriginalOnRelease
    ) {
        return true;
    }

    const buttonType = (w.buttonType ?? 0) | 0;
    if (buttonType > 0) return true;

    const actions = w.actions as any[] | undefined;
    if (Array.isArray(actions) && actions.length > 0) return true;

    if (typeof w.itemId === "number" && w.itemId >= 0) return true;
    if (typeof w.targetVerb === "string" && w.targetVerb.length > 0) return true;
    if (typeof w.spellActionName === "string" && w.spellActionName.length > 0) return true;
    if (typeof w.buttonText === "string" && w.buttonText.length > 0) return true;
    if ((((w.flags ?? 0) as number) & 1) !== 0) return true;

    const text = w.text;
    if (
        typeof text === "string" &&
        text.length >= 8 &&
        text.toLowerCase().includes("continue") &&
        text.toLowerCase().includes("click")
    ) {
        return true;
    }

    return false;
}
