/**
 * The text a menu option is shown as. Menus, the menu swapper, click dispatch and the server all
 * work with the option as the game sent it; only the places that draw an option (the right-click
 * menu, its header and the mouseover text) pass it through here, so a plugin such as OSRS
 * Translate can show it in another language without changing what a click does.
 */
type OptionTransform = (option: string) => string | undefined;

let transform: OptionTransform | undefined;

/** Sets the transform, or clears it with undefined. One plugin owns it at a time. */
export function setMenuOptionDisplayText(fn: OptionTransform | undefined): void {
    transform = fn;
}

export function menuOptionDisplayText(option: string): string {
    if (!transform || !option) return option;
    return transform(option) ?? option;
}

/**
 * An entry's option as it is drawn. An op may colour part of its text ("Create <col>Buy</col>
 * offer"): `option` is that text without tags, which everything else compares, and `optionText`
 * keeps the tags. A plugin that renames or translates the option leaves them behind.
 */
export function menuEntryDisplayText(entry: { option?: string; optionText?: string }): string {
    const option = entry.option || "";
    const shown = menuOptionDisplayText(option);
    if (!entry.optionText || shown !== option) return shown;
    return entry.optionText.replace(/<[^>]+>/g, "").trim() === option ? entry.optionText : option;
}
