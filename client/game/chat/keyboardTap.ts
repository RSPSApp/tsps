import type { KeyboardButtonProbe } from "./keyboardButtonProbe";

// chatbox:meslayerinput (44) and its container (39). A server-run search (GE, bank) opens the
// soft keyboard outside the touch that started it, which iOS refuses; tapping the text line is
// the trusted gesture that brings it back.
export const CHATBOX_INPUT_UIDS: ReadonlySet<number> = new Set([
    (162 << 16) | 39,
    (162 << 16) | 44,
]);

/**
 * chatbox:all/game/public/private/channel/clan/trade. Their op handler branches into a keyboard
 * show for one conditional prompt, so the probe would otherwise mistake every tab tap for the
 * keyboard button and open the keyboard instead of switching tabs.
 */
export const CHATBOX_TAB_UIDS: ReadonlySet<number> = new Set(
    [4, 7, 11, 15, 19, 23, 27].map((child) => (162 << 16) | child),
);

export type KeyboardTapKind = "button" | "chat";

/**
 * The pending keyboard tap after the keyboard's own state is considered. The button toggles, so
 * a tap on it while the keyboard is open must NOT keep the touch default: the frame's script
 * closes the keyboard, and the compatibility click would immediately reopen it.
 */
export function pendingKeyboardTapFor(
    kind: KeyboardTapKind | "menu" | undefined,
    keyboardOpen: boolean,
): KeyboardTapKind | "menu" | undefined {
    return kind === "button" && keyboardOpen ? undefined : kind;
}

/** What a tap at these hits should open: the keyboard button, the chat line, or neither. */
export function keyboardTapKindAt(
    hits: readonly any[],
    probe: Pick<KeyboardButtonProbe, "widgetShowsKeyboard">,
    isHidden: (uid: number) => boolean,
): KeyboardTapKind | undefined {
    for (let i = hits.length - 1; i >= 0; i--) {
        const widget = hits[i];
        const uid = (widget?.uid ?? 0) | 0;
        if (isHidden(uid)) continue;
        if (CHATBOX_TAB_UIDS.has(uid)) continue;
        if (probe.widgetShowsKeyboard(widget)) return "button";
        if (CHATBOX_INPUT_UIDS.has(uid)) return "chat";
    }
    return undefined;
}
