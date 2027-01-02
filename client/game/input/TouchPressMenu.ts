import type { OsrsMenuEntry } from "../../rs/MenuEntry";
import type { SimpleMenuEntry } from "../../ui/menu/MenuEngine";

/** The world menu as it was when the finger landed. */
export interface WorldPressMenu {
    entries: OsrsMenuEntry[];
    tile: { tileX: number; tileY: number; plane: number } | undefined;
    /** An interface was under the finger, so the world opens no menu. */
    overUi: boolean;
    /** The chat line's own options, over a click-through chatbox. */
    chatLine: SimpleMenuEntry[] | undefined;
    /** The scene base the entries' tiles are relative to. */
    baseX: number;
    baseY: number;
}

/** An interface's menu as it was when the finger landed. */
export interface WidgetPressMenu {
    menu: { targetWidget?: any; [key: string]: unknown };
    /** The item the pressed widget held: a menu for another item must not act on this one. */
    itemId: number | undefined;
}

/**
 * What a finger landed on. The first frame after the touch fills it in, and the long press opens
 * that menu, so a target that walks off (or a camera that moves) during the hold doesn't change it.
 */
export interface TouchPressMenu {
    /** Canvas coordinates, the same ones the long press's right click carries. */
    readonly x: number;
    readonly y: number;
    /** The hold is over and its right click is on the way. */
    held: boolean;
    /** Unset until the world pass has seen the press. */
    world?: WorldPressMenu;
    /** Unset until the interface pass has seen the press; null when no interface had a menu there. */
    widget?: WidgetPressMenu | null;
}

/** The press a right click at this point came from, when that click is a long press. */
export function heldPressAt(
    input: { touchPressMenu?: TouchPressMenu },
    x: number,
    y: number,
): TouchPressMenu | undefined {
    const press = input.touchPressMenu;
    return press?.held && press.x === x && press.y === y ? press : undefined;
}
