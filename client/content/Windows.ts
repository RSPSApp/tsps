import { getCustomInterface } from "../common/gamemode/GamemodeContentStore";
import type { ClientPlugin, WidgetManager, WidgetNode } from "./Game";
import { client, ClientState } from "./Game";
import { contentRevision, rowsOf, type SideTabRow } from "./PluginContent";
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

// ---- An interface that gets a side tab of its own ----

/** The window of the resizable game, where the third tab opens, and its two tabs: that of the clan chat in the corner, and the third one. */
const FRAME = 161, TAB = (FRAME << 16) | 84;
const CORNER = { stone: 43, icon: 50 }, THIRD = { stone: 44, icon: 51 };
/** Where a stone and a picture are in the corner and in the third place, and the red stone of a tab that is open there. */
const AT = { corner: { stone: { x: 0, width: 38 }, icon: 4, open: 1028 }, third: { stone: { x: 71, width: 33 }, icon: 71, open: 1030 } };
let account: number | undefined, shown: number | undefined;

const openTab = (): number | undefined => client()?.widgetManager?.interfaceParents?.get(TAB)?.group;
/** Whether one of these interfaces is in the tab. */
export const isInTab = (groups: number[]): boolean => groups.includes(openTab() ?? -1);

function sideTab(manager: WidgetManager): void {
    const part = (component: number) => manager.getWidgetByUid((FRAME << 16) | component) as any;
    const icon = part(THIRD.icon), row = rowsOf("sideTab").find(({ groups }: SideTabRow) => isInTab(groups));
    if (!icon || !row && icon.spriteId !== shown) return;
    if (row && icon.spriteId !== shown) account = icon.spriteId;
    const move = (tab: typeof CORNER, to: typeof AT.corner, from: typeof AT.corner) => {
        const stone = part(tab.stone);
        put(manager, stone, { ...to.stone, ...(stone?.spriteId === from.open ? { spriteId: to.open } : {}) });
        put(manager, part(tab.icon), { x: to.icon });
    };
    move(THIRD, row ? AT.corner : AT.third, row ? AT.third : AT.corner);
    move(CORNER, row ? AT.third : AT.corner, row ? AT.corner : AT.third);
    put(manager, icon, { spriteId: row ? row.icon : account });
    shown = row?.icon;
}

/** It draws nothing: it is asked for its signature every frame. */
export const windows: ClientPlugin = {
    widgetOverlay: {
        signature: () => {
            const manager: WidgetManager | undefined = contentRevision() ? client()?.widgetManager : undefined;
            if (manager) { aimedSprites(manager); sideTab(manager); }
            return "";
        },
        draw: () => [],
    },
};
