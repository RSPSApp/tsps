import * as InterfaceID from "@runelite/api/gameval/InterfaceID";
import { VARC_ACTIVE_TAB } from "../common/vars";
import type { OsrsClient } from "../game/OsrsClient";
import { orbBounds, widgetBounds, OrbComponent, type WidgetBounds } from "../game/plugins/orbWidgets";
import { STANDARD_GAMEFRAME_ROOT } from "../game/widgets/gameframePanes";
import { collectInputWidgetsAtPoint } from "../game/widgets/interaction/widgetClickProbe";
import { getWidgetTargetLabel } from "../widgets/menu/utils";
import type { ReplayHighlight } from "./ReplayFile";

export type InterfaceHighlight = Extract<ReplayHighlight, { kind: "interface" }>;
/** On the page, in CSS pixels. */
export type PageBox = { left: number; top: number; width: number; height: number };

/** Parts this small together are one thing: an orb, a prayer, a tab. */
const SMALL = { width: 64, height: 48 };
/** What covers more of the screen than this is a layer, not a thing. */
const LAYER_SHARE = 0.25;
const MAX_NAME = 40;
const FIRST_TAB_PANE = 76;
const TABS = 14;
const CONTAINER = 0;
const TEXT = 4;

/** The game leaves the minimap's orbs without a name: from each one's first component on. */
const ORBS_FROM: [number, string][] = [
    [43, ""], [OrbComponent.ORB_SPECENERGY.orbs, "Special attack orb"], [26, "Run energy orb"], [18, "Prayer orb"], [OrbComponent.ORB_HEALTH.orbs, "Hitpoints orb"],
];

const plain = (text: unknown) => typeof text === "string" ? text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
const actionOf = (widget: any) => plain(widget.actions?.find((action: string | null) => plain(action)));

export const isInterface = (highlight: ReplayHighlight): highlight is InterfaceHighlight => highlight.kind === "interface";

function groupName(group: number): string {
    const name = Object.entries(InterfaceID).find(([, id]) => id === group)?.[0].replace(/_/g, " ").trim().toLowerCase();
    return name ? name[0].toUpperCase() + name.slice(1) : `Interface ${group}`;
}

/** Finds and places things in the recorded player's interface: an item, an orb, a tab, a line of text. */
export class ReplayInterface {
    constructor(private readonly client: OsrsClient) {}

    /** What is drawn at a point of the page, if that is a part of the interface and not the world. */
    at(pageX: number, pageY: number): InterfaceHighlight | undefined {
        const { widgetManager, renderer: { canvas } } = this.client;
        if (!widgetManager) return undefined;
        const page = canvas.getBoundingClientRect();
        const [x, y] = [(pageX - page.left) * canvas.width / page.width, (pageY - page.top) * canvas.height / page.height];
        const hits = collectInputWidgetsAtPoint(widgetManager, x, y)
            .filter((hit) => hit.width * hit.height > 1 && hit._absWidth * hit._absHeight < canvas.width * canvas.height * LAYER_SHARE);
        const shown = hits.filter((hit) => hit.itemId > 0 || actionOf(hit) || (hit.type === TEXT ? plain(hit.text) : hit.type !== CONTAINER));
        if (shown.length === 0) return undefined;
        const item = shown.filter((hit) => hit.itemId > 0).pop();
        const thing = item ?? hits.find((hit) => hit.width <= SMALL.width && hit.height <= SMALL.height)
            ?? shown.filter(actionOf).pop() ?? shown[shown.length - 1];
        const dynamic = thing.childIndex >= 0;
        return {
            kind: "interface", id: dynamic ? thing.parentUid : thing.uid, child: dynamic ? thing.childIndex : undefined,
            item: item?.itemId, name: this.nameOf(thing, hits.slice(hits.indexOf(thing))),
        };
    }

    private nameOf(thing: any, parts: any[]): string {
        const group = thing.uid >>> 16;
        const orb = group === InterfaceID.ORBS ? ORBS_FROM.find(([first]) => (thing.uid & 0xffff) >= first)?.[1] : undefined;
        const item = thing.itemId > 0 ? plain(this.client.objTypeLoader.load(thing.itemId)?.name) : "";
        const own = parts.reverse().map((part) => plain(getWidgetTargetLabel(part)) || actionOf(part)).find((name) => /\D/.test(name));
        return (orb || item || own || groupName(group)).slice(0, MAX_NAME);
    }

    /** Where it is on the page now; nowhere while it is not on the screen. */
    boxes(highlight: InterfaceHighlight): PageBox[] {
        const { widgetManager, renderer: { canvas } } = this.client;
        if (!widgetManager || widgetManager.isEffectivelyHidden(highlight.id)) return [];
        const page = canvas.getBoundingClientRect();
        const [scaleX, scaleY] = [page.width / canvas.width, page.height / canvas.height];
        return this.bounds(highlight)
            .filter(({ x, y, w, h }) => !widgetManager.isClippedAt(highlight.id, x + w / 2, y + h / 2))
            .map(({ x, y, w, h }) => ({ left: page.left + x * scaleX, top: page.top + y * scaleY, width: w * scaleX, height: h * scaleY }));
    }

    private bounds({ id, child, item }: InterfaceHighlight): Pick<WidgetBounds, "x" | "y" | "w" | "h">[] {
        if (child === undefined && item === undefined) {
            const orb = Object.values(OrbComponent).find(({ orbs }) => id === ((InterfaceID.ORBS << 16) | orbs));
            const bounds = orb ? orbBounds(this.client, orb) : widgetBounds(this.client, id);
            return bounds ? [bounds] : [];
        }
        const children: any[] = this.client.widgetManager?.getWidgetByUid(id)?.children ?? [];
        return children.filter((part) => part && !part.hidden && part._absWidth > 0 && (child === undefined ? part.itemId === item : part.childIndex === child))
            .map(({ _absX, _absY, _absWidth, _absHeight }) => ({ x: _absX, y: _absY, w: _absWidth, h: _absHeight }));
    }

    /** Opens the tab it is in. */
    reveal({ id }: InterfaceHighlight): void {
        const { client } = this;
        for (let tab = 0; tab < TABS; tab++) {
            const pane = client.mapGameframeTargetUid((STANDARD_GAMEFRAME_ROOT << 16) | (FIRST_TAB_PANE + tab));
            if (client.widgetManager?.interfaceParents.get(pane)?.group === id >>> 16 && client.widgetManager.isEffectivelyHidden(pane)) client.switchToTab(tab, true);
        }
    }

    get openTab(): number | undefined {
        return this.client.varManager?.getVarcInt(VARC_ACTIVE_TAB);
    }

    /** One of the game frame's own buttons: the tabs, the compass. */
    isFrame({ id }: InterfaceHighlight): boolean {
        return id >>> 16 === this.client.widgetManager?.rootInterface;
    }
}
