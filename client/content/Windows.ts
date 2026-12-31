import { getCustomInterface } from "../common/gamemode/GamemodeContentStore";
import type { ClientPlugin, WidgetManager, WidgetNode } from "./Game";
import { client, ClientState } from "./Game";
import { contentRevision, rowsOf } from "./PluginContent";
import { put } from "./widgets";

// What the interfaces of plugins (registerCustomInterface) do in the client itself.

/** Extra fields that a widget of a custom interface can have. */
export type WidgetExtras = {
    /** Lines in a yellow box while the mouse is on it, such as what a button with a picture does. */
    hint?: string[];
    /** A box with what something needs, with red and green numbers for what you carry. */
    needs?: { product: number; level: number; items: [item: number, amount: number][] };
    /** Its sprite while a button of this interface that is aimed ("Cast -> ") waits for its target. */
    aimedSprite?: number;
};

const known = new Map<number, { of: unknown; widgets: Map<number, WidgetExtras & { spriteId?: number }> }>();
/** The widgets of an interface that have extras, by their number. */
export function extrasIn(group: number): Map<number, WidgetExtras & { spriteId?: number }> {
    const of = getCustomInterface(group), before = known.get(group);
    if (before && before.of === of) return before.widgets;
    const widgets = new Map<number, any>((of?.widgets ?? []).filter((widget: any) => widget.hint || widget.needs || widget.aimedSprite).map((widget: any) => [widget.uid, widget]));
    known.set(group, { of, widgets });
    return widgets;
}
export const extrasOf = ({ uid }: Pick<WidgetNode, "uid">): WidgetExtras | undefined => extrasIn(uid >>> 16).get(uid);

/** The interface of the last aimed button: its pictures go back when nothing is aimed. */
let aimed = 0;
function aimedSprites(manager: WidgetManager): void {
    const now = ClientState.isSpellSelected ? ClientState.selectedSpellWidget >>> 16 : 0;
    for (const group of new Set([aimed, now])) if (group) for (const [uid, { aimedSprite, spriteId }] of extrasIn(group)) {
        if (aimedSprite) put(manager, manager.getWidgetByUid(uid), { spriteId: group === now ? aimedSprite : spriteId });
    }
    aimed = now;
}

// Cache side icons in tab order. The stones and hit targets stay in their native positions.
const icons: Record<number, number[]> = {
    161: [66, 67, 68, 69, 70, 71, 72, 50, 51, 52, 53, 54, 55, 56],
    548: [71, 72, 73, 74, 75, 76, 77, 55, 56, 57, 58, 59, 60, 61],
    164: [59, 60, 61, 62, 63, 64, 65, 44, 45, 46, 35, 47, 48, 49],
    601: [108, 78, 109, 104, 105, 106, 107, 81, 83, 82, 45, 84, 79, 80],
};
const replaced = new Map<WidgetNode, { original: number | undefined; icon: number }>();

export const isInTab = (groups: number[]): boolean =>
    rowsOf("sideTab").some(({ slot }) => groups.includes(client()?.sideTabGroup(slot)));

function sideTabs(manager: WidgetManager): void {
    const root = manager.rootInterface;
    const active = new Map<WidgetNode, number>();
    for (const { slot, groups, icon } of rowsOf("sideTab")) {
        const component = icons[root]?.[slot];
        if (component === undefined || !groups.includes(client().sideTabGroup(slot))) continue;
        const widget = manager.getWidgetByUid((root << 16) | component);
        if (widget && !active.has(widget)) active.set(widget, icon);
    }
    for (const [widget, saved] of replaced) {
        if (active.has(widget)) continue;
        if (widget.spriteId === saved.icon) put(manager, widget, { spriteId: saved.original });
        replaced.delete(widget);
    }
    for (const [widget, icon] of active) {
        const saved = replaced.get(widget);
        if (saved?.icon === icon && widget.spriteId === icon) continue;
        replaced.set(widget, { original: saved ? saved.original : widget.spriteId, icon });
        put(manager, widget, { spriteId: icon });
    }
}

/** It draws nothing: it is asked for its signature every frame. */
export const windows: ClientPlugin = {
    widgetOverlay: {
        signature: () => {
            const manager: WidgetManager | undefined = contentRevision() ? client()?.widgetManager : undefined;
            if (manager) { aimedSprites(manager); sideTabs(manager); }
            return "";
        },
        draw: () => [],
    },
};
