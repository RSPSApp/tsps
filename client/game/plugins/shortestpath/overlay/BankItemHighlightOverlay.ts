import { BANKMAIN } from "@runelite/api/gameval/InterfaceID";
import { BANK_CURRENTTAB } from "@runelite/api/gameval/VarbitID";
import { Bankmain } from "../../banktags/bankmain";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../../ClientPluginManager";
import type { HighlightWidgetManager, HighlightWidgetNode, Rect } from "./TeleportHighlightOverlay";

/** Interface group / child constants matching OSRS & RuneLite `InterfaceID.Bankmain.ITEMS` (`12:13`). */
export const BANK_GROUP = BANKMAIN;
export const BANK_ITEMS_CHILD = Bankmain.ITEMS & 0xffff;

/**
 * The bank's own tabs are 0 to 9. `BANK_CURRENTTAB` holds a larger value while potion storage
 * (RuneLite's `PotionStorage.BANKTAB_POTIONSTORE`, 15) or another panel covers the item area.
 */
export const MAX_BANK_TAB = 9;

/** Varbit ID for the active bank tab (`VarbitID.BANK_CURRENTTAB = 4150`). */
export const BANK_CURRENTTAB_VARBIT = BANK_CURRENTTAB;

export type BankHighlightOptions = {
    /** Master toggle (`highlightBankPickupItems`); when false, no highlights are drawn. */
    readonly enabled: boolean;
    /** Highlight colour as `0xAARRGGBB` (or `0xRRGGBB`, treated as full alpha); defaults to cyan `0xff00ffff`. */
    readonly color: number;
};

/** Data source wired by `ShortestPathPlugin` (or a test double) into `BankItemHighlightOverlay`. */
export type BankHighlightSource = {
    getClient():
        | {
              widgetManager?: HighlightWidgetManager;
              varManager?: { getVarbit?(id: number): number };
          }
        | null
        | undefined;
    getBankPickupItemIds(): ReadonlySet<number>;
    getOptions(): BankHighlightOptions;
};

/** Unpacks `0xAARRGGBB` (or `0xRRGGBB`, treated as opaque) into normalized `[r, g, b, a]`. */
function unpackColor(color: number): [number, number, number, number] {
    const u = color >>> 0;
    const aByte = (u >>> 24) & 0xff;
    const alpha = aByte === 0 ? 1 : aByte / 255;
    return [((u >>> 16) & 0xff) / 255, ((u >>> 8) & 0xff) / 255, (u & 0xff) / 255, alpha];
}

function widgetRect(widget: HighlightWidgetNode): Rect | null {
    const { _absX: x, _absY: y, _absWidth: w, _absHeight: h } = widget;
    if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        typeof w !== "number" ||
        typeof h !== "number" ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w <= 0 ||
        h <= 0
    ) {
        return null;
    }
    return { x, y, w, h };
}

function isWidgetHidden(
    widget: HighlightWidgetNode,
    manager: HighlightWidgetManager,
): boolean {
    if (widget.hidden === true || widget.isHidden === true) return true;
    if (typeof widget.uid === "number" && manager.isEffectivelyHidden?.(widget.uid)) {
        return true;
    }
    return false;
}

