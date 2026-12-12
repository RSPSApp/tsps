/**
 * Touch haptics. The cache's All Settings rows already store the four switches: script 4618 writes
 * game options 2-5 from varbits 13831-13834 (on op, on drag and on minimenu open are on unless
 * disabled; on minimenu entry hover is off unless enabled).
 *
 * Ours: the pulse itself. A browser has no impact generator, so Android gets a short
 * navigator.vibrate and iOS Safari, which has no Vibration API, gets the tick WebKit plays when
 * a switch checkbox is toggled through its label. Neither can vary strength, so there is one
 * light pulse. Where neither works nothing happens.
 */
export enum HapticEvent {
    OP = 2,
    DRAG = 3,
    MINIMENU_OPEN = 4,
    MINIMENU_ENTRY_HOVER = 5,
}

/**
 * "Vibrate on interaction" answers "any non-interface interaction (except Walk-here)" (Wiki,
 * Settings): the ops, targeted uses and Examine on a loc, NPC, player or ground item. Interface
 * ops (an inventory item's Examine among them), Walk here and Cancel do not pulse. A
 * deprioritized entry (Attack on a stronger NPC) carries its opcode + 2000 until it is performed.
 */
export function isHapticInteractionOpcode(opcode: number): boolean {
    const op = opcode >= 2000 ? opcode - 2000 : opcode;
    return (op >= 1 && op <= 22) || (op >= 44 && op <= 51) || (op >= 1001 && op <= 1004);
}

/** Length of the Android pulse. */
export const HAPTIC_PULSE_MS = 10;

const enabled = new Map<number, boolean>();
let touchSource: (() => boolean) | undefined;
let switchLabel: HTMLLabelElement | undefined;

export function isHapticGameOption(optionId: number): boolean {
    return optionId >= HapticEvent.OP && optionId <= HapticEvent.MINIMENU_ENTRY_HOVER;
}

/** gameoption_set for options 2-5. */
export function setHapticGameOption(optionId: number, value: number): void {
    if (isHapticGameOption(optionId)) enabled.set(optionId, value !== 0);
}

/** Haptics answer fingers only: the source says whether the last input was a touch. */
export function setHapticTouchSource(source: (() => boolean) | undefined): void {
    touchSource = source;
}

function iosTick(): boolean {
    if (typeof document === "undefined" || !document.body) return false;
    if (!switchLabel) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.setAttribute("switch", "");
        input.setAttribute("aria-hidden", "true");
        input.tabIndex = -1;
        label.style.display = "none";
        label.appendChild(input);
        document.body.appendChild(label);
        switchLabel = label;
    }
    switchLabel.click();
    return true;
}

/** Plays one pulse when the event's setting is on and a finger caused it. */
export function haptic(event: HapticEvent): boolean {
    if (!enabled.get(event) || !touchSource?.()) return false;
    try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            return navigator.vibrate(HAPTIC_PULSE_MS);
        }
        return iosTick();
    } catch {
        return false;
    }
}
