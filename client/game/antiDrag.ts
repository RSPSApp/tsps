/** All Settings "Anti Drag" (row 115). While 1, an item waits before it starts to drag. */
export const VARBIT_ANTIDRAG_ENABLED = 12345;
/** The hold, in 20 ms steps, up to 5000 ms (row 236, eight bits). */
export const VARBIT_ANTIDRAG_DELAY = 13830;
/** A key that turns the hold on while it is held: 0 none, 81 Shift, 82 Ctrl (row 237). */
export const VARBIT_ANTIDRAG_KEY = 13828;
/** A key that turns the hold off while it is held (row 238). Same codes as the enable key. */
export const VARBIT_ANTIDRAG_DISABLEKEY = 13829;

/** 5000 ms, the row's own cap, in the 20 ms steps the varbit stores. */
const MAX_ANTIDRAG_STEPS = 250;

/**
 * How many 20 ms client cycles an item must be held before it drags.
 * The disable key wins over the enable key when both are held. Off, or a delay of 0, waits nothing extra.
 */
export function antiDragHoldCycles(
    enabled: number,
    delaySteps: number,
    enableKey: number,
    disableKey: number,
    keyHeld: (code: number) => boolean,
): number {
    let on = (enabled | 0) === 1;
    if ((disableKey | 0) !== 0 && keyHeld(disableKey | 0)) on = false;
    else if ((enableKey | 0) !== 0 && keyHeld(enableKey | 0)) on = true;
    if (!on) return 0;
    const steps = delaySteps | 0;
    if (steps <= 0) return 0;
    return steps > MAX_ANTIDRAG_STEPS ? MAX_ANTIDRAG_STEPS : steps;
}