/** Intersects `rect` with `bounds`; returns `null` when completely outside. */
export function clipRect(rect: Rect, bounds: Rect): Rect | null {
    const x0 = Math.max(rect.x, bounds.x);
    const y0 = Math.max(rect.y, bounds.y);
    const x1 = Math.min(rect.x + rect.w, bounds.x + bounds.w);
    const y1 = Math.min(rect.y + rect.h, bounds.y + bounds.h);
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function lookupBankItemsContainer(manager: HighlightWidgetManager): HighlightWidgetNode | undefined {
    const uid = (BANK_GROUP << 16) | BANK_ITEMS_CHILD;
    return manager.findWidget?.(BANK_GROUP, BANK_ITEMS_CHILD) ?? manager.getWidgetByUid?.(uid);
}

/**
 * WidgetOverlay porting upstream `BankItemHighlightOverlay.java`:
 * - Highlights items in the bank items container (`12:12`, `Bankmain.ITEMS`) that need to be withdrawn for the
 *   active path (`getBankPickupItemIds()`).
 * - Skips drawing when disabled, when no bank pickup items are needed, when `12:12` is missing
 *   or hidden, or when `BANK_CURRENTTAB > 9` (potion storage or another panel covering bank items).
 * - Clips every matching item rect strictly to the bank items container bounds so scrolled-out
 *   items above or below the viewport are never outlined.
 * - Draws a crisp 2px outline + 25% alpha subtle fill in `options.color` (`colourBankPickupHighlight`).
 */
export class BankItemHighlightOverlay implements WidgetOverlay {
    constructor(private readonly source: BankHighlightSource) {}

    /** Resolves all currently visible, container-clipped bank item rects to highlight. */
    resolveTargets(): Rect[] {
        const options = this.source.getOptions();
        if (!options.enabled) return [];

        const bankItemIds = this.source.getBankPickupItemIds();
        if (!bankItemIds || bankItemIds.size === 0) return [];

        const client = this.source.getClient();
        const manager = client?.widgetManager;
        if (!manager) return [];

        // Outlines drawn on another panel's list (e.g. potion storage, tab 15) would be misplaced.
        const currentTab = client?.varManager?.getVarbit?.(BANK_CURRENTTAB_VARBIT) ?? 0;
        if (currentTab > MAX_BANK_TAB) return [];

        const bankContainer = lookupBankItemsContainer(manager);
        if (!bankContainer || isWidgetHidden(bankContainer, manager)) return [];

        const bounds = widgetRect(bankContainer);
        if (!bounds) return [];

        const targets: Rect[] = [];
        const seen = new Set<HighlightWidgetNode>();
        const visit = (widget: HighlightWidgetNode | null | undefined): void => {
            if (!widget || seen.has(widget)) return;
            seen.add(widget);
            if (isWidgetHidden(widget, manager)) return;
            if (
                typeof widget.itemId === "number" &&
                widget.itemId >= 0 &&
                bankItemIds.has(widget.itemId)
            ) {
                const rect = widgetRect(widget);
                if (rect) {
                    const clipped = clipRect(rect, bounds);
                    if (clipped) targets.push(clipped);
                }
            }
            if (widget.children) {
                for (const child of widget.children) visit(child);
            }
        };

        if (bankContainer.children) {
            for (const child of bankContainer.children) visit(child);
        }

        return targets;
    }

    signature(): string {
        const options = this.source.getOptions();
        if (!options.enabled) return "";
        const targets = this.resolveTargets();
        if (targets.length === 0) return "";
        return JSON.stringify([options.color >>> 0, targets]);
    }

    draw(context: WidgetOverlayDrawContext): Rect[] {
        const options = this.source.getOptions();
        if (!options.enabled) return [];
        const targets = this.resolveTargets();
        if (targets.length === 0) return [];

        const [r, g, b, alpha] = unpackColor(options.color);
        const fillColor: [number, number, number, number] = [r, g, b, alpha * 0.25];
        const strokeColor: [number, number, number, number] = [r, g, b, alpha];

        const renderer = context.renderer as {
            drawRect?(x: number, y: number, w: number, h: number, color: [number, number, number, number]): void;
            drawPolyline?(
                points: ReadonlyArray<readonly [number, number]>,
                width: number,
                color: [number, number, number, number],
                closed?: boolean,
            ): void;
        };

        for (const rect of targets) {
            renderer.drawRect?.(rect.x, rect.y, rect.w, rect.h, fillColor);
            if (renderer.drawPolyline) {
                renderer.drawPolyline(
                    [
                        [rect.x, rect.y],
                        [rect.x + rect.w, rect.y],
                        [rect.x + rect.w, rect.y + rect.h],
                        [rect.x, rect.y + rect.h],
                    ],
                    2,
                    strokeColor,
                    true,
                );
            } else if (renderer.drawRect) {
                const t = 2;
                renderer.drawRect(rect.x, rect.y, rect.w, t, strokeColor);
                renderer.drawRect(rect.x, rect.y + rect.h - t, rect.w, t, strokeColor);
                renderer.drawRect(rect.x, rect.y, t, rect.h, strokeColor);
                renderer.drawRect(rect.x + rect.w - t, rect.y, t, rect.h, strokeColor);
            }
        }

        return targets;
    }
}
